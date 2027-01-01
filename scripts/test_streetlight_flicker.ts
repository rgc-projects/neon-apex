import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { CAR_SPECS } from '../src/config/cars';
import { TrackSpline } from '../src/track/TrackSpline';
import { createTrackVariant } from '../src/track/TrackVariant';
import { buildTrackMesh } from '../src/track/TrackBuilder';
import { buildRoadsideRibbon } from '../src/render/road/RoadsideGeometry';
import { buildStreetLightLayout, isRuralLampTrack } from '../src/render/lighting/StreetLightLayout';
import { CurtainWallMaterial } from '../src/render/city/CurtainWallMaterial';
import { getTrackLighting } from '../src/render/lighting/WorldLighting';
import { CarModel } from '../src/vehicle/CarModel';

const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const stubCtx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });

try {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => stubCtx }) },
  });

  // 1. Dense urban circuits: 38-42m pitch, forward/reverse correspondence, smooth overlap R < 1.15:1
  for (const id of ['neo-tokyo', 'monaco-harbor', 'hyperion-bay']) {
    const cfg = TRACK_CONFIGS.find((c) => c.id === id)!;
    const fwd = new TrackSpline(createTrackVariant(cfg, 'forward'));
    const rev = new TrackSpline(createTrackVariant(cfg, 'reverse'));
    const fwdLayout = buildStreetLightLayout(fwd, false);
    const revLayout = buildStreetLightLayout(rev, false);

    assert.equal(fwdLayout.dense, true, `${id} should use dense urban streetlight layout`);
    assert.equal(fwdLayout.spacingSamples, 15, `${id} dense spacing should be 15 samples`);
    assert.ok(
      fwdLayout.nominalPitchM >= 37.5 && fwdLayout.nominalPitchM <= 42.5,
      `${id} nominal pitch ${fwdLayout.nominalPitchM.toFixed(2)}m out of 38-42m envelope`
    );
    assert.equal(fwdLayout.phaseOffset, 7);
    assert.equal(revLayout.phaseOffset, 8);
    assert.equal(fwdLayout.stations.length, revLayout.stations.length, `${id} fwd/rev station count mismatch`);
    assert.ok(fwdLayout.overlap && fwdLayout.overlap.length === (fwd.sampleCount + 1) * 2);

    // Measure baked overlap modulation on uniform interior open spans (away from tunnel portals & bank exclusions)
    const ov = fwdLayout.overlap!;
    let minOv = Infinity;
    let maxOv = 0;
    let sampleCount = 0;
    for (let k = 2; k < fwdLayout.stations.length - 2; k++) {
      const a = fwdLayout.stations[k];
      const b = fwdLayout.stations[k + 1];
      if (b.sample - a.sample !== 15) continue;
      if (fwdLayout.stations[k - 1].sample !== a.sample - 15) continue;
      if (fwdLayout.stations[k + 2].sample !== b.sample + 15) continue;
      for (let i = a.sample; i <= b.sample; i++) {
        const v = ov[i * 2];
        if (v < minOv) minOv = v;
        if (v > maxOv) maxOv = v;
        sampleCount++;
      }
    }
    assert.ok(sampleCount > 50, `${id} must have uniform open spans to audit overlap`);
    const ratio = maxOv / Math.max(1e-5, minOv);
    const modPct = ((maxOv - minOv) / (maxOv + minOv)) * 100;
    assert.ok(ratio < 1.15, `${id} dense overlap ripple ratio ${ratio.toFixed(4)} >= 1.15`);
    assert.ok(modPct < 4.0, `${id} dense overlap modulation ${modPct.toFixed(2)}% >= 4%`);

    // entryMobile stays strictly isolated on 26-sample spacing
    const entryLayout = buildStreetLightLayout(fwd, true);
    assert.equal(entryLayout.dense, false, `${id} entryMobile must not enable dense streetlights`);
    assert.equal(entryLayout.spacingSamples, 26);
  }

  // 2. Cobra-head fixture orientation, downward lens normal, positive determinant arm transforms & accent policy
  const accentThemes = new Set(['city', 'tunnel', 'coaster']);
  const tmpMat = new THREE.Matrix4();
  for (const cfg of TRACK_CONFIGS) {
    const spline = new TrackSpline(cfg);
    const track = buildTrackMesh(spline);
    let hasAccentL = false;
    let hasAccentR = false;
    track.group.traverse((obj) => {
      if (obj.name.startsWith('track_accent_l')) hasAccentL = true;
      if (obj.name.startsWith('track_accent_r')) hasAccentR = true;
    });
    assert.equal(hasAccentL, accentThemes.has(cfg.theme), `${cfg.id} barrier accent L mismatch`);
    assert.equal(hasAccentR, accentThemes.has(cfg.theme), `${cfg.id} barrier accent R mismatch`);

    const lenses = track.group.getObjectByName('streetlight_lenses') as THREE.InstancedMesh;
    const normAttr = lenses.geometry.getAttribute('normal');
    let downwardVerts = 0;
    for (let i = 0; i < normAttr.count; i++) {
      if (normAttr.getY(i) < -0.99) downwardVerts++;
    }
    assert.ok(downwardVerts >= 4, `${cfg.id} 3D drop-lens must include downward (-Y) emitting face`);
    lenses.geometry.computeBoundingBox();
    const lb = lenses.geometry.boundingBox!;
    assert.ok(lb.min.y < -0.05 && lb.max.y <= 0.06, `${cfg.id} 3D drop-lens must tuck inside cobra hood and extend below baffles`);

    // Direct-render toggle must preserve ACES tone-mapping on night/dusk HDR lenses
    const lensMat = lenses.material as THREE.Material;
    if (track.streetLightLayout.style.enabled) {
      assert.equal(lensMat.toneMapped, false, `${cfg.id} composer lens must keep toneMapped=false for HDR bloom`);
      track.setDirectRenderMode(true);
      assert.equal(lensMat.toneMapped, true, `${cfg.id} direct-render lens must enable toneMapped=true`);
      track.setDirectRenderMode(false);
      assert.equal(lensMat.toneMapped, false, `${cfg.id} restored composer lens must keep toneMapped=false`);
    }

    // Verify 0 corner-chevron and 0 distance-board collisions with streetlight poles
    const poles = track.group.getObjectByName('streetlight_poles') as THREE.InstancedMesh | undefined;
    if (poles && poles.count > 0) {
      const polePositions: THREE.Vector3[] = [];
      const pMat = new THREE.Matrix4();
      for (let pi = 0; pi < poles.count; pi++) {
        poles.getMatrixAt(pi, pMat);
        polePositions.push(new THREE.Vector3().setFromMatrixPosition(pMat));
      }
      const checkClearance = (meshName: string, minHorizM: number) => {
        const inst = track.group.getObjectByName(meshName) as THREE.InstancedMesh | undefined;
        if (!inst) return;
        const sPos = new THREE.Vector3();
        for (let si = 0; si < inst.count; si++) {
          inst.getMatrixAt(si, pMat);
          sPos.setFromMatrixPosition(pMat);
          for (const pp of polePositions) {
            const dx = sPos.x - pp.x;
            const dz = sPos.z - pp.z;
            const dy = Math.abs(sPos.y - pp.y);
            if (dy < 6.0 && dx * dx + dz * dz < minHorizM * minHorizM) {
              assert.fail(`${cfg.id} ${meshName}[${si}] collides with streetlight pole (horiz=${Math.hypot(dx, dz).toFixed(2)}m < ${minHorizM}m)`);
            }
          }
        }
      };
      checkClearance('corner_chevrons', 2.0);
      checkClearance('distance_board_150', 2.0);
      checkClearance('distance_board_100', 2.0);
      checkClearance('distance_board_50', 2.0);
    }

    // Verify 0 corner chevrons occlude any 150m / 100m / 50m braking distance board,
    // every chevron arrow (+X) points forward into its curve with det=+1, and every post stands behind the sign face.
    const chevrons = track.group.getObjectByName('corner_chevrons') as THREE.InstancedMesh | undefined;
    const chevronPosts = track.group.getObjectByName('corner_chevron_posts') as THREE.InstancedMesh | undefined;
    if (chevrons && chevrons.count > 0) {
      assert.ok(chevronPosts && chevronPosts.count === chevrons.count, `${cfg.id} missing corner_chevron_posts`);
      const chPositions: THREE.Vector3[] = [];
      const cMat = new THREE.Matrix4();
      const pMat = new THREE.Matrix4();
      const cX = new THREE.Vector3();
      const cY = new THREE.Vector3();
      const cZ = new THREE.Vector3();
      const pPos = new THREE.Vector3();
      const delta = new THREE.Vector3();
      for (let ci = 0; ci < chevrons.count; ci++) {
        chevrons.getMatrixAt(ci, cMat);
        assert.ok(cMat.determinant() > 0.9, `${cfg.id} corner_chevrons[${ci}] non-right-handed transform`);
        const bPos = new THREE.Vector3().setFromMatrixPosition(cMat);
        chPositions.push(bPos);
        cMat.extractBasis(cX, cY, cZ);
        // Nearest spline sample to verify arrow (+X) points forward along the curve and +Z faces the road
        let bestS = spline.samples[0];
        let bestD2 = Infinity;
        for (let si = 0; si < spline.sampleCount; si += 2) {
          const sp = spline.samples[si];
          const d2 = bPos.distanceToSquared(sp.pos);
          if (d2 < bestD2) { bestD2 = d2; bestS = sp; }
        }
        assert.ok(cX.dot(bestS.tangent) > 0.75,
          `${cfg.id} corner_chevrons[${ci}] arrow points backwards (dot=${cX.dot(bestS.tangent).toFixed(3)})`);
        delta.subVectors(bestS.pos, bPos).normalize();
        assert.ok(cZ.dot(delta) > 0.5,
          `${cfg.id} corner_chevrons[${ci}] front normal does not face road (dot=${cZ.dot(delta).toFixed(3)})`);
        chevronPosts.getMatrixAt(ci, pMat);
        pPos.setFromMatrixPosition(pMat);
        const postAlongNormal = delta.subVectors(pPos, bPos).dot(cZ);
        assert.ok(postAlongNormal <= -0.14,
          `${cfg.id} corner_chevron_posts[${ci}] pokes through front face (offset=${postAlongNormal.toFixed(3)}m > -0.14m)`);
      }
      for (const distName of ['distance_board_150', 'distance_board_100', 'distance_board_50']) {
        const distInst = track.group.getObjectByName(distName) as THREE.InstancedMesh | undefined;
        if (!distInst) continue;
        const dPos = new THREE.Vector3();
        for (let di = 0; di < distInst.count; di++) {
          distInst.getMatrixAt(di, cMat);
          dPos.setFromMatrixPosition(cMat);
          for (const cp of chPositions) {
            const dx = dPos.x - cp.x;
            const dz = dPos.z - cp.z;
            const dy = Math.abs(dPos.y - cp.y);
            if (dy < 4.5 && dx * dx + dz * dz < 6.5 * 6.5) {
              assert.fail(`${cfg.id} ${distName}[${di}] occluded by corner chevron (horiz=${Math.hypot(dx, dz).toFixed(2)}m < 6.5m)`);
            }
          }
        }
      }
    }

    // Verify no negative-determinant instanced transform anywhere in the track group
    track.group.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.count > 0) {
        obj.getMatrixAt(0, tmpMat);
        assert.ok(tmpMat.determinant() > 0, `${cfg.id} ${obj.name} has negative determinant instance transform`);
        if (obj.count > 1) {
          obj.getMatrixAt(1, tmpMat);
          assert.ok(tmpMat.determinant() > 0, `${cfg.id} ${obj.name}[1] has negative determinant instance transform`);
        }
      }
    });
    track.dispose();
  }

  // Cast down each post's local axis onto the actual banked shoulder triangles.
  const bay = TRACK_CONFIGS.find(c => c.id === 'hyperion-bay')!;
  for (const direction of ['forward', 'reverse'] as const) {
    const spline = new TrackSpline(createTrackVariant(bay, direction));
    const track = buildTrackMesh(spline);
    const verge = new THREE.Mesh(buildRoadsideRibbon(spline, false).geometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    try {
      const posts = track.group.getObjectByName('distance_board_posts');
      assert.ok(posts instanceof THREE.InstancedMesh && posts.count > 0, `${bay.id} ${direction} missing posts`);
      const boards = [150, 100, 50].map(m =>
        track.group.getObjectByName(`distance_board_${m}`) as THREE.InstancedMesh);
      assert.equal(posts.count, boards.reduce((n, board) => n + board.count, 0));
      posts.geometry.computeBoundingBox();
      const ray = new THREE.Raycaster();
      const bottom = new THREE.Vector3();
      for (let i = 0; i < posts.count; i++) {
        posts.getMatrixAt(i, tmpMat);
        bottom.set(0, posts.geometry.boundingBox!.min.y, 0).applyMatrix4(tmpMat);
        ray.ray.origin.setFromMatrixPosition(tmpMat);
        ray.ray.direction.set(0, -1, 0).transformDirection(tmpMat);
        const hit = ray.intersectObject(verge, false)[0];
        const label = `${bay.id} ${direction} post[${i}]`;
        assert.ok(hit, `${label} missed shoulder`);
        const depth = ray.ray.origin.distanceTo(bottom) - hit.distance;
        assert.ok(depth >= 0 && depth <= 0.06, `${label} shoulder insertion ${depth.toFixed(4)}m`);
      }
    } finally {
      verge.geometry.dispose();
      verge.material.dispose();
      track.dispose();
    }
  }

  // 3. Golden Dusk glazing define & bridge/island warm rim rebalance
  const aerial = { fogColor: 0x1a2230, horizonColor: 0x2a3345, sunColor: 0xff9a4d, sunDir: new THREE.Vector3(0.8, 0.4, 0.5).normalize(), fogDensity: 0.001, maxDistance: 1200 };
  const duskMat = new CurtainWallMaterial(aerial, { warm: 0xffc887, cool: 0x9acaff, glass: 0x45596e }, false, 'bridge');
  assert.equal(duskMat.defines.GOLDEN_DUSK, 1, 'Bridge curtain wall must enable GOLDEN_DUSK glazing');
  const nightMat = new CurtainWallMaterial(aerial, { warm: 0xffd0a0, cool: 0xaecfff, glass: 0x263650 }, false, 'city');
  assert.equal(nightMat.defines.GOLDEN_DUSK, undefined, 'City night curtain wall must not enable GOLDEN_DUSK');
  duskMat.dispose();
  nightMat.dispose();

  const bridgeLight = getTrackLighting('bridge');
  const islandLight = getTrackLighting('island');
  assert.equal(bridgeLight.sunIntensity, 1.24);
  assert.equal(bridgeLight.hemiIntensity, 0.38);
  assert.equal(bridgeLight.rimColor, 0xffcfa0);
  assert.equal(islandLight.sunIntensity, 1.23);
  assert.equal(islandLight.hemiIntensity, 0.39);
  assert.equal(islandLight.rimColor, 0xffcca0);

  // 4. Sparse highway IES Type III continuous 4-station lamp field (strict 4-track whitelist)
  const ruralWhitelist = new Set(['akina-touge', 'super-akina', 'apex-island', 'aurora-fjord']);
  for (const cfg of TRACK_CONFIGS) {
    const expectRural = ruralWhitelist.has(cfg.id);
    assert.equal(isRuralLampTrack(cfg), expectRural, `${cfg.id} rural lamp whitelist mismatch`);
    for (const direction of ['forward', 'reverse'] as const) {
      const spline = new TrackSpline(createTrackVariant(cfg, direction));
      const layout = buildStreetLightLayout(spline, false);
      if (!expectRural) {
        assert.equal(layout.ruralLampEnv, undefined, `${cfg.id} (${direction}) must not emit ruralLampEnv`);
        continue;
      }
      const env = layout.ruralLampEnv;
      assert.ok(env && env.length === spline.sampleCount + 1, `${cfg.id} (${direction}) missing ruralLampEnv`);
      assert.equal(env[spline.sampleCount], env[0], `${cfg.id} (${direction}) ruralLampEnv closed-loop mismatch`);
      assert.equal(layout.overlap, undefined, `${cfg.id} (${direction}) must keep city lampOverlap undefined`);
      const n = spline.sampleCount;
      let minOpen = Infinity;
      let maxOpen = -Infinity;
      let maxStepDelta = 0;
      let minPortalCombined = Infinity;
      let portalSamples = 0;
      for (let i = 0; i < n; i++) {
        const inTunnelRow = spline.config.tunnelZones.some(z => (i + 1) / n >= z.tStart && (i - 1) / n <= z.tEnd);
        if (inTunnelRow) {
          assert.equal(env[i], 0, `${cfg.id} (${direction}) tunnel row ${i} must have 0 ruralLampEnv`);
          continue;
        }
        const tunP = layout.tunnel ? layout.tunnel[i * 4 + 1] : 0;
        const outdoorEffective = env[i] * (1 - tunP);
        assert.ok(Number.isFinite(outdoorEffective) && outdoorEffective >= -1e-6 && outdoorEffective <= 1.01,
          `${cfg.id} (${direction}) invalid outdoorEffective at row ${i}: ${outdoorEffective}`);
        if (tunP <= 0.001) {
          minOpen = Math.min(minOpen, env[i]);
          maxOpen = Math.max(maxOpen, env[i]);
        } else {
          // Portal transition zone: verify outdoor rural fill + tunnel ceiling LED handoff leaves no dark dip
          portalSamples++;
          const combinedIllum = outdoorEffective + tunP;
          minPortalCombined = Math.min(minPortalCombined, combinedIllum);
        }
        const nextIdx = (i + 1) % n;
        const nextInTunnel = spline.config.tunnelZones.some(z => (nextIdx + 1) / n >= z.tStart && (nextIdx - 1) / n <= z.tEnd);
        if (!nextInTunnel && tunP <= 0.001) {
          maxStepDelta = Math.max(maxStepDelta, Math.abs(env[nextIdx] - env[i]));
        }
      }
      const ratio = maxOpen / Math.max(1e-6, minOpen);
      assert.ok(minOpen >= 0.45 && maxOpen <= 1.01, `${cfg.id} (${direction}) ruralLampEnv bounds [${minOpen.toFixed(4)}, ${maxOpen.toFixed(4)}]`);
      assert.ok(ratio >= 1.9 && ratio <= 2.2, `${cfg.id} (${direction}) ruralLampEnv peak/valley ratio ${ratio.toFixed(3)} out of [1.9, 2.2]`);
      assert.ok(maxStepDelta <= 0.08, `${cfg.id} (${direction}) ruralLampEnv max adjacent delta ${maxStepDelta.toFixed(4)} > 0.08`);
      if (portalSamples > 0) {
        assert.ok(minPortalCombined >= 0.45,
          `${cfg.id} (${direction}) tunnel portal combined handoff dipped to ${minPortalCombined.toFixed(4)} < 0.45`);
      }
    }
  }

  // 5. Heavy braking surge & pinned rearBounce front edge
  const car = new CarModel(CAR_SPECS[0], undefined, undefined, true);
  const bounce = car.root.getObjectByName('rearBounce') as THREE.Mesh;
  assert.ok(bounce, 'rearBounce mesh must exist');
  const baseZ = bounce.position.z;
  const frontEdge0 = baseZ - 2.2;
  for (let i = 0; i < 20; i++) {
    car.updateVisuals({
      dt: 0.016, speed: 65, steerVisual: 0, visualSlipAngle: 0, bodyRoll: 0, bodyPitch: -0.04,
      suspensionY: 0, isBraking: true, isDrifting: false, boostIntensity: 0, isSuperNitro: false, isAirborne: false,
    });
  }
  const stretchedLen = 4.4 * bounce.scale.z;
  assert.ok(stretchedLen > 6.1 && stretchedLen <= 6.45, `Heavy brake bounce length ${stretchedLen.toFixed(2)}m out of range`);
  const frontEdge1 = bounce.position.z - stretchedLen * 0.5;
  assert.ok(Math.abs(frontEdge1 - frontEdge0) < 1e-4, 'rearBounce front edge must stay pinned during stretch');
  assert.ok(Math.abs(bounce.position.y - 0.07) < 1e-4, 'rearBounce Y must stay 0.07m');
  car.dispose();
} finally {
  if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
  else Reflect.deleteProperty(globalThis, 'document');
}

console.log('[PASS] Streetlight dense overlap anti-flicker, cobra fixtures, accent discipline, dusk glazing & heavy brake surge');

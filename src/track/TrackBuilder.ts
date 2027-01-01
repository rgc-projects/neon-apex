import { finishBuild } from './BuildSteps';
import {
  attachRoadLampAttributes,
  buildStreetLightLayout,
  type StreetLightLayout,
} from '../render/lighting/StreetLightLayout';
import { createRetroStudGeometry, createRetroStudMaterial } from '../render/lighting/HeadlightProjection';
import { isCyberNightTrack, resolveLightingRegime } from '../render/lighting/PhotometryResolver';
import { TUNNEL_PHOTOMETRY } from '../render/lighting/PhotometrySpec';
import { isDaytimeTrack } from '../render/lighting/WorldLighting';
import { createRoadSurfaceMaterial, createShoulderMaterial } from '../render/road/RoadSurfaceMaterial';
import { buildRoadsideRibbon, addRailPosts, applyRoadsideSpill, applyRoadsideLighting } from '../render/road/RoadsideGeometry';
import { getHardwareCapabilities } from '../settings/SettingsManager';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TrackSpline } from './TrackSpline';
import { buildSpatialInstancedBuckets } from './spatial/InstanceBuckets';
import { buildTrackChunkIndex, CurbSegmentSpan } from './spatial/TrackChunkIndex';
import { TrackVisibility } from './spatial/TrackVisibility';
import { VisibleRangePool } from './spatial/VisibleRangePool';
import {
  createBoostPadTexture,
  createChevronBannerTexture,
  createConcreteTexture,
  createCurbTexture,
  createDistanceBoardTexture,
  createHighwaySignTexture,
  createHyperZoneGateTexture,
  createRampTexture,
  createStartFinishTexture,
} from '../utils/textures';

export interface TrackRouteMarkers {
  startT: number;
  endT: number;
  checkpointTs: number[];
}

export interface TrackBuildOptions {
  routeMarkers?: TrackRouteMarkers;
}

export interface TrackBuildResult {
  group: THREE.Group;
  boostTexture: THREE.CanvasTexture;
  countdownLights: THREE.MeshStandardMaterial[];
  streetLightLayout: StreetLightLayout;
  visibility: TrackVisibility;
  update: (dt: number, elapsed: number) => void;
  updateVisibility: (camera: THREE.Camera) => void;
  setCountdownState: (stage: number) => void;
  setHyperZonesVisible: (visible: boolean) => void;
  setDirectRenderMode: (direct: boolean) => void;
  dispose: () => void;
}

export function buildTrackMesh(spline: TrackSpline, options?: TrackBuildOptions): TrackBuildResult {
  return finishBuild(buildTrackMeshSteps(spline, options));
}

// The lobby can yield between CPU-only phases. No geometry is uploaded or
// registered with a renderer until the completed group is handed back.
export function* buildTrackMeshSteps(spline: TrackSpline, options?: TrackBuildOptions): Generator<void, TrackBuildResult> {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

  const cfg = spline.config;
  const cyber = isCyberNightTrack(cfg.theme);
  const halfW = spline.halfWidth;
  const N = spline.sampleCount;
  const entry = getHardwareCapabilities().entryMobile;
  const lamps = buildStreetLightLayout(spline, entry);

  // 1. Photorealistic PBR Wet-Asphalt Road Ribbon + Concrete Viaduct Deck + Jersey Barriers + Steel W-Beam Guardrails
  const rural = cfg.theme === 'manx' || cfg.theme === 'nujiang';
  const urban = cfg.theme === 'city' || cfg.theme === 'tunnel';
  const hasBarrierAccent = cfg.theme === 'city' || cfg.theme === 'tunnel' || cfg.theme === 'coaster';
  const concreteTex = createConcreteTexture();
  concreteTex.repeat.set(80, 1);
  const curbTex = createCurbTexture();
  disposables.push(concreteTex, curbTex);

  const segCount = N + 1;
  const makeIndexArray = (vertCount: number, idxCount: number): Uint16Array | Uint32Array =>
    vertCount > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);

  const roadCrossSegments = entry ? 1 : 4;
  const roadStride = roadCrossSegments + 1;
  const roadIndicesPerSeg = roadCrossSegments * 6;

  const roadPositions = new Float32Array(segCount * roadStride * 3);
  const roadNormals = new Float32Array(segCount * roadStride * 3);
  const roadUvs = new Float32Array(segCount * roadStride * 2);
  const roadRouteS = new Float32Array(segCount * roadStride);
  const roadIndices = makeIndexArray(segCount * roadStride, N * roadIndicesPerSeg);

  const deckPositions = new Float32Array(segCount * 12);
  const deckNormals = new Float32Array(segCount * 12);
  const deckIndices = makeIndexArray(segCount * 4, N * 18);

  const wallPos = new Float32Array(segCount * 12);
  const wallNormals = new Float32Array(segCount * 12);
  const wallUvs = new Float32Array(segCount * 8);
  const wallIndices = makeIndexArray(segCount * 4, N * 12);

  const accentLeftPos = new Float32Array(hasBarrierAccent ? segCount * 6 : 0);
  const accentRightPos = new Float32Array(hasBarrierAccent ? segCount * 6 : 0);
  const accentIndices = hasBarrierAccent ? makeIndexArray(segCount * 2, N * 6) : new Uint16Array(0);

  const leftEdge = new THREE.Vector3();
  const rightEdge = new THREE.Vector3();
  const vScr0 = new THREE.Vector3();
  const vScr1 = new THREE.Vector3();
  const vScr2 = new THREE.Vector3();
  const vScr3 = new THREE.Vector3();

  let p6 = 0;
  let rp = 0;
  let ru = 0;
  let rs = 0;
  let p12 = 0;
  let u8 = 0;
  let ri = 0;
  let ai = 0;
  let di = 0;
  let wi = 0;

  for (let i = 0; i <= N; i++) {
    const sample = spline.samples[i % N];
    const sDist = i === N ? spline.totalLength : sample.s;
    const vCoord = sDist / 6;
    const rx = sample.right.x;
    const ry = sample.right.y;
    const rz = sample.right.z;
    const ux = sample.up.x;
    const uy = sample.up.y;
    const uz = sample.up.z;

    leftEdge.copy(sample.pos).addScaledVector(sample.right, -halfW);
    rightEdge.copy(sample.pos).addScaledVector(sample.right, halfW);

    for (let j = 0; j < roadStride; j++) {
      const d = ((j / roadCrossSegments) * 2 - 1) * halfW;
      roadPositions[rp] = sample.pos.x + rx * d;
      roadPositions[rp + 1] = sample.pos.y + ry * d;
      roadPositions[rp + 2] = sample.pos.z + rz * d;
      roadNormals[rp] = ux;
      roadNormals[rp + 1] = uy;
      roadNormals[rp + 2] = uz;
      roadUvs[ru] = d / 6;
      roadUvs[ru + 1] = vCoord;
      roadRouteS[rs] = sDist;
      rp += 3;
      ru += 2;
      rs += 1;
    }

    // Solid concrete box-girder viaduct under-deck
    const deckDepth = 3.2;
    const deckInset = 2.0;
    vScr0.copy(leftEdge).addScaledVector(sample.right, deckInset).addScaledVector(sample.up, -deckDepth);
    vScr1.copy(rightEdge).addScaledVector(sample.right, -deckInset).addScaledVector(sample.up, -deckDepth);

    deckPositions[p12] = leftEdge.x;
    deckPositions[p12 + 1] = leftEdge.y - 0.04;
    deckPositions[p12 + 2] = leftEdge.z;
    deckPositions[p12 + 3] = rightEdge.x;
    deckPositions[p12 + 4] = rightEdge.y - 0.04;
    deckPositions[p12 + 5] = rightEdge.z;
    deckPositions[p12 + 6] = vScr1.x;
    deckPositions[p12 + 7] = vScr1.y;
    deckPositions[p12 + 8] = vScr1.z;
    deckPositions[p12 + 9] = vScr0.x;
    deckPositions[p12 + 10] = vScr0.y;
    deckPositions[p12 + 11] = vScr0.z;

    deckNormals[p12] = -rx;
    deckNormals[p12 + 1] = -ry;
    deckNormals[p12 + 2] = -rz;
    deckNormals[p12 + 3] = rx;
    deckNormals[p12 + 4] = ry;
    deckNormals[p12 + 5] = rz;
    deckNormals[p12 + 6] = -ux;
    deckNormals[p12 + 7] = -uy;
    deckNormals[p12 + 8] = -uz;
    deckNormals[p12 + 9] = -ux;
    deckNormals[p12 + 10] = -uy;
    deckNormals[p12 + 11] = -uz;

    // Realistic concrete Jersey barrier walls (1.18m high, tapered slightly outward at top)
    const wallH = rural ? 0.065 : 1.18;
    // The low viaduct curb leaves the concrete apron visible behind the posts.
    if (!rural) {
      leftEdge.addScaledVector(sample.right, -0.32);
      rightEdge.addScaledVector(sample.right, 0.32);
    }
    vScr0.copy(leftEdge).addScaledVector(sample.right, -0.22).addScaledVector(sample.up, wallH);
    vScr1.copy(rightEdge).addScaledVector(sample.right, 0.22).addScaledVector(sample.up, wallH);
    wallPos[p12] = leftEdge.x;
    wallPos[p12 + 1] = leftEdge.y;
    wallPos[p12 + 2] = leftEdge.z;
    wallPos[p12 + 3] = vScr0.x;
    wallPos[p12 + 4] = vScr0.y;
    wallPos[p12 + 5] = vScr0.z;
    wallPos[p12 + 6] = rightEdge.x;
    wallPos[p12 + 7] = rightEdge.y;
    wallPos[p12 + 8] = rightEdge.z;
    wallPos[p12 + 9] = vScr1.x;
    wallPos[p12 + 10] = vScr1.y;
    wallPos[p12 + 11] = vScr1.z;

    wallNormals[p12] = rx;
    wallNormals[p12 + 1] = ry;
    wallNormals[p12 + 2] = rz;
    wallNormals[p12 + 3] = rx;
    wallNormals[p12 + 4] = ry;
    wallNormals[p12 + 5] = rz;
    wallNormals[p12 + 6] = -rx;
    wallNormals[p12 + 7] = -ry;
    wallNormals[p12 + 8] = -rz;
    wallNormals[p12 + 9] = -rx;
    wallNormals[p12 + 10] = -ry;
    wallNormals[p12 + 11] = -rz;

    const wallV = sDist / 56;
    wallUvs[u8] = wallV;
    wallUvs[u8 + 1] = 0;
    wallUvs[u8 + 2] = wallV;
    wallUvs[u8 + 3] = 1;
    wallUvs[u8 + 4] = wallV;
    wallUvs[u8 + 5] = 0;
    wallUvs[u8 + 6] = wallV;
    wallUvs[u8 + 7] = 1;

    if (hasBarrierAccent) {
      // Keep the LED ribbon tucked under the top lip.
      const sT = 1.15;
      const sB = sT - 0.115;
      vScr0.copy(leftEdge).addScaledVector(sample.right, -0.14).addScaledVector(sample.up, sB);
      vScr1.copy(leftEdge).addScaledVector(sample.right, -0.14).addScaledVector(sample.up, sT);
      vScr2.copy(rightEdge).addScaledVector(sample.right, 0.14).addScaledVector(sample.up, sB);
      vScr3.copy(rightEdge).addScaledVector(sample.right, 0.14).addScaledVector(sample.up, sT);
      accentLeftPos[p6] = vScr0.x;
      accentLeftPos[p6 + 1] = vScr0.y;
      accentLeftPos[p6 + 2] = vScr0.z;
      accentLeftPos[p6 + 3] = vScr1.x;
      accentLeftPos[p6 + 4] = vScr1.y;
      accentLeftPos[p6 + 5] = vScr1.z;
      accentRightPos[p6] = vScr2.x;
      accentRightPos[p6 + 1] = vScr2.y;
      accentRightPos[p6 + 2] = vScr2.z;
      accentRightPos[p6 + 3] = vScr3.x;
      accentRightPos[p6 + 4] = vScr3.y;
      accentRightPos[p6 + 5] = vScr3.z;
    }

    p6 += 6;
    p12 += 12;
    u8 += 8;

    if (i < N) {
      const rowA = i * roadStride;
      const rowB = rowA + roadStride;
      for (let j = 0; j < roadCrossSegments; j++) {
        roadIndices[ri] = rowA + j;
        roadIndices[ri + 1] = rowA + j + 1;
        roadIndices[ri + 2] = rowB + j;
        roadIndices[ri + 3] = rowA + j + 1;
        roadIndices[ri + 4] = rowB + j + 1;
        roadIndices[ri + 5] = rowB + j;
        ri += 6;
      }

      if (hasBarrierAccent) {
        const a = i * 2;
        accentIndices[ai] = a;
        accentIndices[ai + 1] = a + 1;
        accentIndices[ai + 2] = a + 2;
        accentIndices[ai + 3] = a + 1;
        accentIndices[ai + 4] = a + 3;
        accentIndices[ai + 5] = a + 2;
        ai += 6;
      }

      const da = i * 4;
      const db = da + 4;
      deckIndices[di] = da + 0;
      deckIndices[di + 1] = db + 0;
      deckIndices[di + 2] = da + 3;
      deckIndices[di + 3] = db + 0;
      deckIndices[di + 4] = db + 3;
      deckIndices[di + 5] = da + 3;
      deckIndices[di + 6] = da + 1;
      deckIndices[di + 7] = da + 2;
      deckIndices[di + 8] = db + 1;
      deckIndices[di + 9] = db + 1;
      deckIndices[di + 10] = da + 2;
      deckIndices[di + 11] = db + 2;
      deckIndices[di + 12] = da + 3;
      deckIndices[di + 13] = db + 3;
      deckIndices[di + 14] = da + 2;
      deckIndices[di + 15] = db + 3;
      deckIndices[di + 16] = db + 2;
      deckIndices[di + 17] = da + 2;
      di += 18;

      wallIndices[wi] = da + 0;
      wallIndices[wi + 1] = da + 1;
      wallIndices[wi + 2] = db + 0;
      wallIndices[wi + 3] = da + 1;
      wallIndices[wi + 4] = db + 1;
      wallIndices[wi + 5] = db + 0;
      wallIndices[wi + 6] = da + 2;
      wallIndices[wi + 7] = db + 2;
      wallIndices[wi + 8] = da + 3;
      wallIndices[wi + 9] = da + 3;
      wallIndices[wi + 10] = db + 2;
      wallIndices[wi + 11] = db + 3;

      wi += 12;
    }
  }

  yield;
  // Build FIA Red/White Raised Curbs along curved corner zones (exact pre-allocation pass)
  let curbSegCount = 0;
  for (let i = 0; i < N; i++) {
    if (Math.abs(spline.samples[i].curvature) >= 0.005) curbSegCount++;
  }
  const curbVertCount = curbSegCount * 8;
  const curbSpill = lamps.spill && new Uint8Array(curbVertCount);
  const curbPos = new Float32Array(curbVertCount * 3);
  const curbNormals = new Float32Array(curbVertCount * 3);
  const curbUvs = new Float32Array(curbVertCount * 2);
  const curbIndices = makeIndexArray(curbVertCount, curbSegCount * 12);
  const curbSpans: CurbSegmentSpan | null =
    curbSegCount > 0 ? { startIdx: new Int32Array(N), idxCount: new Int32Array(N) } : null;

  if (curbSegCount > 0) {
    let cp = 0;
    let cu = 0;
    let ci = 0;
    let b = 0;
    const segStepLen = spline.totalLength / N;
    for (let i = 0; i < N; i++) {
      const f0 = spline.samples[i];
      if (Math.abs(f0.curvature) < 0.005) continue;
      if (curbSpans) {
        curbSpans.startIdx[i] = ci;
        curbSpans.idxCount[i] = 12;
      }
      const f1 = spline.samples[(i + 1) % N];
      const v0 = f0.s / 14;
      const v1 = (f0.s + segStepLen) / 14;

      // Place apex curb on BOTH inside & outside edges of sharp corners
      for (const side of [-1, 1] as const) {
        const innerD = side * (halfW - 1.35);
        const outerD = side * (halfW - 0.15);
        vScr0.copy(f0.pos).addScaledVector(f0.right, innerD).addScaledVector(f0.up, 0.04);
        vScr1.copy(f0.pos).addScaledVector(f0.right, outerD).addScaledVector(f0.up, 0.15);
        vScr2.copy(f1.pos).addScaledVector(f1.right, innerD).addScaledVector(f1.up, 0.04);
        vScr3.copy(f1.pos).addScaledVector(f1.right, outerD).addScaledVector(f1.up, 0.15);

        if (curbSpill && lamps.spill) {
          curbSpill.fill(lamps.spill[i], b, b + 2);
          curbSpill.fill(lamps.spill[i + 1], b + 2, b + 4);
        }
        curbPos[cp] = vScr0.x;
        curbPos[cp + 1] = vScr0.y;
        curbPos[cp + 2] = vScr0.z;
        curbPos[cp + 3] = vScr1.x;
        curbPos[cp + 4] = vScr1.y;
        curbPos[cp + 5] = vScr1.z;
        curbPos[cp + 6] = vScr2.x;
        curbPos[cp + 7] = vScr2.y;
        curbPos[cp + 8] = vScr2.z;
        curbPos[cp + 9] = vScr3.x;
        curbPos[cp + 10] = vScr3.y;
        curbPos[cp + 11] = vScr3.z;

        for (let k = 0; k < 4; k++) {
          curbNormals[cp + k * 3] = f0.up.x;
          curbNormals[cp + k * 3 + 1] = f0.up.y;
          curbNormals[cp + k * 3 + 2] = f0.up.z;
        }
        curbUvs[cu] = 0;
        curbUvs[cu + 1] = v0;
        curbUvs[cu + 2] = 1;
        curbUvs[cu + 3] = v0;
        curbUvs[cu + 4] = 0;
        curbUvs[cu + 5] = v1;
        curbUvs[cu + 6] = 1;
        curbUvs[cu + 7] = v1;

        if (side > 0) {
          curbIndices[ci] = b;
          curbIndices[ci + 1] = b + 1;
          curbIndices[ci + 2] = b + 2;
          curbIndices[ci + 3] = b + 1;
          curbIndices[ci + 4] = b + 3;
          curbIndices[ci + 5] = b + 2;
        } else {
          curbIndices[ci] = b;
          curbIndices[ci + 1] = b + 2;
          curbIndices[ci + 2] = b + 1;
          curbIndices[ci + 3] = b + 1;
          curbIndices[ci + 4] = b + 2;
          curbIndices[ci + 5] = b + 3;
        }
        cp += 12;
        cu += 8;
        ci += 6;
        b += 4;
      }
    }
  }

  yield;
  // Spatial chunk index (~600m chunks built from true vertex AABBs) + zero-VRAM draw-range pools
  const trackChunks = buildTrackChunkIndex(
    spline,
    roadPositions,
    deckPositions,
    wallPos,
    curbSpans,
    600,
    roadStride
  );
  const visibility = new TrackVisibility(trackChunks);
  const useChunkedCulling = trackChunks.length > 1;
  const attachChunkedLayer = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    indicesPerSeg: number,
    name: string,
    isCurb = false
  ) => {
    if (useChunkedCulling) {
      const pool = new VisibleRangePool(geo, mat, 12, name);
      if (isCurb) {
        visibility.registerCurbLayer(pool);
      } else {
        visibility.registerUniformLayer(pool, indicesPerSeg);
      }
      group.add(pool.group);
      disposables.push(mat);
    } else {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      group.add(mesh);
      disposables.push(geo, mat);
    }
  };

  // Scanned asphalt and theme-specific roadside apron.
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPositions, 3));
  roadGeo.setAttribute('normal', new THREE.BufferAttribute(roadNormals, 3));
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUvs, 2));
  roadGeo.setAttribute('routeS', new THREE.BufferAttribute(roadRouteS, 1));
  roadGeo.setIndex(new THREE.BufferAttribute(roadIndices, 1));

  attachRoadLampAttributes(roadGeo, lamps, roadStride);
  attachChunkedLayer(
    roadGeo,
    createRoadSurfaceMaterial(cfg, entry, lamps.road ? lamps.style : undefined, lamps.dense),
    roadIndicesPerSeg,
    'track_road'
  );
  yield;
  const verge = buildRoadsideRibbon(spline, false);
  const shoulder = createShoulderMaterial(cfg.theme, entry);
  attachChunkedLayer(verge.geometry, shoulder, verge.indicesPerSeg, 'track_' + shoulder.name);

  if (curbVertCount > 0) {
    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.BufferAttribute(curbPos, 3));
    curbGeo.setAttribute('normal', new THREE.BufferAttribute(curbNormals, 3));
    curbGeo.setAttribute('uv', new THREE.BufferAttribute(curbUvs, 2));
    curbGeo.setIndex(new THREE.BufferAttribute(curbIndices, 1));
    const isNightCurb = !isDaytimeTrack(cfg.theme);
    const curbMat = new THREE.MeshStandardMaterial({
      color: isNightCurb ? 0xffffff : 0xdad4d2,
      map: curbTex,
      roughness: isNightCurb ? 0.56 : 0.68,
      metalness: 0.05,
      emissive: isNightCurb ? 0xffffff : 0x000000,
      emissiveMap: isNightCurb ? curbTex : null,
      emissiveIntensity: isNightCurb ? 0.16 : 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    if (curbSpill) applyRoadsideSpill(curbGeo, curbMat, curbSpill, lamps.style);
    attachChunkedLayer(curbGeo, curbMat, 0, 'track_curb', true);
  }

  // Concrete Viaduct Box-Girder Under-Deck
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.BufferAttribute(deckPositions, 3));
  deckGeo.setAttribute('normal', new THREE.BufferAttribute(deckNormals, 3));
  deckGeo.setIndex(new THREE.BufferAttribute(deckIndices, 1));
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x2c3340,
    roughness: 0.78,
    metalness: 0.18,
    side: THREE.DoubleSide,
  });
  attachChunkedLayer(deckGeo, deckMat, 18, 'track_deck');

  // Concrete Jersey Barriers (tinted weathered Manx dry-stone walls on Isle of Man TT!)
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.BufferAttribute(wallNormals, 3));
  wallGeo.setAttribute('uv', new THREE.BufferAttribute(wallUvs, 2));
  wallGeo.setIndex(new THREE.BufferAttribute(wallIndices, 1));
  const wallMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color:
      cfg.theme === 'manx'
        ? 0x7c766d
        : cfg.theme === 'nujiang'
          ? 0x7f7366
          : cfg.theme === 'fjord'
            ? 0x465263
            : cfg.theme === 'akina' || cfg.theme === 'mountain'
              ? 0x5b636e
              : cfg.theme === 'island' || cfg.theme === 'bridge'
                ? 0x6c6b70
                : cfg.theme === 'city' || cfg.theme === 'tunnel'
                  ? 0x646c78
                  : cfg.theme === 'dune'
                    ? 0xb59c78
                    : cfg.theme === 'sakura'
                      ? 0x9b969e
                      : cfg.theme === 'canyon'
                        ? 0x8c7262
                        : cfg.theme === 'coaster'
                          ? 0x323f52
                          : 0x727882,
    roughness: 0.90,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  attachChunkedLayer(wallGeo, wallMat, 12, 'track_wall');

  const railOffset = rural ? 0.82 : 0.04;
  yield;
  const rail = buildRoadsideRibbon(spline, true, railOffset);
  // Weathered galvanized highway W-beam steel (eliminates glowing silver-white bar at dusk & midday glare)
  const steelMat = new THREE.MeshStandardMaterial({
    color: cyber ? 0x687891 : 0x86909c,
    roughness: cyber ? 0.44 : 0.52,
    metalness: cyber ? 0.68 : 0.52,
    vertexColors: true, side: THREE.DoubleSide,
  });
  let railSpill: Uint8Array | null = null;
  if (lamps.spill) {
    railSpill = new Uint8Array(rail.geometry.getAttribute('position').count);
    for (let i = 0; i <= N; i++) railSpill.fill(lamps.spill[i], i * rail.stride, (i + 1) * rail.stride);
  }
  let railTunnel: Uint8Array | null = null;
  const railTunnelOcc = lamps.tunnel ? TUNNEL_PHOTOMETRY.outdoorOcclusionByRegime[resolveLightingRegime(cfg.theme)] : 0;
  if (lamps.tunnel) {
    railTunnel = new Uint8Array(rail.geometry.getAttribute('position').count);
    for (let i = 0; i <= N; i++) {
      const pByte = Math.round(255 * Math.max(0, Math.min(1, lamps.tunnel[i * 4 + 1])));
      railTunnel.fill(pByte, i * rail.stride, (i + 1) * rail.stride);
    }
  }
  applyRoadsideLighting(rail.geometry, steelMat, railSpill, lamps.style, !entry, railTunnel, railTunnelOcc);
  attachChunkedLayer(rail.geometry, steelMat, rail.indicesPerSeg, 'track_steel');
  yield;
  const postMat = new THREE.MeshStandardMaterial({ color: 0x737e8a, roughness: 0.54, metalness: 0.54 });
  disposables.push(postMat, addRailPosts(spline, group, railOffset, postMat));

  // Subtle architectural LED reflector strip along barrier crown (urban & coaster spectacle only)
  const makeAccent = (positions: Float32Array, hexColor: number, name: string) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(new THREE.BufferAttribute(accentIndices, 1));
    geo.computeVertexNormals();
    const intensity = cfg.theme === 'coaster' ? 1.55 : 1.38;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hexColor).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    attachChunkedLayer(geo, mat, 6, name);
  };
  if (hasBarrierAccent) {
    makeAccent(accentLeftPos, cfg.railLeftColor, 'track_accent_l');
    makeAccent(accentRightPos, cfg.railRightColor, 'track_accent_r');
  }

  yield;
  // 2. Embedded Optical Road Boost Pads (theme-calibrated opacity & realistic linear saturation)
  const boostTexture = createBoostPadTexture();
  disposables.push(boostTexture);
  const boostOpacity =
    cfg.theme === 'coaster'
      ? 0.66
      : cfg.theme === 'city' || cfg.theme === 'tunnel'
        ? 0.55
        : cfg.theme === 'akina' || cfg.theme === 'mountain'
          ? 0.51
          : cfg.theme === 'fjord'
            ? 0.49
            : 0.48;
  const realisticBoost = cfg.theme !== 'coaster' && cfg.theme !== 'city' && cfg.theme !== 'tunnel';
  const boostMat = new THREE.MeshBasicMaterial({
    map: boostTexture,
    transparent: true,
    opacity: boostOpacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  if (realisticBoost) {
    boostMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float boostLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(vec3(boostLuma), diffuseColor.rgb, 0.70);`
      );
    };
    boostMat.customProgramCacheKey = () => 'boost_realistic_v2';
  }
  disposables.push(boostMat);

  for (const pad of cfg.boostPads) {
    const segs = 12;
    const sCenter = pad.t * spline.totalLength;
    const sStart = sCenter - pad.length * 0.5;
    const pPos: number[] = [];
    const pUvs: number[] = [];
    const pIdx: number[] = [];
    const hw = pad.width * 0.5;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const f = spline.getFrameAtDistance(sStart + u * pad.length);
      const lift = 0.06;
      const pl = f.pos.clone().addScaledVector(f.right, pad.d - hw).addScaledVector(f.up, lift);
      const pr = f.pos.clone().addScaledVector(f.right, pad.d + hw).addScaledVector(f.up, lift);
      pPos.push(pl.x, pl.y, pl.z, pr.x, pr.y, pr.z);
      pUvs.push(0, u * 1.4, 1, u * 1.4);
      if (i < segs) {
        const a = i * 2;
        pIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(pUvs, 2));
    geo.setIndex(pIdx);
    group.add(new THREE.Mesh(geo, boostMat));
    disposables.push(geo);
  }

  // 3. Realistic Steel-Deck Jump Ramps
  const rampTex = createRampTexture();
  disposables.push(rampTex);
  const rampTopMat = new THREE.MeshStandardMaterial({
    map: rampTex,
    emissive: 0xffffff,
    emissiveMap: rampTex,
    emissiveIntensity: isDaytimeTrack(cfg.theme) ? 0.08 : 0.28,
    roughness: 0.48,
    metalness: 0.42,
    side: THREE.DoubleSide,
  });
  const rampSideMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  disposables.push(rampTopMat, rampSideMat);

  for (const ramp of cfg.jumpRamps) {
    const segs = 20;
    const sStart = ramp.tStart * spline.totalLength;
    const sLen = (ramp.tEnd - ramp.tStart) * spline.totalLength;
    const hw = halfW * ramp.widthRatio;

    const topPos: number[] = [];
    const topUv: number[] = [];
    const topIdx: number[] = [];
    const sidePos: number[] = [];
    const sideIdx: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const f = spline.getFrameAtDistance(sStart + u * sLen);
      const h = ramp.height * Math.pow(u, 1.65) + 0.06;

      const tl = f.pos.clone().addScaledVector(f.right, -hw).addScaledVector(f.up, h);
      const tr = f.pos.clone().addScaledVector(f.right, hw).addScaledVector(f.up, h);
      const bl = f.pos.clone().addScaledVector(f.right, -hw);
      const br = f.pos.clone().addScaledVector(f.right, hw);

      topPos.push(tl.x, tl.y, tl.z, tr.x, tr.y, tr.z);
      topUv.push(0, u, 1, u);
      sidePos.push(bl.x, bl.y, bl.z, tl.x, tl.y, tl.z, br.x, br.y, br.z, tr.x, tr.y, tr.z);

      if (i < segs) {
        const a = i * 2;
        topIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        const sa = i * 4;
        const sb = sa + 4;
        sideIdx.push(sa + 0, sa + 1, sb + 0, sa + 1, sb + 1, sb + 0);
        sideIdx.push(sa + 2, sb + 2, sa + 3, sa + 3, sb + 2, sb + 3);
      }
    }
    const lastIdx = segs * 4;
    sideIdx.push(lastIdx + 0, lastIdx + 2, lastIdx + 1, lastIdx + 1, lastIdx + 2, lastIdx + 3);

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    topGeo.setIndex(topIdx);
    topGeo.computeVertexNormals();
    group.add(new THREE.Mesh(topGeo, rampTopMat));
    disposables.push(topGeo);

    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sideGeo.setIndex(sideIdx);
    sideGeo.computeVertexNormals();
    group.add(new THREE.Mesh(sideGeo, rampSideMat));
    disposables.push(sideGeo);
  }

  // 4. Realistic F1 / GT Circuit Start-Finish Line & Steel Truss Gantry
  // For Sector / License routes, anchor the start gantry at routeMarkers.startT and place a dedicated
  // golden finish gate at routeMarkers.endT plus cyan laser checkpoint gates along the sector!
  const routeMarkers = options?.routeMarkers;
  const startS = routeMarkers ? routeMarkers.startT * spline.totalLength : 0;
  const startFrame = spline.getFrameAtDistance(startS);
  const startTex = createStartFinishTexture();
  disposables.push(startTex);

  const finishLineGeo = new THREE.PlaneGeometry(cfg.roadWidth - 1.2, 5.8);
  const finishLineMat = new THREE.MeshStandardMaterial({
    map: startTex,
    roughness: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
  const startQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(startFrame.right, startFrame.up, startFrame.tangent.clone().negate())
  );
  finishLine.position.copy(startFrame.pos).addScaledVector(startFrame.up, 0.05);
  finishLine.quaternion.copy(startQuat);
  finishLine.rotateX(-Math.PI / 2);
  group.add(finishLine);
  disposables.push(finishLineGeo, finishLineMat);

  const gantry = new THREE.Group();
  gantry.position.copy(startFrame.pos);
  gantry.quaternion.copy(startQuat);

  // Open-lattice F1 / GT space-frame steel truss gantry (replaces blocky boxes across ALL tracks)
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.82,
    roughness: 0.32,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    metalness: 0.58,
    roughness: 0.36,
  });
  const concreteFootMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.86,
    metalness: 0.06,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.52,
    metalness: 0.15,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.35,
    toneMapped: false,
  });
  disposables.push(trussMat, housingMat, concreteFootMat, hazardMat, beaconMat);

  const gantryH = 12.6;
  const spanHalf = halfW + (rural ? 1.1 : 1.45);
  const towerW = 1.4;
  const towerD = 1.6;
  const bridgeBottomY = gantryH - 2.25;
  const bridgeTopY = gantryH;
  const bridgeSpan = spanHalf * 2 + towerW;

  // Build merged open-lattice steel truss geometry (columns + horizontal Warren truss + diagonals + handrails)
  const trussParts: THREE.BufferGeometry[] = [];
  const pushStrut = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, thickness: number) => {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) return;
    const g = new THREE.BoxGeometry(thickness, len, thickness);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
    trussParts.push(g);
  };

  // Left & Right vertical open-lattice truss towers
  const footH = 1.35;
  const towerBays = 6;
  const bayH = (bridgeBottomY - footH) / towerBays;
  for (const side of [-1, 1]) {
    const cx = side * spanHalf;
    const hwT = towerW * 0.5;
    const hdT = towerD * 0.5;
    // 4 vertical steel corner chords
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushStrut(cx + sx * hwT, footH, sz * hdT, cx + sx * hwT, bridgeTopY + 0.15, sz * hdT, 0.17);
      }
    }
    // Horizontal collars & alternating diagonal X-braces on all 4 tower faces
    for (let k = 0; k <= towerBays; k++) {
      const y0 = footH + k * bayH;
      pushStrut(cx - hwT, y0, hdT, cx + hwT, y0, hdT, 0.11);
      pushStrut(cx - hwT, y0, -hdT, cx + hwT, y0, -hdT, 0.11);
      pushStrut(cx - hwT, y0, -hdT, cx - hwT, y0, hdT, 0.11);
      pushStrut(cx + hwT, y0, -hdT, cx + hwT, y0, hdT, 0.11);
      if (k < towerBays) {
        const y1 = y0 + bayH;
        const flip = k % 2 === 0 ? 1 : -1;
        pushStrut(cx - flip * hwT, y0, hdT, cx + flip * hwT, y1, hdT, 0.09);
        pushStrut(cx + flip * hwT, y0, -hdT, cx - flip * hwT, y1, -hdT, 0.09);
        pushStrut(cx - hwT, y0, -flip * hdT, cx - hwT, y1, flip * hdT, 0.09);
        pushStrut(cx + hwT, y0, flip * hdT, cx + hwT, y1, -flip * hdT, 0.09);
      }
    }
  }

  // Overhead horizontal space-frame truss bridge
  const bHalfX = bridgeSpan * 0.5;
  const bHalfZ = towerD * 0.52;
  for (const sy of [bridgeBottomY, bridgeTopY]) {
    for (const sz of [-bHalfZ, bHalfZ]) {
      pushStrut(-bHalfX, sy, sz, bHalfX, sy, sz, 0.19);
    }
  }
  const hBays = Math.max(10, Math.round(bridgeSpan / 2.2));
  const hStep = bridgeSpan / hBays;
  for (let i = 0; i <= hBays; i++) {
    const x0 = -bHalfX + i * hStep;
    pushStrut(x0, bridgeBottomY, bHalfZ, x0, bridgeTopY, bHalfZ, 0.11);
    pushStrut(x0, bridgeBottomY, -bHalfZ, x0, bridgeTopY, -bHalfZ, 0.11);
    pushStrut(x0, bridgeBottomY, -bHalfZ, x0, bridgeBottomY, bHalfZ, 0.10);
    pushStrut(x0, bridgeTopY, -bHalfZ, x0, bridgeTopY, bHalfZ, 0.10);
    if (i < hBays) {
      const x1 = x0 + hStep;
      const up = i % 2 === 0;
      pushStrut(x0, up ? bridgeBottomY : bridgeTopY, bHalfZ, x1, up ? bridgeTopY : bridgeBottomY, bHalfZ, 0.095);
      pushStrut(x0, up ? bridgeTopY : bridgeBottomY, -bHalfZ, x1, up ? bridgeBottomY : bridgeTopY, -bHalfZ, 0.095);
      pushStrut(x0, bridgeBottomY, up ? -bHalfZ : bHalfZ, x1, bridgeBottomY, up ? bHalfZ : -bHalfZ, 0.085);
    }
  }
  // Upper maintenance catwalk safety handrail
  pushStrut(-bHalfX, bridgeTopY + 0.95, -bHalfZ, bHalfX, bridgeTopY + 0.95, -bHalfZ, 0.075);
  pushStrut(-bHalfX, bridgeTopY + 0.95, bHalfZ, bHalfX, bridgeTopY + 0.95, bHalfZ, 0.075);
  for (let i = 0; i <= hBays; i += 2) {
    const x0 = -bHalfX + i * hStep;
    pushStrut(x0, bridgeTopY, -bHalfZ, x0, bridgeTopY + 0.95, -bHalfZ, 0.07);
    pushStrut(x0, bridgeTopY, bHalfZ, x0, bridgeTopY + 0.95, bHalfZ, 0.07);
  }
  const mergedTrussGeo = mergeGeometries(trussParts, false);
  for (const p of trussParts) p.dispose();
  if (!mergedTrussGeo) throw new Error('Failed to merge gantry truss geometry');
  disposables.push(mergedTrussGeo);

  const trussMesh = new THREE.Mesh(mergedTrussGeo, trussMat);
  trussMesh.castShadow = true;
  trussMesh.receiveShadow = true;
  gantry.add(trussMesh);

  // Tapered concrete base footings & hazard base collar
  const footGeo = new THREE.BoxGeometry(towerW + 0.75, footH + (rural ? 0.24 : 0), towerD + 0.85);
  const footTrimGeo = new THREE.BoxGeometry(towerW + 0.82, 0.24, towerD + 0.92);
  disposables.push(footGeo, footTrimGeo);
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(footGeo, concreteFootMat);
    foot.position.set(side * spanHalf, footH * 0.5, 0);
    foot.castShadow = true;
    foot.receiveShadow = true;
    const collar = new THREE.Mesh(footTrimGeo, hazardMat);
    collar.position.set(side * spanHalf, footH - 0.18, 0);
    gantry.add(foot, collar);
  }

  // Crisp metallic circuit branding fascia board centered on the truss
  const fasciaCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let fasciaTex: THREE.CanvasTexture | null = null;
  if (fasciaCanvas) {
    fasciaCanvas.width = 1024;
    fasciaCanvas.height = 160;
    const fctx = fasciaCanvas.getContext('2d');
    if (fctx) {
      const grad = fctx.createLinearGradient(0, 0, 1024, 0);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(0.5, '#1e293b');
      grad.addColorStop(1, '#0f172a');
      fctx.fillStyle = grad;
      fctx.fillRect(0, 0, 1024, 160);
      // Subtle diagonal motorsport speed stripes on ends
      fctx.fillStyle = '#06b6d4';
      for (let k = 0; k < 4; k++) {
        fctx.beginPath();
        fctx.moveTo(26 + k * 24, 160);
        fctx.lineTo(54 + k * 24, 0);
        fctx.lineTo(68 + k * 24, 0);
        fctx.lineTo(40 + k * 24, 160);
        fctx.fill();
        fctx.beginPath();
        fctx.moveTo(998 - k * 24, 160);
        fctx.lineTo(970 - k * 24, 0);
        fctx.lineTo(956 - k * 24, 0);
        fctx.lineTo(984 - k * 24, 160);
        fctx.fill();
      }
      fctx.fillStyle = '#38bdf8';
      fctx.fillRect(0, 0, 1024, 8);
      fctx.fillStyle = '#f59e0b';
      fctx.fillRect(0, 152, 1024, 8);
      fctx.fillStyle = '#f8fafc';
      fctx.font = '700 62px "Segoe UI", Arial, sans-serif';
      fctx.textAlign = 'center';
      fctx.textBaseline = 'middle';
      fctx.fillText('NEON APEX  //  START · FINISH', 512, 82);
    }
    fasciaTex = new THREE.CanvasTexture(fasciaCanvas);
    fasciaTex.colorSpace = THREE.SRGBColorSpace;
    fasciaTex.anisotropy = 4;
    disposables.push(fasciaTex);
  }
  const fasciaMat = new THREE.MeshStandardMaterial({
    map: fasciaTex ?? undefined,
    color: fasciaTex ? 0xffffff : 0x1e293b,
    metalness: 0.42,
    roughness: 0.42,
  });
  const fasciaW = Math.min(cfg.roadWidth * 0.72, 18.5);
  const fasciaGeo = new THREE.BoxGeometry(fasciaW, 1.55, 0.24);
  disposables.push(fasciaMat, fasciaGeo);
  const frontFascia = new THREE.Mesh(fasciaGeo, fasciaMat);
  frontFascia.position.set(0, bridgeTopY - 0.85, bHalfZ + 0.14);
  const backFascia = new THREE.Mesh(fasciaGeo, fasciaMat);
  backFascia.position.set(0, bridgeTopY - 0.85, -(bHalfZ + 0.14));
  gantry.add(frontFascia, backFascia);

  // Suspended hooded F1 start-light gantry bar below truss
  const lightBarY = bridgeBottomY - 0.92;
  const podBoxGeo = new THREE.BoxGeometry(12.2, 1.38, 0.72);
  const podBox = new THREE.Mesh(podBoxGeo, housingMat);
  podBox.position.set(0, lightBarY, bHalfZ * 0.65);
  gantry.add(podBox);
  const hangerGeo = new THREE.BoxGeometry(0.14, 1.05, 0.14);
  for (const hx of [-4.8, 0, 4.8]) {
    const hanger = new THREE.Mesh(hangerGeo, trussMat);
    hanger.position.set(hx, bridgeBottomY - 0.35, bHalfZ * 0.65);
    gantry.add(hanger);
  }
  // Twin corner aviation beacons on upper gantry
  const beaconGeo = new THREE.SphereGeometry(0.24, 10, 8);
  for (const side of [-1, 1]) {
    const b = new THREE.Mesh(beaconGeo, beaconMat);
    b.position.set(side * spanHalf, bridgeTopY + 1.15, 0);
    gantry.add(b);
  }
  disposables.push(podBoxGeo, hangerGeo, beaconGeo);

  const countdownLights: THREE.MeshStandardMaterial[] = [];
  const podGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.22, 18);
  podGeo.rotateX(Math.PI / 2);
  const visorGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.58, 18, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
  visorGeo.rotateX(Math.PI / 2);
  const visorMat = new THREE.MeshStandardMaterial({ color: 0x0b1120, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });
  disposables.push(podGeo, visorGeo, visorMat);
  for (let i = 0; i < 4; i++) {
    const podMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a22,
      emissive: 0x000000,
      emissiveIntensity: 0,
      toneMapped: false,
    });
    countdownLights.push(podMat);
    disposables.push(podMat);
    const px = (i - 1.5) * 2.85;
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(px, lightBarY, bHalfZ * 0.65 + 0.34);
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(px, lightBarY, bHalfZ * 0.65 + 0.48);
    gantry.add(pod, visor);
  }
  group.add(gantry);

  // 4B. Dedicated Sector Finish Gate & Checkpoint Arches (when running an open A->B route on a closed parent track)
  if (routeMarkers) {
    const endFrame = spline.getFrameAtDistance(routeMarkers.endT * spline.totalLength);
    const endQuat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(endFrame.right, endFrame.up, endFrame.tangent.clone().negate())
    );
    const endStrip = new THREE.Mesh(finishLineGeo, finishLineMat);
    endStrip.position.copy(endFrame.pos).addScaledVector(endFrame.up, 0.06);
    endStrip.quaternion.copy(endQuat);
    endStrip.rotateX(-Math.PI / 2);
    group.add(endStrip);

    const endArchGroup = new THREE.Group();
    endArchGroup.position.copy(endFrame.pos);
    endArchGroup.quaternion.copy(endQuat);

    const goldGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfbbf24).multiplyScalar(1.8),
      toneMapped: false,
    });
    const endTruss = new THREE.Mesh(mergedTrussGeo, trussMat);
    const endGlowGeo = new THREE.BoxGeometry(cfg.roadWidth + 1.6, 0.42, 0.48);
    const endGlow = new THREE.Mesh(endGlowGeo, goldGlowMat);
    endGlow.position.set(0, bridgeBottomY - 0.35, bHalfZ + 0.25);
    endArchGroup.add(endTruss, endGlow);
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(footGeo, concreteFootMat);
      foot.position.set(side * spanHalf, footH * 0.5, 0);
      endArchGroup.add(foot);
    }
    group.add(endArchGroup);
    disposables.push(goldGlowMat, endGlowGeo);

    // Translucent cyan laser checkpoint arches
    if (routeMarkers.checkpointTs.length > 0) {
      const cpPillarGeo = new THREE.BoxGeometry(0.7, 10.5, 0.7);
      const cpBeamGeo = new THREE.BoxGeometry(cfg.roadWidth + 2.6, 0.55, 0.55);
      const cpMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x00f2ff).multiplyScalar(1.6),
        transparent: true,
        opacity: 0.78,
        toneMapped: false,
      });
      disposables.push(cpPillarGeo, cpBeamGeo, cpMat);

      for (const cpT of routeMarkers.checkpointTs) {
        const cf = spline.getFrameAtDistance(cpT * spline.totalLength);
        const cq = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(cf.right, cf.up, cf.tangent.clone().negate())
        );
        const cg = new THREE.Group();
        cg.position.copy(cf.pos);
        cg.quaternion.copy(cq);
        const pl = new THREE.Mesh(cpPillarGeo, cpMat);
        pl.position.set(-(halfW + 1.0), 5.25, 0);
        const pr = new THREE.Mesh(cpPillarGeo, cpMat);
        pr.position.set(halfW + 1.0, 5.25, 0);
        const bm = new THREE.Mesh(cpBeamGeo, cpMat);
        bm.position.set(0, 10.4, 0);
        cg.add(pl, pr, bm);
        group.add(cg);
      }
    }
  }

  yield;
  // 5. Realistic Curved Highway Cobra-Head LED Streetlamps (InstancedMesh!)
  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qFlipY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const qLeft = new THREE.Quaternion();

  const poleOut = rural ? 1.08 : 0.9;
  const xPoleFromLens = 3.2 + poleOut;

  // Build merged 6-segment curved swan-neck arm + chamfered dark metallic cobra-head shell
  // anchored at the exact optical lens origin (0, 0, 0) with +X pointing toward the outer pole.
  const buildCobraArmHousingGeometry = (): THREE.BufferGeometry => {
    const parts: THREE.BufferGeometry[] = [];
    const armCol = new THREE.Color(0x64748b);
    const hoodCol = new THREE.Color(0x303b49);
    const pushColored = (geo: THREE.BufferGeometry, col: THREE.Color) => {
      const nonIdx = geo.index ? geo.toNonIndexed() : geo;
      if (nonIdx !== geo) geo.dispose();
      const count = nonIdx.getAttribute('position').count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
      }
      nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(nonIdx);
    };
    const pushBox = (w: number, h: number, d: number, x: number, y: number, z: number, col: THREE.Color) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      pushColored(g, col);
    };

    // Chamfered cobra-head shell enclosing a 35mm-recessed 1.22 x 0.43 m downward lens aperture
    pushBox(1.48, 0.13, 0.56, 0.08, 0.135, 0, hoodCol); // main hood body
    pushBox(1.16, 0.075, 0.42, 0.14, 0.23, 0, hoodCol); // upper aerodynamic crown
    pushBox(1.38, 0.095, 0.055, 0.02, 0.025, 0.245, hoodCol); // +Z side baffle (bottom y = -0.0225)
    pushBox(1.38, 0.095, 0.055, 0.02, 0.025, -0.245, hoodCol); // -Z side baffle
    pushBox(0.08, 0.095, 0.54, -0.64, 0.025, 0, hoodCol); // front nose baffle
    pushBox(0.32, 0.15, 0.42, 0.78, 0.06, 0, hoodCol); // rear neck collar

    // 6-segment swept curved arm from cobra neck (0.86, 0.10) arching cleanly into outer pole (xPoleFromLens, -0.35)
    const armPts: THREE.Vector3[] = [];
    const segs = 6;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const x = THREE.MathUtils.lerp(0.84, xPoleFromLens, u);
      const arch = Math.sin(u * Math.PI) * 0.52;
      const y = THREE.MathUtils.lerp(0.10, -0.28, u * u) + arch;
      armPts.push(new THREE.Vector3(x, y, 0));
    }
    const yAxis = new THREE.Vector3(0, 1, 0);
    const segDir = new THREE.Vector3();
    const segMid = new THREE.Vector3();
    const segQuat = new THREE.Quaternion();
    const segMat = new THREE.Matrix4();
    const unitScale = new THREE.Vector3(1, 1, 1);
    for (let s = 0; s < segs; s++) {
      const a = armPts[s];
      const b = armPts[s + 1];
      segDir.subVectors(b, a);
      const len = segDir.length();
      const r0 = THREE.MathUtils.lerp(0.085, 0.125, s / segs);
      const r1 = THREE.MathUtils.lerp(0.085, 0.125, (s + 1) / segs);
      const cyl = new THREE.CylinderGeometry(r1, r0, len + 0.06, 6);
      segMid.addVectors(a, b).multiplyScalar(0.5);
      segQuat.setFromUnitVectors(yAxis, segDir.normalize());
      segMat.compose(segMid, segQuat, unitScale);
      cyl.applyMatrix4(segMat);
      pushColored(cyl, armCol);
    }
    // Pole mounting clamp collar
    const collar = new THREE.CylinderGeometry(0.21, 0.22, 0.44, 8);
    collar.translate(xPoleFromLens, -0.28, 0);
    pushColored(collar, armCol);

    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) throw new Error('Failed to merge cobra streetlight arm/housing geometry');
    return merged;
  };

  const poleGeo = new THREE.CylinderGeometry(0.16, 0.24, 11.2, 8);
  const armGeo = buildCobraArmHousingGeometry();
  // 3D drop-glass diffuser lens (1.24 x 0.14 x 0.42 m) protruding 7cm below cobra baffles so racing-angle
  // cameras & MipmapBloom catch a stable, jewel-like 3D glow at all distances with zero 2D cards or fog cones.
  const headGeo = new THREE.BoxGeometry(1.24, 0.14, 0.42);
  headGeo.translate(0.01, -0.025, 0);

  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.78,
    roughness: 0.34,
  });
  const armHousingMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.72,
    roughness: 0.38,
  });
  // Pure 3D HDR emissive luminaire lens (triggers natural tight MipmapBloom with zero fake 2D billboard halos or mist cones)
  const lensHdrGain = lamps.style.dusk ? 3.4 : cyber ? 3.85 : 4.15;
  const lampLensMat = !lamps.style.enabled
    ? new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.35 })
    : new THREE.MeshBasicMaterial({
        color: new THREE.Color(lamps.style.lensColor).multiplyScalar(lensHdrGain),
        toneMapped: false,
      });
  disposables.push(poleGeo, armGeo, headGeo, lampPoleMat, armHousingMat, lampLensMat);
  const totalLamps = lamps.stations.length * 2;
  const poleInst = new THREE.InstancedMesh(poleGeo, lampPoleMat, totalLamps);
  poleInst.name = 'streetlight_poles';
  const armInst = new THREE.InstancedMesh(armGeo, armHousingMat, totalLamps);
  const headInst = new THREE.InstancedMesh(headGeo, lampLensMat, totalLamps);
  headInst.name = 'streetlight_lenses';

  let lIdx = 0;
  for (const station of lamps.stations) {
    const f = spline.samples[station.sample];
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    q.setFromRotationMatrix(basisMat);
    qLeft.copy(q).multiply(qFlipY);

    for (const side of [-1, 1] as const) {
      // Pole sitting outside barrier
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW + poleOut))
        .addScaledVector(f.up, rural ? 5.49 : urban ? 5.565 : 5.6);
      dummy.quaternion.copy(q);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(lIdx, dummy.matrix);

      // Curved swan-neck arm + chamfered dark cobra-head housing anchored around optical lens
      // (rotated 180 deg around local Y on left side so determinant stays +1)
      const lensAnchor = side < 0 ? station.left : station.right;
      dummy.position.copy(lensAnchor);
      dummy.quaternion.copy(side < 0 ? qLeft : q);
      dummy.updateMatrix();
      armInst.setMatrixAt(lIdx, dummy.matrix);

      // Recessed downward-only 3D luminaire lens shares the exact lens anchor & left/right housing orientation.
      dummy.position.copy(lensAnchor);
      dummy.quaternion.copy(side < 0 ? qLeft : q);
      dummy.updateMatrix();
      headInst.setMatrixAt(lIdx, dummy.matrix);
      lIdx++;
    }
  }
  group.add(poleInst, armInst, headInst);

  // 6. Futuristic Overhead Expressway Sign Gantries (Original Fictional Circuit Landmarks)
  const signMeta: Record<string, [string, string, string]> = {
    city: ['霓虹湾岸  NEON BAY', 'SKYLINE HARBOR EXPRESSWAY', '#008747'],
    'monaco-harbor': ['翡翠海港  EMERALD GP', 'MARINA BAY · LOW-BANK HAIRPINS', '#035388'],
    bridge: ['海湾大橋  BAY BRIDGE', 'HYPERION COASTAL EXPWY', '#035388'],
    tunnel: ['地下幹線  SUB-ZERO', 'REACTOR EXPRESS TUNNEL', '#008747'],
    mountain: ['苍松夜岭  SHADOW PINE', 'DOWNHILL HAIRPINS AHEAD', '#008747'],
    island: ['极境环岛  APEX ISLAND', '11.9KM GRAND COASTAL LOOP', '#035388'],
    manx: ['星穹环岛  ASTRAL GP', 'GRAND RIDGE COURSE · 60.7 KM', '#991b1b'],
    nujiang: ['赤崖72拐  SKYWAY 72', 'CLOUD PASS 4658M · HAIRPIN TOUGE', '#008747'],
    fjord: ['极光星湾  AURORA FJORD', '20.8KM RADIAL HAIRPIN LABYRINTH', '#035388'],
    akina: ['极夜苍穹  NIGHTFALL', '26.1KM SERPENTINE TOUGE · 33 S-BENDS', '#008747'],
    canyon: ['烈日红岩  REDROCK CANYON', 'SOLAR DESERT HIGHWAY · 5.4 KM', '#b45309'],
  };

  const gantrySpecs: { t: number; l1: string; l2: string; bg: string }[] =
    cfg.theme === 'island'
      ? [
          { t: 0.025, l1: '海港大道  HARBOR BAY', l2: 'WEST MARINA · GRAND ISLAND LOOP', bg: '#035388' },
          { t: 0.086, l1: '跨海悬索桥  APEX BRIDGE', l2: 'NORTH STRAIT · 34° OCEAN BOWL', bg: '#035388' },
          { t: 0.275, l1: '环岛火山峠  VOLCANIC PASS', l2: '76M SUMMIT · SWITCHBACKS AHEAD', bg: '#046a38' },
          { t: 0.502, l1: '穿山隧道  EAST CAPE TUNNEL', l2: '1.3KM VAULT · 33° BANKED BOWL', bg: '#046a38' },
          { t: 0.648, l1: '灯塔发卡弯  LIGHTHOUSE POINT', l2: 'LOW-BANK HAIRPINS · FLOWING S-CURVES', bg: '#035388' },
          { t: 0.908, l1: '环岛冲刺  APEX FINALE', l2: 'MARINA INLET JUMP · FINISH STRAIGHT', bg: '#035388' },
        ]
      : cfg.theme === 'fjord'
        ? [
            { t: 0.012, l1: '极光星湾  NORTH CROWN', l2: '20.8KM LABYRINTH · 4 NORTHERN SPIRES', bg: '#035388' },
            { t: 0.210, l1: '极冠四连发卡  CROWN SPIRES', l2: 'TIGHT 180° SEA-CLIFF HAIRPINS', bg: '#0f4c5c' },
            { t: 0.395, l1: '东礁珊瑚臂  EAST REEF', l2: 'TWIN CORAL SPURS → CALDERA HUB', bg: '#035388' },
            { t: 0.545, l1: '深渊回旋臂  ABYSS FJORD', l2: 'SOUTH SEA-ARM → SOUTHWEST CLAW', bg: '#0f4c5c' },
            { t: 0.690, l1: '西南巨钳弯  CLAW BAY', l2: 'TECHNICAL HOOKED HAIRPIN LOOP', bg: '#035388' },
            { t: 0.855, l1: '西月三连角  WEST CRESCENTS', l2: '3 SWEEPING HORNS → AURORA FINISH', bg: '#0f4c5c' },
          ]
      : cfg.theme === 'akina'
        ? [
            { t: 0.012, l1: '极夜苍穹  APEX NIGHTFALL', l2: 'CRATER LAKE SUMMIT · 26.1KM TOUGE', bg: '#046a38' },
            { t: 0.076, l1: '苍穹夜岭  32° 悬崖俯冲', l2: 'EXTREME BANKED SERPENTINE AHEAD', bg: '#046a38' },
            { t: 0.132, l1: '北岭飞瀑蛇道  35° BOWLS', l2: '9-BEND ROLLERCOASTER PYTHON ESSES', bg: '#046a38' },
            { t: 0.258, l1: '苍松悬崖急降  34° PLUNGE', l2: 'STEEP BANKED CANYON SWITCHBACKS', bg: '#046a38' },
            { t: 0.362, l1: '暗夜五连发卡  35° MAX', l2: '33° / 18° / 9° / 35° / 32° HAIRPINS', bg: '#991b1b' },
            { t: 0.495, l1: '山谷俯冲蛇道  34° ESSES', l2: 'BANKED DESCENT → MIST VALLEY', bg: '#046a38' },
            { t: 0.580, l1: '云谷大直道  VALLEY EXPWY', l2: '2.45KM SUPER-STRAIGHT · TUNNEL & JUMP', bg: '#035388' },
            { t: 0.708, l1: '赤焰峡谷过山车  35° ESSES', l2: 'HIGH-SPEED BANKED CANYON ROLLERCOASTER', bg: '#046a38' },
            { t: 0.842, l1: '西壁冲天梯  34° CLIMB', l2: 'STEEP UPHILL BANKED SERPENTINE', bg: '#046a38' },
            { t: 0.916, l1: '高岭穿山大直道  TURBO CLIMB', l2: 'TUNNEL & CREST JUMP → 33° FINAL BOWL', bg: '#035388' },
            { t: 0.986, l1: '苍穹山顶冲线  APEX FINISH', l2: '33° SLINGSHOT → SUMMIT TOWER FINISH', bg: '#991b1b' },
          ]
      : cfg.theme === 'nujiang'
        ? [
            { t: 0.016, l1: '云顶垭口  4658M', l2: 'CRIMSON 72 BENDS · HAIRPIN DESCENT', bg: '#046a38' },
            { t: 0.165, l1: '赤崖72拐  连续发卡弯', l2: 'STACKED Z-SWITCHBACKS · DRIFT ZONE', bg: '#991b1b' },
            { t: 0.325, l1: '悬崖观景台  OVERLOOK', l2: 'STEEP 180° HAIRPINS → EMERALD GORGE', bg: '#046a38' },
            { t: 0.488, l1: '碧渊峡谷铁桥  3100M', l2: 'CANYON RIVER CROSSING · TUNNEL AHEAD', bg: '#035388' },
            { t: 0.695, l1: '西壁盘山天路  CLIMB', l2: '5 UPHILL HAIRPINS → CLOUD PASS 4658M', bg: '#046a38' },
            { t: 0.918, l1: '云顶冲刺  SUMMIT', l2: 'FINAL SWITCHBACKS → SKYWAY GRANDSTAND', bg: '#991b1b' },
          ]
      : cfg.theme === 'manx'
        ? [
            { t: 0.012, l1: '星港起点  ASTRAL START', l2: 'ASTRAL ISLAND GP · 60.7 KM', bg: '#991b1b' },
            { t: 0.090, l1: '晨曦直道  DAWN STRAIGHT', l2: 'OVERDRIVE ZONE · RIDGE CASTLE AHEAD', bg: '#065f46' },
            { t: 0.160, l1: '翠谷弯道  EMERALD GLEN', l2: 'WOODED VALLEY S-BENDS AHEAD', bg: '#065f46' },
            { t: 0.252, l1: '风脊冲顶  WIND RIDGE', l2: 'RIDGE OVERDRIVE · CREST JUMP AHEAD', bg: '#991b1b' },
            { t: 0.328, l1: '石墙古镇  STONE VILLAGE', l2: 'STONE WALL CHICANE → COASTAL STRAIGHT', bg: '#065f46' },
            { t: 0.384, l1: '飞跃拱桥  ARCH BRIDGE', l2: 'HIGH-SPEED HUMPBACK FLYING JUMP!', bg: '#991b1b' },
            { t: 0.438, l1: '极速长廊  HYPER CORRIDOR', l2: '3.5KM FLAT-OUT · HYPER OVERDRIVE II', bg: '#065f46' },
            { t: 0.515, l1: '北岸广场  NORTH HARBOR', l2: 'COUNTRY S-BENDS → HARBOR SQUARE', bg: '#065f46' },
            { t: 0.570, l1: '北岭发卡弯  NORTH HAIRPIN', l2: '180° TURN · GATEWAY TO SKY PEAK', bg: '#991b1b' },
            { t: 0.618, l1: '天脊盘山路  SKY RIDGE RD', l2: 'CLIFFSIDE SWITCHBACKS → HIGHLAND VIEW', bg: '#065f46' },
            { t: 0.674, l1: '云岭超频道  CLOUD MILE', l2: 'HIGH-ALTITUDE OVERDRIVE → RIDGE SWEEP', bg: '#065f46' },
            { t: 0.774, l1: '穹顶峰顶  APEX HEIGHT', l2: '422M SUMMIT · CREST JUMP AHEAD', bg: '#991b1b' },
            { t: 0.822, l1: '疾风弯道  WINDY CORNER', l2: '28° MOORLAND PLUNGE → HIGHLAND GATE', bg: '#065f46' },
            { t: 0.892, l1: '暮光回头弯  TWILIGHT BEND', l2: 'CLASSIC BANKED CORNER → VALLEY DROP', bg: '#991b1b' },
            { t: 0.962, l1: '星港终弯  FINAL BEND', l2: 'FINAL HAIRPIN → ASTRAL GRANDSTAND', bg: '#065f46' },
          ]
        : cfg.theme === 'dune'
          ? [
              { t: 0.022, l1: '黄金金字塔  SOLAR PYRAMID', l2: 'GLASS ATRIUM DRIVE-THROUGH · JUMP AHEAD', bg: '#92400e' },
              { t: 0.275, l1: '绿洲镜湖碗弯  OASIS BOWL', l2: '32° TURQUOISE MIRROR LAKE SWEEP', bg: '#0f766e' },
              { t: 0.565, l1: '方尖碑长廊  OBELISK RUN', l2: 'HOVER MONOLITH S-CURVES → TWIN PYRAMIDS', bg: '#92400e' },
            ]
          : cfg.theme === 'sakura'
            ? [
                { t: 0.018, l1: '樱花谷启程  SAKURA CLIMB', l2: '3-TIER BLOSSOM SWITCHBACKS → +124M PEAK', bg: '#9d174d' },
                { t: 0.265, l1: '二合目云海廊  TIER 2 PASS', l2: '24° BANKED HAIRPINS · ABOVE THE CLOUDS', bg: '#0369a1' },
                { t: 0.555, l1: '云顶五重塔  SUMMIT 138M', l2: 'FUJI PANORAMA JUMP → RIDGE DESCENT', bg: '#9d174d' },
              ]
            : cfg.theme === 'coaster'
              ? [
                  { t: 0.025, l1: '360° 垂直大回环  VERTICAL LOOP', l2: '146M SKY APEX · FULL THROTTLE INVERTED!', bg: '#7e22ce' },
                  { t: 0.325, l1: '星穹螺旋塔  360° SKY HELIX', l2: '34° BANKED SPIRAL CLIMB · +68M ALTITUDE', bg: '#0369a1' },
                  { t: 0.705, l1: '星光俯冲高架  SKYWAY PLUNGE', l2: 'HIGH-ALTITUDE JUMP → STARLIGHT FINISH', bg: '#be185d' },
                ]
              : [0.16, 0.48, 0.78].map((t) => {
          const [sL1, sL2, sBg] = signMeta[cfg.id] ?? signMeta[cfg.theme] ?? signMeta.city;
          return { t, l1: sL1, l2: sL2, bg: sBg };
        });

  const signBoardGeo = new THREE.BoxGeometry(14.5, 4.1, 0.3);
  const gLegGeo = new THREE.BoxGeometry(rural ? 0.62 : 0.95, rural ? 13.74 : 13.5, 0.95);
  const gBeamGeo = new THREE.BoxGeometry(cfg.roadWidth + 3.8, 0.9, 0.9);
  disposables.push(signBoardGeo, gLegGeo, gBeamGeo);

  const signMatCache = new Map<string, THREE.MeshStandardMaterial>();
  // Skip fixed forward-only landmark gantries on Reverse variants (curvature-driven corner boards still rebuild cleanly!)
  for (const spec of cfg.isReverseVariant ? [] : gantrySpecs) {
    if (spline.isInTunnel(spec.t)) continue;
    const key = `${spec.l1}|${spec.l2}|${spec.bg}`;
    let signMat = signMatCache.get(key);
    if (!signMat) {
      const signTex = createHighwaySignTexture(spec.l1, spec.l2, spec.bg);
      signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: isDaytimeTrack(cfg.theme) ? 0.12 : 0.40,
        roughness: 0.52,
      });
      signMatCache.set(key, signMat);
      disposables.push(signTex, signMat);
    }

    const f = spline.getFrameAtDistance(spec.t * spline.totalLength);
    const sg = new THREE.Group();
    sg.position.copy(f.pos);
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    sg.quaternion.setFromRotationMatrix(basisMat);

    const legL = new THREE.Mesh(gLegGeo, trussMat);
    legL.position.set(-(halfW + (rural ? 1 : 1.3)), 6.75, 0);
    const legR = new THREE.Mesh(gLegGeo, trussMat);
    legR.position.set(halfW + 1.3, 6.75, 0);
    const beam = new THREE.Mesh(gBeamGeo, trussMat);
    beam.position.set(0, 12.8, 0);
    const board = new THREE.Mesh(signBoardGeo, signMat);
    board.position.set(0, 11.4, 0.5);
    board.castShadow = true;

    sg.add(legL, legR, beam, board);
    group.add(sg);
  }

  // 7. Reflective Yellow/Black Steel Corner Chevron Posts + 150m / 100m / 50m Braking/Drift Distance Boards!
  const tougeSign = cfg.theme === 'akina' || cfg.theme === 'mountain';
  const duskSign = cfg.theme === 'bridge' || cfg.theme === 'island';
  const chevronTex = createChevronBannerTexture();
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    emissive: 0xfacc15,
    emissiveMap: chevronTex,
    emissiveIntensity: tougeSign ? 0.28 : duskSign ? 0.25 : 0.22,
    roughness: 0.3,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const chevronGeo = new THREE.PlaneGeometry(3.6, 1.45);
  const stakeGeo = new THREE.CylinderGeometry(0.075, 0.075, 2.4, 6);
  disposables.push(chevronTex, chevronMat, chevronGeo, stakeGeo);

  const chevronBoards: { pos: THREE.Vector3; quat: THREE.Quaternion; polePos: THREE.Vector3; poleQuat: THREE.Quaternion }[] = [];
  const cornerEntryIndices: { idx: number; turnSign: number }[] = [];
  let inCornerZone = false;

  const trackLenM = Math.max(1, spline.totalLength);
  const signedLoopDeltaM = (fromS: number, toS: number) => {
    let d = (toS - fromS) % trackLenM;
    if (d > trackLenM * 0.5) d -= trackLenM;
    else if (d < -trackLenM * 0.5) d += trackLenM;
    return d;
  };
  // Prevent any chevron or braking distance board from piercing a streetlight pole or sitting directly behind one.
  const isClearOfStreetlightPoles = (boardS: number, frontClearM: number, rearClearM: number) => {
    for (const st of lamps.stations) {
      const poleMinusBoard = signedLoopDeltaM(boardS, st.s);
      // poleMinusBoard < 0 means the streetlight pole stands in FRONT of the sign along approach sightline.
      if (poleMinusBoard > -frontClearM && poleMinusBoard < rearClearM) return false;
    }
    return true;
  };

  // First detect corner entry indices so 150m / 100m / 50m braking distance boards get placement priority.
  for (let i = 0; i < N; i += 6) {
    const f = spline.samples[i];
    if (f.up.y < 0.74) {
      inCornerZone = false;
      continue;
    }
    const absK = Math.abs(f.curvature);
    if (absK > 0.006) {
      if (!inCornerZone) {
        inCornerZone = true;
        cornerEntryIndices.push({ idx: i, turnSign: Math.sign(f.curvature) });
      }
    } else if (absK < 0.0045) {
      inCornerZone = false;
    }
  }

  // Place crisp 150m / 100m / 50m Braking/Drift Distance Markers FIRST (InstancedMesh: only 3 draw calls even on 30km!)
  const distPosts: THREE.Matrix4[] = [];
  const distMats: Record<number, THREE.MeshStandardMaterial> = {};
  const distMatrices: Record<number, THREE.Matrix4[]> = { 150: [], 100: [], 50: [] };
  const placedDistBoards: { s: number; outSign: number }[] = [];
  for (const m of [150, 100, 50]) {
    const dtTex = createDistanceBoardTexture(m);
    const dtMat = new THREE.MeshStandardMaterial({
      map: dtTex,
      emissive: 0xffffff,
      emissiveMap: dtTex,
      emissiveIntensity: isDaytimeTrack(cfg.theme) ? 0.0 : tougeSign ? 0.12 : duskSign ? 0.09 : 0.06,
      roughness: 0.68,
    });
    distMats[m] = dtMat;
    disposables.push(dtTex, dtMat);
  }
  const distBoardGeo = new THREE.BoxGeometry(2.8, 1.75, 0.14);
  disposables.push(distBoardGeo);

  for (const ce of cornerEntryIndices) {
    const entryS = spline.samples[ce.idx].s;
    const outSign = ce.turnSign > 0 ? -1 : 1; // place on outer braking side for optimal sightline!
    for (const distBack of [150, 100, 50]) {
      const targetS = entryS - distBack;
      let f = spline.getFrameAtDistance(targetS);
      if (Math.abs(f.curvature) > 0.008) continue; // skip if inside another corner
      // Smaller boards on the tunnel maintenance ledge clear both cable trays.
      let enclosed = urban && spline.isInTunnel(f.t);
      if (!enclosed && !isClearOfStreetlightPoles(f.s, 7.2, 2.8)) {
        let shifted = false;
        for (const shift of [4.2, -4.2, 8.2, -8.2]) {
          const cand = spline.getFrameAtDistance(targetS + shift);
          const candEnc = urban && spline.isInTunnel(cand.t);
          if (Math.abs(cand.curvature) <= 0.008 && (candEnc || isClearOfStreetlightPoles(cand.s, 7.2, 2.8))) {
            f = cand;
            enclosed = candEnc;
            shifted = true;
            break;
          }
        }
        if (!shifted) continue;
      }
      placedDistBoards.push({ s: f.s, outSign });
      dummy.position
        .copy(f.pos)
        .addScaledVector(f.right, outSign * (halfW + (enclosed ? 0.65 : rural ? 1.05 : 1.5)))
        .addScaledVector(f.up, 2.4);
      basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
      dummy.quaternion.setFromRotationMatrix(basisMat);
      dummy.scale.setScalar(enclosed ? 0.42 : 1);
      dummy.updateMatrix();
      distMatrices[distBack].push(dummy.matrix.clone());
      if (rural || urban) {
        // Match the two slopes of RoadsideGeometry's concrete verge.
        const foot = enclosed ? -0.035 * 0.65 / 0.9 : -0.035 - 0.515 * 0.6 / 2.7;
        dummy.position.addScaledVector(f.up, rural ? -1 : foot - 0.9);
      } else {
        // Sink the post 3 cm into the outer verge to cover interpolation across banked triangles.
        const foot = -0.035 - 0.515 * (1.5 - 0.9) / 2.7;
        dummy.position.addScaledVector(f.up, foot - 1.2 - 0.03);
      }
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      distPosts.push(dummy.matrix.clone());
    }
  }
  if (distPosts.length) {
    const posts = new THREE.InstancedMesh(stakeGeo, lampPoleMat, distPosts.length);
    posts.name = 'distance_board_posts';
    distPosts.forEach((m, i) => posts.setMatrixAt(i, m));
    group.add(posts);
  }
  for (const m of [150, 100, 50]) {
    const mats = distMatrices[m];
    if (mats.length === 0) continue;
    const inst = new THREE.InstancedMesh(distBoardGeo, distMats[m], mats.length);
    inst.name = `distance_board_${m}`;
    mats.forEach((mat, idx) => inst.setMatrixAt(idx, mat));
    group.add(inst);
  }

  // Place corner chevrons AFTER distance boards, yielding longitudinally (>= 11m) so chevrons never occlude 150/100/50m digits.
  const placedChevronS: { s: number; outSign: number }[] = [];
  const isClearOfDistBoards = (boardS: number, outSign: number) => {
    for (const db of placedDistBoards) {
      if (db.outSign !== outSign) continue;
      if (Math.abs(signedLoopDeltaM(boardS, db.s)) < 11.0) return false;
    }
    return true;
  };
  const isClearOfOtherChevrons = (boardS: number, outSign: number) => {
    for (const ch of placedChevronS) {
      if (ch.outSign !== outSign) continue;
      if (Math.abs(signedLoopDeltaM(boardS, ch.s)) < 4.0) return false;
    }
    return true;
  };

  for (let i = 0; i < N; i += 6) {
    const f = spline.samples[i];
    if (f.up.y < 0.74) continue;
    if (Math.abs(f.curvature) <= 0.006) continue;
    const outSign = f.curvature > 0 ? -1 : 1;
    let placedFrame = f;
    let clear =
      isClearOfStreetlightPoles(f.s, 3.6, 3.6) &&
      isClearOfDistBoards(f.s, outSign) &&
      isClearOfOtherChevrons(f.s, outSign);
    if (!clear) {
      for (const shift of [4.2, -4.2, 8.4, -8.4, 12.6, -12.6]) {
        const cand = spline.getFrameAtDistance(f.s + shift);
        const candOut = cand.curvature > 0 ? -1 : 1;
        if (
          cand.up.y >= 0.74 &&
          Math.abs(cand.curvature) > 0.0045 &&
          candOut === outSign &&
          isClearOfStreetlightPoles(cand.s, 3.6, 3.6) &&
          isClearOfDistBoards(cand.s, outSign) &&
          isClearOfOtherChevrons(cand.s, outSign)
        ) {
          placedFrame = cand;
          clear = true;
          break;
        }
      }
    }
    if (!clear) continue;
    placedChevronS.push({ s: placedFrame.s, outSign });
    const pos = placedFrame.pos
      .clone()
      .addScaledVector(placedFrame.right, outSign * (halfW + 0.90))
      .addScaledVector(placedFrame.up, 2.05);
    // Keep cylinder post (r=0.075m) cleanly behind the sign face (0.90m + 0.16m = 1.06m -> 8.5cm behind front)
    const polePos = placedFrame.pos
      .clone()
      .addScaledVector(placedFrame.right, outSign * (halfW + 1.06))
      .addScaledVector(placedFrame.up, rural ? 1.12 : urban ? 1.18 : 1.20);
    // Proper det=+1 right-handed basis for BOTH right turns (outSign=-1) and left turns (outSign=+1):
    // +X ALWAYS aligns with +tangent (arrow points forward into the curve!);
    // +Z faces inward toward the road (-outSign * right);
    // +Y = -outSign * up (180-deg roll around +Z flips the vertically symmetric >>> chevron cleanly to <<< on left turns).
    const normalIn = placedFrame.right.clone().multiplyScalar(-outSign);
    const planeX = placedFrame.tangent;
    const planeY = placedFrame.up.clone().multiplyScalar(-outSign);
    basisMat.makeBasis(planeX, planeY, normalIn);
    const boardQ = new THREE.Quaternion().setFromRotationMatrix(basisMat);
    const poleQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), placedFrame.up);
    chevronBoards.push({ pos, quat: boardQ, polePos, poleQuat: poleQ });
  }

  if (chevronBoards.length > 0) {
    const chevronInst = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronBoards.length);
    chevronInst.name = 'corner_chevrons';
    const stakeInst = new THREE.InstancedMesh(stakeGeo, lampPoleMat, chevronBoards.length);
    stakeInst.name = 'corner_chevron_posts';
    chevronBoards.forEach((b, idx) => {
      dummy.position.copy(b.pos);
      dummy.quaternion.copy(b.quat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevronInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.copy(b.polePos);
      if (!rural && !urban) dummy.quaternion.identity();
      else dummy.quaternion.copy(b.poleQuat);
      dummy.updateMatrix();
      stakeInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(chevronInst, stakeInst);
  }

  yield;
  // 8. Physically Retroreflective Cat's-Eye Highway Shoulder Studs (spatially bucketed for long circuits!)
  const studGeo = createRetroStudGeometry();
  const studMat = createRetroStudMaterial(spline.totalLength, entry);
  disposables.push(studGeo, studMat);
  const studStep = 8;
  const studCount = Math.floor(N / studStep) * 2;
  const studMatrices: THREE.Matrix4[] = [];
  const studColors: THREE.Color[] = [];
  for (let i = 0; i < N && studMatrices.length + 1 < studCount; i += studStep) {
    const f = spline.samples[i];
    const tNorm = f.s / Math.max(1, spline.totalLength);
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    q.setFromRotationMatrix(basisMat);
    for (const side of [-1, 1] as const) {
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW - 1.15)).addScaledVector(f.up, 0.008);
      dummy.quaternion.copy(q);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      studMatrices.push(dummy.matrix.clone());
      studColors.push(new THREE.Color(tNorm, side > 0 ? 1 : 0, 0));
    }
  }
  if (studMatrices.length >= 600 && spline.totalLength >= 3500) {
    buildSpatialInstancedBuckets(studGeo, studMat, studMatrices, {
      cellSize: 750,
      boundsPadding: 2.5,
      colors: studColors,
      parent: group,
      namePrefix: 'road_studs',
    });
  } else if (studMatrices.length > 0) {
    const studInst = new THREE.InstancedMesh(studGeo, studMat, studMatrices.length);
    studInst.name = 'road_studs';
    for (let i = 0; i < studMatrices.length; i++) {
      studInst.setMatrixAt(i, studMatrices[i]);
      studInst.setColorAt(i, studColors[i]);
    }
    studInst.instanceMatrix.needsUpdate = true;
    if (studInst.instanceColor) studInst.instanceColor.needsUpdate = true;
    studInst.computeBoundingSphere();
    group.add(studInst);
  }

  yield;
  // 9. Auto-Detected Hyper Straight Infinite-Nitro Zone Entry/Exit Portals + Luminous Corridor Strips
  // Hosted inside `hyperZoneGroup` (default hidden) so toggling the setting shows/hides 3D visuals instantaneously!
  const hyperZoneGroup = new THREE.Group();
  hyperZoneGroup.visible = false;
  group.add(hyperZoneGroup);

  let hyperStripMat: THREE.MeshBasicMaterial | null = null;
  if (spline.hyperZones.length > 0) {
    const entryBannerTex = createHyperZoneGateTexture(true);
    const exitBannerTex = createHyperZoneGateTexture(false);
    const entryBannerMat = new THREE.MeshBasicMaterial({ map: entryBannerTex, toneMapped: false });
    const exitBannerMat = new THREE.MeshBasicMaterial({ map: exitBannerTex, toneMapped: false });
    const entryNeonMat = new THREE.MeshBasicMaterial({ color: 0x00f2ff, toneMapped: false });
    const exitNeonMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
    const gatePillarGeo = new THREE.BoxGeometry(0.65, 11.4, 0.85);
    const gateTrimGeo = new THREE.BoxGeometry(0.26, 11.0, 0.28);
    const gateArchGeo = new THREE.BoxGeometry(cfg.roadWidth + 2.8, 0.55, 0.65);
    const gateBannerGeo = new THREE.BoxGeometry(15.2, 3.6, 0.24);
    disposables.push(
      entryBannerTex,
      exitBannerTex,
      entryBannerMat,
      exitBannerMat,
      entryNeonMat,
      exitNeonMat,
      gatePillarGeo,
      gateTrimGeo,
      gateArchGeo,
      gateBannerGeo
    );

    const placeHyperPortal = (sPos: number, isEntry: boolean) => {
      // Avoid clipping with the Start/Finish F1 truss gantry near s = 0
      const distToStart = Math.min(sPos, spline.totalLength - sPos);
      if (distToStart < 45) return;
      const tPos = sPos / spline.totalLength;
      if (spline.isInTunnel(tPos)) return;

      const f = spline.getFrameAtDistance(sPos);
      const portal = new THREE.Group();
      portal.position.copy(f.pos);
      basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
      portal.quaternion.setFromRotationMatrix(basisMat);

      const neonMat = isEntry ? entryNeonMat : exitNeonMat;
      const bannerMat = isEntry ? entryBannerMat : exitBannerMat;

      for (const side of [-1, 1] as const) {
        const p = new THREE.Mesh(gatePillarGeo, trussMat);
        p.position.set(side * (halfW + 0.95), 5.7, 0);
        const strip = new THREE.Mesh(gateTrimGeo, neonMat);
        strip.position.set(side * (halfW + 0.58), 5.7, 0.35);
        portal.add(p, strip);
      }

      const topArch = new THREE.Mesh(gateArchGeo, neonMat);
      topArch.position.set(0, 11.4, 0);
      const banner = new THREE.Mesh(gateBannerGeo, bannerMat);
      banner.position.set(0, 10.1, 0.32);
      portal.add(topArch, banner);
      hyperZoneGroup.add(portal);
    };

    // Build single merged glowing roadside strip mesh across ALL Hyper Straight Zones (1 draw call!)
    const hzStripPos: number[] = [];
    const hzStripIdx: number[] = [];
    let hzVertBase = 0;

    for (const z of spline.hyperZones) {
      placeHyperPortal(z.sStart, true);
      placeHyperPortal(z.sEnd, false);

      const segStep = Math.max(12, Math.min(28, z.length / 40));
      const segs = Math.max(8, Math.ceil(z.length / segStep));
      for (const side of [-1, 1] as const) {
        const innerD = side * (halfW - 0.85);
        const outerD = side * (halfW - 0.32);
        for (let i = 0; i <= segs; i++) {
          const sCur = z.sStart + (i / segs) * z.length;
          const f = spline.getFrameAtDistance(sCur);
          const pA = f.pos.clone().addScaledVector(f.right, innerD).addScaledVector(f.up, 0.09);
          const pB = f.pos.clone().addScaledVector(f.right, outerD).addScaledVector(f.up, 0.09);
          hzStripPos.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
          if (i < segs) {
            const a = hzVertBase + i * 2;
            hzStripIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
        hzVertBase += (segs + 1) * 2;
      }
    }

    if (hzStripIdx.length > 0) {
      const hzGeo = new THREE.BufferGeometry();
      hzGeo.setAttribute('position', new THREE.Float32BufferAttribute(hzStripPos, 3));
      hzGeo.setIndex(hzStripIdx);
      hyperStripMat = new THREE.MeshBasicMaterial({
        color: 0x00f2ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        toneMapped: false,
      });
      hyperZoneGroup.add(new THREE.Mesh(hzGeo, hyperStripMat));
      disposables.push(hzGeo, hyperStripMat);
    }
  }

  // Includes every pooled road, curb, deck and barrier slice, even initially hidden slices.
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
    obj.receiveShadow = true;
    if (
      obj.material === steelMat ||
      obj.material === trussMat ||
      obj.material === housingMat ||
      obj.material === lampPoleMat ||
      obj.material === armHousingMat ||
      obj.material === deckMat
    ) {
      obj.castShadow = true;
    }
  });
  headInst.castShadow = false;

  const setCountdownState = (stage: number) => {
    for (let i = 0; i < 4; i++) {
      const mat = countdownLights[i];
      if (stage === 0) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else if (stage >= 4) {
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 2.8;
      } else if (i < stage) {
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 2.8;
      } else {
        mat.emissive.setHex(0x220808);
        mat.emissiveIntensity = 0.2;
      }
    }
  };

  return {
    group,
    boostTexture,
    countdownLights,
    streetLightLayout: lamps,
    visibility,
    update: (dt: number, elapsed = 0) => {
      boostTexture.offset.y -= dt * 2.0;
      if (hyperStripMat && hyperZoneGroup.visible) {
        hyperStripMat.opacity = 0.62 + 0.24 * Math.sin(elapsed * 5.2);
      }
    },
    updateVisibility: (camera: THREE.Camera) => {
      visibility.update(camera);
    },
    setCountdownState,
    setHyperZonesVisible: (visible: boolean) => {
      hyperZoneGroup.visible = visible;
    },
    setDirectRenderMode: (direct: boolean) => {
      if (!lamps.style.enabled) return;
      if (lampLensMat.toneMapped !== direct) {
        lampLensMat.toneMapped = direct;
        lampLensMat.needsUpdate = true;
      }
    },
    dispose: () => {
      visibility.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
      });
      disposables.forEach((d) => d.dispose());
    },
  };
}

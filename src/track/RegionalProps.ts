import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../render/world/AerialPerspective';
import { loadWorldTexture, remapGeometryUvBand } from '../render/world/WorldMaterialLibrary';
import type { WorldResources } from './DaytimeTerrain';
import type { BiomeSurface } from './BiomeDressing';
import type { ScenerySightlines } from './ScenerySightlines';
import { forwardT } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';

/**
 * Batched regional cultural props built strictly from existing shared textures (0 KB new binary assets).
 * Wave 1: Japanese mossy Ishigaki stone retaining walls + Tōrō stone lanterns for Sakura Cloudline.
 */
export function buildSakuraRegionalProps(
  spline: TrackSpline,
  surface: BiomeSurface,
  sightlines: ScenerySightlines,
  aerial: AerialPerspectiveConfig,
  group: THREE.Group,
  resources: WorldResources,
  rand: () => number
): { wallCount: number; lanternCount: number } {
  const trimTex = loadWorldTexture('shared-trim', { repeatX: 2, repeatY: 1, anisotropy: 4 });
  const trimNorm = loadWorldTexture('shared-trim-norm', { repeatX: 2, repeatY: 1, anisotropy: 4 });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: trimTex,
    normalMap: trimNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0x8e938a,
    roughness: 0.90,
    metalness: 0.04,
    vertexColors: true,
  });
  applyAerialPerspective(stoneMat, aerial);
  resources.push(trimTex, trimNorm, stoneMat);

  // 1. Japanese Mossy Ishigaki Stone Retaining Walls on verified natural platforms (never filling viaduct voids!)
  const wallCandidates: readonly [number, number, number][] = [
    [0.036, 1, 22],
    [0.258, -1, 24],
    [0.336, -1, 22],
    [0.495, -1, 20],
    [0.520, -1, 24],
    [0.702, 1, 24],
    [0.794, 1, 22],
    [0.860, -1, 20],
  ];
  const wallGeos: THREE.BufferGeometry[] = [];
  let wallCount = 0;

  for (const [tNorm, side, length] of wallCandidates) {
    const f = spline.getFrameAtDistance(forwardT(spline, tNorm) * spline.totalLength);
    // Search outward from 26m..82m for a gentle natural terrace close to road elevation (avoiding deep viaduct troughs)
    let placed = false;
    for (const dist of [28, 36, 46, 58, 72]) {
      const wx = f.pos.x + f.flatRight.x * side * (spline.halfWidth + dist);
      const wz = f.pos.z + f.flatRight.z * side * (spline.halfWidth + dist);
      const g = surface.sample(wx, wz);
      if (!g || g.slope > 0.28 || Math.abs(g.y - f.pos.y) > 16) continue;
      if (!surface.clear(wx, wz, length * 0.55) || !sightlines.allows(wx, wz, length * 0.55)) continue;

      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      let lowY = g.y, highY = g.y;
      let valid = true;
      for (const lz of [-length * 0.5, 0, length * 0.5]) {
        for (const lx of [-1.1, 1.1]) {
          const px = wx + lx * cosY + lz * sinY;
          const pz = wz - lx * sinY + lz * cosY;
          const s = surface.sample(px, pz);
          if (!s) { valid = false; break; }
          lowY = Math.min(lowY, s.y);
          highY = Math.max(highY, s.y);
        }
        if (!valid) break;
      }
      if (!valid || highY - lowY > 2.4) continue;

      const wallVisH = 2.0 + rand() * 0.6;
      const topY = highY + wallVisH;
      const botY = lowY - 0.55;
      const totalH = topY - botY;

      const body = new THREE.BoxGeometry(2.1, totalH, length, 1, 2, 4);
      // Slight trapezoidal batter (wider base, narrower weathered stone cap) + mossy vertex tint
      const bp = body.getAttribute('position');
      const cols = new Float32Array(bp.count * 3);
      for (let i = 0; i < bp.count; i++) {
        const py = bp.getY(i);
        const u = (py + totalH * 0.5) / totalH; // 0 at base, 1 at top
        bp.setX(i, bp.getX(i) * (1.14 - 0.24 * u));
        // Subtle moss tint on top & damp stone base
        const moss = u > 0.72 ? 0.28 : u < 0.25 ? 0.16 : 0.05;
        cols[i * 3 + 0] = 0.84 - moss * 0.22;
        cols[i * 3 + 1] = 0.86 + moss * 0.14;
        cols[i * 3 + 2] = 0.80 - moss * 0.26;
      }
      body.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      body.computeVertexNormals();
      const mat4 = new THREE.Matrix4()
        .makeRotationY(yaw)
        .setPosition(wx, (topY + botY) * 0.5, wz);
      body.applyMatrix4(mat4);
      wallGeos.push(body);
      wallCount++;
      placed = true;
      break;
    }
    if (placed) continue;
  }

  if (wallGeos.length > 0) {
    const mergedWalls = mergeGeometries(wallGeos, false);
    wallGeos.forEach(g => g.dispose());
    if (mergedWalls) {
      const wallMesh = new THREE.Mesh(mergedWalls, stoneMat);
      wallMesh.name = 'sakura_ishigaki_walls';
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      group.add(wallMesh);
      resources.push(mergedWalls);
    }
  }

  // 2. Japanese Stone Lanterns (Tōrō) flanking torii approaches, pagoda terrace & lakeside overlooks (1 DrawCall!)
  const lanternParts: THREE.BufferGeometry[] = [];
  const addPart = (geo: THREE.BufferGeometry, y: number, r: number, gCol: number, b: number) => {
    geo.translate(0, y, 0);
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    if (nonIdx !== geo) geo.dispose();
    const count = nonIdx.getAttribute('position').count;
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      col[i * 3] = r; col[i * 3 + 1] = gCol; col[i * 3 + 2] = b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(col, 3));
    lanternParts.push(nonIdx);
  };
  // Authentic 6-part Tōrō silhouette (~2.9m tall, base extends -0.45m for clean slope grounding)
  addPart(new THREE.BoxGeometry(1.15, 0.85, 1.15), -0.025, 0.72, 0.76, 0.68);      // Kiso base plinth
  addPart(new THREE.CylinderGeometry(0.24, 0.29, 1.25, 8), 1.0, 0.82, 0.84, 0.79); // Sao shaft
  addPart(new THREE.BoxGeometry(0.95, 0.26, 0.95), 1.72, 0.78, 0.81, 0.75);        // Chūdai platform
  addPart(new THREE.BoxGeometry(0.56, 0.56, 0.56), 2.13, 0.98, 0.90, 0.72);        // Hibukuro firebox
  addPart(new THREE.ConeGeometry(0.95, 0.52, 4).rotateY(Math.PI * 0.25), 2.66, 0.68, 0.74, 0.66); // Kasa mossy roof
  addPart(new THREE.SphereGeometry(0.16, 6, 5), 2.98, 0.76, 0.78, 0.73);           // Hōju lotus jewel

  const lanternGeo = mergeGeometries(lanternParts, false);
  lanternParts.forEach(g => g.dispose());

  const lanternMatrices: THREE.Matrix4[] = [];
  if (lanternGeo) {
    // Curated cultural zones: start torii avenue, pagoda plaza ring, mid-pass torii, lakeside torii overlook
    const lanternSites: { x: number; z: number; yaw: number }[] = [];
    // Ring of 6 lanterns framing the Summit Pagoda terrace (60, -1205)
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.35;
      lanternSites.push({ x: 60 + Math.cos(a) * 26, z: -1205 + Math.sin(a) * 26, yaw: a });
    }
    // Approach lanterns flanking the 3 mountain torii & key scenic overlooks
    for (const tBase of [0.014, 0.030, 0.514, 0.535, 0.822, 0.846, 0.262, 0.705]) {
      const f = spline.getFrameAtDistance(forwardT(spline, tBase) * spline.totalLength);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      for (const side of [-1, 1] as const) {
        const d = spline.halfWidth + 16 + rand() * 8;
        lanternSites.push({
          x: f.pos.x + f.flatRight.x * side * d,
          z: f.pos.z + f.flatRight.z * side * d,
          yaw,
        });
      }
    }

    const dummy = new THREE.Object3D();
    for (const s of lanternSites) {
      const g = surface.sample(s.x, s.z);
      if (!g || g.slope > 0.38) continue;
      // 2.9m stone lanterns are low cultural roadside markers flanking torii approaches; only require terrain/road clearance
      if (!surface.clear(s.x, s.z, 2.2)) continue;
      const scale = 0.92 + rand() * 0.22;
      dummy.position.set(s.x, g.y - 0.05, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      lanternMatrices.push(dummy.matrix.clone());
    }

    if (lanternMatrices.length > 0) {
      const inst = new THREE.InstancedMesh(lanternGeo, stoneMat, lanternMatrices.length);
      inst.name = 'sakura_toro_lanterns';
      lanternMatrices.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.castShadow = true;
      inst.receiveShadow = true;
      group.add(inst);
      resources.push(lanternGeo);
    } else {
      lanternGeo.dispose();
    }
  }

  return { wallCount, lanternCount: lanternMatrices.length };
}

/**
 * Wave 2: Batched traditional Manx weathered dry-stone roadside walls (1 static DrawCall, 0 KB new assets).
 * Strictly skirts Snaefell viaduct (viaductFactor < 0.15), cottages/landmarks, and water, burying cleanly
 * below every sampled terrain point along each curved countryside segment.
 */
export function buildManxRegionalProps(
  spline: TrackSpline,
  sampleSurface: (x: number, z: number) => { y: number; slope: number } | null,
  waterY: number,
  sites: readonly { x: number; z: number; radius: number }[],
  viaductFactorAt: (sampleIndex: number) => number,
  stoneWallMat: THREE.Material,
  group: THREE.Group,
  resources: WorldResources,
  rand: () => number
): { wallSegments: number } {
  const wallGeos: THREE.BufferGeometry[] = [];
  const stepDist = 68; // Authentic Isle of Man TT roadside dry-stone walls with natural field-gate gaps
  const totalSteps = Math.floor(spline.totalLength / stepDist);
  let wallSegments = 0;

  for (let i = 0; i < totalSteps; i++) {
    const baseS = (i + 0.12 + rand() * 0.34) * stepDist;
    const baseIdx = Math.floor((baseS / spline.totalLength) * spline.sampleCount) % spline.sampleCount;
    const tf = forwardT(spline, spline.samples[baseIdx].t);
    // Keep Snaefell mountain climb / viaduct & immediate Douglas start/finish grandstand zone open
    if ((tf >= 0.56 && tf <= 0.915) || tf < 0.009 || tf > 0.990) continue;
    if (viaductFactorAt(baseIdx) > 0.12) continue;

    // Place cleanly along road verges (in front of cottage lawns, strictly outside guardrails!)
    for (const side of [-1, 1] as const) {
      if (rand() > 0.70) continue;
      const segLen = 22 + rand() * 18;
      const offset = side * (spline.halfWidth + 5.2 + rand() * 2.8);
      const f = spline.getFrameAtDistance(baseS);
      const cx = f.pos.x + f.flatRight.x * offset;
      const cz = f.pos.z + f.flatRight.z * offset;
      const halfSpan = segLen * 0.5;
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      const sinY = Math.sin(yaw), cosY = Math.cos(yaw);

      // Verify road clearance & zero cottage/landmark overlap
      if (spline.minHorizontalDistanceToTrack(cx, cz) < spline.halfWidth + 4.4) continue;
      if (sites.some(o => (cx - o.x) ** 2 + (cz - o.z) ** 2 < (o.radius + 3.0) ** 2)) continue;

      let lowY = Infinity, highY = -Infinity;
      let valid = true;
      for (const lz of [-halfSpan, -halfSpan * 0.5, 0, halfSpan * 0.5, halfSpan]) {
        const px = cx + lz * sinY;
        const pz = cz + lz * cosY;
        if (spline.minHorizontalDistanceToTrack(px, pz) < spline.halfWidth + 4.0) { valid = false; break; }
        const hit = sampleSurface(px, pz);
        if (!hit || hit.y <= waterY + 2.0 || hit.slope > 0.42) { valid = false; break; }
        lowY = Math.min(lowY, hit.y);
        highY = Math.max(highY, hit.y);
      }
      if (!valid || highY - lowY > 2.2) continue;

      const topY = highY + 1.35 + rand() * 0.25;
      const botY = lowY - 0.85;
      const totalH = topY - botY;

      const box = new THREE.BoxGeometry(0.92, totalH, segLen, 1, 1, 3);
      // Slight trapezoidal dry-stone batter (wider base, narrower weathered stone coping)
      const bp = box.getAttribute('position');
      for (let vi = 0; vi < bp.count; vi++) {
        const u = (bp.getY(vi) + totalH * 0.5) / totalH;
        bp.setX(vi, bp.getX(vi) * (1.16 - 0.28 * u));
      }
      // Map directly to Band 2 (British dry-stone masonry) of shared-trim.webp
      remapGeometryUvBand(box, 0.18, 0.375, Math.max(1.5, segLen / 6.5), 0.012);
      box.computeVertexNormals();
      const mat4 = new THREE.Matrix4()
        .makeRotationY(yaw)
        .setPosition(cx, (topY + botY) * 0.5, cz);
      box.applyMatrix4(mat4);
      const nonIdx = box.index ? box.toNonIndexed() : box;
      if (nonIdx !== box) box.dispose();
      wallGeos.push(nonIdx);
      wallSegments++;
    }
  }

  if (wallGeos.length > 0) {
    const merged = mergeGeometries(wallGeos, false);
    wallGeos.forEach(g => g.dispose());
    if (merged) {
      const mesh = new THREE.Mesh(merged, stoneWallMat);
      mesh.name = 'manx_drystone_walls';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      resources.push(merged);
    }
  }
  return { wallSegments };
}

/**
 * Wave 3: Nocturnal Japanese stone lanterns (Tōrō) with warm glowing paper fireboxes (hibukuro)
 * flanking touge pass torii approaches and the Ikaho summit pavilion (2 tiny static DrawCalls, 0 KB new assets).
 */
export function buildTougeLanterns(
  spline: TrackSpline,
  surface: BiomeSurface,
  aerial: AerialPerspectiveConfig,
  toriiTs: readonly number[],
  extraSites: readonly { x: number; z: number; yaw: number }[],
  group: THREE.Group,
  resources: WorldResources,
  rand: () => number
): { lanternCount: number } {
  const trimTex = loadWorldTexture('shared-trim', { repeatX: 2, repeatY: 1, anisotropy: 4 });
  const trimNorm = loadWorldTexture('shared-trim-norm', { repeatX: 2, repeatY: 1, anisotropy: 4 });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: trimTex,
    normalMap: trimNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0x767c7a,
    roughness: 0.92,
    metalness: 0.04,
    vertexColors: true,
  });
  applyAerialPerspective(stoneMat, aerial);
  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffb454).multiplyScalar(2.35),
  });
  resources.push(trimTex, trimNorm, stoneMat, glowMat);

  // Carved stone Tōrō outer frame (base extends -0.58m underground for clean slope grounding)
  const stoneParts: THREE.BufferGeometry[] = [];
  const addStone = (geo: THREE.BufferGeometry, y: number, r: number, gCol: number, b: number) => {
    geo.translate(0, y, 0);
    const nonIdx = geo.index ? geo.toNonIndexed() : geo;
    if (nonIdx !== geo) geo.dispose();
    const count = nonIdx.getAttribute('position').count;
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      col[i * 3] = r; col[i * 3 + 1] = gCol; col[i * 3 + 2] = b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(col, 3));
    stoneParts.push(nonIdx);
  };
  addStone(new THREE.BoxGeometry(1.22, 1.05, 1.22), -0.055, 0.68, 0.72, 0.66);      // Kiso base plinth (-0.58..0.47)
  addStone(new THREE.CylinderGeometry(0.25, 0.31, 1.32, 8), 1.10, 0.78, 0.80, 0.77); // Sao shaft
  addStone(new THREE.BoxGeometry(1.02, 0.26, 1.02), 1.84, 0.76, 0.79, 0.74);         // Chūdai platform
  // 4 thin stone corner mullions framing the glowing paper firebox
  for (const sx of [-0.27, 0.27]) {
    for (const sz of [-0.27, 0.27]) {
      const post = new THREE.BoxGeometry(0.10, 0.62, 0.10);
      post.translate(sx, 0, sz);
      addStone(post, 2.26, 0.74, 0.76, 0.72);
    }
  }
  addStone(new THREE.ConeGeometry(1.04, 0.56, 4).rotateY(Math.PI * 0.25), 2.84, 0.65, 0.70, 0.64); // Kasa mossy roof
  addStone(new THREE.SphereGeometry(0.17, 6, 5), 3.18, 0.74, 0.76, 0.72);            // Hōju lotus jewel

  const stoneGeo = mergeGeometries(stoneParts, false);
  stoneParts.forEach(g => g.dispose());
  const glowGeo = new THREE.BoxGeometry(0.46, 0.54, 0.46);
  glowGeo.translate(0, 2.26, 0);

  const candidates: { x: number; z: number; yaw: number }[] = [...extraSites];
  const trackLen = spline.totalLength;
  const alongOffsets = toriiTs.length <= 5 ? [-30, 30] : [-28, 28];

  for (const tt of toriiTs) {
    const baseS = forwardT(spline, tt) * trackLen;
    for (const ds of alongOffsets) {
      const s = ((baseS + ds) % trackLen + trackLen) % trackLen;
      const f = spline.getFrameAtDistance(s);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      for (const side of [-1, 1] as const) {
        // First pass: prefer uphill/road-level terraces (g.y >= road.y - 1.2) so glowing hibukuro sits above guardrails!
        let picked: { x: number; z: number; yaw: number } | null = null;
        for (const dist of [12, 16, 20, 26, 32, 38]) {
          const x = f.pos.x + f.flatRight.x * side * (spline.halfWidth + dist);
          const z = f.pos.z + f.flatRight.z * side * (spline.halfWidth + dist);
          const g = surface.sample(x, z);
          if (!g || g.slope > 0.52 || !surface.clear(x, z, 1.8)) continue;
          if (g.y >= f.pos.y - 1.2) {
            picked = { x, z, yaw };
            break;
          }
          if (!picked) picked = { x, z, yaw };
        }
        if (picked) candidates.push(picked);
      }
    }
  }

  const matrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (const c of candidates) {
    const g = surface.sample(c.x, c.z);
    if (!g || g.slope > 0.52 || !surface.clear(c.x, c.z, 1.8)) continue;
    // Prevent duplicate overlap between adjacent hairpin candidates
    if (matrices.some(m => (m.elements[12] - c.x) ** 2 + (m.elements[14] - c.z) ** 2 < 8 * 8)) continue;
    const scale = 1.05 + rand() * 0.18;
    dummy.position.set(c.x, g.y - 0.04, c.z);
    dummy.rotation.set(0, c.yaw, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
  }

  if (stoneGeo && matrices.length > 0) {
    const stoneInst = new THREE.InstancedMesh(stoneGeo, stoneMat, matrices.length);
    stoneInst.name = 'touge_toro_stone';
    stoneInst.castShadow = true;
    stoneInst.receiveShadow = true;
    const glowInst = new THREE.InstancedMesh(glowGeo, glowMat, matrices.length);
    glowInst.name = 'touge_toro_glow';
    glowInst.castShadow = false;
    glowInst.receiveShadow = false;
    matrices.forEach((m, i) => {
      stoneInst.setMatrixAt(i, m);
      glowInst.setMatrixAt(i, m);
    });
    group.add(stoneInst, glowInst);
    resources.push(stoneGeo, glowGeo);
  } else {
    stoneGeo?.dispose();
    glowGeo.dispose();
  }

  return { lanternCount: matrices.length };
}

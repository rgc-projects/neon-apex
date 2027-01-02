import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../render/world/AerialPerspective';
import { loadWorldTexture } from '../render/world/WorldMaterialLibrary';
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

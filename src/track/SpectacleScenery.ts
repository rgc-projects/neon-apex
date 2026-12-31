import * as THREE from 'three';
import { plantCedars } from '../render/assets/ConiferBuilder';
import type { EnvironmentKitLoader } from '../render/assets/EnvironmentKitLoader';
import { CityGroundMaterial } from '../render/city/CityGroundMaterial';
import { buildCitySkyline, type CitySite } from '../render/city/CitySkyline';
import { getTrackLighting } from '../render/lighting/WorldLighting';
import { TriplanarTerrainMaterial } from '../render/terrain/TriplanarTerrainMaterial';
import type { AerialPerspectiveConfig } from '../render/world/AerialPerspective';
import type { SceneryLOD } from '../render/world/SceneryLOD';
import { lerp, smoothstep } from '../utils/math';
import { HELIX_X, HELIX_Z } from './CoasterSupports';
import type { WorldResources } from './DaytimeTerrain';
import { createPlaneSampler } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';
import { ridges, roadSetback } from './TwilightTerrain';

function atmosphere(theme: 'fjord' | 'coaster'): AerialPerspectiveConfig {
  const arctic = theme === 'fjord';
  return {
    sunDir: getTrackLighting(theme).sunDir,
    mistColor: arctic ? 0x122c46 : 0x13173a, sunColor: arctic ? 0x589dc4 : 0x564e94,
    baseHeight: 26, heightFalloff: 238, nearStart: 240, farEnd: arctic ? 2100 : 2400,
    maxDensity: arctic ? 0.52 : 0.46, sunScatterStrength: 0.14,
  };
}

// Each site owns a physical quay. Its top is shared by the wall instances,
// so the facade never starts inside the terrain or at the waterline.
function waterfront(theme: 'fjord' | 'coaster', group: THREE.Group, resources: WorldResources,
  sites: CitySite[], aerial: AerialPerspectiveConfig, entryMobile: boolean) {
  const arctic = theme === 'fjord', scale = arctic ? 1.42 : 1.62;
  const ground = new CityGroundMaterial(aerial, scale, arctic ? 0xffac52 : 0x58caff);
  const decks = new THREE.InstancedMesh(new THREE.BoxGeometry(), ground, sites.length);
  decks.name = theme + '_quays';
  const matrix = new THREE.Matrix4();
  sites.forEach(({ x, y, z, width, depth }, i) => {
    const h = arctic ? 0.55 : 4.5;
    decks.setMatrixAt(i, matrix.makeScale(width * scale, h, depth * scale).setPosition(x, y - h / 2, z));
  });
  const skyline = buildCitySkyline({
    profile: arctic ? 'aurora-village' : 'coaster-harbor', sites, aerial, entryMobile, name: theme,
  });
  const seen = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  for (const mesh of [decks, ...skyline]) {
    group.add(mesh);
    seen.add(mesh.geometry);
    seen.add(mesh.material as THREE.Material);
  }
  for (const r of seen) resources.push(r);
}

export function buildCoasterHarbor(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  rand: () => number, water: number, entryMobile: boolean) {
  const clear = roadSetback(spline);
  const sites: CitySite[] = [];
  // Long waterfront districts recede in steps behind a low promenade. Leave
  // the central bay open for the loop, its buttresses and the wheel silhouette.
  for (const [x0, z0, nx, nz] of [
    [-560, -1140, 7, 8], [-130, -1350, 17, 4], [1060, -1140, 3, 17],
    [-388, -366, 2, 12], [-330, 505, 19, 2], [680, -120, 4, 7], [252, -738, 3, 6],
  ]) {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = x0 + i * 62, z = z0 + j * 62;
      const wheelDistance = Math.hypot(x + 225, z + 560);
      if (!clear(x, z, 70) || wheelDistance < 185 || Math.hypot(x - HELIX_X, z - HELIX_Z) < 240) continue;
      const promenade = i === 0 || j === 0 || i === nx - 1 || j === nz - 1;
      if (!promenade && rand() < 0.39) continue;
      // Keep one height draw per accepted lot so the gaps between blocks never move.
      const roll = rand();
      let height: number;
      if (Math.abs(x) <= 260) {
        // Both approaches to the loop. Leave up to 5 m for rooftop equipment.
        height = 23 + roll * 27;
      } else if (x < 0 && z < -360) {
        // Low western shore behind the wheel, stepping up away from the rim.
        height = 23 + roll * 18 + smoothstep(185, 630, wheelDistance) * 14;
      } else if (z === -1350 && (x === 366 || x === 614 || x === 862)) {
        height = 180 + roll * 50;
      } else if (x > 260 && z < -400) {
        height = 90 + roll ** 1.7 * 75;
      } else {
        height = promenade ? 23 + roll * 55 : 75 + roll ** 1.7 * 75;
      }
      // These two districts meet at 58 m rather than the usual 62 m pitch.
      const seam = (x === -188 && z === -1140) || (x === -130 && z === -1164);
      sites.push({ x, y: water + 4, z, width: seam ? 35 : 38, depth: 38, height });
    }
  }
  waterfront('coaster', group, resources, sites, atmosphere('coaster'), entryMobile);
}

const headland = { x: -120, z: -240 };
const villages = [
  [-766, -962], [-422, -1120], [218, -858], [674, -656],
  [860, 120], [274, 696], [-544, 780], [-984, -308],
];

function lighthouse(group: THREE.Group, resources: WorldResources, beacons: THREE.Object3D[], y: number) {
  const stone = new THREE.MeshStandardMaterial({ color: 0xab4130, roughness: 0.82 });
  const glass = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9be7ff).multiplyScalar(2.4) });
  const beam = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.12,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.6, 52, 16), stone);
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 5, 14), glass);
  const cone = new THREE.ConeGeometry(16, 260, 16, 1, true).translate(0, -130, 0).rotateX(Math.PI / 2);
  const pivot = new THREE.Group(), base = new THREE.Group();
  const forward = new THREE.Mesh(cone, beam), back = new THREE.Mesh(cone, beam);
  back.rotation.y = Math.PI;
  pivot.add(forward, back);
  beacons.push(pivot);
  tower.position.y = 26;
  lantern.position.y = pivot.position.y = 54.5;
  base.name = 'fjord_lighthouse';
  base.position.set(headland.x, y, headland.z);
  base.add(tower, lantern, pivot);
  group.add(base);
  resources.push(stone, glass, beam, tower.geometry, lantern.geometry, cone);
}

export function* buildAuroraFjordWorld(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  rand: () => number, water: number, beacons: THREE.Object3D[], lod: SceneryLOD,
  kits: EnvironmentKitLoader, full: boolean, entryMobile: boolean) {
  const n = 260, step = 20, span = step * n;
  const geometry = new THREE.PlaneGeometry(span, span, n, n).rotateX(-Math.PI / 2);
  const p = geometry.getAttribute('position');
  const setback = roadSetback(spline);
  // Entire cells touching the swept deck must be low, including their far
  // corners. Never raise the seabed to follow a viaduct.
  const diagonal = Math.SQRT2 * step;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const r = Math.hypot(x - headland.x, z - headland.z);
    const ridge = ridges(x, z);
    const outer = smoothstep(1490, 2080, Math.hypot(x, z + 110) + 138 * ridge);
    const caldera = smoothstep(520, 65, r);
    let y = water - 24 + (ridge - 0.21) * 66 + outer * (125 + 165 * ridge + 42 * Math.sin(x * 0.009 + Math.cos(z * 0.012))) + caldera * (188 + ridge * 134);
    y = lerp(y, 241, smoothstep(105, 40, r));
    for (const [vx, vz] of villages) {
      const d = Math.max(Math.abs(x - vx) - 68, Math.abs(z - vz) - 55);
      if (d < 60) y = lerp(y, water + 4, smoothstep(60, 0, d));
    }
    if (y > water - 3 && !setback(x, z, diagonal + 1)) y = water - 3;
    const edge = span / 2 - Math.max(Math.abs(x), Math.abs(z));
    p.setY(i, lerp(water - 12, y, smoothstep(0, 210, edge)));
    if (i % (48 * (n + 1)) === 0) yield;
  }
  // Erode needle-like summits without moving the shore or the flat light station.
  const stride = n + 1, heights = new Float32Array(p.count);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < p.count; i++) heights[i] = p.getY(i);
    for (let i = stride; i < p.count - stride; i++) {
      if (heights[i] < 56 || Math.hypot(p.getX(i) - headland.x, p.getZ(i) - headland.z) < 40) continue;
      const mean = 0.25 * (heights[i - 1] + heights[i + 1] + heights[i - stride] + heights[i + stride]);
      p.setY(i, lerp(heights[i], mean, 0.62));
    }
  }
  geometry.computeVertexNormals();
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
  const aerial = atmosphere('fjord');
  const material = new TriplanarTerrainMaterial('fjord', aerial, full);
  const terrain = new THREE.Mesh(geometry, material);
  terrain.name = 'fjord_terrain';
  group.add(terrain);
  resources.push(geometry, material);
  lod.addTerrain(geometry);

  // Read the final Float32 vertices and the same b-d diagonal as PlaneGeometry.
  const sample = createPlaneSampler(geometry);
  const reserved: { x: number; z: number; radius: number }[] = [];
  function clear(x: number, z: number, radius: number) {
    if (!setback(x, z, radius) || reserved.some(o =>
        (x - o.x) ** 2 + (z - o.z) ** 2 < (radius + o.radius) ** 2)) return false;
    const hit = sample(x, z);
    return !!hit && hit.y > water + 1 && hit.y < water + 118;
  }
  const summit = sample(headland.x, headland.z)!;
  lighthouse(group, resources, beacons, summit.y);
  reserved.push({ ...headland, radius: 12 });
  const sites: CitySite[] = [];
  for (const [vx, vz] of villages) {
    const mainPort = (vx === 674 && vz === -656) || (vx === -984 && vz === -308);
    for (const dx of [-45, -15, 15, 45]) for (const dz of [-26, 7, 36]) {
      const x = vx + dx, z = vz + dz;
      if (rand() < 0.27 || !clear(x, z, 14)) continue;
      const base = sample(x, z)!.y;
      const width = 10 + rand() * 3, depth = 11 + rand() * 3;
      let flat = true;
      for (const u of [-0.71, 0, 0.71]) for (const v of [-0.71, 0, 0.71]) {
        if (Math.abs(sample(x + width * u, z + depth * v)!.y - base) > 0.001) flat = false;
      }
      if (!flat) continue;
      const central = mainPort && Math.abs(dx) === 15 && dz === 7;
      const height = central ? 9 + rand() * 2 : 6.2 + rand() * 1.8;
      sites.push({ x, y: base + 0.55, z, width, depth, height });
      reserved.push({ x, z, radius: 14 });
    }
  }
  waterfront('fjord', group, resources, sites, aerial, entryMobile);
  yield;

  // The decoded scans have normalized bounds [-.5,.5] x [0,1] x [-.5,.5].
  // Check the oriented footprint before reserving its circumscribed circle.
  for (const name of ['mountainside', 'boulder_01'] as const) {
    const small = name === 'boulder_01', target = small ? 125 : 72;
    const matrices: THREE.Matrix4[] = [];
    for (let i = 0; i < 16000 && matrices.length < target; i++) {
      const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
      const d = (38 + rand() * (small ? 126 : 260)) * (rand() < 0.5 ? 1 : -1);
      const x = f.pos.x + f.flatRight.x * d, z = f.pos.z + f.flatRight.z * d;
      const w = small ? 4 + rand() * 7 : 15 + rand() * 21, depth = w * 0.72;
      const radius = Math.hypot(w, depth) / 2;
      if (!clear(x, z, radius)) continue;
      const y = sample(x, z)!.y, angle = rand() * Math.PI * 2;
      const c = Math.cos(angle), s = Math.sin(angle);
      // If embedding a supported shoreline rock would wet its base, try a smaller
      // scan on the same parcel. Keep the original setback and random sequence so
      // later rocks and cedars stay in their existing spatial batches.
      for (let tenths = 10; tenths >= 5; tenths--) {
        const scale = tenths / 10;
        const width = w * scale, length = depth * scale, height = width * (small ? 0.68 : 0.88);
        let minFootHeight = Infinity, maxFootHeight = -Infinity;
        for (const a of [-width / 2, 0, width / 2]) for (const b of [-length / 2, 0, length / 2]) {
          const foot = sample(x + a * c + b * s, z - a * s + b * c)!.y;
          minFootHeight = Math.min(minFootHeight, foot);
          maxFootHeight = Math.max(maxFootHeight, foot);
        }
        if (minFootHeight <= water + 0.5 || Math.max(y - minFootHeight, maxFootHeight - y) > height * 0.12) {
          if (scale === 1) break;
          continue;
        }
        const baseY = minFootHeight - height * 0.05;
        if (baseY <= water) continue;
        matrices.push(new THREE.Matrix4().makeRotationY(angle)
          .scale(new THREE.Vector3(width, height, length)).setPosition(x, baseY, z));
        reserved.push({ x, z, radius });
        break;
      }
    }
    kits.mount(name, matrices, aerial, small ? 'near' : 'mid', 0x91abbd, undefined, { reduceRock: true });
  }
  plantCedars(spline, group, resources, { aerial, sample, clear }, lod, kits, rand, 1150);
}

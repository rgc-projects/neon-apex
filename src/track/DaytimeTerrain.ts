import * as THREE from 'three';
import { getTrackLighting } from '../render/lighting/WorldLighting';
import { TriplanarTerrainMaterial } from '../render/terrain/TriplanarTerrainMaterial';
import { lerp, smoothstep } from '../utils/math';
import { createPlaneSampler } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';

type Biome = 'canyon' | 'dune' | 'sakura';
export type WorldResources = (THREE.BufferGeometry | THREE.Material | THREE.Texture)[];
export const oasis = { x: 835, z: -580, y: 6.2, radius: 195 };
export const lake = { x: -780, z: -480, y: 4.2, radius: 340 };
export const pools = [{ x: 0, z: -575, y: 10.5, angle: 0 }, { x: 275, z: 745, y: 14.5, angle: 0.62 }];

function relief(theme: Biome, x: number, z: number) {
  const u = x + 49 * Math.sin(z * 0.014 + Math.sin(x * 0.009)) + 11 * Math.cos(z * 0.038);
  const v = z + 37 * Math.sin(x * 0.012 - z * 0.006) + 8 * Math.cos(u * 0.045);
  const ridge = Math.sin(u * 0.009) * Math.cos(v * 0.008) + 0.42 * Math.sin(u * 0.017 + v * 0.014);
  if (theme === 'canyon') {
    const h = 76 + 61 * ridge + 23 * Math.cos(v * 0.022 - u * 0.007);
    return h - 1.8 * Math.sin(h * 0.11 + Math.sin(u * 0.012) * 1.4) + 4 * Math.sin(v * 0.09);
  }
  if (theme === 'dune') {
    // Crosswind crescents with a long stoss slope and a narrow slip face.
    const along = x * 0.94 + z * 0.34;
    const across = z * 0.94 - x * 0.34;
    const horn = Math.cos(across * 0.022 + 0.8 * Math.sin(along * 0.01));
    const phase = along / 224 - 0.18 * horn + 0.06 * Math.sin(v * 0.039);
    const t = phase - Math.floor(phase);
    const crest = Math.min(t / 0.76, (1 - t) / 0.24);
    return 13 + 9 * ridge + (30 + 14 * horn) * crest ** 1.45 + 3 * Math.sin(u * 0.052);
  }
  const h = 26 + smoothstep(250, -1180, z) * (103 + 48 * smoothstep(-490, 380, x)) + 40 * ridge;
  return h - 1.1 * Math.sin(h * 0.14 + Math.cos(v * 0.015)) + 8 * Math.sin(u * 0.032);
}

export function* buildDaytimeTerrain(theme: Biome, spline: TrackSpline, group: THREE.Group,
  resources: WorldResources, floor: number, full: boolean) {
  const light = getTrackLighting(theme);
  const aerial = {
    sunDir: light.sunDir, sunColor: light.sunColor, mistColor: spline.config.fogColor,
    baseHeight: theme === 'sakura' ? 60 : 16, heightFalloff: 245,
    nearStart: 280, farEnd: 2500, maxDensity: 0.46, sunScatterStrength: 0.20,
  };
  const n = 220, stride = n + 1;
  const bounds = new THREE.Box3();
  for (const s of spline.samples) bounds.expandByPoint(s.pos);
  const { x: cx, z: cz } = bounds.getCenter(new THREE.Vector3());
  const width = Math.max(3500, bounds.max.x - bounds.min.x + 2050);
  const depth = Math.max(3500, bounds.max.z - bounds.min.z + 2050);
  const geo = new THREE.PlaneGeometry(width, depth, n, n);
  geo.rotateX(-Math.PI / 2);
  const p = geo.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  const ceiling = new Float32Array(p.count).fill(Infinity);
  const road = new Float32Array(p.count).fill(Infinity);
  const verge = new Float32Array(p.count);
  const hw = spline.halfWidth + 3.6;
  const gap = theme === 'sakura' ? 9.1 : 10.1;
  const dx = width / n, dz = depth / n;
  // Cover every vertex of every triangle touching either banked shoulder, even
  // between consecutive samples. A linear interpolant cannot exceed this cap.
  const blend = theme === 'canyon' ? 115 : 135;
  const radius = Math.ceil(blend / Math.min(dx, dz)) + 1;
  for (let k = 0; k < spline.sampleCount; k++) {
    const s = spline.samples[k];
    const reach = hw + Math.hypot(dx, dz) + s.pos.distanceTo(spline.samples[(k + 1) % spline.sampleCount].pos);
    const limit = s.pos.y - hw * Math.abs(s.right.y) - gap;
    const col = Math.round((s.pos.x - cx) / dx + n / 2);
    const row = Math.round((s.pos.z - cz) / dz + n / 2);
    for (let j = row - radius; j <= row + radius; j++) {
      for (let i = col - radius; i <= col + radius; i++) {
        const a = j * stride + i;
        const d2 = (p.getX(a) + cx - s.pos.x) ** 2 + (p.getZ(a) + cz - s.pos.z) ** 2;
        if (d2 <= reach * reach) ceiling[a] = Math.min(ceiling[a], limit);
        if (d2 < road[a]) { road[a] = d2; verge[a] = limit; }
      }
    }
  }
  yield;
  const basin = theme === 'sakura' ? lake : theme === 'dune' ? oasis : null;
  const color = new THREE.Color(), moss = new THREE.Color(0x73bd65), petals = new THREE.Color(0xffb6cc);
  for (let a = 0; a < p.count; a++) {
    const x = p.getX(a) + cx;
    const rawZ = p.getZ(a) + cz;
    // Stretch only the distant rows to carry Fuji's entire skirt on the same mesh.
    const z = theme === 'sakura' ? rawZ - Math.max(0, -1800 - rawZ) * 3.8 : rawZ;
    let y = lerp(verge[a], relief(theme, x, z), smoothstep(hw + 17, blend - 5, Math.sqrt(road[a])));
    color.setRGB(1, 1, 1);
    if (theme === 'canyon') {
      // Level the tower pad, keeping it below the straight's deck cap.
      y = lerp(y, 13.5, smoothstep(60, 33, Math.hypot(x - 46, z + 28)));
    }
    if (theme === 'sakura') {
      const patch = Math.sin(x * 0.071) * Math.cos(z * 0.047);
      color.lerp(petals, 0.42 * smoothstep(0.35, 0.92, patch));
      // Drop the back ridge away from the summit so the cloud deck and
      // Fuji foothills remain visible above the pagoda terrace.
      y = lerp(y, 28 + 11 * Math.sin(x * 0.018), smoothstep(-1105, -1440, z));
      y = lerp(y, 134, smoothstep(92, 44, Math.hypot(x - 60, z + 1205)));
    }
    if (basin) {
      const shore = Math.hypot(x - basin.x, z - basin.z) - basin.radius + 24 + 9 * Math.sin(x * 0.045 + z * 0.026);
      y = lerp(basin.y - 5.5, y, smoothstep(-23, 45, shore));
      if (theme === 'dune') {
        color.lerp(moss, 0.82 * smoothstep(60, 6, Math.abs(shore)));
        color.multiplyScalar(0.65 + 0.35 * smoothstep(0, 18, Math.abs(y - basin.y)));
      }
    }
    if (theme === 'dune') {
      for (const pool of pools) {
        const c = Math.cos(pool.angle), s = Math.sin(pool.angle);
        const u = (x - pool.x) * c - (z - pool.z) * s;
        const v = (x - pool.x) * s + (z - pool.z) * c;
        const edge = Math.max(Math.abs(u) - 59, Math.abs(v) - 46);
        y = lerp(pool.y - 3, y, smoothstep(0, 28, edge));
      }
      y = lerp(y, 20, smoothstep(320, 250, Math.hypot(x - 1460, z - 420)));
      y = lerp(y, 24, smoothstep(290, 220, Math.hypot(x + 640, z + 980)));
      // Flat construction terrace under the portal and its perimeter ribs.
      y = lerp(y, 9, smoothstep(151, 108, Math.max(Math.abs(x), Math.abs(z + 316))));
    }
    if (theme === 'sakura') y = lerp(y, 0, smoothstep(-1680, -1890, z));
    const edge = Math.min(width / 2 - Math.abs(x - cx), depth / 2 - Math.abs(rawZ - cz));
    y = lerp(floor - 1, Math.max(floor + 0.5, y), smoothstep(0, 190, edge));
    p.setXYZ(a, x, Math.min(y, ceiling[a]), z);
    color.toArray(colors, a * 3);
    if (a % (stride * 55) === 0) yield;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const material = new TriplanarTerrainMaterial(theme, aerial, full);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = theme + '_terrain';
  group.add(mesh);
  resources.push(geo, material);
  const sample = createPlaneSampler(geo);
  const height = (x: number, z: number) => {
    const ground = sample(x, z);
    if (!ground) throw new RangeError('Outside terrain grid');
    return ground.y;
  };
  function clear(x: number, z: number, r: number) {
    if (Math.abs(x - cx) + r >= width / 2 - 40 || Math.abs(z - cz) + r >= depth / 2 - 40) return false;
    if (basin && Math.hypot(x - basin.x, z - basin.z) <= basin.radius + r) return false;
    if (theme === 'dune' && (Math.hypot(x, z + 316) < 123 + r ||
      pools.some(pool => Math.hypot(x - pool.x, z - pool.z) <= 76 + r))) return false;
    if (theme === 'canyon' && Math.hypot(x - 46, z + 28) < 19 + r) return false;
    if (theme === 'sakura' && Math.hypot(x - 60, z + 1205) < 21 + r) return false;
    const setback = (hw + 4 + r) ** 2;
    for (const f of spline.samples) {
      if ((f.pos.x - x) ** 2 + (f.pos.z - z) ** 2 < setback) return false;
    }
    return true;
  }
  return { geometry: geo, material, aerial, sample, height, clear, cx, cz };
}

export type DaytimeSurface = ReturnType<typeof buildDaytimeTerrain> extends Generator<void, infer S> ? S : never;

// Plant roots, not the centres of asymmetrical GLB canopies. Rock bases must
// touch at all nine footprint probes without sinking the visible body.
export function scatter(spline: TrackSpline, surface: DaytimeSurface, rand: () => number,
  kind: 'tree' | 'shrub' | 'rock' | 'cactus', count: number, minSize: number, maxSize: number,
  near: number, far: number) {
  const matrices: THREE.Matrix4[] = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < count * 24 && matrices.length < count; i++) {
    const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const distance = (spline.halfWidth + lerp(near, far, rand())) * (rand() < 0.5 ? -1 : 1);
    const x = f.pos.x + f.flatRight.x * distance, z = f.pos.z + f.flatRight.z * distance;
    const size = lerp(minSize, maxSize, rand());
    const width = kind === 'tree' ? size * 0.84 : kind === 'cactus' ? size * 0.55 : size;
    const depth = kind === 'rock' ? size * 0.74 : width;
    if (!surface.clear(x, z, Math.hypot(width, depth) * 0.56)) continue;
    const ground = surface.sample(x, z)!;
    if (kind === 'tree' && matrices.some(m => (m.elements[12] - x) ** 2 + (m.elements[14] - z) ** 2 < 9 ** 2)) continue;
    if (ground.slope > (kind === 'rock' ? 0.35 : 0.55)) continue;
    const angle = rand() * Math.PI * 2;
    const height = kind === 'rock' ? size * 0.79 : size;
    const matrix = new THREE.Matrix4().makeRotationY(angle).scale(point.set(width, height, depth));
    matrix.setPosition(x, ground.y, z);
    let y = ground.y;
    if (kind === 'rock') {
      let high = y;
      for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
        point.set(u, 0, v).applyMatrix4(matrix);
        const foot = surface.height(point.x, point.z);
        y = Math.min(y, foot);
        high = Math.max(high, foot);
      }
      if (high - y > 0.32 * height) continue;
      y -= height * 0.05;
    } else if (kind === 'tree') {
      point.set(-0.05, 0, 0.07).applyMatrix4(matrix);
      const root = surface.height(point.x, point.z);
      if (Math.abs(y - root) > 0.34) continue;
      y = Math.min(y, root) - 0.09;
    } else y -= 0.06;
    matrices.push(matrix.setPosition(x, y, z));
  }
  return matrices;
}

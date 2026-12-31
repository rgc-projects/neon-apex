import * as THREE from 'three';
import { getTrackLighting } from '../render/lighting/WorldLighting';
import { TriplanarTerrainMaterial } from '../render/terrain/TriplanarTerrainMaterial';
import { lerp, smoothstep } from '../utils/math';
import type { WorldResources } from './DaytimeTerrain';
import { createPlaneSampler, forwardT } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';

export const haruna = { x: 640, z: -960, radius: 460, y: 204 };

export function twilightAir(spline: TrackSpline) {
  const { theme } = spline.config;
  const bay = theme === 'bridge' || theme === 'island';
  const { sunDir } = getTrackLighting(theme);
  return {
    sunDir,
    sunColor: bay ? 0xffb86c : 0x4b70ab,
    mistColor: bay ? 0x4c6889 : 0x0b1428,
    baseHeight: theme === 'akina' ? 170 : 32,
    heightFalloff: 285,
    nearStart: bay ? 260 : 240,
    farEnd: bay ? 2350 : 1800,
    maxDensity: bay ? 0.42 : 0.48,
    sunScatterStrength: bay ? 0.30 : 0.16,
  };
}

function offsetPoint(spline: TrackSpline, t: number, d: number) {
  const f = spline.getFrameAtDistance(forwardT(spline, t) * spline.totalLength);
  return f.pos.clone().addScaledVector(f.flatRight, spline.config.isReverseVariant ? -d : d);
}

// Warp in plan view, then erode the flanks with successively finer folded ridges.
export function ridges(x: number, z: number) {
  let u = x + 67 * Math.sin(z * 0.008 + Math.cos(x * 0.007)) + 15 * Math.cos(z * 0.029);
  let v = z + 51 * Math.sin(x * 0.012 - z * 0.004) + 10 * Math.sin(u * 0.04);
  let h = 0, weight = 0.64;
  for (let i = 0; i < 4; i++) {
    const ridge = 1 - Math.abs(Math.sin(u * 0.0055) * Math.cos(v * 0.0043));
    h += weight * ridge ** 2;
    weight *= 0.54 * ridge;
    const next = 1.6 * u + 1.21 * v;
    v = 1.61 * v - 1.23 * u;
    u = next;
  }
  return h;
}

// Spatial index over the full spline. Include the sample interval in the
// exclusion radius so a site cannot slip between samples on a hairpin.
export function roadSetback(spline: TrackSpline) {
  const bins = new Map<number, THREE.Vector3[]>();
  const cell = (n: number) => Math.floor(n / 96);
  let step = 0;
  for (let i = 0; i < spline.sampleCount; i++) {
    const p = spline.samples[i].pos;
    step = Math.max(step, p.distanceTo(spline.samples[(i + 1) % spline.sampleCount].pos));
    const key = cell(p.x) * 65536 + cell(p.z);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key)!.push(p);
  }
  return (x: number, z: number, radius: number) => {
    const r = radius + spline.halfWidth + 3.6 + step / 2;
    for (let i = cell(x - r); i <= cell(x + r); i++) {
      for (let j = cell(z - r); j <= cell(z + r); j++) {
        const points = bins.get(i * 65536 + j);
        if (points) for (const p of points) if ((x - p.x) ** 2 + (z - p.z) ** 2 < r * r) return false;
      }
    }
    return true;
  };
}

export function* buildTwilightTerrain(theme: 'akina' | 'mountain' | 'island', spline: TrackSpline,
  group: THREE.Group, resources: WorldResources, floor: number, full: boolean) {
  const akina = theme === 'akina', island = theme === 'island';
  const n = akina ? 240 : island ? 220 : 200;
  const gap = akina ? 10.5 : island ? 9.5 : 8.5;
  const bounds = new THREE.Box3();
  for (const s of spline.samples) bounds.expandByPoint(s.pos);
  const { x: cx, z: cz } = bounds.getCenter(new THREE.Vector3());
  const margin = akina ? 640 : island ? 320 : 620;
  const width = bounds.max.x - bounds.min.x + margin * 2;
  const depth = bounds.max.z - bounds.min.z + margin * 2;
  const dx = width / n, dz = depth / n;
  const geo = new THREE.PlaneGeometry(width, depth, n, n).rotateX(-Math.PI / 2).translate(cx, 0, cz);
  const p = geo.getAttribute('position');
  const ceiling = new Float32Array(p.count).fill(Infinity);
  const distance = new Float32Array(p.count).fill(Infinity);
  const verge = new Float32Array(p.count);
  const half = spline.halfWidth + 3.6;
  const radius = Math.ceil(185 / Math.min(dx, dz)) + 1;
  // Bound every corner of every cell touched by the swept banked deck.
  // Both endpoint caps apply, including the outer shoulder's 55cm drop.
  for (let k = 0; k < spline.sampleCount; k++) {
    const s = spline.samples[k];
    const reach = half + 0.55 + Math.hypot(dx, dz) + Math.max(
      s.pos.distanceTo(spline.samples[(k + 1) % spline.sampleCount].pos),
      s.pos.distanceTo(spline.samples[(k + spline.sampleCount - 1) % spline.sampleCount].pos));
    const cap = s.pos.y - half * Math.abs(s.right.y) - gap - 0.6;
    const col = Math.round((s.pos.x - cx) / dx + n / 2);
    const row = Math.round((s.pos.z - cz) / dz + n / 2);
    for (let j = row - radius; j <= row + radius; j++) {
      for (let i = col - radius; i <= col + radius; i++) {
        const a = j * (n + 1) + i;
        const d2 = (p.getX(a) - s.pos.x) ** 2 + (p.getZ(a) - s.pos.z) ** 2;
        if (d2 <= reach * reach) ceiling[a] = Math.min(ceiling[a], cap);
        if (d2 < distance[a]) { distance[a] = d2; verge[a] = cap; }
      }
    }
    if (k % 3000 === 0) yield;
  }

  const tower = offsetPoint(spline, 82 / spline.totalLength, -42);
  const tea = offsetPoint(spline, 128 / spline.totalLength, 40);
  const light = offsetPoint(spline, 0.757, -76);
  const pads = [tower, tea];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), d = Math.sqrt(distance[i]);
    const ridge = ridges(x, z);
    const blend = smoothstep(half + Math.hypot(dx, dz) + 3, 143 + 28 * ridge, d);
    let y: number;
    if (island) {
      const coast = Math.hypot((x - 1350) / 1310, (z + 125) / 1420) + (ridge - 0.5) * 0.13;
      const mask = smoothstep(1.08, 0.68, coast) * smoothstep(80, 310, x)
        * (1 - smoothstep(850, 475, x) * smoothstep(-560, -855, z));
      const peak = Math.hypot((x - 1340) / 720, (z + 520) / 680);
      y = floor - 15 + mask * (35 + 102 * ridge + 248 * smoothstep(1.28, 0, peak) ** 1.6);
      // Narrow headland at the lighthouse and a separate harbor terrace.
      y = Math.max(y, floor - 14 + 29 * smoothstep(110, 44, Math.hypot(x - light.x, z - light.z)));
      const dock = Math.max(Math.abs(x - 440) - 351, Math.abs(z - 24) - 469);
      y = lerp(y, 2.2, smoothstep(100, 0, dock));
      // Carry dry volcanic ridgelines out to the eastern switchbacks.
      if (x > 1470 && z > -1560 && z < 650) {
        const spur = smoothstep(1470, 1670, x) * smoothstep(-1560, -1310, z)
          * smoothstep(650, 345, z) * smoothstep(2690, 2350, x);
        y = Math.max(y, floor - 14 + (54 + 125 * ridge) * spur);
      }
      y = lerp(Math.min(verge[i], y), y, blend);
      y = lerp(y, 4, smoothstep(55, 33, Math.hypot(x - light.x, z - light.z)));
    } else {
      const relief = akina
        ? 119 + 202 * ridge + 90 * smoothstep(2350, -1400, z) + 270 * Math.exp(-((x - 1620) ** 2 + (z + 940) ** 2) / 560 ** 2)
        : 34 + 132 * ridge + 78 * smoothstep(445, 900, Math.hypot(x - cx, z - cz));
      y = lerp(verge[i], relief, blend);
      if (akina) {
        const lakeDist = Math.hypot(x - haruna.x, z - haruna.z);
        y = lerp(haruna.y - 22, y, smoothstep(haruna.radius - 65, haruna.radius + 145, lakeDist));
        for (const site of pads) y = lerp(y, 216, smoothstep(100, 55, Math.hypot(x - site.x, z - site.z)));
        const valley = Math.max(Math.abs(z - 2446) - 128, Math.abs(x - 1940) - 927);
        y = lerp(y, 18, smoothstep(124, 0, valley));
      }
    }
    const edge = Math.min(width / 2 - Math.abs(x - cx), depth / 2 - Math.abs(z - cz));
    p.setY(i, Math.min(ceiling[i], lerp(floor - 3, y, smoothstep(0, 140, edge))));
    if (i % ((n + 1) * 55) === 0) yield;
  }
  // Soften isolated spikes along the skyline, leaving the face of the road
  // cut, building pads, crater and shoreline at their surveyed elevations.
  if (!island) {
    const heights = Float32Array.from({ length: p.count }, (_, i) => p.getY(i));
    const stride = n + 1;
    for (let i = stride; i < p.count - stride; i++) {
      if (i % stride === 0 || i % stride === n || distance[i] < 115 ** 2) continue;
      if (akina && (Math.hypot(p.getX(i) - haruna.x, p.getZ(i) - haruna.z) < haruna.radius + 150 ||
        Math.abs(p.getZ(i) - 2446) < 155)) continue;
      const mean = (heights[i - 1] + heights[i + 1] + heights[i - stride] + heights[i + stride]) * 0.25;
      p.setY(i, lerp(heights[i], mean, 0.55));
    }
  }
  geo.computeVertexNormals();
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
  const aerial = twilightAir(spline);
  const material = new TriplanarTerrainMaterial(theme, aerial, full);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = theme + '_terrain';
  group.add(mesh);
  resources.push(geo, material);
  const sample = createPlaneSampler(geo);
  const height = (x: number, z: number) => {
    const hit = sample(x, z);
    if (!hit) throw new RangeError('Outside ' + theme + ' terrain');
    return hit.y;
  };
  const setback = roadSetback(spline);
  const reserved: {x: number; z: number; radius: number}[] = [];
  function clear(x: number, z: number, r: number) {
    if (Math.abs(x - cx) + r > width / 2 - 40 || Math.abs(z - cz) + r > depth / 2 - 40) return false;
    if (akina && Math.hypot(x - haruna.x, z - haruna.z) < haruna.radius + r + 5) return false;
    if (!setback(x, z, r) || reserved.some(o => (x - o.x) ** 2 + (z - o.z) ** 2 < (r + o.radius) ** 2)) return false;
    if (island) {
      for (const u of [-r, 0, r]) for (const v of [-r, 0, r]) {
        if (height(x + u, z + v) <= floor + 2 + r * 0.1) return false;
      }
    }
    return height(x, z) > floor + 0.8;
  }
  return { geometry: geo, material, aerial, sample, height, clear, cx, cz, reserved, tower, tea, light };
}

export type TwilightSurface = ReturnType<typeof buildTwilightTerrain> extends Generator<void, infer S> ? S : never;

import * as THREE from 'three';
import { TrackSpline } from './TrackSpline';
import { lerp, smoothstep } from '../utils/math';

export interface ManxTerrainModel {
  readonly centerX: number;
  readonly centerZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly rawY: (vx: number, vz: number) => number;
  readonly townGradeAt: (sampleIndex: number) => number;
  readonly viaductFactorAt: (sampleIndex: number) => number;
  readonly isViaductAt: (sampleIndex: number) => boolean;
}

/** Island relief and the smooth approaches to the Snaefell viaduct. */
export function createManxTerrainModel(spline: TrackSpline, waterY = -2): ManxTerrainModel {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }
  const spanX = Math.max(maxX - minX, 1000);
  const spanZ = Math.max(maxZ - minZ, 1000);
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const rx = spanX * 0.54;
  const rz = spanZ * 0.54;
  const snaefellX = centerX + spanX * 0.25;
  const snaefellZ = centerZ + spanZ * 0.04;
  const westHillsX = centerX - spanX * 0.30;
  const westHillsZ = centerZ - spanZ * 0.12;
  const scaleFactor = spanX / 7500;

  const fbm = (x: number, z: number): number => {
    const f = 1 / Math.max(scaleFactor, 0.75);
    const n1 = Math.sin(x * 0.0012 * f + 0.7) * Math.cos(z * 0.0011 * f - 0.5);
    const n2 = Math.sin(x * 0.0031 * f - z * 0.0027 * f + 1.8) * 0.5;
    const n3 = Math.cos(x * 0.0074 * f + z * 0.0068 * f) * 0.22;
    return (n1 + n2 + n3) * 0.5 + 0.5;
  };

  const rawY = (vx: number, vz: number): number => {
    const coastNoise = (fbm(vx * 0.55, vz * 0.55) - 0.5) * 0.22;
    const u = (vx - centerX) / rx;
    const v = (vz - centerZ) / rz;
    const rad = Math.sqrt(u * u + v * v) + coastNoise;
    const landMask = smoothstep(1.08, 0.74, rad);

    const sDist = Math.hypot((vx - snaefellX) / (spanX * 0.25), (vz - snaefellZ) / (spanZ * 0.26));
    const snaefellMassif = Math.pow(smoothstep(1.25, 0.0, sDist), 1.55) * 485;
    const wDist = Math.hypot((vx - westHillsX) / (spanX * 0.22), (vz - westHillsZ) / (spanZ * 0.24));
    const westHills = Math.pow(smoothstep(1.2, 0.0, wDist), 1.6) * 145;
    const ridgeNoise = fbm(vx, vz);

    return waterY - 18 + landMask * (28 + ridgeNoise * 92 + snaefellMassif + westHills);
  };

  const n = spline.sampleCount;
  const rawFactors = new Float32Array(n);
  const rawGrades = new Float32Array(n);
  const ramp = 0.0045;
  const zone = (t: number, start: number, end: number) =>
    smoothstep(start - ramp, start, t) * smoothstep(end + ramp, end, t);
  for (let i = 0; i < n; i++) {
    const f = spline.samples[i];
    const t = forwardT(spline, f.t);
    const town = Math.max(
      zone(t > 0.5 ? t - 1 : t, -0.032, 0.042), // Douglas, across start/finish
      zone(t, 0.074, 0.152), // Braddan / Crosby
      zone(t, 0.336, 0.396), // Kirk Michael / Ballaugh
      zone(t, 0.496, 0.556), // Sulby / Ramsey
    );
    rawGrades[i] = town * smoothstep(13.5, 9.5, Math.abs(f.bank) * 180 / Math.PI);
    // Keep the entire lowland & village island lush and grounded like the original map.
    // Open up ONLY the iconic tree-free Snaefell climb & summit scenic viaduct (t ≈ 0.595..0.880),
    // cleanly beginning right as the road leaves Ramsey town (villageZone ends at 0.588) and climbs over the bay.
    rawFactors[i] = smoothstep(0.588, 0.604, t) * (1 - smoothstep(0.868, 0.886, t));
  }
  // Box-smooth over ~18 samples (~54m) so bridge abutment tapers are silky smooth
  function smoothLoop(values: Float32Array) {
    const result = new Float32Array(n);
    const halfWin = 9;
    let acc = 0;
    for (let k = -halfWin; k <= halfWin; k++) acc += values[(k + n) % n];
    for (let i = 0; i < n; i++) {
      result[i] = acc / (2 * halfWin + 1);
      acc -= values[(i - halfWin + n) % n];
      acc += values[(i + halfWin + 1) % n];
    }
    return (i: number) => result[((i % n) + n) % n];
  }
  const viaductFactorAt = smoothLoop(rawFactors);

  return {
    centerX,
    centerZ,
    spanX,
    spanZ,
    rawY,
    townGradeAt: smoothLoop(rawGrades),
    viaductFactorAt,
    isViaductAt: (idx: number) => viaductFactorAt(idx) > 0.35,
  };
}

export function forwardT(spline: TrackSpline, t: number): number {
  return spline.config.isReverseVariant ? 1 - t : t;
}


// PlaneGeometry is already a spatial grid. Locate the cell using the actual
// Float32 vertices, then interpolate on its b-d diagonal, never bilinearly.
export function createPlaneSampler(geo: THREE.PlaneGeometry, cx = 0, cz = 0) {
  const p = geo.getAttribute('position');
  const { widthSegments: nx, heightSegments: nz } = geo.parameters;
  const stride = nx + 1;
  function cell(value: number, count: number, step: number, axis: number) {
    let lo = 0, hi = count;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (p.getComponent(mid * step, axis) <= value) lo = mid;
      else hi = mid;
    }
    return lo * step;
  }
  return (x: number, z: number) => {
    x -= cx;
    z -= cz;
    const a = cell(x, nx, 1, 0) + cell(z, nz, stride, 2);
    const dx = p.getX(a + 1) - p.getX(a), dz = p.getZ(a + stride) - p.getZ(a);
    const u = (x - p.getX(a)) / dx, v = (z - p.getZ(a)) / dz;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const b = p.getY(a + stride), d = p.getY(a + 1);
    const first = u + v <= 1;
    const h = p.getY(first ? a : a + stride + 1);
    const y = h + (d - h) * (first ? u : 1 - v) + (b - h) * (first ? v : 1 - u);
    const slope = first ? Math.hypot((d - h) / dx, (b - h) / dz)
      : Math.hypot((h - b) / dx, (h - d) / dz);
    return { y, slope };
  };
}

/** Highest front-facing hit across the island grid and all overlapping ribbon
 * rows, including adjacent hairpins. Slope is rise per horizontal metre. */
export function createManxSurfaceSampler(ribGeo: THREE.BufferGeometry, terrainGeo: THREE.PlaneGeometry, waterY: number) {
  const macro = createPlaneSampler(terrainGeo);
  const p = ribGeo.getAttribute('position'), idx = ribGeo.index!;
  const buckets = new Map<number, number[]>();
  const cell = (x: number) => Math.floor(x / 48);
  const key = (x: number, z: number) => x * 65536 + z;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
    const minX = cell(Math.min(p.getX(a), p.getX(b), p.getX(c)));
    const maxX = cell(Math.max(p.getX(a), p.getX(b), p.getX(c)));
    const minZ = cell(Math.min(p.getZ(a), p.getZ(b), p.getZ(c)));
    const maxZ = cell(Math.max(p.getZ(a), p.getZ(b), p.getZ(c)));
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const k = key(x, z), list = buckets.get(k);
      if (list) list.push(i);
      else buckets.set(k, [i]);
    }
  }
  return (x: number, z: number) => {
    let best = macro(x, z);
    const list = buckets.get(key(cell(x), cell(z)));
    if (list) for (const i of list) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      const ax = p.getX(a), az = p.getZ(a);
      const bx = p.getX(b) - ax, bz = p.getZ(b) - az;
      const cx = p.getX(c) - ax, cz = p.getZ(c) - az;
      const det = bx * cz - bz * cx;
      if (det >= -1e-9) continue;
      const u = ((x - ax) * cz - (z - az) * cx) / det;
      const v = ((z - az) * bx - (x - ax) * bz) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const ay = p.getY(a), by = p.getY(b) - ay, cy = p.getY(c) - ay;
      const y = ay + u * by + v * cy;
      if (!best || y > best.y) best = { y, slope: Math.hypot(by * cz - cy * bz, bx * cy - cx * by) / -det };
    }
    return best && best.y > waterY ? best : null;
  };
}

type Surface = ReturnType<typeof createManxSurfaceSampler>;
type Site = { x: number; z: number; radius: number };

function overlaps(sites: Site[], x: number, z: number, radius: number) {
  return sites.some(o => (x - o.x) ** 2 + (z - o.z) ** 2 < (radius + o.radius) ** 2);
}

export function manxVillage(spline: TrackSpline, rand: () => number, sample: Surface, waterY: number, sites: Site[],
  townGradeAt: ManxTerrainModel['townGradeAt']) {
  const zones = [
    [0.003, 0.055], // Douglas
    [0.065, 0.168], // Braddan / Crosby
    [0.328, 0.402], // Kirk Michael / Ballaugh
    [0.485, 0.588], // Sulby / Ramsey
    [0.958, 0.996], // Signpost / Douglas
  ];
  const cottages = [];
  for (let attempt = 0; attempt < 6000 && cottages.length < 230; attempt++) {
    const [start, end] = zones[attempt % zones.length];
    const t = forwardT(spline, start + rand() * (end - start));
    const f = spline.getFrameAtDistance(t * spline.totalLength);
    const town = townGradeAt(Math.round(t * spline.sampleCount)) > 0.5;
    const side = rand() < 0.5 ? -1 : 1, distance = rand();
    const w = 9.5 + rand() * 7, d = 7.5 + rand() * 5, h = 6 + rand() * 3.6;
    const radius = Math.hypot(w * 0.56, d * 0.54); // include gable overhangs
    const setback = spline.halfWidth + radius + (town ? 10 : 16.2);
    const offset = side * (town ? lerp(setback, spline.halfWidth + 45, distance) : 30 + 75 * distance);
    const x = f.pos.x + f.flatRight.x * offset, z = f.pos.z + f.flatRight.z * offset;
    if (spline.minHorizontalDistanceToTrack(x, z) < setback ||
        overlaps(sites, x, z, radius + 2)) continue;
    const rotY = Math.atan2(f.tangent.x, f.tangent.z) + (rand() - 0.5) * 0.2;
    const cos = Math.cos(rotY), sin = Math.sin(rotY);
    let minY = Infinity, maxY = -Infinity;
    // Four corners, edge centres and centre of the full rotated stone base.
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const u = i * w * 0.51, v = j * d * 0.51;
      const hit = sample(x + u * cos + v * sin, z - u * sin + v * cos);
      minY = Math.min(minY, hit?.y ?? -Infinity);
      maxY = Math.max(maxY, hit?.y ?? -Infinity);
    }
    if (minY <= waterY + 2.5 || maxY - minY > 2.3) continue;
    sites.push({ x, z, radius });
    cottages.push({ x, z, w, d, h, rotY, y: maxY - 0.05, minY });
  }
  return cottages;
}

export function manxPlantings(spline: TrackSpline, rand: () => number, sample: Surface, waterY: number, sites: Site[]) {
  const trees: THREE.Matrix4[] = [], shrubs: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  const groves: { s: number; offset: number }[] = [];
  function plant(s: number, offset: number, shrub: boolean) {
    const f = spline.getFrameAtDistance(s);
    const t = forwardT(spline, f.t);
    if (t >= 0.60 && t <= 0.92) return;
    const x = f.pos.x + f.flatRight.x * offset, z = f.pos.z + f.flatRight.z * offset;
    if (Math.abs(offset) > 120) return;
    const hit = sample(x, z);
    if (!hit || hit.y <= waterY + 1.5 || hit.slope > 0.58) return;
    const h = shrub ? 1.2 + rand() * 1.2 : 9 + rand() * 7;
    const width = h * (shrub ? 1.34 : 0.94);
    // Include expanded leaf cards and wind in the canopy envelope.
    const radius = width * (shrub ? 0.96 : 0.79);
    const dist = spline.minHorizontalDistanceToTrack(x, z);
    if (dist < spline.halfWidth + Math.max(9.5, radius + 1.6) || dist > 120 || overlaps(sites, x, z, radius)) return;
    const yaw = rand() * Math.PI * 2;
    // The scanned tree's trunk foot sits slightly off the canopy centre.
    // Check its contact as well, especially where two hill triangles meet.
    if (!shrub) {
      const dx = width * (-0.05 * Math.cos(yaw) + 0.07 * Math.sin(yaw));
      const dz = width * (0.05 * Math.sin(yaw) + 0.07 * Math.cos(yaw));
      const foot = sample(x + dx, z + dz);
      if (!foot || foot.y <= waterY + 1.5 || Math.abs(foot.y - hit.y) > 0.2) return;
      groves.push({ s, offset });
    }
    dummy.position.set(x, hit.y - 0.23, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(width, h, width);
    dummy.updateMatrix();
    (shrub ? shrubs : trees).push(dummy.matrix.clone());
  }
  // Lush Douglas / Braddan village flanking tree groves & garden hedgerows so cottages sit nestled in greenery.
  for (let i = 0; i < 120; i++) {
    const t = forwardT(spline, 0.004 + rand() * 0.072);
    const s = t * spline.totalLength;
    const side = rand() < 0.5 ? -1 : 1;
    const centre = 24 + rand() * 68;
    const count = 2 + Math.floor(rand() * 4);
    for (let j = 0; j < count; j++) {
      plant(s + (rand() - 0.5) * 26, side * (centre + (rand() - 0.5) * 20), false);
    }
    if (shrubs.length < 150) {
      for (let j = 0; j < 2 && shrubs.length < 150; j++) {
        plant(s + (rand() - 0.5) * 20, side * (20 + rand() * 42), true);
      }
    }
  }
  // Random centres leave gaps between stands. Jitter each member in both
  // distance along the road and lateral position, following bends independently.
  for (let i = 0; i < 2150; i++) {
    const s = rand() * spline.totalLength;
    const side = rand() < 0.5 ? -1 : 1;
    const band = rand();
    const [lo, hi, count] = band < 0.46 ? [20, 35, 1] :
      band < 0.78 ? [35, 65, 2 + Math.floor(rand() * 4)] : [65, 120, 4 + Math.floor(rand() * 6)];
    const centre = lo + rand() * (hi - lo);
    for (let j = 0; j < count; j++) {
      const offset = centre + (rand() - 0.5) * (hi - lo) * 0.8;
      if (offset >= lo && offset <= hi) plant(s + (rand() - 0.5) * count * 10, side * offset, false);
    }
  }
  for (let i = 0; i < 3000 && shrubs.length < 620; i++) {
    const { s, offset } = groves.length && rand() < 0.55
      ? groves[Math.floor(rand() * groves.length)]
      : { s: rand() * spline.totalLength, offset: (rand() < 0.5 ? -1 : 1) * (35 + rand() * 76) };
    const count = 1 + Math.floor(rand() * 4);
    for (let j = 0; j < count && shrubs.length < 620; j++) {
      plant(s + (rand() - 0.5) * 18, offset + (rand() - 0.5) * 12, true);
    }
  }
  return { trees, shrubs };
}

export function gorgePlacements(spline: TrackSpline, rand: () => number, sampleTerrainY: (x: number, z: number) => number, waterY: number) {
  const mountainside: THREE.Matrix4[] = [], coastal: THREE.Matrix4[] = [], boulders: THREE.Matrix4[] = [];
  const point = new THREE.Vector3();
  const dummy = new THREE.Object3D();
  // Index every sample (including adjacent switchbacks). The circumscribed
  // radius bounds any rotated footprint, plus half a chord between samples.
  const cell = 60;
  const grid = new Map<number, THREE.Vector3[]>();
  const key = (x: number, z: number) => x * 65536 + z;
  let maxStep = 0;
  for (let i = 0; i < spline.sampleCount; i++) {
    const p = spline.samples[i].pos;
    const id = key(Math.floor(p.x / cell), Math.floor(p.z / cell));
    const bucket = grid.get(id);
    if (bucket) bucket.push(p);
    else grid.set(id, [p]);
    maxStep = Math.max(maxStep, p.distanceTo(spline.samples[(i + 1) % spline.sampleCount].pos));
  }
  const margin = spline.halfWidth + maxStep * 0.5 + 8;
  function clear(width: number, depth: number, yaw: number) {
    const setback = margin + depth * 0.5;
    const radius = Math.max(setback, Math.hypot(width, depth) * 0.5 + margin);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const xMax = Math.floor((point.x + radius) / cell);
    const zMax = Math.floor((point.z + radius) / cell);
    for (let gx = Math.floor((point.x - radius) / cell); gx <= xMax; gx++) {
      for (let gz = Math.floor((point.z - radius) / cell); gz <= zMax; gz++) {
        const bucket = grid.get(key(gx, gz));
        if (!bucket) continue;
        for (const p of bucket) {
          const x = p.x - point.x, z = p.z - point.z;
          if (x * x + z * z < setback * setback) return false;
          const dx = Math.max(0, Math.abs(c * x - s * z) - width * 0.5);
          const dz = Math.max(0, Math.abs(s * x + c * z) - depth * 0.5);
          if (dx * dx + dz * dz < margin * margin) return false;
        }
      }
    }
    return true;
  }

  // The switchback straights are roughly 110 m apart. Keep tall scans out
  // of those sightlines altogether. Only low boulders can occupy the gaps.
  const sites: Site[] = [];
  let ledge: { x: number; z: number; yaw: number; width: number } | undefined;
  for (let i = 0; i < 2600; i++) {
    if (boulders.length >= 22 && mountainside.length + coastal.length >= 96) break;
    const small = i % 4 === 0;
    if (small ? boulders.length >= 22 : mountainside.length + coastal.length >= 96) continue;
    const f = spline.getFrameAtDistance(rand() * spline.totalLength);
    const t = forwardT(spline, f.t);
    if ((t > 0.455 && t < 0.55) || spline.isInTunnel(f.t)) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const offset = small ? 32 + rand() * 48 : 68 + rand() * 120;
    point.copy(f.pos).addScaledVector(f.flatRight, side * offset);
    // Build broken bands of rock along one contour with occasional gaps.
    if (!small && ledge && rand() < 0.77) {
      const step = ledge.width * (0.5 + rand() * 0.42) * side;
      point.x = ledge.x + step * Math.cos(ledge.yaw);
      point.z = ledge.z - step * Math.sin(ledge.yaw);
    }
    const { x, z } = point;
    const y = sampleTerrainY(x, z);
    if (!Number.isFinite(y) || y <= waterY + 2) continue;
    const long = !small && rand() < 0.38;
    const height = small ? 3.2 + rand() * 2.6 : 16 + rand() * 18;
    const width = small ? height * 1.2 : (long ? 49 : 33) + rand() * 18;
    const depth = small ? height * 1.5 : 10 + rand() * 6;
    const radius = Math.hypot(width, depth) * (small ? 0.5 : 0.28);
    if (overlaps(sites, x, z, radius)) continue;
    const road = spline.getNearestRoadInfo(x, z, 210);
    if (!road || y < road.y - 55 || (!small && road.dist < 62 + depth * 0.5)) continue;
    // Align the long axis with the contour so the ends of the scan meet
    // the same slope. The front of the scan looks downhill.
    const gx = sampleTerrainY(x + 5, z) - sampleTerrainY(x - 5, z);
    const gz = sampleTerrainY(x, z + 5) - sampleTerrainY(x, z - 5);
    const yaw = small ? rand() * Math.PI : Math.atan2(-gx, -gz);
    const grade = Math.hypot(gx, gz) * 0.1;
    if (!small && grade < 0.16) continue;
    // Lean the open scan into the hillside. Enlarge the clearance box to
    // bound the full horizontal projection of the pitched top edge.
    const pitch = small ? 0 : Math.atan2(1, grade) * (0.38 + 0.22 * rand());
    if (!clear(width, depth + 2 * height * Math.sin(pitch), yaw)) continue;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    let low = y, high = y;
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0.5]) {
      const h = sampleTerrainY(x + u * width * c + v * depth * sn, z - u * width * sn + v * depth * c);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
    if (!(low > waterY && y - low < height * 0.42 && high - y < height * 0.55)) continue;
    // Embed the whole foot, including the downhill edge, into native rock.
    const embed = small ? 0.25 : 0.31 + 0.14 * rand();
    const foot = Math.min(low - 0.25 - 0.5 * depth * Math.sin(pitch), y - height * embed);
    if (foot + height * (Math.cos(pitch) - grade * Math.sin(pitch)) < y + 1.5) continue;
    dummy.position.set(x, foot, z);
    dummy.rotation.set(-pitch, yaw, 0, 'YXZ');
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    (small ? boulders : long ? coastal : mountainside).push(dummy.matrix.clone());
    sites.push({ x, z, radius });
    if (!small) ledge = { x, z, yaw, width };
  }
  return { mountainside, coastal, boulders };
}

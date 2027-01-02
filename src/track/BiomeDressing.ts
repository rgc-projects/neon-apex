import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../utils/math';
import { forwardT } from './PilotRoadside';
import type { ScenerySightlines } from './ScenerySightlines';
import type { TrackSpline } from './TrackSpline';

export interface BiomeSurface {
  sample: (x: number, z: number) => { y: number; slope: number } | null;
  height: (x: number, z: number) => number;
  clear: (x: number, z: number, r: number) => boolean;
}

/** O(1) spatial grid hash preventing overlapping trunks/rocks across thousands of clustered instances. */
export class OccupancyHash {
  private readonly cellSize: number;
  private readonly bins = new Map<number, { x: number; z: number; r: number }[]>();

  constructor(cellSize = 24) {
    this.cellSize = cellSize;
  }

  private key(ix: number, iz: number): number {
    return (ix + 32768) * 65536 + (iz + 32768);
  }

  public accepts(x: number, z: number, minGap: number): boolean {
    const cs = this.cellSize;
    const span = Math.ceil((minGap + 14) / cs);
    const ix = Math.floor(x / cs);
    const iz = Math.floor(z / cs);
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const list = this.bins.get(this.key(ix + dx, iz + dz));
        if (!list) continue;
        for (const pt of list) {
          const lim = minGap + pt.r;
          if ((x - pt.x) ** 2 + (z - pt.z) ** 2 < lim * lim) return false;
        }
      }
    }
    return true;
  }

  public add(x: number, z: number, radius: number): void {
    const ix = Math.floor(x / this.cellSize);
    const iz = Math.floor(z / this.cellSize);
    const k = this.key(ix, iz);
    let list = this.bins.get(k);
    if (!list) {
      list = [];
      this.bins.set(k, list);
    }
    list.push({ x, z, r: radius });
  }
}

/** Low-frequency organic macro mask in [0, 1] creating natural glades vs. dense forest pockets. */
export function biomeGladeNoise(x: number, z: number, seed = 0): number {
  const a = Math.sin(x * 0.0052 + z * 0.0039 + seed * 1.7) * Math.cos(z * 0.0047 - x * 0.0031 + seed);
  const b = Math.sin(x * 0.0118 - z * 0.0094 + seed * 2.3) * 0.45;
  return clamp(0.5 + 0.42 * a + 0.24 * b, 0, 1);
}

/** Continuous altitude + slope mask for hillside forests with an organic noisy treeline. */
export function evaluateForestMask(
  x: number,
  y: number,
  z: number,
  slope: number,
  treeLineStart: number,
  treeLineEnd: number,
  minElevation = -Infinity
): number {
  const noiseWarp = 14 * Math.sin(x * 0.0085 + z * 0.0063);
  const elev = y + noiseWarp;
  const altFade = 1 - smoothstep(treeLineStart, treeLineEnd, elev);
  const lowFade = Number.isFinite(minElevation) ? smoothstep(minElevation - 4, minElevation + 8, y) : 1;
  const slopeFade = smoothstep(0.03, 0.16, slope) * (1 - smoothstep(0.88, 1.24, slope));
  return altFade * lowFade * (0.28 + 0.72 * slopeFade);
}

/** Estimate unit contour tangent (perpendicular to downhill gradient) so groves drape along terrain contours. */
export function sampleContourTangent(surface: BiomeSurface, x: number, z: number, step = 12): [number, number] {
  const a = surface.sample(x + step, z);
  const b = surface.sample(x - step, z);
  const c = surface.sample(x, z + step);
  const d = surface.sample(x, z - step);
  if (!a || !b || !c || !d) return [1, 0];
  const gx = (a.y - b.y) / (2 * step);
  const gz = (c.y - d.y) / (2 * step);
  const len = Math.hypot(gx, gz);
  if (len < 1e-4) return [1, 0];
  // Rotate gradient 90 deg to follow contour line
  return [-gz / len, gx / len];
}

export interface CedarClusterOptions {
  targetCount: number;
  nearDist: number;
  farDist: number;
  minHeight: number;
  maxHeight: number;
  treeLineStart: number;
  treeLineEnd: number;
  minElevation?: number;
  maxSlope?: number;
  clusterMin?: number;
  clusterMax?: number;
  majorRadius?: number;
  minorRadius?: number;
  gladeThreshold?: number;
  tBands?: readonly [number, number][];
}

export interface GroveAnchor {
  x: number;
  y: number;
  z: number;
  radius: number;
  kind: 'cedar' | 'sakura' | 'rock';
}

/**
 * Generate organic contour-following cedar clusters (parent + children) with natural glade openings.
 * Every single child validates terrain sample, clearance, sightlines, and occupancy independently.
 */
export function generateCedarClusters(
  spline: TrackSpline,
  surface: BiomeSurface,
  sightlines: ScenerySightlines,
  occupancy: OccupancyHash,
  rand: () => number,
  opts: CedarClusterOptions,
  anchorsOut?: GroveAnchor[]
): THREE.Matrix4[] {
  const matrices: THREE.Matrix4[] = [];
  const maxSlope = opts.maxSlope ?? 1.12;
  const clusterMin = opts.clusterMin ?? 7;
  const clusterMax = opts.clusterMax ?? 18;
  const majorR = opts.majorRadius ?? 42;
  const minorR = opts.minorRadius ?? 19;
  const gladeThresh = opts.gladeThreshold ?? 0.28;
  const maxAttempts = Math.max(240, opts.targetCount * 3);

  for (let attempt = 0; attempt < maxAttempts && matrices.length < opts.targetCount; attempt++) {
    let tNorm: number;
    if (opts.tBands && opts.tBands.length > 0) {
      const [a, b] = opts.tBands[Math.floor(rand() * opts.tBands.length)];
      tNorm = forwardT(spline, a + rand() * (b - a));
    } else {
      tNorm = rand();
    }
    const f = spline.samples[Math.floor(tNorm * spline.sampleCount) % spline.sampleCount];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(opts.nearDist, opts.farDist, rand() ** 0.92);
    const ax = f.pos.x + f.flatRight.x * side * dist;
    const az = f.pos.z + f.flatRight.z * side * dist;
    const aGround = surface.sample(ax, az);
    if (!aGround || aGround.slope > maxSlope) continue;
    if (biomeGladeNoise(ax, az, 1.3) < gladeThresh) continue;
    const mask = evaluateForestMask(ax, aGround.y, az, aGround.slope, opts.treeLineStart, opts.treeLineEnd, opts.minElevation);
    if (rand() > mask) continue;
    if (!surface.clear(ax, az, 9) || !sightlines.allows(ax, az, 9)) continue;

    const [tx, tz] = sampleContourTangent(surface, ax, az);
    const nx = -tz, nz = tx;
    const want = Math.min(
      opts.targetCount - matrices.length,
      clusterMin + Math.floor(rand() * (clusterMax - clusterMin + 1))
    );
    let placedInCluster = 0;

    for (let c = 0; c < want * 3 && placedInCluster < want; c++) {
      const isParent = placedInCluster === 0;
      const angle = rand() * Math.PI * 2;
      const radial = isParent ? 0 : Math.sqrt(rand());
      const u = Math.cos(angle) * radial * majorR;
      const v = Math.sin(angle) * radial * minorR;
      const x = ax + tx * u + nx * v;
      const z = az + tz * u + nz * v;
      const g = surface.sample(x, z);
      if (!g || g.slope > maxSlope) continue;
      if (opts.minElevation !== undefined && g.y < opts.minElevation) continue;
      const cMask = evaluateForestMask(x, g.y, z, g.slope, opts.treeLineStart, opts.treeLineEnd, opts.minElevation);
      if (cMask < 0.08) continue;

      // Taller mother trees near cluster core, naturally tapering crowns at cluster edges & high elevation
      const coreBoost = isParent ? 1.0 : lerp(0.95, 0.64, radial);
      const elevScale = lerp(1.0, 0.72, smoothstep(opts.treeLineStart - 10, opts.treeLineEnd, g.y));
      const h = clamp(lerp(opts.minHeight, opts.maxHeight, rand() * 0.72 + 0.28 * coreBoost) * elevScale, opts.minHeight * 0.78, opts.maxHeight * 1.06);
      const w = h * (0.76 + rand() * 0.28);
      const clearR = w * 0.34;
      if (!surface.clear(x, z, clearR) || !sightlines.allows(x, z, clearR)) continue;
      if (!occupancy.accepts(x, z, 4.6)) continue;

      occupancy.add(x, z, 4.2);
      matrices.push(
        new THREE.Matrix4()
          .makeRotationY(rand() * Math.PI * 2)
          .scale(new THREE.Vector3(w, h, w))
          .setPosition(x, g.y - 0.11, z)
      );
      placedInCluster++;
    }

    if (placedInCluster >= 3 && anchorsOut) {
      anchorsOut.push({ x: ax, y: aGround.y, z: az, radius: majorR * 0.92, kind: 'cedar' });
    }
  }
  return matrices;
}

export interface RidgeSilhouetteOptions {
  targetCount: number;
  nearDist: number;
  farDist: number;
  minHeight: number;
  maxHeight: number;
  minProminence?: number;
  maxSlope?: number;
  treeLineEnd: number;
}

/**
 * Detect driver-visible smooth ridges & hill crests around the spline and crown them with
 * staggered, gapped conifer silhouettes (5-14 trees per ridge pocket, never a uniform sawtooth fence).
 */
export function generateRidgeSilhouettes(
  spline: TrackSpline,
  surface: BiomeSurface,
  sightlines: ScenerySightlines,
  occupancy: OccupancyHash,
  rand: () => number,
  opts: RidgeSilhouetteOptions,
  anchorsOut?: GroveAnchor[]
): THREE.Matrix4[] {
  const matrices: THREE.Matrix4[] = [];
  const minProm = opts.minProminence ?? 2.6;
  const maxSlope = opts.maxSlope ?? 1.15;
  const probeR = 36;
  const dirs: readonly [number, number][] = [
    [1, 0],
    [0, 1],
    [0.707, 0.707],
    [0.707, -0.707],
  ];

  // Collect strong visible ridge crest anchors spaced cleanly along the track
  const ridgeAnchors: { x: number; y: number; z: number; prom: number }[] = [];
  const stepSamples = Math.max(8, Math.floor(spline.sampleCount / 85));
  for (let si = 0; si < spline.sampleCount; si += stepSamples) {
    const f = spline.samples[si];
    for (const side of [-1, 1] as const) {
      for (let probe = 0; probe < 5; probe++) {
        const d = spline.halfWidth + lerp(opts.nearDist, opts.farDist, (probe + rand()) / 5);
        const x = f.pos.x + f.flatRight.x * side * d;
        const z = f.pos.z + f.flatRight.z * side * d;
        const g = surface.sample(x, z);
        if (!g || g.slope > maxSlope || g.y > opts.treeLineEnd) continue;
        // Must sit visibly above road level to act as a skyline silhouette
        if (g.y < f.pos.y + 10) continue;
        // Leave 20% of ridges bare/open for natural alpine variety
        if (biomeGladeNoise(x, z, 4.9) < 0.22) continue;

        let bestProm = -Infinity;
        for (const [dx, dz] of dirs) {
          const p1 = surface.sample(x + dx * probeR, z + dz * probeR);
          const p2 = surface.sample(x - dx * probeR, z - dz * probeR);
          if (!p1 || !p2) continue;
          const prom = g.y - 0.5 * (p1.y + p2.y);
          if (prom > bestProm) bestProm = prom;
        }
        if (bestProm < minProm) continue;
        if (ridgeAnchors.some(a => (a.x - x) ** 2 + (a.z - z) ** 2 < 88 * 88)) continue;
        if (!surface.clear(x, z, 10) || !sightlines.allows(x, z, 12)) continue;
        ridgeAnchors.push({ x, y: g.y, z, prom: bestProm });
      }
    }
  }

  // Sort by prominence so the most prominent bald cones & skylines get broken up first
  ridgeAnchors.sort((a, b) => b.prom - a.prom);

  for (const anchor of ridgeAnchors) {
    if (matrices.length >= opts.targetCount) break;
    const [tx, tz] = sampleContourTangent(surface, anchor.x, anchor.z, 18);
    const nx = -tz, nz = tx;
    const count = Math.min(opts.targetCount - matrices.length, 6 + Math.floor(rand() * 10));
    let placed = 0;

    for (let k = 0; k < count * 3 && placed < count; k++) {
      const along = (rand() - 0.5) * 86;
      const across = (rand() - 0.5) * 28;
      const x = anchor.x + tx * along + nx * across;
      const z = anchor.z + tz * along + nz * across;
      const g = surface.sample(x, z);
      if (!g || g.slope > maxSlope || g.y > opts.treeLineEnd + 8) continue;
      // Stagger heights naturally so ridge silhouettes never look like an even fence
      const edgeTaper = 1 - Math.min(1, Math.abs(along) / 52) * 0.34;
      const h = lerp(opts.minHeight, opts.maxHeight, rand()) * edgeTaper;
      const w = h * (0.78 + rand() * 0.28);
      const clearR = w * 0.34;
      if (!surface.clear(x, z, clearR) || !sightlines.allows(x, z, clearR)) continue;
      if (!occupancy.accepts(x, z, 4.8)) continue;

      occupancy.add(x, z, 4.4);
      matrices.push(
        new THREE.Matrix4()
          .makeRotationY(rand() * Math.PI * 2)
          .scale(new THREE.Vector3(w, h, w))
          .setPosition(x, g.y - 0.11, z)
      );
      placed++;
    }
    if (placed >= 3 && anchorsOut) {
      anchorsOut.push({ x: anchor.x, y: anchor.y, z: anchor.z, radius: 48, kind: 'cedar' });
    }
  }
  return matrices;
}

/**
 * Place a rock (`mountainside` or `boulder_01`) safely using strict 9-point footprint grounding
 * matching `test_world_surfaces.ts` (`gap >= 0 && gap < 0.38 * size.y`).
 */
export function tryGroundRock(
  surface: BiomeSurface,
  sightlines: ScenerySightlines,
  x: number,
  z: number,
  size: number,
  angle: number,
  maxSlope = 0.42
): THREE.Matrix4 | null {
  const width = size;
  const depth = size * 0.74;
  const height = size * 0.79;
  const radius = Math.hypot(width, depth) * 0.56;
  if (!surface.clear(x, z, radius) || !sightlines.allows(x, z, radius)) return null;
  const ground = surface.sample(x, z);
  if (!ground || ground.slope > maxSlope) return null;

  const matrix = new THREE.Matrix4().makeRotationY(angle).scale(new THREE.Vector3(width, height, depth));
  matrix.setPosition(x, ground.y, z);
  const pt = new THREE.Vector3();
  let low = ground.y;
  let high = ground.y;
  for (const u of [-0.5, 0, 0.5]) {
    for (const v of [-0.5, 0, 0.5]) {
      pt.set(u, 0, v).applyMatrix4(matrix);
      const s = surface.sample(pt.x, pt.z);
      if (!s) return null;
      low = Math.min(low, s.y);
      high = Math.max(high, s.y);
    }
  }
  // Keep full 9-point burial strictly below 0.35 * height (headroom under test_world_surfaces 0.38 limit)
  if (high - low > 0.30 * height) return null;
  const finalY = low - height * 0.05;
  // Double-check center burial too
  if (ground.y - finalY > 0.34 * height) return null;
  return matrix.setPosition(x, finalY, z);
}

/**
 * Place a photogrammetry `island_tree_01` safely respecting its asymmetric trunk root probe (-0.05, 0, 0.07)
 * matching `test_world_surfaces.ts` (`root >= 0 && root <= 0.5`).
 * When `alignToContour` is enabled, steep hillsides orient the root offset along the level contour line
 * so realistic photo-scanned broadleaf trees ground cleanly even on 45 deg slopes!
 */
export function tryGroundBroadleaf(
  surface: BiomeSurface,
  sightlines: ScenerySightlines,
  x: number,
  z: number,
  size: number,
  angle: number,
  maxSlope = 0.55,
  alignToContour = false
): THREE.Matrix4 | null {
  const width = size * 0.84;
  const radius = Math.hypot(width, width) * 0.56;
  if (!surface.clear(x, z, radius) || !sightlines.allows(x, z, radius)) return null;
  const ground = surface.sample(x, z);
  if (!ground || ground.slope > maxSlope) return null;

  let finalAngle = angle;
  if (alignToContour && ground.slope > 0.24) {
    const [tx, tz] = sampleContourTangent(surface, x, z, 8);
    const rootPhi = Math.atan2(-0.05, 0.07);
    const flip = angle > Math.PI ? Math.PI : 0;
    const jitter = ((angle % 1) - 0.5) * 0.26;
    finalAngle = Math.atan2(tx, tz) - rootPhi + flip + jitter;
  }

  const matrix = new THREE.Matrix4().makeRotationY(finalAngle).scale(new THREE.Vector3(width, size, width));
  matrix.setPosition(x, ground.y, z);
  const pt = new THREE.Vector3(-0.05, 0, 0.07).applyMatrix4(matrix);
  const rootS = surface.sample(pt.x, pt.z);
  if (!rootS || Math.abs(ground.y - rootS.y) > 0.34) return null;
  const y = Math.min(ground.y, rootS.y) - 0.09;
  if (ground.y - y > 0.46 || rootS.y - y > 0.46) return null;
  return matrix.setPosition(x, y, z);
}

/**
 * Build-time terrain vertex tinting under ecological groves (0 extra textures, 0 extra DrawCalls).
 * Keeps forested slopes looking rich and cohesive even beyond LOD culling distance.
 */
export function tintTerrainUnderGroves(
  geometry: THREE.BufferGeometry,
  anchors: readonly GroveAnchor[]
): void {
  if (anchors.length === 0) return;
  const pos = geometry.getAttribute('position');
  const col = geometry.getAttribute('color');
  if (!pos || !col) return;

  // Spatial bucket index over grove anchors for O(1) vertex lookup
  const cellSize = 110;
  const bins = new Map<number, GroveAnchor[]>();
  const key = (ix: number, iz: number) => (ix + 16384) * 32768 + (iz + 16384);
  for (const a of anchors) {
    const span = Math.ceil(a.radius / cellSize);
    const ix = Math.floor(a.x / cellSize);
    const iz = Math.floor(a.z / cellSize);
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const k = key(ix + dx, iz + dz);
        let list = bins.get(k);
        if (!list) { list = []; bins.set(k, list); }
        list.push(a);
      }
    }
  }

  const cedarTint = new THREE.Color(0x7c9684);  // Cool deep cedar floor shadow (-12% luma)
  const sakuraTint = new THREE.Color(0xdcc2cc); // Soft fallen-petal & moss ground blush
  const rockTint = new THREE.Color(0x8c8d8e);   // Weathered talus grey-stone apron
  const cur = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const list = bins.get(key(Math.floor(x / cellSize), Math.floor(z / cellSize)));
    if (!list) continue;
    let cedarW = 0, sakuraW = 0, rockW = 0;
    for (const a of list) {
      const d = Math.hypot(x - a.x, z - a.z);
      if (d >= a.radius) continue;
      const w = smoothstep(a.radius, a.radius * 0.25, d);
      if (a.kind === 'cedar') cedarW = Math.max(cedarW, w);
      else if (a.kind === 'sakura') sakuraW = Math.max(sakuraW, w);
      else rockW = Math.max(rockW, w);
    }
    if (cedarW <= 0 && sakuraW <= 0 && rockW <= 0) continue;
    cur.fromBufferAttribute(col, i);
    if (cedarW > 0) cur.lerp(cur.clone().multiply(cedarTint), cedarW * 0.55);
    if (sakuraW > 0) cur.lerp(cur.clone().multiply(sakuraTint), sakuraW * 0.34);
    if (rockW > 0) cur.lerp(cur.clone().multiply(rockTint), rockW * 0.45);
    col.setXYZ(i, cur.r, cur.g, cur.b);
  }
  col.needsUpdate = true;
}

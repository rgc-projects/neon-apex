import type { CitySite } from './CitySkyline';

export interface ParcelCell {
  readonly i: number;
  readonly j: number;
  readonly x: number;
  readonly z: number;
  readonly topY: number;
}

export interface TrafficLaneSegment {
  readonly x0: number;
  readonly y: number;
  readonly z0: number;
  readonly dx: number;
  readonly dz: number;
  readonly length: number;
  readonly laneSign: 1 | -1;
}

export interface WaterfrontEdge {
  /** Midpoint of the exposed land-to-water parcel boundary. */
  readonly x: number;
  readonly z: number;
  /** Outward unit normal pointing from land into open water. */
  readonly nx: number;
  readonly nz: number;
  readonly topY: number;
  readonly length: number;
  readonly i: number;
  readonly j: number;
}

function cellKey(i: number, j: number): string {
  return `${i},${j}`;
}

/**
 * Shared street-grid & waterfront topology extracted directly from the actual
 * rendered city parcel grid. Guarantees traffic lanes stay strictly on supported
 * streets (never entering water or buildings) and seawalls hug real shorelines.
 */
export function buildParcelLookup(parcels: readonly ParcelCell[]): Map<string, ParcelCell> {
  const map = new Map<string, ParcelCell>();
  for (const p of parcels) {
    map.set(cellKey(p.i, p.j), p);
  }
  return map;
}

function segmentHitsBuilding(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  sites: readonly CitySite[],
  margin = 2.5
): boolean {
  const minX = Math.min(x0, x1) - margin;
  const maxX = Math.max(x0, x1) + margin;
  const minZ = Math.min(z0, z1) - margin;
  const maxZ = Math.max(z0, z1) + margin;
  for (const s of sites) {
    const hw = s.width * 0.52;
    const hd = s.depth * 0.52;
    if (s.x + hw < minX || s.x - hw > maxX || s.z + hd < minZ || s.z - hd > maxZ) continue;
    // Axis-aligned street segments can test directly against expanded building AABB
    if (Math.abs(x1 - x0) < 0.01) {
      if (x0 >= s.x - hw - margin && x0 <= s.x + hw + margin &&
          Math.max(z0, z1) >= s.z - hd - margin && Math.min(z0, z1) <= s.z + hd + margin) {
        return true;
      }
    } else {
      if (z0 >= s.z - hd - margin && z0 <= s.z + hd + margin &&
          Math.max(x0, x1) >= s.x - hw - margin && Math.min(x0, x1) <= s.x + hw + margin) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Extract contiguous two-way avenue lanes running along parcel-boundary service streets
 * (matching CityGroundMaterial's boundary corridors between adjacent flat parcels).
 */
export function extractTrafficLanes(
  parcels: readonly ParcelCell[],
  sites: readonly CitySite[],
  block: number
): TrafficLaneSegment[] {
  const lookup = buildParcelLookup(parcels);
  const lanes: TrafficLaneSegment[] = [];
  const laneOffset = 2.1;

  // Group contiguous horizontal corridors along shared Z boundaries (between row j and j+1)
  const zBoundaries = new Map<number, ParcelCell[]>();
  const xBoundaries = new Map<number, ParcelCell[]>();

  for (const p of parcels) {
    const north = lookup.get(cellKey(p.i, p.j + 1));
    if (north && Math.abs(north.topY - p.topY) < 0.05) {
      const list = zBoundaries.get(p.j) ?? [];
      list.push(p);
      zBoundaries.set(p.j, list);
    }
    const east = lookup.get(cellKey(p.i + 1, p.j));
    if (east && Math.abs(east.topY - p.topY) < 0.05) {
      const list = xBoundaries.get(p.i) ?? [];
      list.push(p);
      xBoundaries.set(p.i, list);
    }
  }

  // East-West avenues along z = (j + 0.5) * block
  for (const [j, list] of zBoundaries) {
    list.sort((a, b) => a.i - b.i);
    let runStart = 0;
    while (runStart < list.length) {
      let runEnd = runStart;
      while (runEnd + 1 < list.length && list[runEnd + 1].i === list[runEnd].i + 1 &&
        Math.abs(list[runEnd + 1].topY - list[runStart].topY) < 0.05) {
        runEnd++;
      }
      const spanCells = runEnd - runStart + 1;
      if (spanCells >= 2) {
        const y = list[runStart].topY;
        const xStart = list[runStart].x - block * 0.42;
        const xEnd = list[runEnd].x + block * 0.42;
        const zCenter = (j + 0.5) * block;
        const length = xEnd - xStart;
        if (length >= 80 && !segmentHitsBuilding(xStart, zCenter, xEnd, zCenter, sites, 3.0)) {
          lanes.push({ x0: xStart, y, z0: zCenter + laneOffset, dx: 1, dz: 0, length, laneSign: 1 });
          lanes.push({ x0: xEnd, y, z0: zCenter - laneOffset, dx: -1, dz: 0, length, laneSign: -1 });
        }
      }
      runStart = runEnd + 1;
    }
  }

  // North-South avenues along x = (i + 0.5) * block
  for (const [i, list] of xBoundaries) {
    list.sort((a, b) => a.j - b.j);
    let runStart = 0;
    while (runStart < list.length) {
      let runEnd = runStart;
      while (runEnd + 1 < list.length && list[runEnd + 1].j === list[runEnd].j + 1 &&
        Math.abs(list[runEnd + 1].topY - list[runStart].topY) < 0.05) {
        runEnd++;
      }
      const spanCells = runEnd - runStart + 1;
      if (spanCells >= 2) {
        const y = list[runStart].topY;
        const zStart = list[runStart].z - block * 0.42;
        const zEnd = list[runEnd].z + block * 0.42;
        const xCenter = (i + 0.5) * block;
        const length = zEnd - zStart;
        if (length >= 80 && !segmentHitsBuilding(xCenter, zStart, xCenter, zEnd, sites, 3.0)) {
          lanes.push({ x0: xCenter - laneOffset, y, z0: zStart, dx: 0, dz: 1, length, laneSign: 1 });
          lanes.push({ x0: xCenter + laneOffset, y, z0: zEnd, dx: 0, dz: -1, length, laneSign: -1 });
        }
      }
      runStart = runEnd + 1;
    }
  }

  return lanes;
}

/**
 * Extract exposed parcel-to-water boundaries where an occupied land parcel sits next to
 * open water (missing neighbor cell inside the bay/harbor zone).
 */
export function extractWaterfrontEdges(
  parcels: readonly ParcelCell[],
  block: number,
  isWaterCell: (x: number, z: number, i: number, j: number) => boolean
): WaterfrontEdge[] {
  const lookup = buildParcelLookup(parcels);
  const edges: WaterfrontEdge[] = [];
  const half = block * 0.5;
  const dirs: readonly [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (const p of parcels) {
    for (const [di, dj] of dirs) {
      const ni = p.i + di;
      const nj = p.j + dj;
      if (lookup.has(cellKey(ni, nj))) continue;
      const nx = ni * block;
      const nz = nj * block;
      if (!isWaterCell(nx, nz, ni, nj)) continue;
      edges.push({
        x: p.x + di * half,
        z: p.z + dj * half,
        nx: di,
        nz: dj,
        topY: p.topY,
        length: block,
        i: p.i,
        j: p.j,
      });
    }
  }

  return edges;
}

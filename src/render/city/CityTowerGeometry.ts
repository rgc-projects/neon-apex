import * as THREE from 'three';

export type TowerSilhouette = 'box' | 'chamfer' | 'cylinder' | 'slanted' | 'diagrid';

interface FaceVertex {
  px: number;
  py: number;
  pz: number;
  nx: number;
  ny: number;
  nz: number;
  rx: number;
  ry: number;
  rz: number;
  uNorm: number;
  spanFrac: number;
  isFacade: number;
}

function finalizeGeometry(verts: FaceVertex[], indices: number[]): THREE.BufferGeometry {
  const n = verts.length;
  const pos = new Float32Array(n * 3);
  const norm = new Float32Array(n * 3);
  const right = new Float32Array(n * 3);
  const wallCoord = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = verts[i];
    pos[i * 3] = v.px;
    pos[i * 3 + 1] = v.py;
    pos[i * 3 + 2] = v.pz;
    norm[i * 3] = v.nx;
    norm[i * 3 + 1] = v.ny;
    norm[i * 3 + 2] = v.nz;
    right[i * 3] = v.rx;
    right[i * 3 + 1] = v.ry;
    right[i * 3 + 2] = v.rz;
    wallCoord[i * 3] = v.uNorm;
    wallCoord[i * 3 + 1] = v.spanFrac;
    wallCoord[i * 3 + 2] = v.isFacade;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setAttribute('aFaceRight', new THREE.BufferAttribute(right, 3));
  geo.setAttribute('aWallCoord', new THREE.BufferAttribute(wallCoord, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build a prism from a CCW 2D polygon in XZ (contained inside [-0.5, 0.5]^2),
 * with optional top-y function (for slanted crowns) and top inset (for tapered diagrids).
 */
function buildPrismGeometry(
  ring: readonly [number, number][],
  opts: {
    topY?: (x: number, z: number) => number;
    topInset?: number;
    continuousPerimeter?: boolean;
    diagridFlag?: number;
  } = {}
): THREE.BufferGeometry {
  const topYFn = opts.topY ?? (() => 0.5);
  const topInset = opts.topInset ?? 1.0;
  const continuous = opts.continuousPerimeter ?? false;
  const diagridFlag = opts.diagridFlag ?? 0;

  const verts: FaceVertex[] = [];
  const indices: number[] = [];

  // Precompute total perimeter if continuous (cylindrical towers wrap rooms seamlessly)
  let totalPerim = 0;
  const edgeLens: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    edgeLens.push(len);
    totalPerim += len;
  }

  let accum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const len = edgeLens[i];
    // Outward normal for CCW ring in XZ (viewing from +Y): (dz, 0, -dx) normalized
    // Note: in Three.js XZ, X is right and Z is toward viewer, so CCW in (x, -z) has outward normal (-dz, 0, dx) or check cross((dx,0,dz), (0,1,0)) = (-dz, 0, dx).
    // Let's guarantee outward normal by aligning with midpoint radial direction!
    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;
    let nx = -dz / len;
    let nz = dx / len;
    if (nx * midX + nz * midZ < 0) {
      nx = -nx;
      nz = -nz;
    }
    // Horizontal facade right axis pointing right when looking at the exterior face
    const rx = nz;
    const rz = -nx;
    // Order edge endpoints so uNorm goes 0 -> 1 along `right`
    const dotDir = dx * rx + dz * rz;
    const p0x = dotDir >= 0 ? ax : bx;
    const p0z = dotDir >= 0 ? az : bz;
    const p1x = dotDir >= 0 ? bx : ax;
    const p1z = dotDir >= 0 ? bz : az;

    const u0 = continuous ? accum / totalPerim : 0;
    const u1 = continuous ? (accum + len) / totalPerim : 1;
    const spanFrac = continuous ? totalPerim : len;
    accum += len;

    const ty0 = topYFn(p0x * topInset, p0z * topInset);
    const ty1 = topYFn(p1x * topInset, p1z * topInset);

    const base = verts.length;
    const isFacade = 1 + diagridFlag; // 1.0 = normal facade, 2.0 = diagrid exoskeleton facade
    verts.push(
      { px: p0x, py: -0.5, pz: p0z, nx, ny: 0, nz, rx, ry: 0, rz, uNorm: u0, spanFrac, isFacade },
      { px: p1x, py: -0.5, pz: p1z, nx, ny: 0, nz, rx, ry: 0, rz, uNorm: u1, spanFrac, isFacade },
      { px: p1x * topInset, py: ty1, pz: p1z * topInset, nx, ny: 0, nz, rx, ry: 0, rz, uNorm: u1, spanFrac, isFacade },
      { px: p0x * topInset, py: ty0, pz: p0z * topInset, nx, ny: 0, nz, rx, ry: 0, rz, uNorm: u0, spanFrac, isFacade }
    );
    // Outward-facing CCW winding
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // Top cap (non-glazed roof surface, isFacade = 0)
  const topCenterIdx = verts.length;
  const topCenterY = topYFn(0, 0);
  // Estimate slanted top normal
  const dYdx = (topYFn(0.25, 0) - topYFn(-0.25, 0)) / 0.5;
  const dYdz = (topYFn(0, 0.25) - topYFn(0, -0.25)) / 0.5;
  const tNorm = new THREE.Vector3(-dYdx, 1, -dYdz).normalize();
  verts.push({
    px: 0, py: topCenterY, pz: 0,
    nx: tNorm.x, ny: tNorm.y, nz: tNorm.z,
    rx: 1, ry: 0, rz: 0, uNorm: 0, spanFrac: 0, isFacade: 0,
  });
  const topRingStart = verts.length;
  for (const [x, z] of ring) {
    const tx = x * topInset;
    const tz = z * topInset;
    verts.push({
      px: tx, py: topYFn(tx, tz), pz: tz,
      nx: tNorm.x, ny: tNorm.y, nz: tNorm.z,
      rx: 1, ry: 0, rz: 0, uNorm: 0, spanFrac: 0, isFacade: 0,
    });
  }
  for (let i = 0; i < ring.length; i++) {
    const a = topRingStart + i;
    const b = topRingStart + ((i + 1) % ring.length);
    // Ensure upward-facing winding
    const ax = verts[a].px, az = verts[a].pz;
    const bx = verts[b].px, bz = verts[b].pz;
    const crossY = az * bx - ax * bz;
    if (crossY >= 0) indices.push(topCenterIdx, a, b);
    else indices.push(topCenterIdx, b, a);
  }

  // Bottom cap (non-glazed)
  const botCenterIdx = verts.length;
  verts.push({
    px: 0, py: -0.5, pz: 0,
    nx: 0, ny: -1, nz: 0,
    rx: 1, ry: 0, rz: 0, uNorm: 0, spanFrac: 0, isFacade: 0,
  });
  const botRingStart = verts.length;
  for (const [x, z] of ring) {
    verts.push({
      px: x, py: -0.5, pz: z,
      nx: 0, ny: -1, nz: 0,
      rx: 1, ry: 0, rz: 0, uNorm: 0, spanFrac: 0, isFacade: 0,
    });
  }
  for (let i = 0; i < ring.length; i++) {
    const a = botRingStart + i;
    const b = botRingStart + ((i + 1) % ring.length);
    const ax = verts[a].px, az = verts[a].pz;
    const bx = verts[b].px, bz = verts[b].pz;
    const crossY = az * bx - ax * bz;
    if (crossY >= 0) indices.push(botCenterIdx, b, a);
    else indices.push(botCenterIdx, a, b);
  }

  return finalizeGeometry(verts, indices);
}

const BOX_RING: readonly [number, number][] = [
  [-0.5, 0.5],
  [0.5, 0.5],
  [0.5, -0.5],
  [-0.5, -0.5],
];

const CHAMFER_C = 0.16;
const CHAMFER_RING: readonly [number, number][] = [
  [-0.5 + CHAMFER_C, 0.5],
  [0.5 - CHAMFER_C, 0.5],
  [0.5, 0.5 - CHAMFER_C],
  [0.5, -0.5 + CHAMFER_C],
  [0.5 - CHAMFER_C, -0.5],
  [-0.5 + CHAMFER_C, -0.5],
  [-0.5, -0.5 + CHAMFER_C],
  [-0.5, 0.5 - CHAMFER_C],
];

function createCylinderRing(sides = 20): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pts.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5]);
  }
  return pts;
}

const CYLINDER_RING = createCylinderRing(20);

/** Create a canonical unit-cube-bounded geometry for one of the 5 instanced tower silhouettes. */
export function createTowerSilhouetteGeometry(silhouette: TowerSilhouette): THREE.BufferGeometry {
  switch (silhouette) {
    case 'chamfer':
      return buildPrismGeometry(CHAMFER_RING);
    case 'cylinder':
      return buildPrismGeometry(CYLINDER_RING, { continuousPerimeter: true });
    case 'slanted':
      return buildPrismGeometry(BOX_RING, {
        topY: (x, z) => 0.36 + 0.14 * (x + z),
      });
    case 'diagrid':
      return buildPrismGeometry(CHAMFER_RING, {
        topInset: 0.9,
        diagridFlag: 1,
      });
    case 'box':
    default:
      return buildPrismGeometry(BOX_RING);
  }
}

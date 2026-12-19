import * as THREE from 'three';
import { WORLD_UP } from '../utils/math';
import type { SplineSample, TrackSpline } from './TrackSpline';

export const HELIX_X = 695;
export const HELIX_Z = -805;
const CAP_HEIGHT = 2.2;
// Depths are measured along the road normal, not world Y. Leave room for the
// 3.2 m girder and the changing pitch/roll across the 3.6 m length of each cap.
const CAP_DEPTH = 3.7 + CAP_HEIGHT / 2;

/** The renderer and the headless road-clearance test use the same instance matrices. */
export function createCoasterSupports(
  spline: TrackSpline,
  waterY: number,
  steel: THREE.Material,
  titanium: THREE.Material,
  cyan: THREE.Material,
  magenta: THREE.Material
) {
  const { samples, sampleCount, halfWidth } = spline;
  const radius = (f: SplineSample) => Math.hypot(f.pos.x - HELIX_X, f.pos.z - HELIX_Z);
  const pylons: SplineSample[] = [];
  const braces: SplineSample[] = [];
  const anchor = new THREE.Vector3();
  const hasLowerDeck = (i: number) => {
    for (let j = 0; j < sampleCount; j += 6) {
      const gap = Math.abs(j - i);
      if (Math.min(gap, sampleCount - gap) < 28) continue;
      const other = samples[j].pos;
      if (other.y < anchor.y && Math.hypot(other.x - anchor.x, other.z - anchor.z) < halfWidth * 2 + 12) return true;
    }
    return false;
  };
  for (let i = 0; i < sampleCount; i += 28) {
    const f = samples[i];
    if (f.up.y < 0.84 || radius(f) < 228) continue; // External loop legs or central spire instead.
    anchor.copy(f.pos).addScaledVector(f.up, -CAP_DEPTH);
    if (anchor.y - waterY >= 4 && !hasLowerDeck(i)) pylons.push(f);
  }
  for (let i = 0; i < sampleCount; i += 44) {
    const f = samples[i];
    const r = radius(f);
    if (r >= 140 && r <= 215) braces.push(f);
  }

  const columns = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.45, 2.2, 1, 10), steel, pylons.length);
  const caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, CAP_HEIGHT, 3.6), titanium, pylons.length + braces.length);
  const ring = new THREE.TorusGeometry(2.05, 0.32, 8, 16).rotateX(Math.PI / 2);
  const cyanRings = new THREE.InstancedMesh(ring, cyan, Math.ceil(pylons.length / 2));
  const magentaRings = new THREE.InstancedMesh(ring, magenta, Math.floor(pylons.length / 2));
  const struts = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.1, 1.5, 1, 8), titanium, braces.length);

  const matrix = new THREE.Matrix4();
  const scale = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const setCap = (f: SplineSample, index: number, width: number) => {
    anchor.copy(f.pos).addScaledVector(f.up, -CAP_DEPTH);
    matrix.makeBasis(f.right, f.up, axis.copy(f.tangent).negate());
    matrix.scale(scale.set(width, 1, 1)).setPosition(anchor);
    caps.setMatrixAt(index, matrix);
  };
  pylons.forEach((f, i) => {
    setCap(f, i, spline.roadWidth * 0.72);
    // Only the cap banks. The vertical tube and its horizontal ring share the shifted anchor.
    const height = anchor.y - waterY;
    matrix.makeScale(1, height, 1).setPosition(anchor.x, waterY + height / 2, anchor.z);
    columns.setMatrixAt(i, matrix);
    matrix.makeTranslation(anchor.x, anchor.y - 2.6, anchor.z);
    (i % 2 ? magentaRings : cyanRings).setMatrixAt(Math.floor(i / 2), matrix);
  });

  const from = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  braces.forEach((f, i) => {
    // A radial tube aimed at the road centre cuts through the low inside lane.
    // Land it on the underside of a wide cap near the tower-facing edge instead.
    setCap(f, pylons.length + i, spline.roadWidth - 2);
    from.set(HELIX_X, Math.max(waterY + 12, f.pos.y - 16), HELIX_Z);
    const side = axis.subVectors(from, f.pos).dot(f.right) > 0 ? 1 : -1;
    // Seat the 1.1 m radius tip 0.4 m below the bottom face: the tube still
    // overlaps the cap, with room for the curb above the full approach span.
    anchor.addScaledVector(f.right, side * (halfWidth - 1.5)).addScaledVector(f.up, -CAP_HEIGHT / 2 - 0.4);
    const length = axis.subVectors(anchor, from).length();
    rotation.setFromUnitVectors(WORLD_UP, axis.normalize());
    matrix.compose(from.lerp(anchor, 0.5), rotation, scale.set(1, length, 1));
    struts.setMatrixAt(i, matrix);
  });
  return { columns, caps, cyanRings, magentaRings, struts };
}

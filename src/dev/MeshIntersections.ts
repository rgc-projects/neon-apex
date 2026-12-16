import * as THREE from 'three';

export interface Face {
  vertices: THREE.Vector3[];
  box: THREE.Box3;
}

export function faces(meshes: THREE.Mesh[], region?: THREE.Box3): Face[] {
  const result: Face[] = [];
  for (const mesh of meshes) {
    const { index, attributes: { position } } = mesh.geometry;
    const vertex = (i: number) => {
      const point = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(point.lengthSq())) throw new Error(`Invalid vertex: ${mesh.name} #${i}`);
      return point;
    };
    const points = Array.from({ length: position.count }, (_, i) => vertex(i));
    const at = (i: number) => points[index?.getX(i) ?? i];
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const vertices = [at(i), at(i+1), at(i+2)];
      const box = new THREE.Box3().setFromPoints(vertices);
      if (!region || region.intersectsBox(box)) result.push({ vertices, box });
    }
  }
  return result;
}

const axis = new THREE.Vector3();
const edges = () => [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const e = edges(), f = edges(), n = new THREE.Vector3(), m = new THREE.Vector3();

/** Triangle SAT: two normals, nine edge pairs, and in-plane axes for coplanar faces. */
function intersects(a: Face, b: Face) {
  if (!a.box.intersectsBox(b.box)) return false;
  const v = a.vertices, w = b.vertices;
  const separated = (u: THREE.Vector3) => {
    const x = u.dot(v[0]), y = u.dot(v[1]), z = u.dot(v[2]);
    const p = u.dot(w[0]), q = u.dot(w[1]), r = u.dot(w[2]);
    const tolerance = 1e-9 * u.length();
    return Math.max(x,y,z) + tolerance < Math.min(p,q,r) || Math.max(p,q,r) + tolerance < Math.min(x,y,z);
  };
  for (let i = 0; i < 3; i++) {
    e[i].subVectors(v[i], v[(i+1)%3]);
    f[i].subVectors(w[i], w[(i+1)%3]);
  }
  n.crossVectors(e[0], e[1]);
  m.crossVectors(f[0], f[1]);
  if (n.lengthSq() < 1e-24 || m.lengthSq() < 1e-24 || separated(n) || separated(m)) return false;
  for (let i = 0; i < 3; i++) {
    if (separated(axis.crossVectors(n, e[i])) || separated(axis.crossVectors(m, f[i]))) return false;
    for (const edge of f) if (separated(axis.crossVectors(e[i], edge))) return false;
  }
  return true;
}

/** Count intersecting triangles of the first part, not the number of candidate pairs. */
export function hits(left: Face[], right: Face[]): number {
  if (!left.length || !right.length) return 0;
  const bounds = new THREE.Box3();
  for (const face of right) bounds.union(face.box);
  let count = 0;
  for (const a of left) {
    if (!a.box.intersectsBox(bounds)) continue;
    for (const b of right) {
      if (intersects(a, b)) { count++; break; }
    }
  }
  return count;
}

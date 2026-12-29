import * as THREE from 'three';

export interface SpatialBucketOptions {
  /** World-space horizontal cell size in meters (default 600m) */
  cellSize?: number;
  /** Optional per-instance colors matching `matrices` order */
  colors?: THREE.Color[];
  /** Extra padding added to each bucket's bounding box for safe frustum culling */
  boundsPadding?: number;
  /** Optional parent group to attach generated InstancedMesh buckets to */
  parent?: THREE.Group;
  /** Optional mesh name prefix */
  namePrefix?: string;
}

export interface SpatialBucketResult {
  meshes: THREE.InstancedMesh[];
  bucketCount: number;
  totalInstances: number;
}

/**
 * Splits a large static `InstancedMesh` instance list into 2D spatial grid buckets with
 * exact per-bucket `boundingBox` & `boundingSphere` and `frustumCulled = true`.
 * Three.js then natively frustum-culls entire off-screen buckets with 0 per-frame JS overhead.
 */
export function buildSpatialInstancedBuckets(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: readonly THREE.Matrix4[],
  options: SpatialBucketOptions = {}
): SpatialBucketResult {
  const total = matrices.length;
  if (total === 0) {
    return { meshes: [], bucketCount: 0, totalInstances: 0 };
  }

  const cellSize = Math.max(50, options.cellSize ?? 600);
  const padding = options.boundsPadding ?? 2.0;
  const colors = options.colors;

  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  const baseBox = geometry.boundingBox ?? new THREE.Box3(
    new THREE.Vector3(-1, -1, -1),
    new THREE.Vector3(1, 1, 1)
  );

  const cells = new Map<string, number[]>();
  for (let i = 0; i < total; i++) {
    const e = matrices[i].elements;
    const gx = Math.floor(e[12] / cellSize);
    const gz = Math.floor(e[14] / cellSize);
    const key = `${gx},${gz}`;
    let list = cells.get(key);
    if (!list) {
      list = [];
      cells.set(key, list);
    }
    list.push(i);
  }

  const meshes: THREE.InstancedMesh[] = [];
  const tmpBox = new THREE.Box3();
  let bucketIdx = 0;

  for (const indices of cells.values()) {
    const inst = new THREE.InstancedMesh(geometry, material, indices.length);
    const bucketBox = new THREE.Box3();

    for (let k = 0; k < indices.length; k++) {
      const srcIdx = indices[k];
      const mat = matrices[srcIdx];
      inst.setMatrixAt(k, mat);
      if (colors && colors[srcIdx]) {
        inst.setColorAt(k, colors[srcIdx]);
      }
      tmpBox.copy(baseBox).applyMatrix4(mat);
      bucketBox.union(tmpBox);
    }

    bucketBox.expandByScalar(padding);
    inst.boundingBox = bucketBox;
    inst.boundingSphere = bucketBox.getBoundingSphere(new THREE.Sphere());
    inst.frustumCulled = true;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    if (options.namePrefix) {
      inst.name = `${options.namePrefix}_b${bucketIdx}`;
    }
    if (options.parent) {
      options.parent.add(inst);
    }
    meshes.push(inst);
    bucketIdx++;
  }

  return {
    meshes,
    bucketCount: meshes.length,
    totalInstances: total,
  };
}

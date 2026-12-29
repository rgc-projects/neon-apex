import * as THREE from 'three';
import { QualityPreset } from '../../settings/SettingsManager';

export type SceneryLodTier = 'detail' | 'near' | 'mid';

export interface SceneryLodBand {
  object: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  tier: SceneryLodTier;
}

interface PresetRanges {
  detail: number;
  near: number;
  mid: number;
}

const PRESET_LOD_RANGES: Record<QualityPreset, PresetRanges> = {
  low: { detail: 55, near: 90, mid: 220 },
  medium: { detail: 85, near: 135, mid: 360 },
  high: { detail: 115, near: 185, mid: 520 },
  ultra: { detail: 145, near: 235, mid: 680 },
  custom: { detail: 115, near: 185, mid: 520 },
};

/**
 * Hysteresis-stabilized distance LOD controller for newly added detail prop buckets.
 * - Uses 15% hysteresis (show at R, hide at 1.15*R) to eliminate threshold pop-in flicker.
 * - Controls ONLY supplemental detail layers; never shrinks core road, barriers, or hero landmarks.
 * - Zero per-frame heap allocations.
 */
export class SceneryLOD {
  private readonly entries: SceneryLodBand[] = [];
  private readonly batches: {
    mesh: THREE.InstancedMesh; tier: SceneryLodTier; matrices: THREE.Matrix4[];
    spheres: THREE.Sphere[]; active: Uint8Array; order: Int32Array; shadowCount: number;
  }[] = [];
  private terrain?: { geometry: THREE.PlaneGeometry; strips: THREE.Box3[]; indicesPerStrip: number };
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private detailDist: number;
  private nearDist: number;
  private midDist: number;

  constructor(preset: QualityPreset = 'high') {
    const r = PRESET_LOD_RANGES[preset] ?? PRESET_LOD_RANGES.high;
    this.detailDist = r.detail;
    this.nearDist = r.near;
    this.midDist = r.mid;
  }

  public setPreset(preset: QualityPreset): void {
    const r = PRESET_LOD_RANGES[preset] ?? PRESET_LOD_RANGES.high;
    this.detailDist = r.detail;
    this.nearDist = r.near;
    this.midDist = r.mid;
  }

  public add(object: THREE.Object3D, center: THREE.Vector3, radius: number, tier: SceneryLodTier): void {
    this.entries.push({
      object,
      center: center.clone(),
      radius: Math.max(0, radius),
      tier,
    });
  }

  public addInstancedBuckets(meshes: readonly THREE.InstancedMesh[], tier: SceneryLodTier): void {
    for (const m of meshes) {
      if (!m.boundingSphere) m.computeBoundingSphere();
      const s = m.boundingSphere;
      if (s) {
        this.add(m, s.center, s.radius, tier);
      }
    }
  }

  // For a world-space, non-shadow-casting heightfield, the visible rows form
  // a conservative contiguous draw range. Keep the original indices and one
  // draw call even on hairpins. Adjacent strips share their boundary row.
  public addTerrain(geometry: THREE.PlaneGeometry): void {
    const { widthSegments: width, heightSegments: height } = geometry.parameters;
    const positions = geometry.getAttribute('position');
    const rows = 8;
    const strips: THREE.Box3[] = [];
    const v = new THREE.Vector3();
    for (let row = 0; row < height; row += rows) {
      const box = new THREE.Box3();
      const end = (Math.min(height, row + rows) + 1) * (width + 1);
      for (let i = row * (width + 1); i < end; i++) box.expandByPoint(v.fromBufferAttribute(positions, i));
      strips.push(box.expandByScalar(2));
    }
    this.terrain = { geometry, strips, indicesPerStrip: rows * width * 6 };
  }

  // Dense kits benefit from finer rejection than a cell-sized bounding sphere.
  // Compact into a fixed buffer, uploading only when membership changes.
  public addBatch(mesh: THREE.InstancedMesh, matrices: THREE.Matrix4[], tier: SceneryLodTier): void {
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const spheres = matrices.map(m => {
      const bound = mesh.geometry.boundingSphere!.clone().applyMatrix4(m);
      bound.radius += 1;
      return bound;
    });
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    const batch = { mesh, matrices, tier, spheres, active: new Uint8Array(matrices.length),
      order: new Int32Array(matrices.length).fill(-1), shadowCount: 0 };
    if (mesh.castShadow) {
      let saved = 0;
      mesh.onBeforeShadow = () => { saved = mesh.count; mesh.count = batch.shadowCount; };
      mesh.onAfterShadow = () => { mesh.count = saved; };
    }
    this.batches.push(batch);
  }

  public updateVisibility(camera: THREE.Camera): void {
    if (!this.batches.length && !this.terrain) return;
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection);
    if (this.terrain) {
      const { geometry, strips, indicesPerStrip } = this.terrain;
      let first = 0, end = strips.length;
      while (first < end && !this.frustum.intersectsBox(strips[first])) first++;
      while (end > first && !this.frustum.intersectsBox(strips[end - 1])) end--;
      const start = first * indicesPerStrip;
      geometry.setDrawRange(start, Math.max(0, Math.min(geometry.index!.count, end * indicesPerStrip) - start));
    }
    for (let b = 0; b < this.batches.length; b++) {
      const { mesh, matrices, tier, spheres, active, order } = this.batches[b];
      const range = tier === 'detail' ? this.detailDist : tier === 'near' ? this.nearDist : this.midDist;
      let count = 0, changed = false;
      const batch = this.batches[b];
      batch.shadowCount = 0;
      // Near casters occupy a prefix. The depth pass draws that prefix alone.
      for (let i = 0; i < matrices.length; i++) {
        const sphere = spheres[i];
        const distanceSq = camera.position.distanceToSquared(sphere.center);
        const limit = (active[i] ? 1.15 : 1) * range + sphere.radius;
        active[i] = distanceSq > limit * limit ? 0 :
          mesh.castShadow && distanceSq < (78 + sphere.radius) ** 2 ? 2 : 1;
      }
      for (let pass = mesh.castShadow ? 2 : 1; pass > 0; pass--) {
        for (let i = 0; i < matrices.length; i++) {
          if (active[i] !== pass || (pass === 1 && !this.frustum.intersectsSphere(spheres[i]))) continue;
          if (order[count] !== i) {
            order[count] = i;
            mesh.setMatrixAt(count, matrices[i]);
            changed = true;
          }
          count++;
        }
        if (pass === 2) batch.shadowCount = count;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public update(camPos: THREE.Vector3): void {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const base = e.tier === 'detail' ? this.detailDist : e.tier === 'near' ? this.nearDist : this.midDist;
      const showLimit = base + e.radius;
      const hideLimit = base * 1.15 + e.radius;

      const dx = camPos.x - e.center.x;
      const dy = camPos.y - e.center.y;
      const dz = camPos.z - e.center.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (e.object.visible) {
        if (distSq > hideLimit * hideLimit) {
          e.object.visible = false;
        }
      } else if (distSq <= showLimit * showLimit) {
        e.object.visible = true;
      }
    }
  }

  public getEntryCount(): number {
    return this.entries.length + this.batches.length;
  }
}

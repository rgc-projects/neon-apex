import * as THREE from 'three';

export interface IndexRange {
  start: number;
  count: number;
}

/**
 * Zero-VRAM-copy draw-range mesh pool for a single continuous track geometry.
 * Every pooled mesh references the EXACT same BufferAttribute & index buffers as `baseGeometry`,
 * varying only `geometry.setDrawRange(start, count)` per contiguous visible chunk span.
 */
export class VisibleRangePool {
  public readonly group = new THREE.Group();
  public readonly meshes: THREE.Mesh[] = [];
  private readonly sliceGeometries: THREE.BufferGeometry[] = [];
  private readonly baseGeometry: THREE.BufferGeometry;
  private readonly fullIndexCount: number;
  private activeSlotCount = 0;

  constructor(
    baseGeometry: THREE.BufferGeometry,
    material: THREE.Material,
    poolSize = 12,
    namePrefix = 'track_slice'
  ) {
    this.baseGeometry = baseGeometry;
    const indexAttr = baseGeometry.getIndex();
    this.fullIndexCount = indexAttr ? indexAttr.count : (baseGeometry.getAttribute('position')?.count ?? 0);

    const count = Math.max(1, poolSize);
    for (let i = 0; i < count; i++) {
      const sliceGeo = new THREE.BufferGeometry();
      for (const attrName in baseGeometry.attributes) {
        sliceGeo.setAttribute(attrName, baseGeometry.attributes[attrName]);
      }
      if (indexAttr) {
        sliceGeo.setIndex(indexAttr);
      }
      sliceGeo.setDrawRange(0, i === 0 ? this.fullIndexCount : 0);

      const mesh = new THREE.Mesh(sliceGeo, material);
      mesh.name = `${namePrefix}_${i}`;
      mesh.frustumCulled = false; // Culled per-chunk by TrackVisibility
      mesh.visible = i === 0 && this.fullIndexCount > 0;
      this.sliceGeometries.push(sliceGeo);
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
    this.activeSlotCount = this.fullIndexCount > 0 ? 1 : 0;
  }

  public showFull(): void {
    if (this.fullIndexCount <= 0) {
      this.hideAll();
      return;
    }
    this.sliceGeometries[0].setDrawRange(0, this.fullIndexCount);
    this.meshes[0].visible = true;
    for (let i = 1; i < this.meshes.length; i++) {
      this.meshes[i].visible = false;
    }
    this.activeSlotCount = 1;
  }

  public hideAll(): void {
    for (let i = 0; i < this.meshes.length; i++) {
      this.meshes[i].visible = false;
    }
    this.activeSlotCount = 0;
  }

  public applyRanges(ranges: readonly IndexRange[], rangeCount: number): void {
    if (rangeCount <= 0 || this.fullIndexCount <= 0) {
      this.hideAll();
      return;
    }
    // Fail-safe: if visible spans exceed pool capacity, draw full geometry so nothing can ever vanish
    if (rangeCount > this.meshes.length) {
      this.showFull();
      return;
    }

    let slot = 0;
    for (let i = 0; i < rangeCount; i++) {
      const r = ranges[i];
      if (r.count <= 0) continue;
      this.sliceGeometries[slot].setDrawRange(r.start, r.count);
      this.meshes[slot].visible = true;
      slot++;
    }
    for (let i = slot; i < this.meshes.length; i++) {
      this.meshes[i].visible = false;
    }
    this.activeSlotCount = slot;
  }

  public getActiveSlotCount(): number {
    return this.activeSlotCount;
  }

  public dispose(): void {
    for (const g of this.sliceGeometries) {
      g.dispose();
    }
    this.baseGeometry.dispose();
    this.sliceGeometries.length = 0;
    this.meshes.length = 0;
  }
}

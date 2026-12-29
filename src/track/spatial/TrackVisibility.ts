import * as THREE from 'three';
import { TrackChunkBounds } from './TrackChunkIndex';
import { IndexRange, VisibleRangePool } from './VisibleRangePool';

export type TrackLayerKind = 'uniform' | 'curb';

interface RegisteredLayer {
  pool: VisibleRangePool;
  kind: TrackLayerKind;
  indicesPerSeg: number;
}

export interface TrackVisibilityStats {
  totalChunks: number;
  visibleChunks: number;
  mergedSpans: number;
}

const MAX_SCRATCH_SPANS = 64;

/**
 * Per-frame zero-GC frustum culler for chunked continuous track ribbons.
 * Tests each ~600m chunk AABB against the camera frustum + a near-camera safety bubble,
 * merges adjacent visible chunks into minimal contiguous draw-range spans, and updates all layers.
 */
export class TrackVisibility {
  public readonly chunks: TrackChunkBounds[];
  private readonly layers: RegisteredLayer[] = [];
  private readonly visibleFlags: Uint8Array;
  private readonly segStartScratch = new Int32Array(MAX_SCRATCH_SPANS);
  private readonly segEndScratch = new Int32Array(MAX_SCRATCH_SPANS);
  private readonly rangeScratch: IndexRange[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly projScreen = new THREE.Matrix4();
  private readonly nearBox = new THREE.Box3();
  private readonly camWorldPos = new THREE.Vector3();

  private lastVisibleChunks = 0;
  private lastMergedSpans = 0;

  constructor(chunks: TrackChunkBounds[]) {
    this.chunks = chunks;
    this.visibleFlags = new Uint8Array(Math.max(1, chunks.length));
    for (let i = 0; i < MAX_SCRATCH_SPANS; i++) {
      this.rangeScratch.push({ start: 0, count: 0 });
    }
    this.lastVisibleChunks = chunks.length;
    this.lastMergedSpans = chunks.length > 0 ? 1 : 0;
  }

  public registerUniformLayer(pool: VisibleRangePool, indicesPerSeg: number): void {
    this.layers.push({ pool, kind: 'uniform', indicesPerSeg });
    pool.showFull();
  }

  public registerCurbLayer(pool: VisibleRangePool): void {
    this.layers.push({ pool, kind: 'curb', indicesPerSeg: 0 });
    pool.showFull();
  }

  public showAll(): void {
    for (let i = 0; i < this.layers.length; i++) {
      this.layers[i].pool.showFull();
    }
    this.lastVisibleChunks = this.chunks.length;
    this.lastMergedSpans = this.chunks.length > 0 ? 1 : 0;
  }

  /**
   * Evaluates chunk AABBs against the final camera frustum (plus a conservative local safety bubble)
   * and updates every registered continuous mesh pool with zero per-frame heap allocations.
   */
  public update(camera: THREE.Camera, safetyRadius = 36): void {
    const chunkCount = this.chunks.length;
    if (chunkCount <= 1 || this.layers.length === 0) {
      return;
    }

    camera.updateMatrixWorld();
    this.projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);

    camera.getWorldPosition(this.camWorldPos);
    this.nearBox.min.set(
      this.camWorldPos.x - safetyRadius,
      this.camWorldPos.y - safetyRadius,
      this.camWorldPos.z - safetyRadius
    );
    this.nearBox.max.set(
      this.camWorldPos.x + safetyRadius,
      this.camWorldPos.y + safetyRadius,
      this.camWorldPos.z + safetyRadius
    );

    let visibleChunks = 0;
    for (let c = 0; c < chunkCount; c++) {
      const box = this.chunks[c].box;
      const vis = this.frustum.intersectsBox(box) || this.nearBox.intersectsBox(box);
      this.visibleFlags[c] = vis ? 1 : 0;
      if (vis) visibleChunks++;
    }

    // Merge contiguous visible chunks into segment spans
    let spanCount = 0;
    let inSpan = false;
    for (let c = 0; c < chunkCount; c++) {
      if (this.visibleFlags[c]) {
        if (!inSpan) {
          if (spanCount >= MAX_SCRATCH_SPANS) {
            this.showAll();
            return;
          }
          this.segStartScratch[spanCount] = c;
          inSpan = true;
        }
        this.segEndScratch[spanCount] = c;
      } else if (inSpan) {
        spanCount++;
        inSpan = false;
      }
    }
    if (inSpan) {
      spanCount++;
    }

    this.lastVisibleChunks = visibleChunks;
    this.lastMergedSpans = spanCount;

    for (let l = 0; l < this.layers.length; l++) {
      const layer = this.layers[l];
      if (layer.kind === 'uniform') {
        const ips = layer.indicesPerSeg;
        for (let s = 0; s < spanCount; s++) {
          const firstChunk = this.chunks[this.segStartScratch[s]];
          const lastChunk = this.chunks[this.segEndScratch[s]];
          this.rangeScratch[s].start = firstChunk.startSeg * ips;
          this.rangeScratch[s].count = (lastChunk.endSeg - firstChunk.startSeg) * ips;
        }
        layer.pool.applyRanges(this.rangeScratch, spanCount);
      } else {
        // Curb layer: sparse indices, still strictly monotonic across chunks
        let curbSpanCount = 0;
        for (let s = 0; s < spanCount; s++) {
          const c0 = this.segStartScratch[s];
          const c1 = this.segEndScratch[s];
          let startIdx = -1;
          let count = 0;
          for (let c = c0; c <= c1; c++) {
            const ch = this.chunks[c];
            if (ch.curbIdxCount > 0) {
              if (startIdx < 0) startIdx = ch.curbStartIdx;
              count += ch.curbIdxCount;
            }
          }
          if (count > 0) {
            this.rangeScratch[curbSpanCount].start = startIdx;
            this.rangeScratch[curbSpanCount].count = count;
            curbSpanCount++;
          }
        }
        layer.pool.applyRanges(this.rangeScratch, curbSpanCount);
      }
    }
  }

  public getStats(): TrackVisibilityStats {
    return {
      totalChunks: this.chunks.length,
      visibleChunks: this.lastVisibleChunks,
      mergedSpans: this.lastMergedSpans,
    };
  }

  public dispose(): void {
    for (const l of this.layers) {
      l.pool.dispose();
    }
    this.layers.length = 0;
  }
}

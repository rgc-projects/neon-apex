import * as THREE from 'three';
import { TrackSpline } from '../TrackSpline';

export interface TrackChunkBounds {
  index: number;
  startSeg: number;
  endSeg: number; // exclusive
  startS: number;
  endS: number;
  box: THREE.Box3;
  curbStartIdx: number;
  curbIdxCount: number;
}

export interface CurbSegmentSpan {
  startIdx: Int32Array;
  idxCount: Int32Array;
}

/**
 * Partitions a continuous track ribbon into ~600m spatial chunks using true vertex positions
 * (road + under-deck + barrier walls) so hairpins, vertical loops, and stacked viaducts are
 * accurately enclosed by each chunk's world-space AABB.
 */
export function buildTrackChunkIndex(
  spline: TrackSpline,
  roadPositions: Float32Array,
  deckPositions: Float32Array,
  wallPositions: Float32Array,
  curbSpans: CurbSegmentSpan | null,
  targetChunkLength = 600,
  roadStride = 2
): TrackChunkBounds[] {
  const N = spline.sampleCount;
  if (N <= 0) return [];

  const chunkCount =
    spline.totalLength >= targetChunkLength * 2.2
      ? Math.max(2, Math.round(spline.totalLength / targetChunkLength))
      : 1;

  const chunks: TrackChunkBounds[] = [];
  const tmp = new THREE.Vector3();
  const roadRowFloats = roadStride * 3;

  for (let c = 0; c < chunkCount; c++) {
    const startSeg = Math.floor((c * N) / chunkCount);
    const endSeg = c === chunkCount - 1 ? N : Math.floor(((c + 1) * N) / chunkCount);
    if (endSeg <= startSeg) continue;

    const box = new THREE.Box3();
    for (let i = startSeg; i <= endSeg; i++) {
      // Road: roadStride verts per ring (stride = roadStride * 3)
      const rBase = i * roadRowFloats;
      for (let v = 0; v < roadStride; v++) {
        const o = rBase + v * 3;
        tmp.set(roadPositions[o], roadPositions[o + 1], roadPositions[o + 2]);
        box.expandByPoint(tmp);
      }

      // Deck & Wall: 4 verts per ring (stride 12)
      const dBase = i * 12;
      for (let v = 0; v < 4; v++) {
        const o = dBase + v * 3;
        tmp.set(deckPositions[o], deckPositions[o + 1], deckPositions[o + 2]);
        box.expandByPoint(tmp);
        tmp.set(wallPositions[o], wallPositions[o + 1], wallPositions[o + 2]);
        box.expandByPoint(tmp);
      }
    }

    // Generous safety margin covering the 3.6 m sloping verge, steel rails, LED accent crown, curbs, and floating-point precision
    box.expandByScalar(4);

    let curbStartIdx = 0;
    let curbIdxCount = 0;
    if (curbSpans) {
      let foundFirst = false;
      for (let i = startSeg; i < endSeg; i++) {
        const cnt = curbSpans.idxCount[i];
        if (cnt > 0) {
          if (!foundFirst) {
            curbStartIdx = curbSpans.startIdx[i];
            foundFirst = true;
          }
          curbIdxCount += cnt;
        }
      }
    }

    const startS = spline.samples[startSeg % N].s;
    const endS = endSeg >= N ? spline.totalLength : spline.samples[endSeg % N].s;

    chunks.push({
      index: chunks.length,
      startSeg,
      endSeg,
      startS,
      endS,
      box,
      curbStartIdx,
      curbIdxCount,
    });
  }

  return chunks;
}

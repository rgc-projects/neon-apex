import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { TrackSpline } from '../src/track/TrackSpline';
import { buildTrackChunkIndex } from '../src/track/spatial/TrackChunkIndex';
import { TrackVisibility } from '../src/track/spatial/TrackVisibility';
import { VisibleRangePool } from '../src/track/spatial/VisibleRangePool';

function runTrackVisibilityTest(): void {
  const manxCfg = TRACK_CONFIGS.find((t) => t.id === 'isle-of-man');
  const nujiangCfg = TRACK_CONFIGS.find((t) => t.id === 'nujiang-72');
  assert.ok(manxCfg, 'isle-of-man track config must exist');
  assert.ok(nujiangCfg, 'nujiang-72 track config must exist');

  for (const cfg of [manxCfg, nujiangCfg]) {
    const spline = new TrackSpline(cfg);
    const N = spline.sampleCount;
    const halfW = spline.halfWidth;
    const segCount = N + 1;

    for (const crossSegments of [1, 4] as const) {
      const roadStride = crossSegments + 1;
      const indicesPerSeg = crossSegments * 6;
      // Build exact road/deck/wall vertex buffers matching TrackBuilder layout
      const roadPos = new Float32Array(segCount * roadStride * 3);
      const deckPos = new Float32Array(segCount * 12);
      const wallPos = new Float32Array(segCount * 12);
      const indices = new Uint32Array(N * indicesPerSeg);
      const curbStart = new Int32Array(N);
      const curbCount = new Int32Array(N);
      let curbIdx = 0;

      const left = new THREE.Vector3();
      const right = new THREE.Vector3();
      for (let i = 0; i <= N; i++) {
        const s = spline.samples[i % N];
        left.copy(s.pos).addScaledVector(s.right, -halfW);
        right.copy(s.pos).addScaledVector(s.right, halfW);
        const rBase = i * roadStride * 3;
        for (let j = 0; j < roadStride; j++) {
          const d = ((j / crossSegments) * 2 - 1) * halfW;
          roadPos[rBase + j * 3] = s.pos.x + s.right.x * d;
          roadPos[rBase + j * 3 + 1] = s.pos.y + s.right.y * d;
          roadPos[rBase + j * 3 + 2] = s.pos.z + s.right.z * d;
        }

        const d12 = i * 12;
        for (let v = 0; v < 4; v++) {
          const src = v % 2 === 0 ? left : right;
          deckPos[d12 + v * 3] = src.x;
          deckPos[d12 + v * 3 + 1] = src.y - (v >= 2 ? 3.2 : 0);
          deckPos[d12 + v * 3 + 2] = src.z;
          wallPos[d12 + v * 3] = src.x;
          wallPos[d12 + v * 3 + 1] = src.y + (v % 2 === 1 ? 1.18 : 0);
          wallPos[d12 + v * 3 + 2] = src.z;
        }
        if (i < N) {
          const rowA = i * roadStride;
          const rowB = rowA + roadStride;
          for (let j = 0; j < crossSegments; j++) {
            const idxOff = i * indicesPerSeg + j * 6;
            indices[idxOff] = rowA + j;
            indices[idxOff + 1] = rowA + j + 1;
            indices[idxOff + 2] = rowB + j;
            indices[idxOff + 3] = rowA + j + 1;
            indices[idxOff + 4] = rowB + j + 1;
            indices[idxOff + 5] = rowB + j;
          }
          if (Math.abs(s.curvature) >= 0.005) {
            curbStart[i] = curbIdx;
            curbCount[i] = 12;
            curbIdx += 12;
          }
        }
      }

      const chunks = buildTrackChunkIndex(
        spline,
        roadPos,
        deckPos,
        wallPos,
        { startIdx: curbStart, idxCount: curbCount },
        600,
        roadStride
      );
      assert.ok(chunks.length >= 10, `${cfg.id} should split into >= 10 chunks (got ${chunks.length})`);

      // Verify full coverage & zero gaps across all N segments and curb indices
      assert.equal(chunks[0].startSeg, 0);
      assert.equal(chunks[chunks.length - 1].endSeg, N);
      let totalCurbFromChunks = 0;
      for (let c = 0; c < chunks.length; c++) {
        if (c > 0) assert.equal(chunks[c].startSeg, chunks[c - 1].endSeg);
        totalCurbFromChunks += chunks[c].curbIdxCount;
      }
      assert.equal(totalCurbFromChunks, curbIdx, `${cfg.id} chunk curb indices must sum cleanly`);

      // Build shared-attribute VisibleRangePool & verify 0-copy BufferAttribute identity
      const baseGeo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(roadPos, 3);
      const idxAttr = new THREE.BufferAttribute(indices, 1);
      baseGeo.setAttribute('position', posAttr);
      baseGeo.setIndex(idxAttr);
      const mat = new THREE.MeshBasicMaterial();
      const roadPool = new VisibleRangePool(baseGeo, mat, 12, 'test_road');
      for (const m of roadPool.meshes) {
        assert.strictEqual(m.geometry.getAttribute('position'), posAttr, 'pooled slice must share position attribute');
        assert.strictEqual(m.geometry.getIndex(), idxAttr, 'pooled slice must share index attribute');
      }

      const vis = new TrackVisibility(chunks);
      vis.registerUniformLayer(roadPool, indicesPerSeg);

      // Sample 24 chase-camera poses around the track at 1400m far plane
      const cam = new THREE.PerspectiveCamera(68, 16 / 9, 0.25, 1400);
      const ratios: number[] = [];
      for (let k = 0; k < 24; k++) {
        const sDist = ((k + 0.37) / 24) * spline.totalLength;
        const f = spline.getFrameAtDistance(sDist);
        cam.position.copy(f.pos).addScaledVector(f.tangent, -8).addScaledVector(f.up, 3.2);
        cam.up.copy(f.up);
        cam.lookAt(f.pos.clone().addScaledVector(f.tangent, 40));
        cam.updateMatrixWorld(true);
        cam.updateProjectionMatrix();

        vis.update(cam);
        const stats = vis.getStats();
        assert.ok(stats.visibleChunks >= 1, `${cfg.id} pose ${k} must have >= 1 visible chunk`);
        assert.ok(roadPool.getActiveSlotCount() >= 1, `${cfg.id} pose ${k} must draw >= 1 active span`);

        // The chunk containing the car's current sample MUST be covered by active draw ranges
        const activeSeg = Math.floor((sDist / spline.totalLength) * N) % N;
        const expectedIndex = activeSeg * indicesPerSeg;
        let covered = false;
        let drawnIndices = 0;
        for (const m of roadPool.meshes) {
          if (!m.visible) continue;
          const dr = m.geometry.drawRange;
          drawnIndices += dr.count;
          if (expectedIndex >= dr.start && expectedIndex < dr.start + dr.count) {
            covered = true;
          }
        }
        assert.ok(covered, `${cfg.id} pose ${k} (seg ${activeSeg}, x${crossSegments}) must NEVER be culled under car!`);
        ratios.push(drawnIndices / (N * indicesPerSeg));
      }

      ratios.sort((a, b) => a - b);
      const medianRatio = ratios[Math.floor(ratios.length / 2)];
      if (cfg.id === 'isle-of-man') {
        assert.ok(
          medianRatio < 0.12,
          `Isle of Man median drawn road ratio should be < 12% (got ${(medianRatio * 100).toFixed(1)}%)`
        );
      } else {
        assert.ok(
          medianRatio < 0.45,
          `Nujiang 72 median drawn road ratio should be < 45% (got ${(medianRatio * 100).toFixed(1)}%)`
        );
      }

      vis.dispose();
      mat.dispose();
    }
  }

  console.log('[PASS] test_track_visibility: 600m spatial chunking, zero-copy drawRange pooling & >88% Isle of Man culling verified');
}

runTrackVisibilityTest();

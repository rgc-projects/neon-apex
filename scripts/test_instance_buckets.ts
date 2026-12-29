import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { TrackSpline } from '../src/track/TrackSpline';
import { buildSpatialInstancedBuckets } from '../src/track/spatial/InstanceBuckets';
import { DestructibleProps } from '../src/vfx/DestructibleProps';

function runInstanceBucketsTest(): void {
  const geo = new THREE.BoxGeometry(1, 2, 1);
  const mat = new THREE.MeshBasicMaterial();

  const total = 1200;
  const matrices: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < total; i++) {
    const x = (i % 40) * 180;
    const z = Math.floor(i / 40) * 180;
    dummy.position.set(x, (i % 7) * 3, z);
    dummy.rotation.set(0, i * 0.1, 0);
    dummy.scale.set(1, 1 + (i % 3) * 0.25, 1);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());
    colors.push(new THREE.Color().setHSL((i % 10) / 10, 0.7, 0.5));
  }

  const res = buildSpatialInstancedBuckets(geo, mat, matrices, {
    cellSize: 700,
    colors,
    boundsPadding: 2.0,
    namePrefix: 'test_bucket',
  });

  assert.equal(res.totalInstances, total);
  assert.ok(res.bucketCount >= 20, `expected >= 20 spatial buckets, got ${res.bucketCount}`);

  let sumCount = 0;
  for (const m of res.meshes) {
    sumCount += m.count;
    assert.equal(m.frustumCulled, true, 'each bucket must enable Three.js frustum culling');
    assert.ok(m.boundingBox && !m.boundingBox.isEmpty(), 'bucket boundingBox must be computed');
    assert.ok(m.boundingSphere && m.boundingSphere.radius > 0, 'bucket boundingSphere must be computed');
    assert.ok(m.instanceColor !== null, 'per-instance colors must be preserved');
    m.dispose();
  }
  assert.equal(sumCount, total, 'bucket instance counts must sum to exact original count');
  geo.dispose();
  mat.dispose();

  // Verify DestructibleProps spatial hash hit detection + active-set update + clean respawn
  const cfg = TRACK_CONFIGS.find((t) => t.coneClusters.length > 0)!;
  const spline = new TrackSpline(cfg);
  const props = new DestructibleProps(spline);
  assert.ok(props.cones.length > 0, 'track must have destructible cones');

  const first = props.cones[0];
  let smashed = 0;
  const hits = props.checkHit(first.homePos.clone(), new THREE.Vector3(0, 0, 1), 60, () => {
    smashed++;
  });
  assert.ok(hits >= 1 && smashed >= 1, 'spatial hash must detect direct cone hit');
  assert.equal(first.hit, true);

  // Advance flight physics then respawn cleanly
  for (let i = 0; i < 10; i++) props.update(0.016);
  assert.ok(first.pos.distanceTo(first.homePos) > 0.5, 'hit cone must move during flight');

  for (let i = 0; i < 150; i++) props.update(0.1);
  assert.equal(first.hit, false, 'cone must respawn cleanly after timer expires');
  assert.ok(first.pos.distanceTo(first.homePos) < 0.001, 'respawned cone must return to homePos');

  props.resetAll();
  props.dispose();

  console.log('[PASS] test_instance_buckets: spatial bucketing bounds/colors & DestructibleProps spatial hash + active-set verified');
}

runInstanceBucketsTest();

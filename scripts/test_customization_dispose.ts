import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CAR_SPECS } from '../src/config/cars';
import { SpoilerId } from '../src/progression/VehicleVisualLoadout';
import { getModelMountProfile } from '../src/vehicle/ModelMountProfiles';
import { buildSpoilerPart } from '../src/vehicle/SpoilerBuilder';

const paintMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
const secondaryPaintMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
const carbonMat = new THREE.MeshStandardMaterial({ color: 0x222222 });

const SPOILERS: SpoilerId[] = ['stock', 'gt-carbon', 'aero-fin'];

// 1. Validate mount profiles across all 5 cars
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  if (spec.id === 'phantom-x') {
    assert.equal(prof.wingStrategy, 'augment');
    assert.ok(prof.preservedNodeNames?.includes('lod_a_wing_rear_mm_badges'));
  } else if (spec.id === 'valkyrie-gt') {
    assert.equal(prof.wingStrategy, 'active-dual');
  } else {
    assert.equal(prof.wingStrategy, 'replace');
  }
  assert.equal(prof.discSource, 'builtin', `${spec.id} must not duplicate built-in brake discs`);
}

// 2. Verify all 5 cars x 3 spoilers build distinct silhouettes & track disposal cleanly
let totalDisposedGeos = 0;
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  const sigs = new Set<string>();

  for (const sp of SPOILERS) {
    const handle = buildSpoilerPart(spec, prof, sp, { paintMat, secondaryPaintMat, carbonMat });
    if (prof.wingStrategy === 'active-dual') {
      assert.ok(handle.wingBlade, `VALKYRIE ${sp} must preserve active main blade`);
      assert.ok(handle.wingFlap, `VALKYRIE ${sp} must preserve active upper DRS flap`);
    }

    let vertCount = 0;
    const box = new THREE.Box3();
    handle.group.updateMatrixWorld(true);
    handle.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        vertCount += o.geometry.getAttribute('position')?.count ?? 0;
        box.expandByObject(o);
      }
    });
    const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
    sigs.add(`${vertCount}:${size.x.toFixed(2)}:${size.y.toFixed(2)}:${size.z.toFixed(2)}`);

    // Verify dispose is idempotent & releases owned geometries
    totalDisposedGeos += handle.geometryCount;
    handle.dispose();
    handle.dispose();
    assert.equal(handle.group.parent, null);
  }

  assert.equal(sigs.size, 3, `${spec.id} must have 3 visually distinct spoiler silhouettes`);
}

// 3. 100x swap stress loop across all 5 cars
let activeHandle: ReturnType<typeof buildSpoilerPart> | null = null;
const root = new THREE.Group();
for (let i = 0; i < 100; i++) {
  const spec = CAR_SPECS[i % CAR_SPECS.length];
  const prof = getModelMountProfile(spec.modelFile);
  const sp = SPOILERS[i % SPOILERS.length];
  if (activeHandle) {
    activeHandle.dispose();
    activeHandle = null;
  }
  activeHandle = buildSpoilerPart(spec, prof, sp, { paintMat, secondaryPaintMat, carbonMat });
  root.add(activeHandle.group);
  assert.equal(root.children.length, 1, 'Previous spoiler group must detach on every swap');
}
activeHandle?.dispose();
assert.equal(root.children.length, 0);

paintMat.dispose();
secondaryPaintMat.dispose();
carbonMat.dispose();

console.log(
  `[PASS] 5 cars × 3 distinct spoilers verified + 100× swap stress test clean (${totalDisposedGeos} geos tracked & disposed)`
);

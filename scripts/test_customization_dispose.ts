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
    totalDisposedGeos += watchDisposal(handle)();
    assert.equal(handle.group.parent, null);
  }

  assert.equal(sigs.size, 3, `${spec.id} must have 3 visually distinct spoiler silhouettes`);
}

function watchDisposal(handle: ReturnType<typeof buildSpoilerPart>) {
  const observed = new Map<THREE.BufferGeometry, number>();
  handle.group.traverse(o => {
    if (!(o instanceof THREE.Mesh) || observed.has(o.geometry)) return;
    const geo = o.geometry;
    observed.set(geo, 0);
    geo.addEventListener('dispose', () => observed.set(geo, observed.get(geo)! + 1));
  });
  return () => {
    handle.dispose();
    handle.dispose();
    assert.equal(observed.size, handle.geometryCount);
    // PHANTOM stock preserves its factory GLB wing, with no owned geometry.
    if (handle.spoilerId !== 'stock') assert.ok(observed.size > 0);
    assert.ok([...observed.values()].every(n => n === 1));
    return observed.size;
  };
}

// 3. Every car runs a full 100 swaps.
const root = new THREE.Group();
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  for (let i = 0; i < 100; i++) {
    const handle = buildSpoilerPart(spec, prof, SPOILERS[i % 3], { paintMat, secondaryPaintMat, carbonMat });
    root.add(handle.group);
    assert.equal(root.children.length, 1);
    totalDisposedGeos += watchDisposal(handle)();
    assert.equal(root.children.length, 0);
  }
}

paintMat.dispose();
secondaryPaintMat.dispose();
carbonMat.dispose();

console.log(
  `[PASS] 5 cars × 3 spoilers + 5 × 100 swaps (${totalDisposedGeos} geometry dispose events)`
);

import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getTrackLighting, isDaytimeTrack, WorldLighting } from '../src/render/lighting/WorldLighting';
import { SunShadowController } from '../src/render/lighting/SunShadowController';

// No DOM, GL context or image fetches required.
const scene = new THREE.Scene();
const world = new WorldLighting({} as THREE.WebGLRenderer, scene);
const sun = world.sun;
const shadows = new SunShadowController(sun);
const forward = new THREE.Vector3(0.6, 0, -0.8);
const pos = new THREE.Vector3();
const point = new THREE.Vector3();
const direction = new THREE.Vector3();
const tiers = [['ultra', 1536, 84], ['high', 1024, 68], ['custom', 1024, 68], ['medium', 1024, 56]] as const;

for (const theme of ['nujiang', 'manx'] as const) {
  const profile = getTrackLighting(theme);
  assert.ok(isDaytimeTrack(theme));
  assert.deepEqual([profile.sunIntensity, profile.hemiIntensity, profile.rimIntensity, profile.exposure, profile.envIntensity],
    theme === 'manx' ? [2.15, 0.62, 0.26, 1.03, 0.46] : [2.25, 0.58, 0.26, 1.04, 0.40]);
  world.apply(profile);
  shadows.setDirection(profile.sunDir);
  assert.equal(scene.environment, null);
  assert.ok(profile.hdriPath?.endsWith(`world/env/${theme}.hdr`));
  assert.ok(profile.skyPath?.endsWith(`world/env/${theme}-sky.webp`));
  assert.ok(profile.hemiIntensity < profile.sunIntensity);
  for (const [preset, size, coverage] of tiers) {
    shadows.configure(preset, false);
    const shadow = sun.shadow;
    assert.ok(sun.castShadow);
    assert.deepEqual(shadow.mapSize.toArray(), [size, size]);
    const camera = shadow.camera;
    assert.deepEqual([camera.left, camera.right, camera.bottom, camera.top, camera.near, camera.far],
      [-coverage / 2, coverage / 2, -coverage / 2, coverage / 2, 5, 280]);

    // At 360 km/h even a distant fixed world point must move by whole shadow texels.
    pos.set(5300, 320, -7500);
    for (let frame = 0; frame < 120; frame++) {
      pos.addScaledVector(forward, 100 / 60);
      shadows.update(pos, forward);
      sun.updateMatrixWorld();
      shadow.updateMatrices(sun);
      point.set(0, 0, 0).applyMatrix4(shadow.matrix).multiplyScalar(size);
      assert.ok(Math.abs(point.x - Math.round(point.x)) < 1e-6);
      assert.ok(Math.abs(point.y - Math.round(point.y)) < 1e-6);
      direction.subVectors(sun.position, sun.target.position).normalize();
      assert.ok(direction.distanceTo(profile.sunDir) < 1e-9);
      point.copy(pos).addScaledVector(forward, coverage * 0.24);
      assert.ok(point.distanceTo(sun.target.position) < coverage / size);
    }
  }
}

for (const theme of ['dune', 'canyon', 'sakura'] as const) {
  assert.ok(isDaytimeTrack(theme));
  assert.equal(getTrackLighting(theme).exposure, 1.05);
}
for (const theme of ['bridge', 'island', 'mountain', 'tunnel', 'akina', 'city', 'coaster', 'fjord'] as const) {
  assert.equal(isDaytimeTrack(theme), false);
}
let released = 0;
for (const [preset, entry] of [['ultra', false], ['low', false], ['high', true]] as const) {
  const target = new THREE.WebGLRenderTarget(1, 1);
  sun.shadow.map = target;
  target.addEventListener('dispose', () => released++);
  shadows.configure(preset, entry);
  assert.equal(sun.shadow.map, null);
  assert.equal(sun.castShadow, !entry && preset !== 'low');
}
assert.equal(released, 3);
shadows.dispose();
world.invalidate();
world.restore();
world.dispose();
assert.equal(scene.children.length, 0);
console.log('[PASS] Headless lighting, 360 km/h texel snapping, preset transitions and map disposal');

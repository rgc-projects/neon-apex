import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShowroomStage } from '../src/vfx/ShowroomStage';

// No GPU required: use real scene objects, and supply the PMREM targets directly.
const track = new THREE.Group(), scenery = new THREE.Group();
scenery.visible = false;
const scene = new THREE.Scene(), showcaseGroup = new THREE.Group();
const env = new THREE.Texture();
scene.environment = env;
const renderer = { toneMappingExposure: 1.3 } as THREE.WebGLRenderer;
const stage = new ShowroomStage({
  scene, renderer, showcaseGroup, hemiLight: new THREE.HemisphereLight(),
  dirKeyLight: new THREE.DirectionalLight(), dirRimLight: new THREE.DirectionalLight(),
  getTrackWorldGroups: () => ({ track, scenery, destructibles: null }),
  studioPointLights: [], getBaseExposure: () => 1.3,
});
let releases = 0;
function seed() {
  for (const variant of ['bay', 'dark', 'light'] as const) {
    const rt = new THREE.WebGLRenderTarget(2, 2);
    rt.addEventListener('dispose', () => releases++);
    stage['envCache'].set(variant, rt);
  }
}
function checkTrack(texture: THREE.Texture) {
  assert.equal(stage.getMode(), 'track');
  assert.equal(scene.environment, texture);
  assert.equal(stage['savedEnv'], null);
  assert.equal(showcaseGroup.children.length, 0);
  assert.equal(renderer.toneMappingExposure, 1.3);
  assert.ok(track.visible && !scenery.visible);
}
seed();
stage.setMode('bay');
assert.equal(stage.getMode(), 'bay');
assert.ok(!track.visible && !scenery.visible);
assert.notEqual(scene.environment, env);
const warn = console.warn;
let failures = 0;
try {
  console.warn = () => { failures++; };
  const build = stage['buildArchitecturalEnclosure'];
  stage['buildArchitecturalEnclosure'] = function (mode) {
    build.call(this, mode);
    throw new Error('Injected after mounting');
  };
  stage.setMode('dark');
  checkTrack(env);
  stage['buildArchitecturalEnclosure'] = build;
  const probe = stage['getStudioEnv'];
  stage['getStudioEnv'] = () => { throw new Error('Injected PMREM failure'); };
  stage.setMode('light');
  checkTrack(env);
  stage['getStudioEnv'] = probe;
} finally {
  console.warn = warn;
}
assert.equal(failures, 2);
stage.setMode('dark');
stage.invalidateEnvCache();
checkTrack(env);
assert.equal(releases, 3);
const restored = new THREE.Texture();
scene.environment = restored;
seed();
stage.setMode('light');
let hasCyclorama = false;
let hasLightGrid = false;
showcaseGroup.traverse((obj) => {
  if (obj.name === 'showroom_cyclorama' && obj instanceof THREE.Mesh) hasCyclorama = true;
  if (obj instanceof THREE.GridHelper) hasLightGrid = true;
});
assert.ok(hasCyclorama, 'Light studio must build seamless curved cyclorama');
assert.ok(!hasLightGrid, 'Light studio must not mount harsh GridHelper');
stage.dispose();
stage.dispose();
checkTrack(restored);
assert.equal(releases, 6);
console.log('[PASS] showroom rollback, white cyclorama, visibility, refreshed track environment, 6/6 RT disposals');

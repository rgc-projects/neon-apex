import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShowroomStage } from '../src/vfx/ShowroomStage';
import { ChassisPaint, DAYLIGHT_PAINT_IBL, TRACK_PAINT_IBL } from '../src/vehicle/ChassisPaint';
import type { PaintFinish } from '../src/progression/VehicleVisualLoadout';
import type { TrackTheme } from '../src/types';

// No GPU required: use real scene objects, and supply the PMREM targets directly.
const track = new THREE.Group(), scenery = new THREE.Group();
scenery.visible = false;
const scene = new THREE.Scene(), showcaseGroup = new THREE.Group();
const env = new THREE.Texture();
scene.environment = env;
const renderer = { toneMappingExposure: 1.3 } as THREE.WebGLRenderer;
const settledModes: string[] = [];
const stage = new ShowroomStage({
  scene, renderer, showcaseGroup, hemiLight: new THREE.HemisphereLight(),
  dirKeyLight: new THREE.DirectionalLight(), dirRimLight: new THREE.DirectionalLight(),
  getTrackWorldGroups: () => ({ track, scenery, destructibles: null }),
  studioPointLights: [], getBaseExposure: () => 1.3,
  onModeSettled: (m) => { settledModes.push(m); },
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
assert.deepEqual(settledModes, ['bay', 'track', 'track', 'dark', 'track', 'light', 'track']);

// Verify ChassisPaint two-channel daylight IBL injection, all 9 finishes, shared primary/trim uniform,
// independent cars, and zero shader recompilation across repeated day/night/showroom/finish transitions.
const allFinishes = Object.keys(DAYLIGHT_PAINT_IBL) as PaintFinish[];
assert.equal(allFinishes.length, 9);
for (const desktop of [true, false]) {
  const paintA = new ChassisPaint();
  const paintB = new ChassisPaint();
  const chassis = new THREE.Group();
  const makeMat = () => (desktop ? new THREE.MeshPhysicalMaterial({ clearcoat: 1.0 }) : new THREE.MeshStandardMaterial());
  const mainMat = makeMat();
  const trimMat = makeMat();
  paintA.install(mainMat, chassis, 'phantom-x');
  paintA.installTrim(trimMat, chassis);
  const compile = (mat: THREE.MeshStandardMaterial) => {
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n#include <lights_fragment_maps>\n#include <lights_fragment_end>\n#include <opaque_fragment>',
    };
    mat.onBeforeCompile(shader as unknown as Parameters<typeof mat.onBeforeCompile>[0], {} as THREE.WebGLRenderer);
    assert.ok(shader.fragmentShader.includes('uniform vec2 uPaintIBL;'));
    assert.ok(shader.fragmentShader.includes('radiance *= uPaintIBL.x;'));
    assert.ok(shader.fragmentShader.includes('clearcoatRadiance *= uPaintIBL.y;'));
    assert.ok(shader.fragmentShader.includes('if (any(notEqual(uPaintIBL, vec2(1.0))))'));
    assert.ok(shader.fragmentShader.includes('if (cy > 0.70)'));
    assert.ok(shader.fragmentShader.includes('if (p > 0.32)'));
    assert.ok(shader.vertexShader.includes('vChassisNormal = mat3(apexInverse * modelMatrix) * normal'));
    assert.ok(shader.fragmentShader.includes('pow(abs(n), vec3(4.0))'));
    assert.ok(shader.fragmentShader.includes('w / max(dot(w, vec3(1.))'));
    const carbon = shader.fragmentShader.split('apexFinish == 3)')[1].split('apexFinish == 4)')[0];
    const titanium = shader.fragmentShader.split('apexFinish == 5)')[1].split('float layer')[0];
    for (const branch of [carbon, titanium]) {
      assert.ok(branch.includes('paintWeights(normalize(vChassisNormal))'));
      assert.ok(!branch.includes('sheet'));
    }
    for (const plane of ['yz', 'xz', 'xy']) assert.ok(carbon.includes(`carbonPlane(vChassisPos.${plane})`));
    for (const plane of ['yz', 'xz', 'yx']) assert.ok(titanium.includes(`brushedGrain(vChassisPos.${plane})`));
    assert.match(shader.fragmentShader, /float brushedGrain\([^}]+fwidth\(grid.x\)/);
    return shader.uniforms;
  };
  const main = compile(mainMat), trim = compile(trimMat);
  const uMain = main.uPaintIBL as { value: THREE.Vector2 };
  assert.equal(main.apexFinish, trim.apexFinish);
  assert.equal(main.apexInverse, trim.apexInverse);
  paintA.setLivery('circuit-number', 0xffffff, 0xff0000, 42);
  assert.equal(main.apexPattern.value, 9);
  assert.equal(trim.apexPattern.value, 0);
  assert.equal(mainMat.customProgramCacheKey(), trimMat.customProgramCacheKey());
  assert.equal(uMain, trim.uPaintIBL, 'primary and trim paint must share the same per-car uPaintIBL uniform');

  const otherMat = makeMat();
  paintB.install(otherMat, chassis, 'valkyrie-gt');
  const uOther = compile(otherMat).uPaintIBL;
  assert.notEqual(uMain, uOther, 'distinct cars must own independent uPaintIBL uniforms');

  const vMain = mainMat.version, vTrim = trimMat.version;
  const kMain = mainMat.customProgramCacheKey(), kTrim = trimMat.customProgramCacheKey();
  const themes: (TrackTheme | null)[] = [null, 'manx', 'canyon', 'sakura', 'nujiang', 'dune', 'city', 'akina', 'bridge', 'island', null];
  for (const theme of themes) {
    paintA.setTrackPaintProfile(theme);
    const trackGain = theme ? TRACK_PAINT_IBL[theme] : undefined;
    for (const finish of allFinishes) {
      paintA.setFinish(finish, mainMat, false);
      paintA.setFinish(finish, trimMat, true);
      const expected = trackGain
        ? [DAYLIGHT_PAINT_IBL[finish][0] * trackGain[0], DAYLIGHT_PAINT_IBL[finish][1] * trackGain[1]]
        : [1, 1];
      assert.deepEqual(paintA.getDaylightIBL(), expected);
      assert.deepEqual([uMain.value.x, uMain.value.y], expected);
      assert.deepEqual(paintB.getDaylightIBL(), [1, 1]);
      assert.equal(mainMat.version, vMain);
      assert.equal(trimMat.version, vTrim);
      assert.equal(mainMat.customProgramCacheKey(), kMain);
      assert.equal(trimMat.customProgramCacheKey(), kTrim);
      if (desktop) assert.ok((mainMat as THREE.MeshPhysicalMaterial).clearcoat > 0);
    }
  }
  mainMat.dispose();
  trimMat.dispose();
  otherMat.dispose();
}

console.log('[PASS] showroom rollback, white cyclorama, visibility, refreshed track environment, 6/6 RT disposals & 9-finish daylight paint IBL');

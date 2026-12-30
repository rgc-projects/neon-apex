import { TRACK_CONFIGS } from '../src/config/tracks';
import { TrackSpline } from '../src/track/TrackSpline';
import { createTrackVariant } from '../src/track/TrackVariant';
import { buildStreetLightLayout, tunnelLightRuns } from '../src/render/lighting/StreetLightLayout';
import { createRoadSurfaceMaterial } from '../src/render/road/RoadSurfaceMaterial';
import { readFileSync } from 'node:fs';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { clampIblRadiance, getTrackLighting, isDaytimeTrack, WorldLighting } from '../src/render/lighting/WorldLighting';
import { MipmapBloomPass } from '../src/render/post/MipmapBloomPass';
import { computeShadowBiases, SunShadowController } from '../src/render/lighting/SunShadowController';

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

const values = {
  manx: [3.45, 1.02, 0.32, 1.16, 0.68],
  nujiang: [3.65, 0.92, 0.32, 1.16, 0.62],
  canyon: [3.55, 0.90, 0.30, 1.15, 0.60],
  dune: [3.50, 0.88, 0.28, 1.14, 0.58],
  sakura: [3.40, 0.96, 0.34, 1.15, 0.62],
};
for (const theme of Object.keys(values) as (keyof typeof values)[]) {
  const profile = getTrackLighting(theme);
  assert.ok(isDaytimeTrack(theme));
  assert.deepEqual([profile.sunIntensity, profile.hemiIntensity, profile.rimIntensity, profile.exposure, profile.envIntensity],
    values[theme]);
  if (theme !== 'manx') {
    const bytes = readFileSync('public/world/env/' + theme + '.hdr');
    const { data, width, height } = new RGBELoader().setDataType(THREE.FloatType).parse(bytes.buffer);
    let peak = 0, pixel = 0;
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (luma > peak) { peak = luma; pixel = i / 4; }
    }
    // Mirrored inside-sphere U is equivalent to the PMREM equirectangular lookup.
    const azimuth = ((pixel % width + 0.5) / width - 0.5) * 2 * Math.PI;
    const theta = (Math.floor(pixel / width) + 0.5) / height * Math.PI;
    const expected = new THREE.Vector3(Math.cos(azimuth) * Math.sin(theta), Math.cos(theta),
      Math.sin(azimuth) * Math.sin(theta));
    assert.ok(profile.sunDir.angleTo(expected) < Math.PI / height, theme + ' key within one HDR pixel');
  }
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
    const texel = coverage / size;
    const expectedBiases = computeShadowBiases(coverage, size, 5, 280, profile.sunDir.y);
    assert.ok(Math.abs(shadow.normalBias - expectedBiases.normalBias) < 1e-6,
      `normalBias ${shadow.normalBias} must match elevation-compensated bias ${expectedBiases.normalBias}`);
    assert.ok(shadow.normalBias >= texel * 2.24 && shadow.normalBias <= texel * 2.85 + 1e-6,
      `normalBias ${shadow.normalBias} out of elevation-compensated bounds for texel=${texel}`);
    assert.ok(shadow.bias < 0 && shadow.bias >= -0.0004);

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

for (const theme of ['akina', 'mountain', 'bridge', 'island', 'city', 'tunnel'] as const) {
  const profile = getTrackLighting(theme);
  const night = theme !== 'bridge' && theme !== 'island';
  const asset = night ? 'touge-night' : 'sunset-bay';
  assert.ok(profile.hdriPath?.endsWith('world/env/' + asset + '.hdr'));
  assert.ok(profile.skyPath?.endsWith('world/env/' + asset + '-sky.webp'));
  assert.ok(readFileSync('public/world/env/' + asset + '-sky.webp').length > 0);
  const bytes = readFileSync('public/world/env/' + asset + '.hdr');
  const { data, width } = new RGBELoader().setDataType(THREE.FloatType).parse(bytes.buffer);
  let peak = 0, pixel = 0;
  for (let i = 0; i < data.length; i += 4) {
    const luma = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
    if (luma > peak) { peak = luma; pixel = i / 4; }
  }
  const azimuth = ((pixel % width + 0.5) / width - 0.5) * Math.PI * 2;
  assert.ok(Math.abs(azimuth - Math.atan2(profile.sunDir.z, profile.sunDir.x)) < Math.PI / width);
  assert.ok(profile.sunDir.y >= 0.34 && profile.sunDir.y <= 0.45);
  if (night) {
    assert.ok(profile.sunIntensity <= 1.05 && profile.hemiIntensity <= 0.42);
    assert.ok(profile.envIntensity <= 0.34 && profile.exposure <= 1.02);
  } else {
    assert.ok(profile.sunIntensity <= 1.25 && profile.hemiIntensity <= 0.45);
    assert.ok(profile.envIntensity >= 0.28 && profile.envIntensity <= 0.36);
    assert.ok(profile.exposure >= 0.95 && profile.exposure <= 1.02);
  }
  world.apply(profile);
  shadows.setDirection(profile.sunDir);
  shadows.configure('ultra', false, isDaytimeTrack(theme));
  assert.deepEqual(sun.shadow.mapSize.toArray(), [1024, 1024]);
  assert.equal(sun.shadow.camera.right - sun.shadow.camera.left, 64);
  // Showcase mode tightens frustum for closeup hood/turntable shadows, then restores cleanly on race update.
  shadows.updateShowcase(new THREE.Vector3(10, 0, -20));
  assert.equal(sun.shadow.camera.right - sun.shadow.camera.left, 30);
  assert.ok(sun.shadow.normalBias >= (30 / 1024) * 2.2 && sun.shadow.normalBias < 0.095);
  shadows.update(new THREE.Vector3(10, 0, -20), forward);
  assert.equal(sun.shadow.camera.right - sun.shadow.camera.left, 64);
  assert.ok(sun.shadow.normalBias >= (64 / 1024) * 2.5);
}

for (const id of ['neo-tokyo', 'monaco-harbor', 'sub-zero']) {
  for (const direction of ['forward', 'reverse'] as const) {
    const cfg = createTrackVariant(TRACK_CONFIGS.find(c => c.id === id)!, direction);
    const spline = new TrackSpline(cfg);
    const profile = getTrackLighting(cfg.theme);
    assert.ok(profile.rimIntensity >= 0.5 && profile.rimColor % 256 > (profile.rimColor >> 16));
    assert.ok(new THREE.Color(cfg.fogColor).b < 0.04 && cfg.fogDensity > 0);
    const { style, tunnel, road } = buildStreetLightLayout(spline);
    assert.ok(tunnel && road && style.enabled);
    const runs = tunnelLightRuns(spline);
    assert.equal(runs.length, cfg.tunnelZones.length);
    const step = spline.totalLength / spline.sampleCount;
    const roadMat = createRoadSurfaceMaterial(cfg, false, style);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
    roadMat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    assert.match(shader.vertexShader, /vTunnelLight = tunnelLight/);
    assert.doesNotMatch(shader.fragmentShader, /fract\(vTunnelLight/);
    assert.match(shader.fragmentShader, /uTunnelOverhead/);
    roadMat.dispose();
    for (const [k, run] of runs.entries()) {
      const { start, end, approachM } = run;
      assert.ok(end > start);
      assert.ok(Math.abs(start / spline.totalLength - cfg.tunnelZones[k].tStart) < 1e-6);
      assert.ok(Math.abs(end / spline.totalLength - cfg.tunnelZones[k].tEnd) < 1e-6);
      // Verify steady interior (illuminationScale == 1, presence == 1) and smooth portal ramp
      const midI = Math.round(((start + end) * 0.5) / step);
      assert.ok(Math.abs(tunnel[4 * midI] - 1) < 1e-5);
      assert.ok(Math.abs(tunnel[4 * midI + 1] - 1) < 1e-5);
      for (let i = Math.max(1, Math.floor((start - approachM) / step)); i <= Math.min(spline.sampleCount, Math.ceil((end + approachM) / step)); i++) {
        const d = Math.min(i * step - start, end - i * step);
        const presence = tunnel[4 * i + 1];
        assert.equal(presence, tunnel[4 * i + 3]);
        assert.ok(Math.abs(presence - tunnel[4 * (i - 1) + 1]) < 0.25);
        if (d > 0) assert.equal(road[i * 16 + 7], 0);
      }
    }
  }
}
console.log('[PASS] Night sky, continuous tunnel envelopes, portal fade and overhead/emergency road lighting');

const studioBiases = computeShadowBiases(11, 1024, 126, 154);
assert.ok(studioBiases.normalBias >= studioBiases.texelSize * 2.2 && studioBiases.normalBias < 0.03);
assert.ok(studioBiases.bias < 0 && studioBiases.bias >= -0.0004);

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

// Verify HDRI sun-disc firefly clamping on real HalfFloat HDRIs (incl. 109k+ radiance in dune.hdr).
for (const theme of ['manx', 'nujiang', 'canyon', 'dune', 'sakura', 'touge-night', 'sunset-bay'] as const) {
  const bytes = readFileSync('public/world/env/' + theme + '.hdr');
  const parsed = new RGBELoader().setDataType(THREE.HalfFloatType).parse(bytes.buffer);
  const tex = new THREE.DataTexture(parsed.data, parsed.width, parsed.height, THREE.RGBAFormat, THREE.HalfFloatType);
  clampIblRadiance(tex);
  const half = tex.image.data as Uint16Array;
  let maxClamped = 0;
  for (let i = 0; i < half.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = THREE.DataUtils.fromHalfFloat(half[i + c]);
      assert.ok(Number.isFinite(v), `${theme} must have zero NaN/Inf after IBL clamp`);
      if (v > maxClamped) maxClamped = v;
    }
  }
  assert.ok(maxClamped <= 32.1, `${theme} clamped peak ${maxClamped}`);
  if (theme === 'sunset-bay') assert.ok(maxClamped > 18 && maxClamped <= 32.1);
  else if (theme !== 'manx') assert.ok(maxClamped > 31, theme + ' lost sun energy');
  tex.dispose();
}

// Check the unchanged corona, hue-preserving rolloff and non-finite inputs in both formats.
for (const type of [THREE.FloatType, THREE.HalfFloatType] as const) {
  const samples = [16, 12, 8, 1, 32, 16, 8, 1];
  const data = type === THREE.FloatType
    ? new Float32Array([...samples, Infinity, NaN, -Infinity, 1])
    : new Uint16Array([...samples.map(THREE.DataUtils.toHalfFloat), 0x7c00, 0x7e00, 0xfc00, 0x3c00]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat, type);
  clampIblRadiance(tex);
  const rgba = data instanceof Uint16Array ? Array.from(data, THREE.DataUtils.fromHalfFloat) : Array.from(data);
  assert.deepEqual(rgba.slice(0, 8), [16, 12, 8, 1, 24, 12, 6, 1]);
  assert.ok(rgba.every(v => Number.isFinite(v) && v >= 0 && v <= 32.1));
  tex.dispose();
}
console.log('[PASS] Headless lighting, IBL firefly clamp, 360 km/h texel snapping, preset transitions and map disposal');

// Exercise the actual pass graph, including scaled odd sizes and repeated 1x1 mips.
const bloom = new MipmapBloomPass();
bloom.resolutionScale = 0.5;
bloom.setSize(1830, 824);
const input = new THREE.WebGLRenderTarget(1830, 824);
const output = input.clone();
const targets: THREE.WebGLRenderTarget[] = [];
const materials = new Set<THREE.ShaderMaterial>();
const geometries = new Set<THREE.BufferGeometry>();
const renderer = {
  autoClear: true,
  setRenderTarget(target: THREE.WebGLRenderTarget) { targets.push(target); },
  render(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>) {
    const target = targets[targets.length - 1];
    assert.notEqual(mesh.material.uniforms.source.value, target.texture);
    assert.equal(this.autoClear, false);
    if (targets.length > 5 && target !== output) assert.equal(mesh.material.blending, THREE.AdditiveBlending);
    materials.add(mesh.material);
    geometries.add(mesh.geometry);
  },
};
bloom.render(renderer as unknown as THREE.WebGLRenderer, output, input);
assert.ok(renderer.autoClear);
const chain = targets.slice(0, 5);
assert.deepEqual(chain.map(t => [t.width, t.height]), [[458,206], [229,103], [115,52], [58,26], [29,13]]);
assert.equal(targets.length, 10);
for (let i = 0; i < 4; i++) assert.equal(targets[i + 5], chain[3 - i]);
assert.equal(targets[9], output);
bloom.setSize(1, 1);
assert.ok(chain.every(t => t.width === 1 && t.height === 1 && t.texture.type === THREE.HalfFloatType));
const resources = new Set([...chain, ...materials, ...geometries]);
assert.equal(resources.size, 10);
for (const resource of resources) resource.addEventListener('dispose', () => resources.delete(resource));
bloom.dispose();
assert.equal(resources.size, 0);
input.dispose();
output.dispose();
console.log('[PASS] Bloom downsample, additive upsample, resize, state restoration and disposal');

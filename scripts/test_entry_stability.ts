import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  classifyHardwareCapabilities,
  isLegacyV240UncappedMediumGraphics,
  resetHardwareCapabilitiesCacheForTests,
  SettingsManager,
} from '../src/settings/SettingsManager';
import { SkidMarkSystem } from '../src/vfx/SkidMarkSystem';
import { SpeedLinesOverlay } from '../src/vfx/SpeedLinesOverlay';
import { BGM_TRACK_FILES, BGM_TRACK_LIST, BgmPlayer, getNextBgmTrackId, resolveRaceBgmTrack } from '../src/audio/BgmPlayer';
import { TRACK_CONFIGS } from '../src/config/tracks';
import fs from 'node:fs';
import path from 'node:path';

// 1. Hardware classification matrix — zero false positives on normal/desktop/iOS devices
const normalFixtures = [
  {
    name: 'Desktop NVIDIA RTX',
    input: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', isMobile: false, renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070)', cores: 16, deviceMemory: 8 },
  },
  {
    name: 'Desktop SwiftShader',
    input: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', isMobile: false, renderer: 'Google SwiftShader', cores: 8, deviceMemory: 8 },
  },
  {
    name: 'Narrow Desktop Window (isMobile=true via viewport)',
    input: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', isMobile: true, renderer: 'ANGLE (Intel, Intel UHD Graphics 630)', cores: 8, deviceMemory: 8 },
  },
  {
    name: 'Windows Touchscreen Laptop',
    input: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/131.0', isMobile: true, renderer: 'ANGLE (AMD, Radeon Graphics)', cores: 12, deviceMemory: 16 },
  },
  {
    name: 'iPhone Apple GPU',
    input: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', isMobile: true, renderer: 'Apple GPU', cores: 6, deviceMemory: undefined },
  },
  {
    name: 'iPad Apple GPU',
    input: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', isMobile: true, renderer: 'Apple GPU', cores: 8, deviceMemory: undefined },
  },
  {
    name: 'Flagship Android Adreno 740',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; 23113RKC6C)', isMobile: true, renderer: 'Adreno (TM) 740', cores: 8, deviceMemory: 8 },
  },
  {
    name: 'Mid-High Android Adreno 650',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel)', isMobile: true, renderer: 'Adreno (TM) 650', cores: 8, deviceMemory: 8 },
  },
  {
    name: 'High Android Mali-G715',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', isMobile: true, renderer: 'Mali-G715', cores: 8, deviceMemory: 8 },
  },
  {
    name: 'High Android Immortalis-G720',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; X100)', isMobile: true, renderer: 'Immortalis-G720', cores: 8, deviceMemory: 8 },
  },
  {
    name: 'Masked Android renderer with normal 8 cores / missing deviceMemory',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Generic)', isMobile: true, renderer: '', cores: 8, deviceMemory: undefined },
  },
  {
    name: 'Masked Android renderer with missing cores and missing deviceMemory',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Generic)', isMobile: true, renderer: '', cores: undefined, deviceMemory: undefined },
  },
  {
    name: 'Android Mali-G72 with 8GB RAM & 8 cores (no low-hw corroboration)',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 12; Device)', isMobile: true, renderer: 'Mali-G72 MP12', cores: 8, deviceMemory: 8 },
  },
];

for (const fx of normalFixtures) {
  const res = classifyHardwareCapabilities(fx.input);
  assert.equal(res.entryMobile, false, `Expected entryMobile=false for ${fx.name}, got true (${res.entryReason})`);
}

const entryFixtures = [
  {
    name: 'HONOR JDY-AN00 (even with masked renderer)',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; JDY-AN00)', isMobile: true, renderer: '', cores: 8, deviceMemory: 4 },
  },
  {
    name: 'Android ANGLE Mali-G57 MC2',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 14; JDY-AN00)', isMobile: true, renderer: 'ANGLE (ARM, Mali-G57 MC2, OpenGL ES 3.2)', cores: 8, deviceMemory: 4 },
  },
  {
    name: 'Android Mali-G52',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 13; Redmi)', isMobile: true, renderer: 'Mali-G52 MC2', cores: 8, deviceMemory: 4 },
  },
  {
    name: 'Android Adreno 610',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 13; Redmi Note)', isMobile: true, renderer: 'Adreno (TM) 610', cores: 8, deviceMemory: 4 },
  },
  {
    name: 'Android Mali-G72 with low RAM (<=4GB)',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 11; OldPhone)', isMobile: true, renderer: 'Mali-G72', cores: 8, deviceMemory: 4 },
  },
  {
    name: 'Android low RAM (<=3GB) AND low cores (<=4)',
    input: { userAgent: 'Mozilla/5.0 (Linux; Android 12; Budget)', isMobile: true, renderer: '', cores: 4, deviceMemory: 2 },
  },
];

for (const fx of entryFixtures) {
  const res = classifyHardwareCapabilities(fx.input);
  assert.equal(res.entryMobile, true, `Expected entryMobile=true for ${fx.name}`);
}

// 2. Legacy v2.4.0 uncapped Medium migration + override persistence + non-entry zero-touch
const store = new Map<string, string>();
const mockLocalStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() { return store.size; },
};

const origWindow = (globalThis as Record<string, unknown>).window;
const origNavigator = (globalThis as Record<string, unknown>).navigator;
const origLocalStorage = (globalThis as Record<string, unknown>).localStorage;
const origDocument = (globalThis as Record<string, unknown>).document;

const v240UncappedMedium = {
  graphics: {
    qualityPreset: 'medium',
    resolutionScale: 1.0,
    fpsCap: 0,
    antiAliasing: 'off',
    bloom: 'off',
    particles: 'medium',
    drawDistance: 'medium',
    brightness: 1.15,
    showFps: true,
  },
};
assert.equal(isLegacyV240UncappedMediumGraphics(v240UncappedMedium.graphics as never), true);
assert.equal(
  isLegacyV240UncappedMediumGraphics({ ...v240UncappedMedium.graphics, fpsCap: 60 } as never),
  false
);

try {
  Object.defineProperty(globalThis, 'localStorage', { value: mockLocalStorage, configurable: true });
  Object.defineProperty(globalThis, 'window', {
    value: { innerWidth: 915, innerHeight: 412, devicePixelRatio: 2, matchMedia: () => ({ matches: true }) },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true });

  // 2a. Non-entry Android device must NEVER be migrated or have migration markers written
  store.clear();
  store.set('neon_apex_settings_v3', JSON.stringify(v240UncappedMedium));
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'Mozilla/5.0 (Linux; Android 14; 23113RKC6C)', hardwareConcurrency: 8, deviceMemory: 8 },
    configurable: true,
  });
  resetHardwareCapabilitiesCacheForTests();
  const normalMgr = new SettingsManager();
  assert.equal(normalMgr.settings.graphics.qualityPreset, 'medium');
  assert.equal(normalMgr.settings.graphics.fpsCap, 0);
  assert.equal(store.has('neon_apex_entry_graphics_migration_v1'), false);

  // 2b. Confirmed entryMobile device (HONOR JDY-AN00) carrying exact v2.4.0 uncapped Medium migrates once to Low
  store.clear();
  store.set('neon_apex_settings_v3', JSON.stringify(v240UncappedMedium));
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'Mozilla/5.0 (Linux; Android 14; JDY-AN00)', hardwareConcurrency: 8, deviceMemory: 4 },
    configurable: true,
  });
  resetHardwareCapabilitiesCacheForTests();
  const entryMgr = new SettingsManager();
  assert.equal(entryMgr.settings.graphics.qualityPreset, 'low');
  assert.equal(entryMgr.settings.graphics.fpsCap, 60);
  assert.equal(entryMgr.settings.graphics.brightness, 1.15);
  assert.equal(entryMgr.settings.graphics.showFps, true);
  assert.equal(store.get('neon_apex_entry_graphics_migration_v1'), 'migrated');

  // 2c. If entryMobile player manually raises back to medium, override persists across reloads
  entryMgr.applyQualityPreset('medium');
  assert.equal(store.get('neon_apex_entry_graphics_override_v1'), '1');
  const entryMgrReloaded = new SettingsManager();
  assert.equal(entryMgrReloaded.settings.graphics.qualityPreset, 'medium');

  // 2d. Corrupt JSON does not crash boot
  store.clear();
  store.set('neon_apex_settings_v3', '{corrupt-json');
  const corruptMgr = new SettingsManager();
  assert.equal(corruptMgr.settings.graphics.qualityPreset, 'low');
} finally {
  if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
  else Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true });
  if (origNavigator === undefined) delete (globalThis as Record<string, unknown>).navigator;
  else Object.defineProperty(globalThis, 'navigator', { value: origNavigator, configurable: true });
  if (origLocalStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
  else Object.defineProperty(globalThis, 'localStorage', { value: origLocalStorage, configurable: true });
  if (origDocument === undefined) delete (globalThis as Record<string, unknown>).document;
  else Object.defineProperty(globalThis, 'document', { value: origDocument, configurable: true });
  resetHardwareCapabilitiesCacheForTests();
}

// 3. Indexed vehicle batching exact triangle-stream equivalence (including mirrored determinant < 0!)
function extractExpandedStream(geo: THREE.BufferGeometry): { pos: number[]; norm: number[]; uv: number[] } {
  const expanded = geo.index ? geo.toNonIndexed() : geo;
  const pos = Array.from(expanded.getAttribute('position').array as Float32Array);
  const norm = Array.from(expanded.getAttribute('normal').array as Float32Array);
  const uv = expanded.getAttribute('uv') ? Array.from(expanded.getAttribute('uv').array as Float32Array) : [];
  if (expanded !== geo) expanded.dispose();
  return { pos, norm, uv };
}

{
  const gA = new THREE.BoxGeometry(1, 2, 3);
  const gB = new THREE.SphereGeometry(0.8, 12, 8);
  const mA = new THREE.Matrix4().makeTranslation(1.2, 0.4, -0.5);
  // Negative-determinant mirror matrix (like left/right mirrored car body panels)
  const mB = new THREE.Matrix4().makeScale(-1, 1, 1).setPosition(-1.2, 0.4, 0.5);

  // Legacy non-indexed reference
  const oldParts = [
    { src: gA, mat: mA },
    { src: gB, mat: mB },
  ].map(({ src, mat }) => {
    const g = src.toNonIndexed();
    g.applyMatrix4(mat);
    if (mat.determinant() < 0) {
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      const u = g.getAttribute('uv');
      for (let i = 0; i < p.count; i += 3) {
        const x1 = p.getX(i + 1), y1 = p.getY(i + 1), z1 = p.getZ(i + 1);
        p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
        p.setXYZ(i + 2, x1, y1, z1);
        const nx1 = n.getX(i + 1), ny1 = n.getY(i + 1), nz1 = n.getZ(i + 1);
        n.setXYZ(i + 1, n.getX(i + 2), n.getY(i + 2), n.getZ(i + 2));
        n.setXYZ(i + 2, nx1, ny1, nz1);
        const u1 = u.getX(i + 1), v1 = u.getY(i + 1);
        u.setXY(i + 1, u.getX(i + 2), u.getY(i + 2));
        u.setXY(i + 2, u1, v1);
      }
    }
    return g;
  });
  const oldMerged = mergeGeometries(oldParts, false)!;

  // New indexed path
  const newParts = [
    { src: gA, mat: mA },
    { src: gB, mat: mB },
  ].map(({ src, mat }) => {
    const g = src.clone();
    g.applyMatrix4(mat);
    if (mat.determinant() < 0 && g.index) {
      const idx = g.index;
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, b);
      }
    }
    return g;
  });
  const newMerged = mergeGeometries(newParts, false)!;
  assert.ok(newMerged.index, 'Expected indexed merged geometry');

  const refStream = extractExpandedStream(oldMerged);
  const newStream = extractExpandedStream(newMerged);
  assert.equal(newStream.pos.length, refStream.pos.length);
  assert.equal(newStream.norm.length, refStream.norm.length);
  assert.equal(newStream.uv.length, refStream.uv.length);
  for (let i = 0; i < refStream.pos.length; i++) {
    assert.ok(Math.abs(newStream.pos[i] - refStream.pos[i]) < 1e-5, `Position mismatch at ${i}`);
    assert.ok(Math.abs(newStream.norm[i] - refStream.norm[i]) < 1e-5, `Normal mismatch at ${i}`);
  }
  for (let i = 0; i < refStream.uv.length; i++) {
    assert.ok(Math.abs(newStream.uv[i] - refStream.uv[i]) < 1e-5, `UV mismatch at ${i}`);
  }
  const oldBytes =
    oldMerged.getAttribute('position').array.byteLength +
    oldMerged.getAttribute('normal').array.byteLength +
    oldMerged.getAttribute('uv').array.byteLength;
  const newBytes =
    newMerged.getAttribute('position').array.byteLength +
    newMerged.getAttribute('normal').array.byteLength +
    newMerged.getAttribute('uv').array.byteLength +
    newMerged.index.array.byteLength;
  assert.ok(newBytes < oldBytes, `Expected indexed batch (${newBytes} B) < non-indexed (${oldBytes} B)`);

  oldParts.forEach((g) => g.dispose());
  newParts.forEach((g) => g.dispose());
  oldMerged.dispose();
  newMerged.dispose();
  gA.dispose();
  gB.dispose();
}

// 4. SkidMarkSystem multi-racer dirty-range accumulation & wraparound flush
{
  const skids = new SkidMarkSystem();
  const up = new THREE.Vector3(0, 1, 0);
  // Seed prev positions for 2 racers
  skids.recordWheelPair('p1', new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.8, 0, 0), up, true, 1);
  skids.recordWheelPair('ai1', new THREE.Vector3(10, 0, 0), new THREE.Vector3(11.8, 0, 0), up, true, 2);
  // Both racers emit 2 quads each in the same frame -> 4 quads total (48 floats)
  skids.recordWheelPair('p1', new THREE.Vector3(0, 0, 2), new THREE.Vector3(1.8, 0, 2), up, true, 1);
  skids.recordWheelPair('ai1', new THREE.Vector3(10, 0, 2), new THREE.Vector3(11.8, 0, 2), up, true, 2);

  // Skipped render: before flush(), updateRanges shouldn't drop earlier racer
  skids.flush();
  const posAttr = skids.mesh.geometry.attributes.position as THREE.BufferAttribute;
  assert.equal(posAttr.updateRanges.length, 1);
  assert.deepEqual(posAttr.updateRanges[0], { start: 0, count: 48 });

  // Advance cursor to 639 and emit 2 quads to force wraparound across 640
  for (let step = 1; step <= 318; step++) {
    const z = 2 + step * 2;
    skids.recordWheelPair('p1', new THREE.Vector3(0, 0, z), new THREE.Vector3(1.8, 0, z), up, true, 1);
  }
  skids.flush();
  // Cursor is now at (4 + 318*2) % 640 = 0; push 1 racer (cursor=2), then 318 more -> 638, then 1 quad pair -> 639 + 0
  skids.clear();
  skids.recordWheelPair('p1', new THREE.Vector3(0, 0, 0), new THREE.Vector3(1.8, 0, 0), up, true, 1);
  for (let step = 1; step <= 319; step++) {
    skids.recordWheelPair('p1', new THREE.Vector3(0, 0, step * 2), new THREE.Vector3(1.8, 0, step * 2), up, true, 1);
  }
  skids.flush(); // cursor = 638
  skids.recordWheelPair('p1', new THREE.Vector3(0, 0, 640), new THREE.Vector3(1.8, 0, 640), up, true, 1); // quads 638, 639
  skids.recordWheelPair('p1', new THREE.Vector3(0, 0, 642), new THREE.Vector3(1.8, 0, 642), up, true, 1); // quads 0, 1
  skids.flush();
  assert.equal(posAttr.updateRanges.length, 2, 'Wraparound flush should emit 2 contiguous ranges');
  assert.deepEqual(posAttr.updateRanges[0], { start: 638 * 12, count: 2 * 12 });
  assert.deepEqual(posAttr.updateRanges[1], { start: 0, count: 2 * 12 });
  skids.dispose();
}

// 5. SpeedLinesOverlay backing-store release ONLY in entry compatibility mode
{
  const makeFakeCanvas = () => {
    const canvas = {
      width: 0,
      height: 0,
      style: { display: '' },
      getContext: () => ({
        clearRect() {},
        setTransform() {},
        createRadialGradient() { return { addColorStop() {} }; },
        fillRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
      }),
    };
    return canvas as unknown as HTMLCanvasElement;
  };
  const origWin = (globalThis as Record<string, unknown>).window;
  Object.defineProperty(globalThis, 'window', {
    value: { innerWidth: 915, innerHeight: 412, devicePixelRatio: 2 },
    configurable: true,
  });
  try {
    // Normal device: low quality hides canvas but keeps normal backing path unchanged
    const normalCanvas = makeFakeCanvas();
    const normalOverlay = new SpeedLinesOverlay(normalCanvas, {
      initialQuality: 'low',
      releaseBackingWhenLow: false,
    });
    assert.ok(normalCanvas.width > 1 && normalCanvas.height > 1, 'Normal device keeps existing resize path');

    // Entry compatibility device: low quality releases backing store to 1x1 and restores cleanly on medium
    const entryCanvas = makeFakeCanvas();
    const entryOverlay = new SpeedLinesOverlay(entryCanvas, {
      initialQuality: 'low',
      releaseBackingWhenLow: true,
    });
    assert.equal(entryCanvas.width, 1);
    assert.equal(entryCanvas.height, 1);
    entryOverlay.resize(915, 412);
    assert.equal(entryCanvas.width, 1);
    assert.equal(entryCanvas.height, 1);
    entryOverlay.setQuality('medium');
    assert.ok(entryCanvas.width > 100 && entryCanvas.height > 100, 'Backing store restores when raised above low');
    normalOverlay.setQuality('high');
  } finally {
    if (origWin === undefined) delete (globalThis as Record<string, unknown>).window;
    else Object.defineProperty(globalThis, 'window', { value: origWin, configurable: true });
  }
}

// 6. Custom 8-track Lyria soundtrack files exist on disk, every track maps cleanly, and headless fallback fires
{
  assert.equal(BGM_TRACK_LIST.length, 8, 'Expected 8 soundtrack tracks');
  for (const [id, rel] of Object.entries(BGM_TRACK_FILES)) {
    const abs = path.resolve(process.cwd(), 'public', rel.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Missing BGM asset for ${id}: ${abs}`);
    assert.ok(fs.statSync(abs).size > 500_000, `BGM asset unexpectedly small for ${id}`);
  }
  assert.equal(resolveRaceBgmTrack('sakura-cloudline', 'sakura'), 'sakura');
  assert.equal(resolveRaceBgmTrack('solar-dune', 'dune'), 'dune');
  assert.equal(resolveRaceBgmTrack('redrock-canyon', 'canyon'), 'dune');
  assert.equal(resolveRaceBgmTrack('apex-coaster', 'coaster'), 'coaster');
  assert.equal(resolveRaceBgmTrack('aurora-fjord', 'fjord'), 'aurora');
  assert.equal(resolveRaceBgmTrack('isle-of-man', 'manx'), 'aurora');
  assert.equal(resolveRaceBgmTrack('super-akina', 'akina'), 'touge');
  assert.equal(resolveRaceBgmTrack('nujiang-72', 'nujiang'), 'touge');
  assert.equal(resolveRaceBgmTrack('apex-island', 'island'), 'cruiser');
  assert.equal(resolveRaceBgmTrack('neo-tokyo', 'city'), 'neon');
  assert.equal(getNextBgmTrackId('aurora', true), 'neon', 'Racing playlist wraps cleanly');
  assert.equal(getNextBgmTrackId('aurora', false), 'lobby', 'Full playlist wraps cleanly');
  for (const track of TRACK_CONFIGS) {
    const bgmId = resolveRaceBgmTrack(track.id, track.theme);
    assert.ok(BGM_TRACK_FILES[bgmId], `Unmapped BGM track for ${track.id}`);
  }
  let fellBack = false;
  const headlessBgm = new BgmPlayer(() => { fellBack = true; });
  assert.equal(headlessBgm.isActive(), false);
  headlessBgm.unlock();
  assert.equal(fellBack, true, 'Headless environment without Audio must trigger procedural fallback');
  headlessBgm.dispose();
}

console.log('[PASS] entry_stability: hardware matrix, v2.4.0 migration, indexed batch equivalence, skidmark wraparound flush, speedlines backing release & CC0 BGM mapping passed!');

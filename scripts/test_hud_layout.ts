import assert from 'node:assert/strict';
import {
  decodeHudLayoutShareCode,
  detectControlOverlaps,
  encodeHudLayoutShareCode,
  escapeHtml,
  getPresetLayout,
  getVisibleControlIds,
  HUD_MIN_TOUCH_TARGET,
  HUD_PRESET_IDS,
  HUD_SAFE_EDGE_MARGIN,
  mirrorLayoutProfile,
  placementToRect,
  rectToPlacement,
  resolveJoystickZone,
  resolveLayoutRects,
  type ViewportMetrics,
} from '../src/settings/TouchHudLayout';
import {
  decodeProfileBackupCode,
  encodeProfileBackupCode,
  mergeProfiles,
  migrateLegacyToProfile,
  normalizeProfile,
} from '../src/core/profile';

const createEmptyProfile = () => migrateLegacyToProfile({ getItem: () => null });

const VIEWPORTS: Record<string, ViewportMetrics> = {
  iphone14Landscape: { width: 844, height: 390, safeLeft: 47, safeRight: 47, safeTop: 0, safeBottom: 21 },
  pixel7Landscape: { width: 915, height: 412, safeLeft: 32, safeRight: 16, safeTop: 0, safeBottom: 16 },
  ultrawide21x9: { width: 1080, height: 432, safeLeft: 44, safeRight: 44, safeTop: 0, safeBottom: 20 },
  tabletLandscape: { width: 1180, height: 820, safeLeft: 0, safeRight: 0, safeTop: 24, safeBottom: 20 },
  desktop720p: { width: 1280, height: 720, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
};

// 1. All 3 built-in presets must have zero overlaps and obey safe-area + min 48x48 touch targets across all aspect ratios!
for (const presetId of HUD_PRESET_IDS) {
  const preset = getPresetLayout(presetId);
  for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
    for (const steerMode of ['joystick', 'buttons', 'tilt'] as const) {
      for (const autoThrottle of [true, false]) {
        const ids = getVisibleControlIds(steerMode, autoThrottle);
        const rects = ids.map((id) => placementToRect(id, preset.controls[id], vp, 1));
        for (const r of rects) {
          assert.ok(
            r.left >= vp.safeLeft + HUD_SAFE_EDGE_MARGIN,
            `${presetId}@${vpName} ${r.id} violated left safe margin (${r.left})`
          );
          assert.ok(
            r.left + r.width <= vp.width - vp.safeRight - HUD_SAFE_EDGE_MARGIN + 1,
            `${presetId}@${vpName} ${r.id} violated right safe margin (${r.left + r.width} > ${vp.width - vp.safeRight - HUD_SAFE_EDGE_MARGIN})`
          );
          assert.ok(
            r.top >= vp.safeTop + HUD_SAFE_EDGE_MARGIN,
            `${presetId}@${vpName} ${r.id} violated top safe margin (${r.top})`
          );
          assert.ok(
            r.top + r.height <= vp.height - vp.safeBottom - HUD_SAFE_EDGE_MARGIN + 1,
            `${presetId}@${vpName} ${r.id} violated bottom safe margin`
          );
          if (r.id !== 'topTools') {
            assert.ok(r.width >= HUD_MIN_TOUCH_TARGET && r.height >= HUD_MIN_TOUCH_TARGET, `${r.id} < 48px`);
          }
        }
        const overlaps = detectControlOverlaps(rects);
        assert.equal(
          overlaps.length,
          0,
          `${presetId}@${vpName} (${steerMode}, auto=${autoThrottle}) had overlaps: ${JSON.stringify(overlaps)}`
        );
      }
    }
  }
}

// 2. Round-trip drag conversion (rect -> placement -> rect) accuracy & clamping
{
  const vp = VIEWPORTS.iphone14Landscape;
  const base = getPresetLayout('claw_4f').controls.brake;
  const placed = rectToPlacement('brake', 120, 96, base, vp, 1);
  assert.equal(placed.anchor, 'TL');
  const back = placementToRect('brake', placed, vp, 1);
  assert.ok(Math.abs(back.left - 120) <= 2 && Math.abs(back.top - 96) <= 2, `round-trip drift: ${back.left},${back.top}`);

  // Extreme out-of-bounds drag must clamp cleanly inside safe area
  const clamped = rectToPlacement('drift', 9999, -500, getPresetLayout('classic').controls.drift, vp, 1);
  const clampedRect = placementToRect('drift', clamped, vp, 1);
  assert.ok(clampedRect.left + clampedRect.width <= vp.width - vp.safeRight - HUD_SAFE_EDGE_MARGIN + 1);
  assert.ok(clampedRect.top >= vp.safeTop + HUD_SAFE_EDGE_MARGIN);
}

// 3. NAH1 share code encode/decode & checksum tamper rejection
{
  const custom = getPresetLayout('claw_4f');
  custom.id = 'custom_1';
  custom.name = '四指弯道王';
  custom.controls.steerButtons.gapPx = 26;
  custom.controls.drift.hitPad = 30;
  const code = encodeHudLayoutShareCode(custom);
  assert.ok(code.startsWith('NAH1:'), 'share code prefix');
  const decoded = decodeHudLayoutShareCode(code, 'custom_2');
  assert.equal(decoded.ok, true);
  if (decoded.ok) {
    assert.equal(decoded.profile.id, 'custom_2');
    assert.equal(decoded.profile.name, '四指弯道王');
    assert.equal(decoded.profile.controls.steerButtons.gapPx, 26);
    assert.equal(decoded.profile.controls.drift.hitPad, 30);
    assert.equal(decoded.profile.controls.brake.anchor, 'BL');
  }
  const tampered = code.slice(0, -1) + (code.endsWith('0') ? '1' : '0');
  const bad = decodeHudLayoutShareCode(tampered);
  assert.equal(bad.ok, false);
}

// 4. Profile V2 cloud merge (atomic per custom slot, Lamport register) & NAP2 backup round-trip
{
  const pA = createEmptyProfile();
  const pB = createEmptyProfile();
  const slot1A = { ...getPresetLayout('manual_pro'), id: 'custom_1' as const, name: 'Phone A', updatedAtMs: 1000 };
  const slot1B = { ...getPresetLayout('claw_4f'), id: 'custom_1' as const, name: 'Phone B', updatedAtMs: 2000 };
  const slot2A = { ...getPresetLayout('classic'), id: 'custom_2' as const, name: 'Tablet A', updatedAtMs: 1500 };

  pA.hudLayouts = {
    active: { value: 'custom_1', clock: 2, writer: 'devA' },
    slots: {
      custom_1: { value: slot1A, clock: 1, writer: 'devA' },
      custom_2: { value: slot2A, clock: 1, writer: 'devA' },
    },
  };
  pB.hudLayouts = {
    active: { value: 'claw_4f', clock: 3, writer: 'devB' },
    slots: {
      custom_1: { value: slot1B, clock: 2, writer: 'devB' },
    },
  };

  const merged = mergeProfiles(pA, pB);
  assert.equal(merged.hudLayouts?.active?.value, 'claw_4f');
  assert.equal(merged.hudLayouts?.slots?.custom_1?.value.name, 'Phone B');
  assert.equal(merged.hudLayouts?.slots?.custom_1?.value.controls.brake.anchor, 'BL');
  assert.equal(merged.hudLayouts?.slots?.custom_2?.value.name, 'Tablet A');

  // NAP2 backup round-trip preserves hudLayouts & showGhost
  merged.prefs.showGhost = { value: false, clock: 1, writer: 'devA' };
  const nap2 = await encodeProfileBackupCode(merged);
  const restored = await decodeProfileBackupCode(nap2);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.profile.prefs.showGhost?.value, false);
    assert.equal(restored.profile.hudLayouts?.active?.value, 'claw_4f');
    assert.equal(restored.profile.hudLayouts?.slots?.custom_1?.value.name, 'Phone B');
    assert.equal(restored.profile.hudLayouts?.slots?.custom_2?.value.name, 'Tablet A');
  }

  // Fresh profile without hudLayouts remains clean & normalizable
  const clean = normalizeProfile(createEmptyProfile());
  assert.equal(clean.hudLayouts, undefined);
}

// 5. Left/Right hand mirror & claw_4f telemetry clearance on 20:9 full-screen landscape
{
  const mirrored = mirrorLayoutProfile(getPresetLayout('classic'));
  assert.equal(mirrored.controls.steerButtons.anchor, 'BR');
  assert.equal(mirrored.controls.drift.anchor, 'BL');
  assert.equal(mirrored.controls.topTools.anchor, 'TR');
  const vp = VIEWPORTS.pixel7Landscape;
  const claw = getPresetLayout('claw_4f');
  const brakeR = placementToRect('brake', claw.controls.brake, vp, 1);
  const nitroR = placementToRect('nitro', claw.controls.nitro, vp, 1);
  // Brake must clear Minimap right edge (~128px) and Nitro must clear Speedometer left edge (~765px)
  assert.ok(brakeR.left >= 135, `claw_4f brake overlaps minimap: left=${brakeR.left}`);
  assert.ok(nitroR.left + nitroR.width <= 760, `claw_4f nitro overlaps speedo: right=${nitroR.left + nitroR.width}`);
}

// 6. P0-02 HTML escaping & P0-03 full 2,268-combination zero-overlap solver (640x360, 125%, inset 56px, mirror, 390x844 portrait)
{
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  const MATRIX_VPS: Record<string, ViewportMetrics> = {
    small16x9: { width: 640, height: 360, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
    phone195x9: { width: 780, height: 360, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
    phone20x9: { width: 800, height: 360, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
    phone21x9: { width: 840, height: 360, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
    pixel7: { width: 915, height: 412, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
    tablet: { width: 1024, height: 768, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
    portrait390: { width: 390, height: 844, safeLeft: 0, safeRight: 0, safeTop: 0, safeBottom: 0 },
  };
  let cases = 0;
  for (const [vpName, rawVp] of Object.entries(MATRIX_VPS)) {
    for (const presetId of HUD_PRESET_IDS) {
      for (const inset of [0, 24, 56]) {
        const vp: ViewportMetrics = {
          ...rawVp,
          safeLeft: Math.max(rawVp.safeLeft, inset),
          safeRight: Math.max(rawVp.safeRight, inset),
          safeBottom: Math.max(rawVp.safeBottom, Math.round(inset * 0.45)),
        };
        for (const scale of [0.8, 1.0, 1.25]) {
          for (const mirrored of [false, true]) {
            const prof = mirrored ? mirrorLayoutProfile(getPresetLayout(presetId)) : getPresetLayout(presetId);
            for (const steerMode of ['joystick', 'buttons', 'tilt'] as const) {
              for (const autoThrottle of [true, false]) {
                cases++;
                const ids = getVisibleControlIds(steerMode, autoThrottle);
                const rects = resolveLayoutRects(prof, ids, vp, scale, { width: 120, height: 28 });
                if (steerMode === 'joystick') {
                  const joy = rects.find(r => r.id === 'joystick')!;
                  const zone = resolveJoystickZone(joy, vp, steerMode);
                  const x = vp.width * (mirrored ? 0.6 : 0.4);
                  const y = vp.height * 0.72;
                  assert.ok(zone.left <= x && x < zone.left + zone.width && zone.top <= y && y < zone.top + zone.height,
                    `Thumb start outside zone: ${vpName} ${presetId} ${mirrored} ${JSON.stringify(zone)}`);
                  assert.ok(zone.left <= joy.left && zone.top <= joy.top);
                  assert.ok(zone.left + zone.width >= joy.left + joy.width && zone.top + zone.height >= joy.top + joy.height);
                  assert.ok(zone.left >= 0 && zone.top >= 0 && zone.left + zone.width <= vp.width && zone.top + zone.height <= vp.height);
                }
                const overlaps = detectControlOverlaps(rects);
                assert.equal(
                  overlaps.length,
                  0,
                  `Matrix fail #${cases} ${presetId}@${vpName} inset=${inset} scale=${scale} mirror=${mirrored} steer=${steerMode} auto=${autoThrottle}: ${JSON.stringify(overlaps)}`
                );
              }
            }
          }
        }
      }
    }
  }
  assert.equal(cases, 2268);
}

console.log('[PASS] test_hud_layout: all presets, safe-area clamps, mirror, telemetry clearance, 2268-case matrix, XSS escape, NAH1 share codes, Profile V2 merge & NAP2 backup passed!');

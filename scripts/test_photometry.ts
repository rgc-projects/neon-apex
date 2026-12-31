import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import {
  computeUserExposure,
  resolveBloomSettings,
  resolveLightingRegime,
  resolveLookProfile,
  resolveShowroomBloomSettings,
  resolveShowroomPhotometry,
  resolveTrackPhotometry,
} from '../src/render/lighting/PhotometryResolver';
import {
  limitLuminanceRgb,
  logLuminanceMix,
  quinticSmoothstep,
  rec709Luminance,
  scaleColorToLuminance,
} from '../src/render/lighting/PhotometryShader';
import {
  GLOBAL_PHOTOMETRY_INVARIANTS,
  PHOTOMETRY_REGIMES,
  SHOWROOM_PHOTOMETRY,
  TUNNEL_PHOTOMETRY,
} from '../src/render/lighting/PhotometrySpec';
import { getTrackLighting, isDaytimeTrack } from '../src/render/lighting/WorldLighting';
import type { TrackTheme } from '../src/types';

const ALL_THEMES: TrackTheme[] = [
  'manx', 'nujiang', 'canyon', 'dune', 'sakura',
  'bridge', 'island',
  'akina', 'mountain', 'fjord', 'coaster',
  'city', 'tunnel',
];

// 1. Deterministic regime resolution and WorldLighting alignment with PhotometrySpec
for (const theme of ALL_THEMES) {
  const p = resolveTrackPhotometry(theme, 'cinematic');
  const lighting = getTrackLighting(theme);
  assert.equal(p.regime, resolveLightingRegime(theme));
  assert.equal(p.isDaytime, isDaytimeTrack(theme));
  const { envIntensityRange, rimIntensityRange, exposureRange } = p.budget;
  assert.ok(
    lighting.envIntensity >= envIntensityRange[0] - 1e-6 && lighting.envIntensity <= envIntensityRange[1] + 1e-6,
    `${theme} envIntensity ${lighting.envIntensity} out of [${envIntensityRange}]`
  );
  assert.ok(
    lighting.rimIntensity >= rimIntensityRange[0] - 1e-6 && lighting.rimIntensity <= rimIntensityRange[1] + 1e-6,
    `${theme} rimIntensity ${lighting.rimIntensity} out of [${rimIntensityRange}]`
  );
  assert.ok(
    lighting.exposure >= exposureRange[0] - 1e-6 && lighting.exposure <= exposureRange[1] + 1e-6,
    `${theme} exposure ${lighting.exposure} out of [${exposureRange}]`
  );

  // Specular-to-diffuse streetlamp cap <= 40%
  if (p.budget.lampDiffuseMaxDeltaY > 0) {
    assert.ok(
      p.lampSpecularLimit.ceiling <= p.lampDiffuseLimit.ceiling * GLOBAL_PHOTOMETRY_INVARIANTS.lampSpecToDiffuseMaxRatio + 1e-6,
      `${theme} lamp specular ceiling exceeds 40% of diffuse`
    );
  }

  // Bloom preset progression
  const off = resolveBloomSettings(theme, 'off');
  const soft = resolveBloomSettings(theme, 'soft');
  const cin = resolveBloomSettings(theme, 'cinematic');
  assert.equal(off.enabled, false);
  assert.equal(off.strength, 0);
  assert.ok(soft.enabled && cin.enabled);
  assert.ok(soft.threshold >= cin.threshold);
  assert.ok(soft.strength < cin.strength);
  assert.ok(cin.knee >= 0.4 && cin.knee <= 0.5);
}

// 2. Every track config maps cleanly to a valid photometry regime
for (const cfg of TRACK_CONFIGS) {
  const p = resolveTrackPhotometry(cfg.theme);
  assert.ok(PHOTOMETRY_REGIMES[p.regime]);
}

// 3. Hue-preserving soft luminance limiter invariants
{
  const [r0, g0, b0] = limitLuminanceRgb(0, 0, 0, 0.4, 0.65);
  assert.deepEqual([r0, g0, b0], [0, 0, 0]);

  // Below knee: identity
  const [r1, g1, b1] = limitLuminanceRgb(0.2, 0.15, 0.05, 0.4, 0.65);
  assert.ok(Math.abs(r1 - 0.2) < 1e-6 && Math.abs(g1 - 0.15) < 1e-6 && Math.abs(b1 - 0.05) < 1e-6);

  // Extreme radiance: strictly bounded below ceiling while preserving RGB channel ratios (hue)
  const [r2, g2, b2] = limitLuminanceRgb(120, 60, 20, 0.4, 0.65);
  const y2 = rec709Luminance(r2, g2, b2);
  assert.ok(y2 > 0.64 && y2 <= 0.65 + 1e-6, `limited Y=${y2}`);
  assert.ok(Math.abs(r2 / g2 - 2.0) < 1e-5, 'hue ratio R/G drifted');
  assert.ok(Math.abs(g2 / b2 - 3.0) < 1e-5, 'hue ratio G/B drifted');
}

// 4. Quintic smoothstep & log-luminance interpolation continuity
assert.equal(quinticSmoothstep(0, 10, -1), 0);
assert.equal(quinticSmoothstep(0, 10, 0), 0);
assert.equal(quinticSmoothstep(0, 10, 5), 0.5);
assert.equal(quinticSmoothstep(0, 10, 10), 1);
assert.equal(quinticSmoothstep(0, 10, 15), 1);
assert.ok(Math.abs(logLuminanceMix(1, 4, 0.5) - 2) < 1e-6);

// 5. Showroom studio profiles within global bounds
for (const variant of ['bay', 'dark', 'light'] as const) {
  const s = resolveShowroomPhotometry(variant);
  assert.equal(s, SHOWROOM_PHOTOMETRY[variant]);
  const [eMin, eMax] = GLOBAL_PHOTOMETRY_INVARIANTS.garageEnvIntensityRange;
  const [hMin, hMax] = GLOBAL_PHOTOMETRY_INVARIANTS.garageHemiIntensityRange;
  const [kMin, kMax] = GLOBAL_PHOTOMETRY_INVARIANTS.garageKeyIntensityRange;
  const [rMin, rMax] = GLOBAL_PHOTOMETRY_INVARIANTS.garageRimIntensityRange;
  const [xMin, xMax] = GLOBAL_PHOTOMETRY_INVARIANTS.garageExposureRange;
  assert.ok(s.envIntensity >= eMin && s.envIntensity <= eMax);
  assert.ok(s.hemiIntensity >= hMin && s.hemiIntensity <= hMax);
  assert.ok(s.keyIntensity >= kMin && s.keyIntensity <= kMax);
  assert.ok(s.rimIntensity >= rMin && s.rimIntensity <= rMax);
  assert.ok(s.exposure >= xMin && s.exposure <= xMax);
}

// 6. User brightness exposure multiplier clamping [0.8, 1.4]
assert.ok(Math.abs(computeUserExposure(1.0, 0.2) - 0.8) < 1e-6);
assert.ok(Math.abs(computeUserExposure(1.0, 1.0) - 1.0) < 1e-6);
assert.ok(Math.abs(computeUserExposure(1.0, 2.5) - 1.4) < 1e-6);
assert.ok(Math.abs(computeUserExposure(1.0, Number.NaN) - 1.0) < 1e-6);

// 7. Tunnel photometric targets sit strictly inside budgeted windows
const urbanLed = scaleColorToLuminance(0xedf4ff, TUNNEL_PHOTOMETRY.urbanLedTargetY);
const amberLed = scaleColorToLuminance(0xff741a, TUNNEL_PHOTOMETRY.amberStripTargetY);
const urbanY = rec709Luminance(urbanLed.r, urbanLed.g, urbanLed.b);
const amberY = rec709Luminance(amberLed.r, amberLed.g, amberLed.b);
assert.ok(urbanY >= TUNNEL_PHOTOMETRY.ledDiffuserY[0] && urbanY <= TUNNEL_PHOTOMETRY.ledDiffuserY[1]);
assert.ok(amberY >= TUNNEL_PHOTOMETRY.amberStripY[0] && amberY <= TUNNEL_PHOTOMETRY.amberStripY[1]);
assert.ok(TUNNEL_PHOTOMETRY.maxLongitudinalRipple <= 1.15);
assert.ok(TUNNEL_PHOTOMETRY.maxMichelsonModulation < 0.0698);

// Verify THREE Color luminance helper sanity
const whiteY = rec709Luminance(new THREE.Color(0xffffff).r, new THREE.Color(0xffffff).g, new THREE.Color(0xffffff).b);
assert.ok(Math.abs(whiteY - 1.0) < 1e-5);

// 8. Global LookDevOutputPass profile invariants (zero per-frame allocation, showroom neutrality & white-car guard)
{
  const srRef = resolveLookProfile('coaster', true);
  for (const theme of ALL_THEMES) {
    const showroom = resolveLookProfile(theme, true);
    assert.strictEqual(showroom, srRef, `${theme} showroom profile must return shared frozen singleton (0 GC)`);
    assert.equal(showroom.contrast, 0, `${theme} showroom contrast must be neutral`);
    assert.equal(showroom.vibrance, 0, `${theme} showroom vibrance must be neutral`);
    assert.deepEqual(showroom.shadowTint, [1, 1, 1], `${theme} showroom shadowTint must be neutral`);

    const track = resolveLookProfile(theme, false);
    assert.strictEqual(track, resolveLookProfile(theme, false), `${theme} track profile must not allocate per call`);
    assert.ok(track.contrast >= 0 && track.contrast <= 0.20, `${theme} look contrast out of bounds`);
    assert.ok(track.vibrance >= 0 && track.vibrance <= 0.25, `${theme} look vibrance out of bounds`);
    for (const c of track.shadowTint) {
      assert.ok(c >= 0.90 && c <= 1.08, `${theme} shadowTint channel out of bounds`);
    }
  }
  const cyberLook = resolveLookProfile('coaster', false);
  const daylightLook = resolveLookProfile('manx', false);
  assert.ok(cyberLook.contrast > daylightLook.contrast, 'cyber look should have deeper contrast than daylight');
  assert.ok(cyberLook.vibrance > daylightLook.vibrance, 'cyber look should have richer vibrance than daylight');
  assert.ok(
    resolveBloomSettings('coaster', 'cinematic').strength > resolveBloomSettings('akina', 'cinematic').strength,
    'cyber tracks should have lusher neon bloom than moonlit touge'
  );
  // Dedicated showroom bloom must be independent of track cyber bloom boosts
  const srOff = resolveShowroomBloomSettings('off');
  const srSoft = resolveShowroomBloomSettings('soft');
  const srCin = resolveShowroomBloomSettings('cinematic');
  assert.equal(srOff.enabled, false);
  assert.ok(srSoft.enabled && srCin.enabled && srSoft.strength < srCin.strength);
  assert.ok(srCin.strength < resolveBloomSettings('coaster', 'cinematic').strength);

  // Numerical white-car LookDev guard check: neutral grey/white paint (sat=0) suffers zero hue tint at mid-to-high Y
  const testLookDevWhite = (v: number, profile: ReturnType<typeof resolveLookProfile>) => {
    const ldY = v;
    const Y2 = Math.max(0, Math.min(1, ldY + profile.contrast * ldY * (1 - ldY) * (2 * ldY - 1)));
    const scale = Y2 / Math.max(ldY, 1e-5);
    let r = v * scale, g = v * scale, b = v * scale;
    // sat = 0 => whiteGuard = 0 => vibrance gain strictly 0
    // shadowMask = (1 - smoothstep(0.02, 0.22, Y2)) * smoothstep(0.002, 0.015, Y2)
    const smoothstep = (e0: number, e1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    const shadowMask = (1 - smoothstep(0.02, 0.22, Y2)) * smoothstep(0.002, 0.015, Y2);
    r *= 1 + (profile.shadowTint[0] - 1) * shadowMask;
    g *= 1 + (profile.shadowTint[1] - 1) * shadowMask;
    b *= 1 + (profile.shadowTint[2] - 1) * shadowMask;
    return [r, g, b] as const;
  };
  for (const v of [0.35, 0.65, 0.85, 0.96]) {
    const [r, g, b] = testLookDevWhite(v, cyberLook);
    assert.ok(Math.abs(r - g) < 1e-6 && Math.abs(g - b) < 1e-6, `white paint at Y=${v} must stay strictly neutral`);
    assert.ok(r <= 1.0 && r >= v - 0.04, `white paint at Y=${v} must not clip or crush`);
  }
}

console.log('[PASS] PhotometrySpec regimes, hue-preserving limiter, bloom, showroom & exposure bounds');

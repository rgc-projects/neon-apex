import assert from 'node:assert/strict';
import { buildMatchedAIGrid, DIFFICULTY_PROFILES } from '../src/ai/AILoadoutMatcher';
import { CAR_SPECS } from '../src/config/cars';
import { decodeProfileBackupCode, encodeProfileBackupCode } from '../src/core/profile';
import { calculateAssistBonus, calculateRacePayout } from '../src/progression/CurrencyManager';
import { classifyPI, evaluateCarPerformance } from '../src/progression/PerformanceCalculator';
import { ProfileRepository } from '../src/progression/ProfileRepository';
import { createDefaultLoadout } from '../src/progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../src/progression/VehicleMechanicalLoadout';
import type { AIDifficulty } from '../src/settings/SettingsManager';

// 1. Unified 6-tier Rank boundaries & calibrated monotonic 5-car Stock -> Max PI
assert.equal(classifyPI(550), 'C');
assert.equal(classifyPI(650), 'B');
assert.equal(classifyPI(750), 'A');
assert.equal(classifyPI(850), 'S1');
assert.equal(classifyPI(920), 'S2');
assert.equal(classifyPI(955), 'X');

const byId = Object.fromEntries(CAR_SPECS.map((c) => [c.id, c]));
const stockEvals = ['apex-v12', 'drift-k', 'phantom-x', 'valkyrie-gt', 'eclipse-evo'].map((id) =>
  evaluateCarPerformance(byId[id], createDefaultLoadout(), createDefaultMechanicalLoadout())
);
for (let i = 1; i < stockEvals.length; i++) {
  assert.ok(
    stockEvals[i].pi > stockEvals[i - 1].pi,
    `Stock PI must increase monotonically with shop tier (${stockEvals[i - 1].pi} < ${stockEvals[i].pi})`
  );
}
assert.deepEqual(
  stockEvals.map((e) => e.carClass),
  ['A', 'A', 'S1', 'S1', 'S2']
);

const maxVisual = { ...createDefaultLoadout(), spoiler: 'time-attack' as const, bodyKit: 'gt-wide' as const };
const maxMech = {
  ...createDefaultMechanicalLoadout(),
  engine: 'swap-v12' as const,
  aspiration: 'twin-turbo' as const,
  exhaust: 'anti-lag-race' as const,
  tires: 'race-slick' as const,
  transmission: 'race-sequential' as const,
  nitro: 'race-dual-stage' as const,
};
const maxEvals = ['apex-v12', 'drift-k', 'phantom-x', 'valkyrie-gt', 'eclipse-evo'].map((id) =>
  evaluateCarPerformance(byId[id], maxVisual, maxMech)
);
assert.deepEqual(
  maxEvals.map((e) => e.carClass),
  ['S2', 'S2', 'S2', 'S2', 'X']
);
console.log(
  '[PASS] 6-tier PI calibration verified:',
  stockEvals.map((s, i) => `${s.carClass}${s.pi}->${maxEvals[i].carClass}${maxEvals[i].pi}`).join(', ')
);

// 2. 4-tier AI legal 6-slot PI matching & all-5-chassis diversity
const seenAllChassis = new Set<string>();
for (const playerPi of [762, 840, 915]) {
  const avgByDiff: Record<AIDifficulty, number> = { rookie: 0, pro: 0, expert: 0, apex: 0 };
  for (const diff of ['rookie', 'pro', 'expert', 'apex'] as const) {
    const grid = buildMatchedAIGrid(playerPi, diff, playerPi);
    assert.equal(grid.length, 5);
    const counts = new Map<string, number>();
    for (const opp of grid) {
      counts.set(opp.baseSpec.id, (counts.get(opp.baseSpec.id) ?? 0) + 1);
      seenAllChassis.add(opp.baseSpec.id);
    }
    assert.ok(counts.size >= 3, `${diff} @ PI ${playerPi} must spawn >= 3 distinct chassis`);
    for (const c of counts.values()) assert.ok(c <= 2, 'at most 2 of any single car model');
    avgByDiff[diff] = grid.reduce((s, o) => s + o.evaluation.pi, 0) / grid.length;
  }
  assert.ok(avgByDiff.rookie <= avgByDiff.pro, 'rookie AI PI <= pro');
  assert.ok(avgByDiff.pro < avgByDiff.expert, 'pro AI PI < expert');
  assert.ok(avgByDiff.expert <= avgByDiff.apex, 'expert AI PI <= apex');
  if (playerPi === 915) {
    assert.ok(avgByDiff.apex >= 905, `Apex AI must scale up to S2 for 915 player (got ${avgByDiff.apex})`);
  }
}
assert.equal(seenAllChassis.size, 5, 'All 5 supercars (incl. Valkyrie-GT & Eclipse-EVO) participate in AI grids');
console.log('[PASS] 4-tier AI legal 6-slot PI matching & 5-chassis diversity verified');

// 3. Forza-style mobile-friendly Assist CR/XP Bonus & Purist Badge + Anti-Inflation Cap
const puristDesktop = calculateAssistBonus({
  steeringAssist: 'manual',
  speedAssist: false,
  autoThrottle: true,
  isTouchActive: false,
  arcadeModsActive: false,
});
assert.deepEqual(puristDesktop, { bonusPct: 15, multiplier: 1.15, isPurist: true });

const touchAutoThrottle = calculateAssistBonus({
  steeringAssist: 'manual',
  speedAssist: false,
  autoThrottle: true,
  isTouchActive: true,
  arcadeModsActive: false,
});
assert.deepEqual(touchAutoThrottle, { bonusPct: 13, multiplier: 1.13, isPurist: false });

const puristTouch = calculateAssistBonus({
  steeringAssist: 'manual',
  speedAssist: false,
  autoThrottle: false,
  isTouchActive: true,
  arcadeModsActive: false,
});
assert.deepEqual(puristTouch, { bonusPct: 15, multiplier: 1.15, isPurist: true });

const tainted = calculateAssistBonus({
  steeringAssist: 'manual',
  speedAssist: false,
  autoThrottle: false,
  isTouchActive: false,
  arcadeModsActive: false,
  assistTainted: true,
});
assert.deepEqual(tainted, { bonusPct: 0, multiplier: 1.0, isPurist: false });

const arcade = calculateAssistBonus({
  steeringAssist: 'manual',
  speedAssist: false,
  autoThrottle: false,
  isTouchActive: false,
  arcadeModsActive: true,
});
assert.deepEqual(arcade, { bonusPct: 0, multiplier: 1.0, isPurist: false });

const payExpert = calculateRacePayout({
  distanceKm: 12,
  rank: 1,
  difficulty: 'expert',
  raceMode: 'race',
  driftMeters: 400,
  completedDrifts: 8,
  isNewBest: false,
  isFirstConquer: false,
  assistMul: 1.15,
  assistBonusPct: 15,
  isPurist: true,
});
const payApexPurist = calculateRacePayout({
  distanceKm: 12,
  rank: 1,
  difficulty: 'apex',
  raceMode: 'race',
  driftMeters: 400,
  completedDrifts: 8,
  isNewBest: false,
  isFirstConquer: false,
  assistMul: 1.15,
  assistBonusPct: 15,
  isPurist: true,
});
assert.equal(payExpert.diffMul, DIFFICULTY_PROFILES.expert.crMultiplier);
assert.ok(payApexPurist.diffMul * payApexPurist.assistMul <= 1.65);
assert.ok(payApexPurist.assistBonusCr > 0 && payApexPurist.isPurist);
console.log('[PASS] Assist +15% bonus, Purist badge, mid-race taint & 1.65x ceiling verified');

// 4. Profile V2 & NAP2 round-trip for new 'expert' aiDifficulty
const mem = new Map<string, string>();
const repo = new ProfileRepository({
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => { mem.set(k, v); },
  removeItem: (k) => { mem.delete(k); },
});
assert.ok(repo.updatePreferences({ aiDifficulty: 'expert' }));
assert.equal(repo.snapshot().prefs.aiDifficulty?.value, 'expert');
const backup = await encodeProfileBackupCode(repo.snapshot());
const decoded = await decodeProfileBackupCode(backup);
assert.ok(decoded.ok);
assert.equal(decoded.profile.prefs.aiDifficulty?.value, 'expert');
console.log('[PASS] Expert difficulty Profile V2 & NAP2 round-trip verified');

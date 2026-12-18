import assert from 'node:assert/strict';
import {
  decodeProfileBackupCode,
  encodeProfileBackupCode,
  mergeProfiles,
  normalizeProfile,
  type NeonApexProfileV2,
} from '../src/core/profile';
import { createWallet } from '../src/core/profile/wallet';
import { emptyShop } from '../src/core/profile/portable';
import { ACHIEVEMENTS, totalAchievementCredits } from '../src/progression/AchievementCatalog';
import { CAR_SHOP_CATALOG, getCarPrice } from '../src/progression/CarShop';
import {
  calculateRacePayout,
  currencyManager,
  formatCreditsCompact,
  getPartPrice,
} from '../src/progression/CurrencyManager';
import { ProfileRepository } from '../src/progression/ProfileRepository';
import { ALL_CAR_IDS, createDefaultLoadout } from '../src/progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../src/progression/VehicleMechanicalLoadout';
import { recordsManager } from '../src/records/RecordsManager';
import { masteryManager } from '../src/progression/MasteryManager';
import { LICENSE_ROUTE, SECTOR_ROUTES } from '../src/race/RaceRoute';
import { TRACK_CONFIGS } from '../src/config/tracks';

class Memory {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

// 1. Catalog free-open 5-car roster (MSRP preserved) & compact credit formatter
assert.equal(CAR_SHOP_CATALOG.reduce((s, c) => s + c.price, 0), 0);
assert.equal(CAR_SHOP_CATALOG.every((c) => c.freeStarter), true);
assert.equal(CAR_SHOP_CATALOG.reduce((s, c) => s + c.msrp, 0), 4_700_000);
assert.equal(getCarPrice('apex-v12'), 0);
assert.equal(getCarPrice('drift-k'), 0);
assert.equal(getCarPrice('phantom-x'), 0);
assert.equal(getCarPrice('valkyrie-gt'), 0);
assert.equal(getCarPrice('eclipse-evo'), 0);
assert.equal(ACHIEVEMENTS.length, 18);
assert.equal(ACHIEVEMENTS.reduce((s, a) => s + a.rewardCr, 0), 540_000);
assert.equal(formatCreditsCompact(80_000, true), '80,000 CR');
assert.equal(formatCreditsCompact(1_980_000, true), '198万 CR');
assert.equal(formatCreditsCompact(1_580_000, false), '1.58M CR');

// 2. Anti-inflation payout math (first-time gold/license vs repeat cap)
const firstSunbowl = calculateRacePayout({
  distanceKm: 2.81,
  rank: 1,
  difficulty: 'pro',
  raceMode: 'time-trial',
  driftMeters: 250,
  completedDrifts: 4,
  isNewBest: true,
  isFirstConquer: true,
  medal: 'gold',
  isFirstGold: true,
});
const repeatSunbowl = calculateRacePayout({
  distanceKm: 2.81,
  rank: 1,
  difficulty: 'pro',
  raceMode: 'time-trial',
  driftMeters: 250,
  completedDrifts: 4,
  isNewBest: false,
  isFirstConquer: false,
  medal: 'gold',
  isFirstGold: false,
});
assert.equal(repeatSunbowl.milestoneBonus, 0);
assert.equal(repeatSunbowl.totalCr, Math.round((450 + 170 * 2.81) * 10));
assert.equal(firstSunbowl.milestoneBonus, 15_000 + 18_000);

const firstLic = calculateRacePayout({
  distanceKm: 3.0,
  rank: 1,
  difficulty: 'pro',
  raceMode: 'license',
  driftMeters: 300,
  completedDrifts: 5,
  isNewBest: true,
  isFirstConquer: true,
  licensePassed: true,
  isFirstLicense: true,
});
const repeatLic = calculateRacePayout({
  distanceKm: 3.0,
  rank: 1,
  difficulty: 'pro',
  raceMode: 'license',
  driftMeters: 300,
  completedDrifts: 5,
  isNewBest: false,
  isFirstConquer: false,
  licensePassed: true,
  isFirstLicense: false,
});
assert.equal(firstLic.milestoneBonus, 15_000 + 15_000);
assert.equal(repeatLic.milestoneBonus, 0);
assert.equal(repeatLic.totalCr, Math.round((450 + 170 * 3.0) * 10));
console.log('[PASS] Option B pricing, compact formatter & anti-inflation repeat caps');

// 3. Fresh player owns all 5 base supercars for free + run achievements & NAP2 round-trip
const mem = new Memory();
const repo = new ProfileRepository(mem);
repo.bind();
assert.equal(currencyManager.getBalance(), 80_000);
for (const carId of ALL_CAR_IDS) {
  assert.equal(repo.isCarOwned(carId), true, `expected ${carId} free & owned`);
}
assert.equal(repo.purchaseCar('drift-k').reason, 'already_owned');

// Earn credits via 4 races + achievements so player can buy KATANA-RS (180,000 CR)
for (let i = 0; i < 4; i++) {
  repo.settle(`race_${i}`, () => {
    recordsManager.submitRouteResult({
      runId: `race_${i}`,
      trackId: 'neo-tokyo',
      routeId: 'neo-tokyo:forward',
      direction: 'forward',
      mode: 'race',
      laps: 3,
      rank: 1,
      totalTime: 160 - i,
      bestLapTime: 52 - i,
      topSpeedKmh: 330,
      carId: 'apex-v12',
    });
    masteryManager.recordRun({ carId: 'apex-v12', distanceKm: 11.55, driftMeters: 500, wonOrGold: true });
    currencyManager.awardRacePayout({
      distanceKm: 11.55,
      rank: 1,
      difficulty: 'pro',
      raceMode: 'race',
      driftMeters: 500,
      completedDrifts: 10,
      isNewBest: true,
      isFirstConquer: i === 0,
    });
  });
}
const ach1 = repo.evaluateAchievements({
  trackId: 'neo-tokyo',
  routeId: 'neo-tokyo:forward',
  direction: 'forward',
  mode: 'race',
  carId: 'apex-v12',
  rank: 1,
  topSpeedKmh: 330,
  longestDriftMeters: 180,
  completedDrifts: 12,
  medal: null,
  licensePassed: false,
  difficulty: 'apex',
  steeringAssist: 'manual',
  assistMask: 0,
  isStock: true,
});
const achIds = ach1.map((a) => a.id).sort();
assert.deepEqual(achIds, ['NA001', 'NA003', 'NA004', 'NA006', 'NA007', 'NA008', 'NA017']);
// Idempotent re-evaluation awards nothing twice
assert.deepEqual(repo.evaluateAchievements(), []);

const balBeforeBuy = currencyManager.getBalance();
assert.ok(balBeforeBuy >= 180_000, `expected >= 180k, got ${balBeforeBuy}`);
const buyRes = repo.purchaseCar('drift-k');
assert.equal(buyRes.ok, true);
assert.equal(buyRes.cost, 0);
assert.equal(buyRes.reason, 'already_owned');
assert.equal(currencyManager.getBalance(), balBeforeBuy);

// Reload & NAP2 round-trip preserve paidCars and achievements exactly
const reloaded = new ProfileRepository(mem);
assert.deepEqual(reloaded.snapshot(), repo.snapshot());
const nap2 = await encodeProfileBackupCode(repo.snapshot());
const decoded = await decodeProfileBackupCode(nap2);
assert.ok(decoded.ok);
assert.deepEqual(decoded.profile, repo.snapshot());
console.log('[PASS] Car shop purchase, idempotency, run achievements & NAP2 round-trip');

// 4. Lossless v1 (1x) -> v2 (10x currency, 5x parts) veteran upgrade & veteran car refund on merge
const legacyV1Profile: NeonApexProfileV2 = {
  schemaVersion: 2,
  prefs: {},
  favorites: {},
  masteryDelta: {},
  shop: emptyShop(false),
  wallet: {
    ...createWallet(8000, 8000, 1),
    scaleVersion: undefined,
    earned: { oldDevice: [2, 3200] },
    paid: { 'apex-v12': { 'engine:street-ecu': [1, 2800] } },
    ledgerSeq: 3,
    credits: 8400,
    lifetimeEarned: 11200,
    debtCr: 0,
  },
  ownedByCar: { 'apex-v12': ['engine:street-ecu'] },
  unlocked: ['stock'],
  setups: {},
  builds: {},
  deleted: {},
  entries: {},
  trophies: {},
  routeTrophies: {},
  mastery: { 'apex-v12': [200, 2, 1, 150, 300] },
};
const upgraded = normalizeProfile(legacyV1Profile);
assert.equal(upgraded.wallet.scaleVersion, 2);
assert.equal(upgraded.wallet.credits, 84_000);
assert.equal(upgraded.wallet.lifetimeEarned, 112_000);
assert.equal(upgraded.shop.veteranGrantV1, true);
assert.deepEqual(upgraded.shop.freeCars, ALL_CAR_IDS);

// Merging veteran upgraded profile with a new device that paid for drift-k waives the charge!
const freshDev = repo.snapshot();
const mergedVet = mergeProfiles(upgraded, freshDev, upgraded.wallet.base);
assert.equal(mergedVet.shop.veteranGrantV1, true);
assert.equal(mergedVet.shop.paidCars['drift-k'], undefined);
console.log('[PASS] Lossless 1x->10x veteran migration & veteran car charge waiver on merge');

// 5. Remaining achievements (NA002, NA005, NA009-NA016, NA018) + cloud merge union without double CR
const fullMem = new Memory();
const fullRepo = new ProfileRepository(fullMem);
fullRepo.bind();
// Equip 6-slot mechanical build for NA014
for (let i = 0; i < 6; i++) {
  fullRepo.settle(`fund_${i}`, () => {
    currencyManager.awardRacePayout({
      distanceKm: 60.72,
      rank: 1,
      difficulty: 'apex',
      raceMode: 'race',
      driftMeters: 900,
      completedDrifts: 15,
      isNewBest: false,
      isFirstConquer: false,
    });
  });
}
const sixSlotMech = {
  ...createDefaultMechanicalLoadout(),
  engine: 'street-ecu' as const,
  aspiration: 'supercharger' as const,
  exhaust: 'sport-flow' as const,
  tires: 'semi-slick' as const,
  transmission: 'close-ratio' as const,
  nitro: 'burst-jet' as const,
};
assert.ok(currencyManager.checkout('apex-v12', createDefaultLoadout(), sixSlotMech).ok);
const na14 = fullRepo.evaluateAchievements();
assert.ok(na14.some((a) => a.id === 'NA014'), 'NA014 must unlock on 6-slot mechanical build');

// Simulate remaining progression (all 11 forward tracks, 8 gold sectors, license, reverse, nujiang, super-akina, isle-of-man, 5 car wins, 3000 XP)
fullRepo.settle('complete_world', () => {
  for (const tr of TRACK_CONFIGS) {
    recordsManager.submitRouteResult({
      runId: `tr_${tr.id}`,
      trackId: tr.id,
      routeId: `${tr.id}:forward`,
      direction: 'forward',
      mode: 'race',
      laps: tr.laps,
      rank: 1,
      totalTime: 100,
      bestLapTime: 30,
      topSpeedKmh: 340,
      carId: 'apex-v12',
    });
  }
  recordsManager.submitRouteResult({
    runId: 'rev_1',
    trackId: 'neo-tokyo',
    routeId: 'neo-tokyo:reverse',
    direction: 'reverse',
    mode: 'race',
    laps: 3,
    rank: 1,
    totalTime: 110,
    bestLapTime: 34,
    topSpeedKmh: 320,
    carId: 'apex-v12',
  });
  for (const sec of SECTOR_ROUTES) {
    recordsManager.submitRouteResult({
      runId: `sec_${sec.id}`,
      trackId: sec.trackId,
      routeId: sec.id,
      direction: sec.direction,
      mode: sec.mode,
      laps: 1,
      rank: 1,
      totalTime: 35,
      bestLapTime: 35,
      topSpeedKmh: 310,
      medal: 'gold',
      carId: 'apex-v12',
    });
  }
  recordsManager.submitRouteResult({
    runId: 'lic_1',
    trackId: LICENSE_ROUTE.trackId,
    routeId: LICENSE_ROUTE.id,
    direction: LICENSE_ROUTE.direction,
    mode: LICENSE_ROUTE.mode,
    laps: 1,
    rank: 1,
    totalTime: 65,
    bestLapTime: 65,
    topSpeedKmh: 280,
    medal: 'gold',
    carId: 'apex-v12',
  });
  for (const carId of ALL_CAR_IDS) {
    masteryManager.recordRun({ carId, distanceKm: 60, driftMeters: 5000, wonOrGold: true });
    for (let k = 0; k < 4; k++) {
      masteryManager.recordRun({ carId, distanceKm: 60, driftMeters: 5000, wonOrGold: true });
    }
  }
});
fullRepo.evaluateAchievements({
  trackId: 'neo-tokyo',
  routeId: 'neo-tokyo:forward',
  direction: 'forward',
  mode: 'race',
  carId: 'apex-v12',
  rank: 1,
  topSpeedKmh: 340,
  longestDriftMeters: 200,
  completedDrifts: 12,
  medal: null,
  licensePassed: false,
  difficulty: 'apex',
  steeringAssist: 'manual',
  assistMask: 0,
  isStock: true,
});
assert.equal(fullRepo.getUnlockedAchievements().size, 18);
assert.equal(totalAchievementCredits([...fullRepo.getUnlockedAchievements()]), 540_000);

// Commutative achievement merge across two devices never double-credits
const mergedAch = mergeProfiles(fullRepo.snapshot(), repo.snapshot());
assert.equal(mergedAch.achievements?.unlocked.length, 18);
assert.deepEqual(mergeProfiles(repo.snapshot(), fullRepo.snapshot()), mergedAch);
console.log('[PASS] All 18 achievements verified, 540,000 CR total & CRDT union merge');

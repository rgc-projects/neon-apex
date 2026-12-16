import { CAR_SIGNATURES } from '../src/config/carSignatures';
import { resolveEffectiveAudioProfile } from '../src/audio/AudioModStack';
import { CosmeticManagerImpl, COSMETIC_STORAGE_KEY_V2 } from '../src/progression/CosmeticManager';
import { PerformanceManagerImpl, PERFORMANCE_STORAGE_KEY } from '../src/progression/PerformanceManager';
import { createDefaultMechanicalLoadout, MECHANICAL_PARTS, MECHANICAL_SLOTS,
  sanitizeMechanicalLoadout, TUNING_KEYS, TUNING_PRESETS, tuningUnlocked } from '../src/progression/VehicleMechanicalLoadout';
import { RecordsManagerImpl } from '../src/records/RecordsManager';
import assert from 'node:assert/strict';
import { CAR_SPECS } from '../src/config/cars';
import {
  calculateRacePayout,
  CurrencyManagerImpl,
  getPartPrice,
} from '../src/progression/CurrencyManager';
import { evaluateCarPerformance } from '../src/progression/PerformanceCalculator';
import { createDefaultLoadout, EXHAUST_STYLE_OPTIONS, LIVERY_PATTERN_OPTIONS, PAINT_FINISH_OPTIONS,
  sanitizeLoadout, SPOILER_OPTIONS, RIM_STYLE_OPTIONS } from '../src/progression/VehicleVisualLoadout';
import { LIVERY_PRESETS } from '../src/progression/LiveryPresets';

class MemoryStorage {
  private map = new Map<string, string>();
  public failNextWrite = false;
  public failOn = 0;
  snapshot() { return Object.fromEntries(this.map); }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (this.failNextWrite || (this.failOn > 0 && --this.failOn === 0)) {
      this.failNextWrite = false;
      throw new Error('QuotaExceededError');
    }
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

// Old v2 records do not contain the new slots. A pack click drops the base override,
// but loading a complete custom build must preserve all three colors, including black.
{
  const store = new MemoryStorage();
  const id = 'apex-v12';
  store.setItem(COSMETIC_STORAGE_KEY_V2, JSON.stringify({ schemaVersion: 2, unlocked:['silver-frost'],
    byCar:{[id]:{ packId:'silver-frost',finish:'satin' }} }));
  const paints = new CosmeticManagerImpl(store);
  assert.deepEqual(paints.getLoadout(id), { ...createDefaultLoadout('silver-frost'), finish:'satin' });
  assert.equal(LIVERY_PATTERN_OPTIONS.length,10);
  assert.equal(PAINT_FINISH_OPTIONS.length,9);
  for (const { id: finish } of PAINT_FINISH_OPTIONS) for (const { id: liveryPattern } of LIVERY_PATTERN_OPTIONS) {
    const patch = { finish, liveryPattern, primaryRgb:0, liverySecondaryRgb:0xffffff, liveryAccentRgb:0x1257af, raceNumber:0 };
    assert.ok(paints.updateLoadout(id,patch));
    assert.deepEqual(new CosmeticManagerImpl(store).getLoadout(id), { ...createDefaultLoadout('silver-frost'), ...patch });
    assert.equal(getPartPrice('finish',finish)>0,finish!=='stock');
  }
  assert.ok(paints.equip('silver-frost',id));
  assert.equal(paints.getLoadout(id).primaryRgb,null);
  assert.equal(paints.getLoadout(id).liveryAccentRgb,0x1257af);
  const unlocked = new Set(['stock']);
  assert.deepEqual(sanitizeLoadout({ primaryRgb:NaN,liverySecondaryRgb:-1,liveryAccentRgb:0x1000000,
    raceNumber:Infinity,finish:'bad',liveryPattern:'bad',exhaustStyle:'bad',spoiler:'bad' } as never,unlocked),createDefaultLoadout());
  for (const [raceNumber,expected] of [[-22,0],[100,99],[57.8,58]]) {
    assert.equal(sanitizeLoadout({raceNumber},unlocked).raceNumber,expected);
  }
  const wallet = new CurrencyManagerImpl(store);
  const engine = new PerformanceManagerImpl(store);
  wallet.grantCredits(500000);
  const spec = CAR_SPECS.find(s=>s.id===id)!;
  const stock = createDefaultLoadout();
  const baseline = evaluateCarPerformance(spec,stock);
  assert.equal(EXHAUST_STYLE_OPTIONS.length,6);
  assert.equal(RIM_STYLE_OPTIONS.length,8);
  for (const {id:rimStyle} of RIM_STYLE_OPTIONS) {
    assert.equal(getPartPrice('rimStyle',rimStyle)>0,rimStyle!=='stock');
    for (const {recipe} of LIVERY_PRESETS) {
      const look = { ...stock, ...recipe, rimStyle };
      assert.deepEqual(evaluateCarPerformance(spec,look),baseline);
      assert.equal(wallet.calculateMissingPartsCost(id,look).totalCost,
        getPartPrice('finish',look.finish)+getPartPrice('rimStyle',rimStyle)+getPartPrice('rimRgb',look.rimRgb)+getPartPrice('caliperRgb',look.caliperRgb));
    }
  }
  for (const { id: exhaustStyle } of EXHAUST_STYLE_OPTIONS) {
    const look = { ...stock,exhaustStyle };
    const price = getPartPrice('exhaustStyle',exhaustStyle);
    assert.equal(price>0,exhaustStyle!=='stock');
    assert.equal(wallet.calculateMissingPartsCost(id,look).totalCost,price);
    assert.deepEqual(evaluateCarPerformance(spec,look),baseline);
    const before = wallet.getBalance();
    const bill = wallet.checkout(id,look,createDefaultMechanicalLoadout(),paints,engine);
    assert.ok(bill.ok);
    assert.equal(wallet.getBalance(),before-price);
    assert.equal(new CosmeticManagerImpl(store).getLoadout(id).exhaustStyle,exhaustStyle);
    assert.equal(new CurrencyManagerImpl(store).calculateMissingPartsCost(id,look).totalCost,0);
  }
  assert.equal(SPOILER_OPTIONS.length,8);
  for (const {id:spoiler} of SPOILER_OPTIONS.slice(5)) {
    const look = { ...stock,spoiler };
    const result = evaluateCarPerformance(spec,look);
    assert.ok(result.pi>=500 && result.pi<=999 && !result.isStock);
    assert.equal(result.multipliers.maxSpeed>1,spoiler==='ducktail-carbon');
    assert.equal(result.multipliers.handling>1,spoiler!=='ducktail-carbon');
    assert.ok(getPartPrice('spoiler',spoiler)>0);
    assert.equal(wallet.calculateMissingPartsCost(id,look).totalCost,getPartPrice('spoiler',spoiler));
  }
  console.log('[PASS] M3+ pack migration, 90 paint combinations, sanitization, pipe checkout and wing PI');
}

// 1. Stage 0 stock MUST produce exact 1.000 identity multipliers across all 5 cars
for (const spec of CAR_SPECS) {
  const res = evaluateCarPerformance(spec, createDefaultLoadout());
  assert.equal(res.isStock, true);
  assert.equal(res.effectiveSpec, spec, `${spec.id} stock must preserve exact reference & zero handling drift`);
  assert.ok(res.pi >= 500 && res.pi <= 999);
}

// 2. Aero Downforce vs Drag tradeoffs & tanh soft-cap compression
const apex = CAR_SPECS[0];
const stockEval = evaluateCarPerformance(apex, { spoiler: 'stock', bodyKit: 'stock' });
const aeroFinEval = evaluateCarPerformance(apex, { spoiler: 'aero-fin', bodyKit: 'stock' });
assert.ok(aeroFinEval.effectiveSpec.maxSpeed > apex.maxSpeed, 'aero-fin increases top speed');
assert.ok(aeroFinEval.effectiveSpec.handling < apex.handling, 'aero-fin trades off slight handling');

const taEval = evaluateCarPerformance(apex, { spoiler: 'time-attack', bodyKit: 'gt-wide' });
assert.ok(taEval.effectiveSpec.handling > apex.handling * 1.08, 'time-attack + gt-wide boosts handling');
assert.ok(taEval.effectiveSpec.maxSpeed < apex.maxSpeed, 'time-attack + gt-wide trades off slight top speed');
assert.ok(taEval.pi > stockEval.pi, 'high-aero build increases PI');

// Soft cap prevents runaway +50% speed hacks even when stacking huge modifiers
const stacked = evaluateCarPerformance(
  apex,
  { spoiler: 'aero-fin', bodyKit: 'stock' },
  [{ maxSpeed: 0.4 }, { maxSpeed: 0.4 }]
);
assert.ok(stacked.multipliers.maxSpeed < 1.145, 'tanh soft cap holds maxSpeed below ceiling');

// 3. CurrencyManager starter grant, per-car permanent ownership, missing-parts diff & rollback
const store = new MemoryStorage();
const econ = new CurrencyManagerImpl(store);
const initialBal = econ.getBalance();
assert.ok(initialBal >= 80000, 'starter grant awarded on first init');

// Reload must NOT double-grant starter credits
const econReloaded = new CurrencyManagerImpl(store);
assert.equal(econReloaded.getBalance(), initialBal);

// Purchase part permanently on apex-v12; still unowned on phantom-x
const wingPrice = getPartPrice('spoiler', 'gt-carbon');
assert.ok(wingPrice > 0);
assert.equal(econ.isOwned('apex-v12', 'spoiler', 'gt-carbon'), false);
const buy1 = econ.purchasePart('apex-v12', 'spoiler', 'gt-carbon');
assert.equal(buy1.ok, true);
assert.equal(buy1.cost, wingPrice);
assert.equal(econ.getBalance(), initialBal - wingPrice);
assert.equal(econ.isOwned('apex-v12', 'spoiler', 'gt-carbon'), true);
assert.equal(econ.isOwned('phantom-x', 'spoiler', 'gt-carbon'), false);

// Re-purchasing already-owned part costs 0 CR
const buyAgain = econ.purchasePart('apex-v12', 'spoiler', 'gt-carbon');
assert.equal(buyAgain.ok, true);
assert.equal(buyAgain.cost, 0);

// Missing-parts diff skips already-owned gt-carbon and only bills missing gt-wide + forged-5
const diff = econ.calculateMissingPartsCost('apex-v12', {
  spoiler: 'gt-carbon',
  bodyKit: 'gt-wide',
  rimStyle: 'forged-5',
});
assert.equal(diff.missing.length, 2);
assert.equal(
  diff.totalCost,
  getPartPrice('bodyKit', 'gt-wide') + getPartPrice('rimStyle', 'forged-5')
);

// Storage failure rolls back balance & ownership atomically
econ.grantCredits(100000);
const beforeFail = econ.getBalance();
store.failNextWrite = true;
const failedBuy = econ.purchaseMissingParts('apex-v12', {
  bodyKit: 'gt-wide',
  rimStyle: 'forged-5',
});
assert.equal(failedBuy.ok, false);
assert.equal(failedBuy.reason, 'storage');
assert.equal(econ.getBalance(), beforeFail);
assert.equal(econ.isOwned('apex-v12', 'bodyKit', 'gt-wide'), false);

// Successful atomic batch checkout
const okBatch = econ.purchaseMissingParts('apex-v12', {
  bodyKit: 'gt-wide',
  rimStyle: 'forged-5',
});
assert.equal(okBatch.ok, true);
assert.equal(econ.getBalance(), beforeFail - diff.totalCost);
assert.equal(econ.isOwned('apex-v12', 'bodyKit', 'gt-wide'), true);
assert.equal(econ.isOwned('apex-v12', 'rimStyle', 'forged-5'), true);

// 4. Race payout formula scales fairly with track distance, rank, difficulty & bonuses
const shortWin = calculateRacePayout({
  distanceKm: 10,
  rank: 1,
  difficulty: 'pro',
  raceMode: 'race',
  driftMeters: 400,
  completedDrifts: 6,
  isNewBest: true,
  isFirstConquer: false,
});
const megaWin = calculateRacePayout({
  distanceKm: 60.7,
  rank: 1,
  difficulty: 'apex',
  raceMode: 'race',
  driftMeters: 1200,
  completedDrifts: 15,
  isNewBest: true,
  isFirstConquer: true,
});
assert.ok(shortWin.totalCr > 2000);
assert.ok(megaWin.totalCr > shortWin.totalCr * 3, '60km Astral Island pays substantially more than short track');

console.log('[PASS] CR economy, permanent ownership, missing-parts checkout, race payouts & aero PI math');

// M2: catalog coverage, soft caps and exact stock identity.
const visual = createDefaultLoadout();
const stock = createDefaultMechanicalLoadout();
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b);
const prices = [[0,14000,31000,57500,70000,82500,77500], [0,24000,32500], [0,11000,24000,39000],
  [0,16000,17000,36000], [0,15000,15000,34000], [0,14000,14000,32000]];
assert.equal(MECHANICAL_SLOTS.length, 6);
for (const spec of CAR_SPECS) {
  const eval0 = evaluateCarPerformance(spec, visual, stock);
  assert.equal(eval0.effectiveSpec, spec);
  assert.equal(eval0.isStock, true);
  assert.equal(resolveEffectiveAudioProfile(spec, stock), CAR_SIGNATURES[spec.id].audio);
  for (const [i, slot] of MECHANICAL_SLOTS.entries()) {
    const ids = Object.keys(MECHANICAL_PARTS[slot]);
    assert.deepEqual(ids.map(id => getPartPrice(slot, id)), prices[i]);
    for (const id of ids.slice(1)) {
      const mech = { ...stock, [slot]: id };
      const result = evaluateCarPerformance(spec, visual, mech);
      assert.equal(result.isStock, false);
      assert.notEqual(result.effectiveSpec, spec);
      for (const [stat, sign] of Object.entries(MECHANICAL_PARTS[slot][id].modifiers)) {
        assert.equal(Math.sign(result.multipliers[stat] - 1), Math.sign(sign), id + ' ' + stat);
      }
      if (i >= 3) assert.equal(resolveEffectiveAudioProfile(spec, mech), CAR_SIGNATURES[spec.id].audio);
    }
  }
}

const hardware = { ...visual, spoiler: 'gt-carbon', stance: 'sport' } as const;
const built = { ...stock, transmission: 'race-sequential', tires: 'semi-slick', nitro: 'race-dual-stage' } as const;
const effects = {
  finalDrive: { maxSpeed: -.04, acceleration: .055 },
  downforce: { handling: .04, maxSpeed: -.025 },
  driftBias: { driftControl: .06, driftChargeRate: .07, handling: -.045 },
  nitroMix: { nitroPower: .08, nitroCapacity: -.1 },
  suspensionStiffness: { handling: .03, driftControl: -.025 },
};
const neutral = evaluateCarPerformance(apex, hardware, built);
for (const key of TUNING_KEYS) {
  assert.equal(tuningUnlocked(key, visual, stock), false);
  assert.equal(tuningUnlocked(key, hardware, built), true);
  for (const step of [-10, -3, 0, 6, 10]) {
    const tuning = { ...stock.tuning, [key]: step };
    assert.equal(evaluateCarPerformance(apex, visual, { ...stock, tuning }).effectiveSpec, apex);
    const tuned = evaluateCarPerformance(apex, hardware, { ...built, tuning });
    for (const stat of Object.keys(neutral.multipliers)) {
      near(tuned.multipliers[stat] - neutral.multipliers[stat], (effects[key][stat] ?? 0) * step / 10);
    }
  }
}
for (const spoiler of ['aero-fin', 'gt-carbon', 'cyber-blade', 'time-attack'] as const) {
  const wing = { ...visual, spoiler };
  const ref = evaluateCarPerformance(apex, wing, stock);
  const full = evaluateCarPerformance(apex, wing, { ...stock, tuning: { ...stock.tuning, downforce: 10 } });
  const factor = spoiler === 'aero-fin' ? 0 : spoiler === 'time-attack' ? 1.4 : 1;
  near(full.multipliers.handling - ref.multipliers.handling, .04 * factor);
  near(full.multipliers.maxSpeed - ref.multipliers.maxSpeed, -.025 * factor);
}
for (const tuning of Object.values(TUNING_PRESETS)) {
  assert.deepEqual(sanitizeMechanicalLoadout({ ...stock, tuning }, visual), stock);
  assert.deepEqual(sanitizeMechanicalLoadout({ ...built, tuning }, hardware).tuning, tuning);
}

const signatures = JSON.stringify(CAR_SIGNATURES);
for (const [engine, donor] of [['swap-v8tt','phantom-x'],['swap-v12','valkyrie-gt'],['swap-ev','eclipse-evo']] as const) {
  assert.deepEqual(resolveEffectiveAudioProfile(apex, { ...stock, engine }), CAR_SIGNATURES[donor].audio);
}
const ev = resolveEffectiveAudioProfile(apex, { ...stock, engine: 'swap-ev', exhaust: 'anti-lag-race' });
assert.equal(ev.isElectric, true);
assert.equal(ev.overrunCrackle, 0);
for (const [aspiration, gain, base, span] of [['supercharger',.13,880,1850],['twin-turbo',.11,1450,1950]] as const) {
  const sound = resolveEffectiveAudioProfile(apex, { ...stock, aspiration });
  assert.equal(sound.useClassicOriginalSynth, false);
  near(sound.airWhineGain, gain);
  assert.equal(sound.airWhineBaseHz, base);
  assert.equal(sound.airWhineSpanHz, span);
  if (aspiration === 'twin-turbo') assert.equal(sound.shiftStyle, 'bov_pssh');
}
for (const [exhaust, hz, gain, pop] of [['sport-flow',0,.06,.06],['titanium-straight',140,.13,.24],['anti-lag-race',210,.18,.46]] as const) {
  const sound = resolveEffectiveAudioProfile(apex, { ...stock, engine: 'swap-v8tt', aspiration: 'twin-turbo', exhaust });
  const donor = CAR_SIGNATURES['phantom-x'].audio;
  near(sound.airWhineGain, donor.airWhineGain + .11);
  near(sound.throatFormantHz, donor.throatFormantHz + hz);
  near(sound.roarGain, donor.roarGain + gain);
  near(sound.overrunCrackle, donor.overrunCrackle + pop);
  assert.equal(sound.shiftStyle, exhaust === 'anti-lag-race' ? 'crackle_pop' : 'bov_pssh');
}
assert.equal(JSON.stringify(CAR_SIGNATURES), signatures);
console.log('[PASS] 5 stock identities, 6 slots, 20 paid parts, 5 gated tradeoffs, 4 presets and layered audio');

const storage = new MemoryStorage();
const id = 'apex-v12';
storage.setItem(PERFORMANCE_STORAGE_KEY, '{');
assert.deepEqual(new PerformanceManagerImpl(storage).getLoadout(id), stock);
storage.setItem(PERFORMANCE_STORAGE_KEY, JSON.stringify({ schemaVersion: 2, byCar: { [id]: built } }));
assert.deepEqual(new PerformanceManagerImpl(storage).getLoadout(id), stock);
storage.removeItem(PERFORMANCE_STORAGE_KEY);
const clean = sanitizeMechanicalLoadout({ ...built, engine: '__proto__', aspiration: 1, exhaust: 'constructor',
  tuning: { finalDrive: 32, driftBias: -12, nitroMix: 3.7, downforce: '5', suspensionStiffness: NaN } }, hardware);
assert.deepEqual(clean, { ...built, tuning: { ...stock.tuning, finalDrive: 10, driftBias: -10, nitroMix: 4 } });
const money = new CurrencyManagerImpl(storage);
const paint = new CosmeticManagerImpl(storage);
const perf = new PerformanceManagerImpl(storage);
const preview = { ...built, engine: 'swap-v12', exhaust: 'sport-flow', aspiration: 'supercharger', tuning: TUNING_PRESETS.grip } as const;
const purchase = () => money.checkout(id, hardware, preview, paint, perf);
assert.equal(purchase().reason, 'insufficient');
money.grantCredits(300000);
const before = storage.snapshot();
const balance = money.getBalance();
const bill = money.calculateMissingPartsCost(id, hardware, preview);
assert.equal(bill.missing.length, 8);
assert.equal(bill.totalCost, (4200 + 2000 + 16500 + 4800 + 2200 + 3200 + 6800 + 6400) * 5);
for (const failOn of [1,2,3]) {
  storage.failOn = failOn;
  assert.equal(purchase().reason, 'storage');
  assert.deepEqual(storage.snapshot(), before);
  assert.equal(money.getBalance(), balance);
  assert.deepEqual(paint.getLoadout(id), visual);
  assert.deepEqual(perf.getLoadout(id), stock);
  assert.deepEqual(money.calculateMissingPartsCost(id, hardware, preview), bill);
}
assert.equal(purchase().ok, true);
assert.equal(purchase().totalCost, 0);
assert.equal(money.getBalance(), balance - bill.totalCost);
assert.equal(new CurrencyManagerImpl(storage).calculateMissingPartsCost(id, hardware, preview).totalCost, 0);
assert.equal(money.calculateMissingPartsCost('phantom-x', hardware, preview).totalCost, bill.totalCost);
assert.deepEqual(new PerformanceManagerImpl(storage).getLoadout(id), preview);
assert.deepEqual(new CosmeticManagerImpl(storage).getLoadout(id), hardware);
assert.deepEqual(perf.getLoadout('phantom-x'), stock);
const clone = perf.getLoadout(id);
clone.tuning.downforce = 0;
assert.deepEqual(perf.getLoadout(id), preview);
storage.failNextWrite = true;
assert.equal(perf.updateLoadout(id, stock), false);
assert.deepEqual(perf.getLoadout(id), preview);
const records = new RecordsManagerImpl(new MemoryStorage());
const result = { trackId: 'neo-tokyo', routeId: 'neo-tokyo:forward', direction: 'forward', mode: 'race', laps: 3,
  rank: 1, totalTime: 100, bestLapTime: 32, topSpeedKmh: 365, carId: id } as const;
const factory = records.submitRouteResult({ ...result, isStock: stockEval.isStock });
const modified = records.submitRouteResult({ ...result, isStock: neutral.isStock, totalTime: 90, bestLapTime: 29 });
assert.ok(factory.isNewBestRaceOverall && factory.isNewBestRaceStock);
assert.ok(modified.isNewBestRaceOverall && modified.isNewBestLapOverall);
assert.ok(!modified.isNewBestRaceStock && !modified.isNewBestLapStock);
console.log('[PASS] sanitized saves, 3-point checkout rollback, permanent ownership and stock-only records');

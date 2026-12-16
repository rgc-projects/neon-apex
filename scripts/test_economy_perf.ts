import assert from 'node:assert/strict';
import { CAR_SPECS } from '../src/config/cars';
import {
  calculateRacePayout,
  CurrencyManagerImpl,
  getPartPrice,
} from '../src/progression/CurrencyManager';
import { evaluateCarPerformance } from '../src/progression/PerformanceCalculator';
import { createDefaultLoadout } from '../src/progression/VehicleVisualLoadout';

class MemoryStorage {
  private map = new Map<string, string>();
  public failNextWrite = false;
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('QuotaExceededError');
    }
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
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
assert.ok(initialBal >= 8000, 'starter grant awarded on first init');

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
econ.grantCredits(20000);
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

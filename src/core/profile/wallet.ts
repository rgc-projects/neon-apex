import { computeSaveChecksum } from '@rgc/game-kit/core';
import { ALL_CAR_IDS, isValidCarId, type CarId } from '../../progression/VehicleVisualLoadout';
import {
  FIRST_CONQUER_BONUS_CR,
  getPartPrice,
  type PurchasableSlot,
  pricedParts,
  makePartKey,
  STARTER_GRANT_CR,
} from '../../progression/CurrencyManager';
import { createDefaultLoadout } from '../../progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../../progression/VehicleMechanicalLoadout';
import { getCarPrice, getCarShopEntry } from '../../progression/CarShop';
import { totalAchievementCredits } from '../../progression/AchievementCatalog';
import {
  check,
  keys,
  same,
  tuple,
  uint,
  unique,
  writerId,
  type AchievementsProfileV2,
  type ByCar,
  type NeonApexProfileV2 as Profile,
  type WalletV1,
  type Baseline,
} from './schema';

export const MAX_SINGLE_EARN_V1 = 43960;
export const MAX_SINGLE_EARN_V2 = 460000;
const FIRST_BONUS_V1 = 1500;
const LEGACY_STARTER_CR = 8000;

const slots = new Set<string>(
  pricedParts(createDefaultLoadout(), createDefaultMechanicalLoadout()).map((p) => p.slot)
);

export function partPrice(key: string): number {
  check(typeof key === 'string');
  const [slot, value, ...rest] = key.split(':');
  check(slots.has(slot) && value && !rest.length && !(value in Object.prototype));
  const color = slot.endsWith('Rgb');
  const id = color || slot === 'camberDeg' ? uint(Number(value), 0xffffff) : value;
  check(makePartKey(slot as PurchasableSlot, id) === key);
  const price = getPartPrice(slot as PurchasableSlot, id);
  // Black is free in the existing price table, but can occur on older cars.
  check(price > 0 || (color && id === 0));
  return price;
}

export function carKeys(o: object) {
  const ids = keys(o);
  check(ids.every(isValidCarId));
  return ids as CarId[];
}

export function baseline(credits: number, lifetimeEarned: number, scaleVersion: 1 | 2 = 2): Baseline {
  check(uint(credits) <= uint(lifetimeEarned));
  const starterCr = scaleVersion === 1 ? LEGACY_STARTER_CR : STARTER_GRANT_CR;
  const starterId = scaleVersion === 1 ? 'starter-v1' : 'starter-v2';
  const id =
    credits === starterCr && lifetimeEarned === starterCr
      ? starterId
      : 'legacy-' + computeSaveChecksum(JSON.stringify([credits, lifetimeEarned]));
  return { id, credits, lifetimeEarned, starterGrantClaimed: true };
}

export function createWallet(credits: number, lifetimeEarned: number, scaleVersion: 1 | 2 = 2): WalletV1 {
  return {
    scaleVersion,
    base: baseline(credits, lifetimeEarned, scaleVersion),
    walletEpoch: 1,
    ledgerSeq: 0,
    earned: {},
    first: [],
    paid: {},
    credits,
    lifetimeEarned,
    debtCr: 0,
  };
}

/** Validates a legacy v1 (1x currency, 1x parts) wallet before upgrading to v2 (10x currency, 5x parts). */
export function reconcileV1(w: WalletV1, owned: ByCar<string[]>): WalletV1 {
  const base = baseline(w.base.credits, w.base.lifetimeEarned, 1);
  check(w.base.id === base.id && w.base.starterGrantClaimed === true);
  const walletEpoch = uint(w.walletEpoch);
  check(walletEpoch > 0);
  const first = unique(w.first);
  let gain = first.length * FIRST_BONUS_V1,
    spend = 0,
    seq = 0;
  const earned: WalletV1['earned'] = {},
    paid: WalletV1['paid'] = {};
  for (const id of keys(w.earned)) {
    writerId(id);
    tuple(w.earned[id], 2);
    const [count, total] = w.earned[id];
    check(uint(count, 1e9) > 0 && uint(total) <= count * MAX_SINGLE_EARN_V1 && total >= count);
    earned[id] = [count, total];
    gain += total;
    seq += count;
  }
  for (const id of carKeys(w.paid)) {
    const charges = w.paid[id]!;
    const items = new Set(owned[id]);
    for (const key of keys(charges)) {
      tuple(charges[key], 2);
      const [version, cost] = charges[key];
      const legacyPrice = partPrice(key) / 5;
      check(items.has(key) && version === 1 && cost > 0 && cost === legacyPrice);
      (paid[id] ??= {})[key] = [1, cost];
      spend += cost;
      seq++;
    }
  }
  const net = base.credits + gain - uint(spend);
  return {
    scaleVersion: 1,
    base,
    walletEpoch,
    ledgerSeq: uint(seq),
    earned,
    first,
    paid,
    credits: Math.max(0, net),
    lifetimeEarned: uint(base.lifetimeEarned + gain),
    debtCr: Math.max(0, -net),
  };
}

/** Deterministically upgrades a validated v1 wallet (1x) to v2 (10x currency, 5x parts) with zero balance loss. */
export function upgradeWalletV1ToV2(w: WalletV1, owned: ByCar<string[]>): WalletV1 {
  const v1 = reconcileV1(w, owned);
  for (const k of ['credits', 'debtCr', 'lifetimeEarned', 'ledgerSeq'] as const) {
    check(w[k] === v1[k]);
  }
  const earned: WalletV1['earned'] = {};
  for (const [id, [count, total]] of Object.entries(v1.earned)) {
    earned[id] = [count, uint(total * 10)];
  }
  const paid: WalletV1['paid'] = {};
  for (const id of carKeys(v1.paid)) {
    const charges = v1.paid[id]!;
    for (const key of keys(charges)) {
      const [, cost] = charges[key];
      // Catalog 1 upgraded to 10x currency space preserves exact historical balance (oldCost * 10 = newPartPrice * 2)
      (paid[id] ??= {})[key] = [1, uint(cost * 10)];
    }
  }
  const base = baseline(uint(v1.base.credits * 10), uint(v1.base.lifetimeEarned * 10), 2);
  return {
    scaleVersion: 2,
    base,
    walletEpoch: v1.walletEpoch,
    ledgerSeq: v1.ledgerSeq,
    earned,
    first: [...v1.first],
    paid,
    credits: uint(v1.credits * 10),
    lifetimeEarned: uint(v1.lifetimeEarned * 10),
    debtCr: uint(v1.debtCr * 10),
  };
}

// All balances are derived. Never invent a second starter grant or charge historical parts again.
export function reconcile(
  w: WalletV1,
  owned: ByCar<string[]>,
  shop?: Profile['shop'],
  achievements?: AchievementsProfileV2
): WalletV1 {
  check((w.scaleVersion ?? 1) === 2, 'wallet-scale');
  const base = baseline(w.base.credits, w.base.lifetimeEarned, 2);
  check(w.base.id === base.id && w.base.starterGrantClaimed === true);
  const walletEpoch = uint(w.walletEpoch);
  check(walletEpoch > 0);
  const first = unique(w.first);
  const unlockedAch = achievements?.unlocked ?? [];
  let gain = first.length * FIRST_CONQUER_BONUS_CR + totalAchievementCredits(unlockedAch),
    spend = 0,
    seq = unlockedAch.length;
  const earned: WalletV1['earned'] = {},
    paid: WalletV1['paid'] = {};
  for (const id of keys(w.earned)) {
    writerId(id);
    tuple(w.earned[id], 2);
    const [count, total] = w.earned[id];
    check(uint(count, 1e9) > 0 && uint(total) <= count * MAX_SINGLE_EARN_V2 && total >= count);
    earned[id] = [count, total];
    gain += total;
    seq += count;
  }
  for (const id of carKeys(w.paid)) {
    const charges = w.paid[id]!;
    const items = new Set(owned[id]);
    for (const key of keys(charges)) {
      tuple(charges[key], 2);
      const [version, cost] = charges[key];
      const expected = version === 1 ? partPrice(key) * 2 : version === 2 ? partPrice(key) : 0;
      check(items.has(key) && expected > 0 && cost === expected);
      (paid[id] ??= {})[key] = [version as 1 | 2, cost];
      spend += cost;
      seq++;
    }
  }
  if (shop) {
    const freeSet = new Set(shop.freeCars);
    for (const carId of carKeys(shop.paidCars)) {
      if (shop.veteranGrantV1 || freeSet.has(carId) || getCarShopEntry(carId).freeStarter) continue;
      const pair = shop.paidCars[carId]!;
      tuple(pair, 2);
      const [version, cost] = pair;
      const expected = getCarPrice(carId);
      check(version === 2 && expected > 0 && cost === expected);
      spend += cost;
      seq++;
    }
  }
  const net = base.credits + gain - uint(spend);
  return {
    scaleVersion: 2,
    base,
    walletEpoch,
    ledgerSeq: uint(seq),
    earned,
    first,
    paid,
    credits: Math.max(0, net),
    lifetimeEarned: uint(base.lifetimeEarned + gain),
    debtCr: Math.max(0, -net),
  };
}

export function mergeWallet(
  a: WalletV1,
  b: WalletV1,
  owned: ByCar<string[]>,
  choice?: Baseline,
  shop?: Profile['shop'],
  achievements?: AchievementsProfileV2
): WalletV1 {
  let base = a.base,
    walletEpoch = Math.max(a.walletEpoch, b.walletEpoch);
  if (!same(a.base, b.base)) {
    if (a.walletEpoch !== b.walletEpoch) base = a.walletEpoch > b.walletEpoch ? a.base : b.base;
    else if (a.base.id === 'starter-v2') base = b.base;
    else if (b.base.id !== 'starter-v2') {
      // No ledger exists for unrelated legacy balances. Require an explicit baseline choice.
      check(choice && (same(choice, a.base) || same(choice, b.base)), 'baseline');
      base = choice;
      walletEpoch++;
    }
  }
  const earned = { ...a.earned };
  for (const [id, next] of Object.entries(b.earned)) {
    const prev = earned[id];
    if (prev) {
      const count = next[0] - prev[0],
        delta = next[1] - prev[1];
      check(Math.sign(delta) === Math.sign(count) && Math.abs(delta) <= Math.abs(count) * MAX_SINGLE_EARN_V2);
      if (count <= 0) continue;
    }
    earned[id] = next;
  }
  const paid: WalletV1['paid'] = {};
  for (const id of ALL_CAR_IDS) {
    const merged: Record<string, [1 | 2, number]> = { ...(a.paid[id] ?? {}) };
    for (const [key, pair] of Object.entries(b.paid[id] ?? {})) {
      const existing = merged[key];
      // Deterministically prefer newer catalog 2 (lower cost) when both devices bought the same part across versions
      if (!existing || pair[0] > existing[0] || (pair[0] === existing[0] && pair[1] < existing[1])) {
        merged[key] = pair;
      }
    }
    if (Object.keys(merged).length) paid[id] = merged;
  }
  return reconcile(
    { ...a, scaleVersion: 2, base, walletEpoch, earned, paid, first: [...a.first, ...b.first] },
    owned,
    shop,
    achievements
  );
}

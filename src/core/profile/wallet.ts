import { computeSaveChecksum } from '@rgc/game-kit/core';
import { ALL_CAR_IDS, isValidCarId, type CarId } from '../../progression/VehicleVisualLoadout';
import { getPartPrice, type PurchasableSlot, pricedParts, makePartKey } from '../../progression/CurrencyManager';
import { createDefaultLoadout } from '../../progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../../progression/VehicleMechanicalLoadout';
import {
  check,
  keys,
  same,
  tuple,
  uint,
  unique,
  writerId,
  type ByCar,
  type WalletV1,
  type Baseline,
} from './schema';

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
export function baseline(credits: number, lifetimeEarned: number): Baseline {
  check(uint(credits) <= uint(lifetimeEarned));
  const id =
    credits === 8000 && lifetimeEarned === 8000
      ? 'starter-v1'
      : 'legacy-' + computeSaveChecksum(JSON.stringify([credits, lifetimeEarned]));
  return { id, credits, lifetimeEarned, starterGrantClaimed: true };
}
export function createWallet(credits: number, lifetimeEarned: number): WalletV1 {
  return {
    base: baseline(credits, lifetimeEarned),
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

// All balances are derived. Never invent a second starter grant or charge historical parts again.
export function reconcile(w: WalletV1, owned: ByCar<string[]>): WalletV1 {
  const base = baseline(w.base.credits, w.base.lifetimeEarned);
  check(w.base.id === base.id && w.base.starterGrantClaimed === true);
  const walletEpoch = uint(w.walletEpoch);
  check(walletEpoch > 0);
  const first = unique(w.first);
  let gain = first.length * 1500,
    spend = 0,
    seq = 0;
  const earned: WalletV1['earned'] = {},
    paid: WalletV1['paid'] = {};
  for (const id of keys(w.earned)) {
    writerId(id);
    tuple(w.earned[id], 2);
    const [count, total] = w.earned[id];
    check(uint(count, 1e9) > 0 && uint(total) <= count * 43960 && total >= count);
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
      check(items.has(key) && version === 1 && cost > 0 && cost === partPrice(key));
      (paid[id] ??= {})[key] = [1, cost];
      spend += cost;
      seq++;
    }
  }
  const net = base.credits + gain - uint(spend);
  return {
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
export function mergeWallet(a: WalletV1, b: WalletV1, owned: ByCar<string[]>, choice?: Baseline): WalletV1 {
  let base = a.base,
    walletEpoch = Math.max(a.walletEpoch, b.walletEpoch);
  if (!same(a.base, b.base)) {
    if (a.walletEpoch !== b.walletEpoch) base = a.walletEpoch > b.walletEpoch ? a.base : b.base;
    else if (a.base.id === 'starter-v1') base = b.base;
    else if (b.base.id !== 'starter-v1') {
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
      check(Math.sign(delta) === Math.sign(count) && Math.abs(delta) <= Math.abs(count) * 43960);
      if (count <= 0) continue;
    }
    earned[id] = next;
  }
  const paid: WalletV1['paid'] = {};
  for (const id of ALL_CAR_IDS) paid[id] = { ...a.paid[id], ...b.paid[id] };
  return reconcile({ ...a, base, walletEpoch, earned, paid, first: [...a.first, ...b.first] }, owned);
}

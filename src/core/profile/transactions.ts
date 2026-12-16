import { ECONOMY_STORAGE_KEY, FIRST_CONQUER_BONUS_CR, type EconomyStoreV1 } from '../../progression/CurrencyManager';
import { COSMETIC_STORAGE_KEY_V2 } from '../../progression/CosmeticManager';
import { PERFORMANCE_STORAGE_KEY } from '../../progression/PerformanceManager';
import { MASTERY_STORAGE_KEY } from '../../progression/MasteryManager';
import { STORAGE_KEY_V3 } from '../../records/RecordsManager';
import { buildKey } from '../../progression/SavedBuilds';
import { ALL_CAR_IDS, createDefaultLoadout } from '../../progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../../progression/VehicleMechanicalLoadout';
import { check, same, uint, type NeonApexProfileV2 as Profile, type Stamp, type Pair, type Mastery } from './schema';
import { totalMastery } from './portable';
import { normalizeProfile, packPair, buildName, deletionKey, unpackPair } from './profile';
import { MAX_SINGLE_EARN_V2, partPrice, reconcile } from './wallet';
import { compactRecords } from './records';
import { compactMastery } from './migration';

export function applyWrites(current: Profile, writes: ReadonlyMap<string, string>, writer: string, now: number) {
  const p: Profile = JSON.parse(JSON.stringify(current));
  const parse = (key: string) => JSON.parse(writes.get(key) ?? 'null');
  if (writes.has(STORAGE_KEY_V3)) Object.assign(p, compactRecords(parse(STORAGE_KEY_V3)));
  if (writes.has(MASTERY_STORAGE_KEY)) {
    const next = compactMastery(parse(MASTERY_STORAGE_KEY));
    for (const id of ALL_CAR_IDS) {
      const m = next[id];
      if (!m) continue;
      const prior = totalMastery(current, id);
      const change = m.map((n, i) => uint(n - (prior?.[i] ?? 0)));
      if (!change.some(Boolean)) continue;
      const writers = p.masteryDelta[id] ??= {};
      writers[writer] = change.map((n, i) => n + (writers[writer]?.[i] ?? 0)) as Mastery;
    }
  }
  const data: EconomyStoreV1 | null = parse(ECONOMY_STORAGE_KEY);
  if (data) {
    const w = p.wallet;
    const earned = data.lifetimeEarned - w.lifetimeEarned;
    if (earned) {
      const first = Object.keys(p.entries).find((k) => p.entries[k][4][0] && !current.entries[k]?.[4][0]);
      if (first) w.first.push(first);
      const [seq, total] = w.earned[writer] ?? [0, 0];
      const delta = earned - (first ? FIRST_CONQUER_BONUS_CR : 0);
      check(delta > 0 && earned <= MAX_SINGLE_EARN_V2);
      w.earned[writer] = [seq + 1, total + delta];
    }
    let charge = 0;
    for (const id of ALL_CAR_IDS) {
      const owned = new Set(p.ownedByCar[id]);
      for (const key of data.ownedByCar[id] ?? []) {
        if (owned.has(key)) continue;
        const price = partPrice(key);
        check(!w.debtCr && price > 0);
        (w.paid[id] ??= {})[key] = [2, price];
        charge += price;
        owned.add(key);
      }
      if (owned.size) p.ownedByCar[id] = [...owned];
    }
    check(data.credits === w.credits + earned - charge && data.credits >= 0);
    p.wallet = reconcile(w, p.ownedByCar, p.shop, p.achievements);
  }
  const cosmetics = parse(COSMETIC_STORAGE_KEY_V2),
    perf = parse(PERFORMANCE_STORAGE_KEY);
  if (cosmetics) p.unlocked = [...p.unlocked, ...cosmetics.unlocked];
  for (const id of ALL_CAR_IDS) {
    const setup = p.setups[id];
    const rows = p.builds[id] ?? [];
    const prior = [...rows, ...Object.values(p.deleted[id] ?? {}), ...(setup ? [setup] : [])];
    const stamp: Stamp = {
      writer,
      seq: 1 + Math.max(0, ...prior.map((r) => r.seq)),
      updatedAtMs: Math.max(now, ...prior.map((r) => r.updatedAtMs + 1)),
    };
    if (cosmetics || perf) {
      const old = setup
        ? unpackPair(id, setup)
        : { visual: createDefaultLoadout(), mech: createDefaultMechanicalLoadout() };
      const pair = packPair(id, cosmetics?.byCar[id] ?? old.visual, perf?.byCar[id] ?? old.mech);
      if (!same(pair, packPair(id, old.visual, old.mech))) p.setups[id] = { ...stamp, ...pair };
    }
    if (writes.has(buildKey(id))) {
      const next: (Pair & { name: string })[] = parse(buildKey(id));
      const names = new Set(next.map((b) => buildName(b.name)));
      check(names.size === next.length);
      for (const b of rows) if (!names.has(b.name)) (p.deleted[id] ??= {})[deletionKey(b.name)] = stamp;
      p.builds[id] = next.map((b) => {
        const old = rows.find((r) => r.name === buildName(b.name));
        return old && old.tune === b.tune && old.livery === b.livery ? old : { ...b, ...stamp };
      });
    }
  }
  return normalizeProfile(p);
}

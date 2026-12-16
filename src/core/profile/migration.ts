import {
  ALL_CAR_IDS,
  createDefaultLoadout,
  sanitizeLoadout,
  type CosmeticStoreV2,
} from '../../progression/VehicleVisualLoadout';
import {
  createDefaultMechanicalLoadout,
  sanitizeMechanicalLoadout,
  type VehicleMechanicalLoadout,
} from '../../progression/VehicleMechanicalLoadout';
import {
  COSMETIC_PACKS,
  COSMETIC_STORAGE_KEY_V1 as C1,
  COSMETIC_STORAGE_KEY_V2 as C2,
} from '../../progression/CosmeticManager';
import {
  ECONOMY_STORAGE_KEY as ECON,
  makePartKey,
  pricedParts,
  type EconomyStoreV1,
} from '../../progression/CurrencyManager';
import { PERFORMANCE_STORAGE_KEY as PERF } from '../../progression/PerformanceManager';
import { MASTERY_STORAGE_KEY as XP, type CarMasteryRecord } from '../../progression/MasteryManager';
import { buildKey, readBuilds } from '../../progression/SavedBuilds';
import {
  RecordsManagerImpl,
  STORAGE_KEY_V1 as R1,
  STORAGE_KEY_V2 as R2,
  STORAGE_KEY_V3 as R3,
  type StorageLike,
} from '../../records/RecordsManager';
import { check, legacyStamp, uint, type ByCar, type NeonApexProfileV2 as Profile } from './schema';
import { emptyShop, totalMastery } from './portable';
import { createWallet } from './wallet';
import { compactRecords, mergeRecords, projectRecords } from './records';
import { normalizeProfile, packPair, unpackPair } from './profile';

export const legacyKeys = [
  ECON,
  C2,
  PERF,
  ...ALL_CAR_IDS.map(buildKey),
  R3,
  XP,
  C1,
  R1,
  R2,
  'neon_apex_settings_v2',
];
export type Reader = Pick<StorageLike, 'getItem'>;
export function compactMastery(raw: Record<string, CarMasteryRecord>) {
  const result: Profile['mastery'] = {};
  for (const id of ALL_CAR_IDS) {
    const m = raw[id];
    if (m)
      result[id] = [
        m.xp,
        Math.max(m.racesCompleted, m.wins),
        m.wins,
        Math.round(m.totalKm * 10),
        m.totalDriftMeters,
      ];
  }
  return result;
}
export function migrateLegacyToProfile(storage: Reader): Profile {
  const source = new Map(legacyKeys.map((k) => [k, storage.getItem(k)]));
  const memory: StorageLike = { getItem: (k) => source.get(k) ?? null, setItem: (k, v) => source.set(k, v) };
  const parse = (k: string) => JSON.parse(source.get(k) ?? 'null');
  // Read the settings key only for inventory. Its owner handles v2 -> v3 locally.
  // Project each pending generation independently: an interrupted v3 upgrade may
  // already contain the same route as v2 but lack its faster lap or stock view.
  const v3 = parse(R3),
    old = parse(R2);
  if (v3) check(v3.schemaVersion === 3 && v3.entries);
  const stores = [R3];
  if (!v3?.migratedFromV2 && old) {
    check(old.schemaVersion === 2 && old.entries);
    stores.push(R2);
  }
  if (!v3?.migratedFromV1 && (!old?.migratedFromV1 || v3?.migratedFromV2) && source.get(R1)) stores.push(R1);
  const records = mergeRecords(
    ...stores.map((key) => {
      const manager = new RecordsManagerImpl({
        getItem: (k) => (k === key ? memory.getItem(k) : null),
        setItem: () => {},
      });
      return compactRecords(manager.getStoreSnapshot());
    })
  );
  const mastery = compactMastery(parse(XP) ?? {});
  const economy: Partial<EconomyStoreV1> = parse(ECON) ?? {};
  const v1 = parse(C1),
    v2: Partial<CosmeticStoreV2> = parse(C2) ?? {},
    perf = parse(PERF);
  check(
    (!source.get(ECON) || economy.schemaVersion === 1) &&
      (!source.get(C2) || v2.schemaVersion === 2) &&
      (!perf || perf.schemaVersion === 1)
  );
  const unlocked = COSMETIC_PACKS.map((p) => p.id).filter(
    (id) => id === 'stock' || v1?.unlocked?.includes(id) || v2.unlocked?.includes(id)
  );
  const pack = unlocked.includes(v1?.equippedId) ? v1.equippedId : 'stock';
  const existing = legacyKeys.some(key => source.get(key) != null);
  const km = Object.values(mastery).reduce((sum, m) => sum + m[3] / 10, 0);
  const conquered = Object.values(records.entries).filter((r) => r[0] === 1 || r[1] === 'gold').length;
  const wallet = existing
    ? (() => {
        const grant = economy.starterGrantClaimed ? 0 : Math.min(50000, Math.round(8000 + km * 120 + conquered * 1500));
        const credits = uint(economy.credits ?? 0) + grant;
        return createWallet(credits, Math.max(credits, uint(economy.lifetimeEarned ?? 0) + grant), 1);
      })()
    : createWallet(80000, 80000, 2);
  const p: Profile = {
    schemaVersion: 2,
    prefs: {}, favorites: {}, masteryDelta: {}, shop: emptyShop(),
    wallet,
    unlocked,
    ownedByCar: {},
    setups: {},
    builds: {},
    deleted: {},
    mastery,
    ...records,
  };
  for (const id of ALL_CAR_IDS) {
    const visual = sanitizeLoadout(v2.byCar?.[id] ?? createDefaultLoadout(pack), new Set(unlocked));
    const mech = sanitizeMechanicalLoadout(perf?.byCar?.[id], visual);
    const owned = new Set(economy.ownedByCar?.[id]);
    // Only trusted, already-equipped legacy hardware is grandfathered. Saved recipes are not purchases.
    for (const part of pricedParts(visual, mech)) if (part.price) owned.add(makePartKey(part.slot, part.value));
    if (owned.size) p.ownedByCar[id] = [...owned];
    if (v2.byCar?.[id] || perf?.byCar?.[id] || pack !== 'stock')
      p.setups[id] = { ...legacyStamp, ...packPair(id, visual, mech) };
    const rows = readBuilds(id, memory);
    if (rows.length)
      p.builds[id] = rows.map((b) => ({ name: b.name, ...legacyStamp, ...packPair(id, b.visual, b.mech) }));
  }
  return normalizeProfile(existing ? { ...p, schemaVersion: 1 } : p);
}

/** Read model only. These JSON strings never go back to the legacy keys. */
export function project(p: Profile): Map<string, string> {
  const rows = new Map<string, string>();
  const byCar = {} as CosmeticStoreV2['byCar'];
  const mechanical: ByCar<VehicleMechanicalLoadout> = {};
  const xp: ByCar<CarMasteryRecord> = {};
  for (const id of ALL_CAR_IDS) {
    const pair = p.setups[id];
    const setup = pair && unpackPair(id, pair);
    byCar[id] = setup?.visual ?? createDefaultLoadout();
    mechanical[id] = setup?.mech ?? createDefaultMechanicalLoadout();
    rows.set(
      buildKey(id),
      JSON.stringify((p.builds[id] ?? []).map(({ name, livery, tune }) => ({ name, livery, tune })))
    );
    const m = totalMastery(p, id);
    if (m)
      xp[id] = {
        carId: id,
        xp: m[0],
        racesCompleted: m[1],
        wins: m[2],
        totalKm: m[3] / 10,
        totalDriftMeters: m[4],
      };
  }
  rows.set(
    ECON,
    JSON.stringify({
      schemaVersion: 1,
      credits: p.wallet.credits,
      lifetimeEarned: p.wallet.lifetimeEarned,
      starterGrantClaimed: true,
      ownedByCar: p.ownedByCar,
    })
  );
  rows.set(C2, JSON.stringify({ schemaVersion: 2, unlocked: p.unlocked, byCar }));
  rows.set(PERF, JSON.stringify({ schemaVersion: 1, byCar: mechanical }));
  rows.set(R3, JSON.stringify(projectRecords(p)));
  rows.set(XP, JSON.stringify(xp));
  return rows;
}

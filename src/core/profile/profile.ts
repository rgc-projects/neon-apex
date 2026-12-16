import { ALL_CAR_IDS, type CarId, type VehicleVisualLoadout } from '../../progression/VehicleVisualLoadout';
import { type VehicleMechanicalLoadout } from '../../progression/VehicleMechanicalLoadout';
import { makePartKey, pricedParts } from '../../progression/CurrencyManager';
import { COSMETIC_PACKS } from '../../progression/CosmeticManager';
import { computeMasteryLevel } from '../../progression/MasteryManager';
import { BUILD_LIMIT, cleanBuildName } from '../../progression/SavedBuilds';
import {
  decodeLiveryShareCode,
  decodeTuneShareCode,
  encodeLiveryShareCode,
  encodeTuneShareCode,
} from '../../progression/ShareCodeCodec';
import { LICENSE_ROUTE, SECTOR_ROUTE_IDS } from '../../race/RaceRoute';
import {
  check,
  compare,
  keys,
  maxTime,
  tuple,
  uint,
  unique,
  writerId,
  type Baseline,
  type Mastery,
  type NamedBuild,
  type NeonApexProfileV1,
  type NeonApexProfileV2 as Profile,
  type Pair,
  type Stamp,
} from './schema';
import { carKeys, mergeWallet, partPrice, reconcile, upgradeWalletV1ToV2 } from './wallet';
import { mergeRecords } from './records';
import { emptyShop, joinPortable, totalMastery } from './portable';

export function packPair(id: CarId, visual: VehicleVisualLoadout, mech: VehicleMechanicalLoadout) {
  return { livery: encodeLiveryShareCode(id, visual), tune: encodeTuneShareCode(id, visual, mech) };
}
export function unpackPair(id: CarId, pair: Pair) {
  const v = decodeLiveryShareCode(pair.livery),
    m = decodeTuneShareCode(pair.tune);
  check(v.ok && m.ok && v.carId === id && m.carId === id);
  return { visual: { ...v.loadout, ...m.aero }, mech: m.mech };
}
function cleanStamp(s: Stamp): Stamp {
  return { updatedAtMs: uint(s.updatedAtMs, maxTime), writer: writerId(s.writer), seq: uint(s.seq) };
}
function order(a: Stamp, b: Stamp) {
  return a.updatedAtMs - b.updatedAtMs || a.seq - b.seq || compare(a.writer, b.writer);
}
function newer<T extends Stamp>(a: T | undefined, b: T): T {
  if (!a) return b;
  return (order(a, b) || compare(JSON.stringify(a), JSON.stringify(b))) >= 0 ? a : b;
}
export function buildName(name: string) {
  return cleanBuildName(name).normalize('NFC');
}
// An injective name key avoids hash collisions and prototype keys, including for Unicode names.
export function deletionKey(name: string) {
  return ':' + buildName(name);
}
function joinCars(p: Profile, ...sources: Profile[]) {
  for (const s of sources) {
    for (const map of [s.builds, s.deleted, s.setups, s.ownedByCar, s.mastery]) carKeys(map);
  }
  for (const id of ALL_CAR_IDS) {
    const tombstones: Record<string, Stamp> = {};
    const rows = new Map<string, NamedBuild>();
    for (const s of sources) {
      const setup = s.setups[id];
      if (setup) {
        const { visual, mech } = unpackPair(id, setup);
        check(s.unlocked.includes(visual.packId));
        const owned = new Set(s.ownedByCar[id]);
        for (const part of pricedParts(visual, mech)) {
          check(!part.price || owned.has(makePartKey(part.slot, part.value)));
        }
        p.setups[id] = newer(p.setups[id], { ...cleanStamp(setup), ...packPair(id, visual, mech) });
      }
      const deleted = s.deleted[id] ?? {};
      for (const k of keys(deleted)) {
        check(k.length > 1 && deletionKey(k.slice(1)) === k);
        tombstones[k] = newer(tombstones[k], cleanStamp(deleted[k]));
      }
      const builds = s.builds[id] ?? [];
      check(Array.isArray(builds) && builds.length <= BUILD_LIMIT);
      for (const row of builds) {
        const name = buildName(row.name);
        check(name);
        const { visual, mech } = unpackPair(id, row);
        rows.set(name, newer(rows.get(name), { name, ...cleanStamp(row), ...packPair(id, visual, mech) }));
      }
      const m = s.mastery[id];
      if (m) {
        tuple(m, 5);
        m.forEach((n) => uint(n));
        check(m[2] <= m[1]);
        p.mastery[id] = m.map((n, i) => Math.max(n, p.mastery[id]?.[i] ?? 0)) as Mastery;
      }
    }
    const active = [...rows.values()]
      .filter((b) => {
        const removed = tombstones[deletionKey(b.name)];
        return !removed || order(removed, b) < 0;
      })
      .sort((a, b) => order(b, a) || compare(a.name, b.name));
    for (const row of active.slice(BUILD_LIMIT)) tombstones[deletionKey(row.name)] = cleanStamp(row);
    if (active.length) p.builds[id] = active.slice(0, BUILD_LIMIT);
    if (keys(tombstones).length)
      p.deleted[id] = Object.fromEntries(keys(tombstones).map((k) => [k, tombstones[k]]));
  }
}
function unlock(p: Profile) {
  const set = new Set(p.unlocked);
  for (const id of set) check(COSMETIC_PACKS.some((pack) => pack.id === id));
  const has = (routeId: string, mode: 'license' | 'time-trial') =>
    Object.keys(p.entries).some(
      (k) =>
        k.includes(':' + routeId + ':forward:' + mode + ':') &&
        (mode === 'license' ? !!p.entries[k][1] : p.entries[k][1] === 'gold')
    );
  const golds = SECTOR_ROUTE_IDS.filter((id) => has(id, 'time-trial')).length;
  const level = Math.max(...ALL_CAR_IDS.map(id => computeMasteryLevel(totalMastery(p, id)?.[0] ?? 0).level));
  if (has(LICENSE_ROUTE.id, 'license')) set.add('silver-frost');
  if (golds >= 2) set.add('solar-gold');
  if (golds >= 4) set.add('cyber-amethyst');
  if (level >= 2) set.add('emerald-carbon');
  if (level >= 4 || golds >= 6) set.add('obsidian-rose');
  p.unlocked = [...set].sort();
}
function combine(a: Profile, b?: Profile, choice?: Baseline): Profile {
  const sources = b ? [a, b] : [a];
  const ownedByCar: Profile['ownedByCar'] = {};
  for (const id of ALL_CAR_IDS) {
    const items = unique(sources.flatMap((s) => unique(s.ownedByCar[id] ?? [])));
    if (items.length) {
      items.forEach(partPrice);
      ownedByCar[id] = items;
    }
  }
  const portable = joinPortable(sources);
  const wallet = b
    ? mergeWallet(a.wallet, b.wallet, ownedByCar, choice, portable.shop, portable.achievements)
    : reconcile(a.wallet, ownedByCar, portable.shop, portable.achievements);
  const p: Profile = {
    schemaVersion: 2,
    ...portable,
    wallet,
    ownedByCar,
    unlocked: unique(['stock', ...sources.flatMap((s) => unique(s.unlocked))]),
    setups: {},
    builds: {},
    deleted: {},
    ...mergeRecords(...sources),
    mastery: {},
  };
  for (const k of wallet.first) check(Object.hasOwn(p.entries, k) && p.entries[k][4][0]);
  joinCars(p, ...sources);
  unlock(p);
  return p;
}
/** Reject unknown versions and invalid entitlements instead of turning them into a fresh save. */
export function normalizeProfile(raw: unknown): Profile {
  const p = raw as Profile | NeonApexProfileV1;
  check(p && typeof p === 'object');
  check(p.schemaVersion === 1 || p.schemaVersion === 2, 'version');
  const candidate: Profile = p.schemaVersion === 2 ? p : {
    ...p, schemaVersion: 2, prefs: {}, favorites: {}, masteryDelta: {}, shop: emptyShop(),
  };
  const isLegacyScale = (candidate.wallet?.scaleVersion ?? 1) !== 2;
  if (isLegacyScale) {
    const ownedByCar: Profile['ownedByCar'] = {};
    for (const id of ALL_CAR_IDS) {
      const items = unique(candidate.ownedByCar?.[id] ?? []);
      if (items.length) {
        items.forEach(partPrice);
        ownedByCar[id] = items;
      }
    }
    const upgradedWallet = upgradeWalletV1ToV2(candidate.wallet, ownedByCar);
    const clean = combine({ ...candidate, wallet: upgradedWallet });
    if (!isFreshEmpty(clean) && !clean.shop.veteranGrantV1) {
      clean.shop = emptyShop(true);
      clean.wallet = reconcile(clean.wallet, clean.ownedByCar, clean.shop, clean.achievements);
    }
    return clean;
  }
  const clean = combine(candidate);
  if (p.schemaVersion === 1 && !isFreshEmpty(clean) && !clean.shop.veteranGrantV1) {
    clean.shop = emptyShop(true);
    clean.wallet = reconcile(clean.wallet, clean.ownedByCar, clean.shop, clean.achievements);
  }
  for (const k of ['credits', 'debtCr', 'lifetimeEarned', 'ledgerSeq'] as const)
    check(p.wallet[k] === clean.wallet[k]);
  return clean;
}
export function mergeProfiles(local: Profile | NeonApexProfileV1, remote: Profile | NeonApexProfileV1, choice?: Baseline) {
  return combine(normalizeProfile(local), normalizeProfile(remote), choice);
}
export function isFreshEmpty(p: Profile) {
  return (
    (p.wallet.base.id === 'starter-v2' || p.wallet.base.id === 'starter-v1') &&
    !p.wallet.ledgerSeq &&
    !p.wallet.first.length &&
    p.unlocked.length === 1 &&
    !p.shop.veteranGrantV1 && !p.shop.freeCars.length &&
    !p.hudLayouts?.active && !p.hudLayouts?.slots &&
    !p.achievements?.unlocked.length &&
    [p.ownedByCar, p.entries, p.trophies, p.routeTrophies, p.mastery, p.setups, p.builds, p.deleted,
      p.prefs, p.favorites, p.masteryDelta, p.shop.paidCars].every(
      (o) => !keys(o).length
    )
  );
}

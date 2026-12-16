import {
  betterMedal,
  makeRecordKey,
  rankToTrophy,
  CURRENT_RULESET,
  type PersonalBests,
  type RecordsStoreV3,
  type RunSnapshot,
  type TrophyTier,
} from '../../records/RecordsManager';
import { getAllRoutes } from '../../race/RaceRoute';
import { isValidCarId } from '../../progression/VehicleVisualLoadout';
import {
  check,
  compare,
  keys,
  maxTime,
  tuple,
  uint,
  type Best,
  type RaceBest,
  type NeonApexProfileV1,
  type Result,
  type Trophy,
  type View,
} from './schema';

type Records = Pick<NeonApexProfileV1, 'entries' | 'trophies' | 'routeTrophies'>;
const routes = getAllRoutes();
const raceRoutes = new Set(routes.filter((r) => r.mode === 'race').map((r) => r.id));
const tracks = new Set(routes.map((r) => r.trackId));
const partsByKey = new Map(
  routes.flatMap(({ trackId, id: routeId, direction, mode }) =>
    Array.from({ length: mode === 'race' ? 99 : 1 }, (_, i) => {
      const parts = { trackId, routeId, direction, mode, laps: i + 1, rulesetVersion: CURRENT_RULESET };
      return [makeRecordKey(parts), parts] as const;
    })
  )
);

function pack(s: RunSnapshot): Best {
  check(s.carId === 'legacy' || isValidCarId(s.carId));
  return [s.timeSec, s.runId, s.carId, s.tuningId, s.steeringAssist, s.assistMask, s.updatedAt];
}
function packView(v: PersonalBests): View {
  return [v.bestRace && [...pack(v.bestRace), [...v.bestRace.checkpointTimes]], v.bestLap && pack(v.bestLap)];
}
export function compactRecords(raw: RecordsStoreV3): Records {
  const entries: Records['entries'] = {},
    trophies: Records['trophies'] = {};
  for (const r of Object.values(raw.entries)) {
    entries[makeRecordKey(r)] = [
      r.bestRank,
      r.medal,
      r.topSpeedKmh,
      r.racesCompleted,
      packView(r.overall),
      packView(r.stock),
    ];
  }
  for (const [id, t] of Object.entries(raw.trophies))
    trophies[id] = [t.bestRank, t.racesCompleted, t.bestLapTime, t.topSpeedKmh];
  return { entries, trophies, routeTrophies: { ...raw.routeTrophies } as Records['routeTrophies'] };
}
function unpack([timeSec, runId, carId, tuningId, steeringAssist, assistMask, updatedAt]: Best | RaceBest) {
  return { timeSec, runId, carId, tuningId, steeringAssist, assistMask, updatedAt };
}
function unpackView([race, lap]: View): PersonalBests {
  return { bestRace: race && { ...unpack(race), checkpointTimes: [...race[7]] }, bestLap: lap && unpack(lap) };
}
export function projectRecords(p: Records): RecordsStoreV3 {
  const store: RecordsStoreV3 = {
    schemaVersion: 3,
    migratedFromV1: true,
    migratedFromV2: true,
    entries: {},
    trophies: {},
    routeTrophies: { ...p.routeTrophies },
  };
  for (const [key, [bestRank, medal, topSpeedKmh, racesCompleted, overall, stock]] of Object.entries(p.entries)) {
    store.entries[key] = {
      schemaVersion: 3,
      ...partsByKey.get(key)!,
      bestRank,
      medal,
      topSpeedKmh,
      racesCompleted,
      overall: unpackView(overall),
      stock: unpackView(stock),
      bestLapTime: overall[1]?.[0] ?? null,
      bestRaceTime: overall[0]?.[0] ?? null,
      bestCheckpointTimes: [...(overall[0]?.[7] ?? [])],
    };
  }
  for (const [key, [bestRank, racesCompleted, bestLapTime, topSpeedKmh]] of Object.entries(p.trophies)) {
    store.trophies[key] = { bestRank, racesCompleted, bestLapTime, topSpeedKmh };
  }
  return store;
}
function faster<T extends Best | RaceBest>(a: T | null, b: T | null): T | null {
  if (!a || !b) return a ?? b;
  const d = a[0] - b[0] || compare(a[1], b[1]) || compare(JSON.stringify(a), JSON.stringify(b));
  return d <= 0 ? a : b;
}
function joinView(a: View, b: View): View {
  return [faster(a[0], b[0]), faster(a[1], b[1])];
}
function min(a: number | null, b: number | null) {
  return a === null || b === null ? (a ?? b) : Math.min(a, b);
}
function medal(t: TrophyTier) {
  check(t === null || t === 'gold' || t === 'silver' || t === 'bronze');
}
function time(t: number) {
  check(Number.isFinite(t) && t > 3);
}
function validate(v: View, stock: boolean, solo: boolean) {
  tuple(v, 2);
  check(!solo || v[1] === null);
  v.forEach((s, i) => {
    if (s === null) return;
    tuple(s, i ? 7 : 8);
    time(s[0]);
    for (const str of [s[1], s[3], s[4]]) check(typeof str === 'string' && /^[a-zA-Z0-9_:.-]{1,256}$/.test(str));
    check(s[2] === 'legacy' || isValidCarId(s[2]));
    if (stock) check(s[3] === 'stock');
    if (s[5] !== null) uint(s[5], 15);
    if (s[6] !== null) uint(s[6], maxTime);
  });
  if (v[0])
    check(Array.isArray(v[0][7]) && v[0][7].length <= 4096 && v[0][7].every((n) => Number.isFinite(n) && n > 0));
}
function joinTrophy(a: Trophy, b: Trophy): Trophy {
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1]), min(a[2], b[2]), Math.max(a[3], b[3])];
}
export function mergeRecords(...sources: Records[]): Records {
  const entries: Records['entries'] = {},
    trophies: Records['trophies'] = {},
    routeTrophies: Records['routeTrophies'] = {};
  function award(id: string, t: TrophyTier) {
    if (t) routeTrophies[id] = betterMedal(routeTrophies[id] ?? null, t)!;
  }
  for (const source of sources) {
    for (const id of keys(source.routeTrophies)) {
      const t = source.routeTrophies[id];
      check(raceRoutes.has(id) && t);
      medal(t);
      award(id, t);
    }
    for (const id of keys(source.trophies)) {
      check(tracks.has(id));
      const t = source.trophies[id];
      tuple(t, 4);
      check(uint(t[0], 6) > 0);
      uint(t[1]);
      if (t[2] !== null) time(t[2]);
      uint(t[3]);
      trophies[id] = joinTrophy(trophies[id] ?? t, t);
      award(id + ':forward', rankToTrophy(t[0]));
    }
    for (const key of keys(source.entries)) {
      const parts = partsByKey.get(key);
      check(parts);
      const b = source.entries[key];
      tuple(b, 6);
      const solo = parts.mode !== 'race';
      if (b[0] !== null) check(!solo && uint(b[0], 6) > 0);
      medal(b[1]);
      uint(b[2]);
      uint(b[3]);
      validate(b[4], false, solo);
      validate(b[5], true, solo);
      const a = entries[key] ?? b;
      const stock = joinView(a[5], b[5]);
      const row: Result = [
        min(a[0], b[0]),
        betterMedal(a[1], b[1]),
        Math.max(a[2], b[2]),
        Math.max(a[3], b[3]),
        joinView(joinView(a[4], b[4]), stock),
        stock,
      ];
      entries[key] = row;
      if (row[0] !== null) {
        award(parts.routeId, rankToTrophy(row[0]));
        if (parts.direction === 'forward') {
          const t: Trophy = [row[0], row[3], row[4][1]?.[0] ?? null, row[2]];
          trophies[parts.trackId] = joinTrophy(trophies[parts.trackId] ?? t, t);
        }
      }
    }
  }
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(keys(o).map((k) => [k, o[k]]));
  return { entries: sorted(entries), trophies: sorted(trophies), routeTrophies: sorted(routeTrophies) };
}

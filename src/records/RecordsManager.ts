import { MedalTier, RaceMode, RulesetVersion, TrackDirection } from '../types';

export type TrophyTier = 'gold' | 'silver' | 'bronze' | null;
export type RecordView = 'overall' | 'stock';

/** Legacy v1 per-track record shape (preserved read-only for lossless migration & fallback) */
export interface TrackRecord {
  bestLapTime: number | null;
  bestRaceTime: number | null;
  bestRank: number;
  topSpeedKmh: number;
  racesCompleted: number;
  bestLapsCount: number;
}

export interface RecordKeyParts {
  trackId: string;
  routeId: string;
  direction: TrackDirection;
  mode: RaceMode;
  laps: number;
  rulesetVersion?: RulesetVersion;
}

/** Legacy v2 structured entry (preserved for lossless v2 -> v3 migration) */
export interface RouteRecordV2 {
  schemaVersion: 2;
  rulesetVersion: RulesetVersion;
  trackId: string;
  routeId: string;
  direction: TrackDirection;
  mode: RaceMode;
  laps: number;
  bestLapTime: number | null;
  bestRaceTime: number | null;
  bestRank: number | null;
  medal: MedalTier;
  topSpeedKmh: number;
  racesCompleted: number;
  bestCheckpointTimes: number[];
  carId: string | 'legacy';
  assistProfile: string | 'legacy';
  speedAssist: boolean | 'legacy';
  tuningId: string;
  updatedAt: number;
  legacySource?: boolean;
}

export interface RunSnapshot {
  runId: string;
  timeSec: number;
  carId: string | 'legacy';
  tuningId: string | 'legacy';
  steeringAssist: string | 'legacy';
  assistMask: number | null;
  updatedAt: number | null;
}

export interface PersonalBests {
  bestRace: (RunSnapshot & { checkpointTimes: readonly number[] }) | null;
  bestLap: RunSnapshot | null;
}

/** Records v3 entry: independent bestRace & bestLap snapshots across overall & stock views */
export interface RouteRecordV3 {
  schemaVersion: 3;
  rulesetVersion: RulesetVersion;
  trackId: string;
  routeId: string;
  direction: TrackDirection;
  mode: RaceMode;
  laps: number;
  bestRank: number | null;
  medal: MedalTier;
  topSpeedKmh: number;
  racesCompleted: number;
  overall: PersonalBests;
  stock: PersonalBests;
  /** Mirrored convenience getters derived from `overall` for UI/HUD callers */
  bestLapTime: number | null;
  bestRaceTime: number | null;
  bestCheckpointTimes: number[];
}

export interface TrackTrophySummary {
  bestRank: number; // 1..6 (only from multi-car race mode or migrated v1 trophy)
  racesCompleted: number;
  bestLapTime: number | null;
  topSpeedKmh: number;
}

export interface RecordsStoreV2 {
  schemaVersion: 2;
  migratedFromV1: boolean;
  entries: Record<string, RouteRecordV2>;
  trophies: Record<string, TrackTrophySummary>;
  routeTrophies: Record<string, TrophyTier>;
}

export interface RecordsStoreV3 {
  schemaVersion: 3;
  migratedFromV1: boolean;
  migratedFromV2: boolean;
  entries: Record<string, RouteRecordV3>;
  /** Trophy summary keyed by trackId (forward classic races + migrated v1 trophies, isolated from solo time trials) */
  trophies: Record<string, TrackTrophySummary>;
  /** Trophy summary keyed by routeId (supports reverse circuits too) */
  routeTrophies: Record<string, TrophyTier>;
}

export interface RecordSubmissionResult {
  runId: string;
  isNewBestLap: boolean;
  isNewBestRace: boolean;
  isNewBestLapOverall: boolean;
  isNewBestRaceOverall: boolean;
  isNewBestLapStock: boolean;
  isNewBestRaceStock: boolean;
  isNewBestRank: boolean;
  isNewMedal: boolean;
  previousBestLap: number | null;
  previousBestRace: number | null;
  trophy: TrophyTier;
  medal: MedalTier;
}

export interface SubmitRouteParams {
  trackId: string;
  routeId?: string;
  direction?: TrackDirection;
  mode?: RaceMode;
  laps: number;
  rulesetVersion?: RulesetVersion;
  rank: number;
  totalTime: number;
  bestLapTime: number | null;
  topSpeedKmh: number;
  medal?: MedalTier;
  checkpointTimes?: number[];
  carId?: string;
  assistProfile?: string;
  speedAssist?: boolean;
  assistMask?: number | null;
  tuningId?: string;
  isStock?: boolean;
  runId?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  setMany?(writes: {key:string; value:string}[]): void;
  defer?(callback: () => void): void;
}

export const STORAGE_KEY_V1 = 'neon_apex_records_v1';
export const STORAGE_KEY_V2 = 'neon_apex_records_v2';
export const STORAGE_KEY_V3 = 'neon_apex_records_v3';
export const CURRENT_RULESET: RulesetVersion = 'classic-v1';

const IMPROVEMENT_EPSILON_SEC = 0.005;

export function computeAssistMask(opts: {
  speedAssist?: boolean;
  allowDriftNitro?: boolean;
  enableStraightOverdrive?: boolean;
  enableHyperNitro?: boolean;
}): number {
  return (
    (opts.speedAssist ? 1 : 0) |
    (opts.allowDriftNitro ? 2 : 0) |
    (opts.enableStraightOverdrive ? 4 : 0) |
    (opts.enableHyperNitro ? 8 : 0)
  );
}

export function rankToTrophy(rank: number): TrophyTier {
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  return null;
}

export function trophyIcon(tier: TrophyTier | MedalTier): string {
  if (tier === 'gold') return '🥇';
  if (tier === 'silver') return '🥈';
  if (tier === 'bronze') return '🥉';
  return '';
}

export function medalScore(tier: MedalTier | TrophyTier): number {
  if (tier === 'gold') return 3;
  if (tier === 'silver') return 2;
  if (tier === 'bronze') return 1;
  return 0;
}

export function betterMedal(a: MedalTier, b: MedalTier): MedalTier {
  return medalScore(b) > medalScore(a) ? b : a;
}

export function defaultRouteId(trackId: string, direction: TrackDirection = 'forward'): string {
  return `${trackId}:${direction}`;
}

export function makeRecordKey(parts: RecordKeyParts): string {
  const ruleset = parts.rulesetVersion ?? CURRENT_RULESET;
  const laps = Math.max(1, Math.round(parts.laps));
  return `${parts.trackId}:${parts.routeId}:${parts.direction}:${parts.mode}:${laps}:${ruleset}`;
}

function emptyV2Store(): RecordsStoreV2 {
  return {
    schemaVersion: 2,
    migratedFromV1: false,
    entries: {},
    trophies: {},
    routeTrophies: {},
  };
}

function emptyV3Store(): RecordsStoreV3 {
  return {
    schemaVersion: 3,
    migratedFromV1: false,
    migratedFromV2: false,
    entries: {},
    trophies: {},
    routeTrophies: {},
  };
}

function emptyPersonalBests(): PersonalBests {
  return {
    bestRace: null,
    bestLap: null,
  };
}

function parseFinitePositive(val: unknown, min = 0): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val > min ? val : null;
}

function makeRunId(): string {
  return `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function syncMirroredFields(entry: RouteRecordV3): RouteRecordV3 {
  entry.bestRaceTime = entry.overall.bestRace?.timeSec ?? null;
  entry.bestLapTime = entry.overall.bestLap?.timeSec ?? null;
  entry.bestCheckpointTimes = entry.overall.bestRace
    ? Array.from(entry.overall.bestRace.checkpointTimes)
    : [];
  return entry;
}

/**
 * Pure, idempotent lossless migration from v1 (`neon_apex_records_v1`) into a v2 store.
 */
export function mergeLegacyV1IntoStore(
  store: RecordsStoreV2,
  legacyRaw: Record<string, Partial<TrackRecord>> | null | undefined
): RecordsStoreV2 {
  if (!legacyRaw || typeof legacyRaw !== 'object') {
    store.migratedFromV1 = true;
    return store;
  }

  for (const [trackId, rec] of Object.entries(legacyRaw)) {
    if (!rec || typeof rec !== 'object' || !trackId) continue;

    const bestLapTime = parseFinitePositive(rec.bestLapTime, 3);
    const bestRaceTime = parseFinitePositive(rec.bestRaceTime, 3);
    const bestRank =
      typeof rec.bestRank === 'number' && Number.isFinite(rec.bestRank) && rec.bestRank >= 1
        ? Math.round(rec.bestRank)
        : 6;
    const topSpeedKmh =
      typeof rec.topSpeedKmh === 'number' && Number.isFinite(rec.topSpeedKmh) && rec.topSpeedKmh >= 0
        ? Math.round(rec.topSpeedKmh)
        : 0;
    const racesCompleted =
      typeof rec.racesCompleted === 'number' && Number.isFinite(rec.racesCompleted) && rec.racesCompleted >= 0
        ? Math.round(rec.racesCompleted)
        : 0;
    const laps =
      typeof rec.bestLapsCount === 'number' && Number.isFinite(rec.bestLapsCount) && rec.bestLapsCount >= 1
        ? Math.round(rec.bestLapsCount)
        : 1;

    const routeId = defaultRouteId(trackId, 'forward');
    const key = makeRecordKey({
      trackId,
      routeId,
      direction: 'forward',
      mode: 'race',
      laps,
      rulesetVersion: CURRENT_RULESET,
    });

    if (!store.entries[key]) {
      store.entries[key] = {
        schemaVersion: 2,
        rulesetVersion: CURRENT_RULESET,
        trackId,
        routeId,
        direction: 'forward',
        mode: 'race',
        laps,
        bestLapTime,
        bestRaceTime,
        bestRank,
        medal: null,
        topSpeedKmh,
        racesCompleted,
        bestCheckpointTimes: [],
        carId: 'legacy',
        assistProfile: 'legacy',
        speedAssist: 'legacy',
        tuningId: 'stock',
        updatedAt: 0,
        legacySource: true,
      };
    }

    const prevTrophy = store.trophies[trackId];
    store.trophies[trackId] = {
      bestRank: prevTrophy ? Math.min(prevTrophy.bestRank, bestRank) : bestRank,
      racesCompleted: prevTrophy ? Math.max(prevTrophy.racesCompleted, racesCompleted) : racesCompleted,
      bestLapTime:
        prevTrophy?.bestLapTime != null && bestLapTime != null
          ? Math.min(prevTrophy.bestLapTime, bestLapTime)
          : (prevTrophy?.bestLapTime ?? bestLapTime),
      topSpeedKmh: prevTrophy ? Math.max(prevTrophy.topSpeedKmh, topSpeedKmh) : topSpeedKmh,
    };

    const tier = rankToTrophy(store.trophies[trackId].bestRank);
    if (tier && medalScore(tier) > medalScore(store.routeTrophies[routeId] ?? null)) {
      store.routeTrophies[routeId] = tier;
    }
  }

  store.migratedFromV1 = true;
  return store;
}

function sanitizeV2Store(raw: unknown): RecordsStoreV2 | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<RecordsStoreV2>;
  if (obj.schemaVersion !== 2 || !obj.entries || typeof obj.entries !== 'object') return null;

  const store = emptyV2Store();
  store.migratedFromV1 = Boolean(obj.migratedFromV1);

  for (const [key, item] of Object.entries(obj.entries)) {
    if (!item || typeof item !== 'object' || !item.trackId || !item.routeId) continue;
    const direction: TrackDirection = item.direction === 'reverse' ? 'reverse' : 'forward';
    const mode: RaceMode =
      item.mode === 'time-trial' || item.mode === 'license' ? item.mode : 'race';
    const laps =
      typeof item.laps === 'number' && Number.isFinite(item.laps) && item.laps >= 1
        ? Math.round(item.laps)
        : 1;
    const medal: MedalTier =
      item.medal === 'gold' || item.medal === 'silver' || item.medal === 'bronze'
        ? item.medal
        : null;
    const checkpoints = Array.isArray(item.bestCheckpointTimes)
      ? item.bestCheckpointTimes.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      : [];

    store.entries[key] = {
      schemaVersion: 2,
      rulesetVersion: item.rulesetVersion === 'classic-v1' ? 'classic-v1' : CURRENT_RULESET,
      trackId: String(item.trackId),
      routeId: String(item.routeId),
      direction,
      mode,
      laps,
      bestLapTime: parseFinitePositive(item.bestLapTime, 3),
      bestRaceTime: parseFinitePositive(item.bestRaceTime, 3),
      bestRank:
        mode === 'race' && typeof item.bestRank === 'number' && Number.isFinite(item.bestRank) && item.bestRank >= 1
          ? Math.round(item.bestRank)
          : null,
      medal,
      topSpeedKmh:
        typeof item.topSpeedKmh === 'number' && Number.isFinite(item.topSpeedKmh) && item.topSpeedKmh >= 0
          ? Math.round(item.topSpeedKmh)
          : 0,
      racesCompleted:
        typeof item.racesCompleted === 'number' && Number.isFinite(item.racesCompleted) && item.racesCompleted >= 0
          ? Math.round(item.racesCompleted)
          : 0,
      bestCheckpointTimes: checkpoints,
      carId: typeof item.carId === 'string' && item.carId ? item.carId : 'legacy',
      assistProfile: typeof item.assistProfile === 'string' && item.assistProfile ? item.assistProfile : 'legacy',
      speedAssist: typeof item.speedAssist === 'boolean' ? item.speedAssist : 'legacy',
      tuningId: typeof item.tuningId === 'string' && item.tuningId ? item.tuningId : 'stock',
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
      legacySource: Boolean(item.legacySource),
    };
  }

  if (obj.trophies && typeof obj.trophies === 'object') {
    for (const [trackId, tr] of Object.entries(obj.trophies)) {
      if (!tr || typeof tr !== 'object') continue;
      store.trophies[trackId] = {
        bestRank:
          typeof tr.bestRank === 'number' && Number.isFinite(tr.bestRank) && tr.bestRank >= 1
            ? Math.round(tr.bestRank)
            : 6,
        racesCompleted:
          typeof tr.racesCompleted === 'number' && Number.isFinite(tr.racesCompleted) && tr.racesCompleted >= 0
            ? Math.round(tr.racesCompleted)
            : 0,
        bestLapTime: parseFinitePositive(tr.bestLapTime, 3),
        topSpeedKmh:
          typeof tr.topSpeedKmh === 'number' && Number.isFinite(tr.topSpeedKmh) && tr.topSpeedKmh >= 0
            ? Math.round(tr.topSpeedKmh)
            : 0,
      };
    }
  }

  if (obj.routeTrophies && typeof obj.routeTrophies === 'object') {
    for (const [routeId, tier] of Object.entries(obj.routeTrophies)) {
      if (tier === 'gold' || tier === 'silver' || tier === 'bronze') {
        store.routeTrophies[routeId] = tier;
      }
    }
  }

  return store;
}

/**
 * Pure, idempotent lossless migration from v2 into v3.
 * Never fabricates unproven per-snapshot metadata when historical v2 had multiple races;
 * copies proven stock runs into both `overall` and `stock` views.
 */
export function mergeV2IntoV3Store(store: RecordsStoreV3, v2: RecordsStoreV2 | null | undefined): RecordsStoreV3 {
  if (!v2 || typeof v2 !== 'object') {
    store.migratedFromV2 = true;
    return store;
  }

  for (const [key, item] of Object.entries(v2.entries)) {
    if (!item || store.entries[key]) continue;

    // Historical v1/v2 releases had no tuning kits; 'stock' is provable if recorded as 'stock'.
    const isProvenStock = item.tuningId === 'stock' || item.legacySource === true;
    const tuningId = isProvenStock ? 'stock' : item.tuningId || 'legacy';
    // Only trust exact carId/assist metadata when a single run produced both race & lap;
    // multi-run v2 records could have mixed metadata between bestRace and bestLap.
    const metaProvable = !item.legacySource && item.racesCompleted <= 1;
    const snapCar = metaProvable ? item.carId : 'legacy';
    const snapAssist = metaProvable ? item.assistProfile : 'legacy';
    const snapMask =
      metaProvable && typeof item.speedAssist === 'boolean'
        ? computeAssistMask({ speedAssist: item.speedAssist })
        : null;
    const snapUpdatedAt = metaProvable && item.updatedAt > 0 ? item.updatedAt : null;

    const raceSnap =
      item.bestRaceTime !== null
        ? {
            runId: `legacy_race_${key}`,
            timeSec: item.bestRaceTime,
            carId: snapCar,
            tuningId,
            steeringAssist: snapAssist,
            assistMask: snapMask,
            updatedAt: snapUpdatedAt,
            checkpointTimes: item.bestCheckpointTimes.slice(),
          }
        : null;

    const lapSnap =
      item.mode === 'race' && item.bestLapTime !== null
        ? {
            runId: `legacy_lap_${key}`,
            timeSec: item.bestLapTime,
            carId: snapCar,
            tuningId,
            steeringAssist: snapAssist,
            assistMask: snapMask,
            updatedAt: snapUpdatedAt,
          }
        : null;

    const entry: RouteRecordV3 = {
      schemaVersion: 3,
      rulesetVersion: item.rulesetVersion,
      trackId: item.trackId,
      routeId: item.routeId,
      direction: item.direction,
      mode: item.mode,
      laps: item.laps,
      bestRank: item.bestRank,
      medal: item.medal,
      topSpeedKmh: item.topSpeedKmh,
      racesCompleted: item.racesCompleted,
      overall: {
        bestRace: raceSnap ? { ...raceSnap, checkpointTimes: raceSnap.checkpointTimes.slice() } : null,
        bestLap: lapSnap ? { ...lapSnap } : null,
      },
      stock: isProvenStock
        ? {
            bestRace: raceSnap ? { ...raceSnap, checkpointTimes: raceSnap.checkpointTimes.slice() } : null,
            bestLap: lapSnap ? { ...lapSnap } : null,
          }
        : emptyPersonalBests(),
      bestLapTime: null,
      bestRaceTime: null,
      bestCheckpointTimes: [],
    };
    store.entries[key] = syncMirroredFields(entry);
  }

  for (const [trackId, tr] of Object.entries(v2.trophies)) {
    const prev = store.trophies[trackId];
    store.trophies[trackId] = {
      bestRank: prev ? Math.min(prev.bestRank, tr.bestRank) : tr.bestRank,
      racesCompleted: prev ? Math.max(prev.racesCompleted, tr.racesCompleted) : tr.racesCompleted,
      bestLapTime:
        prev?.bestLapTime != null && tr.bestLapTime != null
          ? Math.min(prev.bestLapTime, tr.bestLapTime)
          : (prev?.bestLapTime ?? tr.bestLapTime),
      topSpeedKmh: prev ? Math.max(prev.topSpeedKmh, tr.topSpeedKmh) : tr.topSpeedKmh,
    };
  }

  for (const [routeId, tier] of Object.entries(v2.routeTrophies)) {
    if (tier && medalScore(tier) > medalScore(store.routeTrophies[routeId] ?? null)) {
      store.routeTrophies[routeId] = tier;
    }
  }

  store.migratedFromV1 = store.migratedFromV1 || Boolean(v2.migratedFromV1);
  store.migratedFromV2 = true;
  return store;
}

function sanitizeRunSnapshot(raw: unknown): RunSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<RunSnapshot>;
  const timeSec = parseFinitePositive(obj.timeSec, 3);
  if (timeSec === null) return null;
  return {
    runId: typeof obj.runId === 'string' && obj.runId ? obj.runId : 'legacy_unknown',
    timeSec,
    carId: typeof obj.carId === 'string' && obj.carId ? obj.carId : 'legacy',
    tuningId: typeof obj.tuningId === 'string' && obj.tuningId ? obj.tuningId : 'legacy',
    steeringAssist:
      typeof obj.steeringAssist === 'string' && obj.steeringAssist ? obj.steeringAssist : 'legacy',
    assistMask:
      typeof obj.assistMask === 'number' && Number.isFinite(obj.assistMask) && obj.assistMask >= 0
        ? Math.round(obj.assistMask)
        : null,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt > 0
        ? obj.updatedAt
        : null,
  };
}

function sanitizePersonalBests(raw: unknown): PersonalBests {
  if (!raw || typeof raw !== 'object') return emptyPersonalBests();
  const obj = raw as Partial<PersonalBests>;
  const rawRace = obj.bestRace as (Partial<RunSnapshot> & { checkpointTimes?: unknown }) | null | undefined;
  const raceSnap = sanitizeRunSnapshot(rawRace);
  const checkpoints =
    raceSnap && Array.isArray(rawRace?.checkpointTimes)
      ? rawRace.checkpointTimes.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
      : [];
  const lapSnap = sanitizeRunSnapshot(obj.bestLap);
  return {
    bestRace: raceSnap ? { ...raceSnap, checkpointTimes: checkpoints } : null,
    bestLap: lapSnap,
  };
}

function sanitizeV3Store(raw: unknown): RecordsStoreV3 | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<RecordsStoreV3>;
  if (obj.schemaVersion !== 3 || !obj.entries || typeof obj.entries !== 'object') return null;

  const store = emptyV3Store();
  store.migratedFromV1 = Boolean(obj.migratedFromV1);
  store.migratedFromV2 = Boolean(obj.migratedFromV2);

  for (const [key, item] of Object.entries(obj.entries)) {
    if (!item || typeof item !== 'object' || !item.trackId || !item.routeId) continue;
    const direction: TrackDirection = item.direction === 'reverse' ? 'reverse' : 'forward';
    const mode: RaceMode =
      item.mode === 'time-trial' || item.mode === 'license' ? item.mode : 'race';
    const laps =
      typeof item.laps === 'number' && Number.isFinite(item.laps) && item.laps >= 1
        ? Math.round(item.laps)
        : 1;
    const medal: MedalTier =
      item.medal === 'gold' || item.medal === 'silver' || item.medal === 'bronze'
        ? item.medal
        : null;

    const entry: RouteRecordV3 = {
      schemaVersion: 3,
      rulesetVersion: item.rulesetVersion === 'classic-v1' ? 'classic-v1' : CURRENT_RULESET,
      trackId: String(item.trackId),
      routeId: String(item.routeId),
      direction,
      mode,
      laps,
      bestRank:
        mode === 'race' && typeof item.bestRank === 'number' && Number.isFinite(item.bestRank) && item.bestRank >= 1
          ? Math.round(item.bestRank)
          : null,
      medal,
      topSpeedKmh:
        typeof item.topSpeedKmh === 'number' && Number.isFinite(item.topSpeedKmh) && item.topSpeedKmh >= 0
          ? Math.round(item.topSpeedKmh)
          : 0,
      racesCompleted:
        typeof item.racesCompleted === 'number' && Number.isFinite(item.racesCompleted) && item.racesCompleted >= 0
          ? Math.round(item.racesCompleted)
          : 0,
      overall: sanitizePersonalBests(item.overall),
      stock: sanitizePersonalBests(item.stock),
      bestLapTime: null,
      bestRaceTime: null,
      bestCheckpointTimes: [],
    };
    store.entries[key] = syncMirroredFields(entry);
  }

  if (obj.trophies && typeof obj.trophies === 'object') {
    for (const [trackId, tr] of Object.entries(obj.trophies)) {
      if (!tr || typeof tr !== 'object') continue;
      store.trophies[trackId] = {
        bestRank:
          typeof tr.bestRank === 'number' && Number.isFinite(tr.bestRank) && tr.bestRank >= 1
            ? Math.round(tr.bestRank)
            : 6,
        racesCompleted:
          typeof tr.racesCompleted === 'number' && Number.isFinite(tr.racesCompleted) && tr.racesCompleted >= 0
            ? Math.round(tr.racesCompleted)
            : 0,
        bestLapTime: parseFinitePositive(tr.bestLapTime, 3),
        topSpeedKmh:
          typeof tr.topSpeedKmh === 'number' && Number.isFinite(tr.topSpeedKmh) && tr.topSpeedKmh >= 0
            ? Math.round(tr.topSpeedKmh)
            : 0,
      };
    }
  }

  if (obj.routeTrophies && typeof obj.routeTrophies === 'object') {
    for (const [routeId, tier] of Object.entries(obj.routeTrophies)) {
      if (tier === 'gold' || tier === 'silver' || tier === 'bronze') {
        store.routeTrophies[routeId] = tier;
      }
    }
  }

  return store;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Non-browser or restricted storage
  }
  return null;
}

export class RecordsManagerImpl {
  private store: RecordsStoreV3 = emptyV3Store();
  private readonly listeners = new Set<() => void>();
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.load();
  }

  private readLegacyV1(): Record<string, Partial<TrackRecord>> | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(STORAGE_KEY_V1);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, Partial<TrackRecord>>) : null;
    } catch {
      return null;
    }
  }

  private readLegacyV2(): RecordsStoreV2 | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(STORAGE_KEY_V2);
      if (!raw) return null;
      return sanitizeV2Store(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private load(): void {
    this.store = emptyV3Store();
    if (!this.storage) return;

    let loadedV3: RecordsStoreV3 | null = null;
    try {
      const rawV3 = this.storage.getItem(STORAGE_KEY_V3);
      if (rawV3) {
        loadedV3 = sanitizeV3Store(JSON.parse(rawV3));
      }
    } catch {
      loadedV3 = null;
    }

    if (loadedV3) {
      this.store = loadedV3;
      if (!this.store.migratedFromV2 || !this.store.migratedFromV1) {
        const v2 = this.store.migratedFromV2 ? null : this.readLegacyV2();
        if (v2) {
          if (!v2.migratedFromV1) mergeLegacyV1IntoStore(v2, this.readLegacyV1());
          mergeV2IntoV3Store(this.store, v2);
        } else if (!this.store.migratedFromV1) {
          const tempV2 = mergeLegacyV1IntoStore(emptyV2Store(), this.readLegacyV1());
          mergeV2IntoV3Store(this.store, tempV2);
        } else {
          this.store.migratedFromV2 = true;
        }
        this.save();
      }
      return;
    }

    // Fresh v3 or corrupted v3 recovery: rebuild cleanly from read-only v2 -> v1 chain
    const v2 = this.readLegacyV2() ?? emptyV2Store();
    if (!v2.migratedFromV1) {
      mergeLegacyV1IntoStore(v2, this.readLegacyV1());
    }
    mergeV2IntoV3Store(this.store, v2);
    const hasData =
      Object.keys(this.store.entries).length > 0 ||
      Object.keys(this.store.trophies).length > 0 ||
      Object.keys(this.store.routeTrophies).length > 0;
    if (hasData) {
      this.save();
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY_V3, JSON.stringify(this.store));
    } catch {
      this.load();
    }
  }

  private emit(): void {
    this.save();
    this.notify();
  }

  public reload() { this.load(); }
  public notify() {
    for (const cb of this.listeners) {
      if (this.storage?.defer) this.storage.defer(cb); else cb();
    }
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Backward-compatible summary for a classic forward circuit */
  public getTrackRecord(trackId: string, laps?: number): TrackRecord | null {
    const routeId = defaultRouteId(trackId, 'forward');
    if (laps !== undefined) {
      const rec = this.getRouteRecord({
        trackId,
        routeId,
        direction: 'forward',
        mode: 'race',
        laps,
      });
      if (!rec) return null;
      return {
        bestLapTime: rec.bestLapTime,
        bestRaceTime: rec.bestRaceTime,
        bestRank: rec.bestRank ?? 6,
        topSpeedKmh: rec.topSpeedKmh,
        racesCompleted: rec.racesCompleted,
        bestLapsCount: rec.laps,
      };
    }

    const matching = Object.values(this.store.entries).filter(
      (e) => e.trackId === trackId && e.direction === 'forward' && e.mode === 'race'
    );
    const trophySummary = this.store.trophies[trackId];
    if (matching.length === 0 && !trophySummary) return null;

    let bestLapTime: number | null = trophySummary?.bestLapTime ?? null;
    let bestRaceTime: number | null = null;
    let bestLapsCount = 1;
    let bestRank = trophySummary?.bestRank ?? 6;
    let topSpeedKmh = trophySummary?.topSpeedKmh ?? 0;
    let racesCompleted = 0;

    for (const e of matching) {
      if (e.bestLapTime !== null && (bestLapTime === null || e.bestLapTime < bestLapTime)) {
        bestLapTime = e.bestLapTime;
      }
      if (e.bestRank !== null && e.bestRank < bestRank) {
        bestRank = e.bestRank;
      }
      if (e.topSpeedKmh > topSpeedKmh) topSpeedKmh = e.topSpeedKmh;
      racesCompleted += e.racesCompleted;
      if (e.bestRaceTime !== null) {
        if (bestRaceTime === null || e.laps > bestLapsCount || (e.laps === bestLapsCount && e.bestRaceTime < bestRaceTime)) {
          bestRaceTime = e.bestRaceTime;
          bestLapsCount = e.laps;
        }
      }
    }

    return {
      bestLapTime,
      bestRaceTime,
      bestRank,
      topSpeedKmh,
      racesCompleted: Math.max(racesCompleted, trophySummary?.racesCompleted ?? 0),
      bestLapsCount,
    };
  }

  public getRouteRecord(parts: RecordKeyParts): RouteRecordV3 | null {
    const key = makeRecordKey(parts);
    return this.store.entries[key] ?? null;
  }

  /** Gets the best record for a specific routeId (for time trials, license, or reverse circuits) */
  public getBestForRoute(routeId: string, mode?: RaceMode): RouteRecordV3 | null {
    const list = Object.values(this.store.entries).filter(
      (e) => e.routeId === routeId && (mode ? e.mode === mode : true)
    );
    if (list.length === 0) return null;
    list.sort((a, b) => {
      const mDiff = medalScore(b.medal) - medalScore(a.medal);
      if (mDiff !== 0) return mDiff;
      const aTime = a.bestRaceTime ?? Infinity;
      const bTime = b.bestRaceTime ?? Infinity;
      return aTime - bTime;
    });
    return list[0];
  }

  public getTrophy(trackId: string): TrophyTier {
    const sum = this.store.trophies[trackId];
    return sum ? rankToTrophy(sum.bestRank) : null;
  }

  public getRouteTrophy(routeId: string): TrophyTier {
    return this.store.routeTrophies[routeId] ?? null;
  }

  public getMedal(routeId: string, mode: RaceMode = 'time-trial'): MedalTier {
    const rec = this.getBestForRoute(routeId, mode);
    return rec?.medal ?? null;
  }

  public getSectorGoldCount(sectorRouteIds: string[]): number {
    let golds = 0;
    for (const id of sectorRouteIds) {
      if (this.getMedal(id, 'time-trial') === 'gold') golds++;
    }
    return golds;
  }

  public isLicensePassed(licenseRouteId: string): boolean {
    const rec = this.getBestForRoute(licenseRouteId, 'license');
    return rec !== null && rec.medal !== null;
  }

  public getTrophyStats(trackIds: string[]): { gold: number; podium: number; total: number } {
    let gold = 0;
    let podium = 0;
    for (const id of trackIds) {
      const tier = this.getTrophy(id);
      if (tier === 'gold') {
        gold++;
        podium++;
      } else if (tier === 'silver' || tier === 'bronze') {
        podium++;
      }
    }
    return { gold, podium, total: trackIds.length };
  }

  /** Backward-compatible submit for classic forward 6-car races */
  public submitResult(
    trackId: string,
    params: {
      rank: number;
      totalTime: number;
      bestLapTime: number | null;
      topSpeedKmh: number;
      laps: number;
      carId?: string;
      assistProfile?: string;
      speedAssist?: boolean;
      assistMask?: number | null;
      tuningId?: string;
    }
  ): RecordSubmissionResult {
    return this.submitRouteResult({
      trackId,
      routeId: defaultRouteId(trackId, 'forward'),
      direction: 'forward',
      mode: 'race',
      laps: params.laps,
      rank: params.rank,
      totalTime: params.totalTime,
      bestLapTime: params.bestLapTime,
      topSpeedKmh: params.topSpeedKmh,
      carId: params.carId,
      assistProfile: params.assistProfile,
      speedAssist: params.speedAssist,
      assistMask: params.assistMask,
      tuningId: params.tuningId,
    });
  }

  /**
   * Structured v3 submission:
   * - Independently updates `bestRace` and `bestLap` snapshots (never cross-contaminating metadata).
   * - Maintains `overall` and `stock` views (stock runs compete in both; tuned runs only update `overall`).
   * - Sector / license modes only record `bestRace`.
   */
  public submitRouteResult(params: SubmitRouteParams): RecordSubmissionResult {
    const direction: TrackDirection = params.direction ?? 'forward';
    const mode: RaceMode = params.mode ?? 'race';
    const routeId = params.routeId ?? defaultRouteId(params.trackId, direction);
    const rulesetVersion: RulesetVersion = params.rulesetVersion ?? CURRENT_RULESET;
    const laps = Math.max(1, Math.round(params.laps));
    const requested = params.tuningId ?? 'stock';
    const tuningId = params.isStock === false && requested === 'stock' ? 'modified' : requested;
    const isStock = tuningId === 'stock';
    const runId = params.runId ?? makeRunId();
    const now = Date.now();

    const key = makeRecordKey({
      trackId: params.trackId,
      routeId,
      direction,
      mode,
      laps,
      rulesetVersion,
    });

    const prev = this.store.entries[key];
    const previousBestLap = prev?.overall.bestLap?.timeSec ?? null;
    const previousBestRace = prev?.overall.bestRace?.timeSec ?? null;

    const isRaceMode = mode === 'race';
    const validLap =
      isRaceMode &&
      params.bestLapTime !== null &&
      Number.isFinite(params.bestLapTime) &&
      params.bestLapTime > 3
        ? params.bestLapTime
        : null;
    const validRace =
      Number.isFinite(params.totalTime) && params.totalTime > 3 ? params.totalTime : null;

    const resolvedAssistMask =
      params.assistMask !== undefined
        ? params.assistMask
        : typeof params.speedAssist === 'boolean'
          ? computeAssistMask({ speedAssist: params.speedAssist })
          : null;

    const makeSnapshot = (timeSec: number): RunSnapshot => ({
      runId,
      timeSec,
      carId: params.carId ?? 'legacy',
      tuningId,
      steeringAssist: params.assistProfile ?? 'legacy',
      assistMask: resolvedAssistMask,
      updatedAt: now,
    });

    const updateView = (
      current: PersonalBests,
      allowUpdate: boolean
    ): { next: PersonalBests; newRace: boolean; newLap: boolean } => {
      if (!allowUpdate) {
        return { next: current, newRace: false, newLap: false };
      }
      const prevRace = current.bestRace;
      const prevLap = current.bestLap;
      const newRace =
        validRace !== null && (prevRace === null || validRace < prevRace.timeSec - IMPROVEMENT_EPSILON_SEC);
      const newLap =
        validLap !== null && (prevLap === null || validLap < prevLap.timeSec - IMPROVEMENT_EPSILON_SEC);

      const nextCheckpoints =
        params.checkpointTimes && params.checkpointTimes.length > 0
          ? params.checkpointTimes.slice()
          : [];

      const nextBestRace = newRace
        ? { ...makeSnapshot(validRace), checkpointTimes: nextCheckpoints }
        : prevRace;

      const nextBestLap = newLap ? makeSnapshot(validLap) : prevLap;

      return {
        next: {
          bestRace: nextBestRace,
          bestLap: nextBestLap,
        },
        newRace,
        newLap,
      };
    };

    const overallRes = updateView(prev?.overall ?? emptyPersonalBests(), true);
    const stockRes = updateView(prev?.stock ?? emptyPersonalBests(), isStock);

    const isNewBestRank =
      isRaceMode && (!prev || prev.bestRank === null || params.rank < prev.bestRank);

    const incomingMedal: MedalTier = params.medal ?? null;
    const prevMedal: MedalTier = prev?.medal ?? null;
    const nextMedal = betterMedal(prevMedal, incomingMedal);
    const isNewMedal = medalScore(nextMedal) > medalScore(prevMedal);

    const entry: RouteRecordV3 = {
      schemaVersion: 3,
      rulesetVersion,
      trackId: params.trackId,
      routeId,
      direction,
      mode,
      laps,
      bestRank: isRaceMode
        ? prev?.bestRank != null
          ? Math.min(prev.bestRank, params.rank)
          : params.rank
        : null,
      medal: nextMedal,
      topSpeedKmh: Math.max(prev?.topSpeedKmh ?? 0, Math.round(params.topSpeedKmh)),
      racesCompleted: (prev?.racesCompleted ?? 0) + 1,
      overall: overallRes.next,
      stock: stockRes.next,
      bestLapTime: null,
      bestRaceTime: null,
      bestCheckpointTimes: [],
    };
    this.store.entries[key] = syncMirroredFields(entry);

    // Trophy isolation: ONLY multi-car 'race' mode awards podium trophies, once per race!
    let awardedTrophy: TrophyTier = null;
    if (isRaceMode) {
      awardedTrophy = rankToTrophy(this.store.entries[key].bestRank ?? 6);
      if (awardedTrophy && medalScore(awardedTrophy) > medalScore(this.store.routeTrophies[routeId] ?? null)) {
        this.store.routeTrophies[routeId] = awardedTrophy;
      }

      if (direction === 'forward') {
        const prevT = this.store.trophies[params.trackId];
        const mergedRank = prevT ? Math.min(prevT.bestRank, params.rank) : params.rank;
        const mergedLap =
          validLap !== null
            ? prevT?.bestLapTime != null
              ? Math.min(prevT.bestLapTime, validLap)
              : validLap
            : (prevT?.bestLapTime ?? null);
        this.store.trophies[params.trackId] = {
          bestRank: mergedRank,
          racesCompleted: (prevT?.racesCompleted ?? 0) + 1,
          bestLapTime: mergedLap,
          topSpeedKmh: Math.max(prevT?.topSpeedKmh ?? 0, Math.round(params.topSpeedKmh)),
        };
        awardedTrophy = rankToTrophy(mergedRank);
      }
    }

    this.emit();

    return {
      runId,
      isNewBestLap: overallRes.newLap,
      isNewBestRace: overallRes.newRace,
      isNewBestLapOverall: overallRes.newLap,
      isNewBestRaceOverall: overallRes.newRace,
      isNewBestLapStock: stockRes.newLap,
      isNewBestRaceStock: stockRes.newRace,
      isNewBestRank,
      isNewMedal,
      previousBestLap,
      previousBestRace,
      trophy: awardedTrophy,
      medal: nextMedal,
    };
  }

  /** Export snapshot for diagnostics/testing */
  public getStoreSnapshot(): RecordsStoreV3 {
    return JSON.parse(JSON.stringify(this.store)) as RecordsStoreV3;
  }
}

// Bind only after the profile has migrated, before any UI subscribes.
export let recordsManager = new RecordsManagerImpl(null);
export function bindRecordsManager(storage: StorageLike) {
  recordsManager = new RecordsManagerImpl(storage);
}

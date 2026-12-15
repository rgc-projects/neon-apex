import { MedalTier, RaceMode, RulesetVersion, TrackDirection } from '../types';

export type TrophyTier = 'gold' | 'silver' | 'bronze' | null;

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

/** Records v2 structured entry with forward-compatible metadata for future D1 leaderboards & tuning */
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
  bestRank: number | null; // only populated for multi-car 'race' mode
  medal: MedalTier;        // populated for 'time-trial' / 'license'
  topSpeedKmh: number;
  racesCompleted: number;
  bestCheckpointTimes: number[];
  // Forward-compatible metadata snapshot
  carId: string | 'legacy';
  assistProfile: string | 'legacy';
  speedAssist: boolean | 'legacy';
  tuningId: string;
  updatedAt: number;
  legacySource?: boolean;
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
  /** Trophy summary keyed by trackId (forward classic races + migrated v1 trophies, isolated from solo time trials) */
  trophies: Record<string, TrackTrophySummary>;
  /** Trophy summary keyed by routeId (supports reverse circuits too) */
  routeTrophies: Record<string, TrophyTier>;
}

export interface RecordSubmissionResult {
  isNewBestLap: boolean;
  isNewBestRace: boolean;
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
  tuningId?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const STORAGE_KEY_V1 = 'neon_apex_records_v1';
export const STORAGE_KEY_V2 = 'neon_apex_records_v2';
export const CURRENT_RULESET: RulesetVersion = 'classic-v1';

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

function emptyStore(): RecordsStoreV2 {
  return {
    schemaVersion: 2,
    migratedFromV1: false,
    entries: {},
    trophies: {},
    routeTrophies: {},
  };
}

function parseFinitePositive(val: unknown, min = 0): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val > min ? val : null;
}

/**
 * Pure, idempotent lossless migration from v1 (`neon_apex_records_v1`) into a v2 store.
 * - Preserves all v1 trophies and valid race/lap times under forward classic race keys.
 * - Never overwrites newer v2 entries that already exist.
 * - Marks unknown historical assist/car fields as `'legacy'`.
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

    // Idempotent: never clobber an existing v2 entry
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

    // Preserve historical track trophy summary cleanly (take the best of v1 and existing v2)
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

  const store = emptyStore();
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
    for (const [trackId, t] of Object.entries(obj.trophies)) {
      if (!t || typeof t !== 'object') continue;
      store.trophies[trackId] = {
        bestRank:
          typeof t.bestRank === 'number' && Number.isFinite(t.bestRank) && t.bestRank >= 1
            ? Math.round(t.bestRank)
            : 6,
        racesCompleted:
          typeof t.racesCompleted === 'number' && Number.isFinite(t.racesCompleted) && t.racesCompleted >= 0
            ? Math.round(t.racesCompleted)
            : 0,
        bestLapTime: parseFinitePositive(t.bestLapTime, 3),
        topSpeedKmh:
          typeof t.topSpeedKmh === 'number' && Number.isFinite(t.topSpeedKmh) && t.topSpeedKmh >= 0
            ? Math.round(t.topSpeedKmh)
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
  private store: RecordsStoreV2 = emptyStore();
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

  private load(): void {
    this.store = emptyStore();
    if (!this.storage) return;

    let loadedV2: RecordsStoreV2 | null = null;
    try {
      const rawV2 = this.storage.getItem(STORAGE_KEY_V2);
      if (rawV2) {
        loadedV2 = sanitizeV2Store(JSON.parse(rawV2));
      }
    } catch {
      loadedV2 = null;
    }

    if (loadedV2) {
      this.store = loadedV2;
      if (!this.store.migratedFromV1) {
        mergeLegacyV1IntoStore(this.store, this.readLegacyV1());
        this.save();
      }
      return;
    }

    // Fresh v2 or corrupted v2 recovery: rebuild cleanly from read-only v1 fallback if present
    const legacy = this.readLegacyV1();
    if (legacy) {
      mergeLegacyV1IntoStore(this.store, legacy);
      this.save();
    } else {
      this.store.migratedFromV1 = true;
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY_V2, JSON.stringify(this.store));
    } catch {
      // Ignore storage quota errors
    }
  }

  private emit(): void {
    this.save();
    for (const cb of this.listeners) cb();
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

    // Aggregate across all forward race entries for this trackId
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

  public getRouteRecord(parts: RecordKeyParts): RouteRecordV2 | null {
    const key = makeRecordKey(parts);
    return this.store.entries[key] ?? null;
  }

  /** Gets the best record for a specific routeId (for time trials, license, or reverse circuits) */
  public getBestForRoute(routeId: string, mode?: RaceMode): RouteRecordV2 | null {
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
    });
  }

  /** Structured v2 submission: isolates laps, directions, routes, modes & ruleset versions */
  public submitRouteResult(params: SubmitRouteParams): RecordSubmissionResult {
    const direction: TrackDirection = params.direction ?? 'forward';
    const mode: RaceMode = params.mode ?? 'race';
    const routeId = params.routeId ?? defaultRouteId(params.trackId, direction);
    const rulesetVersion: RulesetVersion = params.rulesetVersion ?? CURRENT_RULESET;
    const laps = Math.max(1, Math.round(params.laps));

    const key = makeRecordKey({
      trackId: params.trackId,
      routeId,
      direction,
      mode,
      laps,
      rulesetVersion,
    });

    const prev = this.store.entries[key];
    const previousBestLap = prev?.bestLapTime ?? null;
    const previousBestRace = prev?.bestRaceTime ?? null;

    const validLap =
      params.bestLapTime !== null && Number.isFinite(params.bestLapTime) && params.bestLapTime > 3
        ? params.bestLapTime
        : null;
    const validRace =
      Number.isFinite(params.totalTime) && params.totalTime > 3 ? params.totalTime : null;

    const isNewBestLap =
      validLap !== null && (previousBestLap === null || validLap < previousBestLap - 0.005);
    const isNewBestRace =
      validRace !== null && (previousBestRace === null || validRace < previousBestRace - 0.005);

    const isRaceMode = mode === 'race';
    const isNewBestRank =
      isRaceMode && (!prev || prev.bestRank === null || params.rank < prev.bestRank);

    const incomingMedal: MedalTier = params.medal ?? null;
    const prevMedal: MedalTier = prev?.medal ?? null;
    const nextMedal = betterMedal(prevMedal, incomingMedal);
    const isNewMedal = medalScore(nextMedal) > medalScore(prevMedal);

    // Update personal-best checkpoint splits whenever player sets a new best run time
    let nextCheckpoints = prev?.bestCheckpointTimes ?? [];
    if (
      params.checkpointTimes &&
      params.checkpointTimes.length > 0 &&
      (isNewBestRace || nextCheckpoints.length === 0)
    ) {
      nextCheckpoints = params.checkpointTimes.slice();
    }

    const improvedPrimary = isNewBestRace || isNewBestLap || !prev;

    this.store.entries[key] = {
      schemaVersion: 2,
      rulesetVersion,
      trackId: params.trackId,
      routeId,
      direction,
      mode,
      laps,
      bestLapTime: isNewBestLap ? validLap : previousBestLap,
      bestRaceTime: isNewBestRace ? validRace : previousBestRace,
      bestRank: isRaceMode
        ? prev?.bestRank != null
          ? Math.min(prev.bestRank, params.rank)
          : params.rank
        : null,
      medal: nextMedal,
      topSpeedKmh: Math.max(prev?.topSpeedKmh ?? 0, Math.round(params.topSpeedKmh)),
      racesCompleted: (prev?.racesCompleted ?? 0) + 1,
      bestCheckpointTimes: nextCheckpoints,
      carId: improvedPrimary ? (params.carId ?? 'legacy') : (prev?.carId ?? 'legacy'),
      assistProfile: improvedPrimary ? (params.assistProfile ?? 'legacy') : (prev?.assistProfile ?? 'legacy'),
      speedAssist:
        improvedPrimary && typeof params.speedAssist === 'boolean'
          ? params.speedAssist
          : (prev?.speedAssist ?? 'legacy'),
      tuningId: improvedPrimary ? (params.tuningId ?? 'stock') : (prev?.tuningId ?? 'stock'),
      updatedAt: Date.now(),
      legacySource: false,
    };

    // Trophy isolation: ONLY multi-car 'race' mode awards podium trophies!
    // Solo time-trial & license never auto-grant 1st-place race trophies.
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
      isNewBestLap,
      isNewBestRace,
      isNewBestRank,
      isNewMedal,
      previousBestLap,
      previousBestRace,
      trophy: awardedTrophy,
      medal: nextMedal,
    };
  }

  /** Export snapshot for diagnostics/testing */
  public getStoreSnapshot(): RecordsStoreV2 {
    return JSON.parse(JSON.stringify(this.store)) as RecordsStoreV2;
  }
}

export const recordsManager = new RecordsManagerImpl();

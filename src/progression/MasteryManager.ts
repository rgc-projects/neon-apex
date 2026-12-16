import { StorageLike } from '../records/RecordsManager';

export interface CarMasteryRecord {
  carId: string;
  xp: number;
  racesCompleted: number;
  wins: number;
  totalKm: number;
  totalDriftMeters: number;
}

export interface MasteryLevelInfo {
  level: number; // 1..5
  titleZh: string;
  titleEn: string;
  progressNorm: number; // 0..1 toward next level (1 when max)
  currentXp: number;
  nextLevelXp: number | null;
}

export interface MasteryUpdateResult {
  carId: string;
  xpGained: number;
  previousLevel: number;
  newLevel: number;
  leveledUp: boolean;
  info: MasteryLevelInfo;
}

export const MASTERY_THRESHOLDS = [
  { level: 1, minXp: 0, titleZh: '新锐车手', titleEn: 'ROOKIE' },
  { level: 2, minXp: 400, titleZh: '赛道进阶', titleEn: 'CONTENDER' },
  { level: 3, minXp: 1000, titleZh: '弯道专家', titleEn: 'SPECIALIST' },
  { level: 4, minXp: 1800, titleZh: '极速大师', titleEn: 'MASTER' },
  { level: 5, minXp: 3000, titleZh: '巅峰传奇', titleEn: 'APEX LEGEND' },
] as const;

export function computeMasteryLevel(xp: number): MasteryLevelInfo {
  const safeXp = Math.max(0, Math.round(xp));
  let idx = 0;
  for (let i = MASTERY_THRESHOLDS.length - 1; i >= 0; i--) {
    if (safeXp >= MASTERY_THRESHOLDS[i].minXp) {
      idx = i;
      break;
    }
  }
  const cur = MASTERY_THRESHOLDS[idx];
  const next = MASTERY_THRESHOLDS[idx + 1] ?? null;
  const progressNorm = next
    ? Math.max(0, Math.min(1, (safeXp - cur.minXp) / Math.max(1, next.minXp - cur.minXp)))
    : 1;
  return {
    level: cur.level,
    titleZh: cur.titleZh,
    titleEn: cur.titleEn,
    progressNorm,
    currentXp: safeXp,
    nextLevelXp: next ? next.minXp : null,
  };
}

export const MASTERY_STORAGE_KEY = 'neon_apex_mastery_v1';

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Ignore restricted storage
  }
  return null;
}

export class MasteryManagerImpl {
  private records: Record<string, CarMasteryRecord> = {};
  private readonly listeners = new Set<() => void>();
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.load();
  }

  private load(): void {
    this.records = {};
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(MASTERY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, Partial<CarMasteryRecord>>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [carId, r] of Object.entries(parsed)) {
        if (!r || typeof r !== 'object' || !carId) continue;
        this.records[carId] = {
          carId,
          xp: typeof r.xp === 'number' && Number.isFinite(r.xp) ? Math.max(0, Math.round(r.xp)) : 0,
          racesCompleted:
            typeof r.racesCompleted === 'number' && Number.isFinite(r.racesCompleted)
              ? Math.max(0, Math.round(r.racesCompleted))
              : 0,
          wins:
            typeof r.wins === 'number' && Number.isFinite(r.wins) ? Math.max(0, Math.round(r.wins)) : 0,
          totalKm:
            typeof r.totalKm === 'number' && Number.isFinite(r.totalKm) ? Math.max(0, r.totalKm) : 0,
          totalDriftMeters:
            typeof r.totalDriftMeters === 'number' && Number.isFinite(r.totalDriftMeters)
              ? Math.max(0, Math.round(r.totalDriftMeters))
              : 0,
        };
      }
    } catch {
      this.records = {};
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(MASTERY_STORAGE_KEY, JSON.stringify(this.records));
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

  public getCarRecord(carId: string): CarMasteryRecord {
    return (
      this.records[carId] ?? {
        carId,
        xp: 0,
        racesCompleted: 0,
        wins: 0,
        totalKm: 0,
        totalDriftMeters: 0,
      }
    );
  }

  public getCarLevelInfo(carId: string): MasteryLevelInfo {
    return computeMasteryLevel(this.getCarRecord(carId).xp);
  }

  public getHighestMasteryLevel(): number {
    let best = 1;
    for (const r of Object.values(this.records)) {
      const lv = computeMasteryLevel(r.xp).level;
      if (lv > best) best = lv;
    }
    return best;
  }

  public recordRun(params: {
    carId: string;
    distanceKm: number;
    driftMeters: number;
    wonOrGold: boolean;
    assistMul?: number;
  }): MasteryUpdateResult {
    const prev = this.getCarRecord(params.carId);
    const prevInfo = computeMasteryLevel(prev.xp);

    const safeKm = Math.max(0, Number.isFinite(params.distanceKm) ? params.distanceKm : 0);
    const safeDrift = Math.max(0, Number.isFinite(params.driftMeters) ? Math.round(params.driftMeters) : 0);
    const baseXp =
      100 +
      (params.wonOrGold ? 150 : 0) +
      Math.round(safeKm * 14) +
      Math.round((safeDrift / 100) * 10);
    const assistMul = Math.min(1.15, Math.max(1.0, Number.isFinite(params.assistMul) ? params.assistMul! : 1.0));
    const xpGained = Math.round(baseXp * assistMul);

    const updated: CarMasteryRecord = {
      carId: params.carId,
      xp: prev.xp + xpGained,
      racesCompleted: prev.racesCompleted + 1,
      wins: prev.wins + (params.wonOrGold ? 1 : 0),
      totalKm: Math.round((prev.totalKm + safeKm) * 10) / 10,
      totalDriftMeters: prev.totalDriftMeters + safeDrift,
    };
    this.records[params.carId] = updated;
    this.emit();

    const nextInfo = computeMasteryLevel(updated.xp);
    return {
      carId: params.carId,
      xpGained,
      previousLevel: prevInfo.level,
      newLevel: nextInfo.level,
      leveledUp: nextInfo.level > prevInfo.level,
      info: nextInfo,
    };
  }
}

// Bind only after the profile has migrated, before any UI subscribes.
export let masteryManager = new MasteryManagerImpl(null);
export function bindMasteryManager(storage: StorageLike) {
  masteryManager = new MasteryManagerImpl(storage);
}

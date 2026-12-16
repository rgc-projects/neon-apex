import { LICENSE_ROUTE, SECTOR_ROUTE_IDS } from '../race/RaceRoute';
import { recordsManager, StorageLike } from '../records/RecordsManager';
import { masteryManager } from './MasteryManager';
import {
  ALL_CAR_IDS,
  CarId,
  CosmeticStoreV2,
  createDefaultLoadout,
  isValidCarId,
  sanitizeLoadout,
  VehicleVisualLoadout,
} from './VehicleVisualLoadout';

export interface CosmeticPack {
  id: string;
  nameZh: string;
  nameEn: string;
  unlockHintZh: string;
  unlockHintEn: string;
  /** Null on 'stock' to preserve each car's factory paint/neon */
  primaryColor: number | null;
  secondaryColor: number | null;
  neonColor: number | null;
  swatchHex: string;
  flameHex: string;
}

export const COSMETIC_PACKS: CosmeticPack[] = [
  {
    id: 'stock',
    nameZh: '原厂涂装',
    nameEn: 'Factory Spec',
    unlockHintZh: '默认可用',
    unlockHintEn: 'Unlocked by default',
    primaryColor: null,
    secondaryColor: null,
    neonColor: null,
    swatchHex: '#64748b',
    flameHex: '#00f2ff',
  },
  {
    id: 'silver-frost',
    nameZh: '幻影星银',
    nameEn: 'Silver Frost',
    unlockHintZh: '通关「新手驾照试炼」解锁',
    unlockHintEn: 'Complete Driver License Test',
    primaryColor: 0xdbeafe,
    secondaryColor: 0x0f172a,
    neonColor: 0x38bdf8,
    swatchHex: '#cbd5e1',
    flameHex: '#38bdf8',
  },
  {
    id: 'solar-gold',
    nameZh: '赤金烈焰',
    nameEn: 'Solar Gold',
    unlockHintZh: '累计获得 2 枚分段计时金牌解锁',
    unlockHintEn: 'Earn 2 Sector Time Trial Golds',
    primaryColor: 0xf59e0b,
    secondaryColor: 0x1c1917,
    neonColor: 0xfde047,
    swatchHex: '#f59e0b',
    flameHex: '#fbbf24',
  },
  {
    id: 'cyber-amethyst',
    nameZh: '极夜紫晶',
    nameEn: 'Cyber Amethyst',
    unlockHintZh: '累计获得 4 枚分段计时金牌解锁',
    unlockHintEn: 'Earn 4 Sector Time Trial Golds',
    primaryColor: 0x7c3aed,
    secondaryColor: 0x090d1e,
    neonColor: 0xe879f9,
    swatchHex: '#8b5cf6',
    flameHex: '#e879f9',
  },
  {
    id: 'emerald-carbon',
    nameZh: '翡翠碳曜',
    nameEn: 'Emerald Carbon',
    unlockHintZh: '任意车辆精通达到 Lv.2 解锁',
    unlockHintEn: 'Reach Car Mastery Lv.2 on any car',
    primaryColor: 0x10b981,
    secondaryColor: 0x062019,
    neonColor: 0x34d399,
    swatchHex: '#10b981',
    flameHex: '#34d399',
  },
  {
    id: 'obsidian-rose',
    nameZh: '黑曜赤焰',
    nameEn: 'Obsidian Crimson',
    unlockHintZh: '任意车辆精通达 Lv.4 或累计 6 枚分段金牌解锁',
    unlockHintEn: 'Reach Mastery Lv.4 or earn 6 Sector Golds',
    primaryColor: 0x18181b,
    secondaryColor: 0x991b1b,
    neonColor: 0xf43f5e,
    swatchHex: '#27272a',
    flameHex: '#f43f5e',
  },
];

interface LegacyCosmeticStoreV1 {
  unlocked?: string[];
  equippedId?: string;
}

export const COSMETIC_STORAGE_KEY_V1 = 'neon_apex_cosmetics_v1';
export const COSMETIC_STORAGE_KEY_V2 = 'neon_apex_cosmetics_v2';

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Ignore restricted storage
  }
  return null;
}

export class CosmeticManagerImpl {
  private unlocked = new Set<string>(['stock']);
  private byCar: Record<CarId, VehicleVisualLoadout> = {
    'apex-v12': createDefaultLoadout(),
    'phantom-x': createDefaultLoadout(),
    'drift-k': createDefaultLoadout(),
    'valkyrie-gt': createDefaultLoadout(),
    'eclipse-evo': createDefaultLoadout(),
  };
  private activeCarId: CarId = 'apex-v12';
  private readonly listeners = new Set<() => void>();
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.load();
    this.syncFromRecords(false);
  }

  private resetDefaults(): void {
    this.unlocked = new Set(['stock']);
    for (const id of ALL_CAR_IDS) {
      this.byCar[id] = createDefaultLoadout('stock');
    }
  }

  private load(): void {
    this.resetDefaults();
    if (!this.storage) return;

    // 1. Always merge valid unlocked packs from read-only v1 store
    let legacyEquipped = 'stock';
    try {
      const rawV1 = this.storage.getItem(COSMETIC_STORAGE_KEY_V1);
      if (rawV1) {
        const parsedV1 = JSON.parse(rawV1) as Partial<LegacyCosmeticStoreV1>;
        if (Array.isArray(parsedV1.unlocked)) {
          for (const id of parsedV1.unlocked) {
            if (COSMETIC_PACKS.some((p) => p.id === id)) {
              this.unlocked.add(id);
            }
          }
        }
        if (typeof parsedV1.equippedId === 'string' && this.unlocked.has(parsedV1.equippedId)) {
          legacyEquipped = parsedV1.equippedId;
        }
      }
    } catch {
      // Ignore corrupt v1
    }

    // 2. Load v2 store if present; otherwise migrate legacy global equippedId to all 5 cars
    let loadedV2 = false;
    try {
      const rawV2 = this.storage.getItem(COSMETIC_STORAGE_KEY_V2);
      if (rawV2) {
        const parsedV2 = JSON.parse(rawV2) as Partial<CosmeticStoreV2>;
        if (parsedV2 && parsedV2.schemaVersion === 2) {
          if (Array.isArray(parsedV2.unlocked)) {
            for (const id of parsedV2.unlocked) {
              if (COSMETIC_PACKS.some((p) => p.id === id)) {
                this.unlocked.add(id);
              }
            }
          }
          for (const carId of ALL_CAR_IDS) {
            const rawCar = parsedV2.byCar?.[carId];
            this.byCar[carId] = rawCar
              ? sanitizeLoadout(rawCar, this.unlocked)
              : createDefaultLoadout(legacyEquipped);
          }
          loadedV2 = true;
        }
      }
    } catch {
      loadedV2 = false;
    }

    if (!loadedV2) {
      for (const carId of ALL_CAR_IDS) {
        this.byCar[carId] = createDefaultLoadout(legacyEquipped);
      }
      if (legacyEquipped !== 'stock' || this.unlocked.size > 1) {
        this.save();
      }
    }
  }

  private save(): boolean {
    if (!this.storage) return false;
    try {
      const data: CosmeticStoreV2 = {
        schemaVersion: 2,
        unlocked: Array.from(this.unlocked),
        byCar: { ...this.byCar },
      };
      this.storage.setItem(COSMETIC_STORAGE_KEY_V2, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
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

  public setActiveCarId(carId: string): void {
    if (isValidCarId(carId)) {
      this.activeCarId = carId;
    }
  }

  private resolveCarId(carId?: string): CarId {
    if (carId && isValidCarId(carId)) return carId;
    return this.activeCarId;
  }

  public isUnlocked(id: string): boolean {
    return this.unlocked.has(id);
  }

  public getLoadout(carId?: string): VehicleVisualLoadout {
    const id = this.resolveCarId(carId);
    return { ...this.byCar[id] };
  }

  public prepareLoadout(id: CarId, visual: VehicleVisualLoadout) {
    if (!this.isUnlocked(visual.packId)) return null;
    const next = { ...this.byCar, [id]: sanitizeLoadout(visual, this.unlocked) };
    return {
      key: COSMETIC_STORAGE_KEY_V2,
      value: JSON.stringify({ schemaVersion: 2, unlocked: [...this.unlocked], byCar: next }),
      commit: () => { this.byCar = next; this.notify(); },
    };
  }

  public updateLoadout(carId: string, patch: Partial<VehicleVisualLoadout>): boolean {
    const id = this.resolveCarId(carId);
    const current = this.byCar[id];
    if (patch.packId !== undefined && !this.unlocked.has(patch.packId)) {
      return false;
    }
    const primaryRgb = patch.packId !== undefined && patch.primaryRgb === undefined ? null : current.primaryRgb;
    const merged = sanitizeLoadout({ ...current, primaryRgb, ...patch }, this.unlocked);
    this.byCar[id] = merged;
    if (!this.save()) {
      this.byCar[id] = current;
      return false;
    }
    this.notify();
    return true;
  }

  public resetLoadout(carId?: string): boolean {
    return this.updateLoadout(this.resolveCarId(carId), createDefaultLoadout('stock'));
  }

  public getEquippedId(carId?: string): string {
    return this.byCar[this.resolveCarId(carId)].packId;
  }

  public getEquippedPack(carId?: string): CosmeticPack {
    const packId = this.getEquippedId(carId);
    return COSMETIC_PACKS.find((p) => p.id === packId) ?? COSMETIC_PACKS[0];
  }

  public getPackById(id: string): CosmeticPack {
    return COSMETIC_PACKS.find((p) => p.id === id) ?? COSMETIC_PACKS[0];
  }

  public equip(packId: string, carId?: string): boolean {
    if (!this.unlocked.has(packId)) return false;
    const id = this.resolveCarId(carId);
    if (this.byCar[id].packId === packId && this.byCar[id].primaryRgb === null) return true;
    return this.updateLoadout(id, { packId });
  }

  /**
   * Re-evaluates cosmetic unlock criteria against Records v3 & Mastery.
   */
  public syncFromRecords(notify = true): string[] {
    const newlyUnlocked: string[] = [];
    const licenseDone = recordsManager.isLicensePassed(LICENSE_ROUTE.id);
    const sectorGolds = recordsManager.getSectorGoldCount(SECTOR_ROUTE_IDS);
    const topMastery = masteryManager.getHighestMasteryLevel();

    const tryUnlock = (id: string, condition: boolean): void => {
      if (condition && !this.unlocked.has(id)) {
        this.unlocked.add(id);
        newlyUnlocked.push(id);
      }
    };

    tryUnlock('silver-frost', licenseDone);
    tryUnlock('solar-gold', sectorGolds >= 2);
    tryUnlock('cyber-amethyst', sectorGolds >= 4);
    tryUnlock('emerald-carbon', topMastery >= 2);
    tryUnlock('obsidian-rose', topMastery >= 4 || sectorGolds >= 6);

    if (newlyUnlocked.length > 0) {
      if (!this.save()) {
        for (const id of newlyUnlocked) this.unlocked.delete(id);
        return [];
      }
      if (notify) this.notify();
    }
    return newlyUnlocked;
  }
}

// Bind only after the profile has migrated, before any UI subscribes.
export let cosmeticManager = new CosmeticManagerImpl(null);
export function bindCosmeticManager(storage: StorageLike) {
  cosmeticManager = new CosmeticManagerImpl(storage);
}

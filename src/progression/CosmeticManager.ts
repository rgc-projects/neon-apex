import { LICENSE_ROUTE, SECTOR_ROUTE_IDS } from '../race/RaceRoute';
import { recordsManager, StorageLike } from '../records/RecordsManager';
import { masteryManager } from './MasteryManager';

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

/**
 * Frozen v2.2.0 Lightweight Cosmetic Reward Loop:
 * 3 shared metallic paint + plasma thruster packs, zero extra textures, zero physics advantage.
 */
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

interface CosmeticStore {
  unlocked: string[];
  equippedId: string;
}

const COSMETIC_STORAGE_KEY = 'neon_apex_cosmetics_v1';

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
  private equippedId = 'stock';
  private readonly listeners = new Set<() => void>();
  private readonly storage: StorageLike | null;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? getDefaultStorage() : storage;
    this.load();
    this.syncFromRecords(false);
  }

  private load(): void {
    this.unlocked = new Set(['stock']);
    this.equippedId = 'stock';
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(COSMETIC_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<CosmeticStore>;
      if (Array.isArray(parsed.unlocked)) {
        for (const id of parsed.unlocked) {
          if (COSMETIC_PACKS.some((p) => p.id === id)) {
            this.unlocked.add(id);
          }
        }
      }
      if (typeof parsed.equippedId === 'string' && this.unlocked.has(parsed.equippedId)) {
        this.equippedId = parsed.equippedId;
      }
    } catch {
      // Recover cleanly to stock
    }
  }

  private save(): void {
    if (!this.storage) return;
    try {
      const data: CosmeticStore = {
        unlocked: Array.from(this.unlocked),
        equippedId: this.equippedId,
      };
      this.storage.setItem(COSMETIC_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota failures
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

  public isUnlocked(id: string): boolean {
    return this.unlocked.has(id);
  }

  public getEquippedId(): string {
    return this.equippedId;
  }

  public getEquippedPack(): CosmeticPack {
    return COSMETIC_PACKS.find((p) => p.id === this.equippedId) ?? COSMETIC_PACKS[0];
  }

  public getPackById(id: string): CosmeticPack {
    return COSMETIC_PACKS.find((p) => p.id === id) ?? COSMETIC_PACKS[0];
  }

  public equip(id: string): boolean {
    if (!this.unlocked.has(id)) return false;
    if (this.equippedId === id) return true;
    this.equippedId = id;
    this.emit();
    return true;
  }

  /**
   * Re-evaluates cosmetic unlock criteria against Records v2.
   * Returns any newly unlocked cosmetic IDs so ResultsUI can celebrate them!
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

    if (newlyUnlocked.length > 0 && notify) {
      this.emit();
    } else if (newlyUnlocked.length > 0) {
      this.save();
    }
    return newlyUnlocked;
  }
}

export const cosmeticManager = new CosmeticManagerImpl();

export type CarId = 'apex-v12' | 'phantom-x' | 'drift-k' | 'valkyrie-gt' | 'eclipse-evo';
export type SpoilerId = 'stock' | 'gt-carbon' | 'aero-fin';
export type PaintFinish = 'stock' | 'metallic' | 'matte' | 'satin';
export type WingStrategy = 'replace' | 'active-dual' | 'augment';

export const ALL_CAR_IDS: readonly CarId[] = [
  'apex-v12',
  'phantom-x',
  'drift-k',
  'valkyrie-gt',
  'eclipse-evo',
];

export interface VehicleVisualLoadout {
  packId: string;
  finish: PaintFinish;
  /** null = inherit pack / factory color */
  rimRgb: number | null;
  /** null = inherit pack / factory caliper color */
  caliperRgb: number | null;
  /** null = underglow OFF */
  underglowRgb: number | null;
  /** null = inherit pack / car signature flame */
  flameRgb: number | null;
  /** null = inherit car signature tire smoke */
  smokeRgb: number | null;
  spoiler: SpoilerId;
}

export interface CosmeticStoreV2 {
  schemaVersion: 2;
  unlocked: string[];
  byCar: Partial<Record<CarId, VehicleVisualLoadout>>;
}

export interface ColorSwatchOption {
  id: string;
  rgb: number | null;
  hex: string;
  nameZh: string;
  nameEn: string;
}

export interface FinishOption {
  id: PaintFinish;
  nameZh: string;
  nameEn: string;
}

export interface SpoilerOption {
  id: SpoilerId;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
}

export const PAINT_FINISH_OPTIONS: readonly FinishOption[] = [
  { id: 'stock', nameZh: '原厂清漆', nameEn: 'Factory Clear' },
  { id: 'metallic', nameZh: '深邃金属', nameEn: 'Deep Metallic' },
  { id: 'satin', nameZh: '丝缎半哑', nameEn: 'Satin Silk' },
  { id: 'matte', nameZh: '战损哑光', nameEn: 'Stealth Matte' },
];

export const SPOILER_OPTIONS: readonly SpoilerOption[] = [
  {
    id: 'stock',
    nameZh: '原厂尾翼',
    nameEn: 'Factory Wing',
    descZh: '保持原厂空气动力轮廓',
    descEn: 'Factory aerodynamic silhouette',
  },
  {
    id: 'gt-carbon',
    nameZh: 'GT 赛道碳翼',
    nameEn: 'GT Carbon Wing',
    descZh: '高辨识度大鹅颈 / 宽体端板赛化尾翼',
    descEn: 'High-profile swan-neck / wide endplate GT wing',
  },
  {
    id: 'aero-fin',
    nameZh: '低阻空力翼',
    nameEn: 'Low-Drag Aero',
    descZh: '流畅鸭尾 / 分体尾鳍 / 紧凑襟翼风格',
    descEn: 'Streamlined ducktail / split aero fin styling',
  },
];

export const RIM_COLOR_OPTIONS: readonly ColorSwatchOption[] = [
  { id: 'stock', rgb: null, hex: '#cbd5e1', nameZh: '原厂银灰', nameEn: 'Factory Alloy' },
  { id: 'obsidian', rgb: 0x1e222b, hex: '#272c38', nameZh: '黑曜锻造', nameEn: 'Obsidian' },
  { id: 'gold', rgb: 0xd4a438, hex: '#d4a438', nameZh: '赛道锻金', nameEn: 'BBS Gold' },
  { id: 'bronze', rgb: 0x9c6b43, hex: '#9c6b43', nameZh: '古铜竞速', nameEn: 'Track Bronze' },
  { id: 'titanium', rgb: 0x94a3b8, hex: '#94a3b8', nameZh: '拉丝钛银', nameEn: 'Titanium' },
  { id: 'crimson', rgb: 0xdc2626, hex: '#dc2626', nameZh: '烈焰炽红', nameEn: 'Crimson' },
  { id: 'cyan', rgb: 0x06b6d4, hex: '#06b6d4', nameZh: '赛博霓青', nameEn: 'Cyber Cyan' },
];

export const CALIPER_COLOR_OPTIONS: readonly ColorSwatchOption[] = [
  { id: 'stock', rgb: null, hex: '#94a3b8', nameZh: '原厂卡钳', nameEn: 'Factory' },
  { id: 'red', rgb: 0xe11d48, hex: '#e11d48', nameZh: '布雷博红', nameEn: 'Racing Red' },
  { id: 'yellow', rgb: 0xfacc15, hex: '#facc15', nameZh: '赛道炽黄', nameEn: 'GT Yellow' },
  { id: 'lime', rgb: 0x22c55e, hex: '#22c55e', nameZh: '酸橙荧光', nameEn: 'Acid Lime' },
  { id: 'cyan', rgb: 0x00f2ff, hex: '#00f2ff', nameZh: '极光冰青', nameEn: 'Hyper Cyan' },
  { id: 'orange', rgb: 0xf97316, hex: '#f97316', nameZh: '熔岩锻橙', nameEn: 'Lava Orange' },
  { id: 'purple', rgb: 0xa855f7, hex: '#a855f7', nameZh: '暗夜紫电', nameEn: 'Neon Violet' },
];

export const UNDERGLOW_COLOR_OPTIONS: readonly ColorSwatchOption[] = [
  { id: 'off', rgb: null, hex: '#1e293b', nameZh: '关闭底盘灯', nameEn: 'Off' },
  { id: 'cyan', rgb: 0x00f2ff, hex: '#00f2ff', nameZh: '极光霓青', nameEn: 'Cyber Cyan' },
  { id: 'magenta', rgb: 0xff2a9d, hex: '#ff2a9d', nameZh: '东京品红', nameEn: 'Tokyo Pink' },
  { id: 'amber', rgb: 0xffb300, hex: '#ffb300', nameZh: '赤金琥珀', nameEn: 'Solar Amber' },
  { id: 'emerald', rgb: 0x00ff88, hex: '#00ff88', nameZh: '翡翠离子', nameEn: 'Emerald Pulse' },
  { id: 'violet', rgb: 0x9b5cff, hex: '#9b5cff', nameZh: '超新星紫', nameEn: 'Nova Violet' },
  { id: 'crimson', rgb: 0xff2a3c, hex: '#ff2a3c', nameZh: '赤焰猩红', nameEn: 'Crimson Glow' },
  { id: 'ice', rgb: 0xe2f3ff, hex: '#e2f3ff', nameZh: '冷白激光', nameEn: 'Ice White' },
];

export const FLAME_COLOR_OPTIONS: readonly ColorSwatchOption[] = [
  { id: 'stock', rgb: null, hex: '#fb923c', nameZh: '原厂尾焰', nameEn: 'Factory' },
  { id: 'plasma-cyan', rgb: 0x00f2ff, hex: '#00f2ff', nameZh: '离子冰蓝', nameEn: 'Plasma Cyan' },
  { id: 'violet-arc', rgb: 0xc026d3, hex: '#c026d3', nameZh: '极夜紫电', nameEn: 'Violet Arc' },
  { id: 'emerald-jet', rgb: 0x10b981, hex: '#10b981', nameZh: '翠焰氮气', nameEn: 'Emerald Jet' },
  { id: 'crimson-burn', rgb: 0xf43f5e, hex: '#f43f5e', nameZh: '赤焰回火', nameEn: 'Crimson Burn' },
  { id: 'solar-gold', rgb: 0xfbbf24, hex: '#fbbf24', nameZh: '耀金聚变', nameEn: 'Solar Fusion' },
];

export const SMOKE_COLOR_OPTIONS: readonly ColorSwatchOption[] = [
  { id: 'stock', rgb: null, hex: '#cbd5e1', nameZh: '原厂胎烟', nameEn: 'Factory Smoke' },
  { id: 'cyan-mist', rgb: 0x67e8f9, hex: '#67e8f9', nameZh: '青蓝薄雾', nameEn: 'Cyan Mist' },
  { id: 'sakura-pink', rgb: 0xf472b6, hex: '#f472b6', nameZh: '霓虹樱粉', nameEn: 'Neon Pink' },
  { id: 'amber-dust', rgb: 0xfcd34d, hex: '#fcd34d', nameZh: '黄金沙烟', nameEn: 'Gold Haze' },
  { id: 'emerald-fog', rgb: 0x6ee7b7, hex: '#6ee7b7', nameZh: '翡翠流烟', nameEn: 'Emerald Haze' },
  { id: 'violet-smoke', rgb: 0xc4b5fd, hex: '#c4b5fd', nameZh: '星云紫烟', nameEn: 'Violet Haze' },
];

export function isValidCarId(id: string): id is CarId {
  return (ALL_CAR_IDS as readonly string[]).includes(id);
}

export function isValidSpoilerId(id: unknown): id is SpoilerId {
  return id === 'stock' || id === 'gt-carbon' || id === 'aero-fin';
}

export function isValidPaintFinish(id: unknown): id is PaintFinish {
  return id === 'stock' || id === 'metallic' || id === 'matte' || id === 'satin';
}

function parseOptionalRgb(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  const clamped = Math.round(val);
  if (clamped < 0 || clamped > 0xffffff) return null;
  return clamped;
}

export function createDefaultLoadout(packId = 'stock'): VehicleVisualLoadout {
  return {
    packId,
    finish: 'stock',
    rimRgb: null,
    caliperRgb: null,
    underglowRgb: null,
    flameRgb: null,
    smokeRgb: null,
    spoiler: 'stock',
  };
}

export function sanitizeLoadout(
  raw: Partial<VehicleVisualLoadout> | null | undefined,
  unlockedPackIds: ReadonlySet<string>
): VehicleVisualLoadout {
  const base = createDefaultLoadout('stock');
  if (!raw || typeof raw !== 'object') return base;
  const packId =
    typeof raw.packId === 'string' && unlockedPackIds.has(raw.packId) ? raw.packId : 'stock';
  return {
    packId,
    finish: isValidPaintFinish(raw.finish) ? raw.finish : 'stock',
    rimRgb: parseOptionalRgb(raw.rimRgb),
    caliperRgb: parseOptionalRgb(raw.caliperRgb),
    underglowRgb: parseOptionalRgb(raw.underglowRgb),
    flameRgb: parseOptionalRgb(raw.flameRgb),
    smokeRgb: parseOptionalRgb(raw.smokeRgb),
    spoiler: isValidSpoilerId(raw.spoiler) ? raw.spoiler : 'stock',
  };
}

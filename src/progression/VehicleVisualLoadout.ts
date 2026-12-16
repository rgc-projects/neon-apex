export type CarId = 'apex-v12' | 'phantom-x' | 'drift-k' | 'valkyrie-gt' | 'eclipse-evo';
export type SpoilerId = 'stock' | 'gt-carbon' | 'aero-fin' | 'time-attack' | 'cyber-blade';
export type PaintFinish = 'stock' | 'metallic' | 'matte' | 'satin' | 'iridescent';
export type RimStyleId = 'stock' | 'forged-5' | 'mesh-bbs' | 'turbofan' | 'cyber-blade';
export type TireStyleId = 'stock' | 'racing-white' | 'neon-red' | 'neon-cyan' | 'gold-stripe';
export type BodyKitId = 'stock' | 'carbon-street' | 'gt-wide';
export type StancePresetId = 'stock' | 'sport' | 'slammed';
export type CamberPreset = 0 | 2 | 4;
export type WindowTintId = 'stock' | 'dark-smoke' | 'limo-black' | 'cyber-blue';
export type HeadlightTintId = 'stock' | 'le-mans-yellow' | 'ice-cyan' | 'crimson-devil';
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
  // v2.5.0 Phase-1 deep visual slots (backward-compatible defaults on v2 saves)
  rimStyle: RimStyleId;
  tireStyle: TireStyleId;
  bodyKit: BodyKitId;
  stance: StancePresetId;
  camberDeg: CamberPreset;
  windowTint: WindowTintId;
  headlightTint: HeadlightTintId;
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

export interface LabeledOption<T extends string | number = string> {
  id: T;
  nameZh: string;
  nameEn: string;
  descZh?: string;
  descEn?: string;
  swatchHex?: string;
}

export type FinishOption = LabeledOption<PaintFinish>;
export type SpoilerOption = LabeledOption<SpoilerId> & { descZh: string; descEn: string };
export type RimStyleOption = LabeledOption<RimStyleId> & { descZh: string; descEn: string };
export type TireStyleOption = LabeledOption<TireStyleId>;
export type BodyKitOption = LabeledOption<BodyKitId> & { descZh: string; descEn: string };
export type StanceOption = LabeledOption<StancePresetId>;
export type CamberOption = LabeledOption<CamberPreset>;
export type WindowTintOption = LabeledOption<WindowTintId>;
export type HeadlightTintOption = LabeledOption<HeadlightTintId>;

export const PAINT_FINISH_OPTIONS: readonly FinishOption[] = [
  { id: 'stock', nameZh: '原厂清漆', nameEn: 'Factory Clear' },
  { id: 'metallic', nameZh: '深邃金属', nameEn: 'Deep Metallic' },
  { id: 'satin', nameZh: '丝缎半哑', nameEn: 'Satin Silk' },
  { id: 'matte', nameZh: '战损哑光', nameEn: 'Stealth Matte' },
  { id: 'iridescent', nameZh: '变色龙珠光', nameEn: 'Iridescent Pearl' },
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
  {
    id: 'time-attack',
    nameZh: '双层竞速大翼',
    nameEn: 'Time Attack Dual',
    descZh: '双层高下压力碳纤主副翼 + 赛车高端板',
    descEn: 'Twin-element high-downforce carbon wing with tall endplates',
  },
  {
    id: 'cyber-blade',
    nameZh: '赛博光刃尾翼',
    nameEn: 'Cyber Blade LED',
    descZh: '前掠碳纤翼刀 + 一体式流光灯带',
    descEn: 'Swept carbon blade with integrated neon light bar',
  },
];

export const BODY_KIT_OPTIONS: readonly BodyKitOption[] = [
  {
    id: 'stock',
    nameZh: '原厂包围',
    nameEn: 'Factory Body',
    descZh: '保持原厂车身空力线条',
    descEn: 'Original factory aero bodywork',
  },
  {
    id: 'carbon-street',
    nameZh: '碳纤街道套件',
    nameEn: 'Carbon Street',
    descZh: '碳纤维前唇下铲 + 侧裙导流板 + 尾部扩散器',
    descEn: 'Carbon front splitter, side skirt blades & rear diffuser',
  },
  {
    id: 'gt-wide',
    nameZh: 'GT 竞赛宽体',
    nameEn: 'GT Competition',
    descZh: '双拉杆竞速前铲 + 前杠风刀 + 6 鳍赛车扩散器',
    descEn: 'Twin-rod race splitter, dive-plane canards & 6-fin diffuser',
  },
];

export const RIM_STYLE_OPTIONS: readonly RimStyleOption[] = [
  {
    id: 'stock',
    nameZh: '原厂轮毂',
    nameEn: 'Factory Rims',
    descZh: '保留原车精模锻造轮毂',
    descEn: 'Original factory GLB wheel rims',
  },
  {
    id: 'forged-5',
    nameZh: '星芒 5 辐锻造',
    nameEn: 'Forged 5-Spoke',
    descZh: '轻量化深凹双叉 5 辐赛道锻造',
    descEn: 'Deep-dish split 5-spoke track forged alloy',
  },
  {
    id: 'mesh-bbs',
    nameZh: '多辐竞赛网状',
    nameEn: 'Motorsport Mesh',
    descZh: '经典 10 辐交叉网状中心锁止轮毂',
    descEn: 'Classic 10-spoke cross-mesh center-lock wheel',
  },
  {
    id: 'turbofan',
    nameZh: '气动涡轮盘',
    nameEn: 'Aero Turbofan',
    descZh: '勒芒复古低风阻全覆散热涡轮盘',
    descEn: 'Le Mans low-drag aero cooling turbofan disc',
  },
  {
    id: 'cyber-blade',
    nameZh: '赛博旋刃轮',
    nameEn: 'Cyber Turbine',
    descZh: '定向旋风 5 刃未来风几何轮毂',
    descEn: 'Directional 5-blade futuristic turbine rim',
  },
];

export const TIRE_STYLE_OPTIONS: readonly TireStyleOption[] = [
  { id: 'stock', nameZh: '纯黑光胎', nameEn: 'Clean Slick', swatchHex: '#1f2937' },
  { id: 'racing-white', nameZh: '白字赛道胎', nameEn: 'White Lettering', swatchHex: '#f8fafc' },
  { id: 'neon-red', nameZh: 'FIA 红圈软胎', nameEn: 'FIA Red Ring', swatchHex: '#ef4444' },
  { id: 'neon-cyan', nameZh: '赛博霓青环', nameEn: 'Cyber Cyan Ring', swatchHex: '#06b6d4' },
  { id: 'gold-stripe', nameZh: '冠军金环胎', nameEn: 'Gold Stripe', swatchHex: '#f59e0b' },
];

export const STANCE_OPTIONS: readonly StanceOption[] = [
  { id: 'stock', nameZh: '原厂高度', nameEn: 'Stock Height' },
  { id: 'sport', nameZh: '运动微降', nameEn: 'Sport Drop' },
  { id: 'slammed', nameZh: '低趴齐边', nameEn: 'Slammed Flush' },
];

export const CAMBER_OPTIONS: readonly CamberOption[] = [
  { id: 0, nameZh: '0° 标准', nameEn: '0° Stock' },
  { id: 2, nameZh: '-2° 赛道', nameEn: '-2° Track' },
  { id: 4, nameZh: '-4° 竞技外八', nameEn: '-4° Drift' },
];

export const WINDOW_TINT_OPTIONS: readonly WindowTintOption[] = [
  { id: 'stock', nameZh: '原厂透亮', nameEn: 'Factory Clear', swatchHex: '#334155' },
  { id: 'dark-smoke', nameZh: '深灰隐私膜', nameEn: 'Dark Smoke', swatchHex: '#1e293b' },
  { id: 'limo-black', nameZh: '极致黑武士', nameEn: 'Limo Black', swatchHex: '#05070c' },
  { id: 'cyber-blue', nameZh: '冰蓝反射膜', nameEn: 'Cyber Mirror', swatchHex: '#0284c7' },
];

export const HEADLIGHT_TINT_OPTIONS: readonly HeadlightTintOption[] = [
  { id: 'stock', nameZh: '氙气冷白', nameEn: 'Xenon White', swatchHex: '#f1f5f9' },
  { id: 'le-mans-yellow', nameZh: '勒芒 GT 黄', nameEn: 'Le Mans Yellow', swatchHex: '#facc15' },
  { id: 'ice-cyan', nameZh: '极光冰青', nameEn: 'Ice Laser Cyan', swatchHex: '#22d3ee' },
  { id: 'crimson-devil', nameZh: '赤焰恶魔眼', nameEn: 'Crimson Eye', swatchHex: '#f43f5e' },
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
  return (
    id === 'stock' ||
    id === 'gt-carbon' ||
    id === 'aero-fin' ||
    id === 'time-attack' ||
    id === 'cyber-blade'
  );
}

export function isValidPaintFinish(id: unknown): id is PaintFinish {
  return (
    id === 'stock' ||
    id === 'metallic' ||
    id === 'matte' ||
    id === 'satin' ||
    id === 'iridescent'
  );
}

export function isValidRimStyleId(id: unknown): id is RimStyleId {
  return (
    id === 'stock' ||
    id === 'forged-5' ||
    id === 'mesh-bbs' ||
    id === 'turbofan' ||
    id === 'cyber-blade'
  );
}

export function isValidTireStyleId(id: unknown): id is TireStyleId {
  return (
    id === 'stock' ||
    id === 'racing-white' ||
    id === 'neon-red' ||
    id === 'neon-cyan' ||
    id === 'gold-stripe'
  );
}

export function isValidBodyKitId(id: unknown): id is BodyKitId {
  return id === 'stock' || id === 'carbon-street' || id === 'gt-wide';
}

export function isValidStancePresetId(id: unknown): id is StancePresetId {
  return id === 'stock' || id === 'sport' || id === 'slammed';
}

export function isValidCamberPreset(val: unknown): val is CamberPreset {
  return val === 0 || val === 2 || val === 4;
}

export function isValidWindowTintId(id: unknown): id is WindowTintId {
  return id === 'stock' || id === 'dark-smoke' || id === 'limo-black' || id === 'cyber-blue';
}

export function isValidHeadlightTintId(id: unknown): id is HeadlightTintId {
  return (
    id === 'stock' ||
    id === 'le-mans-yellow' ||
    id === 'ice-cyan' ||
    id === 'crimson-devil'
  );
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
    rimStyle: 'stock',
    tireStyle: 'stock',
    bodyKit: 'stock',
    stance: 'stock',
    camberDeg: 0,
    windowTint: 'stock',
    headlightTint: 'stock',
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
    rimStyle: isValidRimStyleId(raw.rimStyle) ? raw.rimStyle : 'stock',
    tireStyle: isValidTireStyleId(raw.tireStyle) ? raw.tireStyle : 'stock',
    bodyKit: isValidBodyKitId(raw.bodyKit) ? raw.bodyKit : 'stock',
    stance: isValidStancePresetId(raw.stance) ? raw.stance : 'stock',
    camberDeg: isValidCamberPreset(raw.camberDeg) ? raw.camberDeg : 0,
    windowTint: isValidWindowTintId(raw.windowTint) ? raw.windowTint : 'stock',
    headlightTint: isValidHeadlightTintId(raw.headlightTint) ? raw.headlightTint : 'stock',
  };
}

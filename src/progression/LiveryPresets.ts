import { CALIPER_COLOR_OPTIONS, RIM_COLOR_OPTIONS, type VehicleVisualLoadout } from './VehicleVisualLoadout';

type Recipe = Pick<VehicleVisualLoadout, 'primaryRgb' | 'liverySecondaryRgb' | 'liveryAccentRgb' |
  'liveryPattern' | 'finish' | 'raceNumber' | 'rimRgb' | 'caliperRgb'>;

function preset(id: string, nameZh: string, nameEn: string, tagZh: string, tagEn: string,
  primaryRgb: number, liverySecondaryRgb: number, liveryAccentRgb: number,
  liveryPattern: Recipe['liveryPattern'], finish: Recipe['finish'], raceNumber: number, rim: string, caliper: string) {
  const recipe = { primaryRgb, liverySecondaryRgb, liveryAccentRgb, liveryPattern, finish, raceNumber,
    rimRgb: RIM_COLOR_OPTIONS.find(o => o.id === rim)!.rgb,
    caliperRgb: CALIPER_COLOR_OPTIONS.find(o => o.id === caliper)!.rgb } satisfies Recipe;
  return { id, nameZh, nameEn, tagZh, tagEn, recipe };
}

export const LIVERY_PRESETS = [
  preset('gulf-heritage', '海湾传奇', 'Heritage Bay', '经典耐力', 'Endurance',
    0x5bc0eb, 0xff6b1a, 0x0f2b46, 'dual-stripes', 'stock', 6, 'silver', 'orange'),
  preset('lotus-gold', '黑金传说', 'Black & Gold GP', '复古方程式', 'Vintage GP',
    0x0c0e14, 0xd4a438, 0xf5d078, 'offset-gt', 'metallic', 12, 'gold', 'yellow'),
  preset('alpine-tricolor', '阿尔卑斯三色', 'Alpine Tricolor', '山地拉力', 'Rally',
    0xf4f7fb, 0x102a68, 0xe11d48, 'apex-chevron', 'stock', 23, 'stock', 'red'),
  preset('le-mans-royal', '勒芒皇家蓝', 'Le Mans Royal', '耐力原型', 'Prototype',
    0x0e1f56, 0xf1f5f9, 0xd4a438, 'two-tone', 'metallic', 1, 'gold', 'red'),
  preset('track-orange', '烈焰赛道橙', 'Apex Day-Glo', '赛道日', 'Track day',
    0xff4d00, 0x14161c, 0xffffff, 'circuit-number', 'candy-flake', 46, 'obsidian', 'orange'),
  preset('touge-redline', '红线山道', 'Touge Redline', '山道漂移', 'Drift',
    0x111318, 0xdc2626, 0xf8fafc, 'touge-slash', 'satin', 86, 'obsidian', 'red'),
  preset('hyper-carbon', '暗夜锻碳', 'Stealth Forged GT', '计时挑战', 'Time attack',
    0x1b1f29, 0x84cc16, 0x94a3b8, 'carbon-hood', 'forged-carbon', 99, 'obsidian', 'lime'),
  preset('tokyo-neon', '东京赛博', 'Tokyo Cyber Fade', '午夜街头', 'Night run',
    0x3b0764, 0x00f2ff, 0xff2a9d, 'cyber-fade', 'iridescent', 7, 'cyan', 'purple'),
  preset('silver-arrow', '银箭厂队', 'Silver Arrow GP', '厂队方程式', 'Works GP',
    0xcfd8e3, 0x00d2be, 0x1e293b, 'offset-gt', 'brushed-titanium', 44, 'obsidian', 'cyan'),
  preset('urban-splinter', '极地迷彩', 'Arctic Splinter', '冰雪拉力', 'Ice rally',
    0xe2e8f0, 0x334155, 0xf43f5e, 'digital-camo', 'matte', 33, 'obsidian', 'red'),
  preset('emerald-british', '英伦竞速绿', 'British Racing GT', '英伦巡回', 'Touring',
    0x064e3b, 0xa3e635, 0x181b24, 'dual-stripes', 'candy-flake', 7, 'bronze', 'yellow'),
  preset('liquid-mercury', '液态星银', 'Liquid Chrome Proto', '未来原型', 'Concept',
    0xe2e8f0, 0xf59e0b, 0x0f172a, 'two-tone', 'chrome', 0, 'titanium', 'yellow'),
] as const;

export function contrastingStripes(primary: number) {
  const linear = (byte: number) => {
    const v = (byte & 255) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  };
  const light = .2126*linear(primary >> 16) + .7152*linear(primary >> 8) + .0722*linear(primary);
  return light < .18
    ? { liverySecondaryRgb: 0xffffff, liveryAccentRgb: 0xffad24 }
    : { liverySecondaryRgb: 0x080d19, liveryAccentRgb: light > .54 ? 0xd51642 : 0xffffff };
}

import { TrackConfig } from '../types';

/**
 * Sakura Cloudline (`sakura-cloudline`, ~5.3 km, Bright Springtime Cherry Blossom & Alpine Lake Biome).
 * Vivid high-contrast daytime Japanese spring paradise:
 * - Wide 30m dark-asphalt mountain-lakeside boulevard under a sunlit sakura blossom canopy & drifting petals
 * - Panoramic snow-capped Fuji peak & turquoise highland lake framed across sweeping 28° cloud-rim bowls
 * - Vermilion floating lakeside Torii gates, hilltop five-story pagoda & twin sunlit lakeside jump ramps
 * - Strict geometry clearance: minSep3D >> 200m, smooth elevation (12m..48m), zero pad/ramp overlap
 */
export const SAKURA_CLOUDLINE_TRACK: TrackConfig = {
  id: 'sakura-cloudline',
  name: 'SAKURA CLOUDLINE',
  nameZh: '樱吹雪 · 云海花道',
  theme: 'sakura',
  difficulty: 'MEDIUM',
  description:
    '晴空蔚蓝与粉白樱花交织的 5.21km 绝美春樱云海赛道！30m 宽畅大道穿行漫天樱吹雪光影花廊，远眺雪顶圣山与碧蓝湖心朱红鸟居，融合 28° 观湖大碗弯与双连湖湾飞跃跳台，视野通透畅快。',
  roadWidth: 30,
  maxBankDeg: 28,
  laps: 3,
  // Crisp spring azure sky -> airy sky-blue mid -> delicate sunlit sakura-blossom mist horizon
  skyTopHex: '#1560bd',
  skyMidHex: '#5cb0f4',
  skyHorizonHex: '#fce4f0',
  sunColorHex: '#fff9e6',
  fogColor: 0xe8d8e6,
  fogDensity: 0.00024,
  railLeftColor: 0xf472b6,
  railRightColor: 0x38bdf8,
  accentColorHex: '#f472b6',
  asphaltTint: '#232833',
  points: [
    // Sector 1: Sunlit Sakura Blossom Canopy Straight (Northbound, Y=16m, framing snow-capped Fuji dead ahead!)
    { x: 0, y: 16, z: 0, inwardBankDeg: 0 },
    { x: 0, y: 16, z: -310, inwardBankDeg: 0 },
    { x: 0, y: 18, z: -560, inwardBankDeg: 0 },

    // Turn 1: Sweeping 20° Blossom Terrace Climb Right (rising up the spring hillside overlooking the lake!)
    { x: 55, y: 26, z: -760, inwardBankDeg: 18 },
    { x: 230, y: 36, z: -890, inwardBankDeg: 22 },
    { x: 465, y: 44, z: -905, inwardBankDeg: 14 },

    // Sector 2: Cloudline Pagoda Ridge Sprint (high panoramic ridge -> sweeping plunge to lakeside!)
    { x: 745, y: 46, z: -835, inwardBankDeg: 0 },
    { x: 965, y: 38, z: -690, inwardBankDeg: 18 },

    // Turn 2: Iconic 28° Lakeside Cloud Bowl Right (hugging the turquoise shore around the Floating Torii!)
    { x: 1090, y: 24, z: -475, inwardBankDeg: 28 },
    { x: 1045, y: 15, z: -245, inwardBankDeg: 28 },
    { x: 865, y: 13, z: -120, inwardBankDeg: 24 },

    // Sector 3: Torii Bay Water-Bridge & Jump Ramp #1 (skimming right across the azure lake inlet!)
    { x: 645, y: 13, z: -50, inwardBankDeg: 0 },
    { x: 465, y: 14, z: 110, inwardBankDeg: 14 },

    // Sector 4: Twin Blossom Valley S-Curves (rhythmic 16°–22° spring hillside drift bends!)
    { x: 545, y: 19, z: 325, inwardBankDeg: 20 },
    { x: 755, y: 24, z: 485, inwardBankDeg: 18 },
    { x: 830, y: 27, z: 695, inwardBankDeg: 24 },

    // Turn 5: Wide 25° South Sakura Shrine Hairpin Right
    { x: 685, y: 28, z: 855, inwardBankDeg: 25 },
    { x: 455, y: 27, z: 840, inwardBankDeg: 22 },

    // Sector 5: Lakeside Waterfall Descent & Jump Ramp #2 onto Main Blossom Straight
    { x: 245, y: 24, z: 715, inwardBankDeg: 0 },
    { x: 80, y: 20, z: 540, inwardBankDeg: 10 },
    { x: -12, y: 17, z: 345, inwardBankDeg: 16 },
    { x: 0, y: 16, z: 175, inwardBankDeg: 0 },
  ],
  boostPads: [
    { t: 0.045, d: 0, length: 36, width: 8.2 },
    { t: 0.215, d: 0, length: 34, width: 7.8 },
    { t: 0.432, d: 0, length: 36, width: 8.2 },
    { t: 0.625, d: -2.6, length: 34, width: 7.8 },
    { t: 0.805, d: 0, length: 36, width: 8.2 },
    { t: 0.945, d: 0, length: 36, width: 8.2 },
  ],
  jumpRamps: [
    // Torii Bay Lakeside Inlet Jump (t=0.462..0.478)
    { tStart: 0.462, tEnd: 0.478, height: 3.6, widthRatio: 0.64 },
    // South Blossom Descent Jump (t=0.838..0.854)
    { tStart: 0.838, tEnd: 0.854, height: 3.5, widthRatio: 0.64 },
  ],
  tunnelZones: [],
  coneClusters: [
    { t: 0.145, side: -1, count: 6 },
    { t: 0.345, side: -1, count: 6 },
    { t: 0.565, side: 1, count: 6 },
    { t: 0.725, side: -1, count: 6 },
    { t: 0.905, side: 1, count: 6 },
  ],
};

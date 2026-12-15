import { TrackConfig } from '../types';

export interface ProvingGroundZone {
  id: 'drag' | 'skidpad' | 'slalom' | 'hairpin' | 'jump';
  t: number;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  hotkey: string;
  icon: string;
}

/**
 * Dedicated DEV-only APEX Proving Ground (BeamNG GridMap v2 x GT7 Practice inspired):
 * - 38m ultra-wide forgiving test facility asphalt
 * - Zero AI clutter, zero countdown, infinite free drive
 * - 5 modular engineering zones reachable via 1-click teleport or hotkeys (1-5)
 */
export const PROVING_GROUND_ZONES: readonly ProvingGroundZone[] = [
  {
    id: 'drag',
    t: 0.02,
    nameZh: '直线加速/制动道',
    nameEn: 'Drag & Brake',
    descZh: '1.2km 零曲率直道 · 自动 0-100/200/300/400m/100-0 计时',
    descEn: '1.2km zero-curvature strip · Auto 0-100/200/300/400m/100-0 timers',
    hotkey: '1',
    icon: '🚀',
  },
  {
    id: 'skidpad',
    t: 0.195,
    nameZh: '定圆漂移坪',
    nameEn: 'Skidpad Bowl',
    descZh: '恒曲率超大弧弯 · 专练持续漂移、反打救车与 3 级氮气',
    descEn: 'Constant-radius sweeper · Drift sustain, counter-steer & Tier-3 charge',
    hotkey: '2',
    icon: '🌀',
  },
  {
    id: 'slalom',
    t: 0.34,
    nameZh: '连续 S 弯桩筒',
    nameEn: 'Slalom Chicane',
    descZh: '左右连续重心转移 + 可撞击霓虹桩筒阵',
    descEn: 'Alternating weight-transfer S-curves with destructible cones',
    hotkey: '3',
    icon: '⚡',
  },
  {
    id: 'hairpin',
    t: 0.53,
    nameZh: '发卡与倾角弯',
    nameEn: 'Hairpin & Bank',
    descZh: '重刹发卡弯接 28° 高倾角高速弯，检验抓地过渡',
    descEn: 'Heavy-brake hairpin into 28° banked sweeper',
    hotkey: '4',
    icon: '🔁',
  },
  {
    id: 'jump',
    t: 0.87,
    nameZh: '飞跃跳台区',
    nameEn: 'Jump Arena',
    descZh: '双阶梯飞跃坡道 + 落地减震与底盘灯衰减测试',
    descEn: 'Twin progressive ramps for airtime & suspension landing feel',
    hotkey: '5',
    icon: '🛫',
  },
];

// Half-turns join parallel straights tangentially. The closure lies on x=0,
// well beyond both landing zones and before the first braking marker.
function buildPoints(): TrackConfig['points'] {
  const points: TrackConfig['points'] = [];
  const point = (x: number, z: number, inwardBankDeg = 0) => points.push({ x, y: 0, z, inwardBankDeg });
  const turn = (cx: number, z: number, radius: number, bank: number, dir: number, count = 12) => {
    for (let i = 0; i <= count; i++) {
      const angle = Math.PI * i / count;
      point(cx + radius * Math.cos(angle), z + dir * Math.abs(radius) * Math.sin(angle), bank);
    }
  };
  for (let z = 0; z >= -1400; z -= 200) point(0, z);
  point(0, -1480);
  turn(350, -1550, -350, 12, -1, 18);
  point(700, -1480);
  point(700, -1380);
  // Two full slalom waves, with a tapered entry and exit.
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const x = 700 + 56 * Math.sin(4 * Math.PI * u) * Math.sin(Math.PI * u);
    point(x, -1300 + 60 * i, 8);
  }
  point(700, 240);
  turn(600, 280, 100, 16, 1);
  point(500, 240);
  point(500, 140);
  point(500, 40);
  turn(380, 0, 120, 28, -1);
  point(260, 40);
  for (let z = 120; z <= 1020; z += 180) point(260, z);
  point(260, 1120);
  turn(130, 1160, 130, 12, 1);
  point(0, 1120);
  for (let z = 1000; z > 0; z -= 200) point(0, z);
  return points;
}

export const PROVING_GROUND_TRACK: TrackConfig = {
  id: '__dev_apex_proving_ground__',
  name: 'APEX PROVING GROUND',
  nameZh: 'APEX 综合试车场',
  theme: 'city',
  difficulty: 'MEDIUM',
  description: '38m 超宽综合试车场：集 1.2km 零曲率加速制动道、定圆漂移坪、连续 S 弯桩筒、发卡倾角弯与飞跃跳台于一体。',
  roadWidth: 38,
  maxBankDeg: 28,
  laps: 99,
  skyTopHex: '#0b1426',
  skyMidHex: '#172947',
  skyHorizonHex: '#3f5f8a',
  sunColorHex: '#ffd59e',
  fogColor: 0x101c30,
  fogDensity: 0.00038,
  railLeftColor: 0x38bdf8,
  railRightColor: 0xf59e0b,
  accentColorHex: '#38bdf8',
  asphaltTint: '#262d3a',
  points: buildPoints(),
  boostPads: [
    { t: 0.16, d: 7.5, length: 34, width: 7.5 },
    { t: 0.42, d: 0, length: 30, width: 8.0 },
    { t: 0.72, d: 0, length: 30, width: 8.0 },
    { t: 0.882, d: 0, length: 34, width: 8.5 },
  ],
  jumpRamps: [
    { tStart: 0.902, tEnd: 0.912, height: 4.2, widthRatio: 0.62 },
    { tStart: 0.95, tEnd: 0.96, height: 3.4, widthRatio: 0.56 },
  ],
  tunnelZones: [],
  coneClusters: [
    { t: 0.365, side: -1, count: 6 },
    { t: 0.405, side: 1, count: 6 },
    { t: 0.45, side: -1, count: 6 },
    { t: 0.495, side: 1, count: 6 },
  ],
};

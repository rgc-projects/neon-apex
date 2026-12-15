import { TRACK_CONFIGS } from '../config/tracks';
import { RaceRouteDef, TrackConfig } from '../types';

/**
 * Curated Batch 1 Reverse Circuits (v2.2.0):
 * 3 iconic circuits verified for reversed jump landing clearance, banking & AI flow.
 */
export const REVERSE_ROUTES: RaceRouteDef[] = [
  {
    id: 'neo-tokyo:reverse',
    trackId: 'neo-tokyo',
    direction: 'reverse',
    kind: 'circuit',
    mode: 'race',
    startT: 0,
    endT: 1,
    defaultLaps: 3,
    nameZh: '霓虹湾岸高速 · 逆向',
    nameEn: 'Neon Bayshore · Reverse',
    descZh: '反向攻克 30° 霓虹天际碗弯与高架立交，刹车点与连漂节奏全面重构。',
    descEn: 'Attack the 30° neon skyline bowl and highway ramps in reverse—every braking zone redefined.',
    tagZh: '逆向 3.85km',
    tagEn: 'REVERSE 3.85km',
    estimatedMinutes: 2,
  },
  {
    id: 'hyperion-bay:reverse',
    trackId: 'hyperion-bay',
    direction: 'reverse',
    kind: 'circuit',
    mode: 'race',
    startT: 0,
    endT: 1,
    defaultLaps: 3,
    nameZh: '海湾跨海大桥 · 逆向',
    nameEn: 'Hyperion Bridge · Reverse',
    descZh: '逆向冲刺黄金海岸悬索主塔，反切 34° 海湾巨碗与高速 S 弯。',
    descEn: 'Reverse sprint across the golden suspension bridge into the 34° ocean bowl.',
    tagZh: '逆向 4.16km',
    tagEn: 'REVERSE 4.16km',
    estimatedMinutes: 2,
  },
  {
    id: 'akina-touge:reverse',
    trackId: 'akina-touge',
    direction: 'reverse',
    kind: 'circuit',
    mode: 'race',
    startT: 0,
    endT: 1,
    defaultLaps: 3,
    nameZh: '苍松暗夜盘山道 · 逆向',
    nameEn: 'Shadow Pine Pass · Reverse',
    descZh: '下山道变身极限爬坡攻弯！反向迎战 4 连变速发卡，考验出弯加速衔接。',
    descEn: 'Downhill becomes an uphill touge climb—master 4 reverse hairpins with crisp exit torque.',
    tagZh: '逆向爬坡 3.68km',
    tagEn: 'REVERSE UPHILL',
    estimatedMinutes: 2,
  },
];

/**
 * Curated Batch 1 Solo Sector Time Trials (v2.2.0):
 * Open A->B race intervals defined on top of closed parent mega-tracks (zero spline slicing).
 * Includes a seam-wrapping sector (`apex-island:sector-volcano`: 0.88 -> 0.24) to showcase & verify wrap-around progress!
 */
export const SECTOR_ROUTES: RaceRouteDef[] = [
  {
    id: 'isle-of-man:sector-ridge',
    trackId: 'isle-of-man',
    direction: 'forward',
    kind: 'sector',
    mode: 'time-trial',
    startT: 0.04,
    endT: 0.115,
    checkpointFractions: [0.25, 0.5, 0.75],
    targetTimes: { gold: 56, silver: 64, bronze: 76 },
    defaultLaps: 1,
    nameZh: '星穹山脊 · 极速分段',
    nameEn: 'Astral Ridge · Speed Sector',
    descZh: '截取 60.7km 星穹环岛前段 4.55km 精华：高速起伏弯与长直道冲刺的黄金计时试炼。',
    descEn: '4.55km high-speed highlight carved from the 60.7km Astral GP—flowing crests and flat-out straights.',
    tagZh: '高速计时 4.5km',
    tagEn: 'SPEED SECTOR',
    estimatedMinutes: 1,
  },
  {
    id: 'super-akina:sector-serpentine',
    trackId: 'super-akina',
    direction: 'forward',
    kind: 'sector',
    mode: 'time-trial',
    startT: 0.25,
    endT: 0.42,
    checkpointFractions: [0.25, 0.5, 0.75],
    targetTimes: { gold: 66, silver: 75, bronze: 88 },
    defaultLaps: 1,
    nameZh: '极夜苍穹 · 蛇形发卡段',
    nameEn: 'Nightfall · Serpentine Sector',
    descZh: '直切 26.1km 极夜天道最燃 4.44km 连续 35° 高倾角悬崖急降与暗夜五连发卡。',
    descEn: '4.44km of 35° banked canyon plunges and five consecutive nightfall hairpins.',
    tagZh: '发卡计时 4.4km',
    tagEn: 'HAIRPIN SECTOR',
    estimatedMinutes: 1,
  },
  {
    id: 'aurora-fjord:sector-crown',
    trackId: 'aurora-fjord',
    direction: 'forward',
    kind: 'sector',
    mode: 'time-trial',
    startT: 0.14,
    endT: 0.34,
    checkpointFractions: [0.25, 0.5, 0.75],
    targetTimes: { gold: 64, silver: 74, bronze: 88 },
    defaultLaps: 1,
    nameZh: '极光星湾 · 极冠迷宫段',
    nameEn: 'Aurora Fjord · Crown Sector',
    descZh: '在绚烂北极光下精准连穿 4.16km 玄武岩峡湾发卡臂，追求零擦墙丝滑漂移线。',
    descEn: 'Thread 4.16km of basalt fjord hairpins beneath the northern lights for a clean gold run.',
    tagZh: '连漂计时 4.2km',
    tagEn: 'DRIFT SECTOR',
    estimatedMinutes: 1,
  },
  {
    id: 'apex-island:sector-volcano',
    trackId: 'apex-island',
    direction: 'forward',
    kind: 'sector',
    mode: 'time-trial',
    startT: 0.88,
    endT: 0.24,
    checkpointFractions: [0.25, 0.5, 0.75],
    targetTimes: { gold: 58, silver: 67, bronze: 80 },
    defaultLaps: 1,
    nameZh: '极境环岛 · 跨海冲刺段',
    nameEn: 'Apex Island · Coastal Sprint',
    descZh: '从环岛冲刺直道飞跃入海港、跨海悬索桥直抵火山峠前段，4.28km 全能节奏考验。',
    descEn: '4.28km all-round sprint across the marina jump, harbor straight, and suspension bridge.',
    tagZh: '综合计时 4.3km',
    tagEn: 'SPRINT SECTOR',
    estimatedMinutes: 1,
  },
];

/**
 * Lightweight Onboarding License Challenge (v2.2.0):
 * Covers braking, cornering, and 3 clean drifts; unlocks the first shared metallic paint & thruster pack!
 */
export const LICENSE_ROUTE: RaceRouteDef = {
  id: 'neo-tokyo:license-01',
  trackId: 'neo-tokyo',
  direction: 'forward',
  kind: 'sector',
  mode: 'license',
  startT: 0.0,
  endT: 0.78,
  checkpointFractions: [0.33, 0.66],
  licenseGoals: {
    minDrifts: 3,
    maxHeavyWallHits: 2,
    targetTimeSec: 85,
  },
  defaultLaps: 1,
  nameZh: '霓虹湾岸 · 车手驾照试炼',
  nameEn: 'Neon Bayshore · Driver License',
  descZh: '3.0km 新手进阶考核：掌握减速入弯与点刹漂移，完成 3 次有效漂移且重撞 ≤ 2 次并在 85 秒内冲线，立即解锁「幻影星银」涂装！',
  descEn: '3.0km skill test: complete 3 charged drifts with <= 2 heavy wall hits within 85s to unlock the Silver Frost paint & plasma flame!',
  tagZh: '驾照考核 3.0km',
  tagEn: 'LICENSE TEST',
  estimatedMinutes: 1,
};

export const SECTOR_ROUTE_IDS = SECTOR_ROUTES.map((r) => r.id);

export function buildForwardCircuitRoute(cfg: TrackConfig): RaceRouteDef {
  const estMin =
    cfg.id === 'isle-of-man'
      ? 10
      : cfg.id === 'super-akina'
        ? 5
        : cfg.id === 'aurora-fjord'
          ? 4
          : cfg.id === 'apex-island'
            ? 3
            : 2;
  return {
    id: `${cfg.id}:forward`,
    trackId: cfg.id,
    direction: 'forward',
    kind: 'circuit',
    mode: 'race',
    startT: 0,
    endT: 1,
    defaultLaps: cfg.laps,
    nameZh: cfg.nameZh,
    nameEn: cfg.name,
    descZh: cfg.description,
    descEn: cfg.description,
    tagZh: `${cfg.laps} 圈竞速`,
    tagEn: `${cfg.laps}L RACE`,
    estimatedMinutes: estMin,
  };
}

export function getAllRoutes(): RaceRouteDef[] {
  return [
    ...TRACK_CONFIGS.map(buildForwardCircuitRoute),
    ...REVERSE_ROUTES,
    ...SECTOR_ROUTES,
    LICENSE_ROUTE,
  ];
}

export function getRouteById(routeId: string): RaceRouteDef | undefined {
  return getAllRoutes().find((r) => r.id === routeId);
}

export function getTrackConfigById(trackId: string): TrackConfig {
  return TRACK_CONFIGS.find((t) => t.id === trackId) ?? TRACK_CONFIGS[0];
}

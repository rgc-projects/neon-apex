export type AchievementCategory = 'career' | 'skill' | 'conquest' | 'mastery';

export interface AchievementDef {
  id: string;
  rewardCr: number;
  category: AchievementCategory;
  icon: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'NA001',
    rewardCr: 10_000,
    category: 'career',
    icon: '🏁',
    nameZh: '引擎点火',
    nameEn: 'Ignition',
    descZh: '完成任意一场正式比赛、分段计时或驾照试炼',
    descEn: 'Complete any official race, sector time trial, or license test',
  },
  {
    id: 'NA002',
    rewardCr: 20_000,
    category: 'career',
    icon: '🪪',
    nameZh: '合格车手',
    nameEn: 'Licensed Driver',
    descZh: '通过车手驾照试炼',
    descEn: 'Pass the Driver License test',
  },
  {
    id: 'NA003',
    rewardCr: 15_000,
    category: 'career',
    icon: '🥉',
    nameZh: '初登领奖台',
    nameEn: 'First Podium',
    descZh: '在任意正式比赛中获得前 3 名',
    descEn: 'Finish Top 3 in any official race',
  },
  {
    id: 'NA004',
    rewardCr: 20_000,
    category: 'career',
    icon: '🏆',
    nameZh: '方格旗',
    nameEn: 'Checkered Flag',
    descZh: '在任意正式比赛中夺得第 1 名',
    descEn: 'Win 1st place in any official race',
  },
  {
    id: 'NA005',
    rewardCr: 25_000,
    category: 'conquest',
    icon: '🔄',
    nameZh: '逆向征服',
    nameEn: 'Reverse Conqueror',
    descZh: '在任意逆向赛道正赛夺得第 1 名',
    descEn: 'Win 1st place on any reverse circuit',
  },
  {
    id: 'NA006',
    rewardCr: 15_000,
    category: 'skill',
    icon: '⚡',
    nameZh: '极速突破',
    nameEn: '300 KM/H Club',
    descZh: '单场正式赛最高时速达到 300 km/h',
    descEn: 'Reach 300 km/h top speed in an official run',
  },
  {
    id: 'NA007',
    rewardCr: 20_000,
    category: 'skill',
    icon: '💨',
    nameZh: '横向艺术',
    nameEn: 'Sideways Art',
    descZh: '单次连续漂移距离达到 150 米',
    descEn: 'Hold a single continuous drift for 150 m',
  },
  {
    id: 'NA008',
    rewardCr: 20_000,
    category: 'skill',
    icon: '🔥',
    nameZh: '连续滑移',
    nameEn: 'Drift Chain',
    descZh: '单场正式赛完成至少 10 次有效漂移',
    descEn: 'Complete 10+ drifts in a single official run',
  },
  {
    id: 'NA009',
    rewardCr: 30_000,
    category: 'conquest',
    icon: '🏔️',
    nameZh: '山道大师',
    nameEn: '72-Hairpin Master',
    descZh: '在《赤崖 72 拐天路》正赛夺得第 1 名',
    descEn: 'Win 1st place on Crimson 72 Hairpins',
  },
  {
    id: 'NA010',
    rewardCr: 35_000,
    category: 'conquest',
    icon: '🌙',
    nameZh: '极夜之巅',
    nameEn: 'King of Midnight Pass',
    descZh: '在《极夜秋名山》正赛夺得第 1 名',
    descEn: 'Win 1st place on Super Akina Midnight Pass',
  },
  {
    id: 'NA011',
    rewardCr: 35_000,
    category: 'conquest',
    icon: '🌊',
    nameZh: '耐力试炼',
    nameEn: 'Endurance Finisher',
    descZh: '完赛 60.72 km《星穹环岛耐力赛》',
    descEn: 'Finish the 60.72 km Astral Island Endurance GP',
  },
  {
    id: 'NA012',
    rewardCr: 20_000,
    category: 'conquest',
    icon: '⏱️',
    nameZh: '黄金分秒',
    nameEn: 'Golden Split',
    descZh: '在任意分段计时赛夺得金牌',
    descEn: 'Earn Gold medal in any sector time trial',
  },
  {
    id: 'NA013',
    rewardCr: 60_000,
    category: 'conquest',
    icon: '👑',
    nameZh: '时间征服者',
    nameEn: 'Time Conqueror',
    descZh: '全部 8 条分段计时赛均夺得金牌',
    descEn: 'Earn Gold medal in all 8 sector time trials',
  },
  {
    id: 'NA014',
    rewardCr: 30_000,
    category: 'mastery',
    icon: '🔧',
    nameZh: '机械工程师',
    nameEn: 'Master Mechanic',
    descZh: '任意单车全部 6 个机械改装槽均装备升级件',
    descEn: 'Equip upgraded parts in all 6 mechanical slots on any car',
  },
  {
    id: 'NA015',
    rewardCr: 35_000,
    category: 'mastery',
    icon: '⭐',
    nameZh: '巅峰专精',
    nameEn: 'Peak Mastery',
    descZh: '任意单车熟练度 XP 达到 3,000',
    descEn: 'Reach 3,000 mastery XP on any car',
  },
  {
    id: 'NA016',
    rewardCr: 45_000,
    category: 'conquest',
    icon: '🌐',
    nameZh: '环游赛道',
    nameEn: 'World Tour',
    descZh: '全部 11 条正向大地图均完赛至少 1 次',
    descEn: 'Complete all 11 forward circuits at least once',
  },
  {
    id: 'NA017',
    rewardCr: 45_000,
    category: 'skill',
    icon: '💎',
    nameZh: '原厂之魂',
    nameEn: 'Purist Spirit',
    descZh: '驾驶原厂未改装车在车神难度 + 硬核手控 + 0 辅助下夺冠',
    descEn: 'Win 1st place in a Stock car on Apex AI with Manual steering & 0 assists',
  },
  {
    id: 'NA018',
    rewardCr: 60_000,
    category: 'mastery',
    icon: '🏎️',
    nameZh: '霓虹传奇',
    nameEn: 'Neon Legend',
    descZh: '使用全部 5 辆超跑各赢得至少 1 场胜利',
    descEn: 'Score at least 1 victory with all 5 supercars',
  },
];

const BY_ID = new Map<string, AchievementDef>(ACHIEVEMENTS.map((a) => [a.id, a]));

export function isValidAchievementId(id: string): boolean {
  return BY_ID.has(id);
}

export function getAchievementDef(id: string): AchievementDef | undefined {
  return BY_ID.get(id);
}

export function getAchievementReward(id: string): number {
  return BY_ID.get(id)?.rewardCr ?? 0;
}

export function totalAchievementCredits(unlocked: readonly string[]): number {
  let sum = 0;
  for (const id of unlocked) sum += getAchievementReward(id);
  return sum;
}

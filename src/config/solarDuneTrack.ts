import { TrackConfig } from '../types';

/**
 * Solar Dune Mirage (`solar-dune`, ~5.4 km, Futuristic Sunlit Sahara Desert & Glass Pyramid Biome).
 * Bright high-contrast daylight supercar speedway:
 * - Wide 31m obsidian-charcoal asphalt carving through luminous golden sand dunes & turquoise mirror oasis
 * - Signature drive-through Grand Solar Glass Pyramid atrium on the main straight followed by a courtyard jump ramp
 * - Rollercoaster dune elevation waves (12m..46m), 32° Oasis Mirror Bowl, hovering energy obelisk S-curves,
 *   horizon twin pyramids & desert canal jump
 * - Strict geometry safety: minSep3D >> 180m, smooth banking & elevation, zero overlap between pads & ramps
 */
export const SOLAR_DUNE_TRACK: TrackConfig = {
  id: 'solar-dune',
  name: 'SOLAR DUNE MIRAGE',
  nameZh: '未来沙海 · 黄金金字塔',
  theme: 'dune',
  difficulty: 'MEDIUM',
  description:
    '炙热晴空下的 5.65km 科幻黄金沙海赛道！31m 超宽赛道直穿巨型透明玻璃金字塔中庭并飞跃绿洲水镜，融合沙丘过山车大起伏、32° 绿洲碧湖大碗弯与悬浮霓虹方尖碑高速 S 弯，极速爽感拉满。',
  roadWidth: 31,
  maxBankDeg: 32,
  laps: 3,
  // Vivid Sahara zenith azure -> warm desert sky -> radiant golden sand horizon
  skyTopHex: '#0e52ad',
  skyMidHex: '#4697e8',
  skyHorizonHex: '#fbe0a2',
  sunColorHex: '#fff7d6',
  fogColor: 0xe6c182,
  fogDensity: 0.00026,
  railLeftColor: 0xfacc15,
  railRightColor: 0x22d3ee,
  accentColorHex: '#facc15',
  asphaltTint: '#22262f',
  points: [
    // Sector 1: Start/Finish Straight -> Drive straight through the Grand Glass Pyramid Atrium (z = -240..-400)
    { x: 0, y: 22, z: 0, inwardBankDeg: 0 },
    { x: 0, y: 22, z: -260, inwardBankDeg: 0 },
    { x: 0, y: 22, z: -560, inwardBankDeg: 0 },

    // Sector 2: Dune Crest Rollercoaster & Sweeping 20° High-Speed Right onto Oasis Overlook
    { x: 35, y: 34, z: -800, inwardBankDeg: 14 },
    { x: 185, y: 44, z: -960, inwardBankDeg: 22 },
    { x: 430, y: 42, z: -1010, inwardBankDeg: 16 },
    { x: 700, y: 30, z: -950, inwardBankDeg: 8 },

    // Turn 2: Iconic 32° Oasis Mirror Bowl (wide 180° banked sweep encircling the turquoise oasis lake!)
    { x: 960, y: 20, z: -830, inwardBankDeg: 30 },
    { x: 1110, y: 15, z: -610, inwardBankDeg: 32 },
    { x: 1055, y: 14, z: -365, inwardBankDeg: 32 },
    { x: 855, y: 16, z: -230, inwardBankDeg: 26 },

    // Sector 3: Hovering Obelisk Corridor — Flowing High-Speed Dune S-Curves
    { x: 640, y: 24, z: -180, inwardBankDeg: 14 },
    { x: 470, y: 28, z: -30, inwardBankDeg: 20 },
    { x: 560, y: 20, z: 185, inwardBankDeg: 18 },
    { x: 785, y: 16, z: 335, inwardBankDeg: 16 },
    { x: 930, y: 20, z: 535, inwardBankDeg: 18 },

    // Turn 5: Twin-Pyramids 26° Sweeping Amphitheater Hairpin Right
    { x: 890, y: 26, z: 775, inwardBankDeg: 26 },
    { x: 695, y: 30, z: 920, inwardBankDeg: 26 },
    { x: 465, y: 32, z: 865, inwardBankDeg: 22 },

    // Sector 4: Mirage Canal Turbo Sprint (Jump Ramp #2 cresting over the glowing oasis canal!)
    { x: 255, y: 30, z: 730, inwardBankDeg: 0 },
    { x: 85, y: 26, z: 560, inwardBankDeg: 8 },

    // Turn 6: Final 18° Sweeper aligning directly toward the Grand Glass Pyramid on the main straight
    { x: -16, y: 23, z: 375, inwardBankDeg: 18 },
    { x: 0, y: 22, z: 195, inwardBankDeg: 0 },
  ],
  boostPads: [
    // Inside the Grand Glass Pyramid Atrium -> launches cleanly into Jump Ramp #1!
    { t: 0.056, d: 0, length: 38, width: 8.4 },
    // Entering the 32° Oasis Mirror Bowl
    { t: 0.255, d: 0, length: 34, width: 8.0 },
    // Obelisk S-curve exit sling
    { t: 0.488, d: -2.8, length: 34, width: 7.8 },
    // Approaching Twin-Pyramids amphitheater
    { t: 0.625, d: 0, length: 34, width: 8.0 },
    // Mirage Canal launch boost
    { t: 0.802, d: 0, length: 36, width: 8.2 },
    // Final sprint toward the start/finish gantry
    { t: 0.948, d: 0, length: 38, width: 8.4 },
  ],
  jumpRamps: [
    // Pyramid North Courtyard Jump (t=0.095..0.111) — clear of pyramid gate & Turn 1!
    { tStart: 0.095, tEnd: 0.111, height: 3.6, widthRatio: 0.64 },
    // Mirage Canal Desert Jump (t=0.838..0.854) — clear of boost pad (0.802) & final bend!
    { tStart: 0.838, tEnd: 0.854, height: 3.5, widthRatio: 0.64 },
  ],
  // Open daylight glass pyramid structure (no dark concrete tunnel vault!)
  tunnelZones: [],
  coneClusters: [
    { t: 0.165, side: -1, count: 6 },
    { t: 0.345, side: -1, count: 6 },
    { t: 0.535, side: 1, count: 6 },
    { t: 0.720, side: -1, count: 6 },
    { t: 0.905, side: 1, count: 6 },
  ],
};

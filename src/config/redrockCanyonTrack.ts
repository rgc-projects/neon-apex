import { TrackConfig } from '../types';

/**
 * Solar Redrock Canyon (`redrock-canyon`, ~5.0 km, Daytime Desert Canyon Biome).
 * First bright sunlit daytime circuit in NEON APEX:
 * - Wide 30m high-contrast charcoal highway cutting through layered terracotta sandstone mesas & natural rock arches
 * - Beginner-friendly sweeping high-speed drift corners (10°–28° banking), canyon floor S-curves,
 *   sunlit stone arch tunnel & twin desert mesa jump ramps with generous landing runoff
 * - Strict geometry clearance: minSep3D >> 140m, smooth elevation profile (6m..44m), zero overlap between pads/ramps/tunnels
 */
export const REDROCK_CANYON_TRACK: TrackConfig = {
  id: 'redrock-canyon',
  name: 'SOLAR REDROCK CANYON',
  nameZh: '烈日红岩峡谷',
  theme: 'canyon',
  difficulty: 'MEDIUM',
  description:
    '晴空烈日下的 5.0km 宽阔红岩大峡谷！30m 宽畅柏油大道穿越层状红砂岩绝壁与天然巨拱，融合大半径流畅高速漂移弯、28° 日光红岩巨碗与峡谷飞跃直道，新手易上手、高手可贴壁连漂。',
  roadWidth: 30,
  maxBankDeg: 28,
  laps: 3,
  // Bright sunlit desert sky (deep cobalt zenith -> vivid azure -> warm golden sandstone horizon)
  skyTopHex: '#1558b0',
  skyMidHex: '#4f9be8',
  skyHorizonHex: '#f6c28b',
  sunColorHex: '#fff5d6',
  fogColor: 0xdca574,
  fogDensity: 0.00032,
  railLeftColor: 0xf97316,
  railRightColor: 0x38bdf8,
  accentColorHex: '#f97316',
  // Restrained dark charcoal asphalt per AGENTS.md lighting invariant (vivid contrast against red sandstone!)
  asphaltTint: '#252830',
  points: [
    // Sector 1: Sunlit Mesa Start/Finish Straight (Northbound, Y=24m)
    { x: 0, y: 24, z: 0, inwardBankDeg: 0 },
    { x: 0, y: 24, z: -360, inwardBankDeg: 0 },

    // Turn 1: Sweeping 18° High-Speed Sandstone Right Sweeper (wide forgiving entry!)
    { x: 42, y: 25, z: -560, inwardBankDeg: 18 },
    { x: 190, y: 28, z: -690, inwardBankDeg: 20 },
    { x: 390, y: 31, z: -720, inwardBankDeg: 14 },

    // Sector 2: High Redrock Arch Plateau Sprint (Jump Ramp #1 with long flat landing!)
    { x: 660, y: 36, z: -700, inwardBankDeg: 0 },
    { x: 920, y: 40, z: -640, inwardBankDeg: 0 },

    // Turn 2: Iconic 28° Sunbowl Redrock 180° Sweeping Bowl Right (sustained Tier-3 drift!)
    { x: 1120, y: 38, z: -530, inwardBankDeg: 28 },
    { x: 1210, y: 32, z: -350, inwardBankDeg: 28 },
    { x: 1125, y: 25, z: -170, inwardBankDeg: 26 },

    // Sector 3: Downhill Canyon Plunge into Flowing Desert S-Curves
    { x: 940, y: 18, z: -90, inwardBankDeg: 10 },
    { x: 750, y: 13, z: -150, inwardBankDeg: 16 },
    { x: 560, y: 10, z: -55, inwardBankDeg: 18 },
    { x: 520, y: 8, z: 145, inwardBankDeg: 14 },

    // Sector 4: Canyon Floor Redstone Arch Tunnel Straight (cool shadow contrast -> bright sunlight burst!)
    { x: 640, y: 8, z: 335, inwardBankDeg: 10 },
    { x: 820, y: 10, z: 480, inwardBankDeg: 0 },
    { x: 930, y: 13, z: 650, inwardBankDeg: 16 },

    // Turn 5: Wide 24° South Mesa Hairpin Right (scenic double-mesa amphitheater)
    { x: 870, y: 17, z: 855, inwardBankDeg: 24 },
    { x: 665, y: 20, z: 950, inwardBankDeg: 24 },
    { x: 455, y: 22, z: 875, inwardBankDeg: 20 },

    // Sector 5: Desert Valley Turbo Climb (Jump Ramp #2 across Redrock Gulch!)
    { x: 250, y: 25, z: 755, inwardBankDeg: 0 },
    { x: 85, y: 26, z: 605, inwardBankDeg: 12 },

    // Turn 6: Final 16° Canyon Bend onto Main Start/Finish Straight
    { x: -12, y: 25, z: 410, inwardBankDeg: 16 },
    { x: 0, y: 24, z: 215, inwardBankDeg: 0 },
  ],
  boostPads: [
    { t: 0.032, d: 0, length: 34, width: 8.0 },
    { t: 0.195, d: 0, length: 32, width: 7.8 },
    { t: 0.435, d: -3.0, length: 32, width: 7.6 },
    { t: 0.575, d: 0, length: 34, width: 8.0 },
    { t: 0.790, d: 2.8, length: 32, width: 7.6 },
    { t: 0.942, d: 0, length: 36, width: 8.2 },
  ],
  jumpRamps: [
    // Plateau crest jump (t=0.228..0.244) — well clear of pads (0.195) and Turn 2 (0.28+)
    { tStart: 0.228, tEnd: 0.244, height: 3.6, widthRatio: 0.64 },
    // Desert gulch jump (t=0.835..0.851) — well clear of pads (0.790 / 0.942) and final bend
    { tStart: 0.835, tEnd: 0.851, height: 3.5, widthRatio: 0.62 },
  ],
  tunnelZones: [
    // Natural carved redstone mountain tunnel (t=0.545..0.608)
    { tStart: 0.545, tEnd: 0.608 },
  ],
  coneClusters: [
    { t: 0.115, side: -1, count: 6 },
    { t: 0.315, side: -1, count: 6 },
    { t: 0.475, side: 1, count: 6 },
    { t: 0.705, side: -1, count: 6 },
    { t: 0.895, side: 1, count: 6 },
  ],
};

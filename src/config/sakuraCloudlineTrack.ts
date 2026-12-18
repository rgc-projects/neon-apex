import { ControlPointDef, TrackConfig } from '../types';

/**
 * Generates the Sakura Cloudline Winding Mountain Climb Circuit (~5.35 km):
 * - Valley Sakura Village launch avenue (y = 14m)
 * - 3 sweeping terraced Hakone / Irohazaka style cherry-blossom switchbacks climbing +124m up to y = 138m!
 * - Every hairpin & sweeping bend built from tangent-matched constant-radius circular arcs with tapered banking (zero ripples!)
 * - Cloud-Sea Pagoda Summit Terrace (y = 138m) gazing across floating clouds toward distant snow-capped Mt. Fuji
 * - Flowing western mountain-ridge downhill S-bends descending back to the valley village (138m -> 14m)
 */
function buildSakuraMountainPoints(): ControlPointDef[] {
  const pts: ControlPointDef[] = [];
  const push = (x: number, y: number, z: number, inwardBankDeg?: number) => {
    const p: ControlPointDef = {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      z: Math.round(z * 10) / 10,
    };
    if (inwardBankDeg !== undefined) p.inwardBankDeg = inwardBankDeg;
    pts.push(p);
  };

  /** Smooth constant-radius circular arc with gentle cosine elevation and smooth banking taper */
  const pushArc = (
    cx: number,
    cz: number,
    r: number,
    a0: number,
    a1: number,
    steps: number,
    y0: number,
    y1: number,
    peakBankDeg: number,
    includeFirst = false
  ) => {
    const startK = includeFirst ? 0 : 1;
    for (let k = startK; k <= steps; k++) {
      const f = k / steps;
      const a = a0 + f * (a1 - a0);
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const y = y0 + (y1 - y0) * (0.5 - 0.5 * Math.cos(f * Math.PI));
      const bank = Math.round(peakBankDeg * (0.45 + 0.55 * Math.sin(f * Math.PI)));
      push(x, y, z, bank);
    }
  };

  // 1. VALLEY SAKURA VILLAGE START STRAIGHT (heading pure -Z at y = 14m)
  push(0, 14, 0, 0);
  push(0, 14, -100, 0);
  push(0, 16, -205, 0);

  // 2. TIER 1 CLIMB: Smooth 90° Right Sweep EAST (center (125, -205), R = 125m, a: π -> 1.5π, y: 16 -> 32m)
  pushArc(125, -205, 125, Math.PI, Math.PI * 1.5, 6, 16, 32, 20);
  // Tier 1 East Climbing Terrace (z = -330, heading pure +X EAST, y: 32 -> 48m)
  push(240, 37, -330, 0);
  push(355, 43, -330, 0);
  push(465, 48, -330, 0);

  // 3. SWITCHBACK #1 (180° Sweeping LEFT Hairpin climbing to Tier 2, center (465, -455), R = 125m!)
  pushArc(465, -455, 125, Math.PI * 0.5, -Math.PI * 0.5, 9, 48, 70, 24);
  // Tier 2 West Climbing Terrace (z = -580, heading pure -X WEST, y: 70 -> 86m, overlooking Tier 1!)
  push(345, 75, -580, 0);
  push(225, 81, -580, 0);
  push(110, 86, -580, 0);

  // 4. SWITCHBACK #2 (180° Sweeping RIGHT Hairpin climbing to Tier 3, center (110, -705), R = 125m!)
  pushArc(110, -705, 125, Math.PI * 0.5, Math.PI * 1.5, 9, 86, 108, 24);
  // Tier 3 East Climbing Terrace (z = -830, heading pure +X EAST, y: 108 -> 122m)
  push(230, 113, -830, 0);
  push(350, 118, -830, 0);
  push(465, 122, -830, 0);

  // 5. SWITCHBACK #3 (180° Sweeping LEFT Hairpin climbing to Cloud-Sea Summit!, center (465, -960), R = 130m!)
  pushArc(465, -960, 130, Math.PI * 0.5, -Math.PI * 0.5, 9, 122, 138, 24);

  // 6. CLOUD-SEA SUMMIT SANCTUARY TERRACE (y = 138m! Pagoda & Shrine Overlook framing distant Mt. Fuji!)
  push(320, 138, -1090, 0);
  push(175, 138, -1090, 0);
  push(30, 138, -1090, 0);
  push(-115, 138, -1090, 0);
  push(-235, 136, -1090, 0);

  // 7. WESTERN RIDGE DOWNHILL DESCENT (y: 136m -> 14m through smooth flowing mountain ridge curves!)
  // Smooth 90° Left Sweep SOUTH (center (-235, -950), R = 140m, a: -0.5π -> -π -> heading pure +Z SOUTH!)
  pushArc(-235, -950, 140, -Math.PI * 0.5, -Math.PI, 7, 136, 118, 22);
  // Flowing Downhill Mountain Ridge (smooth cosine S-sweep west & back toward x = -280, y: 118 -> 16m)
  const ridgeZ0 = -810;
  const ridgeZ1 = 135;
  const ridgeSteps = 10;
  for (let k = 1; k <= ridgeSteps; k++) {
    const f = k / ridgeSteps;
    const z = ridgeZ0 + f * (ridgeZ1 - ridgeZ0);
    // Smoothly glides from x = -375 -> -425 -> -280 with zero derivative at both ends!
    const xBase = -375 + 95 * (0.5 - 0.5 * Math.cos(f * Math.PI));
    const xS = -48 * Math.sin(f * Math.PI * 2) * Math.sin(f * Math.PI);
    const y = 118 - 102 * (0.5 - 0.5 * Math.cos(f * Math.PI));
    push(xBase + xS, y, z, Math.round(14 * Math.abs(Math.sin(f * Math.PI * 2))));
  }

  // 8. SILKY VALLEY RETURN BOWL (exact constant-radius 180° left sweep back to x = 0 heading pure -Z!)
  // Center (-140, 135), R = 140m: enters at (-280, 135) a = π heading pure +Z -> sweeps CCW to a = 0 (0, 135) heading pure -Z!
  pushArc(-140, 135, 140, Math.PI, 0, 10, 16, 14, 22);
  push(0, 14, 65, 0);

  return pts;
}

export const SAKURA_CLOUDLINE_TRACK: TrackConfig = {
  id: 'sakura-cloudline',
  name: 'SAKURA CLOUDLINE',
  nameZh: '樱吹雪 · 云海盘山道',
  theme: 'sakura',
  difficulty: 'MEDIUM',
  description:
    '蜿蜒攀升 124m 海拔的 5.4km 春日樱花盘山天路！从樱花谷底启程，连续攻克三层大倾角樱花发卡盘山廊道直抵 138m 云海五重塔山顶神社，远眺云端富士雪山后沿西壁山脊俯冲回谷，漫天樱吹雪与丝滑山道漂移节奏完美交融。',
  roadWidth: 27,
  maxBankDeg: 28,
  laps: 2,
  skyTopHex: '#3b82d6',
  skyMidHex: '#93c8f5',
  skyHorizonHex: '#fde4ef',
  sunColorHex: '#fff4d6',
  fogColor: 0xdcebf7,
  fogDensity: 0.00022,
  railLeftColor: 0xf472b6,
  railRightColor: 0x38bdf8,
  accentColorHex: '#f472b6',
  asphaltTint: '#262b36',
  points: buildSakuraMountainPoints(),
  boostPads: [
    // Valley sakura village launch straight
    { t: 0.028, d: 0, length: 42, width: 10 },
    // Tier 1 climb straight
    { t: 0.112, d: 0, length: 42, width: 9 },
    // Tier 2 west terrace climb
    { t: 0.258, d: 0, length: 42, width: 9 },
    // Tier 3 east terrace climb
    { t: 0.405, d: 0, length: 42, width: 9 },
    // Cloud-Sea Summit Sanctuary panorama straight
    { t: 0.565, d: 0, length: 48, width: 10 },
    // Western Ridge high-speed downhill plunge
    { t: 0.748, d: 0, length: 46, width: 10 },
    // Final Valley Bowl slingshot
    { t: 0.942, d: 0, length: 42, width: 10 },
  ],
  jumpRamps: [
    // Flat straightaway scenic summit jump on the 138m Cloud-Sea Terrace!
    { tStart: 0.588, tEnd: 0.600, height: 2.6, widthRatio: 0.56 },
  ],
  tunnelZones: [],
  coneClusters: [
    { t: 0.165, side: 1, count: 5 },
    { t: 0.312, side: -1, count: 5 },
    { t: 0.460, side: 1, count: 5 },
    { t: 0.800, side: -1, count: 5 },
  ],
};

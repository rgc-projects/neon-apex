import { ControlPointDef, TrackConfig } from '../types';

/**
 * Generates the signature Neon Sky-Park Roller Coaster Circuit (~5.7 km):
 * - True 360° vertical circular loop (radius 64m, apex 146m, 44m lateral lane offset so entry/exit pass cleanly side-by-side)
 * - Double roller-coaster camelback airtime hills
 * - 360° ascending high-G sky helix (climbing from 24m to 92m with 68m vertical deck clearance)
 * - High-altitude neon sky-bridge plunge & sweeping Starlight Bay finish bowl
 */
function buildApexCoasterPoints(): ControlPointDef[] {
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

  // 1. Starlight Launch Straight (level grid framing the monumental 360° Vertical Loop dead-ahead!)
  push(0, 18, 0, 0);
  push(0, 18, -110, 0);
  push(0, 18, -220, 0);
  push(0, 18, -330, 0);

  // 2. TRUE 360° VERTICAL ROLLER-COASTER LOOP (zCenter = -450, baseY = 18, Ry = 64m -> apex 146m, lateral shift 44m!)
  const loopZ = -450;
  const loopBaseY = 18;
  const loopRz = 66;
  const loopRy = 64;
  const lateralShift = 44;
  const loopSteps = 16;
  for (let k = 0; k <= loopSteps; k++) {
    const frac = k / loopSteps;
    const theta = frac * Math.PI * 2;
    const x = lateralShift * (frac - Math.sin(theta) / (Math.PI * 2));
    const y = loopBaseY + loopRy * (1 - Math.cos(theta));
    const z = loopZ - loopRz * Math.sin(theta);
    push(x, y, z, 0);
  }

  // 3. Post-Loop Exit Straight + Camelback Airtime Crest curving smoothly EAST into the Sky Helix
  push(44, 18, -575, 0);
  push(44, 48, -700, 0);
  push(52, 68, -825, 6);
  push(105, 44, -945, 18);
  push(220, 26, -1010, 22);
  push(375, 42, -1020, 14);
  push(535, 28, -1000, 10);

  // 4. 360° ASCENDING SKY-PARK HELIX SPIRAL (center (695, -805), R = 185m, enters & exits pure EAST at a = 3π/2!)
  const helixCx = 695;
  const helixCz = -805;
  const helixR = 185;
  const helixSteps = 14;
  const aStart = Math.PI * 1.5; // (695, -990), tangent = (+1, 0) pure EAST
  const aSweep = Math.PI * 2.0; // Full 360° clockwise climb -> exits (695, -990) pure EAST at y = 92m!
  for (let k = 0; k <= helixSteps; k++) {
    const f = k / helixSteps;
    const a = aStart + f * aSweep;
    const x = helixCx + Math.cos(a) * helixR;
    const z = helixCz + Math.sin(a) * helixR;
    const y = 24 + f * 68; // 68m vertical deck clearance between overlapping helix turns!
    push(x, y, z, 32);
  }

  // 5. High-Altitude Sky-Bridge Plunge & Sweeping Starlight Bay Return Bowl
  push(885, 94, -975, 18);
  push(1015, 86, -845, 26);
  push(1030, 74, -640, 24);
  push(930, 68, -420, 20);
  push(740, 64, -255, 14);
  push(520, 60, -155, 10);
  push(320, 42, -45, 18);
  push(255, 22, 115, 26);
  push(205, 18, 270, 30);
  push(88, 18, 330, 28);
  push(8, 18, 245, 18);
  push(0, 18, 125, 0);

  return pts;
}

export const APEX_COASTER_TRACK: TrackConfig = {
  id: 'apex-coaster',
  name: 'APEX SKY COASTER',
  nameZh: '星穹过山车 · 360° 立体回环',
  theme: 'coaster',
  difficulty: 'HARD',
  description:
    '霓虹星空主题乐园中的 360° 立体过山车超跑天路！起步直道正面冲入 146m 高空真 360° 垂直大回环体验全倒置失重狂飙，随后飞越驼峰高坡、盘旋 360° 升空螺旋塔并俯冲星穹高架，尽享极限重力与霓虹摩天轮夜景。',
  roadWidth: 26,
  maxBankDeg: 34,
  laps: 2,
  useParallelTransport: true,
  skyTopHex: '#06091c',
  skyMidHex: '#151842',
  skyHorizonHex: '#3b1d5e',
  sunColorHex: '#f472b6',
  fogColor: 0x111233,
  fogDensity: 0.00024,
  railLeftColor: 0x00f0ff,
  railRightColor: 0xff2a9d,
  accentColorHex: '#ff2a9d',
  asphaltTint: '#1a1e30',
  points: buildApexCoasterPoints(),
  boostPads: [
    // Loop-entry super boost pad (ensures 360+ km/h blasting into the 360° vertical loop!)
    { t: 0.052, d: 0, length: 58, width: 12 },
    // Immediate post-loop straight pad (also acts as Reverse-mode loop-entry launcher!)
    { t: 0.168, d: 0, length: 54, width: 12 },
    // Camelback valley turbo
    { t: 0.305, d: 0, length: 44, width: 10 },
    // 360° Sky Helix mid-climb boost
    { t: 0.495, d: -2, length: 44, width: 9 },
    // High-altitude Sky-Bridge plunge turbo
    { t: 0.725, d: 0, length: 48, width: 10 },
    // Final Starlight Bowl slingshot
    { t: 0.915, d: 0, length: 46, width: 10 },
  ],
  jumpRamps: [
    // Flat straightaway airtime jump on the southern skyway plunge (well clear of loop & helix!)
    { tStart: 0.775, tEnd: 0.792, height: 3.0, widthRatio: 0.58 },
  ],
  tunnelZones: [],
  coneClusters: [
    { t: 0.255, side: 1, count: 5 },
    { t: 0.655, side: -1, count: 5 },
    { t: 0.865, side: 1, count: 5 },
  ],
};

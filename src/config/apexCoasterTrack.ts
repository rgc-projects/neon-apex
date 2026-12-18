import { ControlPointDef, TrackConfig } from '../types';

/**
 * Generates the signature Neon Sky-Park Roller Coaster Circuit (~5.6 km):
 * - True 360° vertical circular loop (radius 64m, apex 146m, 44m lateral lane offset so entry/exit pass cleanly side-by-side)
 * - Silky parametric circular arcs on EVERY sweeping bend so banking & curvature stay glass-smooth (zero road ripples!)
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
  push(0, 18, -320, 0);
  push(0, 18, -392, 0); // Close lead-in anchor eliminates Catmull-Rom dip entering the vertical loop!

  // 2. TRUE 360° VERTICAL ROLLER-COASTER LOOP (zCenter = -450, baseY = 18, Ry = 64m -> apex 146m, lateral shift 44m!)
  const loopZ = -450;
  const loopBaseY = 18;
  const loopRz = 66;
  const loopRy = 64;
  const lateralShift = 44;
  const loopSteps = 20;
  for (let k = 0; k <= loopSteps; k++) {
    const frac = k / loopSteps;
    const theta = frac * Math.PI * 2;
    const x = lateralShift * (frac - Math.sin(theta) / (Math.PI * 2));
    const y = loopBaseY + loopRy * (1 - Math.cos(theta));
    const z = loopZ - loopRz * Math.sin(theta);
    push(x, y, z, 0);
  }

  // 3. Post-Loop Exit Straight + Gentle Roller-Coaster Camelback Crest + Smooth Quarter-Circle Turn EAST!
  push(44, 18, -508, 0); // Close exit anchor eliminates Catmull-Rom dip exiting the loop!
  push(44, 24, -590, 0);
  push(44, 46, -685, 0);
  push(44, 62, -780, 0); // Smooth gentle camelback summit (heading pure -Z)
  push(44, 52, -855, 0);

  // Smooth 90° constant-radius circular arc (center (214, -855), R = 170m, heading -Z -> pure +X EAST!)
  const neCx = 214;
  const neCz = -855;
  const neR = 170;
  const neSteps = 6;
  for (let k = 1; k <= neSteps; k++) {
    const f = k / neSteps;
    const a = Math.PI + f * (Math.PI * 0.5); // π (west, heading -Z) -> 1.5π (north, heading +X)
    const x = neCx + Math.cos(a) * neR;
    const z = neCz + Math.sin(a) * neR;
    // Gentle smooth valley descent 52m -> 26m along the banked curve
    const y = 52 - 26 * (0.5 - 0.5 * Math.cos(f * Math.PI));
    push(x, y, z, 22);
  }

  // Level straight lead-in pure EAST along z = -1025 -> -990 into the 360° Sky Helix
  push(320, 26, -1025, 0);
  push(445, 25, -1015, 0);
  push(570, 24, -996, 4);

  // 4. 360° ASCENDING SKY-PARK HELIX SPIRAL (center (695, -805), R = 185m, enters & exits pure EAST at a = 3π/2!)
  const helixCx = 695;
  const helixCz = -805;
  const helixR = 185;
  const helixSteps = 16;
  const aStart = Math.PI * 1.5; // (695, -990), tangent = (+1, 0) pure EAST
  const aSweep = Math.PI * 2.0; // Full 360° clockwise climb -> exits (695, -990) pure EAST at y = 92m!
  for (let k = 0; k <= helixSteps; k++) {
    const f = k / helixSteps;
    const a = aStart + f * aSweep;
    const x = helixCx + Math.cos(a) * helixR;
    const z = helixCz + Math.sin(a) * helixR;
    const y = 24 + f * 68; // 68m vertical deck clearance between overlapping helix turns!
    push(x, y, z, 30);
  }

  // 5. High-Altitude Sky-Bridge Sweeping Eastern Arc (exact tangent-matched circle: center (695, -725), R = 265m!)
  // Enters at a = 1.5π (695, 92, -990) heading pure EAST -> exits at a = 2.20π (909.4, 70, -569.2) heading (-0.5878, +0.8090)!
  const skyCx = 695;
  const skyCz = -725;
  const skyR = 265;
  const exitAngle = Math.PI * 0.20; // 36°
  const skySteps = 9;
  for (let k = 1; k <= skySteps; k++) {
    const f = k / skySteps;
    const a = Math.PI * 1.5 + f * (Math.PI * 0.5 + exitAngle);
    const x = skyCx + Math.cos(a) * skyR;
    const z = skyCz + Math.sin(a) * skyR;
    const y = 92 - 22 * (0.5 - 0.5 * Math.cos(f * Math.PI)); // smooth 92m -> 70m descent
    push(x, y, z, 22);
  }

  // Exact tangent-aligned diagonal Skyway Plunge Straightaway (1008.5m straight from Sky Arc into Southern Bowl!)
  const plungeStartX = skyCx + Math.cos(exitAngle) * skyR;
  const plungeStartZ = skyCz + Math.sin(exitAngle) * skyR;
  const plungeDirX = -Math.sin(exitAngle);
  const plungeDirZ = Math.cos(exitAngle);
  const plungeLen = 1008.5;
  const plungeSteps = 9;
  for (let k = 1; k < plungeSteps; k++) {
    const f = k / plungeSteps;
    const dist = f * plungeLen;
    const x = plungeStartX + plungeDirX * dist;
    const z = plungeStartZ + plungeDirZ * dist;
    const y = 70 - 52 * (0.5 - 0.5 * Math.cos(f * Math.PI)); // glass-smooth cosine plunge 70m -> 18m!
    push(x, y, z, 0);
  }

  // 6. SILKY TANGENT-MATCHED SOUTHERN STARLIGHT BAY U-BOWL (center (175, 143.8), R = 175m!)
  // Exact tangent entry at a = 0.20π -> exact pure -Z tangent exit at a = π (x = 0, z = +143.8)!
  const bowlCx = 175;
  const bowlCz = 143.8;
  const bowlR = 175;
  const bowlSteps = 9;
  for (let k = 0; k <= bowlSteps; k++) {
    const f = k / bowlSteps;
    const a = exitAngle + f * (Math.PI - exitAngle);
    const x = bowlCx + Math.cos(a) * bowlR;
    const z = bowlCz + Math.sin(a) * bowlR;
    push(x, 18, z, 22);
  }

  // Clean level return straight directly into Start/Finish (0, 18, 0) heading pure -Z!
  push(0, 18, 72, 0);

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
    { t: 0.050, d: 0, length: 58, width: 12 },
    // Immediate post-loop straight pad (also acts as Reverse-mode loop-entry launcher!)
    { t: 0.178, d: 0, length: 54, width: 12 },
    // East straightaway turbo before Sky Helix
    { t: 0.310, d: 0, length: 44, width: 10 },
    // 360° Sky Helix mid-climb boost
    { t: 0.495, d: -2, length: 44, width: 9 },
    // High-altitude Sky-Bridge plunge turbo
    { t: 0.745, d: 0, length: 48, width: 10 },
    // Final Starlight Bowl slingshot
    { t: 0.915, d: 0, length: 46, width: 10 },
  ],
  jumpRamps: [
    // Flat straightaway airtime jump on the southern skyway plunge (well clear of loop & helix!)
    { tStart: 0.778, tEnd: 0.794, height: 3.0, widthRatio: 0.58 },
  ],
  tunnelZones: [],
  coneClusters: [
    { t: 0.255, side: 1, count: 5 },
    { t: 0.655, side: -1, count: 5 },
    { t: 0.875, side: 1, count: 5 },
  ],
};

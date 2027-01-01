import * as THREE from 'three';
import { isEntryCompatibilityActive } from '../settings/SettingsManager';

function worldAnisotropy(preferred: number, entryCap: number): number {
  return isEntryCompatibilityActive() ? Math.min(preferred, entryCap) : preferred;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// The concrete pattern is immutable. Keep each material's transform and GPU
// lifetime independent while reusing the 6,000-stroke source canvas.
let concreteCanvas: HTMLCanvasElement | undefined;
function drawConcrete(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#505968';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle weathered concrete mottling
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 58 + Math.floor(Math.random() * 58);
    ctx.fillStyle = `rgba(${v},${v + 4},${v + 10},0.16)`;
    ctx.fillRect(x, y, 3 + Math.random() * 6, 3 + Math.random() * 6);
  }

  // Vertical cast concrete panel seams & tie-rod dots
  ctx.strokeStyle = 'rgba(20,24,30,0.52)';
  ctx.lineWidth = 3;
  for (let x = 0; x < 512; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(22,26,32,0.42)';
  for (let x = 64; x < 512; x += 128) {
    for (let y = 64; y < 512; y += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Bottom road-grime darkening
  const grime = ctx.createLinearGradient(0, 0, 0, 512);
  grime.addColorStop(0, 'rgba(0,0,0,0.07)');
  grime.addColorStop(0.75, 'rgba(0,0,0,0)');
  grime.addColorStop(1, 'rgba(9,11,16,0.46)');
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, 512, 512);

  return canvas;
}

export function createConcreteTexture(): THREE.CanvasTexture {
  if (!concreteCanvas) concreteCanvas = drawConcrete();
  const tex = new THREE.CanvasTexture(concreteCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = worldAnisotropy(8, 1);
  return tex;
}

// Physically calibrated PBR concrete albedo (~0.45-0.55 linear reflectance in sRGB #b6bcc4)
// for lit MeshStandardMaterial structures (tunnel portals, viaduct piers & abutments).
// Avoids double-darkening when multiplied by scene lighting & hemisphere bounce.
let pbrConcreteCanvas: HTMLCanvasElement | undefined;
function drawPbrConcrete(): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#b4bac2';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate & weathered formwork variation
  for (let i = 0; i < 5500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 148 + Math.floor(Math.random() * 56);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.16)`;
    ctx.fillRect(x, y, 3 + Math.random() * 6, 3 + Math.random() * 6);
  }

  // Architectural cast concrete panel joints & tie-rod recesses
  ctx.strokeStyle = 'rgba(72,78,86,0.42)';
  ctx.lineWidth = 3;
  for (let x = 0; x < 512; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(84,90,98,0.28)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 256) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(66,72,80,0.42)';
  for (let x = 64; x < 512; x += 128) {
    for (let y = 64; y < 512; y += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Gentle base weathering (never blackens bottom edges)
  const grime = ctx.createLinearGradient(0, 0, 0, 512);
  grime.addColorStop(0, 'rgba(255,255,255,0.06)');
  grime.addColorStop(0.75, 'rgba(0,0,0,0)');
  grime.addColorStop(1, 'rgba(38,42,48,0.24)');
  ctx.fillStyle = grime;
  ctx.fillRect(0, 0, 512, 512);

  return canvas;
}

export function createPbrConcreteTexture(): THREE.CanvasTexture {
  if (!pbrConcreteCanvas) pbrConcreteCanvas = drawPbrConcrete();
  const tex = new THREE.CanvasTexture(pbrConcreteCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = worldAnisotropy(8, 1);
  return tex;
}

/** Authentic FIA red-and-white painted apex rumble curb texture */
export function createCurbTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 512);
  for (let y = 0; y < 512; y += 64) {
    const isRed = (y / 64) % 2 === 0;
    ctx.fillStyle = isRed ? '#ed1736' : '#dce2ec';
    ctx.fillRect(0, y, 128, 64);
    // Subtle rubber scuff marks
    ctx.fillStyle = 'rgba(10,12,16,0.18)';
    ctx.fillRect(0, y + 48, 128, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = worldAnisotropy(8, 2);
  return tex;
}

/** Sleek embedded LED optical boost strip (feathered dark plate + crisp directional chevrons) */
export function createBoostPadTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);

  // Softly feathered dark optical strip backing (no hard rectangular box border against asphalt)
  const bgGrad = ctx.createLinearGradient(0, 0, 256, 0);
  bgGrad.addColorStop(0.0, 'rgba(10, 16, 28, 0.0)');
  bgGrad.addColorStop(0.09, 'rgba(10, 16, 28, 0.54)');
  bgGrad.addColorStop(0.5, 'rgba(10, 16, 28, 0.64)');
  bgGrad.addColorStop(0.91, 'rgba(10, 16, 28, 0.54)');
  bgGrad.addColorStop(1.0, 'rgba(10, 16, 28, 0.0)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 256, 512);

  // Soft feathered cyan optical edge rails
  const leftRail = ctx.createLinearGradient(12, 0, 28, 0);
  leftRail.addColorStop(0, 'rgba(56, 189, 248, 0.0)');
  leftRail.addColorStop(0.5, 'rgba(56, 189, 248, 0.85)');
  leftRail.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
  ctx.fillStyle = leftRail;
  ctx.fillRect(12, 0, 16, 512);

  const rightRail = ctx.createLinearGradient(228, 0, 244, 0);
  rightRail.addColorStop(0, 'rgba(56, 189, 248, 0.0)');
  rightRail.addColorStop(0.5, 'rgba(56, 189, 248, 0.85)');
  rightRail.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
  ctx.fillStyle = rightRail;
  ctx.fillRect(228, 0, 16, 512);

  // Recessed LED runway chevrons
  for (let i = 0; i < 4; i++) {
    const baseY = 512 - i * 128 - 22;
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = i % 2 === 0 ? '#7dd3fc' : '#f0f9ff';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(46, baseY);
    ctx.lineTo(128, baseY - 64);
    ctx.lineTo(210, baseY);
    ctx.stroke();
    ctx.restore();
  }

  // Feather top/bottom entry/exit edges so repeated strip tiles stay seamless while strip ends blend softly
  const vMask = ctx.createLinearGradient(0, 0, 0, 512);
  vMask.addColorStop(0.0, 'rgba(0,0,0,0.65)');
  vMask.addColorStop(0.06, 'rgba(0,0,0,1.0)');
  vMask.addColorStop(0.94, 'rgba(0,0,0,1.0)');
  vMask.addColorStop(1.0, 'rgba(0,0,0,0.65)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = vMask;
  ctx.fillRect(0, 0, 256, 512);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = worldAnisotropy(8, 2);
  return tex;
}

/** Realistic steel-deck motorsport jump ramp texture */
export function createRampTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#242934';
  ctx.fillRect(0, 0, 256, 512);

  // Subtle steel deck grating lines
  ctx.strokeStyle = 'rgba(148,163,184,0.16)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Yellow/black industrial caution edges
  for (let y = 0; y < 512; y += 48) {
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, y, 22, 24);
    ctx.fillRect(234, y, 22, 24);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, y + 24, 22, 24);
    ctx.fillRect(234, y + 24, 22, 24);
  }

  // Bright motorsport stunt launch chevrons + clear "JUMP" deck marking so ramps are unmistakably jumpable!
  for (let i = 0; i < 3; i++) {
    const baseY = 468 - i * 118;
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = i === 2 ? '#e0f2fe' : '#38bdf8';
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(48, baseY);
    ctx.lineTo(128, baseY - 58);
    ctx.lineTo(208, baseY);
    ctx.stroke();
    ctx.restore();
  }

  ctx.fillStyle = '#fde047';
  ctx.font = '900 44px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('JUMP', 128, 76);

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(0, 0, 256, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = worldAnisotropy(8, 2);
  return tex;
}

export function createStartFinishTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 128);
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#e5eaf0' : '#161b24';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 512, 7);
  ctx.fillRect(0, 121, 512, 7);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Authentic motorsport black-and-yellow reflective metal corner chevron sign */
export function createChevronBannerTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 256, 128);

  // Thick black directional chevrons (classic highway / GT circuit sign!)
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 24;
  ctx.lineCap = 'square';
  for (let x = 28; x < 280; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x - 22, 12);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x - 22, 116);
    ctx.stroke();
  }
  // Thin metallic frame border
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 120);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Authentic motorsport corner braking/drift distance board (150m / 100m / 50m) */
export function createDistanceBoardTexture(meters: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 160);
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 256, 160);

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, 244, 148);

  // Top red motorsport header stripe
  ctx.fillStyle = meters <= 50 ? '#dc2626' : meters <= 100 ? '#d97706' : '#0f172a';
  ctx.fillRect(10, 10, 236, 30);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('DRIFT ZONE', 128, 31);

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 76px sans-serif';
  ctx.fillText(`${meters}m`, 128, 122);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Authentic emerald-green / highway-blue overhead expressway destination signboard */
export function createHighwaySignTexture(
  line1: string,
  line2: string,
  bgColor = '#046a38'
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(768, 224);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 768, 224);

  // Crisp reflective white double border
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, 744, 200);

  // Route shield badge on left
  ctx.fillStyle = '#eab308';
  ctx.fillRect(36, 46, 86, 132);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('E1', 79, 126);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.font = '900 54px sans-serif';
  ctx.fillText(line1, 148, 106, 480);

  ctx.fillStyle = '#dbeafe';
  ctx.font = '700 32px sans-serif';
  ctx.fillText(line2, 148, 162, 480);

  // Downward lane arrows on right
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 66px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('↓  ↓', 724, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Glowing electric cyan-gold overhead banner for auto-detected Hyper Straight Infinite Nitro Zones */
export function createHyperZoneGateTexture(isEntry: boolean): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(768, 192);
  const grad = ctx.createLinearGradient(0, 0, 768, 0);
  if (isEntry) {
    grad.addColorStop(0, '#042f3e');
    grad.addColorStop(0.5, '#0b3b52');
    grad.addColorStop(1, '#3b2406');
  } else {
    grad.addColorStop(0, '#3b1c06');
    grad.addColorStop(0.5, '#451a03');
    grad.addColorStop(1, '#2a1205');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 768, 192);

  // Outer electric neon frame
  ctx.strokeStyle = isEntry ? '#00f2ff' : '#f59e0b';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 752, 176);

  // Inner accent line
  ctx.strokeStyle = isEntry ? '#fde047' : '#fbbf24';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 728, 152);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isEntry ? '#e0faff' : '#fef3c7';
  ctx.font = '900 48px sans-serif';
  ctx.fillText(
    isEntry ? '⚡ HYPER STRAIGHT · ∞ 无限氮气区' : '⚠ HYPER ZONE END · 准备入弯',
    384,
    74,
    690
  );

  ctx.fillStyle = isEntry ? '#fde047' : '#fb923c';
  ctx.font = '800 28px sans-serif';
  ctx.fillText(
    isEntry ? 'INFINITE NITRO ACTIVE // HOLD SHIFT FLAT-OUT' : 'CORNER AHEAD // MOMENTUM LOCK ACTIVE',
    384,
    134,
    690
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = worldAnisotropy(8, 1);
  return tex;
}

/** Photorealistic atmospheric twilight / dusk / night sky dome with natural clouds & horizon glow */
export function createRealisticSkyTexture(
  topHex: string,
  midHex: string,
  horizonHex: string,
  sunColorHex: string,
  isDusk: boolean,
  isDaytime = false
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);

  // Natural atmospheric vertical scattering gradient
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, topHex);
  grad.addColorStop(0.32, midHex);
  grad.addColorStop(0.495, horizonHex);
  if (isDaytime) {
    grad.addColorStop(0.56, '#c87e4d');
    grad.addColorStop(1.0, '#7c3f21');
  } else {
    grad.addColorStop(0.55, '#0b101b');
    grad.addColorStop(1.0, '#050810');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Natural pinpoint starfield in upper sky dome (night/dusk only — crisp sunlit blue sky in daytime!)
  if (!isDaytime) {
    for (let i = 0; i < 650; i++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 190;
      const size = Math.random() < 0.12 ? 1.8 : 1.0;
      const alpha = (1 - y / 200) * (0.2 + Math.random() * 0.7);
      ctx.fillStyle = `rgba(226,238,255,${alpha.toFixed(2)})`;
      ctx.fillRect(x, y, size, size);
    }
  }

  // Sun / atmospheric glow bloom
  const sunX = isDaytime ? 610 : 512;
  const sunY = isDaytime ? 152 : 248;
  const sunGlow = ctx.createRadialGradient(
    sunX,
    sunY,
    6,
    sunX,
    sunY,
    isDaytime ? 230 : isDusk ? 260 : 190
  );
  if (isDaytime) {
    sunGlow.addColorStop(0, 'rgba(255,252,235,0.96)');
    sunGlow.addColorStop(0.18, 'rgba(255,232,175,0.56)');
    sunGlow.addColorStop(0.55, 'rgba(255,195,120,0.16)');
    sunGlow.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    sunGlow.addColorStop(0, isDusk ? 'rgba(255,235,190,0.92)' : 'rgba(255,180,120,0.34)');
    sunGlow.addColorStop(0.18, isDusk ? 'rgba(255,175,95,0.55)' : 'rgba(100,150,220,0.22)');
    sunGlow.addColorStop(0.55, isDusk ? 'rgba(200,100,75,0.18)' : 'rgba(40,65,115,0.08)');
    sunGlow.addColorStop(1, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = sunGlow;
  ctx.fillRect(sunX - 280, sunY - 220, 560, 440);

  if (isDusk || isDaytime) {
    const discY = isDaytime ? sunY : sunY - 8;
    const discR = isDaytime ? 22 : 26;
    const disc = ctx.createRadialGradient(sunX, discY, 2, sunX, discY, discR);
    disc.addColorStop(0, '#ffffff');
    disc.addColorStop(0.55, sunColorHex);
    disc.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(sunX, discY, discR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layered realistic high-altitude cloud bands (bright crisp cumulus in daytime!)
  const cloudCount = isDaytime ? 34 : 42;
  for (let c = 0; c < cloudCount; c++) {
    const cx = Math.random() * 1024;
    const cy = isDaytime ? 100 + Math.random() * 125 : 125 + Math.random() * 115;
    const cw = 85 + Math.random() * 175;
    const ch = (isDaytime ? 16 : 12) + Math.random() * 26;
    const warm = Math.abs(cx - sunX) < 280 && isDusk;
    const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw * 0.5);
    cg.addColorStop(
      0,
      isDaytime
        ? 'rgba(255,250,240,0.52)'
        : warm
          ? 'rgba(255,195,145,0.26)'
          : isDusk
            ? 'rgba(130,155,195,0.2)'
            : 'rgba(70,95,135,0.22)'
    );
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ch / (cw * 0.5));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, cw * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Realistic modern architectural glass skyscraper facade (Albedo + Lit Window EmissiveMap) */
export function createBuildingPBRTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const [albedoC, aCtx] = makeCanvas(256, 512);
  const [emissC, eCtx] = makeCanvas(256, 512);

  // Dark steel-blue architectural curtain wall glass
  aCtx.fillStyle = '#141c2b';
  aCtx.fillRect(0, 0, 256, 512);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 512);

  // Structural aluminum mullions & floor spandrel bands
  aCtx.fillStyle = '#232e42';
  for (let x = 0; x < 256; x += 32) {
    aCtx.fillRect(x, 0, 4, 512);
  }
  for (let y = 0; y < 512; y += 20) {
    aCtx.fillRect(0, y, 256, 5);
  }

  // Realistic office floor window lighting (warm tungsten, daylight cool white, amber accents)
  const palettes = ['#ffe7b8', '#fff4dc', '#dbeafe', '#fcd34d', '#bae6fd'];
  for (let y = 7; y < 504; y += 20) {
    const floorOcc = Math.random();
    if (floorOcc < 0.22) continue; // unlit floor
    const floorTint = palettes[Math.floor(Math.random() * palettes.length)];
    for (let x = 6; x < 248; x += 16) {
      if (Math.random() < 0.48) {
        const lum = 0.4 + Math.random() * 0.55;
        aCtx.fillStyle = floorTint;
        aCtx.globalAlpha = lum * 0.7;
        aCtx.fillRect(x, y, 11, 10);

        eCtx.fillStyle = floorTint;
        eCtx.globalAlpha = lum;
        eCtx.fillRect(x, y, 11, 10);
      }
    }
  }
  aCtx.globalAlpha = 1;
  eCtx.globalAlpha = 1;

  // Architectural mechanical penthouse louvre band
  aCtx.fillStyle = '#0f1623';
  aCtx.fillRect(0, 0, 256, 16);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 256, 16);

  const map = new THREE.CanvasTexture(albedoC);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = worldAnisotropy(8, 1);

  const emissiveMap = new THREE.CanvasTexture(emissC);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.anisotropy = worldAnisotropy(8, 1);

  return { map, emissiveMap };
}

/** Layered wave normal map for photorealistic dusk ocean reflections under Hyperion Bay Bridge */
export function createOceanNormalTexture(): THREE.CanvasTexture {
  const S = 256;
  const [canvas, ctx] = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * Math.PI * 2;
      const v = (y / S) * Math.PI * 2;
      const dx =
        Math.cos(u * 4 + v * 2) * 0.35 +
        Math.cos(u * 9 - v * 5) * 0.22 +
        Math.cos(u * 15 + v * 11) * 0.12;
      const dy =
        Math.sin(u * 3 + v * 5) * 0.35 +
        Math.sin(u * 7 - v * 8) * 0.22 +
        Math.sin(u * 13 + v * 14) * 0.12;

      const idx = (y * S + x) * 4;
      d[idx] = Math.floor(128 + dx * 55);
      d[idx + 1] = Math.floor(128 + dy * 55);
      d[idx + 2] = 240;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(95, 95);
  return tex;
}

export function createParticleGlowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft wispy multi-lobe tire smoke cloud texture (eliminates hard white bokeh-ball appearance on sunlit tarmac) */
export function createSoftSmokeTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  ctx.clearRect(0, 0, 64, 64);
  const puffs = [
    [32, 32, 30, 0.38],
    [24, 28, 20, 0.26],
    [40, 34, 21, 0.24],
    [30, 40, 18, 0.22],
    [36, 24, 17, 0.20],
  ];
  for (const [cx, cy, r, a] of puffs) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(210,216,226,${a})`);
    g.addColorStop(0.45, `rgba(195,202,214,${(a * 0.55).toFixed(3)})`);
    g.addColorStop(1, 'rgba(185,192,205,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Realistic dark ambient-occlusion contact shadow grounded beneath a supercar chassis */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 512);
  ctx.clearRect(0, 0, 256, 512);

  // Soft outer penumbra
  ctx.save();
  ctx.translate(128, 256);
  ctx.scale(1, 2.0);
  const outer = ctx.createRadialGradient(0, 0, 28, 0, 0, 122);
  outer.addColorStop(0, 'rgba(3, 5, 10, 0.92)');
  outer.addColorStop(0.56, 'rgba(3, 5, 10, 0.72)');
  outer.addColorStop(0.82, 'rgba(3, 5, 10, 0.24)');
  outer.addColorStop(1, 'rgba(3, 5, 10, 0)');
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(0, 0, 122, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);

  const vGrad = ctx.createLinearGradient(0, 256, 0, 0);
  vGrad.addColorStop(0, 'rgba(235, 245, 255, 0.56)');
  vGrad.addColorStop(0.32, 'rgba(200, 228, 255, 0.22)');
  vGrad.addColorStop(0.75, 'rgba(160, 200, 255, 0.05)');
  vGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = vGrad;
  ctx.beginPath();
  ctx.moveTo(46, 256);
  ctx.lineTo(82, 256);
  ctx.lineTo(124, 0);
  ctx.lineTo(4, 0);
  ctx.closePath();
  ctx.fill();

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0, 'rgba(0,0,0,0)');
  hGrad.addColorStop(0.4, 'rgba(0,0,0,1)');
  hGrad.addColorStop(0.6, 'rgba(0,0,0,1)');
  hGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Realistic neutral cool-twilight HDR reflection probe for automotive clearcoat (restrained so night water never washes out) */
export function createProceduralEnvMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0d1526);

  // Restrained neutral twilight sky dome inside reflection probe (crisp steel-blue horizon, zero white-out on bay water)
  const skyGradGeo = new THREE.SphereGeometry(40, 24, 16);
  const skyTex = createRealisticSkyTexture('#091122', '#182b4a', '#354f74', '#9ec0e0', false);
  const skyMesh = new THREE.Mesh(
    skyGradGeo,
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })
  );
  envScene.add(skyMesh);

  // Subtle dark-slate tarmac ground bounce so lower panels avoid pure-black crush without flattening shadows
  const groundBounceGeo = new THREE.CircleGeometry(38, 24);
  groundBounceGeo.rotateX(-Math.PI / 2);
  const groundBounceMat = new THREE.MeshBasicMaterial({ color: 0x151e2c });
  const groundBounce = new THREE.Mesh(groundBounceGeo, groundBounceMat);
  groundBounce.position.y = -6;
  envScene.add(groundBounce);

  // Clean soft studio/highway overhead cool-white reflection strips so supercar clearcoat gleams sharply
  const softLampA = new THREE.MeshBasicMaterial({ color: 0xd4e4f7 });
  const softLampB = new THREE.MeshBasicMaterial({ color: 0xb2cce8 });
  const lampGeo = new THREE.BoxGeometry(5.5, 0.55, 0.55);

  for (let i = -2; i <= 2; i++) {
    const lamp = new THREE.Mesh(lampGeo, i % 2 === 0 ? softLampA : softLampB);
    lamp.position.set(i * 8, 17, -11);
    envScene.add(lamp);

    const lampBack = new THREE.Mesh(lampGeo, softLampB);
    lampBack.position.set(i * 8, 15, 13);
    envScene.add(lampBack);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  const previous = renderer.getRenderTarget();
  try {
    // Stay inside PMREM's 20-tap Gaussian kernel on the fallback probe.
    return pmrem.fromScene(envScene, 0.040);
  } finally {
    renderer.setRenderTarget(previous);
    skyMesh.material.dispose();
    skyTex.dispose();
    skyGradGeo.dispose();
    groundBounceGeo.dispose();
    groundBounceMat.dispose();
    lampGeo.dispose();
    softLampA.dispose();
    softLampB.dispose();
    pmrem.dispose();
  }
}

function createSoftboxGradientTexture(coreHex: string, edgeHex: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0, edgeHex);
  vGrad.addColorStop(0.24, coreHex);
  vGrad.addColorStop(0.76, coreHex);
  vGrad.addColorStop(1, edgeHex);
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 128);

  const hMask = ctx.createLinearGradient(0, 0, 256, 0);
  hMask.addColorStop(0, 'rgba(0,0,0,0.92)');
  hMask.addColorStop(0.14, 'rgba(0,0,0,0)');
  hMask.addColorStop(0.86, 'rgba(0,0,0,0)');
  hMask.addColorStop(1, 'rgba(0,0,0,0.92)');
  ctx.fillStyle = hMask;
  ctx.fillRect(0, 0, 256, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type ShowroomEnvVariant = 'bay' | 'dark' | 'light';

/**
 * Procedural AAA Automotive Showroom PMREM Environment Map (GT7 / Forza / NFS Heat inspired):
 * - Uses smooth gradient-diffused overhead softbox ribbons + low-angle side fill lightformers
 *   so clearcoat paint, wheel spokes, calipers, and carbon weave stay crisp and readable 360 deg.
 * - Zero external HDRI files (0 KB APK impact).
 */
export function createAutomotiveStudioEnvMap(
  renderer: THREE.WebGLRenderer,
  variant: ShowroomEnvVariant
): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();

  const isLight = variant === 'light';
  const isDark = variant === 'dark';

  envScene.background = new THREE.Color(isLight ? 0xe2e8f0 : isDark ? 0x090e1a : 0x1a2436);

  const domeGeo = new THREE.SphereGeometry(36, 28, 18);
  const domeTex = isLight
    ? createRealisticSkyTexture('#cbd5e1', '#e2e8f0', '#f8fafc', '#ffffff', false)
    : isDark
      ? createRealisticSkyTexture('#050811', '#0e1627', '#1a2740', '#38bdf8', false)
      : createRealisticSkyTexture('#121a2b', '#223149', '#3b4e6d', '#c7dcf5', false);
  const domeMat = new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Studio floor bounce so lower rocker panels, wheels, and diffusers never crush to black
  const floorGeo = new THREE.CircleGeometry(34, 32);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = new THREE.MeshBasicMaterial({
    color: isLight ? 0xcbd5e1 : isDark ? 0x101827 : 0x243044,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -4.5;
  envScene.add(floor);

  const softWhiteTex = createSoftboxGradientTexture('#ffffff', isLight ? '#dbe5f0' : '#182235');
  const softCoolTex = createSoftboxGradientTexture('#dff3ff', isDark ? '#0b1322' : '#1e2c44');
  const softWarmTex = createSoftboxGradientTexture('#fff3e0', isDark ? '#0e1320' : '#252a38');

  const overheadMat = new THREE.MeshBasicMaterial({
    map: softWhiteTex,
    color: new THREE.Color(0xffffff).multiplyScalar(isLight ? 2.2 : isDark ? 2.55 : 2.35),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const sideCoolMat = new THREE.MeshBasicMaterial({
    map: softCoolTex,
    color: new THREE.Color(0xe6f4ff).multiplyScalar(isLight ? 1.55 : isDark ? 1.6 : 1.95),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const sideWarmMat = new THREE.MeshBasicMaterial({
    map: softWarmTex,
    color: new THREE.Color(0xfff4e6).multiplyScalar(isLight ? 1.55 : isDark ? 1.45 : 1.85),
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  // Overhead 3-strip automotive softbox array (casts sweeping highlights along hood, roof & fenders)
  const topStripGeo = new THREE.PlaneGeometry(4.4, 20);
  topStripGeo.rotateX(Math.PI / 2);
  for (const xPos of [-6.8, 0, 6.8]) {
    const strip = new THREE.Mesh(topStripGeo, overheadMat);
    strip.position.set(xPos, 12.5, 0);
    strip.rotation.z = xPos === 0 ? 0 : xPos < 0 ? 0.24 : -0.24;
    envScene.add(strip);
  }

  // Wide low-angle side studio light walls (illuminates car doors, intakes, wheel spokes & calipers!)
  const sideWallGeo = new THREE.PlaneGeometry(22, 5.2);
  const leftWall = new THREE.Mesh(sideWallGeo, sideWarmMat);
  leftWall.position.set(-15, 3.0, 0);
  leftWall.rotation.y = Math.PI / 2;
  const rightWall = new THREE.Mesh(sideWallGeo, sideCoolMat);
  rightWall.position.set(15, 3.0, 0);
  rightWall.rotation.y = -Math.PI / 2;
  envScene.add(leftWall, rightWall);

  // Front & rear architectural rim lightformers (sculpts bumpers, rear diffuser & black carbon spoilers)
  const endWallGeo = new THREE.PlaneGeometry(16, 4.2);
  const frontPanel = new THREE.Mesh(endWallGeo, overheadMat);
  frontPanel.position.set(0, 5.2, -16);
  const rearPanel = new THREE.Mesh(endWallGeo, sideCoolMat);
  rearPanel.position.set(0, 4.6, 16);
  rearPanel.rotation.y = Math.PI;
  envScene.add(frontPanel, rearPanel);

  // Negative-fill flags on Light studio preserve deep saturated ruby/metallic clearcoat contrast
  let negFlagGeo: THREE.PlaneGeometry | null = null;
  let negFlagMat: THREE.MeshBasicMaterial | null = null;
  if (isLight) {
    negFlagGeo = new THREE.PlaneGeometry(22, 4.8);
    negFlagMat = new THREE.MeshBasicMaterial({ color: 0x222d3d, side: THREE.DoubleSide });
    const flagL = new THREE.Mesh(negFlagGeo, negFlagMat);
    flagL.position.set(-13.5, 7.6, 0);
    flagL.rotation.y = Math.PI / 2;
    const flagR = new THREE.Mesh(negFlagGeo, negFlagMat);
    flagR.position.set(13.5, 7.6, 0);
    flagR.rotation.y = -Math.PI / 2;
    envScene.add(flagL, flagR);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  const previous = renderer.getRenderTarget();
  try {
    return pmrem.fromScene(envScene, 0.032);
  } finally {
    renderer.setRenderTarget(previous);
    domeTex.dispose();
    domeGeo.dispose();
    domeMat.dispose();
    floorGeo.dispose();
    floorMat.dispose();
    softWhiteTex.dispose();
    softCoolTex.dispose();
    softWarmTex.dispose();
    overheadMat.dispose();
    sideCoolMat.dispose();
    sideWarmMat.dispose();
    topStripGeo.dispose();
    sideWallGeo.dispose();
    endWallGeo.dispose();
    negFlagGeo?.dispose();
    negFlagMat?.dispose();
    pmrem.dispose();
  }
}

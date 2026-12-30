#!/usr/bin/env node
/**
 * Deterministic offline baker for NEON APEX v3.0 M2 city textures:
 *   - public/world/city/interior-atlas.webp   (2048x2048, 4x4 grid of 16 5-face interior rooms)
 *   - public/world/city/commercial-atlas.webp (1024x1024, 4x4 grid of 16 original storefronts & signs)
 *   - public/world/city/city-atlas.json       (tile metadata & photometric calibration stats)
 *
 * Uses local `sharp` (SVG -> RGBA + gutter edge extrusion -> high-quality WebP).
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const OUT_DIR = path.resolve('public/world/city');
fs.mkdirSync(OUT_DIR, { recursive: true });

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hexToRgb(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function rgbStr(r, g, b, a = 1) {
  return a >= 0.999
    ? `rgb(${Math.round(clamp(r, 0, 255))},${Math.round(clamp(g, 0, 255))},${Math.round(clamp(b, 0, 255))})`
    : `rgba(${Math.round(clamp(r, 0, 255))},${Math.round(clamp(g, 0, 255))},${Math.round(clamp(b, 0, 255))},${a.toFixed(3)})`;
}

function hexStr(hex, scale = 1, alpha = 1) {
  const [r, g, b] = hexToRgb(hex);
  return rgbStr(r * scale, g * scale, b * scale, alpha);
}

/**
 * Extrude inner edge texels into the 4px gutter around each sub-face rect
 * so bilinear filtering and mipmaps never bleed across face or room boundaries.
 */
function extrudeGutter(buf, strideW, x0, y0, w, h, pad) {
  const ix0 = x0 + pad;
  const iy0 = y0 + pad;
  const ix1 = x0 + w - pad - 1;
  const iy1 = y0 + h - pad - 1;
  for (let y = y0; y < y0 + h; y++) {
    const sy = clamp(y, iy0, iy1);
    for (let x = x0; x < x0 + w; x++) {
      if (x >= ix0 && x <= ix1 && y >= iy0 && y <= iy1) continue;
      const sx = clamp(x, ix0, ix1);
      const dst = (y * strideW + x) * 4;
      const src = (sy * strideW + sx) * 4;
      buf[dst] = buf[src];
      buf[dst + 1] = buf[src + 1];
      buf[dst + 2] = buf[src + 2];
      buf[dst + 3] = buf[src + 3];
    }
  }
}

const ROOM_SPECS = [
  // Row 0: Corporate & Financial Offices
  { id: 'open-office', category: 'office', wall: 0xc2ccd6, ceil: 0xd8e2ec, floor: 0x3b4450, accent: 0x7dd3fc, lamp: 0xeef6ff, warm: 0.15, kind: 'openOffice' },
  { id: 'exec-office', category: 'office', wall: 0x8f6b4e, ceil: 0xd9cbb8, floor: 0x4d3726, accent: 0xffd093, lamp: 0xffe4be, warm: 0.78, kind: 'execOffice' },
  { id: 'meeting-room', category: 'office', wall: 0xb4c0cc, ceil: 0xdce4ed, floor: 0x454f5e, accent: 0x60a5fa, lamp: 0xf4f8ff, warm: 0.25, kind: 'meetingRoom' },
  { id: 'trading-floor', category: 'office', wall: 0x7a8a9c, ceil: 0xcfdce8, floor: 0x2f3844, accent: 0x38bdf8, lamp: 0xe8f3ff, warm: 0.2, kind: 'tradingFloor' },
  // Row 1: Warm Residential & Hospitality
  { id: 'warm-apartment', category: 'residential', wall: 0xd8b896, ceil: 0xebd7be, floor: 0x6c4c34, accent: 0xffb35c, lamp: 0xffdfb0, warm: 0.92, kind: 'apartment' },
  { id: 'hotel-suite', category: 'hotel', wall: 0xb89678, ceil: 0xe4cfb6, floor: 0x523f34, accent: 0xffc478, lamp: 0xffe2b8, warm: 0.95, kind: 'hotelSuite' },
  { id: 'study-library', category: 'residential', wall: 0x78553d, ceil: 0xcfb89c, floor: 0x3f2b1d, accent: 0xffb85c, lamp: 0xffd9a0, warm: 0.88, kind: 'library' },
  { id: 'modern-kitchen', category: 'residential', wall: 0xd2c8bc, ceil: 0xe6dfd6, floor: 0x4f4c48, accent: 0xffcf88, lamp: 0xfff0d4, warm: 0.72, kind: 'kitchen' },
  // Row 2: Podium, Lobby, Retail & Dining
  { id: 'reception-lobby', category: 'lobby', wall: 0xcabca8, ceil: 0xeadec8, floor: 0x665e54, accent: 0xffc67d, lamp: 0xffead0, warm: 0.82, kind: 'lobby' },
  { id: 'design-showroom', category: 'lobby', wall: 0xdbe2ea, ceil: 0xf0f4f8, floor: 0x747c86, accent: 0x93c5fd, lamp: 0xffffff, warm: 0.12, kind: 'showroom' },
  { id: 'night-restaurant', category: 'retail', wall: 0x8e5c3c, ceil: 0x6a442d, floor: 0x3b261b, accent: 0xffa44a, lamp: 0xffcf86, warm: 0.98, kind: 'restaurant' },
  { id: 'boutique-retail', category: 'retail', wall: 0xd6cfc6, ceil: 0xeee9e2, floor: 0x6e6962, accent: 0xffd4a0, lamp: 0xfff5e4, warm: 0.65, kind: 'retail' },
  // Row 3: Late-Night / Utility / Partial Occupancy
  { id: 'night-office', category: 'night', wall: 0x4f5c6e, ceil: 0x616e80, floor: 0x242c36, accent: 0x60a5fa, lamp: 0xcde4ff, warm: 0.3, kind: 'nightOffice' },
  { id: 'maintenance-loft', category: 'utility', wall: 0x77808a, ceil: 0x89929c, floor: 0x3d434a, accent: 0xf59e0b, lamp: 0xe6eff5, warm: 0.22, kind: 'maintenance' },
  { id: 'corridor-hall', category: 'office', wall: 0xaa9c8c, ceil: 0xd2c8bc, floor: 0x4b433c, accent: 0xffc47a, lamp: 0xffe6c4, warm: 0.74, kind: 'corridor' },
  { id: 'partial-lounge', category: 'hotel', wall: 0x6b5c52, ceil: 0x8a796c, floor: 0x302924, accent: 0xffae5c, lamp: 0xffd49e, warm: 0.88, kind: 'lounge' },
];

function renderBackWallSvg(spec, rand, x0, y0, w, h) {
  const parts = [];
  const id = `bw_${spec.id}`;
  parts.push(`
    <defs>
      <linearGradient id="${id}_g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${hexStr(spec.wall, 1.05)}"/>
        <stop offset="65%" stop-color="${hexStr(spec.wall, 0.82)}"/>
        <stop offset="100%" stop-color="${hexStr(spec.wall, 0.48)}"/>
      </linearGradient>
      <radialGradient id="${id}_glow" cx="50%" cy="22%" r="65%">
        <stop offset="0%" stop-color="${hexStr(spec.lamp, 1.0, 0.42)}"/>
        <stop offset="100%" stop-color="${hexStr(spec.lamp, 1.0, 0.0)}"/>
      </radialGradient>
    </defs>
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#${id}_g)"/>
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#${id}_glow)"/>
  `);

  // Architectural wall framing & baseboards
  parts.push(`<rect x="${x0}" y="${y0 + h - 14}" width="${w}" height="14" fill="${hexStr(spec.floor, 0.55)}"/>`);
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="12" fill="rgba(0,0,0,0.22)"/>`);

  const k = spec.kind;
  if (k === 'openOffice' || k === 'tradingFloor' || k === 'nightOffice') {
    const dim = k === 'nightOffice' ? 0.5 : 1;
    // Partition grid lines
    for (let x = 28; x < w - 16; x += 48) {
      parts.push(`<rect x="${x0 + x}" y="${y0 + 18}" width="3" height="${h - 32}" fill="rgba(20,28,40,0.28)"/>`);
    }
    // Whiteboards / glass wall strip
    parts.push(`<rect x="${x0 + 22}" y="${y0 + 44}" width="${w - 44}" height="46" rx="2" fill="${hexStr(spec.wall, 1.15 * dim)}" stroke="rgba(18,26,38,0.45)" stroke-width="2"/>`);
    // Workstations & glowing monitors
    const cols = k === 'tradingFloor' ? 4 : 3;
    const deskY = y0 + 158;
    parts.push(`<rect x="${x0 + 14}" y="${deskY}" width="${w - 28}" height="10" fill="${hexStr(spec.floor, 0.9)}"/>`);
    for (let i = 0; i < cols; i++) {
      const mx = x0 + 22 + i * ((w - 44) / cols);
      const mw = (w - 44) / cols - 10;
      const lit = k !== 'nightOffice' || i === 1;
      // Monitor bezel + glowing screen
      parts.push(`<rect x="${mx}" y="${deskY - 34}" width="${mw}" height="24" rx="2" fill="#141c27"/>`);
      if (lit) {
        const scrColor = k === 'tradingFloor' && i % 2 === 1 ? '#ffb347' : hexStr(spec.accent, 1.0);
        parts.push(`<rect x="${mx + 3}" y="${deskY - 31}" width="${mw - 6}" height="18" fill="${scrColor}" opacity="0.9"/>`);
        // Tiny screen UI bars
        parts.push(`<rect x="${mx + 6}" y="${deskY - 27}" width="${mw * 0.45}" height="3" fill="#ffffff" opacity="0.7"/>`);
        parts.push(`<rect x="${mx + 6}" y="${deskY - 21}" width="${mw * 0.65}" height="2" fill="#ffffff" opacity="0.45"/>`);
      }
      // Chair silhouette in front
      parts.push(`<rect x="${mx + mw * 0.25}" y="${deskY + 4}" width="${mw * 0.5}" height="52" rx="6" fill="#171f2b"/>`);
    }
  } else if (k === 'execOffice' || k === 'library') {
    // Wood paneling & floor-to-ceiling bookshelves
    for (let x = 16; x < w - 16; x += 36) {
      parts.push(`<rect x="${x0 + x}" y="${y0 + 14}" width="2" height="${h - 28}" fill="rgba(22,12,6,0.35)"/>`);
    }
    if (k === 'library') {
      for (let sy = 36; sy < 170; sy += 26) {
        parts.push(`<rect x="${x0 + 16}" y="${y0 + sy}" width="${w - 32}" height="5" fill="#2c1b10"/>`);
        for (let bx = 20; bx < w - 28; bx += 10) {
          const bh = 14 + Math.floor(rand() * 8);
          const tone = 0.55 + rand() * 0.55;
          parts.push(`<rect x="${x0 + bx}" y="${y0 + sy - bh}" width="7" height="${bh}" fill="${hexStr(spec.accent, tone * 0.65)}"/>`);
        }
      }
    } else {
      // Framed artwork + credenza + warm lamp
      parts.push(`<rect x="${x0 + 68}" y="${y0 + 44}" width="120" height="68" fill="#2b211a" stroke="#d4af7a" stroke-width="3"/>`);
      parts.push(`<rect x="${x0 + 76}" y="${y0 + 52}" width="104" height="52" fill="${hexStr(spec.accent, 0.72)}"/>`);
      parts.push(`<circle cx="${x0 + 112}" cy="${y0 + 76}" r="18" fill="${hexStr(spec.lamp, 0.85)}" opacity="0.65"/>`);
      parts.push(`<rect x="${x0 + 34}" y="${y0 + 162}" width="188" height="48" fill="#322015"/>`);
    }
    // Warm desk lamp pool
    parts.push(`<circle cx="${x0 + 196}" cy="${y0 + 144}" r="28" fill="${hexStr(spec.lamp, 1.0, 0.48)}"/>`);
    parts.push(`<rect x="${x0 + 186}" y="${y0 + 136}" width="20" height="12" rx="3" fill="${hexStr(spec.lamp, 1.0)}"/>`);
  } else if (k === 'meetingRoom') {
    // Large presentation wall display with calm business graph
    parts.push(`<rect x="${x0 + 44}" y="${y0 + 48}" width="168" height="86" rx="3" fill="#111827" stroke="#334155" stroke-width="3"/>`);
    parts.push(`<rect x="${x0 + 52}" y="${y0 + 56}" width="152" height="70" fill="#172554"/>`);
    for (let i = 0; i < 6; i++) {
      const bh = 16 + ((i * 13 + 7) % 38);
      parts.push(`<rect x="${x0 + 66 + i * 22}" y="${y0 + 118 - bh}" width="12" height="${bh}" fill="${i % 2 === 0 ? '#38bdf8' : '#93c5fd'}" opacity="0.88"/>`);
    }
    // Long table edge + chair silhouettes
    parts.push(`<rect x="${x0 + 26}" y="${y0 + 174}" width="204" height="12" fill="#cbd5e1"/>`);
    for (let i = 0; i < 5; i++) {
      parts.push(`<rect x="${x0 + 40 + i * 38}" y="${y0 + 160}" width="24" height="44" rx="5" fill="#1e293b"/>`);
    }
  } else if (k === 'apartment' || k === 'hotelSuite' || k === 'lounge') {
    // Warm architectural wall cove & sofa / headboard
    parts.push(`<rect x="${x0 + 16}" y="${y0 + 20}" width="${w - 32}" height="8" fill="${hexStr(spec.lamp, 1.0, 0.85)}"/>`);
    if (k === 'hotelSuite') {
      // Twin bedside sconces + padded headboard
      parts.push(`<rect x="${x0 + 48}" y="${y0 + 118}" width="160" height="76" rx="4" fill="#463428"/>`);
      for (const sx of [x0 + 30, x0 + 226]) {
        parts.push(`<circle cx="${sx}" cy="${y0 + 122}" r="24" fill="${hexStr(spec.lamp, 1.0, 0.55)}"/>`);
        parts.push(`<rect x="${sx - 5}" y="${y0 + 112}" width="10" height="20" rx="2" fill="${hexStr(spec.lamp, 1.0)}"/>`);
      }
      parts.push(`<rect x="${x0 + 64}" y="${y0 + 158}" width="128" height="46" rx="4" fill="#e6dccf"/>`);
    } else {
      // Framed art + standing floor lamp + sofa
      parts.push(`<rect x="${x0 + 52}" y="${y0 + 52}" width="72" height="54" fill="#3a2a20" stroke="#e4c69c" stroke-width="2"/>`);
      parts.push(`<rect x="${x0 + 58}" y="${y0 + 58}" width="60" height="42" fill="${hexStr(spec.accent, 0.78)}"/>`);
      parts.push(`<circle cx="${x0 + 194}" cy="${y0 + 96}" r="36" fill="${hexStr(spec.lamp, 1.0, 0.6)}"/>`);
      parts.push(`<rect x="${x0 + 183}" y="${y0 + 82}" width="22" height="24" rx="3" fill="${hexStr(spec.lamp, 1.0)}"/>`);
      parts.push(`<rect x="${x0 + 193}" y="${y0 + 106}" width="3" height="96" fill="#2b2119"/>`);
      parts.push(`<rect x="${x0 + 34}" y="${y0 + 152}" width="144" height="54" rx="8" fill="#43352b"/>`);
      parts.push(`<rect x="${x0 + 44}" y="${y0 + 144}" width="56" height="24" rx="5" fill="#5b493c"/>`);
      parts.push(`<rect x="${x0 + 108}" y="${y0 + 144}" width="56" height="24" rx="5" fill="#5b493c"/>`);
    }
  } else if (k === 'kitchen') {
    // Upper cabinets + glowing under-cabinet strip + backsplash + counter
    parts.push(`<rect x="${x0 + 16}" y="${y0 + 24}" width="${w - 32}" height="68" fill="#5c5248"/>`);
    parts.push(`<rect x="${x0 + 98}" y="${y0 + 24}" width="60" height="72" fill="#94a3b8"/>`);
    parts.push(`<rect x="${x0 + 18}" y="${y0 + 94}" width="${w - 36}" height="6" fill="${hexStr(spec.lamp, 1.0)}"/>`);
    parts.push(`<rect x="${x0 + 16}" y="${y0 + 100}" width="${w - 32}" height="52" fill="${hexStr(spec.wall, 1.05)}"/>`);
    parts.push(`<rect x="${x0 + 16}" y="${y0 + 152}" width="${w - 32}" height="60" fill="#3a3530"/>`);
    parts.push(`<rect x="${x0 + 16}" y="${y0 + 150}" width="${w - 32}" height="6" fill="#e2e8f0"/>`);
  } else if (k === 'lobby' || k === 'showroom' || k === 'retail') {
    // Marble / gallery vertical wall-wash bays + display plinths
    for (let i = 0; i < 3; i++) {
      const bx = x0 + 24 + i * 74;
      parts.push(`<rect x="${bx}" y="${y0 + 26}" width="60" height="148" rx="2" fill="${hexStr(spec.wall, 1.12)}" stroke="rgba(30,24,18,0.28)" stroke-width="2"/>`);
      parts.push(`<rect x="${bx + 6}" y="${y0 + 30}" width="48" height="8" fill="${hexStr(spec.lamp, 1.0)}"/>`);
      parts.push(`<rect x="${bx + 14}" y="${y0 + 132}" width="32" height="42" fill="${hexStr(spec.floor, 0.72)}"/>`);
    }
    // Reception counter
    parts.push(`<rect x="${x0 + 46}" y="${y0 + 184}" width="164" height="32" fill="#2c2621"/>`);
    parts.push(`<rect x="${x0 + 46}" y="${y0 + 184}" width="164" height="4" fill="${hexStr(spec.lamp, 0.95)}"/>`);
  } else if (k === 'restaurant') {
    // Warm hanging pendant globes + backlit bar shelves + timber lattice
    for (let i = 0; i < 3; i++) {
      const px = x0 + 54 + i * 74;
      parts.push(`<rect x="${px - 1}" y="${y0}" width="2" height="58" fill="#1e140e"/>`);
      parts.push(`<circle cx="${px}" cy="${y0 + 66}" r="26" fill="${hexStr(spec.lamp, 1.0, 0.5)}"/>`);
      parts.push(`<circle cx="${px}" cy="${y0 + 66}" r="11" fill="${hexStr(spec.lamp, 1.0)}"/>`);
    }
    parts.push(`<rect x="${x0 + 24}" y="${y0 + 112}" width="208" height="56" fill="#4f2d18" stroke="#ffb35c" stroke-width="2"/>`);
    for (let bx = 36; bx < 216; bx += 14) {
      parts.push(`<rect x="${x0 + bx}" y="${y0 + 124}" width="6" height="32" rx="2" fill="#241309"/>`);
    }
    parts.push(`<rect x="${x0 + 18}" y="${y0 + 174}" width="220" height="42" fill="#2d1a10"/>`);
  } else if (k === 'corridor') {
    // Recessed elevator bank & wood slat accent
    parts.push(`<rect x="${x0 + 78}" y="${y0 + 38}" width="100" height="174" fill="#3b342e" stroke="#d4b896" stroke-width="3"/>`);
    parts.push(`<rect x="${x0 + 127}" y="${y0 + 40}" width="2" height="170" fill="#1a1614"/>`);
    parts.push(`<rect x="${x0 + 108}" y="${y0 + 22}" width="40" height="10" rx="2" fill="${hexStr(spec.lamp, 1.0)}"/>`);
  } else {
    // Maintenance loft: concrete pipes + industrial utility strip
    for (let py = 46; py <= 96; py += 22) {
      parts.push(`<rect x="${x0}" y="${y0 + py}" width="${w}" height="6" fill="#334155"/>`);
    }
    parts.push(`<rect x="${x0 + 44}" y="${y0 + 22}" width="168" height="10" fill="${hexStr(spec.lamp, 1.0)}"/>`);
    parts.push(`<rect x="${x0 + 28}" y="${y0 + 124}" width="76" height="90" fill="#374151" stroke="#1f2937" stroke-width="2"/>`);
    parts.push(`<rect x="${x0 + 148}" y="${y0 + 132}" width="72" height="82" fill="#475569" stroke="#1f2937" stroke-width="2"/>`);
  }

  // Subtle corner ambient occlusion frame
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="rgba(0,0,0,0.34)" stroke-width="18"/>`);
  return parts.join('');
}

function renderCeilingSvg(spec, x0, y0, w, h) {
  const parts = [];
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${hexStr(spec.ceil, 0.72)}"/>`);
  const isOffice = spec.category === 'office' || spec.category === 'night' || spec.category === 'utility';
  if (isOffice) {
    // Suspended acoustic ceiling grid + linear LED troffers
    for (let gx = 32; gx < w; gx += 32) {
      parts.push(`<line x1="${x0 + gx}" y1="${y0}" x2="${x0 + gx}" y2="${y0 + h}" stroke="rgba(20,28,38,0.18)" stroke-width="1"/>`);
    }
    for (let gy = 32; gy < h; gy += 32) {
      parts.push(`<line x1="${x0}" y1="${y0 + gy}" x2="${x0 + w}" y2="${y0 + gy}" stroke="rgba(20,28,38,0.18)" stroke-width="1"/>`);
    }
    const rows = spec.kind === 'nightOffice' ? [116] : [56, 176];
    for (const ry of rows) {
      parts.push(`<rect x="${x0 + 26}" y="${y0 + ry - 8}" width="${w - 52}" height="32" rx="6" fill="${hexStr(spec.lamp, 1.0, 0.35)}"/>`);
      parts.push(`<rect x="${x0 + 34}" y="${y0 + ry}" width="${w - 68}" height="16" rx="2" fill="${hexStr(spec.lamp, 1.0)}"/>`);
    }
  } else {
    // Coffered / indirect cove ceiling + warm recessed downlights
    parts.push(`<rect x="${x0 + 24}" y="${y0 + 24}" width="${w - 48}" height="${h - 48}" fill="${hexStr(spec.ceil, 0.88)}" stroke="${hexStr(spec.lamp, 1.0, 0.72)}" stroke-width="6"/>`);
    for (const cx of [72, 184]) {
      for (const cy of [76, 180]) {
        parts.push(`<circle cx="${x0 + cx}" cy="${y0 + cy}" r="22" fill="${hexStr(spec.lamp, 1.0, 0.38)}"/>`);
        parts.push(`<circle cx="${x0 + cx}" cy="${y0 + cy}" r="9" fill="${hexStr(spec.lamp, 1.0)}"/>`);
      }
    }
  }
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="rgba(0,0,0,0.32)" stroke-width="16"/>`);
  return parts.join('');
}

function renderFloorSvg(spec, x0, y0, w, h) {
  const parts = [];
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${hexStr(spec.floor, 0.86)}"/>`);
  // Subtle carpet tiles / wood planks + soft overhead light reflection pool
  for (let gy = 24; gy < h; gy += 24) {
    parts.push(`<line x1="${x0}" y1="${y0 + gy}" x2="${x0 + w}" y2="${y0 + gy}" stroke="rgba(0,0,0,0.2)" stroke-width="1.5"/>`);
  }
  // Area rug or conference table projection
  parts.push(`<rect x="${x0 + 42}" y="${y0 + 52}" width="${w - 84}" height="${h - 104}" rx="4" fill="${hexStr(spec.wall, 0.44)}" opacity="0.55"/>`);
  parts.push(`<ellipse cx="${x0 + w * 0.5}" cy="${y0 + h * 0.5}" rx="74" ry="52" fill="${hexStr(spec.lamp, 0.9, 0.22)}"/>`);
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="rgba(0,0,0,0.42)" stroke-width="20"/>`);
  return parts.join('');
}

function renderSideWallSvg(spec, x0, y0, w, h, rightSide) {
  const parts = [];
  const id = `sw_${spec.id}_${rightSide ? 'r' : 'l'}`;
  parts.push(`
    <defs>
      <linearGradient id="${id}_g" x1="${rightSide ? 1 : 0}" y1="0" x2="${rightSide ? 0 : 1}" y2="1">
        <stop offset="0%" stop-color="${hexStr(spec.wall, 0.92)}"/>
        <stop offset="100%" stop-color="${hexStr(spec.wall, 0.42)}"/>
      </linearGradient>
    </defs>
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#${id}_g)"/>
    <rect x="${x0 + 18}" y="${y0 + 26}" width="${w - 36}" height="${h - 52}" fill="rgba(16,20,28,0.24)" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
    <rect x="${x0}" y="${y0 + h - 10}" width="${w}" height="10" fill="${hexStr(spec.floor, 0.48)}"/>
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="rgba(0,0,0,0.34)" stroke-width="10"/>
  `);
  return parts.join('');
}

function renderDecorMaskSvg(spec, x0, y0, w, h, idx) {
  const parts = [];
  // Neutral white = clear glass; dark shapes = blinds / side drapes / mullions
  parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ffffff"/>`);
  if (spec.category === 'residential' || spec.category === 'hotel') {
    // Soft side drapes on left & right edges
    parts.push(`<rect x="${x0}" y="${y0}" width="32" height="${h}" fill="#707070"/>`);
    parts.push(`<rect x="${x0 + w - 32}" y="${y0}" width="32" height="${h}" fill="#707070"/>`);
  } else if (idx % 3 === 1) {
    // Partially lowered horizontal office blinds in top 32%
    const blindH = Math.round(h * 0.32);
    parts.push(`<rect x="${x0}" y="${y0}" width="${w}" height="${blindH}" fill="#8a8a8a"/>`);
    for (let y = 6; y < blindH; y += 8) {
      parts.push(`<rect x="${x0}" y="${y0 + y}" width="${w}" height="2" fill="#525252"/>`);
    }
  }
  // Subtle horizontal transom bar
  parts.push(`<rect x="${x0}" y="${y0 + Math.round(h * 0.78)}" width="${w}" height="4" fill="#a8a8a8"/>`);
  return parts.join('');
}

async function bakeInteriorAtlas() {
  const SIZE = 2048;
  const TILE = 512;
  const PAD = 4;
  const rand = mulberry32(20260301);
  const svgParts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`];
  svgParts.push(`<rect width="${SIZE}" height="${SIZE}" fill="#10141c"/>`);

  const tilesMeta = [];
  for (let i = 0; i < 16; i++) {
    const spec = ROOM_SPECS[i];
    const col = i % 4;
    const row = Math.floor(i / 4);
    const tx = col * TILE;
    const ty = row * TILE;

    // 5-face tile layout (inset by PAD inside each sub-rect; extruded afterwards)
    svgParts.push(renderBackWallSvg(spec, rand, tx + PAD, ty + PAD, 256 - 2 * PAD, 256 - 2 * PAD));
    svgParts.push(renderCeilingSvg(spec, tx + 256 + PAD, ty + PAD, 256 - 2 * PAD, 256 - 2 * PAD));
    svgParts.push(renderFloorSvg(spec, tx + PAD, ty + 256 + PAD, 256 - 2 * PAD, 256 - 2 * PAD));
    svgParts.push(renderSideWallSvg(spec, tx + 256 + PAD, ty + 256 + PAD, 128 - 2 * PAD, 128 - 2 * PAD, false));
    svgParts.push(renderSideWallSvg(spec, tx + 384 + PAD, ty + 256 + PAD, 128 - 2 * PAD, 128 - 2 * PAD, true));
    svgParts.push(renderDecorMaskSvg(spec, tx + 256 + PAD, ty + 384 + PAD, 256 - 2 * PAD, 128 - 2 * PAD, i));

    tilesMeta.push({ index: i, col, row, id: spec.id, category: spec.category, warm: spec.warm });
  }
  svgParts.push('</svg>');

  const { data, info } = await sharp(Buffer.from(svgParts.join('\n')))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Extrude 4px edge gutters on every face of every room to eliminate atlas bleeding across mips
  for (let i = 0; i < 16; i++) {
    const tx = (i % 4) * TILE;
    const ty = Math.floor(i / 4) * TILE;
    extrudeGutter(data, info.width, tx, ty, 256, 256, PAD);
    extrudeGutter(data, info.width, tx + 256, ty, 256, 256, PAD);
    extrudeGutter(data, info.width, tx, ty + 256, 256, 256, PAD);
    extrudeGutter(data, info.width, tx + 256, ty + 256, 128, 128, PAD);
    extrudeGutter(data, info.width, tx + 384, ty + 256, 128, 128, PAD);
    extrudeGutter(data, info.width, tx + 256, ty + 384, 256, 128, PAD);
  }

  const outPath = path.join(OUT_DIR, 'interior-atlas.webp');
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 90, effort: 5 })
    .toFile(outPath);

  const outPath1k = path.join(OUT_DIR, 'interior-atlas-1k.webp');
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .resize(1024, 1024, { kernel: 'lanczos3' })
    .webp({ quality: 88, effort: 5 })
    .toFile(outPath1k);

  return { tilesMeta, bytes2k: fs.statSync(outPath).size, bytes1k: fs.statSync(outPath1k).size };
}

const COMMERCIAL_TILES = [
  // Row 0: Double-height commercial storefronts
  { title: 'CHRONO', sub: 'GINZA ATELIER', bg: '#1e1b18', glow: '#ffd699', fg: '#fff4e0', style: 'storefront' },
  { title: 'KISSA ROAST', sub: 'BAYSHORE COFFEE', bg: '#261a12', glow: '#ffb866', fg: '#ffecd1', style: 'storefront' },
  { title: 'KINETIC LAB', sub: 'AUDIO · OPTICS', bg: '#121c29', glow: '#7dd3fc', fg: '#e0f2fe', style: 'storefront' },
  { title: 'VELOCE', sub: 'MOTORSPORT GEAR', bg: '#1f1518', glow: '#fb7185', fg: '#ffe4e6', style: 'storefront' },
  // Row 1: Vertical Tokyo architectural blade signs
  { title: 'KAZE', sub: 'MOTOR', bg: '#0c1e38', glow: '#38bdf8', fg: '#f0f9ff', style: 'blade' },
  { title: 'SHIN-BAY', sub: 'TOWER', bg: '#2b190d', glow: '#fb923c', fg: '#fff7ed', style: 'blade' },
  { title: 'HIKARI', sub: 'FINANCE', bg: '#0b2526', glow: '#2dd4bf', fg: '#f0fdfa', style: 'blade' },
  { title: 'SORA', sub: 'HOTEL', bg: '#2c1118', glow: '#f43f5e', fg: '#fff1f2', style: 'blade' },
  // Row 2: Financial district identity panels
  { title: 'BAYSHORE', sub: 'HOLDINGS', bg: '#131b26', glow: '#93c5fd', fg: '#e2e8f0', style: 'panel' },
  { title: 'APEX', sub: 'CAPITAL GROUP', bg: '#171c24', glow: '#fcd34d', fg: '#fef3c7', style: 'panel' },
  { title: 'MINATO', sub: 'TRUST BANK', bg: '#0f202c', glow: '#5eead4', fg: '#ccfbf1', style: 'panel' },
  { title: 'PACIFIC', sub: 'MARITIME', bg: '#181826', glow: '#a5b4fc', fg: '#e0e7ff', style: 'panel' },
  // Row 3: Selective modern LED editorial billboards
  { title: 'GT SERIES', sub: 'TOKYO NIGHT GP', bg: '#0b1628', glow: '#38bdf8', fg: '#f8fafc', style: 'billboard' },
  { title: 'AURORA', sub: 'TIMEPIECES', bg: '#1c140e', glow: '#f59e0b', fg: '#fffbeb', style: 'billboard' },
  { title: 'SOLARIS', sub: 'ELECTRIC DRIVE', bg: '#091f24', glow: '#34d399', fg: '#ecfdf5', style: 'billboard' },
  { title: 'MIDNIGHT', sub: 'WANGAN CLUB', bg: '#240f1e', glow: '#f472b6', fg: '#fdf2f8', style: 'billboard' },
];

async function bakeCommercialAtlas() {
  const SIZE = 1024;
  const TILE = 256;
  const PAD = 4;
  const svgParts = [`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`];
  svgParts.push(`<rect width="${SIZE}" height="${SIZE}" fill="#0a0e16"/>`);

  for (let i = 0; i < 16; i++) {
    const t = COMMERCIAL_TILES[i];
    const x0 = (i % 4) * TILE + PAD;
    const y0 = Math.floor(i / 4) * TILE + PAD;
    const w = TILE - 2 * PAD;
    const h = TILE - 2 * PAD;
    const gid = `com_${i}`;

    svgParts.push(`
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${t.bg}"/>
          <stop offset="100%" stop-color="#0a0f18"/>
        </linearGradient>
      </defs>
      <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="url(#${gid})"/>
    `);

    if (t.style === 'storefront') {
      // Illuminated canopy header + warm shop glazing with architectural mullions & display bays
      svgParts.push(`<rect x="${x0 + 8}" y="${y0 + 10}" width="${w - 16}" height="46" fill="#12161f" stroke="${t.glow}" stroke-width="2.5"/>`);
      svgParts.push(`<text x="${x0 + w / 2}" y="${y0 + 34}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="22" letter-spacing="3" fill="${t.fg}">${t.title}</text>`);
      svgParts.push(`<text x="${x0 + w / 2}" y="${y0 + 50}" text-anchor="middle" font-family="sans-serif" font-size="11" letter-spacing="2" fill="${t.glow}">${t.sub}</text>`);
      for (let b = 0; b < 3; b++) {
        const bx = x0 + 12 + b * 76;
        svgParts.push(`<rect x="${bx}" y="${y0 + 68}" width="68" height="164" fill="${t.glow}" opacity="0.22" stroke="#334155" stroke-width="3"/>`);
        svgParts.push(`<rect x="${bx + 8}" y="${y0 + 76}" width="52" height="12" fill="${t.glow}" opacity="0.88"/>`);
        svgParts.push(`<rect x="${bx + 16}" y="${y0 + 150}" width="36" height="72" fill="#0f172a" opacity="0.65"/>`);
      }
    } else if (t.style === 'blade') {
      // Vertical architectural blade sign with bold emblem and stacked lettering
      svgParts.push(`<rect x="${x0 + 14}" y="${y0 + 10}" width="${w - 28}" height="${h - 20}" rx="8" fill="${t.bg}" stroke="${t.glow}" stroke-width="5"/>`);
      svgParts.push(`<circle cx="${x0 + w / 2}" cy="${y0 + 52}" r="22" fill="none" stroke="${t.glow}" stroke-width="4"/>`);
      svgParts.push(`<circle cx="${x0 + w / 2}" cy="${y0 + 52}" r="8" fill="${t.fg}"/>`);
      svgParts.push(`<text x="${x0 + w / 2}" y="${y0 + 128}" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="34" letter-spacing="2" fill="${t.fg}">${t.title}</text>`);
      svgParts.push(`<rect x="${x0 + 44}" y="${y0 + 148}" width="${w - 88}" height="3" fill="${t.glow}"/>`);
      svgParts.push(`<text x="${x0 + w / 2}" y="${y0 + 190}" text-anchor="middle" font-family="sans-serif" font-weight="600" font-size="22" letter-spacing="4" fill="${t.glow}">${t.sub}</text>`);
    } else if (t.style === 'panel') {
      // Clean brushed financial facade header
      svgParts.push(`<rect x="${x0 + 8}" y="${y0 + 24}" width="${w - 16}" height="${h - 48}" fill="#121a26" stroke="${t.glow}" stroke-width="2" opacity="0.95"/>`);
      svgParts.push(`<rect x="${x0 + 20}" y="${y0 + 52}" width="10" height="140" fill="${t.glow}"/>`);
      svgParts.push(`<text x="${x0 + 44}" y="${y0 + 114}" font-family="sans-serif" font-weight="700" font-size="32" letter-spacing="2" fill="${t.fg}">${t.title}</text>`);
      svgParts.push(`<text x="${x0 + 44}" y="${y0 + 150}" font-family="sans-serif" font-size="16" letter-spacing="3" fill="${t.glow}">${t.sub}</text>`);
    } else {
      // Editorial LED billboard with diagonal graphic sweep & crisp typography
      svgParts.push(`<rect x="${x0 + 6}" y="${y0 + 6}" width="${w - 12}" height="${h - 12}" fill="${t.bg}" stroke="${t.glow}" stroke-width="3"/>`);
      svgParts.push(`<polygon points="${x0 + 6},${y0 + 178} ${x0 + w - 6},${y0 + 82} ${x0 + w - 6},${y0 + 126} ${x0 + 6},${y0 + 220}" fill="${t.glow}" opacity="0.28"/>`);
      svgParts.push(`<circle cx="${x0 + w - 58}" cy="${y0 + 64}" r="30" fill="${t.glow}" opacity="0.32"/>`);
      svgParts.push(`<text x="${x0 + 22}" y="${y0 + 104}" font-family="sans-serif" font-weight="800" font-size="30" letter-spacing="2" fill="${t.fg}">${t.title}</text>`);
      svgParts.push(`<text x="${x0 + 22}" y="${y0 + 142}" font-family="sans-serif" font-weight="600" font-size="16" letter-spacing="3" fill="${t.glow}">${t.sub}</text>`);
      svgParts.push(`<rect x="${x0 + 22}" y="${y0 + 162}" width="92" height="5" fill="${t.glow}"/>`);
    }
  }
  svgParts.push('</svg>');

  const { data, info } = await sharp(Buffer.from(svgParts.join('\n')))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  for (let i = 0; i < 16; i++) {
    extrudeGutter(data, info.width, (i % 4) * TILE, Math.floor(i / 4) * TILE, TILE, TILE, PAD);
  }

  const outPath = path.join(OUT_DIR, 'commercial-atlas.webp');
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .webp({ quality: 90, effort: 5 })
    .toFile(outPath);

  return { tiles: COMMERCIAL_TILES.map((t, i) => ({ index: i, title: t.title, style: t.style })), bytes: fs.statSync(outPath).size };
}

const interior = await bakeInteriorAtlas();
const commercial = await bakeCommercialAtlas();
const manifest = {
  version: '3.0.0',
  interiorAtlas: {
    path: 'world/city/interior-atlas.webp',
    path1k: 'world/city/interior-atlas-1k.webp',
    grid: [4, 4],
    tilePx: 512,
    gutterPx: 4,
    faces: {
      back: [0, 0, 0.5, 0.5],
      ceiling: [0.5, 0, 0.5, 0.5],
      floor: [0, 0.5, 0.5, 0.5],
      left: [0.5, 0.5, 0.25, 0.25],
      right: [0.75, 0.5, 0.25, 0.25],
      decor: [0.5, 0.75, 0.5, 0.25],
    },
    rooms: interior.tilesMeta,
  },
  commercialAtlas: {
    path: 'world/city/commercial-atlas.webp',
    grid: [4, 4],
    tilePx: 256,
    gutterPx: 4,
    tiles: commercial.tiles,
  },
};
fs.writeFileSync(path.join(OUT_DIR, 'city-atlas.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('[bake_city_atlas] interior 2K:', interior.bytes2k, 'B | 1K:', interior.bytes1k, 'B | commercial:', commercial.bytes, 'B');

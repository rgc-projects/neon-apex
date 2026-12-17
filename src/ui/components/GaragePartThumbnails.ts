import type { MechanicalSlot } from '../../progression/VehicleMechanicalLoadout';
import type {
  BodyKitId,
  CamberPreset,
  ExhaustStyleId,
  HeadlightTintId,
  LiveryPatternId,
  PaintFinish,
  RimStyleId,
  SpoilerId,
  StancePresetId,
  TireStyleId,
  WindowTintId,
} from '../../progression/VehicleVisualLoadout';

export type PartTier = 'stock' | 'street' | 'sport' | 'race' | 'legendary';

export interface MechanicalThumbResult {
  html: string;
  tier: PartTier;
  badge: string;
}

const SVG_BASE = 'xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"';

let uidSeq = 0;
function uid(prefix: string): string {
  uidSeq = (uidSeq + 1) % 100000;
  return `${prefix}${uidSeq}`;
}

export function rgbToHex(rgb: number): string {
  return '#' + (rgb & 0xffffff).toString(16).padStart(6, '0');
}

function adjustHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  if (Number.isNaN(n)) return hex;
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * factor)));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

/* ==================== 1. LEFT SUB-RAIL VECTOR ICONS (ZERO OS EMOJI) ==================== */
const CAT_PATHS: Record<string, string> = {
  engine:
    '<path d="M4 10h2v6H4zM6 9h2l2-2h6l2 2h2v7h-3l-2 2H9l-2-2H6V9z"/><path d="M10 4h4M12 4v3M10 12h4"/>',
  aspiration:
    '<circle cx="11" cy="13" r="6"/><circle cx="11" cy="13" r="2.2"/><path d="M11 7h9v4h-3.2"/><path d="M11 10.8v-1.8M13.2 13h1.8M11 15.2V17M8.8 13H7"/>',
  exhaust:
    '<path d="M3 16h7l3-4h6"/><ellipse cx="19.5" cy="12" rx="1.6" ry="2.6"/><path d="M17 7c1.2-.8 2.6-.5 3.6.3M18.5 17c1.1.5 2.2.3 3-.4"/>',
  tires:
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.2"/><path d="M12 3.5v4.3M12 16.2v4.3M3.5 12h4.3M16.2 12h4.3"/>',
  transmission:
    '<circle cx="7.5" cy="7.5" r="2.2"/><circle cx="16.5" cy="7.5" r="2.2"/><circle cx="7.5" cy="16.5" r="2.2"/><circle cx="16.5" cy="16.5" r="2.2"/><path d="M7.5 9.7v4.6M16.5 9.7v4.6M7.5 12h9"/>',
  nitro:
    '<rect x="7.5" y="7" width="9" height="13" rx="3.2"/><path d="M10 7V4.5h4V7M12 10.5l-1.8 3h2.1l-.8 3 2.5-3.4h-2l.7-2.6z"/>',
  spoiler:
    '<path d="M3 9.5l18-2.5-1.2 3.2L4.2 12z"/><path d="M8 11.4v6.6M16 10.4v7.6M5 18h14"/>',
  bodyKit:
    '<path d="M4 14.5l2.5-5h11l2.5 5v3H4v-3z"/><path d="M2.5 17.5h19M7 14.5h10M6.5 11.5h11"/>',
  exhaustStyle:
    '<rect x="3" y="8" width="18" height="8" rx="2.5"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/>',
  rimStyle:
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v6M19.4 7.8l-5.2 3M19.4 16.2l-5.2-3M12 20.5v-6M4.6 16.2l5.2-3M4.6 7.8l5.2 3"/>',
  rimColor:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4a8 8 0 0 1 8 8h-5a3 3 0 0 0-3-3V4z" fill="currentColor" opacity="0.28"/>',
  tireStyle:
    '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="6" stroke-dasharray="3 2.2"/><circle cx="12" cy="12" r="3"/>',
  caliper:
    '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/><path d="M15.5 6.5a7.5 7.5 0 0 1 3.8 5.5l-3.2.5a4.5 4.5 0 0 0-2.3-3.4l1.7-2.6z" fill="currentColor" opacity="0.45"/>',
  stance:
    '<path d="M4 13l2-4h12l2 4v2.5H4V13z"/><path d="M2.5 18.5h19M12 3v4.5M9.8 5.5L12 7.8l2.2-2.3"/>',
  pack:
    '<path d="M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H12a2 2 0 0 1 0-4h4.5A4.5 4.5 0 0 0 12 3z"/><circle cx="7.8" cy="10.5" r="1"/><circle cx="10.8" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
  livery:
    '<path d="M5 4h14v16H5z"/><path d="M10 4v16M14 4v16" stroke-dasharray="2.5 2"/><path d="M5 12h14" opacity="0.5"/>',
  finish:
    '<circle cx="12" cy="12" r="8"/><path d="M8.5 8.5a4.5 4.5 0 0 1 5-1.5"/><path d="M17.5 4.5l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8z"/>',
  glass:
    '<path d="M4.5 16.5L7.5 7.5h12l-3 9h-12z"/><path d="M9.5 10l-2 4M13 10l-1.8 3.6"/>',
  lights:
    '<path d="M3 10.5c0-2 2.5-3.5 5.5-3.5h2v10h-2C5.5 17 3 15.5 3 13.5v-3z"/><path d="M13 8.5l7.5-2.5M13 12h8M13 15.5l7.5 2.5"/>',
  fx:
    '<path d="M12 3l1.8 4.8L19 9.5l-5.2 1.7L12 16l-1.8-4.8L5 9.5l5.2-1.7L12 3z"/><path d="M5 19h14" stroke-dasharray="2 2"/>',
};

export function garageCategoryIcon(catId: string): string {
  const path = CAT_PATHS[catId] ?? CAT_PATHS.engine;
  return `<svg ${SVG_BASE} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
}

/* ==================== 2. PERFORMANCE MECHANICAL PART THUMBNAILS + TIER FRAMES ==================== */
const MECH_TIER_MAP: Record<string, { tier: PartTier; badge: string }> = {
  stock: { tier: 'stock', badge: 'OEM' },
  // Engine
  'street-ecu': { tier: 'street', badge: 'STG 1' },
  'race-forged': { tier: 'sport', badge: 'STG 2' },
  'apex-gt3': { tier: 'race', badge: 'STG 3' },
  'swap-v8tt': { tier: 'legendary', badge: 'V8TT' },
  'swap-v12': { tier: 'legendary', badge: 'V12' },
  'swap-ev': { tier: 'legendary', badge: 'EV' },
  // Aspiration
  supercharger: { tier: 'sport', badge: 'STG 2' },
  'twin-turbo': { tier: 'race', badge: 'PRO' },
  // Exhaust
  'sport-flow': { tier: 'street', badge: 'STG 1' },
  'titanium-straight': { tier: 'sport', badge: 'STG 2' },
  'anti-lag-race': { tier: 'race', badge: 'PRO' },
  // Tires
  'semi-slick': { tier: 'street', badge: 'GRIP' },
  'drift-compound': { tier: 'sport', badge: 'DRIFT' },
  'race-slick': { tier: 'race', badge: 'SLICK' },
  // Transmission
  'close-ratio': { tier: 'street', badge: 'ACCEL' },
  'long-gear': { tier: 'sport', badge: 'TOP' },
  'race-sequential': { tier: 'race', badge: 'SEQ' },
  // Nitro
  'burst-jet': { tier: 'street', badge: 'BURST' },
  'endurance-tank': { tier: 'sport', badge: 'TANK' },
  'race-dual-stage': { tier: 'race', badge: 'DUAL' },
};

function mechSvgBody(slot: MechanicalSlot, id: string): string {
  if (slot === 'engine') {
    if (id === 'street-ecu') {
      return `<rect x="11" y="11" width="22" height="20" rx="3.5" fill="currentColor" fill-opacity="0.14"/>
        <path d="M16 7v4M22 7v4M28 7v4M16 31v4M22 31v4M28 31v4M7 16h4M7 22h4M7 26h4M33 16h4M33 22h4M33 26h4"/>
        <path d="M23 15l-4.5 6.5h4L21 27l5.5-7h-4l.5-5z" fill="currentColor"/>`;
    }
    if (id === 'race-forged') {
      return `<rect x="11" y="10" width="9" height="8" rx="1.8" fill="currentColor" fill-opacity="0.18"/>
        <rect x="24" y="14" width="9" height="8" rx="1.8" fill="currentColor" fill-opacity="0.18"/>
        <path d="M12.5 13h6M25.5 17h6M15.5 18v9M28.5 22v6"/>
        <circle cx="15.5" cy="30" r="3.5"/><circle cx="28.5" cy="31" r="3.5"/><path d="M19 30.4l6 .4"/>`;
    }
    if (id === 'apex-gt3') {
      return `<path d="M10 15l2-6h4l1 6M19 15l1-6h4l1 6M28 15l1-6h4l2 6"/>
        <path d="M8 17h28l-2 15H10L8 17z" fill="currentColor" fill-opacity="0.14"/>
        <path d="M13 22h18M15 27h14"/>`;
    }
    if (id === 'swap-v8tt') {
      return `<path d="M9 13l7 5v12h12V18l7-5" fill="currentColor" fill-opacity="0.12"/>
        <circle cx="11" cy="25" r="4.5"/><circle cx="11" cy="25" r="1.5"/>
        <circle cx="33" cy="25" r="4.5"/><circle cx="33" cy="25" r="1.5"/>
        <path d="M15 11l7 4 7-4M17 21h10M18 26h8"/>`;
    }
    if (id === 'swap-v12') {
      return `<path d="M8 14h28l-3 17H11L8 14z" fill="currentColor" fill-opacity="0.16"/>
        <path d="M12 10v4M16 10v4M20 10v4M24 10v4M28 10v4M32 10v4"/>
        <path d="M13 20l4 6 4-6M25 20v6M29 20h4v3h-4v3h4"/>`;
    }
    if (id === 'swap-ev') {
      return `<circle cx="22" cy="21" r="11" fill="currentColor" fill-opacity="0.14"/>
        <circle cx="22" cy="21" r="7" stroke-dasharray="3.5 2.5"/>
        <path d="M23.2 13.5l-5.2 8h4.2l-1.4 7 6.2-8.5h-4.3l.5-6.5z" fill="currentColor"/>`;
    }
    // stock engine block
    return `<path d="M7 18h3v10H7zM10 16h3l3-3h12l3 3h4v12h-5l-3 3H16l-3-3h-3V16z" fill="currentColor" fill-opacity="0.14"/>
      <path d="M18 9h8M22 9v4M17 22h10"/>`;
  }

  if (slot === 'aspiration') {
    if (id === 'supercharger') {
      return `<rect x="9" y="13" width="26" height="14" rx="4" fill="currentColor" fill-opacity="0.15"/>
        <circle cx="16.5" cy="20" r="4"/><circle cx="27.5" cy="20" r="4"/>
        <path d="M16.5 16v8M27.5 16v8M11 31h22M14 27v4M30 27v4"/>`;
    }
    if (id === 'twin-turbo') {
      return `<circle cx="14.5" cy="18" r="6" fill="currentColor" fill-opacity="0.16"/><circle cx="14.5" cy="18" r="2.2"/>
        <circle cx="29.5" cy="18" r="6" fill="currentColor" fill-opacity="0.16"/><circle cx="29.5" cy="18" r="2.2"/>
        <path d="M14.5 12h15M12 24v6h20v-6M16 28h12"/>`;
    }
    return `<path d="M9 12h26v6H9z" fill="currentColor" fill-opacity="0.14"/>
      <path d="M13 18v12M19 18v12M25 18v12M31 18v12M10 30h24"/>`;
  }

  if (slot === 'exhaust') {
    if (id === 'sport-flow') {
      return `<path d="M7 27h9l5-8h15"/>
        <rect x="17" y="16" width="11" height="7" rx="3" transform="rotate(-32 22 19)" fill="currentColor" fill-opacity="0.18"/>
        <path d="M31 13l4-2-1 4"/>`;
    }
    if (id === 'titanium-straight') {
      return `<path d="M6 29l11-4 14-12 6-1" stroke-width="2.6"/>
        <path d="M9 32l11-4 14-12 5-1" opacity="0.55"/>
        <ellipse cx="36.5" cy="13.5" rx="2" ry="3.4" fill="currentColor" fill-opacity="0.35"/>`;
    }
    if (id === 'anti-lag-race') {
      return `<path d="M6 27h11l5-7h8" stroke-width="2.4"/>
        <ellipse cx="30" cy="20" rx="1.8" ry="3.2"/>
        <path d="M33 17c2.8-2.5 5.2-1.2 6.5.5-2 .6-2.5 2-1 3.8-2.4.6-4.2-.2-5.5-1.3" fill="currentColor" fill-opacity="0.4"/>`;
    }
    return `<rect x="13" y="16" width="16" height="10" rx="4" fill="currentColor" fill-opacity="0.14"/>
      <path d="M6 24h7M29 21h9"/>`;
  }

  if (slot === 'tires') {
    if (id === 'semi-slick') {
      return `<rect x="13" y="8" width="18" height="26" rx="5" fill="currentColor" fill-opacity="0.15"/>
        <path d="M13 14l7 3M13 21l7 3M13 28l7 3M31 14l-7 3M31 21l-7 3M31 28l-7 3"/>`;
    }
    if (id === 'drift-compound') {
      return `<circle cx="19" cy="22" r="10" fill="currentColor" fill-opacity="0.14"/>
        <circle cx="19" cy="22" r="4.5"/>
        <path d="M29 15c3.5-2 6.5-1 8 1.5M30 22c3.5-1.2 6 0 7.5 2M27 29c3.5 0 6 1 8 3" stroke-dasharray="3 2"/>`;
    }
    if (id === 'race-slick') {
      return `<rect x="12" y="8" width="20" height="26" rx="5.5" fill="currentColor" fill-opacity="0.22"/>
        <path d="M16 11v20M28 11v20" opacity="0.45"/><path d="M12 18h20" stroke-dasharray="2 3" opacity="0.35"/>`;
    }
    return `<rect x="13" y="8" width="18" height="26" rx="5" fill="currentColor" fill-opacity="0.14"/>
      <path d="M19 8v26M25 8v26M13 15h6M25 15h6M13 22h6M25 22h6M13 29h6M25 29h6"/>`;
  }

  if (slot === 'transmission') {
    if (id === 'close-ratio') {
      return `<circle cx="16" cy="22" r="6.5" fill="currentColor" fill-opacity="0.15"/><circle cx="16" cy="22" r="2.2"/>
        <circle cx="28" cy="18" r="5.5" fill="currentColor" fill-opacity="0.15"/><circle cx="28" cy="18" r="2"/>
        <path d="M29 31l4-5 4 5M33 26v8"/>`;
    }
    if (id === 'long-gear') {
      return `<circle cx="15" cy="22" r="5" fill="currentColor" fill-opacity="0.14"/>
        <circle cx="27" cy="20" r="8" fill="currentColor" fill-opacity="0.18"/><circle cx="27" cy="20" r="2.8"/>
        <path d="M8 12h12M11 8h10"/>`;
    }
    if (id === 'race-sequential') {
      return `<rect x="11" y="9" width="22" height="24" rx="4" fill="currentColor" fill-opacity="0.15"/>
        <path d="M22 12v18M17 16l5-4 5 4M17 26l5 4 5-4"/>`;
    }
    return `<circle cx="14" cy="13" r="2.5"/><circle cx="22" cy="13" r="2.5"/><circle cx="30" cy="13" r="2.5"/>
      <circle cx="14" cy="29" r="2.5"/><circle cx="22" cy="29" r="2.5"/><circle cx="30" cy="29" r="2.5"/>
      <path d="M14 15.5v11M22 15.5v11M30 15.5v11M14 21h16"/>`;
  }

  // Nitro
  if (id === 'burst-jet') {
    return `<rect x="12" y="13" width="11" height="20" rx="4" fill="currentColor" fill-opacity="0.18"/>
      <path d="M15 13V9h5v4M25 14l9-4-3 7 4 1-9 7 2-6-3-1z" fill="currentColor" fill-opacity="0.45"/>`;
  }
  if (id === 'endurance-tank') {
    return `<rect x="10" y="12" width="10" height="21" rx="3.5" fill="currentColor" fill-opacity="0.18"/>
      <rect x="24" y="12" width="10" height="21" rx="3.5" fill="currentColor" fill-opacity="0.18"/>
      <path d="M15 12V8.5h14V12M20 22h4"/>`;
  }
  if (id === 'race-dual-stage') {
    return `<rect x="9" y="13" width="10" height="20" rx="3.5" transform="rotate(-10 14 23)" fill="currentColor" fill-opacity="0.22"/>
      <rect x="25" y="13" width="10" height="20" rx="3.5" transform="rotate(10 30 23)" fill="currentColor" fill-opacity="0.22"/>
      <circle cx="22" cy="10" r="3.2"/><path d="M22 10l1.8-1.5"/>`;
  }
  return `<rect x="15" y="12" width="14" height="21" rx="4.5" fill="currentColor" fill-opacity="0.14"/>
    <path d="M19 12V8.5h6V12M22.5 17.5l-2.5 4.2h2.8l-1 4.3 3.4-4.8h-2.8l.8-3.7z" fill="currentColor"/>`;
}

export function renderMechanicalThumb(slot: MechanicalSlot, id: string): MechanicalThumbResult {
  const meta = MECH_TIER_MAP[id] ?? { tier: 'street' as PartTier, badge: 'PRO' };
  const svg = `<svg ${SVG_BASE} class="gp-svg" viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${mechSvgBody(slot, id)}</svg>`;
  const html = `<span class="gp-thumb gp-tier-${meta.tier}">${svg}<em class="gp-tier-tag">${meta.badge}</em></span>`;
  return { html, tier: meta.tier, badge: meta.badge };
}

/* ==================== 3. LIVE-COLORED RIM SPOKE THUMBNAILS (8 STYLES) ==================== */
export function renderRimThumb(rimId: RimStyleId, rimHex: string, caliperHex: string): string {
  const rim = rimHex || '#cbd5e1';
  const rimDark = adjustHex(rim, 0.58);
  const cal = caliperHex || '#ef4444';

  const spokeAngles = (count: number, offset = 0): number[] =>
    Array.from({ length: count }, (_, i) => offset + (i * 360) / count);

  const polar = (deg: number, r: number): [number, number] => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [22 + Math.cos(rad) * r, 22 + Math.sin(rad) * r];
  };

  let spokes = '';
  if (rimId === 'stock') {
    spokes = spokeAngles(5)
      .map((a) => {
        const [x1, y1] = polar(a - 7, 15.2);
        const [x2, y2] = polar(a + 7, 15.2);
        return `<line x1="22" y1="22" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${rim}" stroke-width="1.8"/>
                <line x1="22" y1="22" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${rim}" stroke-width="1.8"/>`;
      })
      .join('');
  } else if (rimId === 'forged-5') {
    spokes = spokeAngles(5)
      .map((a) => {
        const [lx, ly] = polar(a - 11, 15.6);
        const [rx, ry] = polar(a + 11, 15.6);
        const [mx, my] = polar(a, 7.5);
        return `<path d="M22 22 L${mx.toFixed(1)} ${my.toFixed(1)} L${lx.toFixed(1)} ${ly.toFixed(1)} M${mx.toFixed(1)} ${my.toFixed(1)} L${rx.toFixed(1)} ${ry.toFixed(1)}" stroke="${rim}" stroke-width="2.1" stroke-linecap="round"/>`;
      })
      .join('');
  } else if (rimId === 'mesh-bbs') {
    spokes = spokeAngles(10)
      .map((a) => {
        const [x1, y1] = polar(a - 14, 15.4);
        const [x2, y2] = polar(a + 14, 15.4);
        const [bx, by] = polar(a, 6);
        return `<path d="M${bx.toFixed(1)} ${by.toFixed(1)} L${x1.toFixed(1)} ${y1.toFixed(1)} M${bx.toFixed(1)} ${by.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${rim}" stroke-width="1.25"/>`;
      })
      .join('');
  } else if (rimId === 'turbofan') {
    const vanes = spokeAngles(16)
      .map((a) => {
        const [x1, y1] = polar(a, 10.2);
        const [x2, y2] = polar(a + 10, 15.4);
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0b1324" stroke-width="1.35"/>`;
      })
      .join('');
    spokes = `<circle cx="22" cy="22" r="15.2" fill="${rim}" fill-opacity="0.86"/>
      <circle cx="22" cy="22" r="9.6" fill="${rimDark}" stroke="#0b1324" stroke-width="1"/>
      ${vanes}
      <circle cx="22" cy="22" r="4.2" fill="#0b1324" stroke="${rim}" stroke-width="1.2"/>`;
  } else if (rimId === 'cyber-blade') {
    spokes = spokeAngles(5)
      .map((a) => {
        const [x1, y1] = polar(a, 5.5);
        const [cx, cy] = polar(a + 24, 11.5);
        const [x2, y2] = polar(a + 36, 15.5);
        const [x3, y3] = polar(a + 16, 15.5);
        return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} Z" fill="${rim}" fill-opacity="0.92"/>`;
      })
      .join('');
  } else if (rimId === 'te37-6spoke') {
    spokes = spokeAngles(6)
      .map((a) => {
        const [x, y] = polar(a, 15.2);
        return `<line x1="22" y1="22" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${rim}" stroke-width="3.6" stroke-linecap="butt"/>`;
      })
      .join('');
  } else if (rimId === 'gt3-yspoke') {
    spokes =
      spokeAngles(5)
        .map((a) => {
          const [mx, my] = polar(a, 8.8);
          const [lx, ly] = polar(a - 16, 15.4);
          const [rx, ry] = polar(a + 16, 15.4);
          return `<path d="M22 22 L${mx.toFixed(1)} ${my.toFixed(1)} L${lx.toFixed(1)} ${ly.toFixed(1)} M${mx.toFixed(1)} ${my.toFixed(1)} L${rx.toFixed(1)} ${ry.toFixed(1)}" stroke="${rim}" stroke-width="1.75" stroke-linecap="round"/>`;
        })
        .join('') + `<polygon points="22,18.2 25.3,20.1 25.3,23.9 22,25.8 18.7,23.9 18.7,20.1" fill="${cal}" stroke="#0f172a" stroke-width="0.9"/>`;
  } else {
    // deep-dish-star (3-piece riveted)
    const rivets = spokeAngles(12)
      .map((a) => {
        const [rx, ry] = polar(a, 15.4);
        return `<circle cx="${rx.toFixed(1)}" cy="${ry.toFixed(1)}" r="0.85" fill="#f8fafc"/>`;
      })
      .join('');
    const star = spokeAngles(5)
      .map((a) => {
        const [x, y] = polar(a, 13.8);
        return `<line x1="22" y1="22" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${rim}" stroke-width="3.8" stroke-linecap="round"/>`;
      })
      .join('');
    spokes = `<circle cx="22" cy="22" r="15.4" fill="none" stroke="${rim}" stroke-width="1.8" opacity="0.55"/>${star}${rivets}`;
  }

  return `<span class="gp-thumb gp-thumb-visual"><svg ${SVG_BASE} class="gp-svg" viewBox="0 0 44 44">
    <circle cx="22" cy="22" r="19.5" fill="#090e1a" stroke="#334155" stroke-width="2.4"/>
    <circle cx="22" cy="22" r="15.6" fill="#0f172a" stroke="${rim}" stroke-width="1.8"/>
    <path d="M31.5 14.5 A11.5 11.5 0 0 1 33.4 24.2 L29.2 23.4 A7.5 7.5 0 0 0 28 17.2 Z" fill="${cal}" opacity="0.92"/>
    <circle cx="22" cy="22" r="11.2" fill="none" stroke="#475569" stroke-width="0.8" stroke-dasharray="2 2"/>
    ${spokes}
    ${rimId === 'gt3-yspoke' ? '' : `<circle cx="22" cy="22" r="3.2" fill="#0b1324" stroke="${rim}" stroke-width="1.3"/>`}
  </svg></span>`;
}

/* ==================== 4. SPOILER / BODYKIT / EXHAUST SILHOUETTES ==================== */
export function renderSpoilerThumb(id: SpoilerId): string {
  const deck = '<path d="M4 33 Q16 26 30 27 L40 29 L40 35 L4 35 Z" fill="#1e293b" stroke="#475569" stroke-width="1.3"/>';
  let wing = '';
  if (id === 'stock') {
    wing = '<path d="M12 27.5 Q22 25 32 27" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>';
  } else if (id === 'gt-carbon') {
    wing =
      '<path d="M14 27V16M30 27.5V16" stroke="#94a3b8" stroke-width="2"/><path d="M7 15 L37 13 L35 17 L9 18 Z" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="1.6"/><path d="M7 12v8M37 10v8" stroke="#e2e8f0" stroke-width="2"/>';
  } else if (id === 'aero-fin') {
    wing =
      '<path d="M10 27 Q20 20 35 23 L32 27.5 Z" fill="#38bdf8" fill-opacity="0.25" stroke="#38bdf8" stroke-width="1.6"/><path d="M17 24l11-2" stroke="#e2e8f0" stroke-width="1.3"/>';
  } else if (id === 'time-attack') {
    wing =
      '<path d="M14 27V14M30 27.5V14" stroke="#94a3b8" stroke-width="2"/><path d="M6 12 L38 10 L36 13.5 L8 15 Z" fill="#a855f7" fill-opacity="0.32" stroke="#c084fc" stroke-width="1.5"/><path d="M8 18 L36 16.5 L34.5 19.5 L9.5 20.5 Z" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="1.4"/><path d="M6 9v13M38 7v13" stroke="#f8fafc" stroke-width="2"/>';
  } else if (id === 'cyber-blade') {
    wing =
      '<path d="M13 27l3-9M31 27.5l-3-9" stroke="#64748b" stroke-width="2"/><path d="M5 17 L22 14 L39 17 L36 20 L22 17.5 L8 20 Z" fill="#06b6d4" fill-opacity="0.26" stroke="#22d3ee" stroke-width="1.6"/><path d="M9 18.2 L22 15.8 L35 18.2" stroke="#67e8f9" stroke-width="1.8"/>';
  } else if (id === 'swan-neck') {
    wing =
      '<path d="M15 27 C14 17 14 11 18 11 L18 14M29 27.5 C30 17 30 11 26 11 L26 14" fill="none" stroke="#f8fafc" stroke-width="1.9" stroke-linecap="round"/><path d="M6 15.5 L38 14 L36.5 17.5 L7.5 18.5 Z" fill="#38bdf8" fill-opacity="0.3" stroke="#38bdf8" stroke-width="1.5"/>';
  } else if (id === 'ducktail-carbon') {
    wing =
      '<path d="M9 28 Q22 25 34 18 L38 22 Q29 28 12 29.5 Z" fill="#38bdf8" fill-opacity="0.3" stroke="#38bdf8" stroke-width="1.7"/>';
  } else {
    // chassis-gt
    wing =
      '<path d="M15 34V11M29 34V11" stroke="#f8fafc" stroke-width="2.1"/><path d="M5 10.5 L39 9 L37 13.5 L7 14.5 Z" fill="#f59e0b" fill-opacity="0.32" stroke="#fbbf24" stroke-width="1.6"/><path d="M5 7v10M39 6v10" stroke="#fbbf24" stroke-width="2"/>';
  }
  return `<span class="gp-thumb gp-thumb-visual"><svg ${SVG_BASE} class="gp-svg" viewBox="0 0 44 44" fill="none">${deck}${wing}</svg></span>`;
}

export function renderBodyKitThumb(id: BodyKitId): string {
  const baseBody =
    '<path d="M15 8 C17 5.5 27 5.5 29 8 L31 15 L31.5 31 L29 37 L15 37 L12.5 31 L13 15 Z" fill="#1e293b" stroke="#64748b" stroke-width="1.3"/><path d="M16.5 15.5 Q22 13 27.5 15.5 L26.5 24 Q22 25.5 17.5 24 Z" fill="#0f172a" stroke="#475569" stroke-width="1"/>';
  let aero = '';
  if (id === 'carbon-street') {
    aero =
      '<path d="M13 7.5 Q22 4 31 7.5" stroke="#22d3ee" stroke-width="2.4" stroke-linecap="round"/><path d="M11 16v14M33 16v14" stroke="#22d3ee" stroke-width="2" stroke-linecap="round"/><path d="M14 38h16" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round"/>';
  } else if (id === 'gt-wide') {
    aero =
      '<path d="M11 7.5 Q22 3 33 7.5" stroke="#fbbf24" stroke-width="2.6" stroke-linecap="round"/><path d="M10 11l3 1M34 11l-3 1" stroke="#22d3ee" stroke-width="2"/><path d="M10 14 C8.5 18 8.5 28 10 33M34 14 C35.5 18 35.5 28 34 33" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round"/><path d="M13 38.5h18M16 36.5v3M20 36.5v3M24 36.5v3M28 36.5v3" stroke="#22d3ee" stroke-width="1.6"/>';
  }
  return `<span class="gp-thumb gp-thumb-visual"><svg ${SVG_BASE} class="gp-svg" viewBox="0 0 44 44" fill="none">${baseBody}${aero}</svg></span>`;
}

export function renderExhaustThumb(id: ExhaustStyleId): string {
  const bumper =
    '<path d="M4 16 Q22 12 40 16 L38 29 Q22 32 6 29 Z" fill="#131c31" stroke="#475569" stroke-width="1.3"/><path d="M7 18.5h8M29 18.5h8" stroke="#f43f5e" stroke-width="1.8" stroke-linecap="round"/>';
  let pipes = '';
  if (id === 'stock') {
    pipes =
      '<circle cx="13" cy="25.5" r="2.7" fill="#090e1a" stroke="#94a3b8" stroke-width="1.7"/><circle cx="31" cy="25.5" r="2.7" fill="#090e1a" stroke="#94a3b8" stroke-width="1.7"/>';
  } else if (id === 'quad-titanium') {
    pipes = [10, 15.5, 28.5, 34]
      .map(
        (x) =>
          `<circle cx="${x}" cy="25.5" r="2.2" fill="#0f172a" stroke="#38bdf8" stroke-width="1.6"/><circle cx="${x}" cy="25.5" r="0.9" fill="#a855f7"/>`
      )
      .join('');
  } else if (id === 'center-cannon') {
    pipes =
      '<circle cx="22" cy="25.5" r="4.6" fill="#090e1a" stroke="#fb923c" stroke-width="2.1"/><circle cx="22" cy="25.5" r="2.1" fill="#f97316" fill-opacity="0.55"/>';
  } else if (id === 'dual-side-exit') {
    return `<span class="gp-thumb gp-thumb-visual"><svg ${SVG_BASE} class="gp-svg" viewBox="0 0 44 44" fill="none">
      <path d="M5 25 L10 17 L28 16 L39 22 L39 28 L5 28 Z" fill="#131c31" stroke="#475569" stroke-width="1.3"/>
      <circle cx="13" cy="28" r="4.2" fill="#090e1a" stroke="#64748b" stroke-width="1.6"/>
      <circle cx="33" cy="28" r="4.2" fill="#090e1a" stroke="#64748b" stroke-width="1.6"/>
      <circle cx="21" cy="26.5" r="2.1" fill="#090e1a" stroke="#22d3ee" stroke-width="1.7"/>
      <circle cx="26" cy="26.5" r="2.1" fill="#090e1a" stroke="#22d3ee" stroke-width="1.7"/>
      <path d="M19 31.5l-4 2.5M25 31.5l-4 2.5" stroke="#fb923c" stroke-width="1.5" stroke-linecap="round"/>
    </svg></span>`;
  } else if (id === 'twin-center-dtm') {
    pipes =
      '<circle cx="18.8" cy="25.5" r="2.9" fill="#090e1a" stroke="#22d3ee" stroke-width="1.8"/><circle cx="25.2" cy="25.5" r="2.9" fill="#090e1a" stroke="#22d3ee" stroke-width="1.8"/>';
  } else {
    // pagani-quad-center
    pipes = [
      [19.5, 23.2],
      [24.5, 23.2],
      [19.5, 27.6],
      [24.5, 27.6],
    ]
      .map(
        ([x, y]) => `<circle cx="${x}" cy="${y}" r="1.9" fill="#090e1a" stroke="#fbbf24" stroke-width="1.5"/>`
      )
      .join('');
  }
  return `<span class="gp-thumb gp-thumb-visual"><svg ${SVG_BASE} class="gp-svg" viewBox="0 0 44 44" fill="none">${bumper}${pipes}</svg></span>`;
}

/* ==================== 5. LIVE-COLORED TOP-DOWN LIVERY THUMBNAILS (10 PATTERNS) ==================== */
export function renderLiveryThumb(
  patternId: LiveryPatternId,
  baseHex: string,
  secHex: string,
  accentHex: string,
  raceNumber: number
): string {
  const clipId = uid('lv_');
  const gradId = uid('lg_');
  const base = baseHex || '#1e293b';
  const sec = secHex || '#f8fafc';
  const acc = accentHex || '#22d3ee';
  const numStr = String(raceNumber).padStart(2, '0');

  let patternLayer = '';
  if (patternId === 'dual-stripes') {
    patternLayer = `<rect x="4" y="13.5" width="72" height="4.2" fill="${sec}"/>
      <rect x="4" y="20.3" width="72" height="4.2" fill="${sec}"/>
      <rect x="4" y="12.2" width="72" height="1" fill="${acc}"/>
      <rect x="4" y="24.8" width="72" height="1" fill="${acc}"/>`;
  } else if (patternId === 'offset-gt') {
    patternLayer = `<rect x="4" y="10" width="72" height="5.5" fill="${sec}"/>
      <rect x="4" y="16.4" width="72" height="1.8" fill="${acc}"/>`;
  } else if (patternId === 'two-tone') {
    patternLayer = `<rect x="4" y="19" width="72" height="19" fill="${sec}"/>
      <rect x="4" y="18" width="72" height="2" fill="${acc}"/>`;
  } else if (patternId === 'cyber-fade') {
    patternLayer = `<defs><linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${base}"/><stop offset="55%" stop-color="${sec}"/><stop offset="100%" stop-color="${acc}"/>
    </linearGradient></defs><rect x="0" y="0" width="80" height="38" fill="url(#${gradId})"/>`;
  } else if (patternId === 'apex-chevron') {
    patternLayer = `<polygon points="10,19 25,6 32,6 17,19 32,32 25,32" fill="${sec}"/>
      <polygon points="24,19 37,6 42,6 29,19 42,32 37,32" fill="${acc}"/>
      <polygon points="39,19 52,6 57,6 44,19 57,32 52,32" fill="${sec}" opacity="0.85"/>`;
  } else if (patternId === 'digital-camo') {
    patternLayer = `<polygon points="8,8 26,6 22,17 10,16" fill="${sec}" opacity="0.85"/>
      <polygon points="26,14 48,10 42,24 22,22" fill="${acc}" opacity="0.78"/>
      <polygon points="44,6 68,8 62,19 48,17" fill="${sec}" opacity="0.82"/>
      <polygon points="14,24 34,23 30,33 12,31" fill="${acc}" opacity="0.72"/>
      <polygon points="46,22 70,21 66,33 42,31" fill="${sec}" opacity="0.88"/>`;
  } else if (patternId === 'touge-slash') {
    patternLayer = `<polygon points="18,34 34,4 44,4 28,34" fill="${sec}"/>
      <polygon points="34,34 50,4 55,4 39,34" fill="${acc}"/>
      <polygon points="50,34 64,4 68,4 54,34" fill="${sec}" opacity="0.75"/>`;
  } else if (patternId === 'carbon-hood') {
    patternLayer = `<path d="M8 12 L46 11 L46 27 L8 26 Z" fill="#111827"/>
      <path d="M12 13L22 25M20 12L30 26M28 12L38 26M36 12L45 24" stroke="#334155" stroke-width="1.6"/>
      <path d="M8 12 L46 11 M8 26 L46 27" stroke="${acc}" stroke-width="1.3"/>`;
  } else if (patternId === 'circuit-number') {
    patternLayer = `<rect x="4" y="16" width="72" height="6" fill="${sec}" opacity="0.5"/>
      <rect x="27" y="10" width="24" height="18" rx="4" fill="#f8fafc" stroke="${acc}" stroke-width="1.6"/>
      <text x="39" y="23.2" text-anchor="middle" fill="#090e1a" font-family="monospace" font-weight="900" font-size="11.5">${numStr}</text>`;
  }

  return `<svg ${SVG_BASE} class="livery-mini-svg" viewBox="0 0 80 38">
    <defs>
      <clipPath id="${clipId}">
        <path d="M10 10 C18 5.5 58 5.5 68 9.5 C73 11.5 75 15 75 19 C75 23 73 26.5 68 28.5 C58 32.5 18 32.5 10 28 C6.5 26 5 22.8 5 19 C5 15.2 6.5 12 10 10 Z"/>
      </clipPath>
    </defs>
    <g clip-path="url(#${clipId})">
      <rect x="0" y="0" width="80" height="38" fill="${base}"/>
      ${patternLayer}
      ${patternId === 'circuit-number' ? '' : '<path d="M27 11.5 Q39 9.5 49 12.5 L47 25.5 Q39 28.5 27 26.5 Z" fill="#060b16" fill-opacity="0.72" stroke="#94a3b8" stroke-opacity="0.35" stroke-width="0.9"/>'}
    </g>
    <path d="M10 10 C18 5.5 58 5.5 68 9.5 C73 11.5 75 15 75 19 C75 23 73 26.5 68 28.5 C58 32.5 18 32.5 10 28 C6.5 26 5 22.8 5 19 C5 15.2 6.5 12 10 10 Z" fill="none" stroke="rgba(226,232,240,0.45)" stroke-width="1.2"/>
  </svg>`;
}

/* ==================== 6. LIVE-TINTED PAINT FINISH MATERIAL ORBS (9 FINISHES) ==================== */
export function renderPaintFinishOrb(finishId: PaintFinish, baseHex: string): string {
  const base = baseHex || '#dc2626';
  const hi = adjustHex(base, 1.42);
  const dark = adjustHex(base, 0.42);

  let style = '';
  let extra = '';
  switch (finishId) {
    case 'stock':
      style = `background:radial-gradient(circle at 30% 26%, #ffffff 0%, ${hi} 16%, ${base} 52%, ${dark} 100%)`;
      break;
    case 'metallic':
      style = `background:radial-gradient(circle at 28% 24%, #f8fafc 0%, ${hi} 24%, ${base} 58%, #090e1a 100%)`;
      extra = '<span class="gp-orb-grain metallic"></span>';
      break;
    case 'satin':
      style = `background:radial-gradient(circle at 35% 30%, ${hi} 0%, ${base} 56%, ${dark} 100%)`;
      break;
    case 'matte':
      style = `background:radial-gradient(circle at 40% 35%, ${adjustHex(base, 0.96)} 0%, ${adjustHex(base, 0.72)} 65%, ${adjustHex(base, 0.38)} 100%)`;
      break;
    case 'iridescent':
      style = 'background:conic-gradient(from 210deg at 36% 32%, #22d3ee, #a855f7, #f43f5e, #fbbf24, #34d399, #22d3ee)';
      extra = '<span class="gp-orb-spec"></span>';
      break;
    case 'chrome':
      style = 'background:linear-gradient(155deg, #f8fafc 0%, #cbd5e1 26%, #1e293b 49%, #94a3b8 54%, #f1f5f9 76%, #334155 100%)';
      extra = '<span class="gp-orb-spec"></span>';
      break;
    case 'forged-carbon':
      style = 'background:repeating-linear-gradient(35deg,#111827 0 4px,#273244 4px 7px,#0b101d 7px 11px)';
      extra = '<span class="gp-orb-spec"></span>';
      break;
    case 'candy-flake':
      style = `background:radial-gradient(circle at 28% 25%, #ffffff 0%, #fde68a 12%, ${hi} 30%, ${base} 62%, ${dark} 100%)`;
      extra = '<span class="gp-orb-grain flake"></span>';
      break;
    case 'brushed-titanium':
      style = 'background:repeating-linear-gradient(12deg,#cbd5e1 0 1.5px,#94a3b8 1.5px 3px,#64748b 3px 4.5px)';
      extra = '<span class="gp-orb-spec"></span>';
      break;
  }
  return `<span class="gp-orb gp-orb-${finishId}" style="${style}">${extra}</span>`;
}

/* ==================== 7. TIRE WALL / STANCE / CAMBER / GLASS / HEADLIGHT THUMBS ==================== */
export function renderTireStyleThumb(id: TireStyleId): string {
  const ringMap: Record<TireStyleId, { stroke: string; dashed?: boolean }> = {
    stock: { stroke: '#334155' },
    'racing-white': { stroke: '#f8fafc', dashed: true },
    'neon-red': { stroke: '#ef4444' },
    'neon-cyan': { stroke: '#22d3ee' },
    'gold-stripe': { stroke: '#f59e0b' },
  };
  const cfg = ringMap[id] ?? ringMap.stock;
  return `<span class="gp-mini-ico"><svg ${SVG_BASE} viewBox="0 0 32 32" width="28" height="28">
    <circle cx="16" cy="16" r="13.5" fill="#090e1a" stroke="#1e293b" stroke-width="2"/>
    <circle cx="16" cy="16" r="10.2" fill="none" stroke="${cfg.stroke}" stroke-width="${cfg.dashed ? '2.1' : '2'}" ${cfg.dashed ? 'stroke-dasharray="4.5 2.5"' : ''}/>
    <circle cx="16" cy="16" r="6.5" fill="#1e293b" stroke="#64748b" stroke-width="1.2"/>
    <circle cx="16" cy="16" r="2" fill="#94a3b8"/>
  </svg></span>`;
}

export function renderWindowTintThumb(id: WindowTintId): string {
  const fillMap: Record<WindowTintId, { bg: string; glint: string }> = {
    stock: { bg: 'rgba(148,163,184,0.28)', glint: 'rgba(255,255,255,0.55)' },
    'dark-smoke': { bg: 'rgba(30,41,59,0.78)', glint: 'rgba(226,232,240,0.4)' },
    'limo-black': { bg: 'rgba(4,7,15,0.96)', glint: 'rgba(148,163,184,0.28)' },
    'cyber-blue': { bg: 'rgba(2,132,199,0.72)', glint: 'rgba(103,232,249,0.75)' },
  };
  const cfg = fillMap[id] ?? fillMap.stock;
  return `<span class="gp-mini-ico"><svg ${SVG_BASE} viewBox="0 0 34 26" width="30" height="24">
    <path d="M3 22 L9 5 H31 L25 22 Z" fill="${cfg.bg}" stroke="#64748b" stroke-width="1.4"/>
    <path d="M12 8 L8 19 M17 8 L14 16" stroke="${cfg.glint}" stroke-width="1.8" stroke-linecap="round"/>
  </svg></span>`;
}

export function renderHeadlightThumb(id: HeadlightTintId): string {
  const colorMap: Record<HeadlightTintId, string> = {
    stock: '#f1f5f9',
    'le-mans-yellow': '#facc15',
    'ice-cyan': '#22d3ee',
    'crimson-devil': '#f43f5e',
  };
  const c = colorMap[id] ?? '#f1f5f9';
  const gid = uid('hl_');
  return `<span class="gp-mini-ico"><svg ${SVG_BASE} viewBox="0 0 36 26" width="32" height="24">
    <defs><linearGradient id="${gid}" x1="0%" y1="50%" x2="100%" y2="50%">
      <stop offset="0%" stop-color="${c}" stop-opacity="0.88"/><stop offset="100%" stop-color="${c}" stop-opacity="0"/>
    </linearGradient></defs>
    <polygon points="12,8 35,2 35,24 12,18" fill="url(#${gid})"/>
    <rect x="4" y="7" width="9" height="12" rx="3" fill="#0f172a" stroke="${c}" stroke-width="1.5"/>
    <circle cx="9" cy="13" r="2.6" fill="${c}"/>
  </svg></span>`;
}

export function renderStanceThumb(id: StancePresetId): string {
  const y = id === 'stock' ? 9 : id === 'sport' ? 12.5 : 15.5;
  return `<svg ${SVG_BASE} class="gp-seg-svg" viewBox="0 0 38 24" width="30" height="18" fill="none">
    <path d="M4 ${y + 4} L9 ${y} H27 L34 ${y + 3.5} V${y + 6.5} H4 Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.4"/>
    <circle cx="11" cy="19.5" r="3" fill="#090e1a" stroke="currentColor" stroke-width="1.4"/>
    <circle cx="27" cy="19.5" r="3" fill="#090e1a" stroke="currentColor" stroke-width="1.4"/>
    <line x1="2" y1="22.8" x2="36" y2="22.8" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"/>
  </svg>`;
}

export function renderCamberThumb(deg: CamberPreset): string {
  const tilt = deg === 0 ? 0 : deg === 2 ? 9 : 18;
  return `<svg ${SVG_BASE} class="gp-seg-svg" viewBox="0 0 34 24" width="26" height="18" fill="none">
    <line x1="3" y1="21.5" x2="31" y2="21.5" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"/>
    <rect x="6" y="6" width="5.5" height="14" rx="2" transform="rotate(${tilt} 9 20)" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.4"/>
    <rect x="22.5" y="6" width="5.5" height="14" rx="2" transform="rotate(${-tilt} 25 20)" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.4"/>
    <line x1="12" y1="13" x2="22" y2="13" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.3"/>
  </svg>`;
}

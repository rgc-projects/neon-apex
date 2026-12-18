import type { SteerMode } from './SettingsManager';
import { clamp } from '../utils/math';

export type HudAnchor = 'BL' | 'BR' | 'TL' | 'TR';
export type HudControlId =
  | 'joystick'
  | 'steerButtons'
  | 'drift'
  | 'nitro'
  | 'brake'
  | 'gas'
  | 'topTools';
export type HudLayoutPresetId = 'classic' | 'manual_pro' | 'claw_4f';
export type HudCustomSlotId = 'custom_1' | 'custom_2';
export type HudLayoutId = HudLayoutPresetId | HudCustomSlotId;

export const HUD_CONTROL_IDS: readonly HudControlId[] = [
  'joystick',
  'steerButtons',
  'drift',
  'nitro',
  'brake',
  'gas',
  'topTools',
];

export const HUD_PRESET_IDS: readonly HudLayoutPresetId[] = ['classic', 'manual_pro', 'claw_4f'];
export const HUD_CUSTOM_SLOT_IDS: readonly HudCustomSlotId[] = ['custom_1', 'custom_2'];
export const HUD_LAYOUT_IDS: readonly HudLayoutId[] = [...HUD_PRESET_IDS, ...HUD_CUSTOM_SLOT_IDS];

export const HUD_MIN_SCALE = 0.75;
export const HUD_MAX_SCALE = 1.35;
export const HUD_MIN_OPACITY = 0.35;
export const HUD_MAX_OPACITY = 1.0;
export const HUD_MIN_HIT_PAD = 0;
export const HUD_MAX_HIT_PAD = 34;
export const HUD_MIN_STEER_GAP = 6;
export const HUD_MAX_STEER_GAP = 32;
export const HUD_MIN_EDGE_INSET = 0;
export const HUD_MAX_EDGE_INSET = 56;
export const HUD_DEFAULT_EDGE_INSET = 24;
export const HUD_SAFE_EDGE_MARGIN = 8;
export const HUD_MIN_TOUCH_TARGET = 48;
export const HUD_MIN_SEPARATION_PX = 6;

export interface HudControlPlacement {
  anchor: HudAnchor;
  /** 0..1 normalized offset from anchor horizontal edge inside local Rx */
  u: number;
  /** 0..1 normalized offset from anchor vertical edge inside local Ry */
  v: number;
  /** 0.75..1.35 visual scale multiplier */
  scale: number;
  /** 0.35..1.00 element opacity */
  opacity: number;
  /** 0..34 px extra touch forgiveness halo */
  hitPad: number;
  /** 6..32 px spacing between Left/Right steer pads (steerButtons only) */
  gapPx?: number;
}

export interface HudLayoutProfile {
  id: HudLayoutId;
  name: string;
  updatedAtMs: number;
  controls: Record<HudControlId, HudControlPlacement>;
}

export interface HudLayoutConfig {
  activeId: HudLayoutId;
  customSlots: Partial<Record<HudCustomSlotId, HudLayoutProfile>>;
}

export interface ViewportMetrics {
  width: number;
  height: number;
  safeLeft: number;
  safeRight: number;
  safeTop: number;
  safeBottom: number;
}

export interface ComputedControlRect {
  id: HudControlId;
  left: number;
  top: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  placement: HudControlPlacement;
}

const VALID_ANCHORS: readonly HudAnchor[] = ['BL', 'BR', 'TL', 'TR'];

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isValidHudLayoutId(v: unknown): v is HudLayoutId {
  return typeof v === 'string' && (HUD_LAYOUT_IDS as readonly string[]).includes(v);
}

export function isCustomSlotId(v: unknown): v is HudCustomSlotId {
  return v === 'custom_1' || v === 'custom_2';
}

export function sanitizeSlotName(name: string, fallback: string): string {
  const cleaned = String(name ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 20);
  return cleaned || fallback;
}

/** Escape untrusted text (e.g. imported HUD slot names) before interpolating into innerHTML templates. */
export function escapeHtml(text: string): string {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function clonePlacement(p: HudControlPlacement): HudControlPlacement {
  return p.gapPx !== undefined ? { ...p } : { anchor: p.anchor, u: p.u, v: p.v, scale: p.scale, opacity: p.opacity, hitPad: p.hitPad };
}

export function cloneLayoutProfile(profile: HudLayoutProfile): HudLayoutProfile {
  const controls = {} as Record<HudControlId, HudControlPlacement>;
  for (const id of HUD_CONTROL_IDS) {
    controls[id] = clonePlacement(profile.controls[id]);
  }
  return {
    id: profile.id,
    name: profile.name,
    updatedAtMs: profile.updatedAtMs,
    controls,
  };
}

export function cloneLayoutConfig(config: HudLayoutConfig): HudLayoutConfig {
  const customSlots: HudLayoutConfig['customSlots'] = {};
  for (const slotId of HUD_CUSTOM_SLOT_IDS) {
    if (config.customSlots[slotId]) {
      customSlots[slotId] = cloneLayoutProfile(config.customSlots[slotId]!);
    }
  }
  return {
    activeId: config.activeId,
    customSlots,
  };
}

/**
 * Three battle-tested mobile racing presets inspired by CarX Street, Asphalt Unite, QQ Speed & CODM:
 * 1. classic: 100% faithful to NEON APEX's existing thumb-arc & left pad positions (0 feel drift)
 * 2. manual_pro: Vertical right-thumb Gas->Nitro slide column with inward Drift & Brake
 * 3. claw_4f: Competitive 4-finger claw (Left index Brake, Right index Nitro, Left thumb Steer, Right thumb Drift/Gas)
 */
const PRESET_DEFINITIONS: Record<HudLayoutPresetId, HudLayoutProfile> = {
  classic: {
    id: 'classic',
    name: '经典双拇指',
    updatedAtMs: 0,
    controls: {
      joystick:     { anchor: 'BL', u: 0.035, v: 0.048, scale: 1.0,  opacity: 0.90, hitPad: 24 },
      steerButtons: { anchor: 'BL', u: 0.032, v: 0.055, scale: 1.04, opacity: 0.90, hitPad: 22, gapPx: 16 },
      drift:        { anchor: 'BR', u: 0.030, v: 0.045, scale: 1.04, opacity: 0.92, hitPad: 24 },
      nitro:        { anchor: 'BR', u: 0.045, v: 0.390, scale: 1.02, opacity: 0.92, hitPad: 24 },
      brake:        { anchor: 'BR', u: 0.168, v: 0.042, scale: 1.0,  opacity: 0.90, hitPad: 22 },
      gas:          { anchor: 'BR', u: 0.175, v: 0.375, scale: 1.0,  opacity: 0.90, hitPad: 22 },
      topTools:     { anchor: 'TR', u: 0.008, v: 0.010, scale: 1.0,  opacity: 0.94, hitPad: 6 },
    },
  },
  manual_pro: {
    id: 'manual_pro',
    name: '竞技手动油门',
    updatedAtMs: 0,
    controls: {
      joystick:     { anchor: 'BL', u: 0.036, v: 0.048, scale: 1.02, opacity: 0.90, hitPad: 24 },
      steerButtons: { anchor: 'BL', u: 0.032, v: 0.055, scale: 1.06, opacity: 0.90, hitPad: 22, gapPx: 18 },
      gas:          { anchor: 'BR', u: 0.028, v: 0.045, scale: 1.10, opacity: 0.92, hitPad: 24 },
      nitro:        { anchor: 'BR', u: 0.036, v: 0.390, scale: 1.04, opacity: 0.92, hitPad: 24 },
      drift:        { anchor: 'BR', u: 0.165, v: 0.045, scale: 1.04, opacity: 0.92, hitPad: 24 },
      brake:        { anchor: 'BR', u: 0.178, v: 0.385, scale: 0.98, opacity: 0.88, hitPad: 22 },
      topTools:     { anchor: 'TR', u: 0.008, v: 0.010, scale: 1.0,  opacity: 0.94, hitPad: 6 },
    },
  },
  claw_4f: {
    id: 'claw_4f',
    name: '四指竞速',
    updatedAtMs: 0,
    controls: {
      joystick:     { anchor: 'BL', u: 0.035, v: 0.048, scale: 1.02, opacity: 0.88, hitPad: 24 },
      steerButtons: { anchor: 'BL', u: 0.032, v: 0.055, scale: 1.06, opacity: 0.90, hitPad: 22, gapPx: 16 },
      brake:        { anchor: 'BL', u: 0.195, v: 0.630, scale: 1.04, opacity: 0.90, hitPad: 24 },
      nitro:        { anchor: 'BR', u: 0.200, v: 0.630, scale: 1.06, opacity: 0.92, hitPad: 24 },
      drift:        { anchor: 'BR', u: 0.030, v: 0.045, scale: 1.08, opacity: 0.92, hitPad: 24 },
      gas:          { anchor: 'BR', u: 0.172, v: 0.050, scale: 1.02, opacity: 0.90, hitPad: 24 },
      topTools:     { anchor: 'TR', u: 0.008, v: 0.010, scale: 1.0,  opacity: 0.94, hitPad: 6 },
    },
  },
};

const MIRROR_ANCHOR: Record<HudAnchor, HudAnchor> = { BL: 'BR', BR: 'BL', TL: 'TR', TR: 'TL' };

/** Mirror all driving controls horizontally (Left-Handed / Right-Handed instant swap), keeping topTools intact. */
export function mirrorLayoutProfile(profile: HudLayoutProfile): HudLayoutProfile {
  const next = cloneLayoutProfile(profile);
  for (const id of HUD_CONTROL_IDS) {
    if (id === 'topTools') continue;
    next.controls[id].anchor = MIRROR_ANCHOR[next.controls[id].anchor];
  }
  return next;
}

export function getPresetLayout(id: HudLayoutPresetId): HudLayoutProfile {
  return cloneLayoutProfile(PRESET_DEFINITIONS[id]);
}

export function createDefaultHudLayoutConfig(): HudLayoutConfig {
  return {
    activeId: 'classic',
    customSlots: {},
  };
}

export function normalizePlacement(
  id: HudControlId,
  raw: unknown,
  fallback: HudControlPlacement
): HudControlPlacement {
  if (!raw || typeof raw !== 'object') return clonePlacement(fallback);
  const obj = raw as Partial<HudControlPlacement>;
  const anchor: HudAnchor =
    typeof obj.anchor === 'string' && (VALID_ANCHORS as readonly string[]).includes(obj.anchor)
      ? (obj.anchor as HudAnchor)
      : fallback.anchor;
  const u = typeof obj.u === 'number' && Number.isFinite(obj.u) ? round4(clamp(obj.u, 0, 1)) : fallback.u;
  const v = typeof obj.v === 'number' && Number.isFinite(obj.v) ? round4(clamp(obj.v, 0, 1)) : fallback.v;
  const scale =
    typeof obj.scale === 'number' && Number.isFinite(obj.scale)
      ? round2(clamp(obj.scale, HUD_MIN_SCALE, HUD_MAX_SCALE))
      : fallback.scale;
  const opacity =
    typeof obj.opacity === 'number' && Number.isFinite(obj.opacity)
      ? round2(clamp(obj.opacity, HUD_MIN_OPACITY, HUD_MAX_OPACITY))
      : fallback.opacity;
  const hitPad =
    typeof obj.hitPad === 'number' && Number.isFinite(obj.hitPad)
      ? Math.round(clamp(obj.hitPad, HUD_MIN_HIT_PAD, HUD_MAX_HIT_PAD))
      : fallback.hitPad;

  const out: HudControlPlacement = { anchor, u, v, scale, opacity, hitPad };
  if (id === 'steerButtons') {
    const rawGap = typeof obj.gapPx === 'number' && Number.isFinite(obj.gapPx) ? obj.gapPx : (fallback.gapPx ?? 14);
    out.gapPx = Math.round(clamp(rawGap, HUD_MIN_STEER_GAP, HUD_MAX_STEER_GAP));
  }
  return out;
}

export function normalizeLayoutProfile(
  slotId: HudLayoutId,
  raw: unknown,
  fallbackPreset: HudLayoutPresetId = 'classic'
): HudLayoutProfile {
  const base = getPresetLayout(fallbackPreset);
  const defaultName = slotId === 'custom_1' ? '自定义 1' : slotId === 'custom_2' ? '自定义 2' : base.name;
  if (!raw || typeof raw !== 'object') {
    return { ...base, id: slotId, name: defaultName };
  }
  const obj = raw as Partial<HudLayoutProfile>;
  const controls = {} as Record<HudControlId, HudControlPlacement>;
  const rawControls = (obj.controls && typeof obj.controls === 'object' ? obj.controls : {}) as Record<string, unknown>;
  for (const cid of HUD_CONTROL_IDS) {
    controls[cid] = normalizePlacement(cid, rawControls[cid], base.controls[cid]);
  }
  const updatedAtMs =
    typeof obj.updatedAtMs === 'number' && Number.isFinite(obj.updatedAtMs) && obj.updatedAtMs >= 0
      ? Math.floor(obj.updatedAtMs)
      : 0;
  return {
    id: slotId,
    name: sanitizeSlotName(obj.name ?? '', defaultName),
    updatedAtMs,
    controls,
  };
}

export function normalizeHudLayoutConfig(raw: unknown): HudLayoutConfig {
  const def = createDefaultHudLayoutConfig();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<HudLayoutConfig>;
  const customSlots: HudLayoutConfig['customSlots'] = {};
  if (obj.customSlots && typeof obj.customSlots === 'object') {
    for (const slotId of HUD_CUSTOM_SLOT_IDS) {
      const slotRaw = (obj.customSlots as Record<string, unknown>)[slotId];
      if (slotRaw && typeof slotRaw === 'object') {
        customSlots[slotId] = normalizeLayoutProfile(slotId, slotRaw);
      }
    }
  }
  let activeId: HudLayoutId = isValidHudLayoutId(obj.activeId) ? obj.activeId : 'classic';
  if (isCustomSlotId(activeId) && !customSlots[activeId]) {
    activeId = 'classic';
  }
  return { activeId, customSlots };
}

export function resolveActiveHudLayout(config: HudLayoutConfig): HudLayoutProfile {
  if (isCustomSlotId(config.activeId)) {
    const slot = config.customSlots[config.activeId];
    if (slot) return cloneLayoutProfile(slot);
    return { ...getPresetLayout('classic'), id: config.activeId, name: config.activeId === 'custom_1' ? '自定义 1' : '自定义 2' };
  }
  return getPresetLayout(config.activeId);
}

/**
 * Compute local reference extents (Rx, Ry) per blueprint section 3.2 so 21:9 phones and tablets
 * never stretch buttons out of natural thumb reach.
 */
export function computeReferenceExtents(vp: ViewportMetrics) {
  const W = Math.max(320, vp.width - vp.safeLeft - vp.safeRight);
  const H = Math.max(240, vp.height - vp.safeTop - vp.safeBottom);
  const Rx = Math.min(W, 2.22 * H, 1100);
  const Ry = Math.min(H, 500);
  return { W, H, Rx, Ry };
}

export function getControlBaseSize(
  id: HudControlId,
  vp: ViewportMetrics,
  gapPx = 14,
  measuredTopTools?: { width: number; height: number }
): { width: number; height: number } {
  const compact = vp.height <= 480;
  switch (id) {
    case 'joystick':
      return compact ? { width: 112, height: 112 } : { width: 136, height: 136 };
    case 'steerButtons': {
      const btn = compact ? 74 : 84;
      const g = Math.round(clamp(gapPx, HUD_MIN_STEER_GAP, HUD_MAX_STEER_GAP));
      return { width: btn * 2 + g, height: btn };
    }
    case 'drift':
      return compact ? { width: 82, height: 82 } : { width: 98, height: 98 };
    case 'nitro':
      return compact ? { width: 66, height: 66 } : { width: 78, height: 78 };
    case 'brake':
      return compact ? { width: 64, height: 64 } : { width: 74, height: 74 };
    case 'gas':
      return compact ? { width: 64, height: 64 } : { width: 74, height: 74 };
    case 'topTools':
      if (measuredTopTools && measuredTopTools.width > 40 && measuredTopTools.height > 20) {
        return measuredTopTools;
      }
      return compact ? { width: 224, height: 32 } : { width: 270, height: 36 };
  }
}

export function getControlRenderedSize(
  id: HudControlId,
  placement: HudControlPlacement,
  vp: ViewportMetrics,
  globalScale = 1,
  measuredTopTools?: { width: number; height: number }
): { width: number; height: number } {
  const base = getControlBaseSize(id, vp, placement.gapPx ?? 14, measuredTopTools);
  const availW = Math.max(220, vp.width - vp.safeLeft - vp.safeRight - 2 * HUD_SAFE_EDGE_MARGIN);
  const availH = Math.max(200, vp.height - vp.safeTop - vp.safeBottom - 2 * HUD_SAFE_EDGE_MARGIN);
  const tightFit =
    id === 'topTools'
      ? 1
      : availW < 640 || availH < 340
        ? clamp(Math.min(availW / 680, availH / 360), 0.62, 1)
        : 1;
  const s = clamp(placement.scale * (id === 'topTools' ? 1 : globalScale) * tightFit, 0.62, 1.55);
  const minDim = id === 'topTools' ? 30 : HUD_MIN_TOUCH_TARGET;
  const width = Math.max(minDim, Math.round(base.width * s));
  const height = Math.max(minDim, Math.round(base.height * s));
  return { width, height };
}

export function placementToRect(
  id: HudControlId,
  placement: HudControlPlacement,
  vp: ViewportMetrics,
  globalScale = 1,
  measuredTopTools?: { width: number; height: number }
): ComputedControlRect {
  const { Rx, Ry } = computeReferenceExtents(vp);
  const { width, height } = getControlRenderedSize(id, placement, vp, globalScale, measuredTopTools);

  const minLeft = vp.safeLeft + HUD_SAFE_EDGE_MARGIN;
  const maxLeft = Math.max(minLeft, vp.width - vp.safeRight - HUD_SAFE_EDGE_MARGIN - width);
  const minTop = vp.safeTop + HUD_SAFE_EDGE_MARGIN;
  const maxTop = Math.max(minTop, vp.height - vp.safeBottom - HUD_SAFE_EDGE_MARGIN - height);

  const spanX = Math.max(0, Rx - 2 * HUD_SAFE_EDGE_MARGIN - width);
  const spanY = Math.max(0, Ry - 2 * HUD_SAFE_EDGE_MARGIN - height);

  let left: number;
  let top: number;

  if (placement.anchor === 'BL' || placement.anchor === 'TL') {
    left = minLeft + placement.u * spanX;
  } else {
    left = maxLeft - placement.u * spanX;
  }

  if (placement.anchor === 'TL' || placement.anchor === 'TR') {
    top = minTop + placement.v * spanY;
  } else {
    top = maxTop - placement.v * spanY;
  }

  left = Math.round(clamp(left, minLeft, maxLeft));
  top = Math.round(clamp(top, minTop, maxTop));

  return {
    id,
    left,
    top,
    width,
    height,
    cx: left + width * 0.5,
    cy: top + height * 0.5,
    placement,
  };
}

/** Invisible start area only. Keep the placed circle and the tilt drift pad independent. */
export function resolveJoystickZone(rect: ComputedControlRect, vp: ViewportMetrics, mode: SteerMode) {
  const pad = Math.max(32, rect.placement.hitPad + 24);
  let left = Math.max(0, rect.left - pad);
  let top = Math.max(0, rect.top - pad);
  let right = Math.min(vp.width, left + rect.width + 2 * pad);
  let bottom = Math.min(vp.height, top + rect.height + 2 * pad);

  // Reach inward with either thumb, including mirrored layouts. A custom upper
  // pad stays local instead of spanning the HUD. Action buttons are painted above this zone.
  if (mode === 'joystick' && rect.cy >= vp.height / 2) {
    const reach = Math.round(vp.width * 0.48);
    if (rect.cx <= vp.width / 2) {
      left = 0;
      right = Math.max(right, reach);
    } else {
      left = Math.min(left, vp.width - reach);
      right = vp.width;
    }
    const startY = Math.round(vp.height * (vp.width >= vp.height ? 0.4 : 0.6));
    top = Math.min(top, Math.max(vp.safeTop + 110, startY));
    bottom = vp.height;
  }
  return { left, top, width: right - left, height: bottom - top };
}

export function rectToPlacement(
  id: HudControlId,
  left: number,
  top: number,
  prev: HudControlPlacement,
  vp: ViewportMetrics,
  globalScale = 1,
  measuredTopTools?: { width: number; height: number }
): HudControlPlacement {
  const { Rx, Ry } = computeReferenceExtents(vp);
  const { width, height } = getControlRenderedSize(id, prev, vp, globalScale, measuredTopTools);

  const minLeft = vp.safeLeft + HUD_SAFE_EDGE_MARGIN;
  const maxLeft = Math.max(minLeft, vp.width - vp.safeRight - HUD_SAFE_EDGE_MARGIN - width);
  const minTop = vp.safeTop + HUD_SAFE_EDGE_MARGIN;
  const maxTop = Math.max(minTop, vp.height - vp.safeBottom - HUD_SAFE_EDGE_MARGIN - height);

  const clampedLeft = clamp(left, minLeft, maxLeft);
  const clampedTop = clamp(top, minTop, maxTop);
  const cx = clampedLeft + width * 0.5;
  const cy = clampedTop + height * 0.5;

  const isRight = cx >= vp.width * 0.5;
  const isTop = cy < vp.height * 0.5;
  const anchor: HudAnchor = isTop ? (isRight ? 'TR' : 'TL') : (isRight ? 'BR' : 'BL');

  const spanX = Math.max(1, Rx - 2 * HUD_SAFE_EDGE_MARGIN - width);
  const spanY = Math.max(1, Ry - 2 * HUD_SAFE_EDGE_MARGIN - height);

  const rawU = isRight ? (maxLeft - clampedLeft) / spanX : (clampedLeft - minLeft) / spanX;
  const rawV = isTop ? (clampedTop - minTop) / spanY : (maxTop - clampedTop) / spanY;

  return normalizePlacement(
    id,
    {
      ...prev,
      anchor,
      u: round4(clamp(rawU, 0, 1)),
      v: round4(clamp(rawV, 0, 1)),
    },
    prev
  );
}

export function getVisibleControlIds(steerMode: SteerMode, autoThrottle: boolean): HudControlId[] {
  const ids: HudControlId[] = [steerMode === 'buttons' ? 'steerButtons' : 'joystick', 'drift', 'nitro', 'brake'];
  if (!autoThrottle) ids.push('gas');
  ids.push('topTools');
  return ids;
}

export function detectControlOverlaps(
  rects: ComputedControlRect[],
  minGapPx = HUD_MIN_SEPARATION_PX
): Array<[HudControlId, HudControlId]> {
  const conflicts: Array<[HudControlId, HudControlId]> = [];
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      const overlapX = a.left < b.left + b.width + minGapPx && a.left + a.width + minGapPx > b.left;
      const overlapY = a.top < b.top + b.height + minGapPx && a.top + a.height + minGapPx > b.top;
      if (overlapX && overlapY) {
        conflicts.push([a.id, b.id]);
      }
    }
  }
  return conflicts;
}

/**
 * Compute overlap-free layout rectangles across ALL aspect ratios (including small 16:9 640x360,
 * 125% global scale, large edgeInsetPx, L/R mirror, and 390x844 portrait).
 * Respects safe-area bounds and >= 48x48px touch targets strictly.
 */
export function resolveLayoutRects(
  profile: HudLayoutProfile,
  visibleIds: readonly HudControlId[],
  vp: ViewportMetrics,
  globalScale = 1,
  measuredTopTools?: { width: number; height: number }
): ComputedControlRect[] {
  const isPortrait = vp.height > vp.width;
  const minLeft = vp.safeLeft + HUD_SAFE_EDGE_MARGIN;
  const maxRight = Math.max(minLeft + HUD_MIN_TOUCH_TARGET, vp.width - vp.safeRight - HUD_SAFE_EDGE_MARGIN);
  const minTop = vp.safeTop + HUD_SAFE_EDGE_MARGIN;
  const maxBottom = Math.max(minTop + HUD_MIN_TOUCH_TARGET, vp.height - vp.safeBottom - HUD_SAFE_EDGE_MARGIN);
  const gap = HUD_MIN_SEPARATION_PX + 2;

  const rects = visibleIds.map((id) =>
    placementToRect(id, profile.controls[id], vp, globalScale, id === 'topTools' ? measuredTopTools : undefined)
  );
  const byId = new Map<HudControlId, ComputedControlRect>(rects.map((r) => [r.id, r]));

  const clampRect = (r: ComputedControlRect) => {
    r.left = Math.round(clamp(r.left, minLeft, Math.max(minLeft, maxRight - r.width)));
    r.top = Math.round(clamp(r.top, minTop, Math.max(minTop, maxBottom - r.height)));
    r.cx = r.left + r.width * 0.5;
    r.cy = r.top + r.height * 0.5;
  };

  // On narrow Portrait screens, arrange right-hand action buttons in a clean vertical column above Drift
  // so steering (left) and actions (right) NEVER collide horizontally.
  if (isPortrait) {
    const steer = byId.get('steerButtons') ?? byId.get('joystick');
    const drift = byId.get('drift');
    const mirrored = Boolean(steer && steer.placement.anchor === 'BR');
    const actionIds: HudControlId[] = ['drift', 'nitro', 'brake', 'gas'];
    const actions = actionIds.map((id) => byId.get(id)).filter((r): r is ComputedControlRect => Boolean(r));
    if (steer && actions.length > 0) {
      const steerTargetLeft = mirrored ? maxRight - steer.width : minLeft;
      steer.left = steerTargetLeft;
      steer.top = maxBottom - steer.height - 6;
      clampRect(steer);

      let cursorBottom = maxBottom - 6;
      for (const act of actions) {
        act.left = mirrored ? minLeft : maxRight - act.width;
        act.top = cursorBottom - act.height;
        clampRect(act);
        cursorBottom = act.top - gap;
      }
      if (drift) clampRect(drift);
    }
  }

  // Deterministic iterative separation solver for extreme landscape scales/insets (e.g. 640x360 @ 125% + inset 56px)
  const priority: Record<HudControlId, number> = {
    topTools: 10,
    steerButtons: 9,
    joystick: 9,
    drift: 8,
    gas: 7,
    nitro: 6,
    brake: 5,
  };

  for (let pass = 0; pass < 16; pass++) {
    const conflicts = detectControlOverlaps(rects, HUD_MIN_SEPARATION_PX);
    if (conflicts.length === 0) break;
    for (const [idA, idB] of conflicts) {
      const a = byId.get(idA)!;
      const b = byId.get(idB)!;
      // Move the lower-priority control cleanly out of the higher-priority control's bounding box
      const [fixed, mover] = priority[a.id] >= priority[b.id] ? [a, b] : [b, a];
      const oxLeft = fixed.left - (mover.left + mover.width + gap);
      const oxRight = fixed.left + fixed.width + gap - mover.left;
      const oyUp = fixed.top - (mover.top + mover.height + gap);
      const oyDown = fixed.top + fixed.height + gap - mover.top;

      // Evaluate orthogonal + diagonal escape positions against ALL sibling controls
      const candidates: Array<{ left: number; top: number }> = [
        { left: mover.left, top: mover.top + oyUp },
        { left: mover.left + oxLeft, top: mover.top },
        { left: mover.left + oxRight, top: mover.top },
        { left: mover.left, top: mover.top + oyDown },
        { left: mover.left + oxLeft, top: mover.top + oyUp },
        { left: mover.left + oxRight, top: mover.top + oyUp },
        { left: mover.left + oxLeft, top: mover.top + oyDown },
        { left: mover.left + oxRight, top: mover.top + oyDown },
      ];
      let best = candidates[0];
      let bestScore = Infinity;
      for (const c of candidates) {
        const cLeft = Math.round(clamp(c.left, minLeft, Math.max(minLeft, maxRight - mover.width)));
        const cTop = Math.round(clamp(c.top, minTop, Math.max(minTop, maxBottom - mover.height)));
        let hitCount = 0;
        for (const other of rects) {
          if (other === mover) continue;
          const ox = cLeft < other.left + other.width + HUD_MIN_SEPARATION_PX && cLeft + mover.width + HUD_MIN_SEPARATION_PX > other.left;
          const oy = cTop < other.top + other.height + HUD_MIN_SEPARATION_PX && cTop + mover.height + HUD_MIN_SEPARATION_PX > other.top;
          if (ox && oy) hitCount++;
        }
        const dist = Math.hypot(cLeft - mover.left, cTop - mover.top) + hitCount * 10000;
        if (dist < bestScore) {
          bestScore = dist;
          best = { left: cLeft, top: cTop };
        }
      }
      mover.left = best.left;
      mover.top = best.top;
      clampRect(mover);
    }
  }

  return rects;
}

export function readViewportMetrics(extraEdgeInsetPx = 0): ViewportMetrics {
  const width = Math.max(320, window.innerWidth || document.documentElement.clientWidth || 1280);
  const height = Math.max(240, window.innerHeight || document.documentElement.clientHeight || 720);
  // Probe CSS env(safe-area-inset-*) cleanly via hidden probe element
  const probe = document.getElementById('hud-safe-probe');
  let safeLeft = 0;
  let safeRight = 0;
  let safeTop = 0;
  let safeBottom = 0;
  if (probe) {
    const cs = getComputedStyle(probe);
    safeLeft = parseFloat(cs.paddingLeft) || 0;
    safeRight = parseFloat(cs.paddingRight) || 0;
    safeTop = parseFloat(cs.paddingTop) || 0;
    safeBottom = parseFloat(cs.paddingBottom) || 0;
  }
  const inset = clamp(Math.round(extraEdgeInsetPx || 0), HUD_MIN_EDGE_INSET, HUD_MAX_EDGE_INSET);
  if (inset > 0) {
    safeLeft = Math.max(safeLeft, inset);
    safeRight = Math.max(safeRight, inset);
    safeBottom = Math.max(safeBottom, Math.round(inset * 0.45));
  }
  return { width, height, safeLeft, safeRight, safeTop, safeBottom };
}

// ---------- Compact Layout Share Code (NAH1:<base64url>.<crc16>) ----------

function crc16(bytes: Uint8Array): string {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).padStart(4, '0');
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const bin = atob(s.replaceAll('-', '+').replaceAll('_', '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const ANCHOR_IDX: Record<HudAnchor, number> = { BL: 0, BR: 1, TL: 2, TR: 3 };
const IDX_ANCHOR: readonly HudAnchor[] = ['BL', 'BR', 'TL', 'TR'];

/** Encode a HudLayoutProfile into a short, human-shareable NAH1: code (inspired by CODM / PUBG Mobile). */
export function encodeHudLayoutShareCode(profile: HudLayoutProfile): string {
  const packed = HUD_CONTROL_IDS.map((id) => {
    const c = profile.controls[id];
    const row = [
      ANCHOR_IDX[c.anchor],
      Math.round(c.u * 1000),
      Math.round(c.v * 1000),
      Math.round(c.scale * 100),
      Math.round(c.opacity * 100),
      Math.round(c.hitPad),
    ];
    if (id === 'steerButtons') row.push(Math.round(c.gapPx ?? 14));
    return row;
  });
  const payload = new TextEncoder().encode(JSON.stringify({ v: 1, n: profile.name.slice(0, 20), c: packed }));
  return `NAH1:${toBase64Url(payload)}.${crc16(payload)}`;
}

export function decodeHudLayoutShareCode(
  code: string,
  targetSlotId: HudCustomSlotId = 'custom_1'
): { ok: true; profile: HudLayoutProfile } | { ok: false; reason: 'format' | 'checksum' | 'corrupt' } {
  const trimmed = String(code ?? '').trim();
  const match = /^NAH1:([A-Za-z0-9_-]+)\.([0-9a-fA-F]{4})$/.exec(trimmed);
  if (!match || match[1].length % 4 === 1) return { ok: false, reason: 'format' };
  try {
    const bytes = fromBase64Url(match[1]);
    if (crc16(bytes) !== match[2].toLowerCase() || toBase64Url(bytes) !== match[1]) {
      return { ok: false, reason: 'checksum' };
    }
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as {
      v?: unknown;
      n?: unknown;
      c?: unknown;
    };
    if (raw.v !== 1 || !Array.isArray(raw.c) || raw.c.length !== HUD_CONTROL_IDS.length) {
      return { ok: false, reason: 'corrupt' };
    }
    const base = getPresetLayout('classic');
    const controls = {} as Record<HudControlId, HudControlPlacement>;
    for (let i = 0; i < HUD_CONTROL_IDS.length; i++) {
      const id = HUD_CONTROL_IDS[i];
      const row = raw.c[i];
      if (!Array.isArray(row) || row.length < 6) return { ok: false, reason: 'corrupt' };
      const anchor = IDX_ANCHOR[Number(row[0])];
      if (!anchor) return { ok: false, reason: 'corrupt' };
      controls[id] = normalizePlacement(
        id,
        {
          anchor,
          u: Number(row[1]) / 1000,
          v: Number(row[2]) / 1000,
          scale: Number(row[3]) / 100,
          opacity: Number(row[4]) / 100,
          hitPad: Number(row[5]),
          ...(id === 'steerButtons' && row.length >= 7 ? { gapPx: Number(row[6]) } : {}),
        },
        base.controls[id]
      );
    }
    const fallbackName = targetSlotId === 'custom_1' ? '自定义 1' : '自定义 2';
    return {
      ok: true,
      profile: {
        id: targetSlotId,
        name: sanitizeSlotName(typeof raw.n === 'string' ? raw.n : '', fallbackName),
        updatedAtMs: Date.now(),
        controls,
      },
    };
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
}

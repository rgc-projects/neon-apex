import { t } from '../../i18n/i18n';
import { evaluateCarPerformance } from '../../progression/PerformanceCalculator';
import {
  BUILD_LIMIT,
  clearBuildSlot,
  readBuildSlots,
  saveBuildToSlot,
  writeBuildSlots,
  type Build,
  type SavedBuild,
} from '../../progression/SavedBuilds';
import { encodeBuildShareCode } from '../../progression/ShareCodeCodec';
import { createDefaultMechanicalLoadout } from '../../progression/VehicleMechanicalLoadout';
import { createDefaultLoadout, isValidCarId, type CarId } from '../../progression/VehicleVisualLoadout';
import type { StudioThumbnailRenderer } from '../../vfx/StudioThumbnailRenderer';
import type { CarSpec } from '../../types';

const ACTIVE_SLOT_STORAGE_PREFIX = 'neon_apex_active_slot_v1_';
const carouselScrollByCar = new Map<CarId, number>();

function activeSlotKey(carId: CarId): string { return `${ACTIVE_SLOT_STORAGE_PREFIX}${carId}`; }

function readActiveSlot(carId: CarId): number | null {
  try {
    const raw = localStorage.getItem(activeSlotKey(carId));
    const value = raw === null ? NaN : Number(raw);
    return Number.isInteger(value) && value >= 0 && value < BUILD_LIMIT ? value : null;
  } catch { return null; }
}

function writeActiveSlot(carId: CarId, slotIndex: number): void {
  if (slotIndex < 0 || slotIndex >= BUILD_LIMIT) return;
  try { localStorage.setItem(activeSlotKey(carId), String(slotIndex)); } catch { /* private mode */ }
}

export function getActiveBuildSlot(carId: CarId): number | null { return readActiveSlot(carId); }

const stockBuild = (carId: CarId): Build => ({
  carId, visual: createDefaultLoadout(), mech: createDefaultMechanicalLoadout(),
});

const stockSaved = (carId: CarId): SavedBuild => ({ ...stockBuild(carId), name: t('lookDefault') });

export type BuildDockViewport = 'desktop' | 'compact-landscape' | 'portrait';
export type BuildDockViewMode = 'expanded' | 'strip' | 'collapsed';

export interface BuildDockOptions {
  studio: StudioThumbnailRenderer;
  spec: CarSpec;
  current: Build;
  equipped?: Build;
  viewport: BuildDockViewport;
  mode: BuildDockViewMode;
  onModeChange: (mode: BuildDockViewMode) => void;
  onSelectSaved: (saved: SavedBuild, slotIndex: number) => void;
  onChanged: () => void;
  onNotify: (text: string) => void;
  onResetToStock?: (slotIndex: number) => void;
}

export interface PodiumLookTrayOptions {
  studio: StudioThumbnailRenderer;
  spec: CarSpec;
  owned: boolean;
  current: Build;
  onApply: (build: Build) => void;
  onAddNew: (firstEmptySlotIndex: number) => void;
}

export function detectBuildDockViewport(): BuildDockViewport {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w <= 760 && h > w) return 'portrait';
  if (w <= 1150 || h <= 540) return 'compact-landscape';
  return 'desktop';
}

export function defaultBuildDockMode(vp: BuildDockViewport): BuildDockViewMode {
  if (vp === 'desktop') return 'expanded';
  if (vp === 'compact-landscape') return 'strip';
  return 'collapsed';
}

function button(text: string, click: () => void, title = text) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.title = title;
  b.setAttribute('aria-label', title);
  let touchStart: { id: number; x: number; y: number } | null = null;
  let legacyTouchStart: { x: number; y: number } | null = null;
  let lastTouchAct = 0;

  const fire = () => {
    click();
  };

  // Tap-tolerant touch handling: on real mobile & DevTools touch emulation, slight finger tremor (2-10px)
  // inside horizontal scroll strips often cancels the browser's synthetic `click`.
  // Fire immediately on short touch pointerup / touchend (<= 12px travel) while preserving swipes (> 12px).
  b.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touchStart = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }, { passive: true });

  b.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch' || !touchStart || touchStart.id !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y);
    touchStart = null;
    if (dist <= 12 && performance.now() - lastTouchAct >= 450) {
      lastTouchAct = performance.now();
      fire();
    }
  });

  b.addEventListener('pointercancel', () => {
    touchStart = null;
  }, { passive: true });

  b.addEventListener('touchstart', (e) => {
    const t0 = e.touches?.[0];
    if (!t0) return;
    legacyTouchStart = { x: t0.clientX, y: t0.clientY };
  }, { passive: true });

  b.addEventListener('touchend', (e) => {
    const t0 = e.changedTouches?.[0];
    if (!t0 || !legacyTouchStart) return;
    const dist = Math.hypot(t0.clientX - legacyTouchStart.x, t0.clientY - legacyTouchStart.y);
    legacyTouchStart = null;
    if (dist <= 12 && performance.now() - lastTouchAct >= 450) {
      lastTouchAct = performance.now();
      fire();
    }
  }, { passive: true });

  b.addEventListener('touchcancel', () => {
    legacyTouchStart = null;
  }, { passive: true });

  b.addEventListener('click', () => {
    if (performance.now() - lastTouchAct < 450) return;
    fire();
  });

  return b;
}

function buildSig(build: Build): string {
  return encodeBuildShareCode(build.carId, build.visual, build.mech);
}

export function buildsMatch(a: Build, b: Build): boolean {
  return a.carId === b.carId && buildSig(a) === buildSig(b);
}

function makeRankPill(spec: CarSpec, build: Build): HTMLSpanElement {
  const ev = evaluateCarPerformance(spec, build.visual, build.mech);
  const pill = document.createElement('span');
  pill.className = 'car-rank-pill look-rank-pill';
  pill.dataset.rank = ev.carClass;
  pill.textContent = `${ev.carClass} ${ev.pi}`;
  return pill;
}

function resolveEffectiveSlots(
  carId: CarId,
  slots: (SavedBuild | null)[],
  fallbackBuild?: Build
): { effective: (SavedBuild | null)[]; hasAnySaved: boolean } {
  const hasAnySaved = slots.some((s) => s !== null);
  if (hasAnySaved) return { effective: slots, hasAnySaved: true };
  const base = fallbackBuild ?? stockBuild(carId);
  const virtualFirst: SavedBuild = { ...base, name: `${t('lookDefault')} 1` };
  const effective: (SavedBuild | null)[] = slots.map(() => null);
  effective[0] = virtualFirst;
  return { effective, hasAnySaved: false };
}

function resolveSelectedSlot(carId: CarId, effective: (SavedBuild | null)[], curSig: string): number {
  const stored = readActiveSlot(carId);
  if (stored !== null) return stored;
  const matched = effective.findIndex((s) => s !== null && buildSig(s) === curSig);
  if (matched >= 0) { writeActiveSlot(carId, matched); return matched; }
  writeActiveSlot(carId, 0);
  return 0;
}

function suggestName(slots: (SavedBuild | null)[], slotIdx: number): string {
  const base = `${t('lookDefault')} ${slotIdx + 1}`;
  if (!slots.some((s, i) => i !== slotIdx && s?.name === base)) return base;
  let n = 1;
  while (slots.some((s, i) => i !== slotIdx && s?.name === `${t('lookDefault')} ${n}`)) n++;
  return `${t('lookDefault')} ${n}`;
}

export function selectBuildSlot(carId: CarId, slotIndex: number): void {
  if (slotIndex < 0 || slotIndex >= BUILD_LIMIT) return;
  writeActiveSlot(carId, slotIndex);
}

export function syncSelectedSlotToBuild(carId: CarId, build: Build): void {
  const slots = readBuildSlots(carId);
  const { effective } = resolveEffectiveSlots(carId, slots, build);
  const sig = buildSig(build);
  const active = readActiveSlot(carId);
  if (active !== null && effective[active] && buildSig(effective[active]!) === sig) return;
  const matched = effective.findIndex((s) => s !== null && buildSig(s) === sig);
  if (matched >= 0) writeActiveSlot(carId, matched);
}

export function getSelectedBuildSlot(
  carId: CarId,
  current: Build,
  equipped?: Build
): { index: number; existing: SavedBuild | null; effective: SavedBuild | null; slots: (SavedBuild | null)[] } {
  const slots = readBuildSlots(carId);
  const { effective } = resolveEffectiveSlots(carId, slots, equipped);
  const index = resolveSelectedSlot(carId, effective, buildSig(current));
  return { index, existing: slots[index], effective: effective[index], slots };
}

/**
 * Active-Slot Auto-Sync: whenever the player clicks Save / Buy & Save,
 * persist the equipped build directly into the active slot (creating or updating in-place)
 * so an equipped car NEVER becomes a volatile "ghost build" that vanishes on switch.
 */
export function syncEquippedBuildToActiveSlot(
  studio: StudioThumbnailRenderer,
  spec: CarSpec,
  build: Build,
  equippedBaseline?: Build
): { slotIndex: number; saved: SavedBuild; created: boolean } | null {
  const { carId } = build;
  let slots = readBuildSlots(carId);
  const { effective, hasAnySaved } = resolveEffectiveSlots(carId, slots, equippedBaseline);
  const slotIndex = resolveSelectedSlot(carId, effective, buildSig(build));
  // A fresh car has a virtual #1 baseline (Stock/current). Materialize #1 before saving directly to #2–#6.
  if (!hasAnySaved && slotIndex > 0) {
    const base = equippedBaseline ?? stockBuild(carId);
    const baseline = saveBuildToSlot(carId, 0, base, `${t('lookDefault')} 1`);
    if (!baseline.ok) return null;
    studio.preset(spec, base.visual, true);
    slots = readBuildSlots(carId);
  }
  const existing = slots[slotIndex];
  const targetName = existing ? existing.name : suggestName(slots, slotIndex);
  const res = saveBuildToSlot(carId, slotIndex, build, targetName);
  if (!res.ok) {
    const fallback = saveBuildToSlot(carId, slotIndex, build, suggestName(slots, slotIndex));
    if (!fallback.ok) return null;
    writeActiveSlot(carId, slotIndex);
    studio.preset(spec, build.visual, true);
    return { slotIndex, saved: fallback.saved, created: !existing };
  }
  writeActiveSlot(carId, slotIndex);
  studio.preset(spec, build.visual, true);
  return { slotIndex, saved: res.saved, created: !existing };
}

export function resetBuildsToStock(carId: CarId): boolean {
  const slots = readBuildSlots(carId);
  const next = slots.map(() => null);
  // Keep the factory baseline as virtual #1; all custom slots are removed.
  const ok = writeBuildSlots(carId, next);
  if (ok) writeActiveSlot(carId, 0);
  return ok;
}

function makeSlotCard(
  studio: StudioThumbnailRenderer,
  spec: CarSpec,
  carId: CarId,
  slotIndex: number,
  effective: SavedBuild | null,
  selectedIdx: number,
  curSig: string,
  onSelectSaved: (saved: SavedBuild, slotIndex: number) => void,
  onChanged: () => void
): HTMLButtonElement {
  const isSel = slotIndex === selectedIdx;
  const slotNum = document.createElement('span');
  slotNum.className = 'look-slot-num';
  slotNum.textContent = `#${slotIndex + 1}`;

  if (effective) {
    const isDirty = isSel && buildSig(effective) !== curSig;
    const tileBtn = button(
      '',
      () => {
        writeActiveSlot(carId, slotIndex);
        onSelectSaved(effective, slotIndex);
      },
      t('lookSlotLabel', { n: slotIndex + 1 })
    );
    tileBtn.className = `look-tile look-slot-card ${isSel ? 'selected' : ''} ${isDirty ? 'dirty' : ''}`.trim();
    tileBtn.dataset.slot = String(slotIndex + 1);
    tileBtn.setAttribute('aria-pressed', String(isSel));
    // Pure full-bleed 3D preview + #N badge + PI pill (no bottom name strip blocking the car)
    tileBtn.append(studio.preset(spec, effective.visual), slotNum, makeRankPill(spec, effective));
    return tileBtn;
  }

  const emptyBtn = button(
    '',
    () => {
      writeActiveSlot(carId, slotIndex);
      onChanged();
    },
    `${t('lookSlotLabel', { n: slotIndex + 1 })} · ${t('lookSlotEmpty')}`
  );
  emptyBtn.className = `look-slot-card look-slot-empty ${isSel ? 'selected' : ''}`.trim();
  emptyBtn.dataset.slot = String(slotIndex + 1);
  emptyBtn.setAttribute('aria-pressed', String(isSel));
  const plus = document.createElement('span');
  plus.className = 'look-empty-plus';
  plus.textContent = '+';
  emptyBtn.append(slotNum, plus);
  return emptyBtn;
}

/**
 * Top-Right Global Full-Build Wardrobe Dock inside Customize Workshop:
 * Ultra-slim zero-naming design:
 * - Desktop (`desktop`): Expanded 3x2 pure 3D preview cards + header Clear button when a filled slot is active.
 * - Compact landscape (`compact-landscape`): Slim horizontal-scroll 3D carousel + header Clear/Arrows/Expand.
 * - Portrait (`portrait`): Compact 1-row pill bar + Expandable 3x2 3D preview grid.
 */
export function getBuildResetState(carId: CarId): { canReset: boolean; hasMultiple: boolean } {
  const slots = readBuildSlots(carId);
  const count = slots.filter(Boolean).length;
  const only = count === 1 ? slots.find((entry) => entry !== null) : null;
  const isStockOnly = only !== null && only !== undefined && buildSig(only) === buildSig(stockBuild(carId));
  return { canReset: count === 1 && !isStockOnly, hasMultiple: count >= 2 };
}

export function renderBuildDock(host: HTMLElement, opts: BuildDockOptions): void {
  const { studio, spec, current, equipped, viewport, mode, onModeChange, onSelectSaved, onChanged, onNotify, onResetToStock } = opts;
  const { carId } = current;
  const slots = readBuildSlots(carId);
  const { effective, hasAnySaved } = resolveEffectiveSlots(carId, slots, equipped);
  const realCount = slots.filter(Boolean).length;
  const usedCount = hasAnySaved ? realCount : 1;
  const curSig = buildSig(current);
  const selectedIdx = resolveSelectedSlot(carId, effective, curSig);
  const activeRealSlot = slots[selectedIdx];
  const activeEffective = effective[selectedIdx];

  host.dataset.vp = viewport;
  host.dataset.mode = mode;
  host.classList.toggle('is-expanded-overlay', viewport === 'compact-landscape' && mode === 'expanded');

  const wrap = document.createElement('div');
  wrap.className = 'gbd-wrap';

  // ── 1. Header Row ──
  const head = document.createElement('div');
  head.className = 'gbd-head';

  const titleWrap = document.createElement('div');
  titleWrap.className = 'gbd-title-wrap';
  const title = document.createElement('strong');
  title.textContent = `${t('lookDockShort')} ${usedCount}/${BUILD_LIMIT}`;
  titleWrap.append(title);
  if (viewport === 'desktop' && mode === 'expanded') {
    const scope = document.createElement('span');
    scope.className = 'look-scope-badge';
    scope.textContent = t('lookScopeBadge');
    titleWrap.append(scope);
  }

  // Collapsed single-row Wardrobe slot switcher (Portrait default / Desktop collapsed)
  if (mode === 'collapsed') {
    const pills = document.createElement('div');
    pills.className = 'gbb-pills';
    for (let i = 0; i < BUILD_LIMIT; i++) {
      const s = effective[i];
      const sel = i === selectedIdx;
      const dirty = sel && s !== null && buildSig(s) !== curSig;
      const p = button(
        String(i + 1),
        () => {
          writeActiveSlot(carId, i);
          if (s) onSelectSaved(s, i);
          else onChanged();
        },
        s ? t('lookSlotLabel', { n: i + 1 }) : `${t('lookSlotLabel', { n: i + 1 })} · ${t('lookSlotEmpty')}`
      );
      p.className = `gbb-pill ${s ? 'filled' : 'empty'} ${sel ? 'selected' : ''} ${dirty ? 'dirty' : ''}`.trim();
      p.dataset.slot = String(i + 1);
      p.setAttribute('aria-pressed', String(sel));
      pills.append(p);
    }

    const expandBtn = button(`${t('lookExpandAll')} ▾`, () => onModeChange('expanded'));
    expandBtn.className = 'gbd-toggle-btn';
    expandBtn.setAttribute('aria-expanded', 'false');

    head.classList.add('collapsed-bar');
    head.append(titleWrap, pills, expandBtn);
    wrap.append(head);
    host.replaceChildren(wrap);
    return;
  }

  const headRight = document.createElement('div');
  headRight.className = 'gbd-head-right';

  // Two-step Clear (when >= 2 saved slots) or Reset to Stock (when last non-stock slot is active)
  const stockSig = buildSig(stockBuild(carId));
  if (activeRealSlot && realCount >= 2) {
    let clearTimer = 0;
    const clearBtn = button(t('lookClear'), () => {
      if (clearBtn.dataset.armed === 'true') {
        clearTimeout(clearTimer);
        clearBtn.dataset.armed = '';
        if (!clearBuildSlot(carId, selectedIdx)) return onNotify(t('garageSaveFailed'));
        const remaining = readBuildSlots(carId);
        const next = remaining.findIndex((entry) => entry !== null);
        if (next >= 0) {
          writeActiveSlot(carId, next);
          onNotify(t('lookClearedToast', { n: selectedIdx + 1 }));
          onSelectSaved(remaining[next]!, next);
        } else {
          writeActiveSlot(carId, 0);
          onNotify(t('lookClearedToast', { n: selectedIdx + 1 }));
          onChanged();
        }
        return;
      }
      clearBtn.dataset.armed = 'true';
      clearBtn.textContent = t('lookClearConfirm');
      clearTimer = window.setTimeout(() => {
        clearBtn.dataset.armed = '';
        clearBtn.textContent = t('lookClear');
      }, 2800);
    }, `${t('lookClear')} #${selectedIdx + 1}`);
    clearBtn.className = 'gbd-clear-btn';
    headRight.append(clearBtn);
  } else if (activeEffective && buildSig(activeEffective) !== stockSig) {
    let resetTimer = 0;
    const resetSlotBtn = button(t('lookResetSlot'), () => {
      if (resetSlotBtn.dataset.armed === 'true') {
        clearTimeout(resetTimer);
        resetSlotBtn.dataset.armed = '';
        if (!resetBuildsToStock(carId)) return onNotify(t('garageSaveFailed'));
        onResetToStock?.(selectedIdx);
        return;
      }
      resetSlotBtn.dataset.armed = 'true';
      resetSlotBtn.textContent = t('lookResetSlotConfirm');
      resetTimer = window.setTimeout(() => {
        resetSlotBtn.dataset.armed = '';
        resetSlotBtn.textContent = t('lookResetSlot');
      }, 2800);
    }, `${t('lookResetSlot')} #${selectedIdx + 1}`);
    resetSlotBtn.className = 'gbd-clear-btn';
    headRight.append(resetSlotBtn);
  }

  // Horizontal-scroll carousel track (`strip` mode) or 3x2 grid (`expanded` mode)
  const track = document.createElement('div');
  track.className = mode === 'strip' ? 'gbd-carousel' : 'gbd-grid cols-3';

  if (mode === 'strip') {
    const scrollArrows = document.createElement('div');
    scrollArrows.className = 'gbd-pager';
    const prevBtn = button('‹', () => {
      track.scrollBy({ left: -140, behavior: 'smooth' });
    }, 'Scroll left');
    prevBtn.className = 'gbd-page-btn';
    const nextBtn = button('›', () => {
      track.scrollBy({ left: 140, behavior: 'smooth' });
    }, 'Scroll right');
    nextBtn.className = 'gbd-page-btn';
    scrollArrows.append(prevBtn, nextBtn);
    headRight.append(scrollArrows);
  }

  const toggleTarget: BuildDockViewMode =
    mode === 'expanded'
      ? viewport === 'compact-landscape'
        ? 'strip'
        : 'collapsed'
      : 'expanded';
  const toggleText = mode === 'expanded' ? `${t('lookCollapse')} ▴` : `${t('lookExpandAll')} ▾`;
  const toggleBtn = button(toggleText, () => onModeChange(toggleTarget));
  toggleBtn.className = `gbd-toggle-btn ${mode === 'expanded' ? 'open' : ''}`.trim();
  toggleBtn.setAttribute('aria-expanded', String(mode === 'expanded'));
  headRight.append(toggleBtn);

  head.append(titleWrap, headRight);
  wrap.append(head);

  let selectedCardEl: HTMLButtonElement | null = null;
  for (let idx = 0; idx < BUILD_LIMIT; idx++) {
    const card = makeSlotCard(studio, spec, carId, idx, effective[idx], selectedIdx, curSig, onSelectSaved, onChanged);
    if (idx === selectedIdx) selectedCardEl = card;
    track.append(card);
  }
  if (mode === 'strip') {
    track.addEventListener('scroll', () => {
      carouselScrollByCar.set(carId, track.scrollLeft);
    }, { passive: true });
    // Allow horizontal wheel scrolling on desktop narrow windows too
    track.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        track.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }
  wrap.append(track);

  host.replaceChildren(wrap);

  // Restore scroll position or keep selected card smoothly in view inside horizontal carousel
  if (mode === 'strip') {
    const prevScroll = carouselScrollByCar.get(carId);
    if (prevScroll !== undefined) track.scrollLeft = prevScroll;
    if (selectedCardEl) {
      const cardLeft = selectedCardEl.offsetLeft;
      const cardRight = cardLeft + selectedCardEl.offsetWidth;
      if (cardLeft < track.scrollLeft || cardRight > track.scrollLeft + track.clientWidth) {
        selectedCardEl.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
    }
  }
}

function stripTile(
  studio: StudioThumbnailRenderer,
  spec: CarSpec,
  badgeText: string,
  title: string,
  build: Build,
  isActive: boolean,
  apply: () => void,
  isStock = false
) {
  const b = button('', apply, title);
  b.className = `look-tile ${isStock ? 'is-stock' : ''}`.trim();
  b.setAttribute('aria-pressed', String(isActive));
  const tag = document.createElement('span');
  tag.className = `look-slot-num ${isStock ? 'is-stock-tag' : ''}`.trim();
  tag.textContent = badgeText;
  b.append(studio.preset(spec, build.visual), tag, makeRankPill(spec, build));
  return b;
}

/**
 * Resolve AT MOST ONE active slot index for Lobby / My Garage trays so duplicate builds
 * across multiple slots never light up multiple cards simultaneously.
 */
function resolveSingleActiveSlot(
  carId: CarId,
  effective: (SavedBuild | null)[],
  activeSig: string
): number {
  const preferred = readActiveSlot(carId);
  if (preferred !== null && effective[preferred] && buildSig(effective[preferred]!) === activeSig) {
    return preferred;
  }
  return effective.findIndex((s) => s !== null && buildSig(s) === activeSig);
}

/**
 * Lobby Center-Bottom Podium Build Tray (below 3D car podium, above race setup bar).
 * Unified #1–#6 frameless floating card row (no separate Stock card):
 * - 0 saved builds: renders #1 (default stock/current) + dashed CTA pill "+ 去改装定制方案" -> Slot #1.
 * - 1–6 saved builds: renders filled #1..#6 + trailing compact `+` mini-card (when < 6).
 */
export function renderPodiumLookTray(host: HTMLElement | null, opts: PodiumLookTrayOptions): void {
  if (!host) return;
  const { studio, spec, owned, current, onApply, onAddNew } = opts;
  const validCarId = owned && isValidCarId(spec.id) ? spec.id : null;
  if (!validCarId) {
    host.classList.add('hidden');
    host.replaceChildren();
    return;
  }

  const slots = readBuildSlots(validCarId);
  const { effective, hasAnySaved } = resolveEffectiveSlots(validCarId, slots, current);

  host.classList.remove('hidden');
  host.classList.toggle('is-empty-car', !hasAnySaved);
  const activeSig = buildSig(current);
  const activeSlotIdx = resolveSingleActiveSlot(validCarId, effective, activeSig);

  const scroller = document.createElement('div');
  scroller.className = 'hpl-track';
  const rail = document.createElement('div');
  rail.className = 'hpl-rail';

  let activeCard: HTMLButtonElement | null = null;
  for (let slotIndex = 0; slotIndex < BUILD_LIMIT; slotIndex++) {
    const entry = effective[slotIndex];
    if (!entry) continue;
    const isActive = activeSlotIdx === slotIndex;
    const tile = stripTile(
      studio,
      spec,
      `#${slotIndex + 1}`,
      t('lookSlotLabel', { n: slotIndex + 1 }),
      entry,
      isActive,
      () => {
        writeActiveSlot(validCarId, slotIndex);
        onApply(entry);
      }
    );
    if (isActive) activeCard = tile;
    rail.append(tile);
  }

  if (!hasAnySaved) {
    const emptyCta = button('', () => onAddNew(0), t('lookEmptyCtaDesktop'));
    emptyCta.className = 'hpl-empty-cta';
    const plus = document.createElement('span');
    plus.className = 'hpl-add-plus';
    plus.textContent = '+';
    const fullLbl = document.createElement('span');
    fullLbl.className = 'hpl-cta-full';
    fullLbl.textContent = t('lookEmptyCtaDesktop');
    const compactLbl = document.createElement('span');
    compactLbl.className = 'hpl-cta-compact';
    compactLbl.textContent = t('lookEmptyCtaCompact');
    emptyCta.append(plus, fullLbl, compactLbl);
    rail.append(emptyCta);
  } else {
    const firstEmpty = slots.indexOf(null);
    if (firstEmpty >= 0) {
      const addCard = button('', () => onAddNew(firstEmpty), `${t('lookSlotLabel', { n: firstEmpty + 1 })} · ${t('lookAddNewShort')}`);
      addCard.className = 'look-tile hpl-add-card';
      const plus = document.createElement('span');
      plus.className = 'hpl-add-plus';
      plus.textContent = '+';
      addCard.append(plus);
      rail.append(addCard);
    }
  }

  const syncScrollHints = () => {
    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
    host.classList.toggle('can-scroll-left', maxScroll > 4 && scroller.scrollLeft > 4);
    host.classList.toggle('can-scroll-right', maxScroll > 4 && scroller.scrollLeft < maxScroll - 4);
  };
  scroller.addEventListener('scroll', syncScrollHints, { passive: true });
  scroller.addEventListener('wheel', (e) => {
    if (scroller.scrollWidth > scroller.clientWidth + 2 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      scroller.scrollLeft += e.deltaY;
    }
  }, { passive: false });

  scroller.append(rail);
  host.replaceChildren(scroller);
  requestAnimationFrame(() => {
    if (activeCard && scroller.scrollWidth > scroller.clientWidth + 2) {
      activeCard.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    syncScrollHints();
  });
}

/**
 * My Garage Right-Panel 3D Build Strip (`.my-garage-right .look-strip`).
 */
export function renderLookStrips(
  studio: StudioThumbnailRenderer,
  spec: CarSpec,
  owned: boolean,
  current: Build,
  apply: (build: Build) => void
) {
  const validCarId = owned && isValidCarId(spec.id) ? spec.id : null;
  const slots = validCarId ? readBuildSlots(validCarId) : [];
  const { effective, hasAnySaved } = validCarId
    ? resolveEffectiveSlots(validCarId, slots, current)
    : { effective: [] as (SavedBuild | null)[], hasAnySaved: false };
  const activeSlotIdx = validCarId ? resolveSingleActiveSlot(validCarId, effective, buildSig(current)) : -1;
  for (const strip of document.querySelectorAll<HTMLElement>('.look-strip')) {
    strip.hidden = !validCarId || !hasAnySaved;
    strip.replaceChildren();
    if (!validCarId || !hasAnySaved) continue;
    const label = document.createElement('strong');
    label.textContent = t('lookStrip');
    strip.append(label);
    for (let i = 0; i < BUILD_LIMIT; i++) {
      const saved = effective[i];
      if (!saved) continue;
      strip.append(stripTile(studio, spec, `#${i + 1}`, t('lookSlotLabel', { n: i + 1 }), saved, activeSlotIdx === i, () => {
        writeActiveSlot(validCarId, i);
        apply(saved);
      }));
    }
  }
}



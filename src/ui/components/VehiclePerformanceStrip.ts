import { t } from '../../i18n/i18n';
import type { PerformanceEvaluation } from '../../progression/PerformanceCalculator';

const axes = [
  ['speed', 'garageStatSpeed', 'shortSpeed'],
  ['accel', 'garageStatAccel', 'shortAccel'],
  ['handling', 'garageStatHandling', 'shortHandling'],
  ['drift', 'garageStatDrift', 'shortDrift'],
  ['nitro', 'garageStatNitro', 'shortNitro'],
] as const;

function node(tag: string, className: string) {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

function set(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

function clampPct(v: number): number {
  return Math.max(0, Math.min(100, v));
}

function updateScore(el: HTMLElement, delta: HTMLElement, score: number, base: number) {
  const diff = Math.round((score - base) * 10) / 10;
  const label = String(score);
  if (el.textContent && el.textContent !== label) {
    el.animate?.([{ color: '#67e8f9' }, { color: '#ffffff' }], 260);
  }
  set(el, label);
  set(delta, diff === 0 ? '' : (diff > 0 ? '+' : '') + diff);
  delta.classList.toggle('positive', diff > 0);
  delta.classList.toggle('negative', diff < 0);
}

/**
 * AAA Dual-Layer Overlaid Delta Performance Card (Forza Horizon / GT7 / Racing Master standard).
 * Renders each stat as a crisp horizontal bar with real-time Current vs Preview comparison:
 *  - Base bar (cyan-magenta): current equipped stat
 *  - Emerald green extension segment: positive preview gain (+delta)
 *  - Coral red overlay segment: negative preview tradeoff (-delta)
 *  - Crisp white threshold tick: exact current baseline position
 */
export class VehiclePerformanceStrip {
  readonly root = node('div', 'vehicle-performance vp-delta-card');
  private readonly badge = node('strong', 'vp-class');
  private readonly basePi = node('span', 'vp-base-pi');
  private readonly pi = node('b', 'vp-pi');
  private readonly delta = node('small', 'vp-delta');
  private readonly estimate = node('span', 'vp-speed');
  private readonly legendRow = node('div', 'vp-legend-row hidden');
  private readonly legendCur = node('span', 'vp-leg-item cur');
  private readonly legendNew = node('span', 'vp-leg-item new');

  private readonly cells = axes.map(([key, full, short]) => {
    const cell = node('div', 'vp-cell');
    const title = node('span', 'vp-label');
    const brief = node('span', 'vp-short');
    const bar = node('div', 'vp-track');
    const fillBase = node('div', 'vp-fill-base');
    const fillGain = node('div', 'vp-fill-gain');
    const fillLoss = node('div', 'vp-fill-loss');
    const marker = node('div', 'vp-base-tick');
    bar.append(fillBase, fillGain, fillLoss, marker);
    const nums = node('div', 'vp-nums');
    const value = node('b', 'vp-value');
    const delta = node('small', 'vp-delta');
    nums.append(value, delta);
    cell.append(title, brief, bar, nums);
    return { key, full, short, cell, title, brief, value, delta, fillBase, fillGain, fillLoss, marker };
  });

  constructor(compact = false) {
    const header = node('div', 'vp-head');
    const rankGroup = node('div', 'vp-rank-group');
    rankGroup.append(this.badge, this.basePi, this.pi, this.delta);
    header.append(rankGroup, this.estimate);

    this.legendRow.append(this.legendCur, this.legendNew);

    const rows = node('div', 'vp-rows');
    rows.append(...this.cells.map((c) => c.cell));

    this.root.classList.toggle('compact', compact);
    this.root.append(header, this.legendRow, rows);
  }

  update(base: PerformanceEvaluation, current: PerformanceEvaluation): void {
    const hasDiff =
      current.pi !== base.pi ||
      Math.round(current.effectiveSpec.maxSpeed * 3.6) !== Math.round(base.effectiveSpec.maxSpeed * 3.6) ||
      axes.some(([k]) => Math.abs(current.ratings[k] - base.ratings[k]) >= 0.05);

    this.root.classList.toggle('has-preview-diff', hasDiff);
    this.legendRow.classList.toggle('hidden', !hasDiff);
    if (hasDiff) {
      set(this.legendCur, t('vpLegendCurrent'));
      set(this.legendNew, t('vpLegendPreview'));
    }

    set(this.badge, current.carClass);
    this.badge.dataset.rank = current.carClass;
    set(this.basePi, current.pi !== base.pi ? `${base.pi} →` : '');
    updateScore(this.pi, this.delta, current.pi, base.pi);

    const baseKmh = Math.round(base.effectiveSpec.maxSpeed * 3.6);
    const curKmh = Math.round(current.effectiveSpec.maxSpeed * 3.6);
    const unit = t('garageSpeedUnit');
    set(this.estimate, curKmh !== baseKmh ? `${baseKmh} → ${curKmh} ${unit}` : `${curKmh} ${unit}`);

    for (const c of this.cells) {
      set(c.title, t(c.full));
      set(c.brief, t(c.short));
      const baseVal = base.ratings[c.key];
      const curVal = current.ratings[c.key];
      const diff = Math.round((curVal - baseVal) * 10) / 10;
      updateScore(c.value, c.delta, curVal, baseVal);

      const basePct = clampPct(baseVal);
      const curPct = clampPct(curVal);
      const minPct = Math.min(basePct, curPct);

      c.fillBase.style.width = `${minPct}%`;
      if (diff > 0) {
        c.fillGain.style.left = `${basePct}%`;
        c.fillGain.style.width = `${Math.max(0.8, curPct - basePct)}%`;
        c.fillLoss.style.width = '0%';
      } else if (diff < 0) {
        c.fillLoss.style.left = `${curPct}%`;
        c.fillLoss.style.width = `${Math.max(0.8, basePct - curPct)}%`;
        c.fillGain.style.width = '0%';
      } else {
        c.fillGain.style.width = '0%';
        c.fillLoss.style.width = '0%';
      }

      const showMarker = Math.abs(diff) >= 0.05;
      c.marker.style.display = showMarker ? 'block' : 'none';
      if (showMarker) c.marker.style.left = `${basePct}%`;
      c.cell.classList.toggle('is-gain', diff > 0);
      c.cell.classList.toggle('is-loss', diff < 0);
    }
  }
}

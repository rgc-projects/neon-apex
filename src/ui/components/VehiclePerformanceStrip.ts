import { t } from '../../i18n/i18n';
import type { PerformanceEvaluation } from '../../progression/PerformanceCalculator';

const axes = [
  ['speed', 'garageStatSpeed', 'shortSpeed'], ['accel', 'garageStatAccel', 'shortAccel'],
  ['handling', 'garageStatHandling', 'shortHandling'], ['drift', 'garageStatDrift', 'shortDrift'],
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

function updateScore(el: HTMLElement, delta: HTMLElement, score: number, base: number) {
  const diff = Math.round((score - base) * 10) / 10;
  const label = String(score);
  if (el.textContent && el.textContent !== label) {
    el.animate?.([{ color: '#67e8f9', backgroundColor: '#0284c766' }, { color: '#fff', backgroundColor: 'transparent' }], 280);
  }
  set(el, label);
  set(delta, diff === 0 ? '' : (diff > 0 ? '+' : '') + diff);
  delta.classList.toggle('negative', diff < 0);
}

export class VehiclePerformanceStrip {
  readonly root = node('div', 'vehicle-performance');
  private readonly badge = node('strong', 'vp-class');
  private readonly pi = node('b', 'vp-pi');
  private readonly delta = node('small', 'vp-delta');
  private readonly estimate = node('span', 'vp-speed');
  private readonly cells = axes.map(([key, full, short]) => {
    const cell = node('div', 'vp-cell');
    const title = node('span', 'vp-label');
    const brief = node('span', 'vp-short');
    const value = node('b', 'vp-value');
    const delta = node('small', 'vp-delta');
    const bar = node('div', 'vp-track');
    const fill = node('div', 'vp-fill');
    bar.append(fill);
    cell.append(title, brief, value, delta, bar);
    return { key, full, short, cell, title, brief, value, delta, fill };
  });

  constructor(compact = false) {
    const header = node('div', 'vp-head');
    header.append(this.badge, this.pi, this.delta, this.estimate);
    this.root.classList.toggle('compact', compact);
    this.root.append(header, ...this.cells.map(c => c.cell));
  }

  update(base: PerformanceEvaluation, current: PerformanceEvaluation): void {
    set(this.badge, current.carClass);
    this.badge.dataset.rank = current.carClass;
    updateScore(this.pi, this.delta, current.pi, base.pi);
    set(this.estimate, Math.round(current.effectiveSpec.maxSpeed * 3.6) + ' ' + t('garageSpeedUnit'));
    for (const c of this.cells) {
      set(c.title, t(c.full));
      set(c.brief, t(c.short));
      const value = current.ratings[c.key];
      updateScore(c.value, c.delta, value, base.ratings[c.key]);
      const width = value + '%';
      if (c.fill.style.width !== width) c.fill.style.width = width;
    }
  }
}

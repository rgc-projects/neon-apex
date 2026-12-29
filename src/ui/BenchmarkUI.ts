import { i18n, t } from '../i18n/i18n';
import { TRACK_CONFIGS } from '../config/tracks';
import { escapeHtml } from '../settings/TouchHudLayout';
import type { BenchmarkReport, BenchmarkSnapshot, FrameSample } from '../runtime/BenchmarkMetrics';

const fmt = (v: number | null, digits = 1) => v === null ? t('benchUnavailable') : v.toFixed(digits);
const preset = (value: BenchmarkSnapshot['preset']) => t(({
  ultra: 'presetUltra', high: 'presetHigh', medium: 'presetMedium', low: 'presetLow', custom: 'presetCustom',
} as const)[value]);
const track = (id: string) => escapeHtml(i18n.getTrackName(TRACK_CONFIGS.find(c => c.id === id)!));
const cyan = '#55f6ed', amber = '#ffb26b';

function snapshot(h: BenchmarkSnapshot, full = false) {
  const aa = t(({ off: 'aaOff', msaa2: 'aaMsaa2', msaa4_smaa: 'aaMsaa4Smaa', smaa: 'aaSmaa' } as const)[h.aa]);
  const bloom = t(({ off: 'levelOff', soft: 'bloomSoft', cinematic: 'bloomCinematic' } as const)[h.bloom]);
  return `<b>${preset(h.preset)}</b><span>${h.width} × ${h.height} · ${t('benchDpr')} ${fmt(h.dpr, 2)}</span>
    ${full ? `<span>${aa}</span><span>${t('optBloom')} · ${bloom}</span>` : ''}
    <span>${t('benchShadows')} · ${t(h.shadows ? 'stateOn' : 'stateOff')}</span>
    <span class="bench-device">${escapeHtml(h.renderer || t('benchUnavailable'))}</span>`;
}

function plot(canvas: HTMLCanvasElement, history: number[], report?: BenchmarkReport) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  if (w < 100 || !h) return;
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const points = report?.overall.timeline;
  const l = report ? 37 : 26, r = w - (report ? 36 : 3), top = report ? 20 : 7, bottom = h - (report ? 19 : 6);
  const max = Math.max(140, Math.ceil((points?.reduce((n, p) => Math.max(n, p.fps), 0) ?? 0) / 30) * 30);
  const msMax = Math.max(40, Math.ceil((report?.overall.maxFrameMs ?? 0) / 10) * 10);
  const x = (sec: number) => l + (r - l) * sec * 1000 / report!.overall.durationMs;
  const y = (frac: number) => bottom - Math.min(1, frac) * (bottom - top);
  ctx.font = '10px monospace';
  if (report) {
    let start = 0;
    for (const stage of report.stages) {
      const end = start + stage.durationMs / 1000;
      ctx.fillStyle = ['#29e5ed14', '#9581ff20', '#ffae6318'][stage.stageIdx % 3];
      ctx.fillRect(x(start), top, x(end) - x(start), bottom - top);
      if (x(end) - x(start) > 44) {
        ctx.fillStyle = '#abc1d6';
        ctx.fillText(fmt(start) + t('benchSeconds'), x(start), h - 4);
      }
      start = end;
    }
    ctx.fillStyle = cyan;
    ctx.fillText(t('benchFps'), 0, 11);
    ctx.fillStyle = amber;
    ctx.textAlign = 'right';
    ctx.fillText(t('benchMs'), w, 11);
    ctx.fillText(String(msMax), w, top + 6);
    ctx.fillText('0', w, bottom);
    ctx.fillStyle = '#abc1d6';
    ctx.fillText(fmt(start) + t('benchSeconds'), r, h - 4);
  }
  ctx.textAlign = 'right';
  for (const fps of report ? [0, 60, 120] : [60, 120]) {
    const py = y(report ? fps / max : 1000 / fps / msMax);
    ctx.fillStyle = '#b2c8d9';
    ctx.fillText(String(fps), l - 5, py + 3);
    ctx.fillStyle = '#a5d3ff40';
    ctx.fillRect(l, py, r - l, 1);
  }
  ctx.lineJoin = 'round';
  if (points) {
    ctx.strokeStyle = amber;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(x(p.tSec), y(p.frameMs / msMax));
    ctx.stroke();
  }
  ctx.strokeStyle = cyan;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  if (points) {
    for (const p of points) ctx.lineTo(x(p.tSec), y(p.fps / max));
  } else {
    for (let i = 0; i < history.length; i++)
      ctx.lineTo(r - (history.length - i - 1) / 119 * (r - l), y(history[i] / msMax));
  }
  ctx.stroke();
}

export class BenchmarkUI {
  private root = document.createElement('div');
  private history: number[] = [];
  private gpu: number | null = null;
  private values: HTMLElement[] = [];
  private canvas!: HTMLCanvasElement;
  private fill!: HTMLElement;
  private resize?: () => void;

  constructor(private readonly abort: () => void) {
    this.root.className = 'bench';
    document.body.appendChild(this.root);
  }

  dispose() {
    if (this.resize) window.removeEventListener('resize', this.resize);
    this.root.remove();
  }

  stage(id: string, n: number, total: number, hardware: BenchmarkSnapshot) {
    this.history.length = 0;
    this.gpu = null;
    this.root.innerHTML = `<section class="bench-live">
        <div class="bench-kicker">${t('benchStage', { n, total })}</div>
        <div class="bench-progress"><i></i></div>
        ${[t('benchFps'), t('benchFrame'), t('benchGpu'), t('benchDraw'), t('benchTri')].map(label =>
          `<div class="bench-stat">${label}<b>—</b></div>`).join('')}
        <canvas></canvas>
      </section>
      <button class="bench-btn bench-abort">${t('benchAbort')}</button>
      <div class="bench-loading">${t('benchLoading')}</div>
      <div class="bench-info bench-bar"><strong>${track(id)}</strong>${snapshot(hardware)}</div>`;
    this.root.querySelector('button')!.onclick = this.abort;
    this.fill = this.root.querySelector('i')!;
    this.canvas = this.root.querySelector('canvas')!;
    this.values = Array.from(this.root.querySelectorAll('.bench-stat b'));
  }

  record(dt: number, gpu: number | null) {
    if (gpu !== null) this.gpu = gpu;
    if (this.history.length === 120) this.history.shift();
    this.history.push(dt);
  }

  refresh(sample: FrameSample, progress: number) {
    this.root.querySelector('.bench-loading')?.remove();
    const recent = this.history.slice(-10);
    const ms = t('benchMs');
    const stats = [fmt(1000 * recent.length / recent.reduce((a, b) => a + b)), fmt(sample.frameDeltaMs) + ' ' + ms,
      fmt(this.gpu) + (this.gpu === null ? '' : ' ' + ms), String(sample.drawCalls), sample.triangles.toLocaleString()];
    this.values.forEach((el, i) => { if (el.textContent !== stats[i]) el.textContent = stats[i]; });
    this.fill.style.transform = `scaleX(${progress})`;
    plot(this.canvas, this.history);
  }

  summary(report: BenchmarkReport, actions: { close(): void; rerun(): void; apply(): void }) {
    const { hardware, overall: m, verdict: v } = report;
    const ms = t('benchMs');
    const gpu = t('benchAvgGpu');
    const heroes = [
      [t('benchAvg'), fmt(m.avgFps)], [t('benchLow'), fmt(m.onePercentLowFps), fmt(1000 / m.onePercentLowFps) + ' ' + ms],
      [t('benchPointLow'), fmt(m.pointOnePercentLowFps)], [t('benchTail'), fmt(m.p95Ms) + ' / ' + fmt(m.p99Ms), ms],
      [t('benchJank'), m.jank33Count], [gpu, fmt(m.avgGpuMs), m.avgGpuMs === null ? '' : ms],
    ];
    this.root.classList.add('bench-done');
    this.root.innerHTML = `<section class="bench-sheet" role="dialog" aria-modal="true" aria-label="${t('benchTitle')}">
      <header><div class="bench-grade">${v.grade}</div><div><h2>${t('benchTitle')}</h2>
        <b>${t('benchRecommend', { preset: preset(v.recommendedPreset) })}</b>
        <span>${t(v.summaryKey)}</span></div></header>
      <div class="bench-heroes">${heroes.map(([label, val, unit]) =>
        `<div>${label}<strong>${val}</strong><small>${unit ?? ''}</small></div>`).join('')}</div>
      <div class="bench-legend"><b>${t('benchTimeline')}</b><b>${t('benchSpikes')}</b></div>
      <canvas></canvas>
      <table><thead><tr>${[t('benchStageList'), t('benchAvg'), t('benchLow'), 'P95 ' + ms, 'GPU ' + ms, t('benchDraw'), t('benchTri')]
        .map(label => `<th>${label}</th>`).join('')}</tr></thead>
      <tbody>${report.stages.map(s => `<tr><td>${track(s.trackId)}</td><td>${fmt(s.avgFps)}</td>
        <td>${fmt(s.onePercentLowFps)}</td><td>${fmt(s.p95Ms)}</td><td>${fmt(s.avgGpuMs)}</td>
        <td>${fmt(s.avgDrawCalls, 0)}</td><td>${Math.round(s.avgTriangles).toLocaleString()}</td></tr>`).join('')}</tbody></table>
      <div class="bench-info">${snapshot(hardware, true)}</div>
      <footer>${hardware.preset !== v.recommendedPreset ? `<button class="bench-btn bench-primary">${t('benchApply')}</button>` : ''}
      <button class="bench-btn bench-copy">${t('benchCopy')}</button>
      <button class="bench-btn bench-rerun">${t('benchRerun')}</button>
      <button class="bench-btn bench-close">${t('benchClose')}</button></footer></section>`;
    const btn = (name: string) => this.root.querySelector<HTMLButtonElement>('.bench-' + name)!;
    if (btn('primary')) btn('primary').onclick = actions.apply;
    btn('close').onclick = actions.close;
    btn('rerun').onclick = actions.rerun;
    btn('copy').onclick = async () => {
      const data = JSON.stringify(report, null, 2);
      let ok = false;
      try { await navigator.clipboard.writeText(data); ok = true; }
      catch {
        const area = document.createElement('textarea');
        area.value = data;
        this.root.appendChild(area);
        area.select();
        try { ok = document.execCommand('copy'); } finally { area.remove(); }
      }
      btn('copy').textContent = t(ok ? 'benchCopied' : 'benchCopyFail');
    };
    this.resize = () => plot(this.root.querySelector('canvas')!, [], report);
    this.resize();
    window.addEventListener('resize', this.resize);
    this.root.scrollTop = 0;
  }
}

import type { WebGLRenderer } from 'three';
import { BenchmarkMetrics, evaluateBenchmarkVerdict, presets } from './BenchmarkMetrics';
import type { BenchmarkPreset, BenchmarkReport, BenchmarkSnapshot, FrameSample } from './BenchmarkMetrics';
import { GpuFrameTimer } from './GpuFrameTimer';
import type { BenchmarkUI } from '../ui/BenchmarkUI';

export interface BenchmarkOptions {
  tracks?: string[];
  stageSec?: number;
  preset?: BenchmarkPreset;
  shadows?: boolean;
  capture?: boolean;
}

interface Status {
  state: 'loading' | 'running' | 'complete' | 'aborted' | 'error';
  currentStage: number;
  stageCount: number;
  progress: number;
  captureReady: boolean;
  report: BenchmarkReport | null;
  error: string | null;
}

declare global {
  interface Window { __NEON_APEX_BENCHMARK__?: Status }
}

export function benchmarkFromUrl(): BenchmarkOptions | undefined {
  const q = new URLSearchParams(location.search);
  if (q.get('benchmark') !== '1' || q.get('benchAuto') !== '1') return;
  const shadows = q.get('shadows');
  return {
    tracks: q.get('tracks')?.split(',').map(id => id.trim()),
    stageSec: Number(q.get('stageSec') ?? 7.5),
    preset: q.get('preset') as BenchmarkPreset | undefined || undefined,
    shadows: shadows === '0' ? false : shadows === '1' ? true : undefined,
    capture: q.get('benchCapture') === '1',
  };
}

export const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));

/** Owns a separate rAF sequence. No counters or timers run in the game loop. */
export class BenchmarkRun {
  readonly tracks: string[];
  readonly stageMs: number;
  readonly status: Status;
  readonly timer: GpuFrameTimer;
  private readonly metrics = new BenchmarkMetrics();
  private interrupt!: () => void;
  private readonly cancelled = new Promise<void>(resolve => { this.interrupt = resolve; });

  constructor(readonly options: BenchmarkOptions, private readonly renderer: WebGLRenderer) {
    this.tracks = options.tracks ?? ['neo-tokyo', 'isle-of-man', 'nujiang-72'];
    this.stageMs = (options.stageSec ?? 7.5) * 1000;
    this.status = window.__NEON_APEX_BENCHMARK__ = {
      state: 'loading', currentStage: 0, stageCount: this.tracks.length,
      progress: 0, captureReady: false, error: null, report: null,
    };
    this.timer = new GpuFrameTimer(renderer.getContext());
  }

  validate(validIds: string[]) {
    if (!(this.stageMs >= 1000 && this.stageMs <= 120000)) throw Error('stageSec must be 1–120');
    if (this.options.preset && !presets.includes(this.options.preset)) throw Error('Invalid preset');
    if (!this.tracks.length || this.tracks.length > 32) throw Error('Expected 1–32 tracks');
    for (const id of this.tracks) if (!validIds.includes(id)) throw Error('Unknown track: ' + id);
  }

  abort(error?: unknown) {
    this.status.state = error ? 'error' : 'aborted';
    this.status.error = error ? String(error) : null;
    this.status.captureReady = false;
    this.interrupt();
    this.timer.dispose();
  }

  get stopped() { return this.status.state === 'aborted' || this.status.state === 'error'; }

  async waitForAssets(assets: Promise<unknown>) {
    let timeout = 0;
    try {
      await Promise.race([assets, this.cancelled, new Promise<void>(resolve => {
        timeout = window.setTimeout(resolve, 3500);
      })]);
    } finally { clearTimeout(timeout); }
  }

  async measure(stageIdx: number, ui: BenchmarkUI,
    update: (elapsedSec: number, dt: number, progress: number) => void, render: () => void) {
    const { timer, status, metrics } = this;
    let elapsed = 0, lastHud = -Infinity, captured = false;
    let last = await nextFrame();
    if (this.stopped) return;
    timer.enabled = true;
    for (let i = 0; elapsed < this.stageMs;) {
      const now = await nextFrame();
      if (this.stopped) return;
      const start = performance.now();
      const dt = now - last;
      if (dt <= 0) continue;
      last = now;
      const warm = i++ < metrics.warmupFrames;
      if (!warm) {
        status.state = 'running';
        elapsed += dt;
        status.progress = Math.min(1, elapsed / this.stageMs);
      }
      const sample: FrameSample = { nowMs: now, frameDeltaMs: dt, stageIdx,
        gpuMs: null, cpuWorkMs: 0, drawCalls: 0, triangles: 0 };
      const gpu = timer.poll();
      update(elapsed / 1000, warm ? 0 : dt / 1000, status.progress);
      timer.begin(sample);
      try { render(); } finally { timer.end(); }
      const info = this.renderer.info.render;
      sample.cpuWorkMs = performance.now() - start;
      sample.drawCalls = info.calls;
      sample.triangles = info.triangles;
      metrics.add(sample);
      if (warm) continue;
      ui.record(dt, gpu);
      if (now - lastHud >= 100 || status.progress === 1) {
        ui.refresh(sample, status.progress);
        lastHud = now;
      }
      // Freeze one presented frame for CDP. Exclude the PNG readback and
      // encoding interval from both the simulation clock and FPS distribution.
      if (this.options.capture && !captured && status.progress >= 0.45) {
        captured = status.captureReady = true;
        const deadline = performance.now() + 5000;
        do {
          last = await nextFrame();
          if (this.stopped) return;
        } while (status.captureReady && performance.now() < deadline);
        status.captureReady = false;
      }
    }
    const deadline = performance.now() + 300;
    while (timer.pending && performance.now() < deadline) {
      await nextFrame();
      if (this.stopped) return;
      timer.poll();
    }
    timer.reset();
  }

  finish(hardware: BenchmarkSnapshot, mobile: boolean): BenchmarkReport {
    const data = this.metrics.report(this.tracks);
    return { ...data, hardware, verdict: evaluateBenchmarkVerdict(data, hardware.preset, mobile) };
  }
}

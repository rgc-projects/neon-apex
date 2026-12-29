import type { GraphicsSettings, QualityPreset } from '../settings/SettingsManager';

export type BenchmarkPreset = Exclude<QualityPreset, 'custom'>;
export const presets: BenchmarkPreset[] = ['low', 'medium', 'high', 'ultra'];

export interface FrameSample {
  nowMs: number;
  frameDeltaMs: number;
  cpuWorkMs: number;
  gpuMs: number | null;
  drawCalls: number;
  triangles: number;
  stageIdx: number;
}

export interface TimelinePoint {
  tSec: number;
  fps: number;
  frameMs: number;
  gpuMs: number | null;
  stageIdx: number;
}

export interface BenchmarkSnapshot {
  renderer: string;
  width: number;
  height: number;
  dpr: number;
  preset: QualityPreset;
  aa: GraphicsSettings['antiAliasing'];
  bloom: GraphicsSettings['bloom'];
  shadows: boolean;
}

const sum = (xs: number[]) => xs.reduce((s, n) => s + n, 0);
const mean = (xs: number[]) => xs.length ? sum(xs) / xs.length : 0;
const asc = (a: number, b: number) => a - b;
const quantile = (sorted: number[], q: number) => sorted[Math.ceil(sorted.length * q) - 1] ?? 0;
const low = (sorted: number[], fraction: number) =>
  sorted.length ? 1000 / mean(sorted.slice(-Math.ceil(sorted.length * fraction))) : 0;

// Split a frame across bucket edges proportionally. A 250 ms stall spans at
// least two points and retains its peak, even on displays slower than 10 Hz.
function summarize(samples: FrameSample[]) {
  const deltas = samples.map(s => s.frameDeltaMs).sort(asc);
  const cpu = samples.map(s => s.cpuWorkMs).sort(asc);
  const gpu = samples.map(s => s.gpuMs).filter((n): n is number => n !== null).sort(asc);
  const calls = samples.map(s => s.drawCalls);
  const triangles = samples.map(s => s.triangles);
  const durationMs = sum(deltas);
  const frames = samples.length;
  const avgFps = durationMs ? frames * 1000 / durationMs : 0;
  const timeline: TimelinePoint[] = [];
  let elapsed = 0, filled = 0, peak = 0, count = 0, gpuSum = 0, gpuWeight = 0;
  let left = 0, rollingMs = 0, minFps = Infinity, maxFps = 0;
  for (let i = 0; i < frames; i++) {
    const { frameDeltaMs: dt, gpuMs, stageIdx } = samples[i];
    if (samples[i - 1]?.stageIdx !== stageIdx) {
      left = i;
      rollingMs = 0;
    }
    rollingMs += dt;
    while (left < i && rollingMs - samples[left].frameDeltaMs >= 100 - 1e-6) {
      rollingMs -= samples[left++].frameDeltaMs;
    }
    if (rollingMs >= 100 - 1e-6) {
      const fps = (i - left + 1) * 1000 / rollingMs;
      minFps = Math.min(minFps, fps);
      maxFps = Math.max(maxFps, fps);
    }
    let remaining = dt;
    while (remaining > 1e-8) {
      const span = Math.min(remaining, 100 - filled);
      remaining -= span;
      filled += span;
      count += span / dt;
      peak = Math.max(peak, dt);
      if (gpuMs !== null) {
        gpuSum += gpuMs * span / dt;
        gpuWeight += span / dt;
      }
      if (filled >= 100 - 1e-6 || (remaining <= 1e-8 && samples[i + 1]?.stageIdx !== stageIdx)) {
        timeline.push({ tSec: elapsed / 1000, fps: count * 1000 / filled, frameMs: peak,
          gpuMs: gpuWeight ? gpuSum / gpuWeight : null, stageIdx });
        elapsed += filled;
        filled = peak = count = gpuSum = gpuWeight = 0;
      }
    }
  }
  const jank33Count = deltas.filter(n => n > 33.33).length;
  return {
    frames, durationMs, avgFps, minFps: isFinite(minFps) ? minFps : avgFps, maxFps: maxFps || avgFps,
    onePercentLowFps: low(deltas, 0.01), pointOnePercentLowFps: low(deltas, 0.001),
    avgFrameMs: mean(deltas), p50Ms: quantile(deltas, 0.5), p95Ms: quantile(deltas, 0.95),
    p99Ms: quantile(deltas, 0.99), maxFrameMs: quantile(deltas, 1),
    jank33Count, jank50Count: deltas.filter(n => n > 50).length,
    stutterPct: frames ? 100 * jank33Count / frames : 0,
    avgCpuMs: mean(cpu), p95CpuMs: quantile(cpu, 0.95), gpuFrames: gpu.length,
    avgGpuMs: gpu.length ? mean(gpu) : null, p95GpuMs: gpu.length ? quantile(gpu, 0.95) : null,
    avgDrawCalls: mean(calls), maxDrawCalls: calls.reduce((a, b) => Math.max(a, b), 0),
    avgTriangles: mean(triangles), maxTriangles: triangles.reduce((a, b) => Math.max(a, b), 0),
    timeline,
  };
}

export class BenchmarkMetrics {
  private readonly counts = new Map<number, number>();
  private readonly samples: FrameSample[] = [];

  constructor(readonly warmupFrames = 20) {}

  // Ownership transfers to the collector. A pending timer may still fill in
  // this exact frame's gpuMs until report() is called.
  add(sample: FrameSample): void {
    if (!Number.isFinite(sample.frameDeltaMs) || sample.frameDeltaMs <= 0) return;
    const n = (this.counts.get(sample.stageIdx) ?? 0) + 1;
    this.counts.set(sample.stageIdx, n);
    if (n > this.warmupFrames) this.samples.push(sample);
  }

  report(trackIds: string[]) {
    return {
      warmupFrames: this.warmupFrames,
      overall: summarize(this.samples),
      stages: trackIds.map((trackId, stageIdx) => ({
        trackId, stageIdx, ...summarize(this.samples.filter(s => s.stageIdx === stageIdx)),
      })),
    };
  }
}

type Measurements = ReturnType<BenchmarkMetrics['report']>;

export function evaluateBenchmarkVerdict({ overall: m }: Measurements, currentPreset: QualityPreset, isMobile: boolean) {
  const grade = m.avgFps >= 90 && m.onePercentLowFps >= 60 ? 'S'
    : m.avgFps >= 58 && m.onePercentLowFps >= 40 ? 'A'
    : m.avgFps >= 30 && m.onePercentLowFps >= 20 ? 'B' : 'C';
  const gpu = m.avgGpuMs ?? 0;
  const cpu = m.avgCpuMs;
  const vsync = m.frames > 0 && m.p95Ms < m.avgFrameMs * 1.1 &&
    [30, 60, 75, 90, 120, 144, 165, 240].some(hz => Math.abs(m.avgFps - hz) < hz * 0.02);
  const bottleneck = gpu >= m.avgFrameMs * 0.8 && gpu > cpu * 1.2 ? 'gpu'
    : cpu >= m.avgFrameMs * 0.8 && cpu > gpu * 1.2 ? 'cpu'
    : vsync ? 'vsync' : 'balanced';
  const level = currentPreset === 'custom' ? (isMobile ? 1 : 2) : presets.indexOf(currentPreset);
  const shift = grade === 'C' ? -2 : grade === 'B' ? -1 : grade === 'S' && !isMobile ? 1 : 0;
  const recommendedPreset = presets[Math.max(0, Math.min(3, level + shift))];
  const summaryKey = ({ gpu: 'benchGpuBound', cpu: 'benchCpuBound', vsync: 'benchVsync',
    balanced: 'benchBalanced' } as const)[bottleneck];
  return { grade, recommendedPreset, bottleneck, summaryKey } as const;
}

export type BenchmarkReport = Measurements & {
  hardware: BenchmarkSnapshot;
  verdict: ReturnType<typeof evaluateBenchmarkVerdict>;
};

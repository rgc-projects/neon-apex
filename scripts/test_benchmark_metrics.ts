import assert from 'node:assert/strict';
import { BenchmarkMetrics, evaluateBenchmarkVerdict, type FrameSample } from '../src/runtime/BenchmarkMetrics';
import { GpuFrameTimer } from '../src/runtime/GpuFrameTimer';

const frame = (frameDeltaMs = 10, stageIdx = 0): FrameSample => ({
  nowMs: 0, frameDeltaMs, stageIdx, cpuWorkMs: 2, gpuMs: null, drawCalls: 22, triangles: 350,
});
const metrics = new BenchmarkMetrics();
for (const stage of [0, 1]) {
  for (let i = 0; i < 20; i++) metrics.add(frame(500, stage));
  for (let i = 0; i < 1000; i++) {
    const f = frame(stage ? 20 : i === 0 ? 51 : i < 10 ? 41 : 10, stage);
    metrics.add(f);
    if (stage) f.gpuMs = 19;
  }
}
const report = metrics.report(['a', 'b']);
const { overall: m, stages: [a, b] } = report;
assert.equal(m.frames, 2000);
assert.equal(m.durationMs, 30320);
assert.equal(m.avgFps, 2000000 / 30320);
assert.equal(a.onePercentLowFps, 1000 / 42);
assert.equal(a.pointOnePercentLowFps, 1000 / 51);
assert.equal(a.maxFrameMs, 51);
assert.equal(a.p99Ms, 10);
assert.equal(m.p95Ms, 20);
assert.equal(m.jank33Count, 10);
assert.equal(m.jank50Count, 1);
assert.equal(m.stutterPct, 0.5);
assert.equal(m.avgGpuMs, 19);
assert.equal(a.avgGpuMs, null);
assert.equal(m.timeline.length, 304);
assert.equal(m.timeline[104].stageIdx, 1);
assert.equal(m.timeline[104].tSec, 10.32);
assert.equal(b.maxFps, 50);
assert.equal(b.minFps, 50);
assert.ok(a.minFps > 1000 / 51);
assert.equal(evaluateBenchmarkVerdict({ ...report, overall: b }, 'high', false).bottleneck, 'gpu');
const empty = new BenchmarkMetrics().report([]);
assert.equal(empty.overall.avgFps, 0);
const slow = new BenchmarkMetrics(0);
for (const dt of [0, NaN, 33.33, 50, 250]) slow.add(frame(dt));
const s = slow.report(['a']).overall;
assert.deepEqual([s.frames, s.jank33Count, s.jank50Count, s.timeline.length], [3, 2, 1, 4]);

let available = false, lost = false, disjoint = false, issued = 0;
const timer = new GpuFrameTimer({
  isContextLost: () => lost, getExtension: () => ({}), createQuery: () => ({}),
  beginQuery: () => issued++, endQuery() {}, deleteQuery() { assert.ok(!lost); },
  QUERY_RESULT_AVAILABLE: 1, getQueryParameter: (_: unknown, key: number) => key === 1 ? available : 1230000,
  getParameter: () => disjoint,
} as unknown as WebGL2RenderingContext);
const first = frame();
timer.begin(first);
assert.equal(issued, 0);
timer.enabled = true;
timer.begin(first);
timer.end();
assert.equal(timer.poll(), null);
available = true;
assert.equal(timer.poll(), 1.23);
assert.equal(first.gpuMs, 1.23);
for (let i = 0; i < 30; i++) { timer.begin(frame()); timer.end(); }
assert.equal(timer.pending, 16);
disjoint = true;
assert.equal(timer.poll(), null);
assert.equal(timer.pending, 0);
timer.begin(frame());
lost = true;
timer.dispose();
assert.equal(new GpuFrameTimer({} as WebGLRenderingContext).supported, false);
console.log('[PASS] benchmark metrics, warmup, verdict, asynchronous GPU timing');

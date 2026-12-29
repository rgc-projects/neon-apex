import type { FrameSample } from './BenchmarkMetrics';

interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Non-blocking WebGL2 timer. Skip a measurement if the GPU fills the ring. */
export class GpuFrameTimer {
  private readonly gl?: WebGL2RenderingContext;
  private readonly ext?: TimerExtension;
  private readonly slots = Array.from({ length: 16 }, () => ({
    query: null as WebGLQuery | null, sample: null as FrameSample | null,
  }));
  private head = 0;
  private count = 0;
  private active = false;
  private disposed = false;
  enabled = false;

  constructor(context: WebGLRenderingContext | WebGL2RenderingContext) {
    if ('createQuery' in context && !context.isContextLost()) {
      this.gl = context;
      this.ext = context.getExtension('EXT_disjoint_timer_query_webgl2') ?? undefined;
    }
  }

  get supported() { return !!this.ext && !this.disposed; }
  get pending() { return this.count; }

  begin(sample: FrameSample): void {
    const gl = this.gl;
    if (!this.enabled || !this.supported || !gl || this.active ||
        this.count === this.slots.length || gl.isContextLost()) return;
    const slot = this.slots[(this.head + this.count) % this.slots.length];
    slot.query ??= gl.createQuery();
    if (!slot.query) return;
    slot.sample = sample;
    gl.beginQuery(this.ext!.TIME_ELAPSED_EXT, slot.query);
    this.active = true;
  }

  end(): void {
    if (!this.active) return;
    this.active = false;
    if (this.gl!.isContextLost()) return;
    this.gl!.endQuery(this.ext!.TIME_ELAPSED_EXT);
    this.count++;
  }

  poll(): number | null {
    const gl = this.gl;
    if (!this.enabled || !this.supported || !gl || this.active || gl.isContextLost()) return null;
    if (gl.getParameter(this.ext!.GPU_DISJOINT_EXT)) {
      this.reset();
      return null;
    }
    let latest: number | null = null;
    while (this.count) {
      const slot = this.slots[this.head];
      if (!gl.getQueryParameter(slot.query!, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(slot.query!, gl.QUERY_RESULT);
      if (Number.isFinite(ns) && ns > 0) latest = slot.sample!.gpuMs = ns / 1e6;
      slot.sample = null;
      this.head = (this.head + 1) % this.slots.length;
      this.count--;
    }
    return latest;
  }

  reset(): void {
    this.end();
    for (const slot of this.slots) {
      if (slot.query && this.gl && !this.gl.isContextLost()) this.gl.deleteQuery(slot.query);
      slot.query = slot.sample = null;
    }
    this.head = this.count = 0;
  }

  dispose(): void {
    this.reset();
    this.enabled = false;
    this.disposed = true;
  }
}

export interface DiagnosticsEnvInfo {
  version: string;
  userAgent: string;
  renderer: string;
  webviewMajor: string;
  canvasW: number;
  canvasH: number;
  dpr: number;
  samples: number;
  preset: string;
  entryCompat: boolean;
}

export interface DiagnosticsSample {
  nowMs: number;
  frameDeltaMs: number;
  cpuWorkMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  hapticsSent: number;
  hapticsDropped: number;
  nitroSuppressed: number;
  audioState: number; // 0=none, 1=suspended, 2=running, 3=interrupted, 4=closed
  stateCode: number;  // 0=MENU, 1=COUNTDOWN, 2=RACING, 3=PAUSED, 4=SLOWMO, 5=RESULTS
  raceSec: number;
}

const SAMPLE_CAPACITY = 300; // 30s @ 10Hz
const STRIDE = 14;           // 14 floats = 56B/sample -> 16.8 KB ring buffer
const MAX_EVENTS = 48;

/**
 * Lightweight, fixed-capacity offline telemetry ring buffer (<= 32 KiB total RAM, zero per-frame allocations).
 * Never calls gl.getParameter() or readPixels() during racing — hardware metadata is cached on init/restore.
 */
export class FrameDiagnostics {
  private readonly samples = new Float32Array(SAMPLE_CAPACITY * STRIDE);
  private sampleHead = 0;
  private sampleCount = 0;
  private lastSampleAt = 0;

  private readonly events: string[] = [];
  private env: DiagnosticsEnvInfo = {
    version: '2.5.8',
    userAgent: '',
    renderer: '',
    webviewMajor: '',
    canvasW: 0,
    canvasH: 0,
    dpr: 1,
    samples: 0,
    preset: 'unknown',
    entryCompat: false,
  };
  private trackId = '';
  private routeId = '';
  private carId = '';

  public setEnvironment(partial: Partial<DiagnosticsEnvInfo>): void {
    this.env = { ...this.env, ...partial };
  }

  public setSessionContext(trackId: string, routeId: string, carId: string): void {
    this.trackId = trackId;
    this.routeId = routeId;
    this.carId = carId;
  }

  public recordEvent(tag: string, detail = ''): void {
    const stamp = Math.round(typeof performance !== 'undefined' ? performance.now() : Date.now());
    const entry = detail ? `${stamp}ms:${tag}(${detail.slice(0, 64)})` : `${stamp}ms:${tag}`;
    if (this.events.length >= MAX_EVENTS) {
      this.events.shift();
    }
    this.events.push(entry);
  }

  /**
   * Throttled to 10Hz (every 100ms) to keep overhead negligible.
   */
  public recordSample(s: DiagnosticsSample): boolean {
    if (s.nowMs - this.lastSampleAt < 100 && this.sampleCount > 0) {
      return false;
    }
    this.lastSampleAt = s.nowMs;
    const base = this.sampleHead * STRIDE;
    this.samples[base] = s.nowMs;
    this.samples[base + 1] = s.frameDeltaMs;
    this.samples[base + 2] = s.cpuWorkMs;
    this.samples[base + 3] = s.drawCalls;
    this.samples[base + 4] = s.triangles;
    this.samples[base + 5] = s.geometries;
    this.samples[base + 6] = s.textures;
    this.samples[base + 7] = s.programs;
    this.samples[base + 8] = s.hapticsSent;
    this.samples[base + 9] = s.hapticsDropped;
    this.samples[base + 10] = s.nitroSuppressed;
    this.samples[base + 11] = s.audioState;
    this.samples[base + 12] = s.stateCode;
    this.samples[base + 13] = s.raceSec;

    this.sampleHead = (this.sampleHead + 1) % SAMPLE_CAPACITY;
    if (this.sampleCount < SAMPLE_CAPACITY) this.sampleCount++;
    return true;
  }

  public getSampleCount(): number {
    return this.sampleCount;
  }

  public buildSummaryText(): string {
    const deltas: number[] = [];
    const works: number[] = [];
    let maxDc = 0;
    let maxTris = 0;
    let lastGeo = 0;
    let lastTex = 0;
    let lastProg = 0;
    let lastHaptics = 0;
    let lastHapticsDrop = 0;
    let lastNitroSup = 0;
    let lastRaceSec = 0;

    for (let i = 0; i < this.sampleCount; i++) {
      const idx = ((this.sampleHead - this.sampleCount + i + SAMPLE_CAPACITY) % SAMPLE_CAPACITY) * STRIDE;
      const d = this.samples[idx + 1];
      const w = this.samples[idx + 2];
      if (d > 0 && d < 2000) deltas.push(d);
      if (w >= 0 && w < 2000) works.push(w);
      if (this.samples[idx + 3] > maxDc) maxDc = this.samples[idx + 3];
      if (this.samples[idx + 4] > maxTris) maxTris = this.samples[idx + 4];
      lastGeo = this.samples[idx + 5];
      lastTex = this.samples[idx + 6];
      lastProg = this.samples[idx + 7];
      lastHaptics = this.samples[idx + 8];
      lastHapticsDrop = this.samples[idx + 9];
      lastNitroSup = this.samples[idx + 10];
      lastRaceSec = this.samples[idx + 13];
    }

    const pct = (arr: number[], q: number): string => {
      if (!arr.length) return '-';
      arr.sort((a, b) => a - b);
      const pos = Math.min(arr.length - 1, Math.floor(arr.length * q));
      return arr[pos].toFixed(1);
    };

    const lines = [
      `NEON APEX Diag v${this.env.version} | Preset=${this.env.preset} entry=${this.env.entryCompat ? 1 : 0}`,
      `GPU=${this.env.renderer || 'unknown'} | WebView=${this.env.webviewMajor || '-'} | Canvas=${this.env.canvasW}x${this.env.canvasH}@${this.env.dpr.toFixed(2)} msaa=${this.env.samples}`,
      `Track=${this.trackId || '-'} (${this.routeId || '-'}) Car=${this.carId || '-'} t=${lastRaceSec.toFixed(1)}s`,
      `FrameMs P50/P95/P99=${pct(deltas, 0.5)}/${pct(deltas, 0.95)}/${pct(deltas, 0.99)} | CPU P50/P95=${pct(works, 0.5)}/${pct(works, 0.95)} (n=${this.sampleCount})`,
      `Render maxDC=${Math.round(maxDc)} maxTri=${Math.round(maxTris)} geo=${Math.round(lastGeo)} tex=${Math.round(lastTex)} prog=${Math.round(lastProg)}`,
      `Bridge haptics=${Math.round(lastHaptics)} dropped=${Math.round(lastHapticsDrop)} nitroSuppressed=${Math.round(lastNitroSup)}`,
      `Events(${this.events.length}): ${this.events.slice(-12).join('; ') || 'none'}`,
    ];
    return lines.join('\n');
  }
}

export const frameDiagnostics = new FrameDiagnostics();

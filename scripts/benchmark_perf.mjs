#!/usr/bin/env node
/**
 * NEON APEX Developer CLI Automated Performance & Visual Benchmark Runner
 * Zero external dependencies — talks directly to local hardware-accelerated Chrome via CDP.
 *
 * Usage:
 *   node scripts/benchmark_perf.mjs --label before --preset ultra --stageSec 6
 *   node scripts/benchmark_perf.mjs --label before-noshadow --preset ultra --shadows 0 --stageSec 6
 *   node scripts/benchmark_perf.mjs --label after --preset ultra --stageSec 6 --baseline releases/benchmarks/before/report.json
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

function parseArgs(argv) {
  const opts = {
    url: 'http://127.0.0.1:4173/',
    label: `run-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`,
    tracks: '',
    preset: 'ultra',
    shadows: '',
    stageSec: 6,
    width: 1280,
    height: 800,
    headful: false,
    baseline: '',
    timeoutSec: 180,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === '--url') opts.url = next();
    else if (k === '--label') opts.label = next();
    else if (k === '--tracks') opts.tracks = next();
    else if (k === '--preset') opts.preset = next();
    else if (k === '--shadows') opts.shadows = next();
    else if (k === '--stageSec') opts.stageSec = Number(next());
    else if (k === '--width') opts.width = Number(next());
    else if (k === '--height') opts.height = Number(next());
    else if (k === '--headful') opts.headful = true;
    else if (k === '--baseline') opts.baseline = next();
    else if (k === '--timeoutSec') opts.timeoutSec = Number(next());
  }
  return opts;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome/Edge executable. Set CHROME_PATH env var.');
}

/** Minimal RFC 6455 WebSocket client for CDP over localhost (zero npm deps). */
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = new URL(wsUrl);
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    this.events = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const port = Number(this.wsUrl.port) || 80;
      const host = this.wsUrl.hostname;
      const pathAndQuery = this.wsUrl.pathname + this.wsUrl.search;
      const sock = net.createConnection({ host, port });
      this.socket = sock;

      let upgraded = false;
      const onData = (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!upgraded) {
          const idx = this.buffer.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const header = this.buffer.subarray(0, idx).toString('utf8');
          if (!header.includes('101')) {
            reject(new Error(`CDP WebSocket upgrade failed: ${header.split('\r\n')[0]}`));
            sock.destroy();
            return;
          }
          upgraded = true;
          this.buffer = this.buffer.subarray(idx + 4);
          resolve();
        }
        this._drainFrames();
      };
      sock.on('data', onData);
      sock.on('error', (err) => {
        if (!upgraded) reject(err);
        for (const p of this.pending.values()) p.reject(err);
        this.pending.clear();
      });
      sock.on('close', () => {
        for (const p of this.pending.values()) p.reject(new Error('CDP socket closed'));
        this.pending.clear();
      });
      sock.on('connect', () => {
        sock.write(
          `GET ${pathAndQuery} HTTP/1.1\r\n` +
          `Host: ${host}:${port}\r\n` +
          `Upgrade: websocket\r\n` +
          `Connection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`
        );
      });
    });
  }

  _drainFrames() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskBytes = masked ? 4 : 0;
      if (this.buffer.length < offset + maskBytes + len) return;
      let payload = this.buffer.subarray(offset + maskBytes, offset + maskBytes + len);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
        payload = unmasked;
      }
      this.buffer = this.buffer.subarray(offset + maskBytes + len);

      if (opcode === 0x8) {
        this.socket.end();
        return;
      }
      if (opcode === 0x9) {
        this._sendRaw(0xA, payload); // Pong
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          if (msg.id && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) p.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
            else p.resolve(msg.result);
          } else if (msg.method) {
            const handlers = this.events.get(msg.method);
            if (handlers) for (const fn of handlers) fn(msg.params);
          }
        } catch {
          // Ignore malformed partial frames
        }
      }
    }
  }

  _sendRaw(opcode, payloadBuf) {
    const len = payloadBuf.length;
    const mask = crypto.randomBytes(4);
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i++) masked[i] = payloadBuf[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  send(method, params = {}) {
    const id = this.nextId++;
    const payload = Buffer.from(JSON.stringify({ id, method, params }), 'utf8');
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this._sendRaw(0x1, payload);
    });
  }

  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }

  close() {
    try { this.socket?.end(); } catch {}
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`Page eval error: ${res.exceptionDetails.text}`);
  }
  return res.result?.value;
}

function fmt(n, d = 1) {
  return typeof n === 'number' && Number.isFinite(n) ? n.toFixed(d) : 'N/A';
}

function fmtDelta(cur, base, unit = '', higherBetter = true) {
  if (typeof cur !== 'number' || typeof base !== 'number' || !Number.isFinite(cur) || !Number.isFinite(base)) {
    return '—';
  }
  const diff = cur - base;
  const pct = base !== 0 ? (diff / base) * 100 : 0;
  const sign = diff > 0 ? '+' : '';
  const good = higherBetter ? diff >= 0 : diff <= 0;
  const mark = Math.abs(pct) < 1.5 ? '≈' : good ? '✅' : '⚠️';
  return `${mark} ${sign}${diff.toFixed(1)}${unit} (${sign}${pct.toFixed(1)}%)`;
}

function buildMarkdown(label, report, baseline, shots) {
  const { hardware: hw, overall: m, verdict: v } = report;
  const lines = [];
  lines.push(`# NEON APEX Benchmark Report — \`${label}\``);
  lines.push('');
  lines.push(`- **GPU / Renderer**: \`${hw.renderer}\``);
  lines.push(`- **Resolution / DPR**: \`${hw.width}×${hw.height}\` (DPR \`${hw.dpr}\`)`);
  lines.push(`- **Quality Config**: Preset \`${hw.preset}\` · AA \`${hw.aa}\` · Bloom \`${hw.bloom}\` · Shadows \`${hw.shadows ? 'ON' : 'OFF'}\``);
  lines.push(`- **Grade / Verdict**: **${v.grade}** (Recommended: \`${v.recommendedPreset}\`, Bottleneck: \`${v.bottleneck}\`)`);
  lines.push('');
  lines.push('## Overall Summary');
  lines.push('');
  if (baseline) {
    const b = baseline.overall;
    lines.push('| Metric | Baseline | Current | Delta |');
    lines.push('| :--- | ---: | ---: | :--- |');
    lines.push(`| **Avg FPS** | ${fmt(b.avgFps)} | **${fmt(m.avgFps)}** | ${fmtDelta(m.avgFps, b.avgFps, ' fps', true)} |`);
    lines.push(`| **1% Low FPS** | ${fmt(b.onePercentLowFps)} | **${fmt(m.onePercentLowFps)}** | ${fmtDelta(m.onePercentLowFps, b.onePercentLowFps, ' fps', true)} |`);
    lines.push(`| **0.1% Low FPS** | ${fmt(b.pointOnePercentLowFps)} | **${fmt(m.pointOnePercentLowFps)}** | ${fmtDelta(m.pointOnePercentLowFps, b.pointOnePercentLowFps, ' fps', true)} |`);
    lines.push(`| **P95 Frame Time (ms)** | ${fmt(b.p95Ms, 2)} | **${fmt(m.p95Ms, 2)}** | ${fmtDelta(m.p95Ms, b.p95Ms, ' ms', false)} |`);
    lines.push(`| **P99 Frame Time (ms)** | ${fmt(b.p99Ms, 2)} | **${fmt(m.p99Ms, 2)}** | ${fmtDelta(m.p99Ms, b.p99Ms, ' ms', false)} |`);
    lines.push(`| **Avg GPU Time (ms)** | ${fmt(b.avgGpuMs, 2)} | **${fmt(m.avgGpuMs, 2)}** | ${fmtDelta(m.avgGpuMs, b.avgGpuMs, ' ms', false)} |`);
    lines.push(`| **Avg CPU Time (ms)** | ${fmt(b.avgCpuMs, 2)} | **${fmt(m.avgCpuMs, 2)}** | ${fmtDelta(m.avgCpuMs, b.avgCpuMs, ' ms', false)} |`);
    lines.push(`| **Jank (>33.3ms)** | ${b.jank33Count} | **${m.jank33Count}** | ${fmtDelta(m.jank33Count, b.jank33Count, '', false)} |`);
    lines.push(`| **Avg Draw Calls** | ${fmt(b.avgDrawCalls, 0)} | **${fmt(m.avgDrawCalls, 0)}** | ${fmtDelta(m.avgDrawCalls, b.avgDrawCalls, '', false)} |`);
    lines.push(`| **Avg Triangles** | ${Math.round(b.avgTriangles).toLocaleString()} | **${Math.round(m.avgTriangles).toLocaleString()}** | ${fmtDelta(m.avgTriangles, b.avgTriangles, '', false)} |`);
  } else {
    lines.push('| Metric | Value |');
    lines.push('| :--- | ---: |');
    lines.push(`| **Avg FPS** | **${fmt(m.avgFps)}** |`);
    lines.push(`| **1% Low FPS** | **${fmt(m.onePercentLowFps)}** (${fmt(1000 / Math.max(m.onePercentLowFps, 0.01), 2)} ms) |`);
    lines.push(`| **0.1% Low FPS** | **${fmt(m.pointOnePercentLowFps)}** |`);
    lines.push(`| **Min / Max FPS (100ms win)** | ${fmt(m.minFps)} / ${fmt(m.maxFps)} |`);
    lines.push(`| **P50 / P95 / P99 Frame (ms)** | ${fmt(m.p50Ms, 2)} / ${fmt(m.p95Ms, 2)} / ${fmt(m.p99Ms, 2)} |`);
    lines.push(`| **Avg / P95 GPU Time (ms)** | ${fmt(m.avgGpuMs, 2)} / ${fmt(m.p95GpuMs, 2)} |`);
    lines.push(`| **Avg / P95 CPU Time (ms)** | ${fmt(m.avgCpuMs, 2)} / ${fmt(m.p95CpuMs, 2)} |`);
    lines.push(`| **Jank (>33.3ms / >50ms)** | ${m.jank33Count} / ${m.jank50Count} (${fmt(m.stutterPct, 2)}%) |`);
    lines.push(`| **Avg / Max Draw Calls** | ${fmt(m.avgDrawCalls, 0)} / ${m.maxDrawCalls} |`);
    lines.push(`| **Avg / Max Triangles** | ${Math.round(m.avgTriangles).toLocaleString()} / ${m.maxTriangles.toLocaleString()} |`);
  }
  lines.push('');
  lines.push('## Per-Stage Breakdown');
  lines.push('');
  lines.push('| Stage / Track | Avg FPS | 1% Low | P95 (ms) | P99 (ms) | GPU (ms) | CPU (ms) | Jank | Draw Calls | Avg Triangles |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const s of report.stages) {
    lines.push(
      `| \`${s.trackId}\` | ${fmt(s.avgFps)} | ${fmt(s.onePercentLowFps)} | ${fmt(s.p95Ms, 2)} | ${fmt(s.p99Ms, 2)} | ${fmt(s.avgGpuMs, 2)} | ${fmt(s.avgCpuMs, 2)} | ${s.jank33Count} | ${fmt(s.avgDrawCalls, 0)} | ${Math.round(s.avgTriangles).toLocaleString()} |`
    );
  }
  if (baseline) {
    lines.push('');
    lines.push('### Per-Stage Delta vs Baseline');
    lines.push('');
    lines.push('| Track | Avg FPS Delta | 1% Low Delta | GPU ms Delta | Triangles Delta |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const s of report.stages) {
      const bs = baseline.stages.find((x) => x.trackId === s.trackId);
      if (!bs) continue;
      lines.push(
        `| \`${s.trackId}\` | ${fmtDelta(s.avgFps, bs.avgFps, ' fps', true)} | ${fmtDelta(s.onePercentLowFps, bs.onePercentLowFps, ' fps', true)} | ${fmtDelta(s.avgGpuMs, bs.avgGpuMs, ' ms', false)} | ${fmtDelta(s.avgTriangles, bs.avgTriangles, '', false)} |`
      );
    }
  }
  if (shots.length) {
    lines.push('');
    lines.push('## Captured Golden Frames');
    for (const file of shots) lines.push(`- \`${file}\``);
  }
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve('releases', 'benchmarks', opts.label);
  fs.mkdirSync(outDir, { recursive: true });
  const baseline = opts.baseline ? JSON.parse(fs.readFileSync(path.resolve(opts.baseline), 'utf8')) : null;

  const chromePath = findChrome();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-apex-bench-'));
  const chromeArgs = [
    `--user-data-dir=${userDataDir}`,
    '--remote-debugging-port=0',
    `--window-size=${opts.width},${opts.height}`,
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required',
  ];
  if (!opts.headful) chromeArgs.push('--headless=new');
  chromeArgs.push('about:blank');

  const proc = spawn(chromePath, chromeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  const wsPort = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for Chrome DevTools port.\n${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}):\n${stderr}`));
    });
  });

  let cdp = null;
  const pageErrors = [];
  const shots = [];
  try {
    const targets = await (await fetch(`http://127.0.0.1:${wsPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('No page target found in Chrome CDP');

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    cdp.on('Runtime.exceptionThrown', (e) => {
      pageErrors.push(e.exceptionDetails?.text || 'Runtime exception');
    });
    cdp.on('Runtime.consoleAPICalled', (e) => {
      if (e.type === 'error') {
        const msg = (e.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        if (msg) pageErrors.push(msg);
      }
    });

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('neon_apex_privacy_consent_v1', 'accepted');
        localStorage.setItem('neon_apex_lang', 'zh');
      `,
    });

    const url = new URL(opts.url);
    url.searchParams.set('benchmark', '1');
    url.searchParams.set('benchAuto', '1');
    url.searchParams.set('benchCapture', '1');
    url.searchParams.set('stageSec', String(opts.stageSec));
    if (opts.preset) url.searchParams.set('preset', opts.preset);
    if (opts.tracks) url.searchParams.set('tracks', opts.tracks);
    if (opts.shadows === '0' || opts.shadows === '1') url.searchParams.set('shadows', opts.shadows);

    console.log(`[benchmark] Navigating to ${url.toString()}`);
    await cdp.send('Page.navigate', { url: url.toString() });

    const deadline = Date.now() + opts.timeoutSec * 1000;
    const capturedStages = new Set();
    let finalReport = null;

    while (Date.now() < deadline) {
      const status = await evalJs(cdp, 'window.__NEON_APEX_BENCHMARK__ || null');
      if (status) {
        if (status.state === 'error') {
          throw new Error(`Benchmark error: ${status.error}`);
        }
        if (status.state === 'aborted') {
          throw new Error('Benchmark was aborted unexpectedly');
        }
        if (status.captureReady && !capturedStages.has(status.currentStage)) {
          const shotName = `stage-${status.currentStage}.png`;
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(path.join(outDir, shotName), Buffer.from(data, 'base64'));
          shots.push(shotName);
          capturedStages.add(status.currentStage);
          await evalJs(cdp, 'if (window.__NEON_APEX_BENCHMARK__) window.__NEON_APEX_BENCHMARK__.captureReady = false;');
          console.log(`[benchmark] Captured golden frame: ${shotName}`);
        }
        if (status.state === 'complete' && status.report) {
          finalReport = status.report;
          break;
        }
      }
      await sleep(120);
    }

    if (!finalReport) throw new Error(`Benchmark timed out after ${opts.timeoutSec}s`);
    await sleep(400);
    const { data: sumPng } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outDir, 'summary.png'), Buffer.from(sumPng, 'base64'));
    shots.push('summary.png');

    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(finalReport, null, 2));
    const md = buildMarkdown(opts.label, finalReport, baseline, shots);
    fs.writeFileSync(path.join(outDir, 'report.md'), md);

    console.log('\n' + md);
    if (pageErrors.length) {
      console.warn(`[benchmark] Page console errors (${pageErrors.length}):`, pageErrors.slice(0, 5));
    }
    console.log(`[benchmark] Saved report & screenshots to ${outDir}`);
  } finally {
    cdp?.close();
    try { proc.kill(); } catch {}
    await sleep(250);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('[benchmark] FAILED:', err);
  process.exit(1);
});

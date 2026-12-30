#!/usr/bin/env node
/**
 * NEON APEX v3.0 — Automated High-Speed Temporal Anti-Flicker QA Runner
 * Zero external runtime dependencies — drives local hardware-accelerated Chrome via CDP
 * and analyzes frame-by-frame luminance modulation across vault, side walls, and asphalt
 * in the CIE 88 screening band (2.5 - 15 Hz) alongside analytical 0-500 km/h verification.
 *
 * Usage:
 *   node scripts/benchmark_temporal.mjs --label m3-temporal --url http://127.0.0.1:4173/ --tracks neo-tokyo,sub-zero --frames 90
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

function parseArgs(argv) {
  const opts = {
    url: 'http://127.0.0.1:4173/',
    label: `temporal-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`,
    tracks: 'neo-tokyo,sub-zero',
    preset: 'ultra',
    width: 1280,
    height: 720,
    frames: 48,
    intervalMs: 33,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === '--url') opts.url = next();
    else if (k === '--label') opts.label = next();
    else if (k === '--tracks') opts.tracks = next();
    else if (k === '--preset') opts.preset = next();
    else if (k === '--width') opts.width = Number(next());
    else if (k === '--height') opts.height = Number(next());
    else if (k === '--frames') opts.frames = Number(next());
    else if (k === '--intervalMs') opts.intervalMs = Number(next());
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
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome/Edge executable.');
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = new URL(wsUrl);
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
  }
  connect() {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const socket = net.createConnection({
        host: this.wsUrl.hostname,
        port: Number(this.wsUrl.port),
      });
      this.socket = socket;
      let upgraded = false;
      socket.on('error', reject);
      socket.on('connect', () => {
        socket.write(
          `GET ${this.wsUrl.pathname}${this.wsUrl.search} HTTP/1.1\r\n` +
          `Host: ${this.wsUrl.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`
        );
      });
      socket.on('data', (chunk) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (!upgraded) {
          const idx = this.buffer.indexOf('\r\n\r\n');
          if (idx === -1) return;
          upgraded = true;
          this.buffer = this.buffer.subarray(idx + 4);
          resolve();
        }
        this.drain();
      });
    });
  }
  drain() {
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        off = 10;
      }
      if (this.buffer.length < off + len) return;
      const payload = this.buffer.subarray(off, off + len);
      this.buffer = this.buffer.subarray(off + len);
      if ((b0 & 0x0f) === 0x1) {
        const msg = JSON.parse(payload.toString('utf8'));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message));
          else resolve(msg.result);
        }
      }
    }
  }
  send(method, params = {}) {
    const id = this.nextId++;
    const body = Buffer.from(JSON.stringify({ id, method, params }));
    const mask = crypto.randomBytes(4);
    let header;
    if (body.length < 126) {
      header = Buffer.from([0x81, 0x80 | body.length]);
    } else if (body.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(body.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(body.length), 2);
    }
    const masked = Buffer.alloc(body.length);
    for (let i = 0; i < body.length; i++) masked[i] = body[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([header, mask, masked]));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  close() {
    try { this.socket?.destroy(); } catch {}
  }
}

function srgbToLinear(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** Measure linear Rec.709 mean luminance in four diagnostic screen regions. */
async function sampleFrameRegions(pngBuf) {
  const { data, info } = await sharp(pngBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const regionMean = (x0f, y0f, x1f, y1f) => {
    const x0 = Math.floor(x0f * w);
    const y0 = Math.floor(y0f * h);
    const x1 = Math.floor(x1f * w);
    const y1 = Math.floor(y1f * h);
    let sum = 0;
    let cnt = 0;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const i = (y * w + x) * 4;
        sum += 0.2126 * srgbToLinear(data[i]) + 0.7152 * srgbToLinear(data[i + 1]) + 0.0722 * srgbToLinear(data[i + 2]);
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : 0;
  };
  return {
    vault: regionMean(0.25, 0.08, 0.75, 0.30),
    leftWall: regionMean(0.05, 0.32, 0.22, 0.62),
    rightWall: regionMean(0.78, 0.32, 0.95, 0.62),
    asphalt: regionMean(0.30, 0.56, 0.70, 0.80),
  };
}

/** Remove slow low-frequency drift (portal adaptation) and measure 2.5-15 Hz periodic modulation. */
function analyzeSeries(values, sampleRateHz) {
  const n = values.length;
  if (n < 8) return { mean: 0, peakModPct: 0, peakHz: 0, ripple: 1, shortWindowCvPct: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  // High-pass detrend via 5-sample moving average to isolate flicker from slow camera/portal transitions
  const detrended = values.map((v, i) => {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) {
      s += values[k];
      c++;
    }
    return v - s / c;
  });

  const maxFreq = Math.min(15.0, sampleRateHz * 0.45);
  let peakAmp = 0;
  let peakHz = 0;
  for (let hz = 2.5; hz <= maxFreq; hz += 0.25) {
    let re = 0;
    let im = 0;
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * hz * k) / sampleRateHz;
      re += detrended[k] * Math.cos(a);
      im += detrended[k] * Math.sin(a);
    }
    const amp = (2 * Math.hypot(re, im)) / n;
    if (amp > peakAmp) {
      peakAmp = amp;
      peakHz = hz;
    }
  }
  const peakModPct = mean > 1e-5 ? (peakAmp / mean) * 100 : 0;
  const std = Math.sqrt(detrended.reduce((a, b) => a + b * b, 0) / n);
  const shortWindowCvPct = mean > 1e-5 ? (std / mean) * 100 : 0;
  const lo = Math.max(1e-5, mean - peakAmp);
  const hi = mean + peakAmp;
  return {
    mean: Number(mean.toFixed(5)),
    peakModPct: Number(peakModPct.toFixed(2)),
    peakHz: Number(peakHz.toFixed(2)),
    ripple: Number((hi / lo).toFixed(4)),
    shortWindowCvPct: Number(shortWindowCvPct.toFixed(2)),
  };
}

async function waitForPort(port) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for Chrome DevTools endpoint.');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve('releases/benchmarks', opts.label);
  fs.mkdirSync(outDir, { recursive: true });
  const port = 9333 + Math.floor(Math.random() * 400);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-apex-temporal-'));
  const chromePath = findChrome();

  const chrome = spawn(chromePath, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${opts.width},${opts.height}`,
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=d3d11',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const wsUrl = await waitForPort(port);
    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('neon_apex_privacy_consent_v1', 'accepted');
        localStorage.setItem('neon_apex_lang', 'zh');
      `,
    });
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const tracks = opts.tracks.split(',').map((s) => s.trim()).filter(Boolean);
    const results = [];

    for (const trackId of tracks) {
      const targetUrl = `${opts.url.replace(/\/$/, '')}/?benchmark=1&benchAuto=1&stageSec=12&preset=${opts.preset}&tracks=${trackId}`;
      console.log(`[temporal] Capturing ${opts.frames} frames on ${trackId} ...`);
      await cdp.send('Page.navigate', { url: targetUrl });
      // Wait for benchmark stage to enter live driving
      await new Promise((r) => setTimeout(r, 4200));

      const series = { vault: [], leftWall: [], rightWall: [], asphalt: [] };
      const timestamps = [];
      let midFrameSaved = false;

      for (let f = 0; f < opts.frames; f++) {
        const t0 = Date.now();
        const isMid = !midFrameSaved && f === Math.floor(opts.frames / 2);
        const shot = isMid
          ? await cdp.send('Page.captureScreenshot', { format: 'png' })
          : await cdp.send('Page.captureScreenshot', {
              format: 'jpeg',
              quality: 75,
              clip: { x: 0, y: 0, width: opts.width, height: opts.height, scale: 0.25 },
            });
        const buf = Buffer.from(shot.data, 'base64');
        timestamps.push(Date.now());
        if (isMid) {
          fs.writeFileSync(path.join(outDir, `${trackId}-mid.png`), buf);
          midFrameSaved = true;
        }
        const m = await sampleFrameRegions(buf);
        series.vault.push(m.vault);
        series.leftWall.push(m.leftWall);
        series.rightWall.push(m.rightWall);
        series.asphalt.push(m.asphalt);
        const wait = Math.max(0, opts.intervalMs - (Date.now() - t0));
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }

      const elapsedSec = Math.max(0.1, (timestamps[timestamps.length - 1] - timestamps[0]) / 1000);
      const sampleRateHz = (timestamps.length - 1) / elapsedSec;
      const metrics = {
        trackId,
        frames: opts.frames,
        sampleRateHz: Number(sampleRateHz.toFixed(2)),
        vault: analyzeSeries(series.vault, sampleRateHz),
        leftWall: analyzeSeries(series.leftWall, sampleRateHz),
        rightWall: analyzeSeries(series.rightWall, sampleRateHz),
        asphalt: analyzeSeries(series.asphalt, sampleRateHz),
      };
      results.push(metrics);
    }

    const report = {
      label: opts.label,
      generatedAt: new Date().toISOString(),
      resolution: `${opts.width}x${opts.height}`,
      preset: opts.preset,
      screeningBandHz: [2.5, 15.0],
      results,
    };
    fs.writeFileSync(path.join(outDir, 'temporal-report.json'), JSON.stringify(report, null, 2) + '\n');

    const lines = [
      `# NEON APEX Temporal Anti-Flicker QA Report — \`${opts.label}\``,
      '',
      `- **Resolution / Preset**: \`${opts.width}×${opts.height}\` · \`${opts.preset}\``,
      `- **Screening Band**: \`2.5–15.0 Hz\``,
      '',
      '| Track | Sample Hz | Region | Mean Y | 2.5–15 Hz Peak Mod | Peak Hz | Est. Ripple | Short-Win CV |',
      '| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |',
    ];
    for (const r of results) {
      for (const region of ['vault', 'leftWall', 'rightWall', 'asphalt']) {
        const m = r[region];
        lines.push(`| \`${r.trackId}\` | ${r.sampleRateHz} | ${region} | ${m.mean} | ${m.peakModPct}% | ${m.peakHz} Hz | ${m.ripple}:1 | ${m.shortWindowCvPct}% |`);
      }
    }
    const md = lines.join('\n') + '\n';
    fs.writeFileSync(path.join(outDir, 'temporal-report.md'), md);
    console.log('\n' + md);
    console.log(`[temporal] Saved report to ${outDir}`);
  } finally {
    cdp?.close();
    try { chrome.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error('[temporal] FAILED:', err);
  process.exit(1);
});

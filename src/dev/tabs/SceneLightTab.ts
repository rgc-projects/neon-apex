import { TRACK_CONFIGS } from '../../config/tracks';
import { i18n } from '../../i18n/i18n';
import { BloomMode, QualityPreset, settingsManager } from '../../settings/SettingsManager';
import { lt } from '../LabI18n';
import { DevHostContext } from '../LabTypes';

interface LightMoodPreset {
  id: 'cyber' | 'sunset' | 'noon' | 'aurora' | 'rain' | 'studio';
  exposure: number;
  env: number;
  key: number;
  hemi: number;
  keyColor: number;
  hemiColor: number;
}

const LIGHT_MOODS: readonly LightMoodPreset[] = [
  { id: 'cyber', exposure: 1.24, env: 1.0, key: 2.05, hemi: 1.48, keyColor: 0xffe0bc, hemiColor: 0xa4c6ee },
  { id: 'sunset', exposure: 1.2, env: 1.1, key: 2.45, hemi: 1.55, keyColor: 0xffa85c, hemiColor: 0xffd2a6 },
  { id: 'noon', exposure: 1.14, env: 1.05, key: 2.8, hemi: 1.75, keyColor: 0xfff5db, hemiColor: 0x9bd2ff },
  { id: 'aurora', exposure: 1.28, env: 1.15, key: 2.1, hemi: 1.62, keyColor: 0xbef2ff, hemiColor: 0x67e8f9 },
  { id: 'rain', exposure: 1.32, env: 1.75, key: 1.55, hemi: 1.18, keyColor: 0x93c5fd, hemiColor: 0x38bdf8 },
  { id: 'studio', exposure: 1.18, env: 1.45, key: 2.6, hemi: 1.85, keyColor: 0xffffff, hemiColor: 0xe2e8f0 },
];

/**
 * Track Theme Switcher + Interactive Clickable 2D Minimap Teleporter + 6 Mood Presets +
 * Mobile No-Bloom Simulator & Real-Time Lighting Inspector.
 */
export class SceneLightTab {
  public trackT = 0.0;
  private tempPreset: QualityPreset = settingsManager.settings.graphics.qualityPreset;
  private tempBloom: BloomMode = settingsManager.settings.graphics.bloom;
  private exposure = 1.24;
  private envIntensity = 1.0;
  private keyIntensity = 2.05;
  private hemiIntensity = 1.48;
  private dirtyGraphics = false;
  private dirtyLights = false;
  private minimapPoints: { x: number; y: number; t: number }[] = [];

  public mood = '';
  constructor(private readonly host: DevHostContext, private readonly redraw: () => void, private readonly changeTrack: (index: number) => void) {
    this.syncFromCurrentScene();
  }

  public syncFromCurrentScene(): void {
    this.tempPreset = this.host.getGraphics().qualityPreset;
    this.tempBloom = this.host.getGraphics().bloom;
    this.exposure = this.host.renderer.toneMappingExposure;
    this.envIntensity = this.host.scene.environmentIntensity;
    this.keyIntensity = this.host.dirKeyLight.intensity;
    this.hemiIntensity = this.host.hemiLight.intensity;
  }

  public isNoBloomSimActive(): boolean {
    return this.tempBloom === 'off';
  }

  public toggleNoBloomSim(): boolean {
    const preferred = settingsManager.settings.graphics.bloom;
    this.applyGraphicsOverride(this.tempPreset, this.tempBloom === 'off'
      ? (preferred === 'off' ? 'soft' : preferred) : 'off');
    return this.tempBloom === 'off';
  }

  private applyGraphicsOverride(preset: QualityPreset, bloom: BloomMode): void {
    this.tempPreset = preset;
    this.tempBloom = bloom;
    this.dirtyGraphics = true;
    const base = { ...settingsManager.settings.graphics };
    base.qualityPreset = preset;
    base.bloom = bloom;
    base.antiAliasing = preset === 'low' ? 'off' : preset === 'ultra' ? 'msaa4_smaa' : 'smaa';
    base.particles = preset === 'low' ? 'low' : preset === 'medium' ? 'medium' : 'high';
    this.host.applyTempGraphics(base);
    this.host.renderer.toneMappingExposure = this.exposure;
  }

  private drawMinimap(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d');
    const spline = this.host.getSpline();
    if (!ctx || !spline) return;
    const W = canvas.width;
    const H = canvas.height;
    const pad = 26;

    ctx.fillStyle = '#050914';
    ctx.fillRect(0, 0, W, H);

    const { points } = spline.getMinimapOutline(8);
    this.minimapPoints = points.map((p, idx) => ({
      x: pad + p.x * (W - pad * 2),
      y: pad + p.y * (H - pad * 2),
      t: idx / Math.max(1, points.length),
    }));

    if (this.minimapPoints.length > 2) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
      ctx.lineWidth = 10;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      this.minimapPoints.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Current teleport dot
      const idx = Math.min(
        this.minimapPoints.length - 1,
        Math.floor(this.trackT * this.minimapPoints.length)
      );
      const cur = this.minimapPoints[idx];
      ctx.fillStyle = '#f43f5e';
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Telemetry readout at current spline t
    const f = spline.getFrameAtDistance(this.trackT * spline.totalLength + 16);
    const bankDeg = Math.round(Math.abs((Math.atan2(f.right.y, Math.hypot(f.right.x, f.right.z)) * 180) / Math.PI));
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 18px ui-monospace, Consolas, monospace';
    ctx.fillText(
      `t=${Math.round(this.trackT * 100)}% · Y=${f.pos.y.toFixed(1)}m · ${lt('bank')}=${bankDeg}° · W=${spline.config.roadWidth}m`,
      14,
      H - 10
    );
  }

  public render(container: HTMLElement): void {
    const activeTrack = this.host.getSelectedTrackIndex();
    container.innerHTML = '';

    // 1. 11 Track Themes Switcher
    const secTr = this.makeSection(lt('secTrackSwitch'));
    const trGrid = document.createElement('div');
    trGrid.className = 'dlab-grid-2';
    TRACK_CONFIGS.forEach((tr, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${idx === activeTrack ? 'active' : ''}`;
      b.textContent = i18n.isZh ? tr.nameZh : tr.name;
      b.addEventListener('click', () => {
        this.trackT = 0;
        this.changeTrack(idx);
        this.mood = '';
        this.syncFromCurrentScene();
        this.redraw();
      });
      trGrid.appendChild(b);
    });
    secTr.appendChild(trGrid);
    container.appendChild(secTr);

    // 2. Clickable 2D Minimap Teleporter!
    const secTp = this.makeSection(lt('secMinimapTp'));
    const mapCanvas = document.createElement('canvas');
    mapCanvas.className = 'dlab-chart-canvas';
    mapCanvas.style.cursor = 'crosshair';
    mapCanvas.width = 660;
    mapCanvas.height = 240;
    this.drawMinimap(mapCanvas);

    mapCanvas.addEventListener('click', (ev) => {
      if (this.minimapPoints.length === 0) return;
      const rect = mapCanvas.getBoundingClientRect();
      const mx = ((ev.clientX - rect.left) / rect.width) * mapCanvas.width;
      const my = ((ev.clientY - rect.top) / rect.height) * mapCanvas.height;
      let bestT = this.trackT;
      let bestD = Infinity;
      for (const p of this.minimapPoints) {
        const d = (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my);
        if (d < bestD) {
          bestD = d;
          bestT = p.t;
        }
      }
      this.trackT = bestT;
      this.host.teleportShowcaseT(bestT);
      this.redraw();
    });
    secTp.appendChild(mapCanvas);

    const spline = this.host.getSpline();
    const totalKm = spline ? (spline.totalLength / 1000).toFixed(2) : '0.00';
    secTp.appendChild(
      this.makeSlider(
        lt('lblTrackT'),
        this.trackT, 0,
        0,
        0.99,
        0.01,
        (v) => {
          this.trackT = v;
          this.host.teleportShowcaseT(v);
          this.drawMinimap(mapCanvas);
        },
        (v) => `${Math.round(v * 100)}% (${(Number(totalKm) * v).toFixed(2)}km)`
      )
    );
    container.appendChild(secTp);

    // 3. 6 One-Click Lighting & Mood Presets
    const secMood = this.makeSection(lt('secLightPresets'));
    const moodGrid = document.createElement('div');
    moodGrid.className = 'dlab-grid-3';
    for (const m of LIGHT_MOODS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dlab-btn';
      b.textContent = lt(m.id);
      b.addEventListener('click', () => {
        this.dirtyLights = true;
        this.mood = m.id;
        this.exposure = m.exposure;
        this.envIntensity = m.env;
        this.keyIntensity = m.key;
        this.hemiIntensity = m.hemi;
        this.host.renderer.toneMappingExposure = m.exposure;
        this.host.scene.environmentIntensity = m.env;
        this.host.dirKeyLight.intensity = m.key;
        this.host.dirKeyLight.color.setHex(m.keyColor);
        this.host.hemiLight.intensity = m.hemi;
        this.host.hemiLight.color.setHex(m.hemiColor);
        this.redraw();
      });
      moodGrid.appendChild(b);
    }
    secMood.appendChild(moodGrid);
    container.appendChild(secMood);

    // 4. Quality, Bloom OFF & Sliders
    const secLit = this.makeSection(lt('secQualityLight'));
    const qRow = document.createElement('div');
    qRow.className = 'dlab-grid-4';
    const presets: [QualityPreset, string, BloomMode][] = [
      ['low', lt('qualityLow'), 'off'],
      ['medium', lt('qualityMed'), 'off'],
      ['high', lt('qualityHigh'), 'soft'],
      ['ultra', lt('qualityUltra'), 'cinematic'],
    ];
    for (const [p, label, defBloom] of presets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${this.tempPreset === p ? 'active' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.applyGraphicsOverride(p, defBloom);
        this.redraw();
      });
      qRow.appendChild(b);
    }
    secLit.appendChild(qRow);

    const bRow = document.createElement('div');
    bRow.className = 'dlab-grid-3';
    const blooms: [BloomMode, string][] = [
      ['off', lt('bloomOff')],
      ['soft', lt('bloomSoft')],
      ['cinematic', lt('bloomCine')],
    ];
    for (const [bm, label] of blooms) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${this.tempBloom === bm ? 'active' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.applyGraphicsOverride(this.tempPreset, bm);
        this.redraw();
      });
      bRow.appendChild(b);
    }
    secLit.appendChild(bRow);

    secLit.appendChild(
      this.makeSlider(lt('lblExposure'), this.exposure, 1.24, 0.6, 1.8, 0.02, (v) => {
        this.exposure = v;
        this.dirtyLights = true;
        this.host.renderer.toneMappingExposure = v;
      }, (v) => v.toFixed(2))
    );
    secLit.appendChild(
      this.makeSlider(lt('lblEnvIntensity'), this.envIntensity, 1, 0.2, 2.2, 0.05, (v) => {
        this.envIntensity = v;
        this.dirtyLights = true;
        this.host.scene.environmentIntensity = v;
      }, (v) => v.toFixed(2))
    );
    secLit.appendChild(
      this.makeSlider(lt('lblKeyLight'), this.keyIntensity, 2.05, 0.4, 3.6, 0.05, (v) => {
        this.keyIntensity = v;
        this.dirtyLights = true;
        this.host.dirKeyLight.intensity = v;
      }, (v) => v.toFixed(2))
    );
    secLit.appendChild(
      this.makeSlider(lt('lblHemiLight'), this.hemiIntensity, 1.48, 0.4, 2.6, 0.05, (v) => {
        this.hemiIntensity = v;
        this.dirtyLights = true;
        this.host.hemiLight.intensity = v;
      }, (v) => v.toFixed(2))
    );

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'dlab-btn';
    restoreBtn.textContent = lt('btnRestoreScene');
    restoreBtn.addEventListener('click', () => {
      this.restoreDefaults();
      this.redraw();
    });
    secLit.appendChild(restoreBtn);
    container.appendChild(secLit);
  }

  public restoreDefaults(): void {
    if (this.dirtyGraphics) {
      this.host.restoreGraphics();
      this.dirtyGraphics = false;
    }
    if (this.dirtyLights) {
      this.host.renderer.toneMappingExposure = this.host.getBaseExposure();
      this.host.scene.environmentIntensity = 1.0;
      this.changeTrack(this.host.getSelectedTrackIndex());
      this.dirtyLights = false;
    }
    if (this.trackT !== 0) {
      this.trackT = 0;
      this.host.teleportShowcaseT(0);
    }
    this.syncFromCurrentScene();
  }

  private makeSection(title: string): HTMLElement {
    const sec = document.createElement('section');
    sec.className = 'dlab-sec';
    const h = document.createElement('div');
    h.className = 'dlab-sec-title';
    h.textContent = title;
    sec.appendChild(h);
    return sec;
  }

  private makeSlider(
    label: string,
    val: number,
    defaultValue: number,
    min: number,
    max: number,
    step: number,
    onChange: (v: number) => void,
    fmt: (v: number) => string
  ): HTMLElement {
    const row = document.createElement('label');
    row.className = 'dlab-slider';
    const l = document.createElement('span');
    l.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.dataset.default = String(defaultValue);
    inp.min = String(min);
    inp.max = String(max);
    inp.dataset.step = String(step);
    inp.step = String(step / 5);
    inp.value = String(val);
    const v = document.createElement('b');
    v.textContent = fmt(val);
    inp.addEventListener('input', () => {
      const n = Number(inp.value);
      v.textContent = fmt(n);
      onChange(n);
    });
    row.append(l, inp, v);
    return row;
  }

  public dispose(): void {
    this.trackT = 0;
    this.dirtyGraphics = this.dirtyLights = false;
    this.mood = '';
  }
}

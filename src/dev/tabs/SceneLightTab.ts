import { TRACK_CONFIGS } from '../../config/tracks';
import { i18n } from '../../i18n/i18n';
import { BloomMode, QualityPreset, settingsManager } from '../../settings/SettingsManager';
import { evaluateTunnelEnvelopeAtDistance, getTunnelZonesInMeters } from '../../render/lighting/TunnelLighting';
import { resolveLightingRegime } from '../../render/lighting/PhotometryResolver';
import type { FreeFlyCamera } from '../FreeFlyCamera';
import { inspectorMap, nearestTrackT, wrapTrackT } from '../TrackMap';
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
  public mood = '';
  public parity = true;
  public defaults: ReturnType<SceneLightTab['captureDefaults']>;

  constructor(
    private readonly host: DevHostContext,
    private readonly redraw: () => void,
    private readonly inspect: () => void,
    private readonly drive: (startT: number) => void,
    public readonly flight: FreeFlyCamera,
    private readonly toggleFlight: () => void,
  ) {
    this.defaults = this.captureDefaults();
    this.syncFromCurrentScene();
  }

  public captureDefaults() {
    const h = this.host;
    return {
      graphics: h.getGraphics(), exposure: h.renderer.toneMappingExposure,
      environment: h.scene.environmentIntensity,
      key: h.dirKeyLight.intensity, keyColor: h.dirKeyLight.color.clone(),
      hemi: h.hemiLight.intensity, hemiColor: h.hemiLight.color.clone(),
    };
  }

  public syncFromCurrentScene(): void {
    this.tempPreset = this.host.getGraphics().qualityPreset;
    this.tempBloom = this.host.getGraphics().bloom;
    this.exposure = this.host.renderer.toneMappingExposure;
    this.envIntensity = this.host.scene.environmentIntensity;
    this.keyIntensity = this.host.dirKeyLight.intensity;
    this.hemiIntensity = this.host.hemiLight.intensity;
    if (this.mood && !LIGHT_MOODS.some(m => m.id === this.mood && m.exposure === this.exposure &&
        m.hemi === this.hemiIntensity && m.key === this.keyIntensity && m.env === this.envIntensity)) this.mood = '';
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
    const base = { ...this.defaults.graphics };
    base.qualityPreset = preset;
    base.bloom = bloom;
    base.antiAliasing = preset === 'low' ? 'off' : preset === 'ultra' ? 'msaa4_smaa' : 'smaa';
    base.particles = preset === 'low' ? 'low' : preset === 'medium' ? 'medium' : 'high';
    this.host.applyTempGraphics(base);
    this.host.renderer.toneMappingExposure = this.exposure;
  }

  private renderInspector(container: HTMLElement): void {
    const spline = this.host.getSpline();
    if (!spline) return;
    const sec = this.makeSection(lt('secMinimapTp'));
    const row = (className: string) => {
      const el = document.createElement('div');
      el.className = className;
      sec.appendChild(el);
      return el;
    };
    const button = (parent: HTMLElement, text: string, action: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dlab-btn';
      b.textContent = text;
      b.onclick = action;
      parent.appendChild(b);
      return b;
    };

    const actions = row('dlab-grid-2');
    const parity = button(actions, lt('raceParity'), () => {
      this.parity = !this.host.showroomStage.labRaceRenderParity;
      this.inspect();
      this.redraw();
    });
    parity.id = 'dlab-parity';
    parity.classList.toggle('active', !!this.host.showroomStage.labRaceRenderParity);
    button(actions, (this.flight.active ? lt('flyHome') : lt('fly')) + ' · F8', this.toggleFlight);
    if (this.flight.active) {
      button(sec, lt('flyCar'), () => {
        const { x, z } = this.host.cameraController.camera.position;
        seek(nearestTrackT(spline, x, z));
      });
      const hint = row('dlab-track-readout');
      hint.textContent = lt('flyHint') + ' · ';
      const speed = document.createElement('b');
      speed.id = 'dlab-fly-speed';
      speed.textContent = Math.round(this.flight.baseSpeed) + ' m/s';
      hint.appendChild(speed);
    }
    button(sec, lt('dropDrive'), () => {
      this.inspect();
      this.drive(this.trackT);
    }).classList.add('primary-cta');

    const canvas = document.createElement('canvas');
    canvas.className = 'dlab-chart-canvas dlab-track-map';
    canvas.width = 660;
    canvas.height = 300;
    sec.appendChild(canvas);
    const marks = row('dlab-bookmarks');
    const mark = (name: string, t: number) => {
      button(marks, name + ' ' + Number((t * 100).toFixed(2)) + '%', () => seek(t));
    };
    mark(lt('mapStart'), 0);
    spline.config.tunnelZones.forEach(({ tStart, tEnd }, i) => {
      mark(lt('tunnelIn') + (i + 1), tStart);
      mark(lt('tunnelMid') + (i + 1), (tStart + tEnd) / 2);
      mark(lt('tunnelOut') + (i + 1), tEnd);
    });
    spline.config.jumpRamps.forEach((r, i) => mark(lt('ramp') + (i + 1), r.tStart));
    spline.config.boostPads.forEach((p, i) => mark(lt('pad') + (i + 1), p.t));

    const readout = row('dlab-track-readout');
    const fmt = (v: number) => (v * 100).toFixed(3) + '%';
    const slider = this.makeSlider(lt('lblTrackT'), this.trackT, 0, 0, 1, 0.00001, v => seek(v), fmt);
    const input = slider.querySelector('input')!;
    sec.appendChild(slider);
    const nudges = row('dlab-grid-3');
    for (const m of [-500, -100, -10, 10, 100, 500]) {
      button(nudges, (m > 0 ? '+' : '') + m + 'm', () => seek(wrapTrackT(this.trackT + m / spline.totalLength)));
    }

    const zones = getTunnelZonesInMeters(spline);
    const regime = resolveLightingRegime(spline.config.theme);
    const draw = inspectorMap(spline, canvas, t => seek(t));
    const refresh = () => {
      const s = this.trackT * spline.totalLength;
      const f = spline.getFrameAtDistance(s);
      const bank = f.bank * 180 / Math.PI;
      const { presence } = evaluateTunnelEnvelopeAtDistance(s, zones, regime);
      draw(f.pos);
      input.value = String(this.trackT);
      input.style.setProperty('--val-pct', this.trackT * 100 + '%');
      slider.querySelector('b')!.textContent = fmt(this.trackT);
      readout.textContent = `t=${fmt(this.trackT)} · ${s.toFixed(2)}m · Y=${f.pos.y.toFixed(2)}m · ${lt('bank')} ${bank >= 0 ? '+' : ''}${bank.toFixed(2)}°`
        + (presence > 0 ? ` · tunnelPresence=${presence.toFixed(3)}` : '');
      parity.classList.toggle('active', !!this.host.showroomStage.labRaceRenderParity);
    };
    const seek = (t: number) => {
      const fromStudio = this.host.showroomStage.getMode() !== 'track';
      this.inspect();
      // Preserve pointer capture while refreshing sliders that showed the studio lights.
      if (fromStudio) {
        const values = [this.exposure, this.envIntensity, this.keyIntensity, this.hemiIntensity];
        container.querySelectorAll<HTMLInputElement>('.dlab-light-sliders input').forEach((el, i) => {
          el.value = String(values[i]);
          el.style.setProperty('--val-pct', ((values[i] - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100 + '%');
          el.parentElement!.querySelector('b')!.textContent = values[i].toFixed(2);
        });
      }
      this.trackT = t;
      this.host.teleportShowcaseT(t, this.flight.active);
      refresh();
    };
    refresh();
    container.appendChild(sec);
  }

  public render(container: HTMLElement): void {
    const activeTrack = this.host.getSelectedTrackIndex();
    container.innerHTML = '';

    this.renderInspector(container);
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
        this.flight.stop();
        this.inspect();
        this.host.selectTrack(idx);
        this.defaults = { ...this.captureDefaults(), graphics: this.defaults.graphics };
        this.host.teleportShowcaseT(0);
        this.mood = '';
        this.syncFromCurrentScene();
        this.redraw();
      });
      trGrid.appendChild(b);
    });
    secTr.appendChild(trGrid);
    container.appendChild(secTr);

    // 3. 6 One-Click Lighting & Mood Presets
    const secMood = this.makeSection(lt('secLightPresets'));
    const moodGrid = document.createElement('div');
    moodGrid.className = 'dlab-grid-3';
    for (const m of LIGHT_MOODS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dlab-btn' + (this.mood === m.id ? ' active' : '');
      b.textContent = lt(m.id);
      b.addEventListener('click', () => {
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
    const clearMood = () => {
      this.mood = '';
      moodGrid.querySelector('.active')?.classList.remove('active');
    };
    const secLit = this.makeSection(lt('secQualityLight'));
    secLit.classList.add('dlab-light-sliders');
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
        clearMood();
        this.host.renderer.toneMappingExposure = v;
      }, (v) => v.toFixed(2))
    );
    secLit.appendChild(
      this.makeSlider(lt('lblEnvIntensity'), this.envIntensity, 1, 0.2, 2.2, 0.05, (v) => {
        this.envIntensity = v;
        clearMood();
        this.host.scene.environmentIntensity = v;
      }, (v) => v.toFixed(2))
    );
    secLit.appendChild(
      this.makeSlider(lt('lblKeyLight'), this.keyIntensity, 2.05, 0.4, 3.6, 0.05, (v) => {
        this.keyIntensity = v;
        clearMood();
        this.host.dirKeyLight.intensity = v;
      }, (v) => v.toFixed(2))
    );
    secLit.appendChild(
      this.makeSlider(lt('lblHemiLight'), this.hemiIntensity, 1.48, 0, 2.6, 0.05, (v) => {
        this.hemiIntensity = v;
        clearMood();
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
    this.inspect();
    const h = this.host;
    const d = this.defaults;
    h.applyTempGraphics(d.graphics);
    h.renderer.toneMappingExposure = d.exposure;
    h.scene.environmentIntensity = d.environment;
    h.dirKeyLight.intensity = d.key;
    h.dirKeyLight.color.copy(d.keyColor);
    h.hemiLight.intensity = d.hemi;
    h.hemiLight.color.copy(d.hemiColor);
    this.mood = '';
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
    this.parity = true;
    this.mood = '';
  }
}

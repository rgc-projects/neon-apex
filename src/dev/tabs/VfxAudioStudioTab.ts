import * as THREE from 'three';
import { CAR_SPECS } from '../../config/cars';
import { getCarSignature } from '../../config/carSignatures';
import { i18n } from '../../i18n/i18n';
import { SMOKE_COLOR_OPTIONS } from '../../progression/VehicleVisualLoadout';
import { LabI18nKey, lt } from '../LabI18n';
import { DevHostContext } from '../LabTypes';

export interface VfxComboSignal {
  pose: 'idle' | 'brake' | 'drift' | 'overdrive' | 'nitro';
}

/**
 * Real-Time 3D Particle VFX Stage + One-Click Combo Shows + Automated 1->6 Gear WOT Sweep +
 * Live Web Audio FFT Spectrum Analyzer + 12-Event Wwise-Style Soundboard.
 */
export class VfxAudioStudioTab {
  private nitroLoop = false;
  private smokeLoop = false;
  private sparkLoop = false;
  private backfireLoop = false;
  private speedLinesOn = false;
  private sparkTier: 1 | 2 | 3 = 2;
  private smokePreviewHex: number | null = null;
  private backfireAccum = 0;

  // Automated 1 -> 6 Gear Full-Throttle Pull Sweep!
  private pendingRender?: number;
  private autoSweep = false;
  private sweepTime = 0;
  private sweepPrevGear = 1;

  // Continuous Audio Engine Synth
  private engineLoop = false;
  private rpmNorm = 0.48;
  private simSpeedKmh = 210;
  private gear = 3;
  private audDrift = false;
  private audNitro = false;
  private audSuperNitro = false;
  private lastSfxLabel: LabI18nKey | null = null;

  // Live Real Web Audio AnalyserNode + Spectrum Canvas
  private analyser: AnalyserNode | null = null;
  private fftData: Uint8Array<ArrayBuffer> | null = null;
  private spectrumCanvas: HTMLCanvasElement | null = null;

  private readonly _exL = new THREE.Vector3();
  private readonly _exR = new THREE.Vector3();
  private readonly _whL = new THREE.Vector3();
  private readonly _whR = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly host: DevHostContext,
    private readonly redraw: () => void,
    private readonly onComboPose?: (pose: VfxComboSignal['pose']) => void
  ) {}

  public getForcedBoostIntensity(): number {
    return this.nitroLoop || (this.autoSweep && this.gear >= 5) ? 1.25 : 0;
  }

  private ensureAnalyser(): void {
    if (this.analyser) return;
    const bus = this.host.audio.monitorBus;
    if (bus) {
      const node = bus.context.createAnalyser();
      node.fftSize = 256;
      node.smoothingTimeConstant = 0.78;
      bus.connect(node);
      this.analyser = node;
      this.fftData = new Uint8Array(new ArrayBuffer(node.frequencyBinCount));
    }
  }

  private applyCombo(kind: 'nitro' | 'drift' | 'pop' | 'brake'): void {
    this.host.audio.unlock();
    this.ensureAnalyser();
    const spec = CAR_SPECS[this.host.getSelectedCarIndex()] ?? CAR_SPECS[0];
    this.host.audio.setCarAudioProfile(getCarSignature(spec).audio);

    this.nitroLoop = kind === 'nitro';
    this.smokeLoop = kind === 'drift';
    this.sparkLoop = kind === 'drift';
    this.backfireLoop = kind === 'pop';
    this.speedLinesOn = kind === 'nitro';
    this.sparkTier = kind === 'drift' ? 3 : 2;
    this.audDrift = kind === 'drift';
    this.audNitro = kind === 'nitro';
    this.audSuperNitro = kind === 'nitro';

    if (kind === 'nitro') {
      this.rpmNorm = 0.94;
      this.simSpeedKmh = 390;
      this.gear = 6;
      this.onComboPose?.('overdrive');
      this.host.cameraController.setMenuCameraPreset('rear34');
      this.host.audio.playNitroStart(true);
    } else if (kind === 'drift') {
      this.rpmNorm = 0.78;
      this.simSpeedKmh = 250;
      this.gear = 4;
      this.onComboPose?.('drift');
      this.host.cameraController.setMenuCameraPreset('rear34');
    } else if (kind === 'pop') {
      this.rpmNorm = 0.62;
      this.simSpeedKmh = 210;
      this.gear = 3;
      this.onComboPose?.('idle');
      this.host.cameraController.setMenuCameraPreset('rear34');
    } else {
      this.rpmNorm = 0.28;
      this.simSpeedKmh = 140;
      this.gear = 2;
      this.onComboPose?.('brake');
      this.host.cameraController.setMenuCameraPreset('rear34');
    }
  }

  public tick(dt: number): void {
    const car = this.host.getPreview();
    const spec = CAR_SPECS[this.host.getSelectedCarIndex()] ?? CAR_SPECS[0];
    const sig = getCarSignature(spec);

    // 1. Automated 1 -> 6 Gear Full-Throttle Pull Demo!
    if (this.autoSweep) {
      this.sweepTime = (this.sweepTime + dt) % 9.0;
      if (this.sweepTime < 7.2) {
        const gearSpan = 1.2;
        const g = Math.min(6, Math.floor(this.sweepTime / gearSpan) + 1);
        const phase = (this.sweepTime % gearSpan) / gearSpan;
        this.gear = g;
        this.rpmNorm = 0.34 + phase * 0.64;
        this.simSpeedKmh = Math.min(410, 40 + (this.sweepTime / 7.2) * 365);
        this.audNitro = g >= 5;
        this.audSuperNitro = g === 6;

        if (g > this.sweepPrevGear) {
          this.host.audio.playGearShift();
          car?.triggerBackfire(0.18);
          if (car) {
            car.getExhaustWorldPositions(this._exL, this._exR);
            this._fwd.set(0, 0, -1).transformDirection(car.chassis.matrixWorld);
            const isArc = sig.vfx.backfireStyle === 'arc';
            this.host.particles.emitBackfireBurst(this._exL, this._fwd, sig.vfx.backfireHex, isArc, 11);
            this.host.particles.emitBackfireBurst(this._exR, this._fwd, sig.vfx.backfireHex, isArc, 11);
          }
        }
        this.sweepPrevGear = g;
      } else {
        // Deceleration lift-off overrun crackles & pops!
        const decel = (this.sweepTime - 7.2) / 1.8;
        this.rpmNorm = Math.max(0.22, 0.85 - decel * 0.65);
        this.simSpeedKmh = Math.max(60, 400 - decel * 330);
        this.gear = Math.max(1, Math.round(6 - decel * 4));
        this.audNitro = false;
        this.audSuperNitro = false;
        this.sweepPrevGear = 1;
        this.backfireAccum += dt;
        if (this.backfireAccum >= 0.24) {
          this.backfireAccum = 0;
          this.host.audio.playOverrunPop();
          car?.triggerBackfire(0.11);
        }
      }
    }

    // 2. Live 3D Particle Emission on Showcase Turntable
    if (car && dt > 0) {
      car.chassis.updateWorldMatrix(true, false);
      this._fwd.set(0, 0, -1).transformDirection(car.chassis.matrixWorld);
      this._up.set(0, 1, 0).transformDirection(car.chassis.matrixWorld);

      if (this.nitroLoop || (this.autoSweep && this.gear >= 5)) {
        car.getExhaustWorldPositions(this._exL, this._exR);
        const flameHex = car.getCustomFlameHex() ?? sig.vfx.exhaustHex;
        if (Math.random() < Math.min(1, dt * 48)) {
          this.host.particles.emitNitroExhaust(this._exL, this._fwd, this.audSuperNitro, flameHex);
          this.host.particles.emitNitroExhaust(this._exR, this._fwd, this.audSuperNitro, flameHex);
        }
      }

      if (this.smokeLoop || this.sparkLoop) {
        car.getRearWheelWorldPositions(this._whL, this._whR);
        if (this.smokeLoop && Math.random() < Math.min(1, dt * 36)) {
          const tint = this.smokePreviewHex ?? car.getCustomSmokeHex() ?? sig.vfx.smokeTint;
          this.host.particles.emitTireSmoke(this._whL, this._fwd, this._up, tint);
          this.host.particles.emitTireSmoke(this._whR, this._fwd, this._up, tint);
        }
        if (this.sparkLoop && Math.random() < Math.min(1, dt * 55)) {
          this.host.particles.emitDriftSparks(this._whL, this._fwd, this._up, this.sparkTier, 3, sig.vfx.sparkPalette);
          this.host.particles.emitDriftSparks(this._whR, this._fwd, this._up, this.sparkTier, 3, sig.vfx.sparkPalette);
        }
      }

      if (this.backfireLoop) {
        this.backfireAccum += dt;
        if (this.backfireAccum >= 0.36) {
          this.backfireAccum = 0;
          car.triggerBackfire(0.14);
          car.getExhaustWorldPositions(this._exL, this._exR);
          const isArc = sig.vfx.backfireStyle === 'arc';
          this.host.particles.emitBackfireBurst(this._exL, this._fwd, sig.vfx.backfireHex, isArc, 10);
          this.host.particles.emitBackfireBurst(this._exR, this._fwd, sig.vfx.backfireHex, isArc, 10);
          if (this.engineLoop) this.host.audio.playOverrunPop();
        }
      }
    }

    // 3. Speed Lines Overlay
    this.host.speedLines.update(
      dt,
      this.speedLinesOn ? 410 : 0,
      this.speedLinesOn && this.nitroLoop,
      this.speedLinesOn && this.audSuperNitro,
      false,
      this.speedLinesOn
    );

    // 4. Real AudioEngine Telemetry Feed
    if (this.engineLoop || this.autoSweep) {
      this.host.audio.updateTelemetry({
        speedKmh: this.simSpeedKmh,
        rpmNorm: this.rpmNorm,
        gear: this.gear,
        isDrifting: this.audDrift,
        driftTier: this.audDrift ? this.sparkTier : 0,
        isNitro: this.audNitro,
        isSuperNitro: this.audSuperNitro,
        isAirborne: false,
      });
    }

    // 5. Real-Time Web Audio FFT Spectrum Canvas
    this.drawSpectrum();
  }

  private drawSpectrum(): void {
    const canvas = this.spectrumCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#050914';
    ctx.fillRect(0, 0, W, H);

    const bars = 32;
    const gap = 3;
    const bw = (W - gap * (bars + 1)) / bars;

    if (this.analyser && this.fftData) {
      this.analyser.getByteFrequencyData(this.fftData);
    }

    const data = this.fftData;
    if (!data || !data.some(v => v > 0) || this.analyser?.context.state !== 'running') {
      ctx.fillStyle = '#bae6fd';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(lt('silent'), 12, H / 2);
      return;
    }
    for (let i = 0; i < bars; i++) {
      const j = i * 4;
      const norm = Math.max(data[j], data[j + 1], data[j + 2], data[j + 3]) / 255;
      const bh = norm * (H - 12);
      const x = gap + i * (bw + gap);
      const y = H - 4 - bh;
      const hue = 195 - norm * 165;
      ctx.fillStyle = `hsl(${hue}, 92%, 58%)`;
      ctx.fillRect(x, y, bw, bh);
    }

    // RPM / Gear HUD overlay on top-right of spectrum
    ctx.fillStyle = '#bae6fd';
    ctx.font = '700 18px ui-monospace, Consolas, monospace';
    ctx.fillText(
      `G${this.gear} · ${Math.round(this.rpmNorm * 100)}% ${lt('lblRpm')} · ${Math.round(this.simSpeedKmh)} km/h`,
      12,
      24
    );
  }

  public render(container: HTMLElement): void {
    const selIdx = this.host.getSelectedCarIndex();
    const spec = CAR_SPECS[selIdx] ?? CAR_SPECS[0];
    const sig = getCarSignature(spec);
    container.innerHTML = '';

    // 1. One-Click Multi-VFX Combo Showcase Presets
    const secCombo = this.makeSection(lt('secComboShow'));
    const cGrid = document.createElement('div');
    cGrid.className = 'dlab-grid-2';
    const combos: ['nitro' | 'drift' | 'pop' | 'brake', string][] = [
      ['nitro', lt('comboNitro')],
      ['drift', lt('comboDrift')],
      ['pop', lt('comboPop')],
      ['brake', lt('comboBrake')],
    ];
    for (const [id, label] of combos) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dlab-btn accent';
      b.textContent = label;
      b.addEventListener('click', () => {
        this.applyCombo(id);
        this.redraw();
      });
      cGrid.appendChild(b);
    }
    secCombo.appendChild(cGrid);
    container.appendChild(secCombo);

    // 2. Individual 3D Particle Toggles
    const secVfx = this.makeSection(lt('secVfxLive'));
    secVfx.dataset.section = 'exhaust';
    const vfxGrid = document.createElement('div');
    vfxGrid.className = 'dlab-grid-2';
    const mkToggle = (label: string, active: boolean, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${active ? 'active' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        onClick();
        this.redraw();
      });
      return b;
    };
    vfxGrid.append(
      mkToggle(lt('vfxNitroLoop'), this.nitroLoop, () => (this.nitroLoop = !this.nitroLoop)),
      mkToggle(lt('vfxSmokeLoop'), this.smokeLoop, () => (this.smokeLoop = !this.smokeLoop)),
      mkToggle(lt('vfxSparkLoop'), this.sparkLoop, () => (this.sparkLoop = !this.sparkLoop)),
      mkToggle(lt('vfxBackfireLoop'), this.backfireLoop, () => (this.backfireLoop = !this.backfireLoop)),
      mkToggle(lt('vfxSpeedLines'), this.speedLinesOn, () => (this.speedLinesOn = !this.speedLinesOn))
    );
    const burstBtn = document.createElement('button');
    burstBtn.type = 'button';
    burstBtn.className = 'dlab-btn';
    burstBtn.textContent = lt('vfxBurstImpact');
    burstBtn.addEventListener('click', () => {
      const p = this.host.showcaseOrigin.clone().add(new THREE.Vector3(0, 1.1, 0));
      this.host.particles.emitImpactBurst(p, 0xffae00, 28);
      this.host.particles.emitImpactBurst(p, 0x00f2ff, 22);
      this.host.audio.unlock();
      this.ensureAnalyser();
      this.host.audio.playCollision(0.85);
    });
    vfxGrid.appendChild(burstBtn);
    secVfx.appendChild(vfxGrid);

    const tierRow = document.createElement('div');
    tierRow.className = 'dlab-grid-4';
    ([1, 2, 3] as const).forEach((tier) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${this.sparkTier === tier ? 'active' : ''}`;
      b.textContent = `${lt('level')}${tier}`;
      b.addEventListener('click', () => {
        this.sparkTier = tier;
        this.redraw();
      });
      tierRow.appendChild(b);
    });
    const clrBtn = document.createElement('button');
    clrBtn.type = 'button';
    clrBtn.className = 'dlab-btn danger';
    clrBtn.textContent = lt('vfxClearAll');
    clrBtn.addEventListener('click', () => {
      this.nitroLoop = false;
      this.smokeLoop = false;
      this.sparkLoop = false;
      this.backfireLoop = false;
      this.speedLinesOn = false;
      this.host.particles.clear();
      this.redraw();
    });
    tierRow.appendChild(clrBtn);
    secVfx.appendChild(tierRow);

    const smokeStrip = document.createElement('div');
    smokeStrip.className = 'dlab-swatch-strip';
    const sLbl = document.createElement('span');
    sLbl.className = 'dlab-strip-lbl';
    sLbl.textContent = lt('lblSmokeColor');
    const sDots = document.createElement('div');
    sDots.className = 'dlab-strip-dots';
    for (const o of SMOKE_COLOR_OPTIONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-color-chip ${this.smokePreviewHex === o.rgb ? 'active' : ''}`;
      b.title = i18n.isZh ? o.nameZh : o.nameEn;
      b.style.background = o.hex;
      b.addEventListener('click', () => {
        this.smokePreviewHex = o.rgb;
        this.smokeLoop = true;
        this.redraw();
      });
      sDots.appendChild(b);
    }
    smokeStrip.append(sLbl, sDots);
    secVfx.appendChild(smokeStrip);
    container.appendChild(secVfx);

    // 3. Wwise-Style 5-Car Audio Bench + Real-Time FFT Spectrum + Auto 1->6 Sweep!
    const secAud = this.makeSection(
      `${lt('secAudioDeck')} · ${spec.name} (${lt(sig.audio.isElectric ? 'ev' : 'ice')})`
    );

    const carPills = document.createElement('div');
    carPills.className = 'dlab-grid-3';
    CAR_SPECS.forEach((c, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${idx === selIdx ? 'active' : ''}`;
      b.dataset.audioCar = c.id;
      b.textContent = c.name;
      b.addEventListener('click', () => {
        this.host.audio.unlock();
        this.ensureAnalyser();
        this.host.selectCar(idx);
        this.host.audio.setCarAudioProfile(getCarSignature(c).audio);
        window.clearTimeout(this.pendingRender);
        this.pendingRender = window.setTimeout(() => this.redraw(), 25);
      });
      carPills.appendChild(b);
    });
    secAud.appendChild(carPills);

    // Live Web Audio FFT Spectrum Canvas
    const specCanvas = document.createElement('canvas');
    specCanvas.className = 'dlab-chart-canvas';
    specCanvas.width = 660;
    specCanvas.height = 136;
    this.spectrumCanvas = specCanvas;
    secAud.appendChild(specCanvas);
    this.drawSpectrum();

    const ctrlRow = document.createElement('div');
    ctrlRow.className = 'dlab-grid-2';
    const sweepBtn = document.createElement('button');
    sweepBtn.type = 'button';
    sweepBtn.className = `dlab-btn ${this.autoSweep ? 'danger' : 'accent'}`;
    sweepBtn.textContent = this.autoSweep ? lt('btnStopSweep') : lt('btnAutoSweep');
    sweepBtn.addEventListener('click', () => {
      this.host.audio.unlock();
      this.ensureAnalyser();
      this.autoSweep = !this.autoSweep;
      this.sweepTime = 0;
      this.sweepPrevGear = 1;
      this.host.audio.setCarAudioProfile(sig.audio);
      this.host.audio.setEngineActive(this.autoSweep || this.engineLoop, false);
      if (this.autoSweep) this.host.cameraController.setMenuCameraPreset('rear34');
      this.redraw();
    });

    const engBtn = document.createElement('button');
    engBtn.type = 'button';
    engBtn.className = `dlab-btn ${this.engineLoop ? 'danger' : 'active'}`;
    engBtn.textContent = this.engineLoop ? lt('btnEngineStop') : lt('btnEngineStart');
    engBtn.addEventListener('click', () => {
      this.host.audio.unlock();
      this.ensureAnalyser();
      this.engineLoop = !this.engineLoop;
      this.host.audio.setCarAudioProfile(sig.audio);
      this.host.audio.setEngineActive(this.engineLoop || this.autoSweep, false);
      this.redraw();
    });
    ctrlRow.append(sweepBtn, engBtn);
    secAud.appendChild(ctrlRow);

    secAud.appendChild(this.makeSlider(lt('lblRpm'), this.rpmNorm, 0.48, 0, 1, 0.01, (v) => (this.rpmNorm = v), (v) => `${Math.round(v * 100)}%`));
    secAud.appendChild(this.makeSlider(lt('lblSimSpeed'), this.simSpeedKmh, 210, 0, 460, 5, (v) => (this.simSpeedKmh = v), (v) => `${Math.round(v)} km/h`));
    secAud.appendChild(this.makeSlider(lt('lblGear'), this.gear, 3, 1, 6, 1, (v) => (this.gear = Math.round(v)), (v) => `G${Math.round(v)}`));

    const flagRow = document.createElement('div');
    flagRow.className = 'dlab-grid-3';
    flagRow.append(
      mkToggle(lt('audDrift'), this.audDrift, () => (this.audDrift = !this.audDrift)),
      mkToggle(lt('audNitro'), this.audNitro, () => (this.audNitro = !this.audNitro)),
      mkToggle(lt('audSuperNitro'), this.audSuperNitro, () => {
        this.audSuperNitro = !this.audSuperNitro;
        if (this.audSuperNitro) this.audNitro = true;
      })
    );
    secAud.appendChild(flagRow);
    container.appendChild(secAud);

    // 4. 12-Event Soundboard
    const secBoard = this.makeSection(lt('secSfxBoard'));
    const board = document.createElement('div');
    board.className = 'dlab-grid-2';

    const last = document.createElement('div');
    last.className = 'dlab-info';
    const updateHistory = () => {
      last.hidden = !this.lastSfxLabel;
      if (this.lastSfxLabel) last.textContent = `${lt('lastSfx')}: ${lt(this.lastSfxLabel)}`;
    };
    const fire = (label: LabI18nKey, fn: () => void) => {
      this.host.audio.unlock();
      this.ensureAnalyser();
      this.host.audio.setCarAudioProfile(sig.audio);
      fn();
      this.lastSfxLabel = label;
      updateHistory();
    };

    const items: [LabI18nKey, () => void][] = [
      ['sfxRev', () => {
        this.host.audio.playGarageRevPreview(sig.audio);
        this.host.getPreview()?.triggerBackfire(0.45);
      }],
      ['sfxGear', () => {
        this.host.audio.playGearShift();
        this.host.getPreview()?.triggerBackfire(0.16);
      }],
      ['sfxPop', () => {
        this.host.audio.playOverrunPop();
        this.host.getPreview()?.triggerBackfire(0.14);
      }],
      ['sfxNitro', () => {
        this.host.audio.playNitroStart(false);
        this.host.getPreview()?.triggerBackfire(0.45);
      }],
      ['sfxSuper', () => {
        this.host.audio.playNitroStart(true);
        this.host.getPreview()?.triggerBackfire(0.65);
      }],
      ['sfxDrift', () => this.host.audio.playDriftBoost(this.sparkTier)],
      ['sfxPad', () => this.host.audio.playBoostPad()],
      ['sfxCone', () => this.host.audio.playConeSmash()],
      ['sfxHit', () => this.host.audio.playCollision(0.8)],
      ['sfxCp', () => this.host.audio.playCheckpointChime(true)],
      ['sfxGo', () => this.host.audio.playCountdownBeep(true)],
      ['sfxWin', () => this.host.audio.playFinishFanfare(true)],
    ];
    for (const [key, fn] of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dlab-btn';
      b.textContent = lt(key);
      b.addEventListener('click', () => fire(key, fn));
      board.appendChild(b);
    }
    updateHistory();
    secBoard.append(board, last);
    container.appendChild(secBoard);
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
    window.clearTimeout(this.pendingRender);
    this.backfireAccum = this.sweepTime = 0;
    this.audDrift = this.audNitro = this.audSuperNitro = false;
    this.nitroLoop = false;
    this.smokeLoop = false;
    this.sparkLoop = false;
    this.backfireLoop = false;
    this.speedLinesOn = false;
    this.autoSweep = false;
    this.host.particles.clear();
    this.host.speedLines.update(0.016, 0, false, false, false, false);
    if (this.engineLoop) {
      this.engineLoop = false;
    }
    this.host.audio.setEngineActive(false, false);
    if (this.analyser) {
      try {
        this.host.audio.monitorBus?.disconnect(this.analyser);
        this.analyser.disconnect();
      } catch {
        // Ignore
      }
      this.analyser = null;
      this.fftData = null;
    }
    this.spectrumCanvas = null;
  }
}

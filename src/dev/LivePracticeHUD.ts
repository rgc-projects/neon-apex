import * as THREE from 'three';
import { CAR_SPECS } from '../config/cars';
import { TRACK_CONFIGS } from '../config/tracks';
import { i18n } from '../i18n/i18n';
import { cosmeticManager } from '../progression/CosmeticManager';
import { BODY_KIT_OPTIONS, RIM_STYLE_OPTIONS, SPOILER_OPTIONS, UNDERGLOW_COLOR_OPTIONS, VehicleVisualLoadout } from '../progression/VehicleVisualLoadout';
import { SteeringAssistMode } from '../settings/SettingsManager';
import { KIT_PRESETS, KitPresetId, TUNING_SLIDERS, TuningMulState } from './PracticeTuning';
import { pickHudTrackT, wrapTrackT } from './TrackMap';
import { PracticeTimers } from './PracticeTimers';
import { lt } from './LabI18n';
import { DevHostContext } from './LabTypes';
import { enhancePrecisionSliders } from './PrecisionControls';
import { PROVING_GROUND_TRACK, PROVING_GROUND_ZONES } from './ProvingGroundTrack';

const QUICK_STOPS = [0.02, 0.25, 0.5, 0.75, 0.9];

/**
 * Proving Ground & Live Free-Drive Overlay:
 * - Compact top glass dock: 5-zone instant teleport, slow-mo/pause, full nitro, Live-Tune drawer toggle, Back to Showroom
 * - Collapsible left Live-Tune drawer: hot-swap 5 cars, live tuning presets & precision sliders, steering assist, live cosmetics, venue switcher
 * - Right telemetry strip: BeamNG-style live auto-timers (0-100/200/300/400m/100-0 brake), input bars, and engine-synced GG friction circle with trail
 */
export class LivePracticeHUD {
  private readonly root: HTMLDivElement;
  private isFreePractice = false;
  private isProvingGround = false;
  private checkpoint = 0;
  private readonly minimap = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  private activePreset: KitPresetId | 'custom' = 'stock';
  private muls: TuningMulState = { ...KIT_PRESETS.stock };
  private drafts: Record<string, VehicleVisualLoadout> = {};
  public get freePractice(): boolean { return this.isFreePractice; }
  private drawerOpen = false;
  private telemetryOpen = true;
  private venueLabel = '';

  // Engine-synced GG kinematics & history trail
  private readonly prevLivePos = new THREE.Vector3();
  private readonly prevVel = new THREE.Vector3();
  private readonly curVel = new THREE.Vector3();
  private readonly accelVec = new THREE.Vector3();
  private readonly ggTrail: { x: number; y: number; drift: boolean }[] = [];
  private prevLivePosValid = false;
  private prevDt = 0;
  private previousRacer: ReturnType<DevHostContext['getPlayerRacer']> = null;
  private poseRevision: number | undefined;
  private prevSpeed = 0;
  private domAccum = 0;
  private timers = new PracticeTimers();

  // Cached dynamic DOM elements
  private ggCanvas: HTMLCanvasElement | null = null;
  private numsEl: HTMLElement | null = null;
  private timersEl: HTMLElement | null = null;
  private inputEl: HTMLElement | null = null;

  constructor(
    private readonly host: DevHostContext,
    private readonly onBackToLab: () => void
  ) {
    this.root = document.createElement('div');
    this.root.id = 'dev-apex-live-hud';
    this.root.className = 'dlab-pg-hud hidden';
    document.body.appendChild(this.root);
  }

  public show(opts: {
    loadout: VehicleVisualLoadout;
    freePractice: boolean;
    provingGround: boolean;
    label: string;
    multipliers: TuningMulState;
    startT?: number;
  }): void {
    this.isFreePractice = opts.freePractice;
    this.isProvingGround = opts.provingGround;
    this.venueLabel = opts.label;
    this.checkpoint = opts.startT ?? (this.isProvingGround ? PROVING_GROUND_ZONES[0].t : QUICK_STOPS[0]);
    if (this.isFreePractice) this.minimap.addEventListener('click', this.pickMap);
    this.drawerOpen = false;
    this.drafts = { [CAR_SPECS[this.host.getSelectedCarIndex()].id]: structuredClone(opts.loadout) };
    this.muls = { ...opts.multipliers };
    this.activePreset = (Object.keys(KIT_PRESETS) as KitPresetId[]).find(id =>
      TUNING_SLIDERS.every(([, key]) => this.muls[key] === KIT_PRESETS[id][key])) ?? 'custom';
    this.resetKinematics();
    this.render();
    document.body.classList.toggle('devlab-pg-free', this.isFreePractice);
    document.body.classList.remove('devlab-pg-drawer-open');
    this.root.classList.remove('hidden');
  }

  public hide(): void {
    this.minimap.removeEventListener('click', this.pickMap);
    this.drafts = {};
    this.isFreePractice = false;
    this.root.replaceChildren();
    this.ggCanvas = this.numsEl = this.timersEl = this.inputEl = null;
    this.root.classList.add('hidden');
    this.drawerOpen = false;
    document.body.classList.remove('devlab-pg-free', 'devlab-pg-drawer-open');
    this.previousRacer = null;
    this.prevLivePosValid = false;
  }

  public toggleDrawer(): void {
    if (!this.isFreePractice || this.root.classList.contains('hidden')) return;
    this.drawerOpen = !this.drawerOpen;
    document.body.classList.toggle('devlab-pg-drawer-open', this.drawerOpen);
    this.render();
  }

  private readonly pickMap = (event: MouseEvent): void => {
    const spline = this.host.getSpline();
    if (!spline || this.drawerOpen) return;
    this.jump(pickHudTrackT(spline, this.minimap, event, this.host.getRoute().route));
  };

  private jump(t: number): void {
    if (!this.isFreePractice) return;
    this.checkpoint = t;
    this.host.teleportPlayerToT(t, 0);
    this.resetKinematics();
    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-t]').forEach(b =>
      b.classList.toggle('active', Number(b.dataset.pgT) === t));
  }

  public teleportZoneByIndex(idx: number): void {
    const t = this.isProvingGround ? PROVING_GROUND_ZONES[idx]?.t : QUICK_STOPS[idx];
    if (t !== undefined) this.jump(t);
  }

  public nudge(delta: number): void {
    const player = this.host.getPlayerRacer();
    const spline = this.host.getSpline();
    if (player && spline) this.jump(wrapTrackT(player.s / spline.totalLength + delta));
  }

  public resetCurrentZone(): void {
    this.jump(this.checkpoint);
  }

  public refreshLanguage(): void {
    if (!this.root.classList.contains('hidden')) this.render();
  }

  private draft(id: string): VehicleVisualLoadout {
    if (!this.drafts[id]) this.drafts[id] = { ...cosmeticManager.getLoadout(id) };
    return this.drafts[id];
  }

  private invalidateTimers(): void {
    this.timers = new PracticeTimers();
    this.domAccum = 1;
    this.timersEl?.replaceChildren();
  }

  private resetKinematics(): void {
    this.invalidateTimers();
    const r = this.host.getPlayerRacer();
    this.prevLivePosValid = !!r;
    this.previousRacer = r;
    this.poseRevision = r?.poseRevision;
    if (r) this.prevLivePos.copy(r.worldPos);
    this.prevSpeed = (r?.speed ?? 0) * 3.6;
    this.prevDt = 0;
    this.ggTrail.length = 0;
  }

  public tick(dt: number): void {
    const r = this.host.getPlayerRacer();
    if (!r || this.root.classList.contains('hidden')) return;

    const speedKmh = r.speed * 3.6;
    const inp = this.host.getLastPlayerInput();

    if (
      !this.prevLivePosValid ||
      this.previousRacer !== r ||
      this.poseRevision !== r.poseRevision ||
      r.worldPos.distanceToSquared(this.prevLivePos) > Math.pow(3 + 190 * dt, 2)
    ) {
      this.resetKinematics();
    }
    if (dt <= 0) {
      this.updateLiveReadouts(speedKmh, 0, 0, r.visualSlipAngle, r.isDrifting, inp);
      return;
    }

    const stepDist = r.worldPos.distanceTo(this.prevLivePos);
    this.timers.step(dt, stepDist, this.prevSpeed, speedKmh, inp.brake);
    this.prevSpeed = speedKmh;
    this.domAccum += dt;

    this.curVel.copy(r.worldPos).sub(this.prevLivePos).divideScalar(dt);
    this.prevLivePos.copy(r.worldPos);
    this.accelVec.copy(this.curVel).sub(this.prevVel).divideScalar((dt + this.prevDt) / 2);
    this.prevVel.copy(this.curVel);
    const ready = this.prevDt > 0;
    this.prevDt = dt;

    const latG = ready ? THREE.MathUtils.clamp(this.accelVec.dot(r.worldRight) / 9.81, -3.5, 3.5) : 0;
    const lonG = ready ? THREE.MathUtils.clamp(this.accelVec.dot(r.worldForward) / 9.81, -3.5, 3.5) : 0;
    if (ready) {
      this.ggTrail.push({ x: latG, y: lonG, drift: r.isDrifting });
      if (this.ggTrail.length > 26) this.ggTrail.shift();
    }
    this.updateLiveReadouts(speedKmh, latG, lonG, r.visualSlipAngle, r.isDrifting, inp);
  }

  private updateLiveReadouts(
    speedKmh: number,
    latG: number,
    lonG: number,
    visualSlipAngle: number,
    isDrifting: boolean,
    inp: ReturnType<DevHostContext['getLastPlayerInput']>
  ): void {
    if (this.ggCanvas) {
      const ctx = this.ggCanvas.getContext('2d');
      if (ctx) {
        const W = this.ggCanvas.width;
        const H = this.ggCanvas.height;
        const cx = W * 0.5;
        const cy = H * 0.5;
        const rad = 52;
        ctx.fillStyle = '#090d14';
        ctx.fillRect(0, 0, W, H);

        ctx.strokeStyle = 'rgba(148,163,184,0.18)';
        ctx.lineWidth = 1;
        for (const ring of [0.33, 0.66, 1.0]) {
          ctx.beginPath();
          ctx.arc(cx, cy, rad * ring, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(cx - rad, cy);
        ctx.lineTo(cx + rad, cy);
        ctx.moveTo(cx, cy - rad);
        ctx.lineTo(cx, cy + rad);
        ctx.stroke();

        // Fading G-force trail
        for (let i = 0; i < this.ggTrail.length; i++) {
          const pt = this.ggTrail[i];
          const alpha = ((i + 1) / this.ggTrail.length) * 0.55;
          ctx.fillStyle = pt.drift ? `rgba(250,204,21,${alpha})` : `rgba(56,189,248,${alpha})`;
          ctx.beginPath();
          ctx.arc(cx + (pt.x / 3.0) * rad, cy - (pt.y / 3.0) * rad, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        const dx = (latG / 3.0) * rad;
        const dy = -(lonG / 3.0) * rad;
        ctx.strokeStyle = isDrifting ? 'rgba(250,204,21,0.7)' : 'rgba(56,189,248,0.75)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx, cy + dy);
        ctx.stroke();

        ctx.fillStyle = isDrifting ? '#facc15' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(cx + dx, cy + dy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (this.domAccum < 0.05 && speedKmh > 1) return;
    this.domAccum = 0;

    if (this.numsEl) {
      const slipDeg = Math.round(Math.abs((visualSlipAngle * 180) / Math.PI));
      this.numsEl.innerHTML = `
        <span>${lt('speed')} <b>${Math.round(speedKmh)}</b></span>
        <span>${lt('slip')} <b>${slipDeg}°</b></span>
        <span>${lt('lat')} <b>${latG.toFixed(2)}G</b></span>
        <span>${lt('lon')} <b>${lonG.toFixed(2)}G</b></span>
      `;
    }

    if (this.inputEl) {
      const steerVal = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      this.inputEl.innerHTML = `
        <div class="dlab-inp-row"><span>GAS</span><div class="dlab-inp-bar"><i style="width:${inp.throttle ? 100 : 0}%;background:#22c55e"></i></div></div>
        <div class="dlab-inp-row"><span>BRK</span><div class="dlab-inp-bar"><i style="width:${inp.brake ? 100 : 0}%;background:#ef4444"></i></div></div>
        <div class="dlab-inp-row"><span>STR</span><div class="dlab-inp-bar center"><i style="width:${Math.abs(steerVal) * 50}%;left:${steerVal < 0 ? 0 : 50}%;background:#38bdf8"></i></div></div>
      `;
    }

    if (this.timersEl) {
      const tm = this.timers;
      const fmtS = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)}s`);
      const statusTxt =
        tm.state === 'armed'
          ? lt('pgTimerArmed')
          : tm.state === 'running'
            ? lt('pgTimerRunning')
            : lt('pgTimerIdle');
      this.timersEl.innerHTML = `
        <div class="dlab-pg-timer-status ${tm.state}">${statusTxt}</div>
        <div class="dlab-pg-timer-grid">
          <div><span>0-100</span><b>${fmtS(tm.t100)}</b></div>
          <div><span>0-200</span><b>${fmtS(tm.t200)}</b></div>
          <div><span>0-300</span><b>${fmtS(tm.t300)}</b></div>
          <div><span>0-400m</span><b>${fmtS(tm.t400m)}${tm.trap400Kmh ? ` · ${Math.round(tm.trap400Kmh)}` : ''}</b></div>
          <div class="wide"><span>100→0 BRK</span><b>${tm.brakeDist100 !== null ? `${tm.brakeDist100.toFixed(1)} m` : lt('pgBrakeIdle')}</b></div>
        </div>
      `;
    }
  }

  private render(): void {
    const scrollTop = this.root.querySelector('.dlab-pg-drawer-body')?.scrollTop ?? 0;
    const ts = this.host.getPracticeTimeScale();
    const curCarIdx = this.host.getSelectedCarIndex();
    const curSpec = CAR_SPECS[curCarIdx] ?? CAR_SPECS[0];
    const loadout = this.draft(curSpec.id);
    const look = [
      ['spoiler', lt('secSpoiler'), SPOILER_OPTIONS],
      ['bodyKit', lt('secBodyKit'), BODY_KIT_OPTIONS],
      ['rimStyle', lt('lblRimStyle'), RIM_STYLE_OPTIONS],
    ] as const;
    this.root.dataset.racers = String(this.host.getRacerCount());
    const assist = this.host.getPracticeSteeringAssist();

    const zoneButtons = this.isFreePractice
      ? this.isProvingGround
        ? PROVING_GROUND_ZONES.map(
            (z) => `
            <button class="dlab-pg-zone ${this.checkpoint === z.t ? 'active' : ''}" data-pg-zone="${z.id}" data-pg-t="${z.t}" title="${i18n.isZh ? z.descZh : z.descEn}" type="button">
              <span>${z.icon}</span><span>${i18n.isZh ? z.nameZh : z.nameEn}</span><kbd>${z.hotkey}</kbd>
            </button>`
          ).join('')
        : QUICK_STOPS
            .map(
              (t, idx) => `
            <button class="dlab-pg-zone ${this.checkpoint === t ? 'active' : ''}" data-pg-t="${t}" type="button">
              <kbd>${idx + 1}</kbd><span>${Math.round(t * 100)}%</span>
            </button>`
            )
            .join('')
      : '';

    const drawerHtml =
      this.isFreePractice && this.drawerOpen
        ? `
      <aside class="dlab-pg-drawer">
        <div class="dlab-pg-drawer-head">
          <span>🎛 ${lt('pgLiveTune')}</span>
          <button id="dlab-pg-drawer-close" class="dlab-btn" type="button">✕</button>
        </div>
        <div class="dlab-pg-drawer-body">
          <div class="dlab-sec">
            <div class="dlab-sec-t">${lt('pgVenue')}</div>
            <button id="dlab-pg-venue-arena" class="dlab-btn full ${this.isProvingGround ? 'active' : ''}" type="button">${lt('pgVenueArena')}</button>
            <div class="dlab-grid-2" style="margin-top:5px;">
              ${TRACK_CONFIGS.map(
                (tr, idx) => `
                <button class="dlab-btn ${!this.isProvingGround && this.host.getSelectedTrackIndex() === idx ? 'active' : ''}" data-pg-track="${idx}" type="button">
                  ${i18n.isZh ? tr.nameZh : tr.name}
                </button>`
              ).join('')}
            </div>
          </div>

          <div class="dlab-sec">
            <div class="dlab-sec-t">${lt('pgHotSwap')}</div>
            <div class="dlab-grid-2">
              ${CAR_SPECS.map(
                (car, idx) => `
                <button class="dlab-btn ${idx === curCarIdx ? 'active' : ''}" data-pg-car="${idx}" type="button">${car.name}</button>`
              ).join('')}
            </div>
          </div>

          <div class="dlab-sec">
            <div class="dlab-sec-t">${lt('pgAssist')}</div>
            <div class="dlab-grid-3">
              <button class="dlab-btn ${assist === 'standard' ? 'active' : ''}" data-pg-assist="standard" type="button">${lt('pgAssistStd')}</button>
              <button class="dlab-btn ${assist === 'sport' ? 'active' : ''}" data-pg-assist="sport" type="button">${lt('pgAssistSport')}</button>
              <button class="dlab-btn ${assist === 'manual' ? 'active' : ''}" data-pg-assist="manual" type="button">${lt('pgAssistManual')}</button>
            </div>
          </div>

          <div class="dlab-sec">
            <div class="dlab-sec-t">${lt('secTuningPresets')}</div>
            <div class="dlab-grid-4">
              <button class="dlab-btn ${this.activePreset === 'stock' ? 'active' : ''}" data-pg-kit="stock" type="button">${lt('kitStock')}</button>
              <button class="dlab-btn ${this.activePreset === 'top-speed' ? 'active' : ''}" data-pg-kit="top-speed" type="button">${lt('kitTopSpeed')}</button>
              <button class="dlab-btn ${this.activePreset === 'grip' ? 'active' : ''}" data-pg-kit="grip" type="button">${lt('kitGrip')}</button>
              <button class="dlab-btn ${this.activePreset === 'drift' ? 'active' : ''}" data-pg-kit="drift" type="button">${lt('kitDrift')}</button>
            </div>
            <div class="dlab-pg-sliders">
              ${TUNING_SLIDERS.map(([label, key, min, max]) =>
                this.sliderRow(key, lt(label), this.muls[key], min, max, 0.005)).join('')}
            </div>
          </div>

          <div class="dlab-sec">
            <div class="dlab-sec-t">${lt('pgQuickLook')}</div>
            ${look.map(([slot, label, options]) => `
              <div class="dlab-info">${label}</div>
              <div class="dlab-grid-3">${options.map(option => `
                <button class="dlab-btn ${loadout[slot] === option.id ? 'active' : ''}" data-pg-look="${slot}" value="${option.id}" type="button">
                  ${i18n.isZh ? option.nameZh : option.nameEn}
                </button>`).join('')}</div>`).join('')}
            <div class="dlab-swatch-row" style="margin-top:6px;">
              ${UNDERGLOW_COLOR_OPTIONS.slice(0, 7)
                .map(
                  (u) => `
                <button class="dlab-dot ${loadout.underglowRgb === u.rgb ? 'active' : ''} ${u.rgb === null ? 'off' : ''}"
                  data-pg-ug="${u.rgb === null ? 'off' : u.rgb}"
                  style="${u.rgb !== null ? `background:${u.hex}` : ''}"
                  title="${i18n.isZh ? u.nameZh : u.nameEn}" type="button"></button>`
                )
                .join('')}
            </div>
          </div>
        </div>
      </aside>
    `
        : '';

    this.root.innerHTML = `
      <div class="dlab-pg-topbar">
        <div class="dlab-pg-badge-wrap">
          <span class="dlab-pg-title">${this.venueLabel || lt('pgTitle')}</span>
          <span class="dlab-pg-chip">${this.isFreePractice ? lt('pgFreeBadge') : lt('liveHudTitle')}</span>
        </div>
        ${zoneButtons ? `<div class="dlab-pg-zones">${zoneButtons}</div>` : ''}
        <div class="dlab-pg-actions">
          ${
            this.isFreePractice
              ? `
            <div class="dlab-pill-group">
              <button class="dlab-btn ${ts === 0 ? 'active' : ''}" data-pg-ts="0" type="button">⏸</button>
              <button class="dlab-btn ${ts === 0.25 ? 'active' : ''}" data-pg-ts="0.25" type="button">0.25×</button>
              <button class="dlab-btn ${ts === 0.5 ? 'active' : ''}" data-pg-ts="0.5" type="button">0.5×</button>
              <button class="dlab-btn ${ts === 1 ? 'active' : ''}" data-pg-ts="1" type="button">1×</button>
            </div>
            <button id="dlab-pg-nitro" class="dlab-btn" type="button">⚡ ${lt('pgRefillNitro')}</button>
            <button id="dlab-pg-reset" class="dlab-btn" type="button">↺ ${lt('pgResetZone')}</button>
            <button id="dlab-pg-tune-btn" class="dlab-btn ${this.drawerOpen ? 'active' : ''}" type="button">🎛 ${lt('pgLiveTune')}</button>
          `
              : ''
          }
          <button id="dlab-live-back" class="dlab-btn accent" type="button">🏟 ${lt('pgBackShowroom')}</button>
        </div>
      </div>

      ${this.isFreePractice ? `<div class="dlab-pg-hint">${lt('pgTeleportHint')}</div>` : ''}
      ${drawerHtml}

      <div class="dlab-pg-telemetry ${this.telemetryOpen ? '' : 'compact'}">
        <div class="dlab-pg-tel-head">
          <span>📊 ${lt('pgTimersTitle')}</span>
          <div style="display:flex;gap:4px;">
            <button id="dlab-pg-timer-rst" class="dlab-btn" type="button">${lt('pgResetTimers')}</button>
            <button id="dlab-pg-tel-toggle" class="dlab-btn" type="button">${this.telemetryOpen ? '▾' : '▸'}</button>
          </div>
        </div>
        ${
          this.telemetryOpen
            ? `
          <div id="dlab-pg-timers"></div>
          <div id="dlab-pg-inputs" class="dlab-pg-inputs"></div>
          <canvas id="dlab-live-gg" class="dlab-live-gg" width="176" height="128"></canvas>
          <div id="dlab-live-nums" class="dlab-live-nums"></div>
        `
            : ''
        }
      </div>
    `;

    this.ggCanvas = this.root.querySelector('#dlab-live-gg');
    const drawer = this.root.querySelector('.dlab-pg-drawer-body');
    if (drawer) drawer.scrollTop = scrollTop;
    this.numsEl = this.root.querySelector('#dlab-live-nums');
    this.timersEl = this.root.querySelector('#dlab-pg-timers');
    this.inputEl = this.root.querySelector('#dlab-pg-inputs');

    this.root.querySelector('#dlab-live-back')?.addEventListener('click', () => this.onBackToLab());
    this.root.querySelector('#dlab-pg-tune-btn')?.addEventListener('click', () => this.toggleDrawer());
    this.root.querySelector('#dlab-pg-drawer-close')?.addEventListener('click', () => this.toggleDrawer());
    this.root.querySelector('#dlab-pg-nitro')?.addEventListener('click', () => this.host.refillPracticeNitro());
    this.root.querySelector('#dlab-pg-reset')?.addEventListener('click', () => this.resetCurrentZone());
    this.root.querySelector('#dlab-pg-timer-rst')?.addEventListener('click', () => {
      this.invalidateTimers();
    });
    this.root.querySelector('#dlab-pg-tel-toggle')?.addEventListener('click', () => {
      this.telemetryOpen = !this.telemetryOpen;
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-ts]').forEach((b) => {
      b.addEventListener('click', () => {
        this.host.setPracticeTimeScale(Number(b.dataset.pgTs ?? '1'));
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-t]').forEach(b => {
      b.addEventListener('click', () => this.jump(Number(b.dataset.pgT)));
    });

    this.root.querySelector('#dlab-pg-venue-arena')?.addEventListener('click', () => {
      this.isProvingGround = true;
      this.checkpoint = PROVING_GROUND_ZONES[0].t;
      this.venueLabel = i18n.isZh ? PROVING_GROUND_TRACK.nameZh : PROVING_GROUND_TRACK.name;
      this.host.launchFreePractice({
        loadout,
        customTrack: PROVING_GROUND_TRACK,
        startT: this.checkpoint,
        multipliers: this.muls,
      });
      this.resetKinematics();
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-track]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.pgTrack ?? '0');
        const cfg = TRACK_CONFIGS[idx];
        if (!cfg) return;
        this.isProvingGround = false;
        this.checkpoint = QUICK_STOPS[0];
        this.venueLabel = i18n.isZh ? cfg.nameZh : cfg.name;
        this.host.launchFreePractice({
          loadout,
          trackIndex: idx,
          startT: this.checkpoint,
          multipliers: this.muls,
        });
        this.resetKinematics();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-car]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.pgCar ?? '0');
        this.host.hotSwapPracticeCar(idx, this.muls, this.draft(CAR_SPECS[idx].id));
        this.resetKinematics();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-assist]').forEach((b) => {
      b.addEventListener('click', () => {
        const mode = b.dataset.pgAssist as SteeringAssistMode;
        if (mode) {
          this.host.setPracticeSteeringAssist(mode);
          this.invalidateTimers();
          this.render();
        }
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-kit]').forEach((b) => {
      b.addEventListener('click', () => {
        const kit = b.dataset.pgKit as keyof typeof KIT_PRESETS;
        if (!KIT_PRESETS[kit]) return;
        this.activePreset = kit;
        this.muls = { ...KIT_PRESETS[kit] };
        this.host.applyLivePracticeSpec(this.muls);
        this.invalidateTimers();
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLInputElement>('[data-pg-mul]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.pgMul as keyof TuningMulState;
        const val = Number(input.value);
        this.muls[key] = val;
        this.activePreset = 'custom';
        const out = input.parentElement?.querySelector('b');
        if (out) out.textContent = `${Number((val * 100).toFixed(2))}%`;
        this.host.applyLivePracticeSpec(this.muls);
        this.invalidateTimers();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-look]').forEach((b) => {
      b.addEventListener('click', () => {
        const row = look.find(([key]) => key === b.dataset.pgLook);
        if (!row || !row[2].some(option => option.id === b.value)) return;
        Object.assign(loadout, { [row[0]]: b.value });
        this.host.applyLivePracticeLoadout(loadout);
        this.render();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-pg-ug]').forEach((b) => {
      b.addEventListener('click', () => {
        const raw = b.dataset.pgUg;
        const rgb = raw === 'off' ? null : Number(raw);
        loadout.underglowRgb = rgb;
        this.host.applyLivePracticeLoadout(loadout);
        this.render();
      });
    });

    enhancePrecisionSliders(this.root);
  }

  private sliderRow(
    key: keyof TuningMulState,
    label: string,
    val: number,
    min: number,
    max: number,
    step: number
  ): string {
    return `
      <label class="dlab-slider-row">
        <span>${label}</span>
        <input data-pg-mul="${key}" data-default="1" type="range" min="${min}" max="${max}" data-step="${step}" step="${step / 5}" value="${val}" />
        <b>${Number((val * 100).toFixed(2))}%</b>
      </label>
    `;
  }

  public dispose(): void {
    this.hide();
    this.root.remove();
  }
}

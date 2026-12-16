import { CAR_SPECS } from '../../config/cars';
import { i18n, t } from '../../i18n/i18n';
import { COSMETIC_PACKS, cosmeticManager } from '../../progression/CosmeticManager';
import {
  BODY_KIT_OPTIONS,
  BodyKitId,
  CALIPER_COLOR_OPTIONS,
  CAMBER_OPTIONS,
  CamberPreset,
  FLAME_COLOR_OPTIONS,
  HEADLIGHT_TINT_OPTIONS,
  HeadlightTintId,
  PAINT_FINISH_OPTIONS,
  PaintFinish,
  RIM_COLOR_OPTIONS,
  RIM_STYLE_OPTIONS,
  RimStyleId,
  SPOILER_OPTIONS,
  SpoilerId,
  STANCE_OPTIONS,
  StancePresetId,
  TIRE_STYLE_OPTIONS,
  TireStyleId,
  UNDERGLOW_COLOR_OPTIONS,
  VehicleVisualLoadout,
  WINDOW_TINT_OPTIONS,
  WindowTintId,
} from '../../progression/VehicleVisualLoadout';
import { lt } from '../LabI18n';
import { DevHostContext } from '../LabTypes';

type ActionPreset = 'idle' | 'brake' | 'drift' | 'overdrive' | 'nitro' | 'airborne';

export class VehicleLabTab {
  private action: ActionPreset = 'idle';
  private wheelSpeedKmh = 40;
  private steerNorm = 0;
  private slipDeg = 0;
  private bodyRollDeg = 0;
  private bodyPitchDeg = 0;
  private suspY = 0;
  private draftLoadout: VehicleVisualLoadout | null = null;
  private draftCarId = '';
  private statusToast: '' | 'error' | 'partialSave' | 'msgSavedLoadout' = '';

  constructor(private readonly host: DevHostContext, private readonly redraw: () => void) {}

  public snapshot() {
    const car = this.host.getPreview()!;
    return {
      loadout: { ...this.ensureDraft() }, action: this.action, wheelSpeedKmh: this.wheelSpeedKmh,
      steerNorm: this.steerNorm, slipDeg: this.slipDeg, bodyRollDeg: this.bodyRollDeg,
      bodyPitchDeg: this.bodyPitchDeg, suspY: this.suspY, phases: car.inspection.phases(),
      rotation: car.root.rotation.y, offset: car.inspection.spoiler.position.toArray(),
      scale: car.inspection.spoiler.scale.x,
    };
  }

  public restore(s: ReturnType<VehicleLabTab['snapshot']>): void {
    const car = this.host.getPreview()!;
    this.draftCarId = car.spec.id;
    this.draftLoadout = { ...s.loadout };
    this.action = s.action;
    this.wheelSpeedKmh = s.wheelSpeedKmh;
    this.steerNorm = s.steerNorm;
    this.slipDeg = s.slipDeg;
    this.bodyRollDeg = s.bodyRollDeg;
    this.bodyPitchDeg = s.bodyPitchDeg;
    this.suspY = s.suspY;
    this.applyDraftToCar();
    car.inspection.setPhases(s.phases);
    car.root.rotation.y = s.rotation;
    car.inspection.spoiler.position.fromArray(s.offset);
    car.inspection.spoiler.scale.setScalar(s.scale);
    this.tick(0);
  }

  private ensureDraft(): VehicleVisualLoadout {
    const spec = CAR_SPECS[this.host.getSelectedCarIndex()] ?? CAR_SPECS[0];
    if (!this.draftLoadout || this.draftCarId !== spec.id) {
      this.draftCarId = spec.id;
      this.draftLoadout = cosmeticManager.getLoadout(spec.id);
    }
    return this.draftLoadout;
  }

  public applyDraftToCar(): void {
    const car = this.host.getPreview();
    if (!car) return;
    const draft = this.ensureDraft();
    const pack = cosmeticManager.getPackById(draft.packId);
    car.applyVisualLoadout(draft, pack);
  }

  public applyExternalPose(preset: ActionPreset): void {
    this.setActionPreset(preset);
  }

  private setActionPreset(preset: ActionPreset): void {
    this.action = preset;
    if (preset === 'idle') {
      this.wheelSpeedKmh = 25;
      this.steerNorm = 0.14;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = 0;
      this.suspY = 0;
    } else if (preset === 'brake') {
      this.wheelSpeedKmh = 240;
      this.steerNorm = 0;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = -0.055 * 180 / Math.PI;
      this.suspY = -0.025;
    } else if (preset === 'drift') {
      this.wheelSpeedKmh = 260;
      this.steerNorm = -0.65;
      this.slipDeg = 22;
      this.bodyRollDeg = -3.8;
      this.bodyPitchDeg = 0.6;
      this.suspY = -0.01;
    } else if (preset === 'overdrive') {
      this.wheelSpeedKmh = 410;
      this.steerNorm = 0;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = -1.6;
      this.suspY = -0.03;
    } else if (preset === 'nitro') {
      this.wheelSpeedKmh = 360;
      this.steerNorm = 0;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = -2.2;
      this.suspY = -0.015;
    } else {
      // Airborne jump showcase
      this.wheelSpeedKmh = 280;
      this.steerNorm = 0;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = -5.5;
      this.suspY = 0.24;
    }
  }

  public tick(dt: number, forceBoost = 0): void {
    const car = this.host.getPreview();
    if (!car) return;
    car.root.rotation.y += (0 - car.root.rotation.y) * Math.min(1, dt * 10);

    const presetBoost =
      this.action === 'nitro' ? 1.25 : this.action === 'overdrive' ? 0.92 : 0;
    car.updateVisuals({
      dt,
      speed: this.wheelSpeedKmh / 3.6,
      steerVisual: this.steerNorm,
      visualSlipAngle: (this.slipDeg * Math.PI) / 180,
      bodyRoll: (this.bodyRollDeg * Math.PI) / 180,
      bodyPitch: (this.bodyPitchDeg * Math.PI) / 180,
      suspensionY: this.suspY,
      isBraking: this.action === 'brake',
      isDrifting: this.action === 'drift',
      boostIntensity: Math.max(presetBoost, forceBoost),
      isSuperNitro: this.action === 'overdrive',
      overdriveStage: this.action === 'overdrive' ? 2 : 0,
      isAirborne: this.action === 'airborne',
    });
  }

  public render(container: HTMLElement): void {
    const selIdx = this.host.getSelectedCarIndex();
    const spec = CAR_SPECS[selIdx] ?? CAR_SPECS[0];
    const draft = this.ensureDraft();
    const car = this.host.getPreview();
    const strategy = car?.inspection.profile.wingStrategy ?? 'replace';

    container.innerHTML = '';

    // 1. 5-Car Chassis Cards
    const secCar = this.makeSection('chassis', lt('secChassis'));
    const carGrid = document.createElement('div');
    carGrid.className = 'dlab-grid-2';
    CAR_SPECS.forEach((c, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `dlab-car-card ${idx === selIdx ? 'active' : ''}`;
      card.innerHTML = `
        <span class="dlab-dot" style="background:${c.primaryHex};box-shadow:0 0 8px ${c.neonHex}"></span>
        <span class="dlab-car-meta">
          <b>${c.name}</b>
          <small>${i18n.isZh ? c.archetypeZh : c.archetype}</small>
        </span>
      `;
      card.addEventListener('click', () => {
        this.draftCarId = '';
        this.draftLoadout = null;
        this.statusToast = '';
        this.host.selectCar(idx);
        this.redraw();
      });
      carGrid.appendChild(card);
    });
    secCar.appendChild(carGrid);
    container.appendChild(secCar);

    // 2. 3D Spoiler & Aero Body Kit Hot-Swap
    const secSpoiler = this.makeSection('aero', `${lt('secSpoiler')} · ${lt(strategy)}`);
    const spRow = document.createElement('div');
    spRow.className = 'dlab-grid-3';
    for (const sp of SPOILER_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.spoiler === sp.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? sp.nameZh : sp.nameEn;
      btn.addEventListener('click', () => {
        draft.spoiler = sp.id as SpoilerId;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('rear34');
        this.redraw();
      });
      spRow.appendChild(btn);
    }
    secSpoiler.appendChild(spRow);

    const kitLabel = document.createElement('div');
    kitLabel.className = 'dlab-strip-lbl';
    kitLabel.style.marginTop = '6px';
    kitLabel.textContent = lt('secBodyKit');
    secSpoiler.appendChild(kitLabel);
    const kitRow = document.createElement('div');
    kitRow.className = 'dlab-grid-3';
    for (const kit of BODY_KIT_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.bodyKit === kit.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? kit.nameZh : kit.nameEn;
      btn.addEventListener('click', () => {
        draft.bodyKit = kit.id as BodyKitId;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('front34');
        this.redraw();
      });
      kitRow.appendChild(btn);
    }
    secSpoiler.appendChild(kitRow);
    container.appendChild(secSpoiler);

    // 2b. Swappable Forged Wheels, Tire Sidewall, Stance & Negative Camber
    const secWheels = this.makeSection('wheels', lt('secWheelsStance'));
    const rimLbl = document.createElement('div');
    rimLbl.className = 'dlab-strip-lbl';
    rimLbl.textContent = lt('lblRimStyle');
    secWheels.appendChild(rimLbl);
    const rimRow = document.createElement('div');
    rimRow.className = 'dlab-grid-3';
    for (const rim of RIM_STYLE_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.rimStyle === rim.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? rim.nameZh : rim.nameEn;
      btn.addEventListener('click', () => {
        draft.rimStyle = rim.id as RimStyleId;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('side');
        this.redraw();
      });
      rimRow.appendChild(btn);
    }
    secWheels.appendChild(rimRow);

    const tireLbl = document.createElement('div');
    tireLbl.className = 'dlab-strip-lbl';
    tireLbl.style.marginTop = '6px';
    tireLbl.textContent = lt('lblTireStyle');
    secWheels.appendChild(tireLbl);
    const tireRow = document.createElement('div');
    tireRow.className = 'dlab-grid-3';
    for (const tire of TIRE_STYLE_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.tireStyle === tire.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? tire.nameZh : tire.nameEn;
      btn.addEventListener('click', () => {
        draft.tireStyle = tire.id as TireStyleId;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('side');
        this.redraw();
      });
      tireRow.appendChild(btn);
    }
    secWheels.appendChild(tireRow);

    const stanceLbl = document.createElement('div');
    stanceLbl.className = 'dlab-strip-lbl';
    stanceLbl.style.marginTop = '6px';
    stanceLbl.textContent = `${lt('lblStance')} / ${lt('lblCamber')}`;
    secWheels.appendChild(stanceLbl);
    const stanceRow = document.createElement('div');
    stanceRow.className = 'dlab-grid-3';
    for (const st of STANCE_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.stance === st.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? st.nameZh : st.nameEn;
      btn.addEventListener('click', () => {
        draft.stance = st.id as StancePresetId;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('low');
        this.redraw();
      });
      stanceRow.appendChild(btn);
    }
    secWheels.appendChild(stanceRow);
    const camRow = document.createElement('div');
    camRow.className = 'dlab-grid-3';
    for (const cm of CAMBER_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.camberDeg === cm.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? cm.nameZh : cm.nameEn;
      btn.addEventListener('click', () => {
        draft.camberDeg = cm.id as CamberPreset;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('rear34');
        this.redraw();
      });
      camRow.appendChild(btn);
    }
    secWheels.appendChild(camRow);
    container.appendChild(secWheels);

    // 3. Paint Packs & Finish
    const secPaint = this.makeSection('paint', lt('secFinish'));
    const packGrid = document.createElement('div');
    packGrid.className = 'dlab-grid-3';
    for (const pack of COSMETIC_PACKS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-swatch-btn ${draft.packId === pack.id ? 'active' : ''}`;
      btn.innerHTML = `
        <span class="dlab-dot-sm" style="background:linear-gradient(135deg,${pack.swatchHex},${pack.flameHex})"></span>
        <span>${i18n.isZh ? pack.nameZh : pack.nameEn}</span>
      `;
      btn.addEventListener('click', () => {
        draft.packId = pack.id;
        this.applyDraftToCar();
        this.redraw();
      });
      packGrid.appendChild(btn);
    }
    secPaint.appendChild(packGrid);

    const finGrid = document.createElement('div');
    finGrid.className = 'dlab-grid-3';
    for (const fin of PAINT_FINISH_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.finish === fin.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? fin.nameZh : fin.nameEn;
      btn.addEventListener('click', () => {
        draft.finish = fin.id as PaintFinish;
        this.applyDraftToCar();
        this.redraw();
      });
      finGrid.appendChild(btn);
    }
    secPaint.appendChild(finGrid);

    const tintLbl = document.createElement('div');
    tintLbl.className = 'dlab-strip-lbl';
    tintLbl.style.marginTop = '6px';
    tintLbl.textContent = `${lt('lblWindowTint')} / ${lt('lblHeadlightTint')}`;
    secPaint.appendChild(tintLbl);
    const winGrid = document.createElement('div');
    winGrid.className = 'dlab-grid-4';
    for (const wt of WINDOW_TINT_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.windowTint === wt.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? wt.nameZh : wt.nameEn;
      btn.addEventListener('click', () => {
        draft.windowTint = wt.id as WindowTintId;
        this.applyDraftToCar();
        this.redraw();
      });
      winGrid.appendChild(btn);
    }
    secPaint.appendChild(winGrid);
    const hlGrid = document.createElement('div');
    hlGrid.className = 'dlab-grid-4';
    for (const hl of HEADLIGHT_TINT_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dlab-btn ${draft.headlightTint === hl.id ? 'active' : ''}`;
      btn.textContent = i18n.isZh ? hl.nameZh : hl.nameEn;
      btn.addEventListener('click', () => {
        draft.headlightTint = hl.id as HeadlightTintId;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('front34');
        this.redraw();
      });
      hlGrid.appendChild(btn);
    }
    secPaint.appendChild(hlGrid);
    container.appendChild(secPaint);

    // 4. Underglow / Rims / Calipers / Flame Swatch Strips
    const secCol = this.makeSection('colors', lt('secColors'));
    secCol.appendChild(
      this.makeSwatchStrip(lt('glow'), UNDERGLOW_COLOR_OPTIONS, draft.underglowRgb, (rgb) => {
        draft.underglowRgb = rgb;
        this.applyDraftToCar();
        if (rgb !== null) this.host.cameraController.setMenuCameraPreset('low');
        this.redraw();
      })
    );
    secCol.appendChild(
      this.makeSwatchStrip(lt('rimColor'), RIM_COLOR_OPTIONS, draft.rimRgb, (rgb) => {
        draft.rimRgb = rgb;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('side');
        this.redraw();
      })
    );
    secCol.appendChild(
      this.makeSwatchStrip(lt('brakeColor'), CALIPER_COLOR_OPTIONS, draft.caliperRgb, (rgb) => {
        draft.caliperRgb = rgb;
        this.applyDraftToCar();
        this.host.cameraController.setMenuCameraPreset('side');
        this.redraw();
      })
    );
    secCol.appendChild(
      this.makeSwatchStrip(lt('flameColor'), FLAME_COLOR_OPTIONS, draft.flameRgb, (rgb) => {
        draft.flameRgb = rgb;
        this.applyDraftToCar();
        this.host.getPreview()?.triggerBackfire(0.5);
        this.host.cameraController.setMenuCameraPreset('rear34');
        this.redraw();
      })
    );

    const saveRow = document.createElement('div');
    saveRow.className = 'dlab-grid-2 dlab-save-bar';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'dlab-btn accent';
    saveBtn.textContent = lt('btnSaveLoadout');
    saveBtn.dataset.save = 'true';
    saveBtn.addEventListener('click', () => {
      const locked = !cosmeticManager.isUnlocked(draft.packId);
      const ok = cosmeticManager.updateLoadout(spec.id, locked
        ? { ...draft, packId: cosmeticManager.getEquippedId(spec.id) } : draft);
      this.statusToast = !ok ? 'error' : locked ? 'partialSave' : 'msgSavedLoadout';
      this.redraw();
    });
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'dlab-btn';
    resetBtn.textContent = lt('btnRestoreCar');
    resetBtn.addEventListener('click', () => {
      this.draftLoadout = cosmeticManager.getLoadout(spec.id);
      this.applyDraftToCar();
      this.statusToast = '';
      this.redraw();
    });
    saveRow.append(saveBtn, resetBtn);
    container.prepend(saveRow);
    if (this.statusToast) {
      const msg = document.createElement('div');
      msg.className = 'dlab-info';
      msg.textContent = this.statusToast === 'error' ? t('garageSaveFailed') : lt(this.statusToast);
      saveRow.appendChild(msg);
    }
    container.appendChild(secCol);

    // 5. Live Vehicle Dynamics & Pose Simulator
    const secPose = this.makeSection('pose', lt('secActionPose'));
    const actGrid = document.createElement('div');
    actGrid.className = 'dlab-grid-3';
    const presets: [ActionPreset, string][] = [
      ['idle', lt('actIdle')],
      ['brake', lt('actBrake')],
      ['drift', lt('actDrift')],
      ['overdrive', lt('actOverdrive')],
      ['nitro', lt('actNitro')],
      ['airborne', lt('actAirborne')],
    ];
    for (const [id, label] of presets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-btn ${this.action === id ? 'active' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.setActionPreset(id);
        this.redraw();
      });
      actGrid.appendChild(b);
    }
    secPose.appendChild(actGrid);

    secPose.appendChild(this.makeSlider(lt('lblWheelSpeed'), this.wheelSpeedKmh, 40, 0, 440, 5, (v) => (this.wheelSpeedKmh = v), (v) => `${Math.round(v)} km/h`));
    secPose.appendChild(this.makeSlider(lt('lblSteerAngle'), this.steerNorm, 0, -1, 1, 0.05, (v) => (this.steerNorm = v), (v) => `${Math.round(v * 100)}%`));
    secPose.appendChild(this.makeSlider(lt('lblSlipAngle'), this.slipDeg, 0, -35, 35, 1, (v) => (this.slipDeg = v), (v) => `${Math.round(v)}°`));
    secPose.appendChild(this.makeSlider(lt('lblBodyRoll'), this.bodyRollDeg, 0, -6, 6, 0.2, (v) => (this.bodyRollDeg = v), (v) => `${v.toFixed(1)}°`));
    secPose.appendChild(this.makeSlider(lt('lblBodyPitch'), this.bodyPitchDeg, 0, -6, 6, 0.2, (v) => (this.bodyPitchDeg = v), (v) => `${v.toFixed(1)}°`));
    secPose.appendChild(this.makeSlider(lt('lblSuspY'), this.suspY, 0, -0.06, 0.35, 0.01, (v) => (this.suspY = v), (v) => `${v.toFixed(2)}m`));
    container.appendChild(secPose);
  }

  private makeSection(id: 'chassis' | 'aero' | 'wheels' | 'paint' | 'colors' | 'pose', title: string): HTMLElement {
    const sec = document.createElement('section');
    sec.dataset.section = id;
    sec.className = 'dlab-sec';
    const h = document.createElement('div');
    h.className = 'dlab-sec-title';
    h.textContent = title;
    sec.appendChild(h);
    return sec;
  }

  private makeSwatchStrip(
    label: string,
    opts: readonly { id: string; rgb: number | null; hex: string; nameZh: string; nameEn: string }[],
    current: number | null,
    onPick: (rgb: number | null) => void
  ): HTMLElement {
    const row = document.createElement('div');
    row.className = 'dlab-swatch-strip';
    const lbl = document.createElement('span');
    lbl.className = 'dlab-strip-lbl';
    lbl.textContent = label;
    const dots = document.createElement('div');
    dots.className = 'dlab-strip-dots';
    for (const o of opts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-color-chip ${current === o.rgb ? 'active' : ''}`;
      b.title = i18n.isZh ? o.nameZh : o.nameEn;
      b.style.background =
        o.id === 'off'
          ? 'repeating-linear-gradient(45deg,#1e293b,#1e293b 3px,#ef4444 3px,#ef4444 5px)'
          : o.hex;
      b.addEventListener('click', () => onPick(o.rgb));
      dots.appendChild(b);
    }
    // Custom free-pick RGB swatch for unlimited lab color testing
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'dlab-color-picker';
    picker.title = lt('picker');
    picker.value = current !== null ? `#${current.toString(16).padStart(6, '0')}` : '#00f2ff';
    picker.addEventListener('input', () => {
      const parsed = parseInt(picker.value.replace('#', ''), 16);
      if (Number.isFinite(parsed)) onPick(parsed);
    });
    dots.appendChild(picker);
    row.append(lbl, dots);
    return row;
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
    this.setActionPreset('idle');
    this.draftLoadout = null;
    this.draftCarId = '';
    this.statusToast = '';
  }
}

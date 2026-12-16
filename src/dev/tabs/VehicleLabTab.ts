import * as THREE from 'three';
import { CAR_SPECS } from '../../config/cars';
import { getCarSignature } from '../../config/carSignatures';
import { i18n, t } from '../../i18n/i18n';
import { liveryControls, paintChannel, presetCards } from '../../ui/components/LiveryControls';
import { COSMETIC_PACKS, cosmeticManager } from '../../progression/CosmeticManager';
import { currencyManager, formatCredits } from '../../progression/CurrencyManager';
import { performanceManager } from '../../progression/PerformanceManager';
import type { Build } from '../../progression/SavedBuilds';
import { openSharePanel } from '../../ui/components/SharePanel';
import {
  getBodyKitTradeoffTags,
  getSpoilerTradeoffTags,
} from '../../progression/PerformanceCalculator';
import {
  BODY_KIT_OPTIONS,
  BodyKitId,
  CALIPER_COLOR_OPTIONS,
  CAMBER_OPTIONS,
  CamberPreset,
  EXHAUST_STYLE_OPTIONS,
  FLAME_COLOR_OPTIONS,
  HEADLIGHT_TINT_OPTIONS,
  HeadlightTintId,
  isValidCarId,
  PAINT_FINISH_OPTIONS,
  PaintFinish,
  RIM_COLOR_OPTIONS,
  RIM_STYLE_OPTIONS,
  RimStyleId,
  SMOKE_COLOR_OPTIONS,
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
export type VehicleSubTab = 'aero' | 'wheels' | 'paint' | 'effects' | 'pose';

export class VehicleLabTab {
  private subTab: VehicleSubTab = 'aero';
  private action: ActionPreset = 'idle';
  private wheelSpeedKmh = 0;
  private steerNorm = 0;
  private slipDeg = 0;
  private bodyRollDeg = 0;
  private bodyPitchDeg = 0;
  private suspY = 0;
  private draftLoadout: VehicleVisualLoadout | null = null;
  private draftCarId = '';
  private importPreview?: Build;
  private statusToast: '' | 'error' | 'partialSave' | 'msgSavedLoadout' | 'msgDevGrantedCr' = '';
  private smokePreviewTimer = 0;
  private smokeAccum = 0;
  private flamePreviewTimer = 0;
  private flameAccum = 0;
  private readonly _whL = new THREE.Vector3();
  private readonly _whR = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();

  constructor(private readonly host: DevHostContext, private readonly redraw: () => void,
    private readonly trial: (build: Build) => void) {}

  private share(anchor: HTMLElement) {
    const carId = CAR_SPECS[this.host.getSelectedCarIndex()].id;
    if (!isValidCarId(carId)) return;
    const snapshot = this.snapshot();
    const visual = snapshot.loadout;
    const select = (id: string) => {
      const index = CAR_SPECS.findIndex(c=>c.id===id);
      if (index!==this.host.getSelectedCarIndex()) this.host.selectCar(index);
    };
    const restore = () => {
      this.importPreview = undefined;
      select(carId);
      this.restore(snapshot);
      this.redraw();
    };
    openSharePanel(anchor,{ carId, visual, mech:performanceManager.getLoadout(carId,visual) },{
      preview:build => {
        select(build.carId);
        this.importPreview = build;
        this.draftCarId = build.carId;
        this.draftLoadout = { ...build.visual };
        this.applyDraftToCar();
        this.redraw();
      },
      restore,
      applied:() => { this.importPreview=undefined; this.statusToast='msgSavedLoadout'; this.redraw(); },
      drive:build => { restore(); this.trial(build); },
    });
  }

  public focusSubTab(sub: VehicleSubTab): void {
    this.subTab = sub;
  }

  public resetDraftForCarSwitch(): void {
    this.flamePreviewTimer = 0;
    this.draftCarId = '';
    this.draftLoadout = null;
    this.statusToast = '';
  }

  public getDraftLoadout(): VehicleVisualLoadout {
    return this.ensureDraft();
  }

  public getDraftMech() {
    const visual = this.ensureDraft();
    return this.importPreview?.mech ?? performanceManager.getLoadout(this.draftCarId,visual);
  }

  public snapshot() {
    const car = this.host.getPreview()!;
    return {
      loadout: { ...this.ensureDraft() },
      action: this.action,
      wheelSpeedKmh: this.wheelSpeedKmh,
      steerNorm: this.steerNorm,
      slipDeg: this.slipDeg,
      bodyRollDeg: this.bodyRollDeg,
      bodyPitchDeg: this.bodyPitchDeg,
      suspY: this.suspY,
      phases: car.inspection.phases(),
      rotation: car.root.rotation.y,
      offset: car.inspection.spoiler.position.toArray(),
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

  private previewExhaust(): void {
    this.flamePreviewTimer = 1.25;
    this.flameAccum = .032;
    const car = this.host.getPreview();
    if (car) {
      car.triggerBackfire(1.25);
      this.host.particles.emitCarBackfire(car,getCarSignature(car.spec).vfx.backfireHex);
    }
    this.host.cameraController.setMenuCameraPreset(this.ensureDraft().exhaustStyle === 'dual-side-exit' ? 'side' : 'rear34');
  }

  public isWheelSpinning(): boolean {
    return this.wheelSpeedKmh > 0.5;
  }

  public toggleWheelSpin(): boolean {
    this.wheelSpeedKmh = this.wheelSpeedKmh > 0.5 ? 0 : 36;
    return this.wheelSpeedKmh > 0.5;
  }

  public applyExternalPose(preset: ActionPreset): void {
    this.setActionPreset(preset);
  }

  private setActionPreset(preset: ActionPreset): void {
    this.action = preset;
    if (preset === 'idle') {
      this.wheelSpeedKmh = 0;
      this.steerNorm = 0;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = 0;
      this.suspY = 0;
    } else if (preset === 'brake') {
      this.wheelSpeedKmh = 240;
      this.steerNorm = 0;
      this.slipDeg = 0;
      this.bodyRollDeg = 0;
      this.bodyPitchDeg = (-0.055 * 180) / Math.PI;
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

    const previewBoost = this.flamePreviewTimer > 0 ? 1.05 : 0;
    const presetBoost =
      this.action === 'nitro' ? 1.25 : this.action === 'overdrive' ? 0.92 : 0;
    const effectiveSpeed = this.smokePreviewTimer > 0 ? Math.max(this.wheelSpeedKmh, 210) : this.wheelSpeedKmh;

    car.updateVisuals({
      dt,
      speed: effectiveSpeed / 3.6,
      steerVisual: this.steerNorm,
      visualSlipAngle: (this.slipDeg * Math.PI) / 180,
      bodyRoll: (this.bodyRollDeg * Math.PI) / 180,
      bodyPitch: (this.bodyPitchDeg * Math.PI) / 180,
      suspensionY: this.suspY,
      isBraking: this.action === 'brake',
      isDrifting: this.action === 'drift' || this.smokePreviewTimer > 0,
      boostIntensity: Math.max(presetBoost, forceBoost, previewBoost),
      isSuperNitro: this.action === 'overdrive',
      overdriveStage: this.action === 'overdrive' ? 2 : 0,
      isAirborne: this.action === 'airborne',
    });

    if (dt > 0 && (this.smokePreviewTimer > 0 || this.flamePreviewTimer > 0)) {
      const sig = getCarSignature(car.spec);
      car.chassis.updateWorldMatrix(true, false);
      this._fwd.set(0, 0, -1).transformDirection(car.chassis.matrixWorld);
      this._up.set(0, 1, 0).transformDirection(car.chassis.matrixWorld);

      if (this.smokePreviewTimer > 0) {
        this.smokePreviewTimer = Math.max(0, this.smokePreviewTimer - dt);
        this.smokeAccum += dt;
        const tint = car.getCustomSmokeHex() ?? sig.vfx.smokeTint;
        while (this.smokeAccum >= 0.045) {
          this.smokeAccum -= 0.045;
          car.getRearWheelWorldPositions(this._whL, this._whR);
          this._whL.y += 0.16;
          this._whR.y += 0.16;
          this.host.particles.emitTireSmoke(this._whL, this._fwd, this._up, tint, true);
          this.host.particles.emitTireSmoke(this._whR, this._fwd, this._up, tint, true);
        }
      }

      if (this.flamePreviewTimer > 0) {
        const prev = this.flamePreviewTimer;
        this.flamePreviewTimer = Math.max(0, this.flamePreviewTimer - dt);
        if (Math.floor(prev * 3) !== Math.floor(this.flamePreviewTimer * 3)) {
          this.host.particles.emitCarBackfire(car,sig.vfx.backfireHex);
        }
        this.flameAccum += dt;
        const flameHex = car.getCustomFlameHex() ?? sig.vfx.flameOuter;
        while (this.flameAccum >= 0.032) {
          this.flameAccum -= 0.032;
          this.host.particles.emitCarExhaust(car, false, flameHex);
        }
      }
    }
  }

  public render(container: HTMLElement): void {
    const selIdx = this.host.getSelectedCarIndex();
    const spec = CAR_SPECS[selIdx] ?? CAR_SPECS[0];
    const draft = this.ensureDraft();
    const car = this.host.getPreview();
    const strategy = car?.inspection.profile.wingStrategy ?? 'replace';

    container.innerHTML = '';

    // Persistent Top Action Bar (CR / Save / Restore + 4 Pure Customization Sub-Tabs)
    const actionWrap = document.createElement('div');
    actionWrap.className = 'dlab-sticky-actions';
    actionWrap.dataset.sticky = 'true';

    const metaBar = document.createElement('div');
    metaBar.className = 'dlab-v2-meta';
    metaBar.innerHTML = `
      <span class="dlab-cr-mini">💰 ${formatCredits(currencyManager.getBalance())}</span>
      <button type="button" class="dlab-btn dlab-cr-btn" id="dlab-grant-cr">${lt('btnDevGrantCr')}</button>
    `;
    metaBar.querySelector('#dlab-grant-cr')?.addEventListener('click', () => {
      currencyManager.grantCredits(25000);
      this.statusToast = 'msgDevGrantedCr';
      this.redraw();
    });
    actionWrap.append(metaBar);

    const saveRow = document.createElement('div');
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'dlab-btn accent';
    saveBtn.textContent = lt('btnSaveLoadout');
    saveBtn.dataset.save = 'true';
    saveBtn.addEventListener('click', () => {
      const locked = !cosmeticManager.isUnlocked(draft.packId);
      const next = locked ? { ...draft, packId: cosmeticManager.getEquippedId(spec.id) } : draft;
      const ok = cosmeticManager.updateLoadout(spec.id, next);
      if (ok) currencyManager.grantEquippedLoadoutAsOwned(spec.id, next);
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
    const share = document.createElement('button');
    share.className = 'dlab-btn';
    share.id = 'dlab-share';
    share.type = 'button';
    share.textContent = t('shareOpen');
    share.onclick = () => this.share(container.closest('.dlab-sidebar')!);
    saveRow.className = 'dlab-grid-3';
    saveRow.append(saveBtn, resetBtn, share);
    actionWrap.appendChild(saveRow);
    if (this.statusToast) {
      const msg = document.createElement('div');
      msg.className = 'dlab-info';
      msg.textContent = this.statusToast === 'error' ? t('garageSaveFailed') : lt(this.statusToast);
      actionWrap.appendChild(msg);
    }

    // 5 Part-Centric Customization Sub-Tabs (NFS / TCM / GT7 taxonomy: Aero | Wheels | Paint | FX | Pose)
    const subTabs: { id: VehicleSubTab; icon: string; label: string; cam?: 'front34' | 'rear34' | 'side' | 'low' }[] = [
      { id: 'aero', icon: '🪽', label: lt('vsubAero'), cam: 'rear34' },
      { id: 'wheels', icon: '⚙', label: lt('vsubWheels'), cam: 'side' },
      { id: 'paint', icon: '🎨', label: lt('vsubPaint'), cam: 'front34' },
      { id: 'effects', icon: '✨', label: lt('vsubEffects'), cam: 'low' },
      { id: 'pose', icon: '⚡', label: lt('vsubPose') },
    ];
    const subBar = document.createElement('div');
    subBar.className = 'dlab-subtabs';
    for (const st of subTabs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `dlab-subtab ${this.subTab === st.id ? 'active' : ''}`;
      b.dataset.subtab = st.id;
      b.textContent = `${st.icon} ${st.label}`;
      b.addEventListener('click', () => {
        const changed = this.subTab !== st.id;
        this.subTab = st.id;
        if (changed && st.cam) this.host.cameraController.setMenuCameraPreset(st.cam);
        this.redraw();
      });
      subBar.appendChild(b);
    }
    actionWrap.appendChild(subBar);
    container.appendChild(actionWrap);

    // Render ONLY the focused customization sub-tab content
    if (this.subTab === 'aero') {
      const secSpoiler = this.makeSection('aero', `${lt('secSpoiler')} · ${lt(strategy)}`);
      const spList = document.createElement('div');
      spList.className = 'dlab-card-list';
      for (const sp of SPOILER_OPTIONS) {
        const tags = getSpoilerTradeoffTags(sp.id)
          .map((tg) => `<span class="dlab-tag ${tg.positive ? 'pos' : 'neg'}">${i18n.isZh ? tg.labelZh : tg.labelEn}</span>`)
          .join('');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-choice-card ${draft.spoiler === sp.id ? 'active' : ''}`;
        btn.innerHTML = `
          <div class="dlab-choice-head"><b>${i18n.isZh ? sp.nameZh : sp.nameEn}</b>${tags ? `<span class="dlab-tags">${tags}</span>` : ''}</div>
          <small>${i18n.isZh ? sp.descZh : sp.descEn}</small>
        `;
        btn.addEventListener('click', () => {
          draft.spoiler = sp.id as SpoilerId;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('rear34');
          this.redraw();
        });
        spList.appendChild(btn);
      }
      secSpoiler.appendChild(spList);
      container.appendChild(secSpoiler);

      const secKit = this.makeSection('bodykit', lt('secBodyKit'));
      const kitList = document.createElement('div');
      kitList.className = 'dlab-card-list';
      for (const kit of BODY_KIT_OPTIONS) {
        const tags = getBodyKitTradeoffTags(kit.id)
          .map((tg) => `<span class="dlab-tag ${tg.positive ? 'pos' : 'neg'}">${i18n.isZh ? tg.labelZh : tg.labelEn}</span>`)
          .join('');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-choice-card ${draft.bodyKit === kit.id ? 'active' : ''}`;
        btn.innerHTML = `
          <div class="dlab-choice-head"><b>${i18n.isZh ? kit.nameZh : kit.nameEn}</b>${tags ? `<span class="dlab-tags">${tags}</span>` : ''}</div>
          <small>${i18n.isZh ? kit.descZh : kit.descEn}</small>
        `;
        btn.addEventListener('click', () => {
          draft.bodyKit = kit.id as BodyKitId;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('front34');
          this.redraw();
        });
        kitList.appendChild(btn);
      }
      secKit.appendChild(kitList);
      container.appendChild(secKit);
      const pipes = this.makeSection('exhaust-style', t('garageCatPipes'));
      const grid = document.createElement('div');
      grid.className = 'dlab-grid-2';
      for (const opt of EXHAUST_STYLE_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.part = opt.id;
        btn.className = `dlab-btn ${draft.exhaustStyle === opt.id ? 'active' : ''}`;
        btn.textContent = i18n.isZh ? opt.nameZh : opt.nameEn;
        btn.onclick = () => {
          draft.exhaustStyle = opt.id;
          this.applyDraftToCar();
          this.previewExhaust();
          this.redraw();
        };
        grid.append(btn);
      }
      pipes.append(grid);
      container.append(pipes);
    } else if (this.subTab === 'wheels') {
      const secRim = this.makeSection('wheels', lt('lblRimStyle'));
      const rimList = document.createElement('div');
      rimList.className = 'dlab-card-list';
      for (const rim of RIM_STYLE_OPTIONS) {
        const btn = document.createElement('button');
        btn.dataset.part = rim.id;
        btn.type = 'button';
        btn.className = `dlab-choice-card ${draft.rimStyle === rim.id ? 'active' : ''}`;
        btn.innerHTML = `<div class="dlab-choice-head"><b>${i18n.isZh ? rim.nameZh : rim.nameEn}</b></div><small>${i18n.isZh ? rim.descZh : rim.descEn}</small>`;
        btn.addEventListener('click', () => {
          draft.rimStyle = rim.id as RimStyleId;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('side');
          this.redraw();
        });
        rimList.appendChild(btn);
      }
      secRim.appendChild(rimList);
      container.appendChild(secRim);

      // Co-located Rim & Caliper colors right inside Wheels (zero tab jumping!)
      const secWheelCol = this.makeSection('wheel-colors', lt('secWheelColors'));
      secWheelCol.appendChild(
        this.makeSwatchStrip(lt('rimColor'), RIM_COLOR_OPTIONS, draft.rimRgb, (rgb) => {
          draft.rimRgb = rgb;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('side');
          this.redraw();
        })
      );
      secWheelCol.appendChild(
        this.makeSwatchStrip(lt('brakeColor'), CALIPER_COLOR_OPTIONS, draft.caliperRgb, (rgb) => {
          draft.caliperRgb = rgb;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('side');
          this.redraw();
        })
      );
      container.appendChild(secWheelCol);

      const secTire = this.makeSection('tires', lt('lblTireStyle'));
      const tireRow = document.createElement('div');
      tireRow.className = 'dlab-grid-2';
      for (const tire of TIRE_STYLE_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-swatch-btn ${draft.tireStyle === tire.id ? 'active' : ''}`;
        btn.innerHTML = `<span class="dlab-dot-sm" style="background:${tire.swatchHex ?? '#1f2937'}"></span><span>${i18n.isZh ? tire.nameZh : tire.nameEn}</span>`;
        btn.addEventListener('click', () => {
          draft.tireStyle = tire.id as TireStyleId;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('side');
          this.redraw();
        });
        tireRow.appendChild(btn);
      }
      secTire.appendChild(tireRow);
      container.appendChild(secTire);

      const secStance = this.makeSection('stance', lt('secStanceCamber'));
      const stanceRow = document.createElement('div');
      stanceRow.className = 'dlab-seg-row';
      for (const st of STANCE_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-seg-btn ${draft.stance === st.id ? 'active' : ''}`;
        btn.textContent = i18n.isZh ? st.nameZh : st.nameEn;
        btn.addEventListener('click', () => {
          draft.stance = st.id as StancePresetId;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('low');
          this.redraw();
        });
        stanceRow.appendChild(btn);
      }
      const camRow = document.createElement('div');
      camRow.className = 'dlab-seg-row';
      for (const cm of CAMBER_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-seg-btn ${draft.camberDeg === cm.id ? 'active' : ''}`;
        btn.textContent = i18n.isZh ? cm.nameZh : cm.nameEn;
        btn.addEventListener('click', () => {
          draft.camberDeg = cm.id as CamberPreset;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('rear34');
          this.redraw();
        });
        camRow.appendChild(btn);
      }
      secStance.append(stanceRow, camRow);
      container.appendChild(secStance);
    } else if (this.subTab === 'paint') {
      const presets = this.makeSection('presets',t('liveryPresets'));
      presets.append(presetCards(draft,patch => {
        edit(patch);
        this.redraw();
      }));
      container.append(presets);
      const secPack = this.makeSection('paint', t('garageSectionPack'));
      const packGrid = document.createElement('div');
      packGrid.className = 'dlab-grid-2';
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
          draft.primaryRgb = null;
          this.applyDraftToCar();
          this.redraw();
        });
        packGrid.appendChild(btn);
      }
      secPack.appendChild(packGrid);
      const edit = (patch: Partial<VehicleVisualLoadout>) => {
        Object.assign(draft,patch);
        presets.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
        this.applyDraftToCar();
        if (patch.liveryPattern) this.host.cameraController.setMenuCameraPreset(patch.liveryPattern === 'circuit-number' ? 'side' : 'front34');
      };
      secPack.append(paintChannel(spec,draft,'primaryRgb',edit));
      container.appendChild(secPack);
      const livery = this.makeSection('livery', t('liveryHeading'));
      livery.append(liveryControls(spec,draft,edit));
      container.appendChild(livery);

      const secFin = this.makeSection('finish', t('garageSectionFinish'));
      const finGrid = document.createElement('div');
      finGrid.className = 'dlab-seg-row wrap';
      for (const fin of PAINT_FINISH_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-seg-btn ${draft.finish === fin.id ? 'active' : ''}`;
        btn.textContent = i18n.isZh ? fin.nameZh : fin.nameEn;
        btn.addEventListener('click', () => {
          draft.finish = fin.id as PaintFinish;
          this.applyDraftToCar();
          this.redraw();
        });
        finGrid.appendChild(btn);
      }
      secFin.appendChild(finGrid);
      container.appendChild(secFin);

      const secGlass = this.makeSection('glass', lt('lblWindowTint'));
      const winGrid = document.createElement('div');
      winGrid.className = 'dlab-grid-2';
      for (const wt of WINDOW_TINT_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-swatch-btn ${draft.windowTint === wt.id ? 'active' : ''}`;
        btn.innerHTML = `<span class="dlab-dot-sm" style="background:${wt.swatchHex ?? '#1e293b'}"></span><span>${i18n.isZh ? wt.nameZh : wt.nameEn}</span>`;
        btn.addEventListener('click', () => {
          draft.windowTint = wt.id as WindowTintId;
          this.applyDraftToCar();
          this.redraw();
        });
        winGrid.appendChild(btn);
      }
      secGlass.appendChild(winGrid);
      container.appendChild(secGlass);
    } else if (this.subTab === 'effects') {
      const secLights = this.makeSection('lights', lt('lblHeadlightTint'));
      const hlGrid = document.createElement('div');
      hlGrid.className = 'dlab-grid-2';
      for (const hl of HEADLIGHT_TINT_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `dlab-swatch-btn ${draft.headlightTint === hl.id ? 'active' : ''}`;
        btn.innerHTML = `<span class="dlab-dot-sm" style="background:${hl.swatchHex ?? '#f1f5f9'}"></span><span>${i18n.isZh ? hl.nameZh : hl.nameEn}</span>`;
        btn.addEventListener('click', () => {
          draft.headlightTint = hl.id as HeadlightTintId;
          this.applyDraftToCar();
          this.host.cameraController.setMenuCameraPreset('front34');
          this.redraw();
        });
        hlGrid.appendChild(btn);
      }
      secLights.appendChild(hlGrid);
      container.appendChild(secLights);

      const secGlow = this.makeSection('underglow', lt('secUnderglow'));
      secGlow.appendChild(
        this.makeSwatchStrip(lt('glow'), UNDERGLOW_COLOR_OPTIONS, draft.underglowRgb, (rgb) => {
          draft.underglowRgb = rgb;
          this.applyDraftToCar();
          if (rgb !== null) this.host.cameraController.setMenuCameraPreset('low');
          this.redraw();
        })
      );
      container.appendChild(secGlow);

      const secFx = this.makeSection('exhaust-fx', lt('secExhaustSmoke'));
      secFx.appendChild(
        this.makeSwatchStrip(lt('flameColor'), FLAME_COLOR_OPTIONS, draft.flameRgb, (rgb) => {
          draft.flameRgb = rgb;
          this.applyDraftToCar();
          this.previewExhaust();
          this.redraw();
        })
      );
      secFx.appendChild(
        this.makeSwatchStrip(lt('smokeColor'), SMOKE_COLOR_OPTIONS, draft.smokeRgb, (rgb) => {
          draft.smokeRgb = rgb;
          this.applyDraftToCar();
          this.smokePreviewTimer = 1.4;
          this.smokeAccum = 0.028;
          this.host.cameraController.setMenuCameraPreset('rear34');
          this.redraw();
        })
      );
      container.appendChild(secFx);
    } else {
      // Pose sub-tab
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
  }

  private makeSection(id: string, title: string): HTMLElement {
    const sec = document.createElement('section');
    sec.className = 'dlab-sec';
    sec.dataset.section = id;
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
    this.importPreview = undefined;
    this.setActionPreset('idle');
    this.smokePreviewTimer = 0;
    this.flamePreviewTimer = 0;
    this.draftLoadout = null;
    this.draftCarId = '';
    this.statusToast = '';
  }
}

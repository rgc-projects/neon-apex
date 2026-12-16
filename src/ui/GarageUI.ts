import { CAR_SPECS } from '../config/cars';
import { i18n, t } from '../i18n/i18n';
import { COSMETIC_PACKS, cosmeticManager } from '../progression/CosmeticManager';
import {
  BODY_KIT_OPTIONS,
  CALIPER_COLOR_OPTIONS,
  CAMBER_OPTIONS,
  ColorSwatchOption,
  FLAME_COLOR_OPTIONS,
  HEADLIGHT_TINT_OPTIONS,
  LabeledOption,
  PAINT_FINISH_OPTIONS,
  RIM_COLOR_OPTIONS,
  RIM_STYLE_OPTIONS,
  SMOKE_COLOR_OPTIONS,
  SPOILER_OPTIONS,
  STANCE_OPTIONS,
  TIRE_STYLE_OPTIONS,
  UNDERGLOW_COLOR_OPTIONS,
  WINDOW_TINT_OPTIONS,
} from '../progression/VehicleVisualLoadout';
import { ShowroomBackdropMode } from '../vfx/ShowroomStage';

export type GarageCameraPreset = 'front34' | 'rear34' | 'side' | 'low';
type GarageTab = 'paint' | 'spoiler' | 'wheels' | 'fx';

export interface GarageCallbacks {
  getSelectedCarIndex: () => number;
  onSelectCar: (index: number) => void;
  onLoadoutChanged: (triggerRev?: boolean) => void;
  onCameraPreset: (preset: GarageCameraPreset) => void;
  onToggleAutoRotate: () => boolean;
  isAutoRotate: () => boolean;
  onRevPreview: () => void;
  getBackdrop: () => ShowroomBackdropMode;
  onBackdropChange: (mode: ShowroomBackdropMode) => void;
  onOpenChange: (open: boolean) => void;
}

/**
 * Player-Facing 360° Interactive Vehicle Customization Studio (`v2.4.0`).
 * Pure visual customization (zero physics advantage), per-car persistent loadouts,
 * responsive desktop side drawer & mobile bottom sheet.
 */
export class GarageUI {
  private readonly root: HTMLElement;
  private readonly carPillsEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly tabRowEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly camBarEl: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;

  private openState = false;
  private toast = document.createElement('div');
  private toastTimer = 0;
  private activeTab: GarageTab = 'paint';

  constructor(private readonly callbacks: GarageCallbacks) {
    const existing = document.getElementById('garage-overlay');
    if (existing) {
      this.root = existing;
    } else {
      this.root = document.createElement('div');
      this.root.id = 'garage-overlay';
      this.root.className = 'garage-overlay hidden';
      this.root.setAttribute('role', 'dialog');
      this.root.setAttribute('aria-modal', 'false');
      document.getElementById('app')?.appendChild(this.root);
    }

    this.root.innerHTML = `
      <aside class="garage-drawer">
        <div class="garage-header">
          <div class="garage-title-wrap">
            <span class="accent-bar"></span>
            <div>
              <div id="garage-car-title" class="garage-car-title">APEX-V12</div>
              <div class="garage-sub" data-i18n="garageSubtitle">外观改装工坊 · 360° 拖动环绕</div>
            </div>
          </div>
          <div class="garage-head-actions">
            <button id="btn-garage-reset" class="garage-icon-btn" type="button" data-i18n="garageReset">恢复原厂</button>
            <button id="btn-garage-close" class="garage-close-btn" type="button" aria-label="Close">✕</button>
          </div>
        </div>
        <div id="garage-car-pills" class="garage-car-pills"></div>
        <div id="garage-tabs" class="garage-tabs" role="tablist"></div>
        <div id="garage-body" class="garage-body"></div>
      </aside>
      <div id="garage-cam-bar" class="garage-cam-bar"></div>
    `;

    this.carPillsEl = this.root.querySelector('#garage-car-pills')!;
    this.titleEl = this.root.querySelector('#garage-car-title')!;
    this.tabRowEl = this.root.querySelector('#garage-tabs')!;
    this.bodyEl = this.root.querySelector('#garage-body')!;
    this.camBarEl = this.root.querySelector('#garage-cam-bar')!;
    this.resetBtn = this.root.querySelector('#btn-garage-reset') as HTMLButtonElement;
    this.closeBtn = this.root.querySelector('#btn-garage-close') as HTMLButtonElement;
    this.toast.className = 'garage-toast hidden';
    this.toast.setAttribute('role', 'status');
    this.root.appendChild(this.toast);

    this.closeBtn.addEventListener('click', () => this.close());
    this.resetBtn.addEventListener('click', () => {
      const spec = CAR_SPECS[this.callbacks.getSelectedCarIndex()];
      if (!cosmeticManager.resetLoadout(spec.id)) return this.notify(t('garageSaveFailed'));
      this.callbacks.onLoadoutChanged(true);
      this.notify(t('garageResetDone'));
    });

    i18n.subscribe(() => {
      if (this.openState) this.renderAll();
    });
    cosmeticManager.subscribe(() => {
      if (this.openState) this.renderBody();
    });
  }

  private notify(message: string): void {
    this.toast.textContent = message;
    this.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.add('hidden'), 3200);
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(initialTab?: GarageTab): void {
    if (initialTab) this.activeTab = initialTab;
    this.openState = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('garage-open');
    document.getElementById('menu-overlay')?.setAttribute('inert', '');
    this.callbacks.onOpenChange(true);
    this.renderAll();
    this.applyCameraForTab(this.activeTab);
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('garage-open');
    document.getElementById('menu-overlay')?.removeAttribute('inert');
    this.toast.classList.add('hidden');
    this.callbacks.onOpenChange(false);
  }

  public syncExternalCarChange(): void {
    if (this.openState) this.renderAll();
  }

  private applyCameraForTab(tab: GarageTab): void {
    if (tab === 'spoiler') this.callbacks.onCameraPreset('rear34');
    else if (tab === 'wheels') this.callbacks.onCameraPreset('side');
    else if (tab === 'fx') this.callbacks.onCameraPreset('low');
    else this.callbacks.onCameraPreset('front34');
  }

  private renderAll(): void {
    const idx = this.callbacks.getSelectedCarIndex();
    const spec = CAR_SPECS[idx] ?? CAR_SPECS[0];
    this.titleEl.textContent = spec.name;
    const subEl = this.root.querySelector('.garage-sub');
    if (subEl) subEl.textContent = t('garageSubtitle');
    this.resetBtn.textContent = t('garageReset');
    this.closeBtn.setAttribute('aria-label', t('garageClose'));
    this.renderCarPills(idx);
    this.renderTabs();
    this.renderBody();
    this.renderCameraBar();
  }

  private renderCarPills(selectedIdx: number): void {
    this.carPillsEl.innerHTML = '';
    CAR_SPECS.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-car-pill ${idx === selectedIdx ? 'active' : ''}`;
      btn.textContent = c.name;
      btn.addEventListener('click', () => {
        if (idx === this.callbacks.getSelectedCarIndex()) return;
        this.callbacks.onSelectCar(idx);
        this.renderAll();
      });
      this.carPillsEl.appendChild(btn);
    });
  }

  private renderTabs(): void {
    const tabs: { id: GarageTab; label: string }[] = [
      { id: 'paint', label: t('garageTabPaint') },
      { id: 'spoiler', label: t('garageTabSpoiler') },
      { id: 'wheels', label: t('garageTabWheels') },
      { id: 'fx', label: t('garageTabFx') },
    ];
    this.tabRowEl.innerHTML = '';
    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `garage-tab-btn ${this.activeTab === tab.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.activeTab === tab.id));
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        this.activeTab = tab.id;
        this.renderTabs();
        this.renderBody();
        this.applyCameraForTab(tab.id);
      });
      this.tabRowEl.appendChild(btn);
    }
  }

  private renderBody(): void {
    const spec = CAR_SPECS[this.callbacks.getSelectedCarIndex()] ?? CAR_SPECS[0];
    const loadout = cosmeticManager.getLoadout(spec.id);
    this.bodyEl.innerHTML = '';

    if (this.activeTab === 'paint') {
      // 1. Paint & Flame Packs (preserving unlock criteria)
      const sec1 = this.makeSection(t('garageSectionPack'));
      const grid1 = document.createElement('div');
      grid1.className = 'garage-option-grid';
      for (const pack of COSMETIC_PACKS) {
        const unlocked = cosmeticManager.isUnlocked(pack.id);
        const active = loadout.packId === pack.id;
        const label = i18n.isZh ? pack.nameZh : pack.nameEn;
        const hint = i18n.isZh ? pack.unlockHintZh : pack.unlockHintEn;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `garage-swatch-card ${active ? 'active' : ''} ${unlocked ? '' : 'locked'}`;
        btn.title = unlocked ? label : hint;
        btn.innerHTML = `
          <span class="garage-swatch-dot" style="background:linear-gradient(135deg, ${pack.swatchHex}, ${pack.flameHex})"></span>
          <span class="garage-swatch-name">${unlocked ? '' : '🔒 '}${label}</span>
        `;
        btn.addEventListener('click', () => {
          if (!unlocked) {
            this.notify(t('cosmeticLockedMsg', { hint }));
            return;
          }
          if (!cosmeticManager.updateLoadout(spec.id, { packId: pack.id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
        });
        grid1.appendChild(btn);
      }
      sec1.appendChild(grid1);
      this.bodyEl.appendChild(sec1);

      // 2. Paint Finish (Clearcoat / Deep Metallic / Satin / Matte)
      const sec2 = this.makeSection(t('garageSectionFinish'));
      const grid2 = document.createElement('div');
      grid2.className = 'garage-pill-grid';
      for (const fin of PAINT_FINISH_OPTIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `garage-choice-pill ${loadout.finish === fin.id ? 'active' : ''}`;
        btn.textContent = i18n.isZh ? fin.nameZh : fin.nameEn;
        btn.addEventListener('click', () => {
          if (!cosmeticManager.updateLoadout(spec.id, { finish: fin.id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
        });
        grid2.appendChild(btn);
      }
      sec2.appendChild(grid2);
      this.bodyEl.appendChild(sec2);

      // 3. Window Tint
      this.bodyEl.appendChild(
        this.makeLabeledPillSection(t('garageSectionWindowTint'), WINDOW_TINT_OPTIONS, loadout.windowTint, (id) => {
          if (!cosmeticManager.updateLoadout(spec.id, { windowTint: id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
        })
      );

      // 4. Headlight Tint
      this.bodyEl.appendChild(
        this.makeLabeledPillSection(t('garageSectionHeadlight'), HEADLIGHT_TINT_OPTIONS, loadout.headlightTint, (id) => {
          if (!cosmeticManager.updateLoadout(spec.id, { headlightTint: id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('front34');
        })
      );
    } else if (this.activeTab === 'spoiler') {
      const sec = this.makeSection(t('garageSectionSpoiler'));
      const list = document.createElement('div');
      list.className = 'garage-spoiler-list';
      for (const opt of SPOILER_OPTIONS) {
        const active = loadout.spoiler === opt.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card ${active ? 'active' : ''}`;
        card.innerHTML = `
          <div class="garage-spoiler-head">
            <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
            <span class="garage-spoiler-badge">${active ? t('garageEquipped') : t('garageSelect')}</span>
          </div>
          <div class="garage-spoiler-desc">${i18n.isZh ? opt.descZh : opt.descEn}</div>
        `;
        card.addEventListener('click', () => {
          if (!cosmeticManager.updateLoadout(spec.id, { spoiler: opt.id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('rear34');
        });
        list.appendChild(card);
      }
      sec.appendChild(list);
      this.bodyEl.appendChild(sec);

      // Aero Body Kit (Front Splitter / Side Skirts / Rear Diffuser / Canards)
      const secKit = this.makeSection(t('garageSectionBodyKit'));
      const kitList = document.createElement('div');
      kitList.className = 'garage-spoiler-list';
      for (const kit of BODY_KIT_OPTIONS) {
        const active = loadout.bodyKit === kit.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card ${active ? 'active' : ''}`;
        card.innerHTML = `
          <div class="garage-spoiler-head">
            <span class="garage-spoiler-name">${i18n.isZh ? kit.nameZh : kit.nameEn}</span>
            <span class="garage-spoiler-badge">${active ? t('garageEquipped') : t('garageSelect')}</span>
          </div>
          <div class="garage-spoiler-desc">${i18n.isZh ? kit.descZh : kit.descEn}</div>
        `;
        card.addEventListener('click', () => {
          if (!cosmeticManager.updateLoadout(spec.id, { bodyKit: kit.id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('front34');
        });
        kitList.appendChild(card);
      }
      secKit.appendChild(kitList);
      this.bodyEl.appendChild(secKit);

      const note = document.createElement('p');
      note.className = 'garage-note';
      note.textContent = t('garagePureVisualNote');
      this.bodyEl.appendChild(note);
    } else if (this.activeTab === 'wheels') {
      // 1. Swappable Forged Rim Geometry Styles
      const secRimStyle = this.makeSection(t('garageSectionRimStyle'));
      const rimList = document.createElement('div');
      rimList.className = 'garage-spoiler-list';
      for (const opt of RIM_STYLE_OPTIONS) {
        const active = loadout.rimStyle === opt.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card ${active ? 'active' : ''}`;
        card.innerHTML = `
          <div class="garage-spoiler-head">
            <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
            <span class="garage-spoiler-badge">${active ? t('garageEquipped') : t('garageSelect')}</span>
          </div>
          <div class="garage-spoiler-desc">${i18n.isZh ? opt.descZh : opt.descEn}</div>
        `;
        card.addEventListener('click', () => {
          if (!cosmeticManager.updateLoadout(spec.id, { rimStyle: opt.id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('side');
        });
        rimList.appendChild(card);
      }
      secRimStyle.appendChild(rimList);
      this.bodyEl.appendChild(secRimStyle);

      // 2. Rim Color
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(t('garageSectionRims'), RIM_COLOR_OPTIONS, loadout.rimRgb, (rgb) => {
          if (!cosmeticManager.updateLoadout(spec.id, { rimRgb: rgb })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
        })
      );

      // 3. Tire Sidewall Decal / Ring
      this.bodyEl.appendChild(
        this.makeLabeledPillSection(t('garageSectionTireStyle'), TIRE_STYLE_OPTIONS, loadout.tireStyle, (id) => {
          if (!cosmeticManager.updateLoadout(spec.id, { tireStyle: id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('side');
        })
      );

      // 4. Caliper Color
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(t('garageSectionCalipers'), CALIPER_COLOR_OPTIONS, loadout.caliperRgb, (rgb) => {
          if (!cosmeticManager.updateLoadout(spec.id, { caliperRgb: rgb })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
        })
      );

      // 5. Ride Height Stance + Negative Camber
      this.bodyEl.appendChild(
        this.makeLabeledPillSection(t('garageSectionStance'), STANCE_OPTIONS, loadout.stance, (id) => {
          if (!cosmeticManager.updateLoadout(spec.id, { stance: id })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('low');
        })
      );
      this.bodyEl.appendChild(
        this.makeLabeledPillSection(t('garageSectionCamber'), CAMBER_OPTIONS, loadout.camberDeg, (deg) => {
          if (!cosmeticManager.updateLoadout(spec.id, { camberDeg: deg })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          this.callbacks.onCameraPreset('rear34');
        })
      );
    } else {
      // FX Tab: Underglow + Nitro Flame + Drift Tire Smoke
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(t('garageSectionUnderglow'), UNDERGLOW_COLOR_OPTIONS, loadout.underglowRgb, (rgb) => {
          if (!cosmeticManager.updateLoadout(spec.id, { underglowRgb: rgb })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
          if (rgb !== null) this.callbacks.onCameraPreset('low');
        })
      );
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(t('garageSectionFlame'), FLAME_COLOR_OPTIONS, loadout.flameRgb, (rgb) => {
          if (!cosmeticManager.updateLoadout(spec.id, { flameRgb: rgb })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(true);
          this.callbacks.onCameraPreset('rear34');
        })
      );
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(t('garageSectionSmoke'), SMOKE_COLOR_OPTIONS, loadout.smokeRgb, (rgb) => {
          if (!cosmeticManager.updateLoadout(spec.id, { smokeRgb: rgb })) return this.notify(t('garageSaveFailed'));
          this.callbacks.onLoadoutChanged(false);
        })
      );
    }
  }

  private renderCameraBar(): void {
    const presets: { id: GarageCameraPreset; label: string }[] = [
      { id: 'front34', label: t('garageCamFront') },
      { id: 'rear34', label: t('garageCamRear') },
      { id: 'side', label: t('garageCamSide') },
      { id: 'low', label: t('garageCamLow') },
    ];
    this.camBarEl.innerHTML = '';

    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'garage-cam-btn';
      btn.textContent = p.label;
      btn.addEventListener('click', () => this.callbacks.onCameraPreset(p.id));
      this.camBarEl.appendChild(btn);
    }

    const spinBtn = document.createElement('button');
    spinBtn.type = 'button';
    spinBtn.className = `garage-cam-btn ${this.callbacks.isAutoRotate() ? 'active' : ''}`;
    spinBtn.textContent = t('garageAutoSpin');
    spinBtn.addEventListener('click', () => {
      const on = this.callbacks.onToggleAutoRotate();
      spinBtn.classList.toggle('active', on);
    });
    this.camBarEl.appendChild(spinBtn);

    const revBtn = document.createElement('button');
    revBtn.type = 'button';
    revBtn.className = 'garage-cam-btn rev';
    revBtn.textContent = t('garageRevEngine');
    revBtn.addEventListener('click', () => this.callbacks.onRevPreview());
    this.camBarEl.appendChild(revBtn);

    const curBg = this.callbacks.getBackdrop();
    const bgModes: { id: ShowroomBackdropMode; label: string }[] = [
      { id: 'bay', label: t('garageStageBay') },
      { id: 'dark', label: t('garageStageDark') },
      { id: 'light', label: t('garageStageLight') },
      { id: 'track', label: t('garageStageTrack') },
    ];
    for (const bg of bgModes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-cam-btn ${curBg === bg.id ? 'active' : ''}`;
      btn.dataset.garageBg = bg.id;
      btn.textContent = bg.label;
      btn.addEventListener('click', () => {
        this.callbacks.onBackdropChange(bg.id);
        this.renderCameraBar();
      });
      this.camBarEl.appendChild(btn);
    }
  }

  private makeSection(title: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'garage-section';
    const h = document.createElement('div');
    h.className = 'garage-section-title';
    h.textContent = title;
    el.appendChild(h);
    return el;
  }

  private makeLabeledPillSection<T extends string | number>(
    title: string,
    options: readonly LabeledOption<T>[],
    current: T,
    onPick: (id: T) => void
  ): HTMLElement {
    const sec = this.makeSection(title);
    const grid = document.createElement('div');
    grid.className = 'garage-pill-grid';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-choice-pill ${current === opt.id ? 'active' : ''}`;
      if (opt.swatchHex) {
        btn.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${opt.swatchHex};margin-right:6px;vertical-align:middle;box-shadow:0 0 6px ${opt.swatchHex}88"></span>${i18n.isZh ? opt.nameZh : opt.nameEn}`;
      } else {
        btn.textContent = i18n.isZh ? opt.nameZh : opt.nameEn;
      }
      btn.addEventListener('click', () => onPick(opt.id));
      grid.appendChild(btn);
    }
    sec.appendChild(grid);
    return sec;
  }

  private makeColorSwatchSection(
    title: string,
    options: readonly ColorSwatchOption[],
    currentRgb: number | null,
    onPick: (rgb: number | null) => void
  ): HTMLElement {
    const sec = this.makeSection(title);
    const grid = document.createElement('div');
    grid.className = 'garage-option-grid';
    for (const opt of options) {
      const active = currentRgb === opt.rgb;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-swatch-card ${active ? 'active' : ''}`;
      const isOff = opt.id === 'off';
      const dotStyle = isOff
        ? 'background:repeating-linear-gradient(45deg,#1e293b,#1e293b 4px,#ef4444 4px,#ef4444 6px)'
        : `background:${opt.hex};box-shadow:0 0 8px ${opt.hex}66`;
      btn.innerHTML = `
        <span class="garage-swatch-dot" style="${dotStyle}"></span>
        <span class="garage-swatch-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
      `;
      btn.addEventListener('click', () => onPick(opt.rgb));
      grid.appendChild(btn);
    }
    sec.appendChild(grid);
    return sec;
  }
}

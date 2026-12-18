import {
  buildsMatch,
  defaultBuildDockMode,
  detectBuildDockViewport,
  getSelectedBuildSlot,
  renderBuildDock,
  syncEquippedBuildToActiveSlot,
  type BuildDockViewMode,
  type BuildDockViewport,
} from './components/LookPresets';
import type { StudioThumbnailRenderer } from '../vfx/StudioThumbnailRenderer';
import { liveryControls, paintChannel, presetCards } from './components/LiveryControls';
import {
  garageCategoryIcon,
  renderCamberThumb,
  renderHeadlightThumb,
  renderMechanicalThumb,
  renderPaintFinishOrb,
  renderStanceThumb,
  renderTireStyleThumb,
  renderWindowTintThumb,
  rgbToHex,
} from './components/GaragePartThumbnails';
import { uiIcon, type UiIconName } from './components/UiIcons';
import { VehiclePerformanceStrip } from './components/VehiclePerformanceStrip';
import { performanceManager } from '../progression/PerformanceManager';
import {
  createDefaultMechanicalLoadout, MECHANICAL_PARTS, MechanicalSlot, sanitizeMechanicalLoadout,
  TUNING_KEYS, TUNING_PRESETS, tuningUnlocked, VehicleMechanicalLoadout,
} from '../progression/VehicleMechanicalLoadout';
import { CAR_SPECS } from '../config/cars';
import type { Build, SavedBuild } from '../progression/SavedBuilds';
import { i18n, t } from '../i18n/i18n';
import { COSMETIC_PACKS, cosmeticManager } from '../progression/CosmeticManager';
import {
  currencyManager,
  formatCredits,
  formatCreditsCompact,
  getPartPrice,
  PurchasableSlot,
} from '../progression/CurrencyManager';
import { getCarShopEntry } from '../progression/CarShop';
import { liveProfile } from '../progression/ProfileRepository';
import type { AchievementDef } from '../progression/AchievementCatalog';
import type { CarId } from '../progression/VehicleVisualLoadout';
import {
  evaluateCarPerformance,
  getBodyKitTradeoffTags,
  getSpoilerTradeoffTags,
  TradeoffTag,
} from '../progression/PerformanceCalculator';
import {
  BODY_KIT_OPTIONS,
  CALIPER_COLOR_OPTIONS,
  CAMBER_OPTIONS,
  createDefaultLoadout,
  ColorSwatchOption,
  EXHAUST_STYLE_OPTIONS,
  FLAME_COLOR_OPTIONS,
  HEADLIGHT_TINT_OPTIONS,
  isValidCarId,
  LabeledOption,
  PAINT_FINISH_OPTIONS,
  RIM_COLOR_OPTIONS,
  RIM_STYLE_OPTIONS,
  SMOKE_COLOR_OPTIONS,
  SPOILER_OPTIONS,
  STANCE_OPTIONS,
  TIRE_STYLE_OPTIONS,
  UNDERGLOW_COLOR_OPTIONS,
  VehicleVisualLoadout,
  WINDOW_TINT_OPTIONS,
} from '../progression/VehicleVisualLoadout';
import { ShowroomBackdropMode } from '../vfx/ShowroomStage';

export type GarageCameraPreset = 'front34' | 'rear34' | 'side' | 'low';
type WorkshopMode = 'paint' | 'aero' | 'wheels' | 'performance' | 'tuning';
type CategoryId =
  | MechanicalSlot
  | 'spoiler'
  | 'exhaustStyle'
  | 'livery'
  | 'bodyKit'
  | 'rimStyle'
  | 'rimColor'
  | 'tireStyle'
  | 'caliper'
  | 'stance'
  | 'pack'
  | 'finish'
  | 'glass'
  | 'lights'
  | 'fx';

interface CategoryDef {
  id: CategoryId;
  mode: WorkshopMode;
  labelKey: Parameters<typeof t>[0];
  cam: GarageCameraPreset;
}

const CATEGORIES: readonly CategoryDef[] = [
  { id: 'pack', mode: 'paint', labelKey: 'garageCatPack', cam: 'front34' },
  { id: 'livery', mode: 'paint', labelKey: 'garageCatLivery', cam: 'front34' },
  { id: 'finish', mode: 'paint', labelKey: 'garageCatFinish', cam: 'front34' },
  { id: 'glass', mode: 'paint', labelKey: 'garageCatGlass', cam: 'front34' },
  { id: 'lights', mode: 'paint', labelKey: 'garageCatLights', cam: 'front34' },
  { id: 'fx', mode: 'paint', labelKey: 'garageCatFx', cam: 'low' },

  { id: 'spoiler', mode: 'aero', labelKey: 'garageCatSpoiler', cam: 'rear34' },
  { id: 'bodyKit', mode: 'aero', labelKey: 'garageCatBodyKit', cam: 'front34' },
  { id: 'exhaustStyle', mode: 'aero', labelKey: 'garageCatPipes', cam: 'rear34' },

  { id: 'rimStyle', mode: 'wheels', labelKey: 'garageCatRimStyle', cam: 'side' },
  { id: 'rimColor', mode: 'wheels', labelKey: 'garageCatRimColor', cam: 'side' },
  { id: 'tireStyle', mode: 'wheels', labelKey: 'garageCatTire', cam: 'side' },
  { id: 'caliper', mode: 'wheels', labelKey: 'garageCatCaliper', cam: 'side' },
  { id: 'stance', mode: 'wheels', labelKey: 'garageCatStance', cam: 'low' },

  { id: 'engine', mode: 'performance', labelKey: 'slotEngine', cam: 'front34' },
  { id: 'aspiration', mode: 'performance', labelKey: 'slotAspiration', cam: 'front34' },
  { id: 'exhaust', mode: 'performance', labelKey: 'slotExhaust', cam: 'rear34' },
  { id: 'tires', mode: 'performance', labelKey: 'slotTires', cam: 'side' },
  { id: 'transmission', mode: 'performance', labelKey: 'slotTransmission', cam: 'front34' },
  { id: 'nitro', mode: 'performance', labelKey: 'slotNitro', cam: 'rear34' },
];

export interface GarageCallbacks {
  studio: StudioThumbnailRenderer;
  getSelectedCarIndex: () => number;
  onSelectCar: (index: number) => void;
  onLoadoutChanged: (triggerRev?: boolean) => void;
  onPreviewLoadout?: (loadout: VehicleVisualLoadout, triggerRev?: boolean) => void;
  onCameraPreset: (preset: GarageCameraPreset) => void;
  onToggleAutoRotate: () => boolean;
  isAutoRotate: () => boolean;
  onToggleWheelSpin: () => boolean;
  isWheelSpinEnabled: () => boolean;
  onTestDrive: (visual: VehicleVisualLoadout, mech: VehicleMechanicalLoadout, restore?: () => void) => void;
  onRevPreview: () => void;
  onExhaustPreview: () => void;
  getBackdrop: () => ShowroomBackdropMode;
  onBackdropChange: (mode: ShowroomBackdropMode) => void;
  onOpenChange: (open: boolean) => void;
  onRequestBuyCar?: (carId: CarId) => void;
  onAchievementsUnlocked?: (list: AchievementDef[]) => void;
}

/**
 * Garage 2.0 — Focus-Navigation Customization Studio with CR Economy & Live Stat Comparison Card.
 * - Eliminates the stacked button wall via Workshop Mode -> Icon Category Rail -> Single-Category Detail Pane.
 * - Live Preview-Before-Buy: unowned parts preview immediately on the 3D car with blue/red PI & stat deltas,
 *   then purchase atomically via CurrencyManager with permanent per-car ownership.
 */
export class GarageUI {
  private readonly root: HTMLElement;
  private readonly carSwitchHostEl: HTMLElement;
  private readonly carDropdownEl: HTMLElement;
  private readonly buildsDockEl: HTMLElement;
  private readonly modeRowEl: HTMLElement;
  private readonly catRailEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly strip = new VehiclePerformanceStrip();
  private readonly primaryActionsEl: HTMLElement;
  private readonly buyBtn: HTMLButtonElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly driveBtn: HTMLButtonElement;
  private readonly shareBtn: HTMLButtonElement;
  private readonly camBarEl: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;

  private openState = false;
  private carMenuOpen = false;
  private dockViewport: BuildDockViewport = detectBuildDockViewport();
  private dockMode: BuildDockViewMode = defaultBuildDockMode(this.dockViewport);
  private activeCamPreset: GarageCameraPreset = 'front34';
  private camBarMenu: 'cam' | 'bg' | null = null;
  private toast = document.createElement('div');
  private toastTimer = 0;
  private activeMode: WorkshopMode = 'paint';
  private activeCategory: CategoryId = 'pack';
  private previewLoadout: VehicleVisualLoadout | null = null;
  private previewMech: VehicleMechanicalLoadout | null = null;

  constructor(private readonly callbacks: GarageCallbacks) {
    const existing = document.getElementById('garage-overlay');
    if (existing) {
      this.root = existing;
    } else {
      this.root = document.createElement('div');
      this.root.id = 'garage-overlay';
      this.root.className = 'garage-overlay hidden';
      this.root.setAttribute('role', 'region');
      this.root.setAttribute('aria-label', 'Customization Workshop');
      document.getElementById('app')?.appendChild(this.root);
    }

    this.root.innerHTML = `
      <aside class="garage-drawer garage-v2-drawer">
        <div class="garage-v3-carbar">
          <div id="garage-car-switcher" class="garage-car-switcher"></div>
          <button id="btn-garage-reset" class="garage-icon-btn garage-reset-btn" type="button" data-i18n="garageReset"></button>
        </div>
        <div id="garage-car-dropdown" class="garage-car-dropdown hidden" role="listbox"></div>
        <div id="garage-tabs" class="garage-tabs garage-v2-modes" role="tablist"></div>
        <div class="garage-v2-workspace">
          <nav id="garage-cat-rail" class="garage-cat-rail"></nav>
          <div id="garage-body" class="garage-body"></div>
        </div>
      </aside>
      <aside id="garage-builds-dock" class="garage-builds-dock glass-panel"></aside>
      <aside class="garage-right-dock glass-panel">
        <div id="garage-perf-strip"></div>
        <div class="garage-actions">
          <div class="garage-actions-primary">
            <button id="btn-garage-buy-preview" type="button"></button>
            <button id="btn-garage-revert-preview" type="button"></button>
          </div>
          <div class="garage-actions-secondary">
            <button id="btn-garage-test-drive" type="button"></button>
            <button id="btn-garage-share" type="button"></button>
          </div>
        </div>
      </aside>
      <div id="garage-cam-bar" class="garage-cam-bar"></div>
    `;

    this.carSwitchHostEl = this.root.querySelector('#garage-car-switcher')!;
    this.carDropdownEl = this.root.querySelector('#garage-car-dropdown')!;
    this.buildsDockEl = this.root.querySelector('#garage-builds-dock')!;
    this.modeRowEl = this.root.querySelector('#garage-tabs')!;
    this.catRailEl = this.root.querySelector('#garage-cat-rail')!;
    this.bodyEl = this.root.querySelector('#garage-body')!;
    this.root.querySelector('#garage-perf-strip')!.appendChild(this.strip.root);
    this.primaryActionsEl = this.root.querySelector('.garage-actions-primary')!;
    this.buyBtn = this.root.querySelector('#btn-garage-buy-preview')!;
    this.undoBtn = this.root.querySelector('#btn-garage-revert-preview')!;
    this.driveBtn = this.root.querySelector('#btn-garage-test-drive')!;
    this.shareBtn = this.root.querySelector('#btn-garage-share')!;
    this.camBarEl = this.root.querySelector('#garage-cam-bar')!;
    this.resetBtn = this.root.querySelector('#btn-garage-reset') as HTMLButtonElement;
    this.toast.className = 'garage-toast hidden';
    this.toast.setAttribute('role', 'status');
    this.root.appendChild(this.toast);

    document.addEventListener('pointerdown', (e) => {
      const target = e.target as Node | null;
      if (this.carMenuOpen && !(target && (this.carDropdownEl.contains(target) || this.carSwitchHostEl.contains(target)))) {
        this.setCarMenuOpen(false);
      }
      if (this.camBarMenu && !(target && this.camBarEl.contains(target))) {
        this.camBarMenu = null;
        this.renderCameraBar();
      }
      if (this.dockViewport === 'compact-landscape' && this.dockMode === 'expanded' && !(target && this.buildsDockEl.contains(target))) {
        this.dockMode = 'strip';
        this.renderBuildControls();
      }
    });

    window.addEventListener('resize', () => {
      if (!this.openState) return;
      const nextVp = detectBuildDockViewport();
      if (nextVp !== this.dockViewport) {
        this.dockViewport = nextVp;
        this.dockMode = defaultBuildDockMode(nextVp);
        this.renderBuildControls();
      }
    });

    this.resetBtn.addEventListener('click', () => {
      this.setPreview(createDefaultLoadout(), createDefaultMechanicalLoadout(), true);
      this.renderBody();
    });
    this.buyBtn.addEventListener('click', () => this.commitActiveSlot());
    this.undoBtn.addEventListener('click', () => {
      this.clearPreview(true);
      this.renderAll();
    });
    this.driveBtn.addEventListener('click', () => this.callbacks.onTestDrive(this.getActiveLoadout(), this.getActiveMech()));
    this.shareBtn.addEventListener('click', async () => {
      const { openSharePanel } = await import('./components/SharePanel');
      const carId = this.getCurrentSpec().id;
      if (!this.openState || !isValidCarId(carId)) return;
      const current = { carId, visual: this.getActiveLoadout(), mech: this.getActiveMech() };
      const show = (build: Build) => {
        if (build.carId !== this.getCurrentSpec().id) this.callbacks.onSelectCar(CAR_SPECS.findIndex(c => c.id === build.carId));
        this.setPreview(build.visual, build.mech);
        this.renderAll();
      };
      const restore = () => show(current);
      openSharePanel(this.root.querySelector('.garage-drawer')!, current, {
        preview: show, restore,
        saved: build => {
          const spec = CAR_SPECS.find(c => c.id === build.carId)!;
          this.callbacks.studio.preset(spec, build.visual, true);
          this.renderBuildControls();
        },
        applied: (_, message) => {
          this.clearPreview(true);
          const newly = liveProfile?.evaluateAchievements() ?? [];
          if (newly.length) this.callbacks.onAchievementsUnlocked?.(newly);
          this.renderAll();
          this.notify(message);
        },
        drive: build => this.callbacks.onTestDrive(build.visual, build.mech, restore),
      });
    });
    i18n.subscribe(() => { if (this.openState) this.renderAll(); });
    currencyManager.subscribe(() => {
      if (this.openState) this.updateStrip();
    });
    liveProfile?.onShopChange(() => {
      if (this.openState) this.renderAll();
    });
  }

  private notify(message: string): void {
    this.toast.textContent = message;
    this.toast.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.add('hidden'), 3200);
  }

  private getCurrentSpec() {
    return CAR_SPECS[this.callbacks.getSelectedCarIndex()] ?? CAR_SPECS[0];
  }

  private getActiveLoadout(): VehicleVisualLoadout {
    const spec = this.getCurrentSpec();
    if (this.previewLoadout) {
      return this.previewLoadout;
    }
    return cosmeticManager.getLoadout(spec.id);
  }

  private clearPreview(restoreVisual = true): void {
    const hadPreview = this.previewLoadout !== null || this.previewMech !== null;
    this.previewLoadout = null;
    this.previewMech = null;
    if (hadPreview && restoreVisual) {
      this.callbacks.onLoadoutChanged(false);
    }
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(initialTab?: 'paint' | 'spoiler' | 'wheels' | 'fx'): void {
    if (initialTab === 'paint') {
      this.activeMode = 'paint';
      this.activeCategory = 'pack';
    } else if (initialTab === 'fx') {
      this.activeMode = 'paint';
      this.activeCategory = 'fx';
    } else if (initialTab === 'wheels') {
      this.activeMode = 'wheels';
      this.activeCategory = 'rimStyle';
    } else if (initialTab === 'spoiler') {
      this.activeMode = 'aero';
      this.activeCategory = 'spoiler';
    }

    this.previewLoadout = null;
    this.previewMech = null;
    this.dockViewport = detectBuildDockViewport();
    this.dockMode = defaultBuildDockMode(this.dockViewport);
    this.openState = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('garage-open');
    document.getElementById('menu-overlay')?.setAttribute('inert', '');
    this.callbacks.onOpenChange(true);
    const cat = CATEGORIES.find((c) => c.id === this.activeCategory);
    if (cat) this.callbacks.onCameraPreset(cat.cam);
    this.renderAll();
  }

  public close(): void {
    if (!this.openState) return;
    this.setCarMenuOpen(false);
    this.clearPreview(true);
    this.openState = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('garage-open');
    document.getElementById('menu-overlay')?.removeAttribute('inert');
    this.toast.classList.add('hidden');
    this.callbacks.studio.cancelHiddenJobs();
    this.callbacks.onOpenChange(false);
  }

  private setCarMenuOpen(open: boolean): void {
    this.carMenuOpen = open;
    this.carDropdownEl.classList.toggle('hidden', !open);
    this.carSwitchHostEl.querySelector('.gcs-center')?.classList.toggle('open', open);
  }

  private renderBuildControls(preserveFocusedInput = false): void {
    const spec = this.getCurrentSpec();
    if (!isValidCarId(spec.id)) {
      this.buildsDockEl.classList.add('hidden');
      this.buildsDockEl.replaceChildren();
      return;
    }
    this.buildsDockEl.classList.remove('hidden');
    const nextVp = detectBuildDockViewport();
    if (nextVp !== this.dockViewport) {
      this.dockViewport = nextVp;
      this.dockMode = defaultBuildDockMode(nextVp);
    }
    if (preserveFocusedInput && this.buildsDockEl.contains(document.activeElement)) return;
    const equippedVisual = cosmeticManager.getLoadout(spec.id);
    const equippedMech = performanceManager.getLoadout(spec.id, equippedVisual);
    renderBuildDock(this.buildsDockEl, {
      studio: this.callbacks.studio,
      spec,
      current: { carId: spec.id, visual: this.getActiveLoadout(), mech: this.getActiveMech() },
      equipped: { carId: spec.id, visual: equippedVisual, mech: equippedMech },
      viewport: this.dockViewport,
      mode: this.dockMode,
      onModeChange: (nextMode) => {
        this.dockMode = nextMode;
        this.renderBuildControls();
      },
      onSelectSaved: (saved: SavedBuild, slotIndex: number) => {
        const carOwned = liveProfile ? liveProfile.isCarOwned(spec.id) : true;
        const { totalCost } = currencyManager.calculateMissingPartsCost(spec.id, saved.visual, saved.mech);
        if (carOwned && totalCost === 0) {
          const res = currencyManager.checkout(spec.id, saved.visual, saved.mech);
          if (res.ok) {
            this.previewLoadout = null;
            this.previewMech = null;
            this.callbacks.onLoadoutChanged(true);
            this.notify(t('lookEquippedToast', { n: slotIndex + 1, name: saved.name }));
            this.renderAll();
            return;
          }
        }
        // Unowned car or build contains unowned parts: preview so user can buy & save in one click
        this.setPreview(saved.visual, saved.mech);
        this.renderAll();
      },
      onResetToStock: (slotIndex: number) => {
        const defaultVisual = createDefaultLoadout();
        const defaultMech = createDefaultMechanicalLoadout();
        currencyManager.checkout(spec.id, defaultVisual, defaultMech);
        this.previewLoadout = null;
        this.previewMech = null;
        this.callbacks.onLoadoutChanged(true);
        this.notify(t('lookResetSlotToast', { n: slotIndex + 1 }));
        this.renderAll();
      },
      onChanged: () => {
        this.renderBuildControls();
        this.syncEquipButtonLabel();
      },
      onNotify: (msg: string) => this.notify(msg),
    });
  }

  private commitActiveSlot(): void {
    const spec = this.getCurrentSpec();
    const carId = spec.id;
    if (liveProfile && !liveProfile.isCarOwned(carId) && isValidCarId(carId)) {
      this.callbacks.onRequestBuyCar?.(carId);
      return;
    }
    const prevEquippedVisual = cosmeticManager.getLoadout(carId);
    const prevEquippedMech = performanceManager.getLoadout(carId, prevEquippedVisual);
    const nextVisual = this.getActiveLoadout();
    const nextMech = this.getActiveMech();
    const res = currencyManager.checkout(carId, nextVisual, nextMech);
    if (!res.ok) {
      this.notify(res.reason === 'insufficient'
        ? t('garageInsufficientCr', { need: formatCredits(res.totalCost - currencyManager.getBalance()) })
        : t('garageSaveFailed'));
      return;
    }
    const synced = isValidCarId(carId)
      ? syncEquippedBuildToActiveSlot(
          this.callbacks.studio,
          spec,
          { carId, visual: nextVisual, mech: nextMech },
          { carId, visual: prevEquippedVisual, mech: prevEquippedMech }
        )
      : null;
    this.clearPreview(true);
    if (synced) {
      const toastKey = res.totalCost > 0
        ? synced.created ? 'garageBuySavedToast' : 'garageBuyUpdatedToast'
        : synced.created ? 'garageEquipSavedToast' : 'garageEquipUpdatedToast';
      this.notify(t(toastKey, {
        cost: formatCredits(res.totalCost),
        n: synced.slotIndex + 1,
        name: synced.saved.name,
      }));
    } else {
      this.notify(t('garagePurchaseDone', { cost: formatCredits(res.totalCost) }));
    }
    const newly = liveProfile?.evaluateAchievements() ?? [];
    if (newly.length) this.callbacks.onAchievementsUnlocked?.(newly);
    this.renderAll();
  }

  public syncExternalCarChange(): void {
    if (!this.openState) return;
    this.previewLoadout = null;
    this.previewMech = null;
    this.renderAll();
  }

  public getActiveMech(): VehicleMechanicalLoadout {
    return this.previewMech ?? performanceManager.getLoadout(this.getCurrentSpec().id, this.getActiveLoadout());
  }

  private setPreview(visual: VehicleVisualLoadout, mech: VehicleMechanicalLoadout, rev = false): void {
    this.previewLoadout = visual;
    this.previewMech = sanitizeMechanicalLoadout(mech, visual);
    this.callbacks.onPreviewLoadout?.(visual, rev);
    this.updateStrip();
  }

  private pickPurchasable<K extends PurchasableSlot & keyof VehicleVisualLoadout>(
    slot: K, value: VehicleVisualLoadout[K], cam?: GarageCameraPreset, triggerRev = false
  ): void {
    this.setPreview({ ...this.getActiveLoadout(), [slot]: value }, this.getActiveMech(), triggerRev);
    if (cam) {
      this.callbacks.onCameraPreset(cam);
      this.camBarEl.querySelector('#btn-garage-auto-spin')?.classList.toggle('active', this.callbacks.isAutoRotate());
    }
    this.renderBody();
  }

  // The test-drive session borrows this exact draft and leaves the editor mounted.
  public suspendForDrive(suspend: boolean): void {
    this.openState = !suspend;
    this.root.classList.toggle('hidden', suspend);
    document.body.classList.toggle('garage-open', !suspend);
    this.callbacks.onOpenChange(!suspend);
    if (!suspend) {
      this.callbacks.onPreviewLoadout?.(this.getActiveLoadout());
      this.callbacks.onCameraPreset(CATEGORIES.find(c => c.id === this.activeCategory)?.cam ?? 'front34');
    }
  }

  private renderAll(): void {
    const idx = this.callbacks.getSelectedCarIndex();
    this.resetBtn.hidden = false;
    this.resetBtn.innerHTML = `${uiIcon('reset', 13)} <span>${t('garageReset')}</span>`;
    this.resetBtn.title = t('garageReset');
    this.undoBtn.textContent = t('garageRevertPreview');
    this.driveBtn.innerHTML = `${uiIcon('flag', 13)} ${t('garageDrive')}`;
    this.shareBtn.innerHTML = `${uiIcon('share', 13)} ${t('shareOpen')}`;
    this.renderCarSwitcher(idx);
    this.renderBuildControls();
    this.renderModes();
    this.renderCategoryRail();
    this.renderBody();
    this.updateStrip();
    this.renderCameraBar();
  }

  private renderCarSwitcher(selectedIdx: number): void {
    const car = CAR_SPECS[selectedIdx] ?? CAR_SPECS[0];
    const loadout = this.getActiveLoadout();
    const mech = this.getActiveMech();
    const ev = evaluateCarPerformance(car, loadout, mech);
    const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;

    this.carSwitchHostEl.innerHTML = `
      <button type="button" class="gcs-step" data-dir="-1" aria-label="Previous car">${uiIcon('chevronLeft', 15)}</button>
      <button type="button" class="gcs-center ${this.carMenuOpen ? 'open' : ''}" aria-haspopup="listbox" aria-expanded="${this.carMenuOpen}">
        <img class="gcs-thumb" src="${import.meta.env.BASE_URL}images/cars/${car.id}.webp" alt="" />
        <span class="gcs-info">
          <b class="gcs-name">${car.name}</b>
          <span class="gcs-meta">
            <span class="car-rank-pill" data-rank="${ev.carClass}">${ev.carClass} ${ev.pi}</span>
            <span class="gcs-idx mono">${selectedIdx + 1}/${CAR_SPECS.length}${owned ? '' : ' · 🔒'}</span>
          </span>
        </span>
        <span class="gcs-caret">${uiIcon('chevronDown', 14)}</span>
      </button>
      <button type="button" class="gcs-step" data-dir="1" aria-label="Next car">${uiIcon('chevronRight', 15)}</button>
    `;

    const switchTo = (nextIdx: number) => {
      const wrapped = (nextIdx + CAR_SPECS.length) % CAR_SPECS.length;
      if (wrapped === this.callbacks.getSelectedCarIndex()) return;
      this.setCarMenuOpen(false);
      this.clearPreview(false);
      this.callbacks.onSelectCar(wrapped);
      this.renderAll();
    };

    this.carSwitchHostEl.querySelectorAll<HTMLButtonElement>('.gcs-step').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.dir) || 1;
        switchTo(selectedIdx + dir);
      });
    });
    this.carSwitchHostEl.querySelector('.gcs-center')?.addEventListener('click', () => {
      this.setCarMenuOpen(!this.carMenuOpen);
    });

    this.carDropdownEl.innerHTML = '';
    CAR_SPECS.forEach((c, idx) => {
      const isOwned = liveProfile ? liveProfile.isCarOwned(c.id) : true;
      const cLoad = cosmeticManager.getLoadout(c.id);
      const cMech = performanceManager.getLoadout(c.id, cLoad);
      const cEv = evaluateCarPerformance(c, cLoad, cMech);
      const item = document.createElement('button');
      item.type = 'button';
      item.role = 'option';
      item.className = `gcd-item ${idx === selectedIdx ? 'active' : ''} ${isOwned ? '' : 'locked'}`;
      item.setAttribute('aria-selected', String(idx === selectedIdx));
      item.innerHTML = `
        <img class="gcd-thumb" src="${import.meta.env.BASE_URL}images/cars/${c.id}.webp" alt="" />
        <span class="gcd-main">
          <b>${c.name}</b>
          <small>${i18n.getCarArchetype(c)}</small>
        </span>
        <span class="car-rank-pill" data-rank="${cEv.carClass}">${cEv.carClass} ${cEv.pi}</span>
        <span class="gcd-state ${isOwned ? 'owned' : 'locked'}">
          ${isOwned ? uiIcon('check', 12) + ' ' + t('garageOwnedShort') : uiIcon('lock', 12) + ' ' + formatCreditsCompact(getCarShopEntry(c.id).price, i18n.isZh)}
        </span>
      `;
      item.addEventListener('click', () => switchTo(idx));
      this.carDropdownEl.appendChild(item);
    });
  }

  private renderModes(): void {
    const modes: { id: WorkshopMode; icon: UiIconName; label: string }[] = [
      { id: 'paint', icon: 'paint', label: t('garageModePaint') },
      { id: 'aero', icon: 'aero', label: t('garageModeAero') },
      { id: 'wheels', icon: 'wheel', label: t('garageModeWheels') },
      { id: 'performance', icon: 'wrench', label: t('garageModePerf') },
      { id: 'tuning', icon: 'sliders', label: t('garageModeTune') },
    ];
    this.modeRowEl.innerHTML = '';
    for (const m of modes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.dataset.mode = m.id;
      btn.className = `garage-tab-btn ${this.activeMode === m.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.activeMode === m.id));
      btn.innerHTML = `${uiIcon(m.icon, 13)} <span>${m.label}</span>`;
      btn.addEventListener('click', () => {
        this.activeMode = m.id;
        this.bodyEl.scrollTop = 0;
        this.catRailEl.scrollTop = 0;
        const firstCat = CATEGORIES.find((c) => c.mode === m.id);
        if (firstCat) {
          this.activeCategory = firstCat.id;
          this.activeCamPreset = firstCat.cam;
          this.callbacks.onCameraPreset(firstCat.cam);
          this.renderCameraBar();
        }
        this.renderModes();
        this.renderCategoryRail();
        this.renderBody();
      });
      this.modeRowEl.appendChild(btn);
    }
  }

  private renderCategoryRail(): void {
    const cats = CATEGORIES.filter((c) => c.mode === this.activeMode);
    if (!cats.some((c) => c.id === this.activeCategory) && cats[0]) {
      this.activeCategory = cats[0].id;
    }
    this.catRailEl.innerHTML = '';
    this.catRailEl.hidden = !cats.length;
    this.bodyEl.classList.toggle('tuning', !cats.length);
    for (const cat of cats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.category = cat.id;
      btn.className = `garage-cat-btn ${this.activeCategory === cat.id ? 'active' : ''}`;
      btn.innerHTML = `<span class="garage-cat-ico">${garageCategoryIcon(cat.id)}</span><span class="garage-cat-lbl">${t(cat.labelKey)}</span>`;
      btn.addEventListener('click', () => {
        this.activeCategory = cat.id;
        this.bodyEl.scrollTop = 0;
        this.renderCategoryRail();
        this.renderBody();
        this.activeCamPreset = cat.cam;
        this.callbacks.onCameraPreset(cat.cam);
        this.renderCameraBar();
      });
      this.catRailEl.appendChild(btn);
    }
  }

  private renderPriceBadge(
    carId: string,
    slot: PurchasableSlot,
    val: string | number | null,
    isEquipped: boolean,
    isPreview: boolean
  ): string {
    if (isPreview && !isEquipped) {
      const price = getPartPrice(slot, val);
      const owned = currencyManager.isOwned(carId, slot, val);
      return owned
        ? `<span class="garage-price-pill owned">${t('garagePreviewing')}</span>`
        : `<span class="garage-price-pill price">💰 ${formatCredits(price)}</span>`;
    }
    if (isEquipped) return `<span class="garage-price-pill equipped">✓ ${t('garageEquipped')}</span>`;
    if (currencyManager.isOwned(carId, slot, val)) {
      return `<span class="garage-price-pill owned">${t('garageOwned')}</span>`;
    }
    return `<span class="garage-price-pill price">💰 ${formatCredits(getPartPrice(slot, val))}</span>`;
  }

  private renderTradeoffPills(tags: readonly TradeoffTag[]): string {
    if (tags.length === 0) return '';
    return `<div class="garage-tradeoff-row">${tags
      .map(
        (tg) =>
          `<span class="garage-delta-tag ${tg.positive ? 'pos' : 'neg'}">${i18n.isZh ? tg.labelZh : tg.labelEn}</span>`
      )
      .join('')}</div>`;
  }

  private renderBody(): void {
    const spec = this.getCurrentSpec();
    const saved = cosmeticManager.getLoadout(spec.id);
    const active = this.getActiveLoadout();
    const activePack = cosmeticManager.getPackById(active.packId);
    const liveBaseHex = rgbToHex(active.primaryRgb ?? activePack.primaryColor ?? spec.primaryColor);
    this.bodyEl.innerHTML = '';

    if (this.activeMode === 'tuning') return this.renderTuning();
    if (this.activeMode === 'performance') return this.renderMechanical(this.activeCategory as MechanicalSlot);
    if (this.activeCategory === 'spoiler') {
      const sec = this.makeSection(t('garageSectionSpoiler'));
      const list = document.createElement('div');
      list.className = 'garage-spoiler-list';
      for (const opt of SPOILER_OPTIONS) {
        const isActive = active.spoiler === opt.id;
        const isSaved = saved.spoiler === opt.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card gp-card-row ${isActive ? 'active' : ''}`;
        card.innerHTML = `<div class="gp-card-top">
          ${this.callbacks.studio.part(spec, active, 'spoiler', opt.id)}
          <div class="gp-card-title-col">
              <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
              ${this.renderPriceBadge(spec.id, 'spoiler', opt.id, isSaved && isActive, isActive && !isSaved)}
            </div></div>
          <div class="gp-card-foot">
            <div class="garage-spoiler-desc">${i18n.isZh ? opt.descZh : opt.descEn}</div>
            ${this.renderTradeoffPills(getSpoilerTradeoffTags(opt.id))}
          </div>
        `;
        card.addEventListener('click', () => this.pickPurchasable('spoiler', opt.id, 'rear34'));
        list.appendChild(card);
      }
      sec.appendChild(list);
      this.bodyEl.appendChild(sec);
      const note = document.createElement('p');
      note.className = 'garage-note';
      note.textContent = t('garageAeroNote');
      this.bodyEl.appendChild(note);
    } else if (this.activeCategory === 'exhaustStyle') {
      this.bodyEl.append(
        this.makePricedOptionCards(
          t('garageCatPipes'),
          'exhaustStyle',
          EXHAUST_STYLE_OPTIONS,
          active.exhaustStyle,
          saved.exhaustStyle,
          (id) => {
            this.pickPurchasable('exhaustStyle', id, id === 'dual-side-exit' ? 'side' : 'rear34');
            this.callbacks.onExhaustPreview();
          },
          (id) => this.callbacks.studio.part(spec, active, 'exhaustStyle', id)
        )
      );
    } else if (this.activeCategory === 'bodyKit') {
      const sec = this.makeSection(t('garageSectionBodyKit'));
      const list = document.createElement('div');
      list.className = 'garage-spoiler-list';
      for (const kit of BODY_KIT_OPTIONS) {
        const isActive = active.bodyKit === kit.id;
        const isSaved = saved.bodyKit === kit.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card gp-card-row ${isActive ? 'active' : ''}`;
        card.innerHTML = `<div class="gp-card-top">
          ${this.callbacks.studio.part(spec, active, 'bodyKit', kit.id)}
          <div class="gp-card-title-col">
              <span class="garage-spoiler-name">${i18n.isZh ? kit.nameZh : kit.nameEn}</span>
              ${this.renderPriceBadge(spec.id, 'bodyKit', kit.id, isSaved && isActive, isActive && !isSaved)}
            </div></div>
          <div class="gp-card-foot">
            <div class="garage-spoiler-desc">${i18n.isZh ? kit.descZh : kit.descEn}</div>
            ${this.renderTradeoffPills(getBodyKitTradeoffTags(kit.id))}
          </div>
        `;
        card.addEventListener('click', () => this.pickPurchasable('bodyKit', kit.id, 'front34'));
        list.appendChild(card);
      }
      sec.appendChild(list);
      this.bodyEl.appendChild(sec);
    } else if (this.activeCategory === 'rimStyle') {
      const sec = this.makeSection(t('garageSectionRimStyle'));
      const list = document.createElement('div');
      list.className = 'garage-spoiler-list';
      for (const opt of RIM_STYLE_OPTIONS) {
        const isActive = active.rimStyle === opt.id;
        const isSaved = saved.rimStyle === opt.id;
        const card = document.createElement('button');
        card.dataset.part = opt.id;
        card.type = 'button';
        card.className = `garage-spoiler-card gp-card-row ${isActive ? 'active' : ''}`;
        card.innerHTML = `<div class="gp-card-top">
          ${this.callbacks.studio.part(spec, active, 'rimStyle', opt.id)}
          <div class="gp-card-title-col">
              <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
              ${this.renderPriceBadge(spec.id, 'rimStyle', opt.id, isSaved && isActive, isActive && !isSaved)}
            </div></div>
          <div class="gp-card-foot">
            <div class="garage-spoiler-desc">${i18n.isZh ? opt.descZh : opt.descEn}</div>
          </div>
        `;
        card.addEventListener('click', () => this.pickPurchasable('rimStyle', opt.id, 'side'));
        list.appendChild(card);
      }
      sec.appendChild(list);
      this.bodyEl.appendChild(sec);
    } else if (this.activeCategory === 'rimColor') {
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(
          t('garageSectionRims'),
          'rimRgb',
          RIM_COLOR_OPTIONS,
          active.rimRgb,
          saved.rimRgb,
          (rgb) => this.pickPurchasable('rimRgb', rgb, 'side')
        )
      );
    } else if (this.activeCategory === 'tireStyle') {
      this.bodyEl.appendChild(
        this.makePricedOptionCards(
          t('garageSectionTireStyle'),
          'tireStyle',
          TIRE_STYLE_OPTIONS,
          active.tireStyle,
          saved.tireStyle,
          (id) => this.pickPurchasable('tireStyle', id, 'side'),
          (id) => renderTireStyleThumb(id)
        )
      );
    } else if (this.activeCategory === 'caliper') {
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(
          t('garageSectionCalipers'),
          'caliperRgb',
          CALIPER_COLOR_OPTIONS,
          active.caliperRgb,
          saved.caliperRgb,
          (rgb) => this.pickPurchasable('caliperRgb', rgb, 'side')
        )
      );
    } else if (this.activeCategory === 'stance') {
      // Strictly separated visual cards for Ride Height vs Camber!
      this.bodyEl.appendChild(
        this.makeSegmentedCard(
          t('garageSectionStance'),
          'stance',
          STANCE_OPTIONS,
          active.stance,
          saved.stance,
          (id) => this.pickPurchasable('stance', id, 'low'),
          (id) => renderStanceThumb(id)
        )
      );
      this.bodyEl.appendChild(
        this.makeSegmentedCard(
          t('garageSectionCamber'),
          'camberDeg',
          CAMBER_OPTIONS,
          active.camberDeg,
          saved.camberDeg,
          (deg) => this.pickPurchasable('camberDeg', deg, 'rear34'),
          (deg) => renderCamberThumb(deg)
        )
      );
    } else if (this.activeCategory === 'pack') {
      const presets = this.makeSection(t('liveryPresets'));
      presets.append(presetCards(active,patch => {
        this.setPreview({ ...this.getActiveLoadout(), ...patch },this.getActiveMech());
        this.callbacks.onCameraPreset(patch.liveryPattern === 'circuit-number' ? 'side' : 'front34');
        this.renderBody();
      }));
      this.bodyEl.append(presets);
      const sec = this.makeSection(t('garageSectionPack'));
      const grid = document.createElement('div');
      grid.className = 'garage-option-grid';
      for (const pack of COSMETIC_PACKS) {
        const unlocked = cosmeticManager.isUnlocked(pack.id);
        const isActive = active.packId === pack.id;
        const label = i18n.isZh ? pack.nameZh : pack.nameEn;
        const hint = i18n.isZh ? pack.unlockHintZh : pack.unlockHintEn;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `garage-swatch-card ${isActive ? 'active' : ''} ${unlocked ? '' : 'locked'}`;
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
          this.setPreview({ ...active, packId: pack.id, primaryRgb: null }, this.getActiveMech());
          this.renderBody();
        });
        grid.appendChild(btn);
      }
      sec.appendChild(grid);
      sec.append(paintChannel(spec,active,'primaryRgb',patch => {
        this.setPreview({ ...this.getActiveLoadout(), ...patch },this.getActiveMech());
        presets.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
      }));
      this.bodyEl.appendChild(sec);
    } else if (this.activeCategory === 'livery') {
      const sec = this.makeSection(t('liveryHeading'));
      sec.append(liveryControls(spec,active,patch => {
        this.setPreview({ ...this.getActiveLoadout(), ...patch },this.getActiveMech());
        if (patch.liveryPattern) this.callbacks.onCameraPreset(patch.liveryPattern === 'circuit-number' ? 'side' : 'front34');
      }));
      this.bodyEl.append(sec);
    } else if (this.activeCategory === 'finish') {
      this.bodyEl.appendChild(
        this.makePricedOptionCards(
          t('garageSectionFinish'),
          'finish',
          PAINT_FINISH_OPTIONS,
          active.finish,
          saved.finish,
          (id) => this.pickPurchasable('finish', id, 'front34'),
          (id) => renderPaintFinishOrb(id, liveBaseHex)
        )
      );
    } else if (this.activeCategory === 'glass') {
      this.bodyEl.appendChild(
        this.makePricedOptionCards(
          t('garageSectionWindowTint'),
          'windowTint',
          WINDOW_TINT_OPTIONS,
          active.windowTint,
          saved.windowTint,
          (id) => this.pickPurchasable('windowTint', id, 'front34'),
          (id) => renderWindowTintThumb(id)
        )
      );
    } else if (this.activeCategory === 'lights') {
      this.bodyEl.appendChild(
        this.makePricedOptionCards(
          t('garageSectionHeadlight'),
          'headlightTint',
          HEADLIGHT_TINT_OPTIONS,
          active.headlightTint,
          saved.headlightTint,
          (id) => this.pickPurchasable('headlightTint', id, 'front34'),
          (id) => renderHeadlightThumb(id)
        )
      );
    } else {
      // FX category: 3 cleanly separated cards
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(
          t('garageSectionUnderglow'),
          'underglowRgb',
          UNDERGLOW_COLOR_OPTIONS,
          active.underglowRgb,
          saved.underglowRgb,
          (rgb) => this.pickPurchasable('underglowRgb', rgb, rgb !== null ? 'low' : undefined)
        )
      );
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(
          t('garageSectionFlame'),
          'flameRgb',
          FLAME_COLOR_OPTIONS,
          active.flameRgb,
          saved.flameRgb,
          (rgb) => this.pickPurchasable('flameRgb', rgb, 'rear34', true)
        )
      );
      this.bodyEl.appendChild(
        this.makeColorSwatchSection(
          t('garageSectionSmoke'),
          'smokeRgb',
          SMOKE_COLOR_OPTIONS,
          active.smokeRgb,
          saved.smokeRgb,
          (rgb) => this.pickPurchasable('smokeRgb', rgb)
        )
      );
    }
  }

  private renderMechanical(slot: MechanicalSlot): void {
    const spec = this.getCurrentSpec();
    const saved = performanceManager.getLoadout(spec.id);
    const mech = this.getActiveMech();
    const stock = { engine: 'stockEngine', aspiration: 'stockAspiration', exhaust: 'stockExhaust',
      tires: 'stockTires', transmission: 'stockTransmission', nitro: 'stockNitro' } as const;
    const labels = { maxSpeed: 'garageStatSpeed', acceleration: 'garageStatAccel', handling: 'garageStatHandling',
      driftControl: 'garageStatDrift', driftChargeRate: 'modCharge', nitroPower: 'garageStatNitro', nitroCapacity: 'modTank' } as const;
    const list = document.createElement('div');
    list.className = 'garage-spoiler-list';
    for (const [id, part] of Object.entries(MECHANICAL_PARTS[slot])) {
      const btn = document.createElement('button');
      const active = mech[slot] === id;
      const thumb = renderMechanicalThumb(slot, id);
      btn.type = 'button';
      btn.dataset.part = id;
      btn.dataset.tier = thumb.tier;
      btn.className = 'garage-spoiler-card gp-card-row mech-part' + (active ? ' active' : '');
      const name = id === 'stock' ? t(stock[slot]) : t(id as Parameters<typeof t>[0]);
      const tags = Object.entries(part.modifiers).map(([stat, n]) => {
        const label = t(labels[stat as keyof typeof labels]);
        const pct = Math.round(n * 1000) / 10;
        return `<span class="garage-delta-tag ${pct > 0 ? 'pos' : 'neg'}">${label} ${pct > 0 ? '+' : ''}${pct}%</span>`;
      });
      btn.innerHTML = `<div class="gp-card-top">${thumb.html}<div class="gp-card-title-col"><span class="garage-spoiler-name">${name}</span>
        ${this.renderPriceBadge(spec.id, slot, id, saved[slot] === id, active && saved[slot] !== id)}</div></div><div class="gp-card-foot">
        ${tags.length ? '<div class="garage-tradeoff-row">' + tags.join('') + '</div>' : ''}</div>`;
      btn.addEventListener('click', () => {
        this.previewMech = sanitizeMechanicalLoadout({ ...mech, [slot]: id }, this.getActiveLoadout());
        if (slot === 'engine' || slot === 'aspiration' || slot === 'exhaust') this.callbacks.onRevPreview();
        this.updateStrip();
        const scroll = this.bodyEl.scrollTop;
        this.renderBody();
        this.bodyEl.scrollTop = scroll;
      });
      list.append(btn);
    }
    this.bodyEl.append(list);
  }

  private renderTuning(): void {
    const visual = this.getActiveLoadout();
    const mech = this.getActiveMech();
    const unlockedKeys = TUNING_KEYS.filter((k) => tuningUnlocked(k, visual, mech));
    const hasAnyUnlocked = unlockedKeys.length > 0;

    const presetCard = document.createElement('div');
    presetCard.className = `tune-preset-card ${hasAnyUnlocked ? '' : 'locked'}`;
    presetCard.innerHTML = `
      <div class="tune-preset-head">
        <span class="tune-preset-title">${t('tunePresetsTitle')}</span>
        <span class="tune-preset-status ${hasAnyUnlocked ? 'ready' : 'locked'}">${hasAnyUnlocked ? '' : '🔒 '}${t('tuneUnlockedCount', { n: unlockedKeys.length, total: TUNING_KEYS.length })}</span>
      </div>
      ${hasAnyUnlocked ? '' : `<p class="tune-preset-hint">${t('tunePresetsHintLocked')}</p>`}
    `;

    const presets = document.createElement('div');
    presets.className = 'tune-presets';
    const names = { balanced: 'presetBalanced', speed: 'presetSpeed', grip: 'presetGrip', drift: 'presetDrift' } as const;
    for (const preset of Object.keys(names) as (keyof typeof names)[]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.preset = preset;
      btn.textContent = t(names[preset]);
      const matchesCurrent =
        hasAnyUnlocked &&
        unlockedKeys.every((k) => mech.tuning[k] === TUNING_PRESETS[preset][k]);
      btn.className = `${hasAnyUnlocked ? '' : 'locked'} ${matchesCurrent ? 'active' : ''}`.trim();
      btn.setAttribute('aria-disabled', String(!hasAnyUnlocked));
      btn.addEventListener('click', () => {
        if (!hasAnyUnlocked) {
          this.notify(t('tunePresetLockedToast'));
          const firstLink = this.bodyEl.querySelector<HTMLElement>('.tune-row.locked button[data-upgrade]');
          if (firstLink) {
            firstLink.classList.remove('pulse-hint');
            void firstLink.offsetWidth;
            firstLink.classList.add('pulse-hint');
          }
          return;
        }
        this.previewMech = sanitizeMechanicalLoadout({ ...mech, tuning: TUNING_PRESETS[preset] }, visual);
        this.updateStrip();
        this.renderBody();
        this.notify(t('tunePresetApplied', { preset: t(names[preset]) }));
      });
      presets.append(btn);
    }
    presetCard.append(presets);
    this.bodyEl.append(presetCard);
    const defs = {
      finalDrive: ['tuneDrive', 'lockDrive', 'transmission', 'garageStatSpeed', 'garageStatAccel'],
      downforce: ['tuneAero', 'lockAero', 'spoiler', 'garageStatSpeed', 'garageStatHandling'],
      driftBias: ['tuneDrift', 'lockDrift', 'tires', 'presetGrip', 'presetDrift'],
      nitroMix: ['tuneNitro', 'lockNitro', 'nitro', 'tuneDuration', 'tunePower'],
      suspensionStiffness: ['tuneStiff', 'lockStiff', 'stance', 'tuneSoft', 'tuneFirm'],
    } as const;
    for (const key of TUNING_KEYS) {
      const [title, lock, slot, left, right] = defs[key];
      const unlocked = tuningUnlocked(key, visual, mech);
      const row = document.createElement('div');
      row.className = 'tune-row' + (unlocked ? '' : ' locked');
      const v = mech.tuning[key];
      row.innerHTML = `<label for="tune-${key}">${t(title)}</label><output>${v > 0 ? '+' : ''}${v}</output>
        <div class="tune-range"><span>${t(left)}</span><input type="range" id="tune-${key}" min="-10" max="10" step="1" value="${v}"><span>${t(right)}</span></div>`;
      const slider = row.querySelector('input')!;
      slider.disabled = !unlocked;
      if (unlocked) {
        const output = row.querySelector('output')!;
        slider.addEventListener('input', () => {
          const current = this.getActiveMech();
          const value = slider.valueAsNumber;
          this.previewMech = { ...current, tuning: { ...current.tuning, [key]: value } };
          output.value = (value > 0 ? '+' : '') + value;
          this.updateStrip();
        });
      } else {
        const badge = document.createElement('small');
        badge.textContent = '🔒 ' + t(lock);
        const link = document.createElement('button');
        link.type = 'button';
        link.dataset.upgrade = slot;
        link.textContent = t('garageUpgradeLink');
        link.addEventListener('click', () => {
          const cat = CATEGORIES.find(c => c.id === slot)!;
          this.activeCategory = cat.id;
          this.activeMode = cat.mode;
          this.renderModes();
          this.renderCategoryRail();
          this.renderBody();
          this.bodyEl.scrollTop = 0;
          this.catRailEl.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
          this.activeCamPreset = cat.cam;
        this.callbacks.onCameraPreset(cat.cam);
        this.renderCameraBar();
        });
        row.append(badge, link);
      }
      this.bodyEl.append(row);
    }
  }

  private updateStrip(): void {
    const spec = this.getCurrentSpec();
    const saved = cosmeticManager.getLoadout(spec.id);
    const mech = performanceManager.getLoadout(spec.id, saved);
    const next = this.getActiveLoadout();
    const setup = this.getActiveMech();
    const nextEval = evaluateCarPerformance(spec, next, setup);
    this.strip.update(evaluateCarPerformance(spec, saved, mech), nextEval);
    const pill = this.carSwitchHostEl.querySelector<HTMLElement>('.gcs-meta .car-rank-pill');
    if (pill) {
      pill.dataset.rank = nextEval.carClass;
      pill.textContent = `${nextEval.carClass} ${nextEval.pi}`;
    }
    this.renderBuildControls(true);
    this.syncEquipButtonLabel();
  }

  private syncEquipButtonLabel(): void {
    const spec = this.getCurrentSpec();
    const saved = cosmeticManager.getLoadout(spec.id);
    const mech = performanceManager.getLoadout(spec.id, saved);
    const next = this.getActiveLoadout();
    const setup = this.getActiveMech();
    const { totalCost } = currencyManager.calculateMissingPartsCost(spec.id, next, setup);
    const liveDirty = JSON.stringify(saved) !== JSON.stringify(next) || JSON.stringify(mech) !== JSON.stringify(setup);
    const carOwned = liveProfile ? liveProfile.isCarOwned(spec.id) : true;
    if (!carOwned) {
      this.primaryActionsEl.hidden = false;
      this.buyBtn.hidden = false;
      this.undoBtn.hidden = !liveDirty;
      const buyCarText = t('shopGarageBuyFirst', {
        price: formatCreditsCompact(getCarShopEntry(spec.id).price, i18n.isZh),
      });
      if (this.buyBtn.textContent !== buyCarText) this.buyBtn.textContent = buyCarText;
      return;
    }
    if (isValidCarId(spec.id)) {
      const currentBuild: Build = { carId: spec.id, visual: next, mech: setup };
      const equippedBuild: Build = { carId: spec.id, visual: saved, mech };
      const slotInfo = getSelectedBuildSlot(spec.id, currentBuild, equippedBuild);
      const slotDirty = slotInfo.effective !== null && !buildsMatch(slotInfo.effective, currentBuild);
      const needSave = slotInfo.effective === null || slotDirty || liveDirty;
      this.buyBtn.hidden = !needSave;
      this.undoBtn.hidden = !liveDirty;
      this.primaryActionsEl.hidden = this.buyBtn.hidden && this.undoBtn.hidden;
      if (!needSave) return;
      const buy = totalCost
        ? '💰 ' + t(slotInfo.existing ? 'garageBuyAndUpdateSlot' : 'garageBuyAndSaveSlot', { cost: formatCredits(totalCost) })
        : t(slotInfo.existing ? 'garageEquipAndUpdateSlot' : 'garageEquipAndSaveSlot');
      if (this.buyBtn.textContent !== buy) this.buyBtn.textContent = buy;
      return;
    }
    this.buyBtn.hidden = this.undoBtn.hidden = !liveDirty;
    this.primaryActionsEl.hidden = !liveDirty;
    if (!liveDirty) return;
    const buy = totalCost ? '💰 ' + t('garageBuyAndEquip', { cost: formatCredits(totalCost) }) : t('garageEquip');
    if (this.buyBtn.textContent !== buy) this.buyBtn.textContent = buy;
  }

  private renderCameraBar(): void {
    const cleanLbl = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '').trim() || s;
    const presets: { id: GarageCameraPreset; label: string; short: string }[] = [
      { id: 'front34', label: t('garageCamFront'), short: t('cam_front34') },
      { id: 'rear34', label: t('garageCamRear'), short: t('cam_rear34') },
      { id: 'side', label: t('garageCamSide'), short: t('cam_side') },
      { id: 'low', label: t('garageCamLow'), short: t('cam_low') },
    ];
    const curBg = this.callbacks.getBackdrop();
    const bgModes: { id: ShowroomBackdropMode; label: string; short: string }[] = [
      { id: 'bay', label: cleanLbl(t('garageStageBay')), short: t('cam_bay') },
      { id: 'dark', label: cleanLbl(t('garageStageDark')), short: t('cam_dark') },
      { id: 'light', label: cleanLbl(t('garageStageLight')), short: t('cam_light') },
      { id: 'track', label: cleanLbl(t('garageStageTrack')), short: t('cam_track') },
    ];
    const activeCam = presets.find((p) => p.id === this.activeCamPreset) ?? presets[0];
    const activeBg = bgModes.find((b) => b.id === curBg) ?? bgModes[0];
    this.camBarEl.innerHTML = '';

    // 1. Camera Angle Popover Trigger (Zero-Overflow Grouped Showroom Control)
    const camWrap = document.createElement('div');
    camWrap.className = 'gcb-drop-wrap';
    const camTrigger = document.createElement('button');
    camTrigger.type = 'button';
    camTrigger.id = 'btn-garage-cam-menu';
    camTrigger.className = `garage-cam-btn gcb-trigger ${this.camBarMenu === 'cam' ? 'active' : ''}`;
    camTrigger.innerHTML = `${uiIcon('camera', 13)}<span class="gcb-lbl-full">${activeCam.label}</span><span class="gcb-lbl-short">${activeCam.short}</span>${uiIcon('chevronDown', 11, 'gcb-caret')}`;
    camTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      this.camBarMenu = this.camBarMenu === 'cam' ? null : 'cam';
      this.renderCameraBar();
    });
    camWrap.appendChild(camTrigger);
    if (this.camBarMenu === 'cam') {
      const pop = document.createElement('div');
      pop.className = 'gcb-popover';
      for (const p of presets) {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = `gcb-pop-opt ${this.activeCamPreset === p.id ? 'active' : ''}`;
        opt.innerHTML = `<span>${p.label}</span>${this.activeCamPreset === p.id ? uiIcon('check', 12) : ''}`;
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          this.activeCamPreset = p.id;
          this.camBarMenu = null;
          this.callbacks.onCameraPreset(p.id);
          this.renderCameraBar();
        });
        pop.appendChild(opt);
      }
      camWrap.appendChild(pop);
    }
    this.camBarEl.appendChild(camWrap);

    // 2. Direct 1-Tap Showroom Actions: Auto Spin / Wheel Spin / Rev Engine
    const spinBtn = document.createElement('button');
    spinBtn.type = 'button';
    spinBtn.id = 'btn-garage-auto-spin';
    spinBtn.className = `garage-cam-btn ${this.callbacks.isAutoRotate() ? 'active' : ''}`;
    spinBtn.innerHTML = `${uiIcon('reset', 13)}<span class="gcb-lbl-full">${cleanLbl(t('garageAutoSpin'))}</span><span class="gcb-lbl-short">${t('cam_spin')}</span>`;
    spinBtn.addEventListener('click', () => {
      this.camBarMenu = null;
      const on = this.callbacks.onToggleAutoRotate();
      spinBtn.classList.toggle('active', on);
    });
    this.camBarEl.appendChild(spinBtn);

    const wheelBtn = document.createElement('button');
    wheelBtn.type = 'button';
    wheelBtn.id = 'btn-garage-wheel-spin';
    const wheelsSpinning = this.callbacks.isWheelSpinEnabled();
    wheelBtn.className = `garage-cam-btn ${wheelsSpinning ? 'active' : ''}`;
    const wheelLbl = cleanLbl(wheelsSpinning ? t('garageWheelSpinOn') : t('garageWheelSpinOff'));
    wheelBtn.innerHTML = `${uiIcon('wheel', 13)}<span class="gcb-lbl-full">${wheelLbl}</span><span class="gcb-lbl-short">${t('cam_wheel')}</span>`;
    wheelBtn.addEventListener('click', () => {
      this.camBarMenu = null;
      const on = this.callbacks.onToggleWheelSpin();
      wheelBtn.classList.toggle('active', on);
      const nextLbl = cleanLbl(on ? t('garageWheelSpinOn') : t('garageWheelSpinOff'));
      wheelBtn.innerHTML = `${uiIcon('wheel', 13)}<span class="gcb-lbl-full">${nextLbl}</span><span class="gcb-lbl-short">${t('cam_wheel')}</span>`;
    });
    this.camBarEl.appendChild(wheelBtn);

    const revBtn = document.createElement('button');
    revBtn.type = 'button';
    revBtn.className = 'garage-cam-btn rev';
    revBtn.innerHTML = `${uiIcon('flame', 13)}<span class="gcb-lbl-full">${cleanLbl(t('garageRevEngine'))}</span><span class="gcb-lbl-short">${t('cam_rev')}</span>`;
    revBtn.addEventListener('click', () => {
      this.camBarMenu = null;
      this.callbacks.onRevPreview();
    });
    this.camBarEl.appendChild(revBtn);

    // 3. Studio Backdrop Popover Trigger
    const bgWrap = document.createElement('div');
    bgWrap.className = 'gcb-drop-wrap';
    const bgTrigger = document.createElement('button');
    bgTrigger.type = 'button';
    bgTrigger.id = 'btn-garage-bg-menu';
    bgTrigger.className = `garage-cam-btn gcb-trigger ${this.camBarMenu === 'bg' ? 'active' : ''}`;
    bgTrigger.innerHTML = `${uiIcon('sun', 13)}<span class="gcb-lbl-full">${activeBg.label}</span><span class="gcb-lbl-short">${activeBg.short}</span>${uiIcon('chevronDown', 11, 'gcb-caret')}`;
    bgTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      this.camBarMenu = this.camBarMenu === 'bg' ? null : 'bg';
      this.renderCameraBar();
    });
    bgWrap.appendChild(bgTrigger);
    if (this.camBarMenu === 'bg') {
      const pop = document.createElement('div');
      pop.className = 'gcb-popover align-right';
      for (const bg of bgModes) {
        const opt = document.createElement('button');
        opt.type = 'button';
        opt.className = `gcb-pop-opt ${curBg === bg.id ? 'active' : ''}`;
        opt.dataset.garageBg = bg.id;
        opt.innerHTML = `<span>${bg.label}</span>${curBg === bg.id ? uiIcon('check', 12) : ''}`;
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          this.camBarMenu = null;
          this.callbacks.onBackdropChange(bg.id);
          this.renderCameraBar();
        });
        pop.appendChild(opt);
      }
      bgWrap.appendChild(pop);
    }
    this.camBarEl.appendChild(bgWrap);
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

  private makeSegmentedCard<T extends string | number>(
    title: string,
    slot: PurchasableSlot,
    options: readonly LabeledOption<T>[],
    current: T,
    savedVal: T,
    onPick: (id: T) => void,
    renderThumb?: (id: T) => string
  ): HTMLElement {
    const spec = this.getCurrentSpec();
    const card = document.createElement('div');
    card.className = 'garage-seg-card';
    const head = document.createElement('div');
    head.className = 'garage-seg-head';
    head.innerHTML = `<span class="garage-section-title">${title}</span>${this.renderPriceBadge(
      spec.id,
      slot,
      current,
      current === savedVal,
      current !== savedVal
    )}`;
    card.appendChild(head);

    const bar = document.createElement('div');
    bar.className = 'garage-seg-bar';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-seg-btn ${current === opt.id ? 'active' : ''}`;
      const price = getPartPrice(slot, opt.id);
      const owned = currencyManager.isOwned(spec.id, slot, opt.id);
      const sub = owned ? '' : `<small>${price.toLocaleString()}</small>`;
      const iconHtml = renderThumb ? renderThumb(opt.id) : '';
      btn.innerHTML = `${iconHtml}<span>${i18n.isZh ? opt.nameZh : opt.nameEn}</span>${sub}`;
      btn.addEventListener('click', () => onPick(opt.id));
      bar.appendChild(btn);
    }
    card.appendChild(bar);
    return card;
  }

  private makePricedOptionCards<T extends string | number>(
    title: string,
    slot: PurchasableSlot,
    options: readonly LabeledOption<T>[],
    current: T,
    savedVal: T,
    onPick: (id: T) => void,
    renderThumb?: (id: T) => string
  ): HTMLElement {
    const spec = this.getCurrentSpec();
    const sec = this.makeSection(title);
    const list = document.createElement('div');
    list.className = 'garage-spoiler-list';
    for (const opt of options) {
      const isActive = current === opt.id;
      const isSaved = savedVal === opt.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-compact-card ${isActive ? 'active' : ''}`;
      btn.dataset.part = String(opt.id);
      const thumb = renderThumb
        ? renderThumb(opt.id)
        : opt.swatchHex
          ? `<span class="garage-swatch-dot" style="background:${opt.swatchHex};box-shadow:0 0 8px ${opt.swatchHex}66"></span>`
          : '';
      btn.innerHTML = `
        ${thumb}
        <span class="garage-compact-body">
          <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
          ${this.renderPriceBadge(spec.id, slot, opt.id, isSaved && isActive, isActive && !isSaved)}
        </span>
      `;
      btn.addEventListener('click', () => onPick(opt.id));
      list.appendChild(btn);
    }
    sec.appendChild(list);
    return sec;
  }

  private makeColorSwatchSection(
    title: string,
    slot: PurchasableSlot,
    options: readonly ColorSwatchOption[],
    currentRgb: number | null,
    savedRgb: number | null,
    onPick: (rgb: number | null) => void
  ): HTMLElement {
    const spec = this.getCurrentSpec();
    const card = document.createElement('div');
    card.className = 'garage-seg-card';
    const head = document.createElement('div');
    head.className = 'garage-seg-head';
    head.innerHTML = `<span class="garage-section-title">${title}</span>${this.renderPriceBadge(
      spec.id,
      slot,
      currentRgb,
      currentRgb === savedRgb,
      currentRgb !== savedRgb
    )}`;
    card.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'garage-swatch-circle-grid';
    for (const opt of options) {
      const active = currentRgb === opt.rgb;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-circle-swatch ${active ? 'active' : ''}`;
      btn.title = `${i18n.isZh ? opt.nameZh : opt.nameEn}${
        !currencyManager.isOwned(spec.id, slot, opt.rgb) ? ` (${formatCredits(getPartPrice(slot, opt.rgb))})` : ''
      }`;
      const isOff = opt.id === 'off';
      const dotStyle = isOff
        ? 'background:repeating-linear-gradient(45deg,#1e293b,#1e293b 4px,#ef4444 4px,#ef4444 6px)'
        : `background:${opt.hex};box-shadow:0 0 10px ${opt.hex}66`;
      btn.innerHTML = `
        <span class="garage-circle-dot" style="${dotStyle}"></span>
        <span class="garage-circle-lbl">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
      `;
      btn.addEventListener('click', () => onPick(opt.rgb));
      grid.appendChild(btn);
    }
    card.appendChild(grid);
    return card;
  }
}

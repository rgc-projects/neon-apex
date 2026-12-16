import { CAR_SPECS } from '../config/cars';
import { i18n, t } from '../i18n/i18n';
import { COSMETIC_PACKS, cosmeticManager } from '../progression/CosmeticManager';
import {
  currencyManager,
  formatCredits,
  getPartPrice,
  PurchasableSlot,
} from '../progression/CurrencyManager';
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
  CarId,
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
  VehicleVisualLoadout,
  WINDOW_TINT_OPTIONS,
} from '../progression/VehicleVisualLoadout';
import { ShowroomBackdropMode } from '../vfx/ShowroomStage';

export type GarageCameraPreset = 'front34' | 'rear34' | 'side' | 'low';
type WorkshopMode = 'aero' | 'wheels' | 'paint';
type CategoryId =
  | 'spoiler'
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
  icon: string;
  labelKey: Parameters<typeof t>[0];
  cam: GarageCameraPreset;
}

const CATEGORIES: readonly CategoryDef[] = [
  { id: 'spoiler', mode: 'aero', icon: '🪽', labelKey: 'garageCatSpoiler', cam: 'rear34' },
  { id: 'bodyKit', mode: 'aero', icon: '🛡', labelKey: 'garageCatBodyKit', cam: 'front34' },

  { id: 'rimStyle', mode: 'wheels', icon: '⚙', labelKey: 'garageCatRimStyle', cam: 'side' },
  { id: 'rimColor', mode: 'wheels', icon: '🎨', labelKey: 'garageCatRimColor', cam: 'side' },
  { id: 'tireStyle', mode: 'wheels', icon: '🏁', labelKey: 'garageCatTire', cam: 'side' },
  { id: 'caliper', mode: 'wheels', icon: '🔴', labelKey: 'garageCatCaliper', cam: 'side' },
  { id: 'stance', mode: 'wheels', icon: '📐', labelKey: 'garageCatStance', cam: 'low' },

  { id: 'pack', mode: 'paint', icon: '🎨', labelKey: 'garageCatPack', cam: 'front34' },
  { id: 'finish', mode: 'paint', icon: '✨', labelKey: 'garageCatFinish', cam: 'front34' },
  { id: 'glass', mode: 'paint', icon: '🪟', labelKey: 'garageCatGlass', cam: 'front34' },
  { id: 'lights', mode: 'paint', icon: '💡', labelKey: 'garageCatLights', cam: 'front34' },
  { id: 'fx', mode: 'paint', icon: '🌈', labelKey: 'garageCatFx', cam: 'low' },
];

export interface GarageCallbacks {
  getSelectedCarIndex: () => number;
  onSelectCar: (index: number) => void;
  onLoadoutChanged: (triggerRev?: boolean) => void;
  onPreviewLoadout?: (loadout: VehicleVisualLoadout, triggerRev?: boolean) => void;
  onCameraPreset: (preset: GarageCameraPreset) => void;
  onToggleAutoRotate: () => boolean;
  isAutoRotate: () => boolean;
  onRevPreview: () => void;
  getBackdrop: () => ShowroomBackdropMode;
  onBackdropChange: (mode: ShowroomBackdropMode) => void;
  onOpenChange: (open: boolean) => void;
}

/**
 * Garage 2.0 — Focus-Navigation Customization Studio with CR Economy & Live Stat Comparison Card.
 * - Eliminates the stacked button wall via Workshop Mode -> Icon Category Rail -> Single-Category Detail Pane.
 * - Live Preview-Before-Buy: unowned parts preview immediately on the 3D car with blue/red PI & stat deltas,
 *   then purchase atomically via CurrencyManager with permanent per-car ownership.
 */
export class GarageUI {
  private readonly root: HTMLElement;
  private readonly carPillsEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly crPillEl: HTMLElement;
  private readonly modeRowEl: HTMLElement;
  private readonly catRailEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly statCardEl: HTMLElement;
  private readonly camBarEl: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;

  private openState = false;
  private toast = document.createElement('div');
  private toastTimer = 0;
  private activeMode: WorkshopMode = 'aero';
  private activeCategory: CategoryId = 'spoiler';
  private previewLoadout: VehicleVisualLoadout | null = null;
  private previewCarId: string | null = null;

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
      <aside class="garage-drawer garage-v2-drawer">
        <div class="garage-header">
          <div class="garage-title-wrap">
            <span class="accent-bar"></span>
            <div>
              <div id="garage-car-title" class="garage-car-title">APEX-V12</div>
              <div class="garage-sub" data-i18n="garageSubtitle">外观改装工坊 · 360° 拖动环绕</div>
            </div>
          </div>
          <div class="garage-head-actions">
            <span id="garage-cr-pill" class="garage-cr-pill">💰 8,000 CR</span>
            <button id="btn-garage-reset" class="garage-icon-btn" type="button" data-i18n="garageReset">恢复原厂</button>
            <button id="btn-garage-close" class="garage-close-btn" type="button" aria-label="Close">✕</button>
          </div>
        </div>
        <div id="garage-car-pills" class="garage-car-pills"></div>
        <div id="garage-tabs" class="garage-tabs garage-v2-modes" role="tablist"></div>
        <div class="garage-v2-workspace">
          <nav id="garage-cat-rail" class="garage-cat-rail" aria-label="Categories"></nav>
          <div id="garage-body" class="garage-body"></div>
        </div>
      </aside>
      <aside id="garage-stat-card" class="garage-stat-card"></aside>
      <div id="garage-cam-bar" class="garage-cam-bar"></div>
    `;

    this.carPillsEl = this.root.querySelector('#garage-car-pills')!;
    this.titleEl = this.root.querySelector('#garage-car-title')!;
    this.crPillEl = this.root.querySelector('#garage-cr-pill')!;
    this.modeRowEl = this.root.querySelector('#garage-tabs')!;
    this.catRailEl = this.root.querySelector('#garage-cat-rail')!;
    this.bodyEl = this.root.querySelector('#garage-body')!;
    this.statCardEl = this.root.querySelector('#garage-stat-card')!;
    this.camBarEl = this.root.querySelector('#garage-cam-bar')!;
    this.resetBtn = this.root.querySelector('#btn-garage-reset') as HTMLButtonElement;
    this.closeBtn = this.root.querySelector('#btn-garage-close') as HTMLButtonElement;
    this.toast.className = 'garage-toast hidden';
    this.toast.setAttribute('role', 'status');
    this.root.appendChild(this.toast);

    this.closeBtn.addEventListener('click', () => this.close());
    this.resetBtn.addEventListener('click', () => {
      const spec = CAR_SPECS[this.callbacks.getSelectedCarIndex()];
      this.clearPreview(false);
      if (!cosmeticManager.resetLoadout(spec.id)) return this.notify(t('garageSaveFailed'));
      this.callbacks.onLoadoutChanged(true);
      this.notify(t('garageResetDone'));
      this.renderAll();
    });

    i18n.subscribe(() => {
      if (this.openState) this.renderAll();
    });
    cosmeticManager.subscribe(() => {
      if (this.openState) this.renderAll();
    });
    currencyManager.subscribe(() => {
      if (this.openState) {
        this.crPillEl.textContent = `💰 ${formatCredits(currencyManager.getBalance())}`;
        this.renderBody();
        this.renderStatCard();
      }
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
    if (this.previewLoadout && this.previewCarId === spec.id) {
      return this.previewLoadout;
    }
    return cosmeticManager.getLoadout(spec.id);
  }

  private clearPreview(restoreVisual = true): void {
    const hadPreview = this.previewLoadout !== null;
    this.previewLoadout = null;
    this.previewCarId = null;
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

    const spec = this.getCurrentSpec();
    // Ensure any previously equipped items on legacy saves are marked permanently owned
    currencyManager.grantEquippedLoadoutAsOwned(spec.id, cosmeticManager.getLoadout(spec.id));

    this.previewLoadout = null;
    this.previewCarId = null;
    this.openState = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('garage-open');
    document.getElementById('menu-overlay')?.setAttribute('inert', '');
    this.callbacks.onOpenChange(true);
    this.renderAll();
    const cat = CATEGORIES.find((c) => c.id === this.activeCategory);
    if (cat) this.callbacks.onCameraPreset(cat.cam);
  }

  public close(): void {
    if (!this.openState) return;
    this.clearPreview(true);
    this.openState = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('garage-open');
    document.getElementById('menu-overlay')?.removeAttribute('inert');
    this.toast.classList.add('hidden');
    this.callbacks.onOpenChange(false);
  }

  public syncExternalCarChange(): void {
    if (!this.openState) return;
    this.previewLoadout = null;
    this.previewCarId = null;
    const spec = this.getCurrentSpec();
    currencyManager.grantEquippedLoadoutAsOwned(spec.id, cosmeticManager.getLoadout(spec.id));
    this.renderAll();
  }

  /**
   * Handles selecting a purchasable item:
   * - If already owned (or free `stock`), equips & persists immediately.
   * - If unowned, enters live 3D Preview-Before-Buy mode so player sees the 3D fitment & blue/red stat delta!
   */
  private pickPurchasable<K extends PurchasableSlot>(
    slot: K,
    value: VehicleVisualLoadout[K],
    cam?: GarageCameraPreset,
    triggerRev = false
  ): void {
    const spec = this.getCurrentSpec();
    const owned = currencyManager.isOwned(spec.id, slot, value);

    if (owned && !this.previewLoadout) {
      if (!cosmeticManager.updateLoadout(spec.id, { [slot]: value })) {
        this.notify(t('garageSaveFailed'));
        return;
      }
      this.callbacks.onLoadoutChanged(triggerRev);
    } else {
      const next: VehicleVisualLoadout = {
        ...this.getActiveLoadout(),
        [slot]: value,
      };
      // Check if the full preview is now 100% owned — if so, commit directly!
      const { totalCost } = currencyManager.calculateMissingPartsCost(spec.id, next);
      if (totalCost === 0) {
        this.previewLoadout = null;
        this.previewCarId = null;
        if (!cosmeticManager.updateLoadout(spec.id, next)) {
          this.notify(t('garageSaveFailed'));
          return;
        }
        this.callbacks.onLoadoutChanged(triggerRev);
      } else {
        this.previewLoadout = next;
        this.previewCarId = spec.id;
        if (this.callbacks.onPreviewLoadout) {
          this.callbacks.onPreviewLoadout(next, triggerRev);
        }
      }
    }

    if (cam) this.callbacks.onCameraPreset(cam);
    this.renderBody();
    this.renderStatCard();
  }

  private renderAll(): void {
    const idx = this.callbacks.getSelectedCarIndex();
    const spec = CAR_SPECS[idx] ?? CAR_SPECS[0];
    this.titleEl.textContent = spec.name;
    this.crPillEl.textContent = `💰 ${formatCredits(currencyManager.getBalance())}`;
    const subEl = this.root.querySelector('.garage-sub');
    if (subEl) subEl.textContent = t('garageSubtitle');
    this.resetBtn.textContent = t('garageReset');
    this.closeBtn.setAttribute('aria-label', t('garageClose'));
    this.renderCarPills(idx);
    this.renderModes();
    this.renderCategoryRail();
    this.renderBody();
    this.renderStatCard();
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
        this.clearPreview(false);
        this.callbacks.onSelectCar(idx);
        currencyManager.grantEquippedLoadoutAsOwned(c.id, cosmeticManager.getLoadout(c.id));
        this.renderAll();
      });
      this.carPillsEl.appendChild(btn);
    });
  }

  private renderModes(): void {
    const modes: { id: WorkshopMode; icon: string; label: string }[] = [
      { id: 'aero', icon: '🪽', label: t('garageModeAero') },
      { id: 'wheels', icon: '⚙', label: t('garageModeWheels') },
      { id: 'paint', icon: '🎨', label: t('garageModePaint') },
    ];
    this.modeRowEl.innerHTML = '';
    for (const m of modes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `garage-tab-btn ${this.activeMode === m.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.activeMode === m.id));
      btn.textContent = `${m.icon} ${m.label}`;
      btn.addEventListener('click', () => {
        this.activeMode = m.id;
        const firstCat = CATEGORIES.find((c) => c.mode === m.id);
        if (firstCat) {
          this.activeCategory = firstCat.id;
          this.callbacks.onCameraPreset(firstCat.cam);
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
    for (const cat of cats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `garage-cat-btn ${this.activeCategory === cat.id ? 'active' : ''}`;
      btn.innerHTML = `<span class="garage-cat-ico">${cat.icon}</span><span class="garage-cat-lbl">${t(cat.labelKey)}</span>`;
      btn.addEventListener('click', () => {
        this.activeCategory = cat.id;
        this.renderCategoryRail();
        this.renderBody();
        this.callbacks.onCameraPreset(cat.cam);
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
    this.bodyEl.innerHTML = '';

    if (this.activeCategory === 'spoiler') {
      const sec = this.makeSection(t('garageSectionSpoiler'));
      const list = document.createElement('div');
      list.className = 'garage-spoiler-list';
      for (const opt of SPOILER_OPTIONS) {
        const isActive = active.spoiler === opt.id;
        const isSaved = saved.spoiler === opt.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card ${isActive ? 'active' : ''}`;
        card.innerHTML = `
          <div class="garage-spoiler-head">
            <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
            ${this.renderPriceBadge(spec.id, 'spoiler', opt.id, isSaved && isActive, isActive && !isSaved)}
          </div>
          <div class="garage-spoiler-desc">${i18n.isZh ? opt.descZh : opt.descEn}</div>
          ${this.renderTradeoffPills(getSpoilerTradeoffTags(opt.id))}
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
    } else if (this.activeCategory === 'bodyKit') {
      const sec = this.makeSection(t('garageSectionBodyKit'));
      const list = document.createElement('div');
      list.className = 'garage-spoiler-list';
      for (const kit of BODY_KIT_OPTIONS) {
        const isActive = active.bodyKit === kit.id;
        const isSaved = saved.bodyKit === kit.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `garage-spoiler-card ${isActive ? 'active' : ''}`;
        card.innerHTML = `
          <div class="garage-spoiler-head">
            <span class="garage-spoiler-name">${i18n.isZh ? kit.nameZh : kit.nameEn}</span>
            ${this.renderPriceBadge(spec.id, 'bodyKit', kit.id, isSaved && isActive, isActive && !isSaved)}
          </div>
          <div class="garage-spoiler-desc">${i18n.isZh ? kit.descZh : kit.descEn}</div>
          ${this.renderTradeoffPills(getBodyKitTradeoffTags(kit.id))}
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
        card.type = 'button';
        card.className = `garage-spoiler-card ${isActive ? 'active' : ''}`;
        card.innerHTML = `
          <div class="garage-spoiler-head">
            <span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span>
            ${this.renderPriceBadge(spec.id, 'rimStyle', opt.id, isSaved && isActive, isActive && !isSaved)}
          </div>
          <div class="garage-spoiler-desc">${i18n.isZh ? opt.descZh : opt.descEn}</div>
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
          (id) => this.pickPurchasable('tireStyle', id, 'side')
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
          (id) => this.pickPurchasable('stance', id, 'low')
        )
      );
      this.bodyEl.appendChild(
        this.makeSegmentedCard(
          t('garageSectionCamber'),
          'camberDeg',
          CAMBER_OPTIONS,
          active.camberDeg,
          saved.camberDeg,
          (deg) => this.pickPurchasable('camberDeg', deg, 'rear34')
        )
      );
    } else if (this.activeCategory === 'pack') {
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
          if (this.previewLoadout) {
            this.previewLoadout = { ...this.previewLoadout, packId: pack.id };
            this.callbacks.onPreviewLoadout?.(this.previewLoadout, false);
            this.renderBody();
          } else {
            if (!cosmeticManager.updateLoadout(spec.id, { packId: pack.id })) {
              return this.notify(t('garageSaveFailed'));
            }
            this.callbacks.onLoadoutChanged(false);
          }
        });
        grid.appendChild(btn);
      }
      sec.appendChild(grid);
      this.bodyEl.appendChild(sec);
    } else if (this.activeCategory === 'finish') {
      this.bodyEl.appendChild(
        this.makePricedOptionCards(
          t('garageSectionFinish'),
          'finish',
          PAINT_FINISH_OPTIONS,
          active.finish,
          saved.finish,
          (id) => this.pickPurchasable('finish', id, 'front34')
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
          (id) => this.pickPurchasable('windowTint', id, 'front34')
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
          (id) => this.pickPurchasable('headlightTint', id, 'front34')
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

  private renderStatCard(): void {
    const spec = this.getCurrentSpec();
    const saved = cosmeticManager.getLoadout(spec.id);
    const active = this.getActiveLoadout();
    const baseEval = evaluateCarPerformance(spec, saved);
    const curEval = evaluateCarPerformance(spec, active);
    const piDelta = curEval.pi - baseEval.pi;

    const stats: { label: string; base: number; cur: number }[] = [
      { label: t('garageStatSpeed'), base: baseEval.ratings.speed, cur: curEval.ratings.speed },
      { label: t('garageStatAccel'), base: baseEval.ratings.accel, cur: curEval.ratings.accel },
      { label: t('garageStatHandling'), base: baseEval.ratings.handling, cur: curEval.ratings.handling },
      { label: t('garageStatDrift'), base: baseEval.ratings.drift, cur: curEval.ratings.drift },
      { label: t('garageStatNitro'), base: baseEval.ratings.nitro, cur: curEval.ratings.nitro },
    ];

    const barsHtml = stats
      .map((s) => {
        const diff = Math.round((s.cur - s.base) * 10) / 10;
        const basePct = Math.min(100, Math.max(0, Math.min(s.base, s.cur)));
        const gainLeft = Math.min(100, s.base);
        const gainW = diff > 0 ? Math.min(100 - gainLeft, diff) : 0;
        const lossLeft = Math.min(100, s.cur);
        const lossW = diff < 0 ? Math.min(100 - lossLeft, -diff) : 0;
        const valCls = diff > 0 ? 'pos' : diff < 0 ? 'neg' : '';
        const diffText = diff > 0 ? ` +${diff.toFixed(1)}` : diff < 0 ? ` ${diff.toFixed(1)}` : '';
        return `
          <div class="gstat-row">
            <span class="gstat-lbl">${s.label}</span>
            <div class="gstat-bar">
              <div class="gstat-fill base" style="width:${basePct}%"></div>
              ${gainW > 0 ? `<div class="gstat-fill gain" style="left:${gainLeft}%;width:${gainW}%"></div>` : ''}
              ${lossW > 0 ? `<div class="gstat-fill loss" style="left:${lossLeft}%;width:${lossW}%"></div>` : ''}
            </div>
            <span class="gstat-val ${valCls}">${Math.round(s.cur)}${diffText}</span>
          </div>
        `;
      })
      .join('');

    const { totalCost } = currencyManager.calculateMissingPartsCost(spec.id, active);
    const bal = currencyManager.getBalance();
    const canAfford = bal >= totalCost;

    let checkoutHtml = '';
    if (this.previewLoadout && totalCost > 0) {
      checkoutHtml = `
        <div class="gstat-checkout">
          <button id="btn-garage-buy-preview" class="gstat-buy-btn ${canAfford ? '' : 'disabled'}" type="button">
            ${
              canAfford
                ? `💰 ${t('garageBuyAndEquip', { cost: formatCredits(totalCost) })}`
                : t('garageInsufficientCr', { need: formatCredits(totalCost - bal) })
            }
          </button>
          <button id="btn-garage-revert-preview" class="gstat-revert-btn" type="button">${t('garageRevertPreview')}</button>
        </div>
      `;
    }

    this.statCardEl.innerHTML = `
      <div class="gstat-head">
        <span class="gstat-class cls-${curEval.carClass.toLowerCase()}">${curEval.carClass}</span>
        <span class="gstat-pi">PI <b>${curEval.pi}</b>${
          piDelta !== 0
            ? `<small class="${piDelta > 0 ? 'pos' : 'neg'}"> ${piDelta > 0 ? '+' : ''}${piDelta}</small>`
            : ''
        }</span>
      </div>
      <div class="gstat-bars">${barsHtml}</div>
      ${checkoutHtml}
    `;

    this.statCardEl.querySelector('#btn-garage-buy-preview')?.addEventListener('click', () => {
      if (!this.previewLoadout) return;
      const res = currencyManager.purchaseMissingParts(spec.id, this.previewLoadout);
      if (!res.ok) {
        if (res.reason === 'insufficient') {
          this.notify(t('garageInsufficientCr', { need: formatCredits(res.totalCost - currencyManager.getBalance()) }));
        } else {
          this.notify(t('garageSaveFailed'));
        }
        return;
      }
      const next = { ...this.previewLoadout };
      this.previewLoadout = null;
      this.previewCarId = null;
      if (!cosmeticManager.updateLoadout(spec.id, next)) {
        this.notify(t('garageSaveFailed'));
        return;
      }
      this.callbacks.onLoadoutChanged(true);
      this.notify(t('garagePurchaseDone', { cost: formatCredits(res.totalCost) }));
      this.renderAll();
    });

    this.statCardEl.querySelector('#btn-garage-revert-preview')?.addEventListener('click', () => {
      this.clearPreview(true);
      this.renderAll();
    });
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

  private makeSegmentedCard<T extends string | number>(
    title: string,
    slot: PurchasableSlot,
    options: readonly LabeledOption<T>[],
    current: T,
    savedVal: T,
    onPick: (id: T) => void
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
      btn.innerHTML = `<span>${i18n.isZh ? opt.nameZh : opt.nameEn}</span>${sub}`;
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
    onPick: (id: T) => void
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
      const dot = opt.swatchHex
        ? `<span class="garage-swatch-dot" style="background:${opt.swatchHex};box-shadow:0 0 8px ${opt.swatchHex}66"></span>`
        : '';
      btn.innerHTML = `
        <span class="garage-compact-left">${dot}<span class="garage-spoiler-name">${i18n.isZh ? opt.nameZh : opt.nameEn}</span></span>
        ${this.renderPriceBadge(spec.id, slot, opt.id, isSaved && isActive, isActive && !isSaved)}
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

import { CAR_SPECS } from '../config/cars';
import { i18n, t } from '../i18n/i18n';
import { getCarShopEntry } from '../progression/CarShop';
import { cosmeticManager } from '../progression/CosmeticManager';
import { currencyManager, formatCredits, formatCreditsCompact } from '../progression/CurrencyManager';
import { evaluateCarPerformance, PERFORMANCE_CLASS_ORDER, type PerformanceClass } from '../progression/PerformanceCalculator';
import { performanceManager } from '../progression/PerformanceManager';
import { liveProfile } from '../progression/ProfileRepository';
import { createDefaultLoadout, type CarId } from '../progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../progression/VehicleMechanicalLoadout';
import { uiIcon } from './components/UiIcons';

type DealerFilter = 'all' | 'unowned' | PerformanceClass;

const MAX_TUNED_VISUAL = {
  ...createDefaultLoadout(),
  spoiler: 'time-attack' as const,
  bodyKit: 'gt-wide' as const,
};
const MAX_TUNED_MECH = {
  ...createDefaultMechanicalLoadout(),
  engine: 'swap-v12' as const,
  aspiration: 'twin-turbo' as const,
  exhaust: 'anti-lag-race' as const,
  tires: 'race-slick' as const,
  transmission: 'race-sequential' as const,
  nitro: 'race-dual-stage' as const,
};

export interface DealershipCallbacks {
  getSelectedCarIndex: () => number;
  onPreviewCar: (index: number) => void;
  onSelectOwnedCarAndClose: (index: number) => void;
  onRequestBuyCar: (carId: CarId) => void;
  onOpenGarageForCar: (index: number) => void;
  onRevPreview: () => void;
  onTestDrive: (index: number) => void;
  onOpenChange: (open: boolean) => void;
  onNotify?: (msg: string) => void;
}

/**
 * Dedicated 3D Car Dealership Showroom integrated below the Unified Global Nav Shell (`#app-shell-bar`).
 */
export class DealershipUI {
  private readonly root: HTMLDivElement;
  private readonly countBadgeEl: HTMLElement;
  private readonly filterRowEl: HTMLElement;
  private readonly specCardEl: HTMLElement;
  private readonly stripEl: HTMLElement;
  private readonly toastEl: HTMLDivElement;
  private toastTimer = 0;

  private openState = false;
  private activeFilter: DealerFilter = 'all';
  private browsingIndex = 0;
  private returnCarIndex = 0;

  constructor(private readonly callbacks: DealershipCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'dealership-overlay';
    this.root.className = 'dealership-overlay hidden';
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Car Dealership');
    this.root.innerHTML = `
      <aside class="dealer-left-rail glass-panel">
        <div class="dealer-rail-head">
          <div id="dealer-filter-row" class="dealer-filter-row" role="tablist"></div>
          <span id="dealer-count-badge" class="dealer-count-badge"></span>
        </div>
        <div id="dealer-car-strip" class="dealer-car-strip"></div>
      </aside>
      <div class="dealer-stage-spacer" aria-hidden="true"></div>
      <aside id="dealer-spec-card" class="dealer-spec-card glass-panel"></aside>
    `;
    document.getElementById('app')!.appendChild(this.root);

    this.countBadgeEl = this.root.querySelector('#dealer-count-badge')!;
    this.filterRowEl = this.root.querySelector('#dealer-filter-row')!;
    this.specCardEl = this.root.querySelector('#dealer-spec-card')!;
    this.stripEl = this.root.querySelector('#dealer-car-strip')!;
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'menu-toast hidden';
    this.toastEl.setAttribute('role', 'status');
    this.root.appendChild(this.toastEl);

    currencyManager.subscribe(() => {
      if (this.openState) this.render();
    });
    liveProfile?.onShopChange(() => {
      if (this.openState) {
        const curCar = CAR_SPECS[this.browsingIndex];
        if (curCar && liveProfile?.isCarOwned(curCar.id)) {
          this.returnCarIndex = this.browsingIndex;
        }
        this.render();
      }
    });
    i18n.subscribe(() => {
      if (this.openState) this.render();
    });
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.add('hidden'), 2600);
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(initialCarIndex?: number): void {
    const curIdx = this.callbacks.getSelectedCarIndex();
    this.returnCarIndex = curIdx;
    if (initialCarIndex !== undefined && initialCarIndex >= 0 && initialCarIndex < CAR_SPECS.length) {
      this.browsingIndex = initialCarIndex;
    } else {
      const firstUnowned = CAR_SPECS.findIndex((c) => liveProfile && !liveProfile.isCarOwned(c.id));
      this.browsingIndex = firstUnowned >= 0 ? firstUnowned : curIdx;
    }
    this.activeFilter = 'all';
    this.openState = true;
    this.root.classList.remove('hidden');
    document.body.classList.add('dealership-open');
    this.callbacks.onOpenChange(true);
    if (this.browsingIndex !== curIdx) {
      this.callbacks.onPreviewCar(this.browsingIndex);
    }
    this.render();
  }

  /**
   * Closes Dealership. When `restoreReturnCar` is true, always restores the player's
   * previously active car if they only browsed without clicking "Drive This" or purchasing.
   */
  public close(restoreReturnCar = true): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('dealership-open');
    this.callbacks.onOpenChange(false);
    if (restoreReturnCar && this.browsingIndex !== this.returnCarIndex) {
      this.callbacks.onPreviewCar(this.returnCarIndex);
    }
  }

  public getBrowsingIndex(): number {
    return this.browsingIndex;
  }

  private isOwned(carId: string): boolean {
    return liveProfile ? liveProfile.isCarOwned(carId) : true;
  }

  private render(): void {
    const ownedCount = CAR_SPECS.filter((c) => this.isOwned(c.id)).length;
    this.countBadgeEl.textContent = t('dealerOwnedCount', { own: ownedCount, total: CAR_SPECS.length });

    this.renderFilters();
    this.renderSpecCard();
    this.renderStrip();
  }

  private getCarEffectiveClass(idx: number): PerformanceClass {
    const car = CAR_SPECS[idx];
    const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
    if (!this.isOwned(car.id)) return stockEval.carClass;
    const curLoadout = cosmeticManager.getLoadout(car.id);
    const curMech = performanceManager.getLoadout(car.id, curLoadout);
    return evaluateCarPerformance(car, curLoadout, curMech).carClass;
  }

  private getAvailableRankClasses(): PerformanceClass[] {
    const set = new Set<PerformanceClass>(['A', 'S1', 'S2']);
    CAR_SPECS.forEach((car, idx) => {
      const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
      set.add(stockEval.carClass);
      set.add(this.getCarEffectiveClass(idx));
    });
    return PERFORMANCE_CLASS_ORDER.filter((cls) => set.has(cls));
  }

  private renderFilters(): void {
    const rankClasses = this.getAvailableRankClasses();
    if (this.activeFilter !== 'all' && this.activeFilter !== 'unowned' && !rankClasses.includes(this.activeFilter)) {
      this.activeFilter = 'all';
    }
    const defs: { id: DealerFilter; label: string }[] = [
      { id: 'all', label: t('dealerFilterAll') },
      { id: 'unowned', label: t('dealerFilterUnowned') },
      ...rankClasses.map((cls) => ({ id: cls as DealerFilter, label: cls })),
    ];
    this.filterRowEl.innerHTML = '';
    for (const d of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `dealer-filter-btn ${this.activeFilter === d.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.activeFilter === d.id));
      btn.textContent = d.label;
      btn.addEventListener('click', () => {
        this.activeFilter = d.id;
        const list = this.getFilteredIndices();
        if (list.length > 0 && !list.includes(this.browsingIndex)) {
          this.browsingIndex = list[0];
          this.callbacks.onPreviewCar(this.browsingIndex);
        }
        this.render();
      });
      this.filterRowEl.appendChild(btn);
    }
  }

  private getFilteredIndices(): number[] {
    const out: number[] = [];
    CAR_SPECS.forEach((car, idx) => {
      if (this.activeFilter === 'all') out.push(idx);
      else if (this.activeFilter === 'unowned') {
        if (!this.isOwned(car.id)) out.push(idx);
      } else if (this.getCarEffectiveClass(idx) === this.activeFilter) {
        out.push(idx);
      }
    });
    return out;
  }

  private renderSpecCard(): void {
    const car = CAR_SPECS[this.browsingIndex] ?? CAR_SPECS[0];
    const entry = getCarShopEntry(car.id);
    const owned = this.isOwned(car.id);
    const bal = currencyManager.getBalance();
    const canAfford = bal >= entry.price;

    const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
    const maxEval = evaluateCarPerformance(car, MAX_TUNED_VISUAL, MAX_TUNED_MECH);
    const curLoadout = cosmeticManager.getLoadout(car.id);
    const curMech = performanceManager.getLoadout(car.id, curLoadout);
    const activeEval = owned ? evaluateCarPerformance(car, curLoadout, curMech) : stockEval;
    const kmh = Math.round(activeEval.effectiveSpec.maxSpeed * 3.6);

    const progressHtml = owned
      ? `<div class="dealer-owned-banner">${uiIcon('check', 13)} ${entry.freeStarter ? t('shopStarterTag') : t('shopOwnedTag')} · ${
          activeEval.pi !== stockEval.pi
            ? t('rankPromoted', {
                from: `${stockEval.carClass} ${stockEval.pi}`,
                to: `${activeEval.carClass} ${activeEval.pi}`,
              })
            : t('rankStockPi', { cls: stockEval.carClass, pi: stockEval.pi })
        }</div>`
      : (() => {
          const pct = Math.min(100, Math.round((bal / Math.max(1, entry.price)) * 100));
          return `
            <div class="car-shop-progress ${canAfford ? 'ready' : ''}">
              <div class="car-shop-prog-head">
                <span class="ico-inline">${canAfford ? uiIcon('unlock', 12) : uiIcon('lock', 12)} ${canAfford ? t('shopProgressReady') : t('shopProgressNeed', { need: formatCredits(entry.price - bal) })}</span>
                <span class="mono">${pct}%</span>
              </div>
              <div class="car-shop-prog-track"><div class="car-shop-prog-fill" style="width:${pct}%"></div></div>
            </div>
          `;
        })();

    const statBar = (label: string, val: number) => `
      <div class="stat-row">
        <span class="stat-label">${label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${Math.round(val)}%"></div></div>
        <span class="stat-val mono">${Math.round(val)}</span>
      </div>
    `;

    this.specCardEl.innerHTML = `
      <div class="dealer-spec-head">
        <div>
          <div class="dealer-car-name">${car.name}</div>
          <div class="dealer-car-sub">${i18n.getCarArchetype(car)} · ${kmh} km/h</div>
        </div>
        <div class="dealer-rank-col">
          <span class="car-rank-pill lg" data-rank="${activeEval.carClass}">${activeEval.carClass} ${activeEval.pi}</span>
          <span class="dealer-max-pot">${t('dealerMaxPotential', { cls: maxEval.carClass, pi: maxEval.pi })}</span>
        </div>
      </div>
      <p class="dealer-car-desc">${i18n.getCarDesc(car)}</p>
      ${progressHtml}
      <div class="dealer-stats">
        ${statBar(t('statSpeed'), activeEval.ratings.speed)}
        ${statBar(t('statAccel'), activeEval.ratings.accel)}
        ${statBar(t('statDrift'), activeEval.ratings.drift)}
        ${statBar(t('statNitro'), activeEval.ratings.nitro)}
      </div>
      <div class="dealer-util-row">
        <button id="btn-dealer-rev" class="dealer-util-btn" type="button">${uiIcon('flame', 14)} ${t('dealerRev')}</button>
        <button id="btn-dealer-drive" class="dealer-util-btn" type="button">${uiIcon('flag', 14)} ${t('dealerTestDrive')}</button>
      </div>
      <div class="dealer-primary-row">
        ${
          owned
            ? `<button id="btn-dealer-equip" class="dealer-cta owned" type="button">${uiIcon('play', 14)} ${t('dealerDriveThis')}</button>
               <button id="btn-dealer-garage" class="dealer-cta secondary" type="button">${uiIcon('wrench', 14)} ${t('btnCustomizeCar')}</button>`
            : `<button id="btn-dealer-buy" class="dealer-cta ${canAfford ? 'buy' : 'locked'}" type="button">
                 ${canAfford ? uiIcon('unlock', 14) : uiIcon('lock', 14)} ${t('dealerBuyCta', { price: formatCredits(entry.price) })}
               </button>`
        }
      </div>
    `;

    this.specCardEl.querySelector('#btn-dealer-rev')?.addEventListener('click', () => this.callbacks.onRevPreview());
    this.specCardEl.querySelector('#btn-dealer-drive')?.addEventListener('click', () => {
      this.callbacks.onTestDrive(this.browsingIndex);
    });
    this.specCardEl.querySelector('#btn-dealer-equip')?.addEventListener('click', () => {
      this.returnCarIndex = this.browsingIndex;
      this.callbacks.onSelectOwnedCarAndClose(this.browsingIndex);
      this.close(false);
    });
    this.specCardEl.querySelector('#btn-dealer-garage')?.addEventListener('click', () => {
      this.returnCarIndex = this.browsingIndex;
      this.close(false);
      this.callbacks.onOpenGarageForCar(this.browsingIndex);
    });
    this.specCardEl.querySelector('#btn-dealer-buy')?.addEventListener('click', () => {
      if (!canAfford) {
        const msg = t('garageInsufficientCr', { need: formatCredits(entry.price - bal) });
        this.showToast(msg);
        this.callbacks.onNotify?.(msg);
        return;
      }
      this.callbacks.onRequestBuyCar(car.id as CarId);
    });
  }

  private renderStrip(): void {
    const indices = this.getFilteredIndices();
    const bal = currencyManager.getBalance();
    this.stripEl.innerHTML = '';

    if (indices.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'dealer-empty';
      empty.textContent = t('dealerEmptyFilter');
      this.stripEl.appendChild(empty);
      return;
    }

    for (const idx of indices) {
      const car = CAR_SPECS[idx];
      const entry = getCarShopEntry(car.id);
      const owned = this.isOwned(car.id);
      const canBuy = !owned && bal >= entry.price;
      const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
      const curLoadout = cosmeticManager.getLoadout(car.id);
      const curMech = performanceManager.getLoadout(car.id, curLoadout);
      const dispEval = owned ? evaluateCarPerformance(car, curLoadout, curMech) : stockEval;

      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.carId = car.id;
      card.className = `dealer-card ${idx === this.browsingIndex ? 'active' : ''} ${owned ? 'owned' : canBuy ? 'can-buy' : 'locked'}`;
      card.innerHTML = `
        <img class="dealer-card-img" src="${import.meta.env.BASE_URL}images/cars/${car.id}.webp" alt="" />
        <div class="dealer-card-info">
          <div class="dealer-card-name">${car.name}</div>
          <div class="dealer-card-subline">
            <span class="car-rank-pill" data-rank="${dispEval.carClass}">${dispEval.carClass} ${dispEval.pi}</span>
            <span class="car-shop-tag ${owned ? 'owned' : canBuy ? 'can-buy' : 'locked'}">
              ${owned ? (entry.freeStarter ? t('shopStarterTag') : t('shopOwnedTag')) : formatCreditsCompact(entry.price, i18n.isZh)}
            </span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => {
        if (this.browsingIndex === idx) return;
        this.browsingIndex = idx;
        this.callbacks.onPreviewCar(idx);
        this.renderSpecCard();
        this.renderStrip();
      });
      this.stripEl.appendChild(card);
    }
    this.stripEl.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
}

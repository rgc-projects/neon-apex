import { CAR_SPECS } from '../config/cars';
import { i18n, t } from '../i18n/i18n';
import { getCarShopEntry } from '../progression/CarShop';
import { cosmeticManager } from '../progression/CosmeticManager';
import { currencyManager, formatCredits, formatCreditsCompact } from '../progression/CurrencyManager';
import { evaluateCarPerformance, type PerformanceClass } from '../progression/PerformanceCalculator';
import { performanceManager } from '../progression/PerformanceManager';
import { liveProfile } from '../progression/ProfileRepository';
import { createDefaultLoadout, type CarId } from '../progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../progression/VehicleMechanicalLoadout';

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

export class DealershipUI {
  private readonly root: HTMLDivElement;
  private readonly countBadgeEl: HTMLElement;
  private readonly filterRowEl: HTMLElement;
  private readonly crPillEl: HTMLElement;
  private readonly specCardEl: HTMLElement;
  private readonly stripEl: HTMLElement;

  private openState = false;
  private activeFilter: DealerFilter = 'all';
  private browsingIndex = 0;
  private returnCarIndex = 0;

  constructor(private readonly callbacks: DealershipCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'dealership-overlay';
    this.root.className = 'dealership-overlay hidden';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.innerHTML = `
      <header class="dealer-topbar">
        <div class="dealer-top-left">
          <button id="btn-dealer-close" class="dealer-back-btn" type="button">← <span data-dealer-back></span></button>
          <div class="dealer-title-wrap">
            <h2 class="dealer-title" data-dealer-title></h2>
            <span id="dealer-count-badge" class="dealer-count-badge"></span>
          </div>
        </div>
        <div id="dealer-filter-row" class="dealer-filter-row" role="tablist"></div>
        <span id="dealer-cr-pill" class="menu-cr-pill">💰 80,000 CR</span>
      </header>
      <div class="dealer-stage-mid">
        <aside id="dealer-spec-card" class="dealer-spec-card glass-panel"></aside>
      </div>
      <div class="dealer-bottom-dock">
        <div id="dealer-car-strip" class="dealer-car-strip"></div>
      </div>
    `;
    document.getElementById('app')!.appendChild(this.root);

    this.countBadgeEl = this.root.querySelector('#dealer-count-badge')!;
    this.filterRowEl = this.root.querySelector('#dealer-filter-row')!;
    this.crPillEl = this.root.querySelector('#dealer-cr-pill')!;
    this.specCardEl = this.root.querySelector('#dealer-spec-card')!;
    this.stripEl = this.root.querySelector('#dealer-car-strip')!;

    this.root.querySelector('#btn-dealer-close')!.addEventListener('click', () => this.close(true));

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

  public isOpen(): boolean {
    return this.openState;
  }

  public open(initialCarIndex?: number): void {
    const curIdx = this.callbacks.getSelectedCarIndex();
    this.returnCarIndex = curIdx;
    // If opening Dealership directly and player has unowned cars, default focus to first unowned car so shop shines immediately!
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

  public close(restoreOwnedIfUnowned = true): void {
    if (!this.openState) return;
    this.openState = false;
    this.root.classList.add('hidden');
    document.body.classList.remove('dealership-open');
    this.callbacks.onOpenChange(false);
    if (restoreOwnedIfUnowned) {
      const curCar = CAR_SPECS[this.browsingIndex];
      const owned = liveProfile ? liveProfile.isCarOwned(curCar.id) : true;
      if (!owned) {
        this.callbacks.onPreviewCar(this.returnCarIndex);
      }
    }
  }

  public getBrowsingIndex(): number {
    return this.browsingIndex;
  }

  private isOwned(carId: string): boolean {
    return liveProfile ? liveProfile.isCarOwned(carId) : true;
  }

  private render(): void {
    const backEl = this.root.querySelector('[data-dealer-back]');
    if (backEl) backEl.textContent = t('dealerBack');
    const titleEl = this.root.querySelector('[data-dealer-title]');
    if (titleEl) titleEl.textContent = `🛒 ${t('dealerTitle')}`;

    const ownedCount = CAR_SPECS.filter((c) => this.isOwned(c.id)).length;
    this.countBadgeEl.textContent = t('dealerOwnedCount', { own: ownedCount, total: CAR_SPECS.length });

    const bal = currencyManager.getBalance();
    this.crPillEl.textContent = `💰 ${formatCreditsCompact(bal, i18n.isZh)}`;
    this.crPillEl.title = formatCredits(bal);

    this.renderFilters();
    this.renderSpecCard();
    this.renderStrip();
  }

  private renderFilters(): void {
    const defs: { id: DealerFilter; label: string }[] = [
      { id: 'all', label: t('dealerFilterAll') },
      { id: 'unowned', label: t('dealerFilterUnowned') },
      { id: 'A', label: 'A' },
      { id: 'S1', label: 'S1' },
      { id: 'S2', label: 'S2' },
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
      const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
      if (this.activeFilter === 'all') out.push(idx);
      else if (this.activeFilter === 'unowned') {
        if (!this.isOwned(car.id)) out.push(idx);
      } else if (stockEval.carClass === this.activeFilter) {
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
      ? `<div class="dealer-owned-banner">✓ ${entry.freeStarter ? t('shopStarterTag') : t('shopOwnedTag')} · ${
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
                <span>${canAfford ? '🔓 ' + t('shopProgressReady') : '🔒 ' + t('shopProgressNeed', { need: formatCredits(entry.price - bal) })}</span>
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
        <button id="btn-dealer-rev" class="dealer-util-btn" type="button">🔥 ${t('dealerRev')}</button>
        <button id="btn-dealer-drive" class="dealer-util-btn" type="button">🏁 ${t('dealerTestDrive')}</button>
      </div>
      <div class="dealer-primary-row">
        ${
          owned
            ? `<button id="btn-dealer-equip" class="dealer-cta owned" type="button">🏎 ${t('dealerDriveThis')}</button>
               <button id="btn-dealer-garage" class="dealer-cta secondary" type="button">🎨 ${t('btnCustomizeCar')}</button>`
            : `<button id="btn-dealer-buy" class="dealer-cta ${canAfford ? 'buy' : 'locked'}" type="button">
                 ${canAfford ? '🔓' : '🔒'} ${t('dealerBuyCta', { price: formatCredits(entry.price) })}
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
        this.callbacks.onNotify?.(t('shopLockedRaceMsg', { car: car.name, price: formatCredits(entry.price) }));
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
        <div class="dealer-card-top">
          <span class="car-rank-pill" data-rank="${dispEval.carClass}">${dispEval.carClass} ${dispEval.pi}</span>
          <span class="car-shop-tag ${owned ? 'owned' : canBuy ? 'can-buy' : 'locked'}">
            ${owned ? (entry.freeStarter ? '★ ' + t('shopStarterTag') : '✓ ' + t('shopOwnedTag')) : `${canBuy ? '🔓' : '🔒'} ${formatCreditsCompact(entry.price, i18n.isZh)}`}
          </span>
        </div>
        <img class="dealer-card-img" src="${import.meta.env.BASE_URL}images/cars/${car.id}.webp" alt="" />
        <div class="dealer-card-foot">
          <span class="dealer-card-name">${car.name}</span>
          <span class="dealer-card-arch">${i18n.getCarArchetype(car)}</span>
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

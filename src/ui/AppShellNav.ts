import { CAR_SPECS } from '../config/cars';
import { i18n, t } from '../i18n/i18n';
import { ACHIEVEMENTS } from '../progression/AchievementCatalog';
import { getCarShopEntry } from '../progression/CarShop';
import { currencyManager, formatCredits, formatCreditsCompact } from '../progression/CurrencyManager';
import { liveProfile } from '../progression/ProfileRepository';
import { getAllRoutes } from '../race/RaceRoute';
import { uiIcon, type UiIconName } from './components/UiIcons';

export type ShellPage = 'lobby' | 'tracks' | 'garage' | 'dealership' | 'customize' | 'achievements';

export interface AppShellCallbacks {
  onNavigate: (page: ShellPage) => void;
  onOpenSettings: () => void;
}

interface NavTabDef {
  id: ShellPage;
  icon: UiIconName;
  labelKey: Parameters<typeof t>[0];
}

const NAV_TABS: readonly NavTabDef[] = [
  { id: 'lobby', icon: 'home', labelKey: 'shellLobby' },
  { id: 'tracks', icon: 'map', labelKey: 'shellTracks' },
  { id: 'garage', icon: 'garage', labelKey: 'hubNavGarage' },
  { id: 'dealership', icon: 'shop', labelKey: 'hubNavDealer' },
  { id: 'customize', icon: 'wrench', labelKey: 'hubNavCustomize' },
  { id: 'achievements', icon: 'medal', labelKey: 'hubNavAchievements' },
];

/**
 * Unified Persistent Top Navigation Shell (`#app-shell-bar`).
 * Renders a single consistent header & page-switcher across Lobby, Track Atlas,
 * My Garage, Car Dealership, Customize Workshop, and Achievements.
 */
export class AppShellNav {
  private readonly root: HTMLElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly backLabelEl: HTMLElement;
  private readonly brandBtn: HTMLButtonElement;
  private readonly tabsHost: HTMLElement;
  private readonly crBtn: HTMLButtonElement;
  private readonly crValEl: HTMLElement;
  private readonly settingsBtn: HTMLButtonElement;
  private readonly settingsLabelEl: HTMLElement;
  private readonly tabButtons = new Map<ShellPage, HTMLButtonElement>();
  private readonly totalRoutes = getAllRoutes().length;

  private activePage: ShellPage = 'lobby';
  private visible = true;

  constructor(private readonly callbacks: AppShellCallbacks) {
    this.root = document.getElementById('app-shell-bar')!;
    this.backBtn = document.getElementById('shell-back-btn') as HTMLButtonElement;
    this.backLabelEl = document.getElementById('shell-back-label')!;
    this.brandBtn = document.getElementById('shell-brand-btn') as HTMLButtonElement;
    this.tabsHost = document.getElementById('shell-nav-tabs')!;
    this.crBtn = document.getElementById('shell-cr-btn') as HTMLButtonElement;
    this.crValEl = document.getElementById('shell-cr-val')!;
    this.settingsBtn = document.getElementById('shell-settings-btn') as HTMLButtonElement;
    this.settingsLabelEl = document.getElementById('shell-settings-label')!;

    this.buildStaticIcons();
    this.buildTabs();

    this.backBtn.addEventListener('click', () => this.callbacks.onNavigate('lobby'));
    this.brandBtn.addEventListener('click', () => this.callbacks.onNavigate('lobby'));
    this.crBtn.addEventListener('click', () => this.callbacks.onNavigate('dealership'));
    this.settingsBtn.addEventListener('click', () => this.callbacks.onOpenSettings());

    currencyManager.subscribe(() => this.syncDynamicBadges());
    liveProfile?.onShopChange(() => this.syncDynamicBadges());
    liveProfile?.onEdit(() => this.syncDynamicBadges());
    i18n.subscribe(() => this.syncLabels());

    this.syncLabels();
    this.syncDynamicBadges();
    this.setActivePage('lobby');
  }

  private buildStaticIcons(): void {
    const backIco = document.getElementById('shell-back-ico');
    if (backIco) backIco.innerHTML = uiIcon('back', 15);
    const crIco = document.getElementById('shell-cr-ico');
    if (crIco) crIco.innerHTML = uiIcon('coin', 15);
    const setIco = document.getElementById('shell-settings-ico');
    if (setIco) setIco.innerHTML = uiIcon('settings', 15);
  }

  private buildTabs(): void {
    this.tabsHost.innerHTML = '';
    for (const def of NAV_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.id = `shell-tab-${def.id}`;
      btn.dataset.page = def.id;
      btn.className = `shell-nav-tab ${def.id === 'dealership' ? 'dealer-tab' : ''}`;
      btn.innerHTML = `
        <span class="shell-tab-ico">${uiIcon(def.icon, 15)}</span>
        <span class="shell-tab-label"></span>
        <span class="shell-tab-badge hidden"></span>
        ${def.id === 'dealership' ? '<span class="shell-tab-dot hidden" aria-hidden="true"></span>' : ''}
      `;
      btn.addEventListener('click', () => {
        if (this.activePage === def.id && def.id !== 'lobby') {
          this.callbacks.onNavigate('lobby');
        } else {
          this.callbacks.onNavigate(def.id);
        }
      });
      this.tabsHost.appendChild(btn);
      this.tabButtons.set(def.id, btn);
    }
  }

  public getActivePage(): ShellPage {
    return this.activePage;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
  }

  public setActivePage(page: ShellPage): void {
    this.activePage = page;
    const isSub = page !== 'lobby';
    this.backBtn.classList.toggle('hidden', !isSub);
    this.root.dataset.page = page;
    document.body.classList.toggle('shell-subpage', isSub);

    this.tabButtons.forEach((btn, id) => {
      const active = id === page;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (this.visible) {
      this.tabButtons.get(page)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  public syncLabels(): void {
    this.backLabelEl.textContent = t('shellBackLobby');
    this.settingsLabelEl.textContent = t('btnSettings');
    this.settingsBtn.title = t('btnSettingsTitle');
    for (const def of NAV_TABS) {
      const btn = this.tabButtons.get(def.id);
      const lbl = btn?.querySelector('.shell-tab-label');
      if (lbl) lbl.textContent = t(def.labelKey);
    }
    this.syncDynamicBadges();
  }

  public syncDynamicBadges(): void {
    const bal = currencyManager.getBalance();
    this.crValEl.textContent = formatCreditsCompact(bal, i18n.isZh);
    this.crBtn.title = `${formatCredits(bal)} · ${t('dealerTitle')}`;

    const tracksBadge = this.tabButtons.get('tracks')?.querySelector('.shell-tab-badge');
    if (tracksBadge) {
      tracksBadge.textContent = String(this.totalRoutes);
      tracksBadge.classList.remove('hidden');
    }

    const ownedCount = CAR_SPECS.filter((c) => (liveProfile ? liveProfile.isCarOwned(c.id) : true)).length;
    const garageBadge = this.tabButtons.get('garage')?.querySelector('.shell-tab-badge');
    if (garageBadge) {
      garageBadge.textContent = `${ownedCount}/${CAR_SPECS.length}`;
      garageBadge.classList.remove('hidden');
    }

    const hasAffordable = CAR_SPECS.some((c) => {
      if (!liveProfile || liveProfile.isCarOwned(c.id)) return false;
      return bal >= getCarShopEntry(c.id).price;
    });
    const dot = this.tabButtons.get('dealership')?.querySelector('.shell-tab-dot');
    dot?.classList.toggle('hidden', !hasAffordable);

    const achUnlocked = liveProfile?.getUnlockedAchievements().size ?? 0;
    const achBadge = this.tabButtons.get('achievements')?.querySelector('.shell-tab-badge');
    if (achBadge) {
      achBadge.textContent = `${achUnlocked}/${ACHIEVEMENTS.length}`;
      achBadge.classList.remove('hidden');
    }
  }
}

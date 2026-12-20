import { renderLookStrips, renderPodiumLookTray, selectBuildSlot, syncSelectedSlotToBuild } from './components/LookPresets';
import type { StudioThumbnailRenderer } from '../vfx/StudioThumbnailRenderer';
import { createVehicleSelectorCard } from './components/VehicleSelectorCard';
import { buildTrackPosterSvg, getTrackBiomeMeta } from './components/TrackPosterArt';
import { uiIcon } from './components/UiIcons';
import { AchievementsModal } from './AchievementsModal';
import { CAR_SPECS } from '../config/cars';
import { TRACK_CONFIGS } from '../config/tracks';
import { i18n, t } from '../i18n/i18n';
import { ACHIEVEMENTS } from '../progression/AchievementCatalog';
import { DIFFICULTY_PROFILES } from '../ai/AILoadoutMatcher';
import { getCarShopEntry } from '../progression/CarShop';
import { cosmeticManager } from '../progression/CosmeticManager';
import { calculateAssistBonus, ownedPresetBuild, currencyManager, formatCredits, formatCreditsCompact } from '../progression/CurrencyManager';
import { masteryManager } from '../progression/MasteryManager';
import { evaluateCarPerformance, getClassIndex, PERFORMANCE_CLASS_ORDER, type PerformanceClass } from '../progression/PerformanceCalculator';
import { performanceManager } from '../progression/PerformanceManager';
import { liveProfile } from '../progression/ProfileRepository';
import { createDefaultLoadout, isValidCarId, type CarId } from '../progression/VehicleVisualLoadout';
import { createDefaultMechanicalLoadout } from '../progression/VehicleMechanicalLoadout';
import { computeCheckpointTs, computeRouteDistance } from '../race/RaceProgress';
import { getAllRoutes, getTrackConfigById } from '../race/RaceRoute';
import { recordsManager, trophyIcon } from '../records/RecordsManager';
import { AIDifficulty, NitroIntensityMode, settingsManager } from '../settings/SettingsManager';
import { TrackSpline } from '../track/TrackSpline';
import { RaceRouteDef, TrackConfig } from '../types';
import { formatTime } from '../utils/math';

export interface MenuCallbacks {
  studio: StudioThumbnailRenderer;
  onSelectCar: (index: number) => void;
  onSelectTrack: (index: number) => void;
  onSelectRoute: (route: RaceRouteDef) => void;
  onEquipCosmetic: (packId: string) => void;
  onSelectLaps: (laps: number) => void;
  onStartRace: () => void;
  onToggleAudio: () => boolean;
  onToggleTouch: () => boolean;
  onToggleFullscreen: () => void;
  onToggleDriftNitro: () => boolean;
  onToggleOverdrive: () => boolean;
  onToggleHyperNitro: () => boolean;
  onSelectNitroIntensity?: (mode: NitroIntensityMode) => void;
  onOpenSettings: () => void;
  onOpenGarage?: () => void;
  onOpenDealership?: (initialCarIndex?: number) => void;
  onCarPurchased?: (carId: CarId) => void;
  onSubPageChange?: (page: 'lobby' | 'tracks' | 'garage' | 'achievements') => void;
  onToggleLang: () => void;
  onNotify?: (msg: string) => void;
}

type TrackCategory = 'all' | 'all-routes' | 'reverse' | 'sector' | 'license' | 'classic' | 'drift' | 'mega' | 'fav';
type TrackSort = 'default' | 'len-asc' | 'len-desc' | 'bank-desc';

interface RouteMeta {
  index: number;
  trackIndex: number;
  route: RaceRouteDef;
  config: TrackConfig;
  lengthMeters: number;
  elevSpan: number;
  hyperZoneCount: number;
  svgPath: string;
  svgCheckpoints: { x: number; y: number }[];
  svgStart?: { x: number; y: number };
  svgEnd?: { x: number; y: number };
  isClassic: boolean;
  isDrift: boolean;
  isMega: boolean;
}

export class MenuUI {
  private readonly root = document.getElementById('menu-overlay')!;
  private readonly carListEl = document.getElementById('car-cards')!;
  private readonly carSpecsEl = document.getElementById('car-specs')!;
  private readonly openGarageBtn = document.getElementById('btn-open-garage');
  private readonly openDealerBtn = document.getElementById('btn-open-dealer');
  private readonly hubGarageBtn = document.getElementById('btn-hub-garage');
  private readonly hubGarageSubEl = document.getElementById('hub-garage-sub');
  private readonly hubDealerDotEl = document.getElementById('hub-dealer-dot');
  private readonly hubAchSubEl = document.getElementById('hub-ach-sub');
  private readonly hubActiveCarCard = document.getElementById('hub-active-car-card');
  private readonly hubSwitchCarBtn = document.getElementById('btn-hub-switch-car');
  private readonly quickCarPopoverEl = document.getElementById('hub-quick-car-popover');
  private readonly hubToggleTracksBtn = document.getElementById('btn-hub-toggle-tracks');
  private readonly quickTrackPanelEl = document.getElementById('hub-quick-track-panel');
  private readonly openAtlasFootBtn = document.getElementById('btn-hub-open-atlas-foot');
  private readonly hubCarRankEl = document.getElementById('hub-car-rank');
  private readonly hubCarSubEl = document.getElementById('hub-car-sub');
  private readonly hubCarMasteryEl = document.getElementById('hub-car-mastery');
  private readonly garageDrawerEl = document.getElementById('my-garage-drawer');
  private readonly garageDrawerCountEl = document.getElementById('hub-drawer-count');
  private readonly garageFilterRowEl = document.getElementById('garage-filter-row');
  private garageRankFilter: 'all' | PerformanceClass = 'all';
  private garageEmptyEl: HTMLDivElement | null = null;
  private readonly closeGarageDrawerBtn = document.getElementById('btn-close-garage-drawer');
  private readonly drawerCustomizeBtn = document.getElementById('btn-drawer-customize');
  private readonly drawerDealerBtn = document.getElementById('btn-drawer-dealer');
  private readonly menuAchPillEl = document.getElementById('menu-ach-pill');
  private readonly menuCrPillEl = document.getElementById('menu-cr-pill');
  private readonly carShopModal = document.getElementById('car-shop-modal');
  private readonly carShopModalBody = document.getElementById('car-shop-modal-body');
  private readonly carShopCloseBtn = document.getElementById('btn-close-car-shop');
  private readonly carShopCancelBtn = document.getElementById('btn-car-shop-cancel');
  private readonly carShopConfirmBtn = document.getElementById('btn-car-shop-confirm') as HTMLButtonElement | null;
  private readonly achievementsModal: AchievementsModal;
  private pendingBuyCarId: CarId | null = null;
  private readonly trackListEl = document.getElementById('track-cards');
  private readonly trackInfoEl = document.getElementById('track-info');
  private readonly showcaseCarName = document.getElementById('showcase-car-name')!;
  private readonly showcaseTrackName = document.getElementById('showcase-track-name')!;
  private readonly rewardMulPillEl = document.getElementById('menu-reward-mul-pill');
  private readonly launchSubEl = document.getElementById('launch-sub')!;
  private readonly settingsBtn = document.getElementById('btn-menu-settings');
  private readonly driftNitroBtn = document.getElementById('btn-menu-drift-nitro')!;
  private readonly driftNitroStateEl = document.getElementById('drift-nitro-state')!;
  private readonly overdriveBtn = document.getElementById('btn-menu-overdrive')!;
  private readonly overdriveStateEl = document.getElementById('overdrive-state')!;
  private readonly hyperNitroBtn = document.getElementById('btn-menu-hyper-nitro')!;
  private readonly hyperNitroStateEl = document.getElementById('hyper-nitro-state')!;
  private readonly nitroIntensityBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#menu-nitro-intensity-seg .mods-nitro-btn')
  );
  private readonly modsTriggerBtn = document.getElementById('btn-menu-mods');
  private readonly modsPopover = document.getElementById('race-mods-popover');
  private readonly modsCloseBtn = document.getElementById('btn-close-mods');
  private readonly modsCountEl = document.getElementById('mods-active-count');
  private readonly controlsModal = document.getElementById('controls-modal')!;
  private readonly closeControlsBtn = document.getElementById('btn-close-controls')!;
  private readonly startBtn = document.getElementById('btn-start-race')!;
  private readonly launchTextEl = document.querySelector<HTMLElement>('#btn-start-race .launch-text')!;
  private readonly lapSelectorEl = document.getElementById('lap-selector');
  private readonly aiSelectorEl = document.getElementById('ai-diff-selector');
  private readonly lapButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#lap-selector .lap-opt-btn')
  );
  private readonly aiButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('#ai-diff-selector .ai-opt-btn')
  );

  // Quick recommendation buttons
  private readonly quickPlayBtn = document.getElementById('btn-quick-play');
  private readonly unconqueredBtn = document.getElementById('btn-unconquered');

  // Compact Active Circuit Hub & Scalable Catalog Modal elements
  private readonly openCatalogBtn = document.getElementById('btn-open-catalog')!;
  private readonly trackTotalCountEl = document.getElementById('track-total-count');
  private readonly trackTrophyPillEl = document.getElementById('track-trophy-pill');
  private readonly prevTrackBtn = document.getElementById('btn-prev-track');
  private readonly nextTrackBtn = document.getElementById('btn-next-track');
  private readonly heroFavBtn = document.getElementById('btn-hero-fav');
  private readonly heroNameEl = document.getElementById('hero-track-name')!;
  private readonly heroBadgeEl = document.getElementById('hero-track-badge')!;
  private readonly heroSubEl = document.getElementById('hero-track-sub');
  private readonly heroBlueprintBox = document.getElementById('hero-blueprint-box');
  private readonly heroPosterHostEl = document.getElementById('hero-poster-host');
  private readonly heroBiomeTagEl = document.getElementById('hero-biome-tag');
  private readonly hubAllTracksTxtEl = document.getElementById('hub-all-tracks-txt');
  private readonly hubSetupIcoEl = document.getElementById('hub-setup-ico');
  private readonly hubSetupSummaryEl = document.getElementById('hub-setup-summary');
  private readonly heroSvgEl = document.getElementById('hero-track-svg');
  private readonly heroQuickChipsEl = document.getElementById('hero-quick-chips')!;
  private readonly sidebarCatTabsEl = document.getElementById('sidebar-cat-tabs');

  private readonly catalogModal = document.getElementById('circuit-catalog-modal')!;
  private readonly closeCatalogBtn = document.getElementById('btn-close-catalog');
  private readonly catalogMatchBadgeEl = document.getElementById('catalog-match-badge')!;
  private readonly catalogSearchInput = document.getElementById('catalog-search-input') as HTMLInputElement;
  private readonly catalogCatSelect = document.getElementById('catalog-cat-select') as HTMLSelectElement | null;
  private readonly catalogFavFilterBtn = document.getElementById('btn-catalog-fav-only') as HTMLButtonElement | null;
  private readonly catalogSortSelect = document.getElementById('catalog-sort-select') as HTMLSelectElement;
  private readonly catalogCatTabsEl = document.getElementById('catalog-cat-tabs')!;
  private readonly catalogGridEl = document.getElementById('catalog-grid')!;
  private readonly catalogInspectorEl = document.getElementById('catalog-inspector');

  private readonly hubPodiumLooksEl = document.getElementById('hub-podium-looks');
  private selectedCar = 0;
  private selectedRouteIndex = 0;
  private previewRouteIndex = 0;
  private selectedLaps = TRACK_CONFIGS[0].laps;
  private sidebarCategory: TrackCategory = 'all';
  private catalogCategory: TrackCategory = 'all';
  private catalogFavOnly = false;
  private catalogSort: TrackSort = 'default';
  private catalogQuery = '';
  private readonly favorites = new Set<string>();
  private readonly routeMetas: RouteMeta[] = [];
  private carCardButtons: HTMLButtonElement[] = [];
  private specDescEl: HTMLParagraphElement | null = null;
  private specStatFills: HTMLElement[] = [];
  private specStatVals: HTMLElement[] = [];
  private specStatLabels: HTMLElement[] = [];
  private shopProgressEl: HTMLDivElement | null = null;
  private carRankStripEl: HTMLDivElement | null = null;
  private readonly menuToastEl: HTMLDivElement;
  private menuToastTimer = 0;

  private currentMuted = false;
  private currentTouch = false;
  private currentFullscreen = false;
  private currentDriftNitro = false;
  private currentOverdrive = false;
  private currentHyperNitro = false;
  private initialBootSpline: { trackId: string; spline: TrackSpline } | null = null;

  constructor(private readonly callbacks: MenuCallbacks) {
    this.achievementsModal = new AchievementsModal((open) => {
      if (open) {
        this.setModsPopoverOpen(false);
        this.setGarageDrawerOpen(false, false);
        this.closeCatalog(false);
        this.callbacks.onSubPageChange?.('achievements');
      } else if (this.isOnLobbyOnly()) {
        this.callbacks.onSubPageChange?.('lobby');
      }
    });
    this.menuToastEl = document.createElement('div');
    this.menuToastEl.className = 'menu-toast hidden';
    this.menuToastEl.setAttribute('role', 'status');
    this.root.appendChild(this.menuToastEl);
    this.root.classList.toggle('car-dock-open', !document.getElementById('hub-car-dock')?.classList.contains('collapsed'));
    this.root.classList.toggle('garage-drawer-open', Boolean(this.garageDrawerEl && !this.garageDrawerEl.classList.contains('hidden')));
    this.mountVectorIcons();
    this.loadFavorites();
    liveProfile?.onRestore(() => {
      this.loadFavorites();
      this.refreshFavorites();
    });

    // Stream parent splines one track at a time (peak 1 spline in RAM instead of all 11 / 276K vectors!)
    // and retain only track 0's forward spline so GameEngine.loadTrack(0) reuses it directly.
    const allRoutes = getAllRoutes();
    const routesByTrack = new Map<string, { route: RaceRouteDef; index: number }[]>();
    allRoutes.forEach((route, index) => {
      let bucket = routesByTrack.get(route.trackId);
      if (!bucket) {
        bucket = [];
        routesByTrack.set(route.trackId, bucket);
      }
      bucket.push({ route, index });
    });

    const metaByIndex: RouteMeta[] = new Array(allRoutes.length);
    TRACK_CONFIGS.forEach((cfg, trackIndex) => {
      const group = routesByTrack.get(cfg.id);
      if (!group || group.length === 0) return;

      const parentSpline = new TrackSpline(cfg);
      if (trackIndex === 0) {
        this.initialBootSpline = { trackId: cfg.id, spline: parentSpline };
      }

      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < parentSpline.sampleCount; i += 4) {
        const y = parentSpline.samples[i].pos.y;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const elevSpan = Math.max(0, Math.round(maxY - minY));
      const { points } = parentSpline.getMinimapOutline(10);
      const fullSvgPath =
        points
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(8 + p.x * 84).toFixed(1)} ${(8 + p.y * 64).toFixed(1)}`)
          .join(' ') + ' Z';
      const parentHyperZones = parentSpline.hyperZones.length;

      for (const { route, index } of group) {
        const lengthMeters =
          route.kind === 'sector'
            ? Math.round(computeRouteDistance(parentSpline.totalLength, route.startT, route.endT))
            : Math.round(parentSpline.totalLength);

        let svgPath = fullSvgPath;
        let svgCheckpoints: { x: number; y: number }[] = [];
        let svgStart: { x: number; y: number } | undefined;
        let svgEnd: { x: number; y: number } | undefined;

        if (route.kind === 'sector') {
          const cpTs = computeCheckpointTs(route);
          const sec = parentSpline.getSectorMinimapOutline(route.startT, route.endT, cpTs);
          svgPath = sec.points
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(8 + p.x * 84).toFixed(1)} ${(8 + p.y * 64).toFixed(1)}`)
            .join(' ');
          svgCheckpoints = sec.checkpoints.map((p) => ({ x: 8 + p.x * 84, y: 8 + p.y * 64 }));
          if (sec.points.length >= 2) {
            svgStart = { x: 8 + sec.points[0].x * 84, y: 8 + sec.points[0].y * 64 };
            const last = sec.points[sec.points.length - 1];
            svgEnd = { x: 8 + last.x * 84, y: 8 + last.y * 64 };
          }
        }

        const isForwardCircuit = route.mode === 'race' && route.direction === 'forward';
        metaByIndex[index] = {
          index,
          trackIndex,
          route,
          config: cfg,
          lengthMeters,
          elevSpan,
          hyperZoneCount: route.kind === 'circuit' ? parentHyperZones : 0,
          svgPath,
          svgCheckpoints,
          svgStart,
          svgEnd,
          isClassic: isForwardCircuit && lengthMeters < 6000,
          isDrift:
            isForwardCircuit &&
            (cfg.theme === 'mountain' ||
              cfg.theme === 'nujiang' ||
              cfg.theme === 'fjord' ||
              cfg.theme === 'akina' ||
              cfg.id === 'monaco-harbor'),
          isMega: isForwardCircuit && lengthMeters >= 10000,
        };
      }
    });
    for (const m of metaByIndex) {
      if (m) this.routeMetas.push(m);
    }

    if (this.trackTotalCountEl) {
      this.trackTotalCountEl.textContent = String(this.routeMetas.length);
    }

    const syncCrPill = (): void => {
      if (this.menuCrPillEl) {
        const bal = currencyManager.getBalance();
        this.menuCrPillEl.textContent = `💰 ${formatCreditsCompact(bal, i18n.isZh)}`;
        this.menuCrPillEl.title = formatCredits(bal);
      }
      this.syncCarShopStates();
    };
    const syncAchPill = (): void => {
      const done = liveProfile?.getUnlockedAchievements().size ?? 0;
      if (this.hubAchSubEl) {
        this.hubAchSubEl.textContent = `${done}/${ACHIEVEMENTS.length}`;
      } else if (this.menuAchPillEl) {
        this.menuAchPillEl.textContent = `🎖 ${done}/${ACHIEVEMENTS.length}`;
      }
    };
    syncCrPill();
    syncAchPill();
    currencyManager.subscribe(syncCrPill);
    liveProfile?.onShopChange(() => {
      this.syncCarShopStates();
    });
    liveProfile?.onAchievementsChange(() => {
      syncAchPill();
      syncCrPill();
    });

    this.menuAchPillEl?.addEventListener('click', () => {
      this.setModsPopoverOpen(false);
      this.setGarageDrawerOpen(false);
      this.achievementsModal.open();
    });
    this.menuCrPillEl?.addEventListener('click', () => {
      this.setModsPopoverOpen(false);
      this.setGarageDrawerOpen(false);
      this.callbacks.onOpenDealership?.();
    });
    this.openDealerBtn?.addEventListener('click', () => {
      this.setModsPopoverOpen(false);
      this.setGarageDrawerOpen(false);
      this.callbacks.onOpenDealership?.();
    });
    this.hubGarageBtn?.addEventListener('click', () => {
      this.setModsPopoverOpen(false);
      this.toggleGarageDrawer();
    });
    this.hubActiveCarCard?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModsPopoverOpen(false);
      this.toggleQuickCarPopover();
    });
    this.hubActiveCarCard?.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.setModsPopoverOpen(false);
        this.toggleQuickCarPopover();
      }
    });
    this.hubSwitchCarBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModsPopoverOpen(false);
      this.toggleQuickCarPopover();
    });
    this.hubToggleTracksBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModsPopoverOpen(false);
      this.toggleQuickTrackPanel();
    });
    this.openAtlasFootBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openCatalog();
    });
    // Default OPEN on Desktop & Mobile Landscape; on narrow Portrait collapse Car List while keeping Track Hero visible!
    const isPortraitStart = window.innerWidth <= 760 && window.innerHeight > window.innerWidth;
    this.setQuickCarPopoverOpen(!isPortraitStart, false);
    this.setQuickTrackPanelOpen(true, false);
    this.closeGarageDrawerBtn?.addEventListener('click', () => this.setGarageDrawerOpen(false));
    this.drawerCustomizeBtn?.addEventListener('click', () => {
      this.setGarageDrawerOpen(false);
      this.callbacks.onOpenGarage?.();
    });
    this.drawerDealerBtn?.addEventListener('click', () => {
      this.setGarageDrawerOpen(false);
      this.callbacks.onOpenDealership?.();
    });
    this.carShopCloseBtn?.addEventListener('click', () => this.closeCarShopModal());
    this.carShopCancelBtn?.addEventListener('click', () => this.closeCarShopModal());
    this.carShopModal?.addEventListener('click', (e) => {
      if (e.target === this.carShopModal) this.closeCarShopModal();
    });
    this.carShopConfirmBtn?.addEventListener('click', () => this.confirmCarPurchase());

    this.renderAllLocalized();

    // Quick Recommendation Shortcuts
    this.quickPlayBtn?.addEventListener('click', () => this.pickQuickRace());
    this.unconqueredBtn?.addEventListener('click', () => this.pickUnconqueredRoute());
    this.openGarageBtn?.classList.remove('hidden');
    this.openGarageBtn?.addEventListener('click', () => {
      this.setGarageDrawerOpen(false);
      this.callbacks.onOpenGarage?.();
    });

    // Lap selection
    this.lapButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const laps = Number(btn.dataset.laps) || 1;
        this.selectedLaps = laps;
        this.syncLapButtons();
        this.renderHeroAndDetail();
        this.updateSelectionReadout();
        this.callbacks.onSelectLaps(laps);
      });
    });

    // AI Difficulty quick selection (synced two-way with SettingsManager!)
    this.aiButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.ai as AIDifficulty;
        if (diff === 'rookie' || diff === 'pro' || diff === 'expert' || diff === 'apex') {
          settingsManager.updateControls({ aiDifficulty: diff });
        }
      });
    });

    // Quick Prev/Next & Favorite on Active Hero Card (stopPropagation so arrows cycle without opening Atlas)
    this.prevTrackBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stepSelectedRoute(-1);
    });
    this.nextTrackBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.stepSelectedRoute(1);
    });
    this.heroFavBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleFavorite(this.routeMetas[this.selectedRouteIndex].route.id);
    });

    // Full-Catalog Circuit Browser triggers & controls
    this.openCatalogBtn.addEventListener('click', () => this.openCatalog());
    this.openCatalogBtn.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.openCatalog();
      }
    });
    this.heroBlueprintBox?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openCatalog();
    });
    this.closeCatalogBtn?.addEventListener('click', () => this.closeCatalog());
    this.catalogModal.addEventListener('click', (e) => {
      if (e.target === this.catalogModal) this.closeCatalog();
    });
    this.catalogSearchInput.addEventListener('input', () => {
      this.catalogQuery = this.catalogSearchInput.value.trim().toLowerCase();
      this.renderCatalogGrid();
    });
    this.catalogCatSelect?.addEventListener('change', () => {
      this.catalogCategory = (this.catalogCatSelect?.value as TrackCategory) || 'all';
      this.catalogFavOnly = this.catalogCategory === 'fav';
      this.syncCatalogFavFilterBtn();
      this.renderCatalogGrid();
    });
    this.catalogFavFilterBtn?.addEventListener('click', () => {
      this.catalogFavOnly = !this.catalogFavOnly;
      this.syncCatalogFavFilterBtn();
      this.renderCatalogGrid();
    });
    this.catalogSortSelect.addEventListener('change', () => {
      this.catalogSort = (this.catalogSortSelect.value as TrackSort) || 'default';
      this.renderCatalogGrid();
    });

    // Header actions & race switches
    this.settingsBtn?.addEventListener('click', () => this.callbacks.onOpenSettings());
    this.startBtn.addEventListener('click', () => {
      const car = CAR_SPECS[this.selectedCar];
      const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;
      if (!owned) {
        const entry = getCarShopEntry(car.id);
        if (currencyManager.getBalance() >= entry.price) {
          this.openCarShopModal(car.id);
        } else {
          this.callbacks.onNotify?.(
            t('shopLockedRaceMsg', { car: car.name, price: formatCredits(entry.price) })
          );
        }
        return;
      }
      this.callbacks.onStartRace();
    });
    this.driftNitroBtn.addEventListener('click', () => {
      const on = this.callbacks.onToggleDriftNitro();
      this.setDriftNitroEnabled(on);
    });
    this.overdriveBtn.addEventListener('click', () => {
      const on = this.callbacks.onToggleOverdrive();
      this.setOverdriveEnabled(on);
    });
    this.hyperNitroBtn.addEventListener('click', () => {
      const on = this.callbacks.onToggleHyperNitro();
      this.setHyperNitroEnabled(on);
    });
    this.nitroIntensityBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.nitroLevel as NitroIntensityMode | undefined) ?? 'standard';
        this.setNitroIntensity(mode);
        if (this.callbacks.onSelectNitroIntensity) {
          this.callbacks.onSelectNitroIntensity(mode);
        } else {
          settingsManager.updateControls({ nitroIntensity: mode });
        }
      });
    });
    this.modsTriggerBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleModsPopover();
    });
    this.modsCloseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModsPopoverOpen(false);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!this.modsPopover || this.modsPopover.classList.contains('hidden')) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (this.modsPopover.contains(target) || this.modsTriggerBtn?.contains(target)) return;
      this.setModsPopoverOpen(false);
    });
    this.closeControlsBtn.addEventListener('click', () => {
      this.controlsModal.classList.add('hidden');
    });
    this.controlsModal.addEventListener('click', (e) => {
      if (e.target === this.controlsModal) this.controlsModal.classList.add('hidden');
    });

    // React seamlessly whenever language, records, cosmetics, or AI difficulty change!
    i18n.subscribe(() => {
      this.renderAllLocalized();
    });
    recordsManager.subscribe(() => {
      this.renderTrackHub();
      if (!this.catalogModal.classList.contains('hidden')) {
        this.renderCatalogGrid();
      }
    });
    cosmeticManager.subscribe(() => {
      this.syncCarSelectionUI();
    });
    liveProfile?.onEdit((kind) => {
      if (kind === 'preferences') return;
      this.syncCarSelectionUI();
    });
    masteryManager.subscribe(() => {
      if (this.quickCarPopoverEl && !this.quickCarPopoverEl.classList.contains('hidden')) {
        this.renderQuickCarPopover();
      }
    });
    settingsManager.subscribe((_, section) => {
      if (section === 'controls' || section === 'all') {
        this.syncAiButtons();
        this.updateSelectionReadout();
      }
    });
  }

  public selectTrackExternal(idx: number): void {
    const metaIdx = this.routeMetas.findIndex(
      (m) => m.trackIndex === idx && m.route.direction === 'forward' && m.route.mode === 'race'
    );
    if (metaIdx < 0) return;
    this.selectedRouteIndex = metaIdx;
    this.selectedLaps = this.routeMetas[metaIdx].route.defaultLaps;
    this.syncLapButtons();
    this.renderTrackHub(true);
    this.updateSelectionReadout();
  }

  public selectRouteExternal(routeId: string, laps?: number): void {
    const metaIdx = this.routeMetas.findIndex((m) => m.route.id === routeId);
    if (metaIdx < 0) return;
    this.selectedRouteIndex = metaIdx;
    this.selectedLaps = laps ?? this.routeMetas[metaIdx].route.defaultLaps;
    const targetMeta = this.routeMetas[metaIdx];
    if (!this.matchesCategory(targetMeta, this.sidebarCategory)) {
      this.sidebarCategory = this.categoryForMeta(targetMeta);
    }
    this.syncLapButtons();
    this.renderTrackHub(true);
    this.updateSelectionReadout();
  }

  public getNextRouteId(currentRouteId: string): string {
    const curIdx = this.routeMetas.findIndex((m) => m.route.id === currentRouteId);
    if (curIdx < 0) return this.routeMetas[0].route.id;
    const cur = this.routeMetas[curIdx];
    // Stay within the same mode family (sector -> next sector, reverse -> next reverse, forward -> next forward)
    const siblings = this.routeMetas.filter(
      (m) => m.route.mode === cur.route.mode && m.route.direction === cur.route.direction
    );
    if (siblings.length <= 1) {
      return this.routeMetas[(curIdx + 1) % this.routeMetas.length].route.id;
    }
    const pos = siblings.findIndex((m) => m.route.id === currentRouteId);
    return siblings[(pos + 1) % siblings.length].route.id;
  }

  private categoryForMeta(m: RouteMeta): TrackCategory {
    if (m.route.mode === 'license') return 'license';
    if (m.route.mode === 'time-trial') return 'sector';
    if (m.route.direction === 'reverse') return 'reverse';
    return 'all';
  }

  private pickQuickRace(): void {
    const shortPool = this.routeMetas.filter(
      (m) => m.route.estimatedMinutes <= 2 && m.index !== this.selectedRouteIndex
    );
    const pool = shortPool.length > 0 ? shortPool : this.routeMetas;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.sidebarCategory = this.categoryForMeta(pick);
    this.selectRouteByIndex(pick.index, true);
  }

  private pickUnconqueredRoute(): void {
    const unconquered = this.routeMetas.filter((m) => {
      if (m.route.mode === 'license') return !recordsManager.isLicensePassed(m.route.id);
      if (m.route.mode === 'time-trial') return recordsManager.getMedal(m.route.id, 'time-trial') !== 'gold';
      if (m.route.direction === 'reverse') return recordsManager.getRouteTrophy(m.route.id) !== 'gold';
      return recordsManager.getTrophy(m.config.id) !== 'gold';
    });

    if (unconquered.length === 0) {
      this.callbacks.onNotify?.(t('msgAllConquered'));
      this.pickQuickRace();
      return;
    }
    const pick = unconquered.find((m) => m.index !== this.selectedRouteIndex) ?? unconquered[0];
    this.sidebarCategory = this.categoryForMeta(pick);
    this.selectRouteByIndex(pick.index, true);
  }

  public closeOpenModal(): boolean {
    if (this.modsPopover && !this.modsPopover.classList.contains('hidden')) {
      this.setModsPopoverOpen(false);
      return true;
    }
    if (this.carShopModal && !this.carShopModal.classList.contains('hidden')) {
      this.closeCarShopModal();
      return true;
    }
    if (this.achievementsModal.isOpen()) {
      this.achievementsModal.close();
      return true;
    }
    if (this.garageDrawerEl && !this.garageDrawerEl.classList.contains('hidden')) {
      this.setGarageDrawerOpen(false);
      return true;
    }
    if (!this.catalogModal.classList.contains('hidden')) {
      this.closeCatalog();
      return true;
    }
    if (!this.controlsModal.classList.contains('hidden')) {
      this.controlsModal.classList.add('hidden');
      return true;
    }
    return false;
  }

  private mountVectorIcons(): void {
    const setIco = (el: Element | null | undefined, name: Parameters<typeof uiIcon>[0], size = 14) => {
      if (el) el.innerHTML = uiIcon(name, size);
    };
    setIco(this.hubSetupIcoEl, 'sliders', 15);
    setIco(document.getElementById('ico-hub-switch-car'), 'swap', 13);
    setIco(document.getElementById('ico-hub-switch-caret'), 'chevronDown', 12);
    setIco(document.getElementById('ico-hub-track-toggle'), 'map', 13);
    setIco(document.getElementById('ico-hub-track-caret'), 'chevronDown', 12);
    setIco(document.getElementById('ico-drawer-customize'), 'wrench', 15);
    setIco(document.getElementById('ico-drawer-dealer'), 'shop', 15);
    const searchIco = document.querySelector('#circuit-catalog-modal .search-ico');
    setIco(searchIco, 'search', 15);
    setIco(this.prevTrackBtn, 'chevronLeft', 15);
    setIco(this.nextTrackBtn, 'chevronRight', 15);
    this.syncCatalogFavFilterBtn();
  }

  private syncCatalogFavFilterBtn(): void {
    if (!this.catalogFavFilterBtn) return;
    this.catalogFavFilterBtn.innerHTML = uiIcon(this.catalogFavOnly ? 'starFill' : 'star', 15);
    this.catalogFavFilterBtn.classList.toggle('active', this.catalogFavOnly);
    this.catalogFavFilterBtn.setAttribute('aria-pressed', String(this.catalogFavOnly));
  }

  private isOnLobbyOnly(): boolean {
    const drawerOpen = Boolean(this.garageDrawerEl && !this.garageDrawerEl.classList.contains('hidden'));
    const catalogOpen = !this.catalogModal.classList.contains('hidden');
    return !drawerOpen && !catalogOpen && !this.achievementsModal.isOpen();
  }

  public openTrackAtlas(): void {
    this.setModsPopoverOpen(false);
    this.setGarageDrawerOpen(false, false);
    this.achievementsModal.close();
    this.openCatalog();
  }

  public openMyGarage(): void {
    this.setModsPopoverOpen(false);
    this.closeCatalog(false);
    this.achievementsModal.close();
    this.setGarageDrawerOpen(true, true);
  }

  public openControlsGuide(): void {
    this.setModsPopoverOpen(false);
    this.controlsModal.classList.remove('hidden');
  }

  public openAchievements(): void {
    this.setModsPopoverOpen(false);
    this.setGarageDrawerOpen(false, false);
    this.closeCatalog(false);
    this.achievementsModal.open();
  }

  public closeAllSubPages(notifyLobby = false): void {
    this.setModsPopoverOpen(false);
    this.setGarageDrawerOpen(false, false);
    this.closeCatalog(false);
    this.achievementsModal.close();
    this.controlsModal.classList.add('hidden');
    if (notifyLobby) {
      this.callbacks.onSubPageChange?.('lobby');
    }
  }

  private toggleQuickCarPopover(): void {
    if (!this.quickCarPopoverEl) return;
    this.setQuickCarPopoverOpen(this.quickCarPopoverEl.classList.contains('hidden'), true);
  }

  private setQuickCarPopoverOpen(open: boolean, notifyCamera = true): void {
    if (!this.quickCarPopoverEl) return;
    if (open) {
      this.renderQuickCarPopover();
    }
    this.quickCarPopoverEl.classList.toggle('hidden', !open);
    document.getElementById('hub-car-dock')?.classList.toggle('collapsed', !open);
    this.root.classList.toggle('car-dock-open', open);
    this.hubSwitchCarBtn?.classList.toggle('open', open);
    this.hubSwitchCarBtn?.setAttribute('aria-expanded', String(open));
    if (notifyCamera) this.callbacks.onSubPageChange?.('lobby');
  }

  private toggleQuickTrackPanel(): void {
    if (!this.quickTrackPanelEl) return;
    this.setQuickTrackPanelOpen(this.quickTrackPanelEl.classList.contains('hidden'), true);
  }

  private setQuickTrackPanelOpen(open: boolean, notifyCamera = true): void {
    if (!this.quickTrackPanelEl) return;
    this.quickTrackPanelEl.classList.toggle('hidden', !open);
    document.getElementById('hub-track-dock')?.classList.toggle('collapsed', !open);
    this.hubToggleTracksBtn?.classList.toggle('open', open);
    this.hubToggleTracksBtn?.setAttribute('aria-expanded', String(open));
    if (notifyCamera) this.callbacks.onSubPageChange?.('lobby');
  }

  private renderQuickCarPopover(): void {
    if (!this.quickCarPopoverEl) return;
    const baseUrl = import.meta.env.BASE_URL;
    const itemsHtml = CAR_SPECS.map((car, idx) => {
      const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;
      if (!owned) return '';
      const curLoadout = cosmeticManager.getLoadout(car.id);
      const curMech = performanceManager.getLoadout(car.id, curLoadout);
      const curEval = evaluateCarPerformance(car, curLoadout, curMech);
      const active = idx === this.selectedCar;
      const topKmh = Math.round(curEval.effectiveSpec.maxSpeed * 3.6);
      return `
        <button type="button" class="qcp-row ${active ? 'active' : ''}" data-car-idx="${idx}" role="option" aria-selected="${active}">
          <img class="qcp-thumb" src="${baseUrl}images/cars/${car.id}.webp" alt="" />
          <div class="qcp-meta">
            <div class="qcp-top-row">
              <span class="qcp-name">${car.name}</span>
              <span class="qcp-arch">${i18n.getCarArchetype(car)}</span>
            </div>
            <div class="qcp-sub-row">
              <span class="car-rank-pill" data-rank="${curEval.carClass}">${curEval.carClass} ${curEval.pi}</span>
              <span class="qcp-kmh mono">${topKmh} km/h</span>
            </div>
          </div>
        </button>
      `;
    }).join('');

    const activeCar = CAR_SPECS[this.selectedCar] ?? CAR_SPECS[0];
    const activeLoadout = cosmeticManager.getLoadout(activeCar.id);
    const activeMech = performanceManager.getLoadout(activeCar.id, activeLoadout);
    const activeEval = evaluateCarPerformance(activeCar, activeLoadout, activeMech);
    const r = activeEval.ratings;
    const mRec = masteryManager.getCarRecord(activeCar.id);
    const mInfo = masteryManager.getCarLevelInfo(activeCar.id);
    const mTitle = i18n.isZh ? mInfo.titleZh : mInfo.titleEn;
    const mPct = Math.round(mInfo.progressNorm * 100);
    const mMeta = mInfo.nextLevelXp !== null
      ? `${mRec.totalKm.toFixed(1)} km · ${mInfo.currentXp}/${mInfo.nextLevelXp}`
      : `${mRec.totalKm.toFixed(1)} km · ${t('masteryMax')}`;

    this.quickCarPopoverEl.innerHTML = `
      <div class="qcp-list">${itemsHtml}</div>
      <div class="qcp-telemetry">
        <div class="qcp-stats-grid">
          ${this.statBarHtml(t('statSpeed'), Math.round(r.speed))}
          ${this.statBarHtml(t('statAccel'), Math.round(r.accel))}
          ${this.statBarHtml(t('statDrift'), Math.round(r.drift))}
          ${this.statBarHtml(t('statNitro'), Math.round(r.nitro))}
        </div>
        <div class="mastery-strip qcp-mastery">
          <div class="mastery-strip-head">
            <span class="mastery-lv-badge">★ Lv.${mInfo.level} ${mTitle}</span>
            <span class="mono" style="font-size:9.5px;opacity:0.82">${mMeta}</span>
          </div>
          <div class="mastery-bar-track"><div class="mastery-bar-fill" style="width:${mPct}%"></div></div>
        </div>
      </div>
      <div class="qcp-actions">
        <button type="button" class="qcp-foot-btn accent" id="btn-qcp-open-workshop">
          ${uiIcon('wrench', 13)} <span>${i18n.isZh ? '改装' : 'Tune'}</span>
        </button>
        <button type="button" class="qcp-foot-btn" id="btn-qcp-open-garage">
          ${uiIcon('garage', 13)} <span>${i18n.isZh ? '车库' : 'Garage'}</span>
        </button>
      </div>
    `;
    this.quickCarPopoverEl.querySelectorAll<HTMLButtonElement>('.qcp-row').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.carIdx);
        if (!Number.isNaN(idx) && idx !== this.selectedCar) {
          this.selectedCar = idx;
          this.syncCarSelectionUI();
          this.updateSelectionReadout();
          this.callbacks.onSelectCar(idx);
          this.renderQuickCarPopover();
        }
      });
    });
    this.quickCarPopoverEl.querySelector('#btn-qcp-open-workshop')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onOpenGarage?.();
    });
    this.quickCarPopoverEl.querySelector('#btn-qcp-open-garage')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openMyGarage();
    });
  }

  private setGarageDrawerOpen(open: boolean, notifyShell = true): void {
    if (!this.garageDrawerEl) return;
    if (open) {
      this.closeCatalog(false);
      this.achievementsModal.close();
    }
    this.garageDrawerEl.classList.toggle('hidden', !open);
    this.root.classList.toggle('garage-drawer-open', open);
    this.hubGarageBtn?.classList.toggle('active', open);
    this.hubActiveCarCard?.classList.toggle('open', open);
    if (open) {
      this.garageRankFilter = 'all';
      this.syncCarShopStates();
      this.carListEl.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (notifyShell) {
      this.callbacks.onSubPageChange?.(open ? 'garage' : 'lobby');
    }
  }

  private toggleGarageDrawer(): void {
    if (!this.garageDrawerEl) return;
    const willOpen = this.garageDrawerEl.classList.contains('hidden');
    this.setGarageDrawerOpen(willOpen);
  }

  public openCarShopModal(carId: string): void {
    if (!this.carShopModal || !this.carShopModalBody) return;
    const car = CAR_SPECS.find((c) => c.id === carId);
    if (!car) return;
    const entry = getCarShopEntry(carId);
    const balance = currencyManager.getBalance();
    const after = balance - entry.price;
    const canAfford = balance >= entry.price;
    this.pendingBuyCarId = entry.carId;
    this.carShopModalBody.innerHTML = `
      <div class="shop-confirm-hero">
        <img class="shop-confirm-thumb" src="${import.meta.env.BASE_URL}images/cars/${car.id}.webp" alt="" />
        <div class="shop-confirm-meta">
          <div class="shop-confirm-name">${car.name}</div>
          <div class="shop-confirm-sub">${t('shopModalTier', { tier: entry.tier })} · ${i18n.getCarArchetype(car)}</div>
          <div class="shop-confirm-desc">${i18n.getCarDesc(car)}</div>
        </div>
      </div>
      <div class="shop-confirm-ledger">
        <div class="shop-ledger-row"><span>${t('shopModalPrice')}</span><strong class="mono price">${formatCredits(entry.price)}</strong></div>
        <div class="shop-ledger-row"><span>${t('shopModalBalance')}</span><strong class="mono">${formatCredits(balance)}</strong></div>
        <div class="shop-ledger-row total"><span>${t('shopModalAfter')}</span><strong class="mono ${canAfford ? 'ok' : 'short'}">${canAfford ? formatCredits(after) : '-' + formatCredits(-after)}</strong></div>
      </div>
    `;
    if (this.carShopConfirmBtn) {
      this.carShopConfirmBtn.disabled = !canAfford;
      this.carShopConfirmBtn.textContent = canAfford
        ? `${t('shopModalConfirm')} · ${formatCreditsCompact(entry.price, i18n.isZh)}`
        : t('garageInsufficientCr', { need: formatCredits(entry.price - balance) });
    }
    this.carShopModal.classList.remove('hidden');
  }

  private closeCarShopModal(): void {
    this.pendingBuyCarId = null;
    this.carShopModal?.classList.add('hidden');
  }

  private confirmCarPurchase(): void {
    const carId = this.pendingBuyCarId;
    if (!carId || !liveProfile) return;
    const car = CAR_SPECS.find((c) => c.id === carId);
    const res = liveProfile.purchaseCar(carId);
    if (!res.ok) {
      this.callbacks.onNotify?.(
        res.reason === 'insufficient'
          ? t('garageInsufficientCr', { need: formatCredits(res.cost - res.balance) })
          : t('garageSaveFailed')
      );
      return;
    }
    this.closeCarShopModal();
    this.syncCarShopStates();
    this.callbacks.onCarPurchased?.(carId);
    if (car) this.callbacks.onNotify?.(t('shopBoughtToast', { car: car.name }));
  }

  private getGarageAvailableRankClasses(): PerformanceClass[] {
    const set = new Set<PerformanceClass>(['A', 'S1', 'S2', 'X']);
    CAR_SPECS.forEach((car) => {
      const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
      set.add(stockEval.carClass);
      const curLoadout = cosmeticManager.getLoadout(car.id);
      const curMech = performanceManager.getLoadout(car.id, curLoadout);
      set.add(evaluateCarPerformance(car, curLoadout, curMech).carClass);
    });
    return PERFORMANCE_CLASS_ORDER.filter((cls) => set.has(cls));
  }

  private renderGarageRankFilters(): void {
    if (!this.garageFilterRowEl) return;
    const rankClasses = this.getGarageAvailableRankClasses();
    if (this.garageRankFilter !== 'all' && !rankClasses.includes(this.garageRankFilter)) {
      this.garageRankFilter = 'all';
    }
    const defs: { id: 'all' | PerformanceClass; label: string }[] = [
      { id: 'all', label: t('dealerFilterAll') },
      ...rankClasses.map((cls) => ({ id: cls as 'all' | PerformanceClass, label: cls })),
    ];
    this.garageFilterRowEl.innerHTML = '';
    for (const d of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `garage-filter-btn ${this.garageRankFilter === d.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.garageRankFilter === d.id));
      btn.textContent = d.label;
      btn.addEventListener('click', () => {
        if (this.garageRankFilter === d.id) return;
        this.garageRankFilter = d.id;
        // Dynamically select the first matching owned car if current selection falls outside the filtered class
        const matched: number[] = [];
        CAR_SPECS.forEach((car, idx) => {
          const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;
          if (!owned) return;
          if (d.id === 'all') {
            matched.push(idx);
          } else {
            const curLoadout = cosmeticManager.getLoadout(car.id);
            const curMech = performanceManager.getLoadout(car.id, curLoadout);
            if (evaluateCarPerformance(car, curLoadout, curMech).carClass === d.id) {
              matched.push(idx);
            }
          }
        });
        if (matched.length > 0 && !matched.includes(this.selectedCar)) {
          this.selectedCar = matched[0];
          this.syncCarSelectionUI();
          this.updateSelectionReadout();
          this.callbacks.onSelectCar(matched[0]);
        }
        this.syncCarShopStates();
      });
      this.garageFilterRowEl.appendChild(btn);
    }
  }

  private syncCarShopStates(): void {
    const balance = currencyManager.getBalance();
    let ownedCount = 0;
    let matchedCount = 0;
    let canBuyAnyUnowned = false;
    this.renderGarageRankFilters();
    this.carCardButtons.forEach((btn, idx) => {
      const car = CAR_SPECS[idx];
      const entry = getCarShopEntry(car.id);
      const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;
      const canBuy = !owned && balance >= entry.price;
      if (owned) ownedCount++;
      if (canBuy) canBuyAnyUnowned = true;
      btn.classList.toggle('car-locked', !owned);
      btn.classList.toggle('car-can-buy', canBuy);
      // Unified AAA Garage Card: evaluate live post-tuning rank first so dynamic rank filter matches badge 1:1
      const stockEval = evaluateCarPerformance(car, createDefaultLoadout(), createDefaultMechanicalLoadout());
      const curLoadout = cosmeticManager.getLoadout(car.id);
      const curMech = performanceManager.getLoadout(car.id, curLoadout);
      const curEval = evaluateCarPerformance(car, curLoadout, curMech);
      const promoted = getClassIndex(curEval.carClass) > getClassIndex(stockEval.carClass);

      // Inside My Garage Drawer, show owned cars matching the active dynamic tuned Rank filter
      const matchesFilter = this.garageRankFilter === 'all' || curEval.carClass === this.garageRankFilter;
      const visibleInGarage = !this.garageDrawerEl || (owned && matchesFilter);
      btn.classList.toggle('hidden', !visibleInGarage);
      if (owned && matchesFilter) matchedCount++;

      let topBar = btn.querySelector<HTMLElement>('.aa-card-top');
      if (!topBar) {
        topBar = document.createElement('div');
        topBar.className = 'aa-card-top';
        btn.prepend(topBar);
      }
      const isSelected = idx === this.selectedCar;
      const topKmh = Math.round(curEval.effectiveSpec.maxSpeed * 3.6);
      const rightBadge = this.garageDrawerEl
        ? isSelected
          ? `<span class="aa-card-active-ico">${uiIcon('check', 13)}</span>`
          : `<span class="qcp-kmh mono">${topKmh} km/h</span>`
        : owned
          ? `<span class="car-shop-tag owned">${entry.freeStarter ? t('shopStarterTag') : t('shopOwnedTag')}</span>`
          : `<span class="car-shop-tag ${canBuy ? 'can-buy' : 'locked'}">${formatCreditsCompact(entry.price, i18n.isZh)}</span>`;
      topBar.innerHTML = `
        <span class="car-rank-pill ${promoted ? 'promoted' : ''}" data-rank="${curEval.carClass}">${curEval.carClass} ${curEval.pi}${promoted ? ' ▲' : ''}</span>
        ${rightBadge}
      `;
      btn.querySelectorAll('.car-shop-tag, .vehicle-meta .car-rank-pill').forEach((n) => {
        if (n.classList.contains('car-shop-tag') && n.closest('.aa-card-top')) return;
        n.remove();
      });
    });

    if (this.garageDrawerEl) {
      if (!this.garageEmptyEl) {
        this.garageEmptyEl = document.createElement('div');
        this.garageEmptyEl.className = 'garage-empty-filter hidden';
      }
      if (!this.carListEl.contains(this.garageEmptyEl)) {
        this.carListEl.appendChild(this.garageEmptyEl);
      }
      if (matchedCount === 0 && this.garageRankFilter !== 'all') {
        this.garageEmptyEl.textContent = t('garageEmptyFilter', { cls: this.garageRankFilter });
        this.garageEmptyEl.classList.remove('hidden');
      } else {
        this.garageEmptyEl.classList.add('hidden');
      }
    }

    if (this.hubGarageSubEl) {
      this.hubGarageSubEl.textContent = `${ownedCount}/${CAR_SPECS.length}`;
    }
    if (this.garageDrawerCountEl) {
      this.garageDrawerCountEl.textContent =
        this.garageRankFilter === 'all' ? `${ownedCount} / ${CAR_SPECS.length}` : `${this.garageRankFilter} · ${matchedCount}`;
    }
    if (this.hubDealerDotEl) {
      this.hubDealerDotEl.classList.toggle('hidden', !canBuyAnyUnowned);
    }

    if (this.shopProgressEl) {
      const car = CAR_SPECS[this.selectedCar];
      const entry = getCarShopEntry(car.id);
      const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;
      if (owned) {
        this.shopProgressEl.classList.add('hidden');
      } else {
        const pct = Math.min(100, Math.round((balance / Math.max(1, entry.price)) * 100));
        const ready = balance >= entry.price;
        this.shopProgressEl.classList.remove('hidden');
        this.shopProgressEl.classList.toggle('ready', ready);
        this.shopProgressEl.innerHTML = `
          <div class="car-shop-prog-head">
            <span>${ready ? '🔓 ' + t('shopProgressReady') : '🔒 ' + t('shopProgressNeed', { need: formatCredits(entry.price - balance) })}</span>
            <span class="mono">${pct}%</span>
          </div>
          <div class="car-shop-prog-track"><div class="car-shop-prog-fill" style="width:${pct}%"></div></div>
        `;
      }
    }

    if (this.routeMetas.length > 0) {
      this.updateSelectionReadout();
    }
    if (this.quickCarPopoverEl && !this.quickCarPopoverEl.classList.contains('hidden')) {
      this.renderQuickCarPopover();
    }
  }

  private setModsPopoverOpen(open: boolean): void {
    if (!this.modsPopover || !this.modsTriggerBtn) return;
    this.modsPopover.classList.toggle('hidden', !open);
    this.modsTriggerBtn.classList.toggle('open', open);
    this.modsTriggerBtn.setAttribute('aria-expanded', String(open));
  }

  private toggleModsPopover(): void {
    if (!this.modsPopover) return;
    const isHidden = this.modsPopover.classList.contains('hidden');
    this.setModsPopoverOpen(isHidden);
  }

  private syncModsTriggerBadge(): void {
    const activeCount =
      (this.currentDriftNitro ? 1 : 0) +
      (this.currentOverdrive ? 1 : 0) +
      (this.currentHyperNitro ? 1 : 0);
    if (this.modsTriggerBtn) {
      this.modsTriggerBtn.classList.toggle('has-active', activeCount > 0);
    }
    if (this.modsCountEl) {
      this.modsCountEl.textContent = String(activeCount);
      this.modsCountEl.classList.toggle('hidden', activeCount === 0);
    }
  }

  private renderAllLocalized(): void {
    if (this.menuCrPillEl) {
      const bal = currencyManager.getBalance();
      this.menuCrPillEl.textContent = `💰 ${formatCreditsCompact(bal, i18n.isZh)}`;
      this.menuCrPillEl.title = formatCredits(bal);
    }
    const done = liveProfile?.getUnlockedAchievements().size ?? 0;
    if (this.hubAchSubEl) {
      this.hubAchSubEl.textContent = `${done}/${ACHIEVEMENTS.length}`;
    } else if (this.menuAchPillEl) {
      this.menuAchPillEl.textContent = `🎖 ${done}/${ACHIEVEMENTS.length}`;
    }
    this.renderCars();
    this.renderTrackHub();
    this.syncLapButtons();
    this.syncAiButtons();
    this.updateSelectionReadout();
    this.setMuted(this.currentMuted);
    this.setTouchEnabled(this.currentTouch);
    this.setFullscreen(this.currentFullscreen);
    this.setDriftNitroEnabled(this.currentDriftNitro);
    this.setOverdriveEnabled(this.currentOverdrive);
    this.setHyperNitroEnabled(this.currentHyperNitro);
    if (!this.catalogModal.classList.contains('hidden')) {
      this.renderCatalogTabs();
      this.renderCatalogGrid();
    }
  }

  private notifyUser(msg: string): void {
    this.menuToastEl.textContent = msg;
    this.menuToastEl.classList.remove('hidden');
    clearTimeout(this.menuToastTimer);
    this.menuToastTimer = window.setTimeout(() => this.menuToastEl.classList.add('hidden'), 2600);
    this.callbacks.onNotify?.(msg);
  }

  private loadFavorites(): void {
    this.favorites.clear();
    for (const id of liveProfile?.favoriteRoutes() ?? []) this.favorites.add(id);
  }

  private toggleFavorite(routeId: string): void {
    const nextFav = !this.favorites.has(routeId);
    if (!liveProfile?.setFavorite(routeId, nextFav)) return;
    this.loadFavorites();
    this.refreshFavorites();
    const meta = this.routeMetas.find((m) => m.route.id === routeId);
    if (meta) {
      this.notifyUser(
        t(nextFav ? 'trackFavAdded' : 'trackFavRemoved', { name: this.getRouteTitle(meta) })
      );
    }
  }

  private refreshFavorites() {
    this.renderTrackHub();
    if (!this.catalogModal.classList.contains('hidden')) {
      this.renderCatalogTabs();
      this.renderCatalogGrid();
    }
  }

  private matchesCategory(meta: RouteMeta, cat: TrackCategory): boolean {
    if (cat === 'all-routes') return true;
    if (cat === 'all') return meta.route.mode === 'race' && meta.route.direction === 'forward';
    if (cat === 'reverse') return meta.route.direction === 'reverse';
    if (cat === 'sector') return meta.route.mode === 'time-trial';
    if (cat === 'license') return meta.route.mode === 'license';
    if (cat === 'classic') return meta.isClassic;
    if (cat === 'drift') return meta.isDrift;
    if (cat === 'mega') return meta.isMega;
    if (cat === 'fav') return this.favorites.has(meta.route.id);
    return true;
  }

  private formatLen(meters: number): string {
    return meters >= 10000 ? `${(meters / 1000).toFixed(1)} km` : `${(meters / 1000).toFixed(2)} km`;
  }

  private diffClassFor(diff: TrackConfig['difficulty']): string {
    return diff === 'GRAND' ? 'grand' : diff === 'EXTREME' ? 'extreme' : diff === 'HARD' ? 'hard' : '';
  }

  private getRouteTitle(meta: RouteMeta): string {
    if (meta.route.mode === 'race' && meta.route.direction === 'forward') {
      return i18n.getTrackName(meta.config);
    }
    return i18n.isZh ? meta.route.nameZh : meta.route.nameEn;
  }

  private getRouteSub(meta: RouteMeta): string {
    if (meta.route.mode === 'race' && meta.route.direction === 'forward') {
      return i18n.getTrackSub(meta.config);
    }
    return i18n.isZh ? meta.route.tagZh : meta.route.tagEn;
  }

  private getRouteDesc(meta: RouteMeta): string {
    if (meta.route.mode === 'race' && meta.route.direction === 'forward') {
      return i18n.getTrackDesc(meta.config);
    }
    return i18n.isZh ? meta.route.descZh : meta.route.descEn;
  }

  private getRouteMedalIcon(meta: RouteMeta): string {
    if (meta.route.mode === 'license') {
      const m = recordsManager.getMedal(meta.route.id, 'license');
      return m ? trophyIcon(m) : '';
    }
    if (meta.route.mode === 'time-trial') {
      return trophyIcon(recordsManager.getMedal(meta.route.id, 'time-trial'));
    }
    if (meta.route.direction === 'reverse') {
      return trophyIcon(recordsManager.getRouteTrophy(meta.route.id));
    }
    return trophyIcon(recordsManager.getTrophy(meta.config.id));
  }

  private selectRouteByIndex(idx: number, scrollIntoView = false): void {
    if (idx < 0 || idx >= this.routeMetas.length) return;
    this.selectedRouteIndex = idx;
    const meta = this.routeMetas[idx];
    this.selectedLaps = meta.route.defaultLaps;
    this.syncLapButtons();
    this.renderTrackHub(scrollIntoView);
    this.updateSelectionReadout();
    this.callbacks.onSelectTrack(meta.trackIndex);
    this.callbacks.onSelectRoute(meta.route);
    this.callbacks.onSelectLaps(this.selectedLaps);
  }

  private stepSelectedRoute(delta: -1 | 1): void {
    const pool = this.routeMetas.filter((m) => this.matchesCategory(m, this.sidebarCategory));
    const list = pool.length > 0 ? pool : this.routeMetas;
    const curPos = list.findIndex((m) => m.index === this.selectedRouteIndex);
    const nextPos = curPos < 0 ? 0 : (curPos + delta + list.length) % list.length;
    this.selectRouteByIndex(list[nextPos].index, true);
  }

  private openCatalog(): void {
    this.setModsPopoverOpen(false);
    this.setGarageDrawerOpen(false, false);
    this.catalogCategory = this.sidebarCategory;
    this.catalogFavOnly = false;
    this.previewRouteIndex = this.selectedRouteIndex;
    this.syncCatalogFavFilterBtn();
    this.renderCatalogTabs();
    this.renderCatalogGrid();
    this.catalogModal.classList.remove('hidden');
    this.callbacks.onSubPageChange?.('tracks');
  }

  private closeCatalog(notifyShell = true): void {
    if (this.catalogModal.classList.contains('hidden')) return;
    this.catalogModal.classList.add('hidden');
    if (notifyShell) {
      this.callbacks.onSubPageChange?.('lobby');
    }
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('active', visible);
    if (!visible) {
      this.setModsPopoverOpen(false);
      this.setGarageDrawerOpen(false, false);
      this.closeCarShopModal();
      this.achievementsModal.close();
      this.controlsModal.classList.add('hidden');
      this.catalogModal.classList.add('hidden');
    }
  }

  public setMuted(muted: boolean): void {
    this.currentMuted = muted;
  }

  /** One-shot handoff of track 0's forward spline computed during atlas init so GameEngine skips recomputing it. */
  public takeInitialSpline(trackId: string): TrackSpline | null {
    const cached = this.initialBootSpline;
    this.initialBootSpline = null;
    return cached && cached.trackId === trackId ? cached.spline : null;
  }

  public setTouchEnabled(enabled: boolean): void {
    this.currentTouch = enabled;
  }

  public setFullscreen(isFull: boolean): void {
    this.currentFullscreen = isFull;
  }

  public setDriftNitroEnabled(enabled: boolean): void {
    this.currentDriftNitro = enabled;
    this.driftNitroBtn.classList.toggle('active', enabled);
    this.driftNitroBtn.setAttribute('aria-checked', String(enabled));
    this.driftNitroStateEl.textContent = enabled ? t('stateOn') : t('stateOff');
    this.syncModsTriggerBadge();
    if (this.routeMetas.length > 0) this.updateSelectionReadout();
  }

  public setOverdriveEnabled(enabled: boolean): void {
    this.currentOverdrive = enabled;
    this.overdriveBtn.classList.toggle('active', enabled);
    this.overdriveBtn.setAttribute('aria-checked', String(enabled));
    this.overdriveStateEl.textContent = enabled ? t('stateOn') : t('stateOff');
    this.syncModsTriggerBadge();
    if (this.routeMetas.length > 0) this.updateSelectionReadout();
  }

  public setHyperNitroEnabled(enabled: boolean): void {
    this.currentHyperNitro = enabled;
    this.hyperNitroBtn.classList.toggle('active', enabled);
    this.hyperNitroBtn.setAttribute('aria-checked', String(enabled));
    this.hyperNitroStateEl.textContent = enabled ? t('stateOn') : t('stateOff');
    this.syncModsTriggerBadge();
    if (this.routeMetas.length > 0) this.updateSelectionReadout();
  }

  public setNitroIntensity(mode: NitroIntensityMode): void {
    this.nitroIntensityBtns.forEach((btn) => {
      const active = (btn.dataset.nitroLevel ?? 'standard') === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }

  private renderCars(): void {
    if (this.carCardButtons.length !== CAR_SPECS.length) {
      this.carListEl.innerHTML = '';
      this.carCardButtons = [];
      CAR_SPECS.forEach((car, idx) => {
        const btn = createVehicleSelectorCard(car, 'select-card car-card');
        btn.addEventListener('click', () => {
          if (this.selectedCar === idx) return;
          this.selectedCar = idx;
          this.syncCarSelectionUI();
          this.updateSelectionReadout();
          this.callbacks.onSelectCar(idx);
        });
        this.carListEl.appendChild(btn);
        this.carCardButtons.push(btn);
      });
    }

    this.carCardButtons.forEach((btn, idx) => {
      const car = CAR_SPECS[idx];
      const badgeEl = btn.querySelector('.card-badge');
      if (badgeEl) badgeEl.textContent = i18n.getCarArchetype(car);
    });

    if (this.specStatFills.length !== 4) {
      this.carSpecsEl.innerHTML = `
        <div class="car-rank-strip"></div>
        <p class="spec-desc"></p>
        <div class="car-shop-progress hidden"></div>
        ${this.statBarHtml(t('statSpeed'), 0)}
        ${this.statBarHtml(t('statAccel'), 0)}
        ${this.statBarHtml(t('statDrift'), 0)}
        ${this.statBarHtml(t('statNitro'), 0)}
      `;
      this.carRankStripEl = this.carSpecsEl.querySelector<HTMLDivElement>('.car-rank-strip');
      this.specDescEl = this.carSpecsEl.querySelector<HTMLParagraphElement>('.spec-desc');
      this.shopProgressEl = this.carSpecsEl.querySelector<HTMLDivElement>('.car-shop-progress');
      this.specStatLabels = Array.from(this.carSpecsEl.querySelectorAll<HTMLElement>('.stat-label'));
      this.specStatFills = Array.from(this.carSpecsEl.querySelectorAll<HTMLElement>('.stat-fill'));
      this.specStatVals = Array.from(this.carSpecsEl.querySelectorAll<HTMLElement>('.stat-val'));
    } else {
      const labels = [t('statSpeed'), t('statAccel'), t('statDrift'), t('statNitro')];
      this.specStatLabels.forEach((el, i) => {
        el.textContent = labels[i];
      });
    }

    this.syncCarSelectionUI();
    this.syncCarShopStates();
  }

  public selectCarExternal(index: number): void {
    if (index < 0 || index >= CAR_SPECS.length) return;
    this.selectedCar = index;
    cosmeticManager.setActiveCarId(CAR_SPECS[index].id);
    this.syncCarSelectionUI();
    this.updateSelectionReadout();
  }

  private syncCarSelectionUI(): void {
    this.carCardButtons.forEach((btn, idx) => {
      const isSelected = idx === this.selectedCar;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });

    const c = CAR_SPECS[this.selectedCar];
    const stockEval = evaluateCarPerformance(c, createDefaultLoadout(), createDefaultMechanicalLoadout());
    const curLoadout = cosmeticManager.getLoadout(c.id);
    const curMech = performanceManager.getLoadout(c.id, curLoadout);
    const carOwned = liveProfile?.isCarOwned(c.id) ?? true;
    const applyBuild = (requested: { carId: CarId; visual: typeof curLoadout; mech: typeof curMech }) => {
      const { visual, mech, partial } = ownedPresetBuild(
        curLoadout,
        curMech,
        requested.visual,
        requested.mech,
        cosmeticManager.isUnlocked(requested.visual.packId),
        (p) => currencyManager.isOwned(c.id, p.slot, p.value)
      );
      if (!cosmeticManager.updateLoadout(c.id, visual) || !performanceManager.updateLoadout(c.id, mech, visual)) {
        return this.notifyUser(t('garageSaveFailed'));
      }
      if (isValidCarId(c.id)) {
        syncSelectedSlotToBuild(c.id, { carId: c.id, visual, mech });
      }
      this.callbacks.onSelectCar(this.selectedCar);
      this.syncCarSelectionUI();
      this.updateSelectionReadout();
      if (partial) this.notifyUser(t('lookLocked'));
    };
    renderPodiumLookTray(this.hubPodiumLooksEl, {
      studio: this.callbacks.studio,
      spec: c,
      owned: carOwned,
      current: { carId: c.id as CarId, visual: curLoadout, mech: curMech },
      onApply: applyBuild,
      onAddNew: (firstEmpty) => {
        if (isValidCarId(c.id)) selectBuildSlot(c.id, firstEmpty);
        this.callbacks.onOpenGarage?.();
      },
    });
    renderLookStrips(
      this.callbacks.studio,
      c,
      carOwned,
      { carId: c.id as CarId, visual: curLoadout, mech: curMech },
      applyBuild
    );
    const curEval = evaluateCarPerformance(c, curLoadout, curMech);

    if (this.carRankStripEl) {
      const upgraded = curEval.pi !== stockEval.pi || curEval.carClass !== stockEval.carClass;
      const maxKmh = Math.round(curEval.effectiveSpec.maxSpeed * 3.6);
      const label = upgraded
        ? t('rankPromoted', {
            from: `${stockEval.carClass} ${stockEval.pi}`,
            to: `${curEval.carClass} ${curEval.pi}`,
          })
        : t('rankStockPi', { cls: curEval.carClass, pi: curEval.pi });
      this.carRankStripEl.innerHTML = `
        <span class="car-rank-pill lg" data-rank="${curEval.carClass}">${curEval.carClass} ${curEval.pi}</span>
        <span class="car-rank-strip-meta">${label}</span>
        <span class="car-rank-strip-kmh mono">${maxKmh} km/h</span>
      `;
    }

    // Sync top-left AAA Active Car Card
    const maxKmh = Math.round(curEval.effectiveSpec.maxSpeed * 3.6);
    const promoted = getClassIndex(curEval.carClass) > getClassIndex(stockEval.carClass);
    const mInfo = masteryManager.getCarLevelInfo(c.id);
    if (this.hubCarRankEl) {
      this.hubCarRankEl.dataset.rank = curEval.carClass;
      this.hubCarRankEl.classList.toggle('promoted', promoted);
      this.hubCarRankEl.textContent = `${curEval.carClass} ${curEval.pi}${promoted ? ' ▲' : ''}`;
    }
    if (this.hubCarSubEl) {
      this.hubCarSubEl.textContent = `${i18n.getCarArchetype(c)} · ${maxKmh} km/h`;
    }
    if (this.hubCarMasteryEl) {
      this.hubCarMasteryEl.textContent = `★ Lv.${mInfo.level} ${i18n.isZh ? mInfo.titleZh : mInfo.titleEn}`;
    }

    if (this.specDescEl) {
      this.specDescEl.textContent = i18n.getCarDesc(c);
    }
    const vals = [
      Math.round(curEval.ratings.speed),
      Math.round(curEval.ratings.accel),
      Math.round(curEval.ratings.drift),
      Math.round(curEval.ratings.nitro),
    ];
    vals.forEach((val, i) => {
      if (this.specStatFills[i]) this.specStatFills[i].style.width = `${val}%`;
      if (this.specStatVals[i]) this.specStatVals[i].textContent = String(val);
    });
    this.syncCarShopStates();
  }

  private statBarHtml(label: string, val: number): string {
    return `
      <div class="stat-row">
        <span class="stat-label">${label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${val}%"></div></div>
        <span class="stat-val mono" style="color:#fff;text-align:right">${val}</span>
      </div>
    `;
  }

  private renderTrackHub(scrollSelected = false): void {
    this.renderHeroAndDetail();
    this.renderSidebarCategoryTabs();
    this.renderSidebarList(scrollSelected);
  }

  private renderBlueprintSvgHtml(meta: RouteMeta, strokeWidth: number): string {
    const tr = meta.config;
    const strokeCol =
      meta.route.mode === 'license'
        ? '#22c55e'
        : meta.route.mode === 'time-trial'
          ? '#fbbf24'
          : meta.route.direction === 'reverse'
            ? '#e879f9'
            : tr.accentColorHex;
    let html = `<path d="${meta.svgPath}" fill="none" stroke="${strokeCol}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round" />`;
    if (meta.route.kind === 'sector') {
      if (meta.svgStart) {
        html += `<circle cx="${meta.svgStart.x.toFixed(1)}" cy="${meta.svgStart.y.toFixed(1)}" r="3.4" fill="#22c55e" />`;
      }
      for (const cp of meta.svgCheckpoints) {
        html += `<circle cx="${cp.x.toFixed(1)}" cy="${cp.y.toFixed(1)}" r="2.4" fill="#00f2ff" />`;
      }
      if (meta.svgEnd) {
        html += `<circle cx="${meta.svgEnd.x.toFixed(1)}" cy="${meta.svgEnd.y.toFixed(1)}" r="3.6" fill="#fbbf24" />`;
      }
    }
    return html;
  }

  private renderHeroAndDetail(): void {
    const meta = this.routeMetas[this.selectedRouteIndex];
    const tr = meta.config;
    const isFav = this.favorites.has(meta.route.id);
    const diffClass = this.diffClassFor(tr.difficulty);

    this.heroNameEl.textContent = this.getRouteTitle(meta);
    this.heroBadgeEl.textContent =
      meta.route.mode === 'license'
        ? t('catLicense')
        : meta.route.mode === 'time-trial'
          ? t('catSector')
          : meta.route.direction === 'reverse'
            ? t('catReverse')
            : i18n.getDifficultyLabel(tr.difficulty);
    this.heroBadgeEl.className = `hub-track-diff-txt ${diffClass}`;
    if (this.heroSubEl) this.heroSubEl.textContent = this.getRouteSub(meta);
    if (this.heroFavBtn) {
      this.heroFavBtn.innerHTML = uiIcon(isFav ? 'starFill' : 'star', 14);
      this.heroFavBtn.classList.toggle('active', isFav);
    }

    const biome = getTrackBiomeMeta(tr);
    if (this.heroPosterHostEl) {
      this.heroPosterHostEl.innerHTML = buildTrackPosterSvg(tr, `hero_${tr.id}`);
    }
    if (this.heroBiomeTagEl) {
      this.heroBiomeTagEl.textContent = i18n.isZh ? biome.tagZh : biome.tagEn;
      this.heroBiomeTagEl.style.setProperty('--biome-accent', tr.accentColorHex);
    }
    if (this.hubAllTracksTxtEl) {
      const lbl = i18n.isZh ? '图库' : 'Atlas';
      this.hubAllTracksTxtEl.innerHTML = `${uiIcon('map', 12)} <span>${lbl}</span> <b class="mono">${this.routeMetas.length}</b>`;
    }

    if (this.heroSvgEl) {
      this.heroSvgEl.innerHTML = this.renderBlueprintSvgHtml(meta, 4.4);
      this.heroSvgEl.style.filter = `drop-shadow(0 0 10px ${tr.accentColorHex}cc) drop-shadow(0 2px 6px rgba(0,0,0,0.85))`;
    }

    const medal = this.getRouteMedalIcon(meta);
    const stats = recordsManager.getTrophyStats(TRACK_CONFIGS.map((c) => c.id));
    if (this.trackTrophyPillEl) {
      this.trackTrophyPillEl.innerHTML = `${uiIcon('trophy', 13)} <span>${stats.gold}/${stats.total}</span>`;
      this.trackTrophyPillEl.classList.toggle('has-gold', stats.gold > 0);
    }

    const lenLabel = this.formatLen(meta.lengthMeters);
    const estLabel = t('estTimeMin', { m: meta.route.estimatedMinutes });
    this.heroQuickChipsEl.innerHTML = `
      <span class="hero-len-num">${lenLabel}</span>
      <span class="hero-dot">·</span>
      <span class="hero-stat-extra hero-stat-time">${estLabel}</span>
      <span class="hero-dot hero-stat-time">·</span>
      <span class="hero-stat-extra hero-stat-bank">${tr.maxBankDeg}°</span>
    `;

    const lapWord = i18n.formatLapPill(this.selectedLaps);
    const extraPills =
      meta.route.mode === 'time-trial' && meta.route.targetTimes
        ? `
          <span class="meta-pill">🥇 ${formatTime(meta.route.targetTimes.gold)}</span>
          <span class="meta-pill">🥈 ${formatTime(meta.route.targetTimes.silver)}</span>
          <span class="meta-pill">🥉 ${formatTime(meta.route.targetTimes.bronze)}</span>
        `
        : meta.route.mode === 'license' && meta.route.licenseGoals
          ? `
            <span class="meta-pill">${t('hudLicenseDriftStat', { cur: 0, min: meta.route.licenseGoals.minDrifts })}</span>
            <span class="meta-pill">${t('hudLicenseHitStat', { cur: 0, max: meta.route.licenseGoals.maxHeavyWallHits })}</span>
            <span class="meta-pill">⏱ ≤${meta.route.licenseGoals.targetTimeSec}s</span>
          `
          : `
            <span class="meta-pill">${t('singleLapLen', { len: lenLabel })}</span>
            <span class="meta-pill">${lapWord}</span>
            <span class="meta-pill">${t('boostPadsCount', { n: tr.boostPads.length })}</span>
            <span class="meta-pill">${t('jumpRampsCount', { n: tr.jumpRamps.length })}</span>
            <span class="meta-pill">${t('maxBankLabel', { deg: tr.maxBankDeg })}</span>
          `;

    if (this.trackInfoEl) {
      this.trackInfoEl.innerHTML = `
        <div class="track-desc-clamp">${this.getRouteDesc(meta)}</div>
        <div class="track-meta-pills">${extraPills}</div>
      `;
    }
  }

  private renderSidebarCategoryTabs(): void {
    if (!this.sidebarCatTabsEl) return;
    const defs: { id: TrackCategory; label: string }[] = [
      { id: 'all', label: t('catAll') },
      { id: 'fav', label: t('catFav') },
      { id: 'sector', label: t('catSector') },
      { id: 'reverse', label: t('catReverse') },
      { id: 'license', label: t('catLicense') },
      { id: 'drift', label: t('catDrift') },
      { id: 'mega', label: t('catMega') },
    ];
    this.sidebarCatTabsEl.innerHTML = '';
    for (const d of defs) {
      const count = this.routeMetas.filter((m) => this.matchesCategory(m, d.id)).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `cat-chip ${this.sidebarCategory === d.id ? 'active' : ''}`;
      btn.setAttribute('aria-selected', String(this.sidebarCategory === d.id));
      btn.innerHTML = `${d.label}<span class="cat-num">${count}</span>`;
      btn.addEventListener('click', () => {
        this.sidebarCategory = d.id;
        this.renderSidebarCategoryTabs();
        this.renderSidebarList(false);
      });
      this.sidebarCatTabsEl.appendChild(btn);
    }
  }

  private renderSidebarList(scrollSelected: boolean): void {
    if (!this.trackListEl) return;
    this.trackListEl.innerHTML = '';
    const filtered = this.routeMetas
      .filter((m) => this.matchesCategory(m, this.sidebarCategory))
      .sort((a, b) => Number(this.favorites.has(b.route.id)) - Number(this.favorites.has(a.route.id)));

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'track-list-empty';
      empty.innerHTML = `
        <span>${this.sidebarCategory === 'fav' ? t('listEmptyFav') : t('listEmptyOther')}</span>
        <button type="button" class="empty-reset-btn">${t('btnViewAll')}</button>
      `;
      empty.querySelector('button')!.addEventListener('click', () => {
        this.sidebarCategory = 'all';
        this.renderSidebarCategoryTabs();
        this.renderSidebarList(false);
      });
      this.trackListEl.appendChild(empty);
      return;
    }

    let selectedBtn: HTMLElement | null = null;

    for (const meta of filtered) {
      const tCfg = meta.config;
      const isSelected = meta.index === this.selectedRouteIndex;
      const isFav = this.favorites.has(meta.route.id);
      const diffClass = this.diffClassFor(tCfg.difficulty);
      const rowMedal = this.getRouteMedalIcon(meta);

      const bestTimeStr =
        meta.route.mode === 'time-trial' || meta.route.mode === 'license'
          ? recordsManager.getBestForRoute(meta.route.id, meta.route.mode)?.bestRaceTime
          : meta.route.direction === 'reverse'
            ? recordsManager.getBestForRoute(meta.route.id, 'race')?.bestLapTime
            : recordsManager.getTrackRecord(tCfg.id)?.bestLapTime;

      const row = document.createElement('div');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(isSelected));
      row.tabIndex = 0;
      row.className = `select-card track-card compact-row ${isSelected ? 'selected' : ''} ${isFav ? 'is-fav' : ''}`;
      row.dataset.trackId = meta.route.id;
      row.innerHTML = `
        <div class="track-row-inner">
          <svg class="track-svg compact-svg" viewBox="0 0 100 80">
            ${this.renderBlueprintSvgHtml(meta, 4.5)}
          </svg>
          <div class="track-row-text">
            <div class="track-row-top">
              <span class="card-name">${rowMedal ? `${rowMedal} ` : ''}${this.getRouteTitle(meta)}</span>
              <span class="card-badge ${diffClass}">${
                meta.route.mode === 'time-trial'
                  ? t('catSector')
                  : meta.route.mode === 'license'
                    ? t('catLicense')
                    : meta.route.direction === 'reverse'
                      ? t('catReverse')
                      : i18n.getDifficultyLabel(tCfg.difficulty)
              }</span>
            </div>
            <div class="track-row-meta">
              <span class="meta-dist">${this.formatLen(meta.lengthMeters)}</span>
              <span class="meta-sep">·</span>
              <span class="meta-bank">${t('estTimeMin', { m: meta.route.estimatedMinutes })}</span>
              ${bestTimeStr ? `<span class="track-row-pb mono">⏱ ${formatTime(bestTimeStr)}</span>` : meta.hyperZoneCount > 0 ? `<span class="meta-hyper">${t('hyperRowTag')}</span>` : ''}
            </div>
          </div>
          <button type="button" class="row-fav-star ${isFav ? 'active' : ''}" aria-pressed="${isFav}" aria-label="${t('btnFavTrack')}" title="${t('btnFavTrack')}">${isFav ? '★' : '☆'}</button>
        </div>
      `;

      const favBtn = row.querySelector<HTMLButtonElement>('.row-fav-star');
      favBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.toggleFavorite(meta.route.id);
      });

      row.addEventListener('click', () => {
        this.selectRouteByIndex(meta.index, false);
      });
      row.addEventListener('keydown', (e) => {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          this.selectRouteByIndex(meta.index, false);
        }
      });

      this.trackListEl.appendChild(row);
      if (isSelected) selectedBtn = row;
    }

    if (scrollSelected && selectedBtn) {
      selectedBtn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  private renderCatalogTabs(): void {
    const defs: { id: TrackCategory; label: string }[] = [
      { id: 'all', label: t('catStdTracksFull') },
      { id: 'all-routes', label: t('catAllRoutesFull') },
      { id: 'sector', label: t('catSector') },
      { id: 'reverse', label: t('catReverse') },
      { id: 'license', label: t('catLicense') },
      { id: 'classic', label: t('catClassic') },
      { id: 'drift', label: t('catDrift') },
      { id: 'mega', label: t('catMega') },
    ];
    if (this.catalogCatSelect) {
      this.catalogCatSelect.innerHTML = '';
      for (const d of defs) {
        const count = this.routeMetas.filter((m) => this.matchesCategory(m, d.id)).length;
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = `${d.label} (${count})`;
        opt.selected = this.catalogCategory === d.id;
        this.catalogCatSelect.appendChild(opt);
      }
    }
    this.catalogCatTabsEl.innerHTML = '';
  }

  private renderCatalogGrid(): void {
    const q = this.catalogQuery;
    let list = this.routeMetas.filter((m) => {
      if (this.catalogFavOnly && !this.favorites.has(m.route.id)) return false;
      if (!this.matchesCategory(m, this.catalogCategory)) return false;
      if (!q) return true;
      const c = m.config;
      const hay = `${c.nameZh} ${c.name} ${m.route.nameZh} ${m.route.nameEn} ${this.getRouteTitle(m)} ${this.getRouteDesc(m)} ${c.difficulty} ${i18n.getDifficultyLabel(c.difficulty)} ${this.formatLen(m.lengthMeters)} ${c.maxBankDeg}`.toLowerCase();
      return hay.includes(q);
    });

    if (this.catalogSort === 'len-asc') {
      list = [...list].sort((a, b) => a.lengthMeters - b.lengthMeters);
    } else if (this.catalogSort === 'len-desc') {
      list = [...list].sort((a, b) => b.lengthMeters - a.lengthMeters);
    } else if (this.catalogSort === 'bank-desc') {
      list = [...list].sort((a, b) => b.config.maxBankDeg - a.config.maxBankDeg || b.lengthMeters - a.lengthMeters);
    } else {
      list = [...list].sort((a, b) => Number(this.favorites.has(b.route.id)) - Number(this.favorites.has(a.route.id)));
    }

    this.catalogMatchBadgeEl.textContent = `${list.length}`;
    this.catalogGridEl.innerHTML = '';

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'catalog-empty';
      empty.innerHTML = `
        <div class="catalog-empty-title">${t('catalogEmptyTitle')}</div>
        <div class="catalog-empty-sub">${this.catalogFavOnly ? t('catalogEmptyFavSub') : t('catalogEmptySearchSub')}</div>
        <button type="button" class="cyber-btn">${t('catalogResetBtn')}</button>
      `;
      empty.querySelector('button')!.addEventListener('click', () => {
        this.catalogCategory = 'all';
        this.catalogFavOnly = false;
        this.catalogQuery = '';
        this.catalogSort = 'default';
        this.catalogSearchInput.value = '';
        this.catalogSortSelect.value = 'default';
        this.syncCatalogFavFilterBtn();
        this.renderCatalogTabs();
        this.renderCatalogGrid();
      });
      this.catalogGridEl.appendChild(empty);
      this.renderCatalogInspector();
      return;
    }

    if (!list.some((m) => m.index === this.previewRouteIndex)) {
      this.previewRouteIndex = list[0].index;
    }

    for (const meta of list) {
      const tr = meta.config;
      const isPreview = meta.index === this.previewRouteIndex;
      const isCurrentActive = meta.index === this.selectedRouteIndex;
      const diffClass = this.diffClassFor(tr.difficulty);
      const cardMedal = this.getRouteMedalIcon(meta);
      const tierLabel =
        meta.route.mode === 'time-trial'
          ? t('catSector')
          : meta.route.mode === 'license'
            ? t('catLicense')
            : meta.route.direction === 'reverse'
              ? t('catReverse')
              : i18n.getDifficultyLabel(tr.difficulty);

      const isFav = this.favorites.has(meta.route.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `atlas-card ${isPreview ? 'selected' : ''} ${isCurrentActive ? 'active-route' : ''} ${isFav ? 'is-fav' : ''}`;
      card.dataset.trackId = meta.route.id;
      card.style.setProperty('--track-accent', tr.accentColorHex);
      card.innerHTML = `
        ${buildTrackPosterSvg(tr, `cat_${meta.route.id}_${meta.index}`)}
        <div class="atlas-card-scrim"></div>
        <div class="atlas-card-bp" aria-hidden="true">
          <svg class="atlas-card-bp-svg" viewBox="0 0 100 80">
            ${this.renderBlueprintSvgHtml(meta, 4.4)}
          </svg>
        </div>
        ${isFav ? `<span class="atlas-card-fav" aria-hidden="true">★</span>` : ''}
        ${cardMedal ? `<span class="atlas-card-medal">${cardMedal}</span>` : ''}
        <div class="atlas-card-content">
          <div class="atlas-card-title">${this.getRouteTitle(meta)}</div>
          <div class="atlas-card-meta">
            <span class="atlas-card-dist">${this.formatLen(meta.lengthMeters)}</span>
            <span class="card-badge ${diffClass}">${tierLabel}</span>
          </div>
        </div>
      `;

      card.addEventListener('click', () => {
        if (this.previewRouteIndex === meta.index) {
          this.confirmCatalogSelection(meta);
          return;
        }
        this.previewRouteIndex = meta.index;
        this.catalogGridEl.querySelectorAll('.atlas-card').forEach((el) => {
          el.classList.toggle('selected', (el as HTMLElement).dataset.trackId === meta.route.id);
        });
        this.renderCatalogInspector();
      });

      card.addEventListener('dblclick', () => this.confirmCatalogSelection(meta));
      this.catalogGridEl.appendChild(card);
    }

    this.renderCatalogInspector();
  }

  private confirmCatalogSelection(meta: RouteMeta): void {
    if (!this.matchesCategory(meta, this.sidebarCategory)) {
      this.sidebarCategory = this.categoryForMeta(meta);
    }
    this.selectRouteByIndex(meta.index, true);
    this.closeCatalog();
  }

  private renderCatalogInspector(): void {
    if (!this.catalogInspectorEl) return;
    const meta = this.routeMetas[this.previewRouteIndex] ?? this.routeMetas[this.selectedRouteIndex];
    if (!meta) return;
    const tr = meta.config;
    const biome = getTrackBiomeMeta(tr);
    const isFav = this.favorites.has(meta.route.id);
    const diffClass = this.diffClassFor(tr.difficulty);
    const tierLabel =
      meta.route.mode === 'time-trial'
        ? t('catSector')
        : meta.route.mode === 'license'
          ? t('catLicense')
          : meta.route.direction === 'reverse'
            ? t('catReverse')
            : i18n.getDifficultyLabel(tr.difficulty);

    let targetVal = tierLabel;
    if (meta.route.targetTimes) {
      targetVal = formatTime(meta.route.targetTimes.gold);
    } else {
      const rec =
        meta.route.direction === 'reverse'
          ? recordsManager.getBestForRoute(meta.route.id, 'race')
          : recordsManager.getTrackRecord(tr.id);
      if (rec?.bestLapTime) targetVal = formatTime(rec.bestLapTime);
    }

    this.catalogInspectorEl.style.setProperty('--track-accent', tr.accentColorHex);
    this.catalogInspectorEl.innerHTML = `
      <div class="inspector-hero">
        ${buildTrackPosterSvg(tr, `insp_${meta.route.id}`)}
        <div class="inspector-hero-scrim"></div>
        <div class="inspector-bp-stage">
          <svg class="inspector-bp-svg" viewBox="0 0 100 80">
            ${this.renderBlueprintSvgHtml(meta, 4.2)}
          </svg>
        </div>
        <div class="inspector-hero-foot">
          <div class="inspector-biome">${i18n.isZh ? biome.tagZh : biome.tagEn}</div>
          <h3 class="inspector-title">${this.getRouteTitle(meta)}</h3>
        </div>
      </div>
      <div class="inspector-body">
        <div class="inspector-telemetry">
          <div class="insp-stat">
            <span>${t('trackStatDist')}</span>
            <strong class="num">${this.formatLen(meta.lengthMeters)}</strong>
          </div>
          <div class="insp-stat">
            <span>${t('trackStatTime')}</span>
            <strong class="num">${t('estTimeMin', { m: meta.route.estimatedMinutes })}</strong>
          </div>
          <div class="insp-stat">
            <span>${t('trackStatBank')}</span>
            <strong class="num">${tr.maxBankDeg}°</strong>
          </div>
          <div class="insp-stat">
            <span>${t('trackStatTarget')}</span>
            <strong class="num"><span class="card-badge ${diffClass}">${targetVal}</span></strong>
          </div>
        </div>
        <p class="inspector-desc">${this.getRouteDesc(meta)}</p>
      </div>
      <div class="inspector-actions">
        <button id="btn-insp-fav" class="insp-fav-btn ${isFav ? 'active' : ''}" type="button">
          ${uiIcon(isFav ? 'starFill' : 'star', 16)}
          <span>${isFav ? t('trackFavActive') : t('trackFavBtn')}</span>
        </button>
        <button id="btn-catalog-confirm" class="insp-confirm-btn" type="button">
          <span>${t('trackConfirmCta')}</span>
          ${uiIcon('play', 14)}
        </button>
      </div>
    `;

    this.catalogInspectorEl.querySelector('#btn-insp-fav')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleFavorite(meta.route.id);
    });
    this.catalogInspectorEl.querySelector('#btn-catalog-confirm')?.addEventListener('click', () => {
      this.confirmCatalogSelection(meta);
    });
  }

  private syncLapButtons(): void {
    const meta = this.routeMetas[this.selectedRouteIndex];
    const isSoloSector = meta && meta.route.kind === 'sector';
    this.lapSelectorEl?.classList.toggle('hidden', isSoloSector);
    this.aiSelectorEl?.classList.toggle('hidden', isSoloSector);

    this.lapButtons.forEach((btn) => {
      const laps = Number(btn.dataset.laps);
      btn.textContent = i18n.formatLapShort(laps);
      btn.classList.toggle('active', laps === this.selectedLaps);
    });
  }

  private syncAiButtons(): void {
    const cur = settingsManager.settings.controls.aiDifficulty ?? 'pro';
    this.aiButtons.forEach((btn) => {
      const val = btn.dataset.ai as AIDifficulty;
      btn.textContent =
        val === 'rookie'
          ? t('aiRookie')
          : val === 'expert'
            ? t('aiExpert')
            : val === 'apex'
              ? t('aiApex')
              : t('aiPro');
      btn.classList.toggle('active', val === cur);
      const prof = DIFFICULTY_PROFILES[val];
      if (prof) {
        btn.title = `${t('diffRecPi', { cls: prof.recommendedRank, pi: prof.recommendedPi })} · CR ×${prof.crMultiplier.toFixed(2)}`;
      }
    });
  }

  private updateSelectionReadout(): void {
    const car = CAR_SPECS[this.selectedCar];
    const meta = this.routeMetas[this.selectedRouteIndex];
    const rawLen = meta.lengthMeters;
    const totalKm = ((rawLen * this.selectedLaps) / 1000).toFixed(1);
    const trackTitle = this.getRouteTitle(meta);

    const aiDiff = settingsManager.settings.controls.aiDifficulty ?? 'pro';
    const aiLabel =
      aiDiff === 'rookie'
        ? t('aiRookie')
        : aiDiff === 'expert'
          ? t('aiExpert')
          : aiDiff === 'apex'
            ? t('aiApex')
            : t('aiPro');

    const curLoadout = cosmeticManager.getLoadout(car.id);
    const curMech = performanceManager.getLoadout(car.id, curLoadout);
    const curEval = evaluateCarPerformance(car, curLoadout, curMech);
    this.showcaseCarName.textContent = car.name;
    this.showcaseTrackName.textContent = trackTitle;

    if (this.hubSetupSummaryEl) {
      if (meta.route.mode === 'time-trial') {
        this.hubSetupSummaryEl.textContent = t('catSector');
      } else if (meta.route.mode === 'license') {
        this.hubSetupSummaryEl.textContent = t('catLicense');
      } else {
        this.hubSetupSummaryEl.textContent = `${i18n.formatLapShort(this.selectedLaps)} · ${aiLabel}`;
      }
    }

    if (this.rewardMulPillEl) {
      const diffProf = DIFFICULTY_PROFILES[aiDiff] ?? DIFFICULTY_PROFILES.pro;
      const arcadeMods = this.currentDriftNitro || this.currentOverdrive || this.currentHyperNitro;
      const assist = calculateAssistBonus({
        steeringAssist: settingsManager.settings.controls.steeringAssist,
        speedAssist: Boolean(settingsManager.settings.controls.speedAssist),
        autoThrottle: Boolean(settingsManager.settings.controls.autoThrottle),
        isTouchActive: this.currentTouch,
        arcadeModsActive: arcadeMods,
      });
      const baseMul = meta.route.mode === 'race' ? diffProf.crMultiplier : 1.0;
      const totalMul = Math.min(1.65, baseMul * assist.multiplier);
      const extraTag = arcadeMods
        ? ` · ${t('arcadeBadge')}`
        : assist.isPurist
          ? ` · ${t('puristBadge')}`
          : assist.bonusPct > 0
            ? ` (+${assist.bonusPct}%)`
            : '';
      this.rewardMulPillEl.textContent = `${t('rewardMulPreview', { mul: totalMul.toFixed(2) })}${extraTag}`;
      this.rewardMulPillEl.classList.toggle('purist', assist.isPurist);
      this.rewardMulPillEl.classList.toggle('arcade', arcadeMods);
      this.rewardMulPillEl.title = t('diffRecPi', {
        cls: diffProf.recommendedRank,
        pi: diffProf.recommendedPi,
      });
    }

    const owned = liveProfile ? liveProfile.isCarOwned(car.id) : true;
    if (!owned) {
      const entry = getCarShopEntry(car.id);
      const balance = currencyManager.getBalance();
      const affordable = balance >= entry.price;
      this.startBtn.classList.toggle('shop-buy', affordable);
      this.startBtn.classList.toggle('shop-locked', !affordable);
      this.launchTextEl.textContent = t(affordable ? 'shopBuyLaunch' : 'shopBuyLaunchLocked', {
        car: car.name,
        price: formatCreditsCompact(entry.price, i18n.isZh),
      });
      this.launchSubEl.textContent = affordable
        ? t('shopBuyLaunchSubReady')
        : t('shopBuyLaunchSubShort', { need: formatCredits(entry.price - balance) });
      return;
    }

    this.startBtn.classList.remove('shop-buy', 'shop-locked');
    this.launchTextEl.textContent = t('startRace');

    if (meta.route.mode === 'time-trial' && meta.route.targetTimes) {
      this.launchSubEl.textContent = t('launchSubSector', {
        gold: formatTime(meta.route.targetTimes.gold),
      });
    } else if (meta.route.mode === 'license' && meta.route.licenseGoals) {
      this.launchSubEl.textContent = t('launchSubLicense', {
        drifts: meta.route.licenseGoals.minDrifts,
        hits: meta.route.licenseGoals.maxHeavyWallHits,
        sec: meta.route.licenseGoals.targetTimeSec,
      });
    } else if (meta.route.direction === 'reverse') {
      this.launchSubEl.textContent = `${t('launchSubReverse', { laps: this.selectedLaps })} · AI ${aiLabel}`;
    } else if (rawLen >= 7000) {
      this.launchSubEl.textContent = `${t('launchSubMega', {
        laps: this.selectedLaps,
        km: totalKm,
        tag: trackTitle,
      })} · AI ${aiLabel}`;
    } else {
      this.launchSubEl.textContent = `${t('launchSubStandard', {
        laps: this.selectedLaps,
      })} · AI ${aiLabel}`;
    }
  }
}

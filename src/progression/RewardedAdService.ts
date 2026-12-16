import type { RgcGameSdk } from '@rgc/game-kit/sdk';
import type { RewardedPlugin } from '../platform/NativeBridge';
import type { ProfileRepository, RewardScene } from './ProfileRepository';

const minIntervalMs = 15_000;
export type RewardOutcome = 'credited' | 'unavailable' | 'skipped' | 'failed' | 'saveFailed' | 'cooldown' | 'busy';

export class RewardedAdService {
  private sdk?: RgcGameSdk;
  private plugin?: RewardedPlugin;
  private repo?: ProfileRepository;
  private spaceId = '';
  private nextLaunch = 0;
  private pending = false;
  private _lastError = '';
  private readonly listeners = new Set<() => void>();
  private unbind?: () => void;

  get isAvailable() {
    return !!this.spaceId && !!this.repo?.healthy && !!this.sdk?.config.getBoolean('adsEnabled', false);
  }
  get busy() { return this.pending; }
  get lastError() { return this._lastError; }
  get cooldownSec() { return Math.max(0, Math.ceil((this.nextLaunch - Date.now()) / 1000)); }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private notify() { for (const listener of [...this.listeners]) listener(); }

  async startAfterConsent(sdk: RgcGameSdk, plugin: RewardedPlugin | undefined,
    repo: ProfileRepository, setAdActive: (active: boolean) => void) {
    if (!plugin || sdk.platform.id !== 'capacitor' || !repo.healthy || this.sdk) return;
    this.sdk = sdk;
    this.plugin = plugin;
    this.repo = repo;
    const config = await plugin.isConfigured().catch(() => null);
    if (this.sdk !== sdk || !config?.configured || !config.spaceId) return;
    this.spaceId = config.spaceId;
    sdk.ads.setHooks({
      onBeforeShow: () => setAdActive(true),
      onAfterClose: () => setAdActive(false),
      onLoadingChange: () => this.notify(),
    });
    const refresh = () => {
      if (this.isAvailable) sdk.ads.preload('daily_supply', this.spaceId);
      this.notify();
    };
    const offConfig = sdk.config.onChange(refresh);
    const offRestore = repo.onRestore(() => this.notify());
    const offResume = sdk.platform.onResume(() => this.notify());
    this.unbind = () => {
      offConfig();
      offRestore();
      offResume();
      sdk.ads.setHooks({});
      if (this.pending) setAdActive(false);
    };
    refresh();
  }

  async watch(scene: RewardScene, runId?: string): Promise<RewardOutcome> {
    const sdk = this.sdk, repo = this.repo;
    if (!sdk || !repo || !this.isAvailable || !repo.adRemaining(scene) ||
        (scene === 'post_race_bonus' && !repo.canRewardRun(runId))) return 'unavailable';
    if (this.pending || sdk.ads.isBusy()) return 'busy';
    if (this.cooldownSec) return 'cooldown';
    const slots = repo.slots;
    this.pending = true;
    this._lastError = '';
    this.nextLaunch = Date.now() + minIntervalMs;
    try {
      const result = await sdk.ads.showRewarded(scene, this.spaceId);
      if (result.rewarded !== true) {
        if (result.reason === 'incomplete') return 'skipped';
        const diag = await this.plugin?.getLastError?.().catch(() => null);
        this._lastError = diag?.code ? `${diag.code}${diag.message ? `: ${diag.message}` : ''}` : String(result.reason ?? '');
        console.warn('[RgcAds]', result.reason, this._lastError);
        return 'failed';
      }
      // Do not transfer an in-flight reward across login, logout or page teardown.
      if (this.sdk !== sdk || repo.slots !== slots) return 'saveFailed';
      return repo.grantAdReward(scene, runId) ? 'credited' : 'saveFailed';
    } catch {
      const diag = await this.plugin?.getLastError?.().catch(() => null);
      this._lastError = diag?.code ? `${diag.code}${diag.message ? `: ${diag.message}` : ''}` : '';
      return 'failed';
    } finally {
      this.pending = false;
      this.notify();
    }
  }
  dispose() {
    this.unbind?.();
    this.unbind = undefined;
    this.sdk = undefined;
    this.plugin = undefined;
    this.repo = undefined;
    this.spaceId = '';
    this._lastError = '';
    this.listeners.clear();
  }
}

export const rewardedAdService = new RewardedAdService();

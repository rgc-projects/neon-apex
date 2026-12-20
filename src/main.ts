import './polyfills';
import { sdk } from 'virtual:rgc-sdk';
import { ProfileRepository } from './progression/ProfileRepository';
import { rewardedAdService } from './progression/RewardedAdService';
import { TapCloudSession } from './progression/TapCloudSession';
import { bindPortablePreferences } from './settings/PortablePreferences';
import { nativeBridge } from './platform/NativeBridge';
import { GameEngine } from './game/GameEngine';
import { ensurePrivacyConsent } from './ui/PrivacyModal';
import { mountTapAccount } from './ui/components/TapAccountBar';

type BootWindow = Window & {
  __NEON_APEX_BOOT_STARTED__?: boolean;
  __NEON_APEX_BOOT_READY__?: boolean;
  __NEON_APEX_BOOT_FAIL__?: (msg: string) => void;
};

(window as BootWindow).__NEON_APEX_BOOT_STARTED__ = true;

function bootApplication(): void {
  let started = false;
  const runOnce = (writable: boolean): void => {
    if (started) return;
    started = true;
    start(writable);
  };

  ensurePrivacyConsent(() => {
    if (!navigator.locks || typeof navigator.locks.request !== 'function') {
      runOnce(true);
      return;
    }
    try {
      navigator.locks
        .request('neon-apex:guest', { ifAvailable: true }, async (lock) => {
          runOnce(!!lock);
          if (lock) {
            await new Promise<void>((resolve) =>
              window.addEventListener('pagehide', () => resolve(), { once: true })
            );
          }
        })
        .catch(() => runOnce(true));
    } catch {
      runOnce(true);
    }
  });

  function start(writable: boolean) {
    let storage: Storage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      /* Restricted WebView. */
    }
    const repository = new ProfileRepository(storage, { sdk: sdk.storage, writable });
    repository.bind();
    const offPrefs = bindPortablePreferences(repository);
    let session: TapCloudSession | undefined;
    let offAccount: (() => void) | undefined;
    let engine: GameEngine;
    try {
      engine = new GameEngine();
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err ?? 'Unknown error');
      console.error('[NEON APEX] Failed to initialize GameEngine:', err);
      (window as BootWindow).__NEON_APEX_BOOT_FAIL__?.(
        /webgl/i.test(detail)
          ? '图形引擎初始化失败（设备 WebGL2 不可用），请尝试更新系统 WebView 或重启游戏。'
          : `引擎启动异常：${detail}`
      );
      return;
    }

    async function startPlatform() {
      let platform = sdk;
      let plugin = nativeBridge.tapSdk;
      let ads = nativeBridge.rewardedAds;
      if (import.meta.env.DEV) {
        const tapSdk = (window as Window & { __NEON_APEX_MOCK_TAP__?: typeof plugin }).__NEON_APEX_MOCK_TAP__;
        const mock = (window as Window & { __NEON_APEX_MOCK_ADS__?: typeof ads }).__NEON_APEX_MOCK_ADS__;
        if (tapSdk || mock) {
          const { createGameSdk } = await import('@rgc/game-kit/sdk');
          const { CapacitorPlatformAdapter } = await import('@rgc/game-kit/adapter/capacitor');
          const { TapTapCloudProvider } = await import('@rgc/game-kit/cloud/taptap');
          plugin = tapSdk;
          ads = mock;
          const nativeAdBridge = mock && {
            preloadRewarded: async (adUnitId: string) => { await mock.preloadRewarded({ adUnitId }); },
            showRewarded: async (adUnitId: string) => (await mock.showRewarded({ adUnitId })).rewarded === true,
          };
          platform = createGameSdk({ gameId: 'neon-apex', platform: new CapacitorPlatformAdapter({ tapSdk, nativeAdBridge }),
            defaultRemoteConfig: { adsEnabled: !!mock },
            cloud: new TapTapCloudProvider({ tapSdk }) });
        }
      }
      await platform.init();
      platform.platform.signalGameReady();
      if (writable && ads) void rewardedAdService.startAfterConsent(platform, ads, repository,
        active => engine.setAdActive(active));
      if (plugin && writable && platform.platform.cloudProviderId === 'taptap-cloud') {
        session = new TapCloudSession(platform, plugin, repository, storage);
        offAccount = mountTapAccount(session, () => engine.openSaveSettings());
        await session.start();
      }
    }
    void startPlatform().catch((err) => {
      console.warn('[NEON APEX] Platform init warning:', err);
    });
    // A back-forward cache restore must reacquire the lock and reread any intervening commits.
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) location.reload();
    });
    window.addEventListener('pagehide', (event) => {
      rewardedAdService.dispose();
      session?.dispose();
      offAccount?.();
      offPrefs();
      if (!event.persisted) engine.dispose();
    });
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootApplication, { once: true });
} else {
  bootApplication();
}

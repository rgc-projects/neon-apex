import { sdk } from 'virtual:rgc-sdk';
import { ProfileRepository } from './progression/ProfileRepository';
import { TapCloudSession } from './progression/TapCloudSession';
import { bindPortablePreferences } from './settings/PortablePreferences';
import { nativeBridge } from './platform/NativeBridge';
import { GameEngine } from './game/GameEngine';
import { ensurePrivacyConsent } from './ui/PrivacyModal';
import { mountTapAccount } from './ui/components/TapAccountBar';

window.addEventListener('DOMContentLoaded', () => {
  ensurePrivacyConsent(() => {
    if (!navigator.locks) return start(true);
    void navigator.locks.request('neon-apex:guest', { ifAvailable: true }, async (lock) => {
      start(!!lock);
      if (lock)
        await new Promise<void>((resolve) => window.addEventListener('pagehide', () => resolve(), { once: true }));
    });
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
    async function startPlatform() {
      let platform = sdk;
      let plugin = nativeBridge.tapSdk;
      if (import.meta.env.DEV) {
        const tapSdk = (window as Window & { __NEON_APEX_MOCK_TAP__?: typeof plugin }).__NEON_APEX_MOCK_TAP__;
        if (tapSdk) {
          const { createGameSdk } = await import('@rgc/game-kit/sdk');
          const { CapacitorPlatformAdapter } = await import('@rgc/game-kit/adapter/capacitor');
          const { TapTapCloudProvider } = await import('@rgc/game-kit/cloud/taptap');
          plugin = tapSdk;
          platform = createGameSdk({ gameId: 'neon-apex', platform: new CapacitorPlatformAdapter({ tapSdk }),
            cloud: new TapTapCloudProvider({ tapSdk }) });
        }
      }
      await platform.init();
      platform.platform.signalGameReady();
      if (plugin && writable) {
        session = new TapCloudSession(platform, plugin, repository, storage);
        offAccount = mountTapAccount(session, () => engine.openSaveSettings());
        await session.start();
      }
    }
    const engine = new GameEngine();
    void startPlatform();
    // A back-forward cache restore must reacquire the lock and reread any intervening commits.
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) location.reload();
    });
    window.addEventListener('pagehide', (event) => {
      session?.dispose();
      offAccount?.();
      offPrefs();
      if (!event.persisted) engine.dispose();
    });
  }
});

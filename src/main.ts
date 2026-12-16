import { sdk } from 'virtual:rgc-sdk';
import { ProfileRepository } from './progression/ProfileRepository';
import { GameEngine } from './game/GameEngine';
import { ensurePrivacyConsent } from './ui/PrivacyModal';

window.addEventListener('DOMContentLoaded', () => {
  void sdk.init().then(() => sdk.platform.signalGameReady());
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
    new ProfileRepository(storage, { sdk: sdk.storage, writable }).bind();
    const engine = new GameEngine();
    // A back-forward cache restore must reacquire the lock and reread any intervening commits.
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) location.reload();
    });
    window.addEventListener('pagehide', (event) => {
      if (!event.persisted) engine.dispose();
    });
  }
});

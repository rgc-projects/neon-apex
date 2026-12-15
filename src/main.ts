import { sdk } from 'virtual:rgc-sdk';
import { GameEngine } from './game/GameEngine';
import { ensurePrivacyConsent } from './ui/PrivacyModal';

window.addEventListener('DOMContentLoaded', () => {
  void sdk.init().then(() => sdk.platform.signalGameReady());
  ensurePrivacyConsent(() => {
    const engine = new GameEngine();
    window.addEventListener('pagehide', event => {
      if (!event.persisted) engine.dispose();
    });
  });
});

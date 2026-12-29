import { Capacitor } from '@capacitor/core';
import type { TapSdkPlugin } from '@rgc/game-kit/adapter/capacitor';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { StatusBar, Style } from '@capacitor/status-bar';

export type RewardedPlugin = {
  isConfigured(): Promise<{ configured: boolean; spaceId: string }>;
  preloadRewarded(options: { adUnitId: string }): Promise<{ cached: boolean }>;
  showRewarded(options: { adUnitId: string }): Promise<{ rewarded: boolean; code?: number; message?: string }>;
  getLastError?(): Promise<{ code?: string; message?: string }>;
};

/**
 * Platform-safe Native Bridge for Capacitor 7 (Android / iOS) + Zero-impact Web fallback.
 * Guarantees 100% Web & Cloudflare Workers compatibility while unlocking native Android
 * edge-to-edge immersive fullscreen, landscape lock, hardware Back button handling, and Haptics.
 */
class NativeBridgeImpl {
  get rewardedAds() {
    if (!this.isNative || this.platform !== 'android') return undefined;
    return (Capacitor as unknown as { Plugins?: { RgcAds?: RewardedPlugin } }).Plugins?.RgcAds;
  }

  get tapSdk() {
    type AndroidTap = TapSdkPlugin & {
      exportBackup?(args: { filename: string; code: string }): Promise<{ saved: boolean }>;
    };
    if (!this.isNative || this.platform !== 'android') return undefined;
    return (Capacitor as unknown as { Plugins?: { TapSdk?: AndroidTap } }).Plugins?.TapSdk;
  }

  private backHandlers: (() => boolean)[] = [];
  private pauseHandlers: (() => void)[] = [];
  private resumeHandlers: (() => void)[] = [];
  private initialized = false;
  private lastHapticAt = 0;
  private hapticInFlight = false;
  private pendingHapticDur = 0;
  private hapticSentCount = 0;
  private hapticDroppedCount = 0;
  private static readonly HAPTIC_MIN_INTERVAL_MS = 65;

  public get isNative(): boolean {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }

  public get platform(): 'android' | 'ios' | 'web' {
    try {
      const p = Capacitor.getPlatform();
      if (p === 'android' || p === 'ios') return p;
      return 'web';
    } catch {
      return 'web';
    }
  }

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    if (!this.isNative) return;

    document.body.classList.add('native-app', `native-${this.platform}`);

    // Edge-to-edge immersive fullscreen (hides system status bar cleanly)
    void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    void StatusBar.hide().catch(() => {});

    // Lock sensor landscape inside native racing app
    void ScreenOrientation.lock({ orientation: 'landscape' }).catch(() => {});

    // Intercept Android hardware Back button cleanly (close modal -> pause/resume -> exit)
    void App.addListener('backButton', () => {
      for (let i = this.backHandlers.length - 1; i >= 0; i--) {
        if (this.backHandlers[i]()) return;
      }
      void App.minimizeApp().catch(() => {});
    }).catch(() => {});

    // Auto-pause active race if app switches to background (incoming call / home gesture)
    void App.addListener('appStateChange', (state) => {
      if (!state.isActive) {
        for (const cb of this.pauseHandlers) cb();
      } else {
        // Re-assert immersive status bar hide on resume & notify foreground listeners
        void StatusBar.hide().catch(() => {});
        for (const cb of this.resumeHandlers) cb();
      }
    }).catch(() => {});
  }

  public onBackButton(handler: () => boolean): () => void {
    this.backHandlers.push(handler);
    return () => {
      const idx = this.backHandlers.indexOf(handler);
      if (idx >= 0) this.backHandlers.splice(idx, 1);
    };
  }

  public onAppBackground(handler: () => void): () => void {
    this.pauseHandlers.push(handler);
    return () => {
      const idx = this.pauseHandlers.indexOf(handler);
      if (idx >= 0) this.pauseHandlers.splice(idx, 1);
    };
  }

  public onAppForeground(handler: () => void): () => void {
    this.resumeHandlers.push(handler);
    return () => {
      const idx = this.resumeHandlers.indexOf(handler);
      if (idx >= 0) this.resumeHandlers.splice(idx, 1);
    };
  }

  public exitApp(): void {
    if (!this.isNative) return;
    void App.exitApp().catch(() => {
      void App.minimizeApp().catch(() => {});
    });
  }

  public getHapticStats(): { sent: number; dropped: number } {
    return { sent: this.hapticSentCount, dropped: this.hapticDroppedCount };
  }

  public haptic(pattern: number | number[]): void {
    const dur = Array.isArray(pattern) ? (pattern[0] ?? 16) : pattern;
    if (!Number.isFinite(dur) || dur <= 0) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.isNative) {
      // Single-flight + 65ms throttle + strongest-event coalescing prevents Capacitor Android
      // native bridge flooding during rapid wall scrapes or simultaneous input triggers.
      if (this.hapticInFlight || now - this.lastHapticAt < NativeBridgeImpl.HAPTIC_MIN_INTERVAL_MS) {
        this.hapticDroppedCount++;
        if (dur > this.pendingHapticDur) this.pendingHapticDur = dur;
        return;
      }
      this.dispatchNativeHaptic(dur, now);
      return;
    }

    if (now - this.lastHapticAt < NativeBridgeImpl.HAPTIC_MIN_INTERVAL_MS) {
      this.hapticDroppedCount++;
      return;
    }
    this.lastHapticAt = now;
    this.hapticSentCount++;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore unsupported browsers (e.g. iOS Safari)
    }
  }

  private dispatchNativeHaptic(dur: number, now: number): void {
    this.hapticInFlight = true;
    this.lastHapticAt = now;
    this.hapticSentCount++;
    const style =
      dur >= 28 ? ImpactStyle.Heavy : dur >= 16 ? ImpactStyle.Medium : ImpactStyle.Light;
    const finish = (): void => {
      this.hapticInFlight = false;
      const queued = this.pendingHapticDur;
      if (queued > 0) {
        const tNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (tNow - this.lastHapticAt >= NativeBridgeImpl.HAPTIC_MIN_INTERVAL_MS) {
          this.pendingHapticDur = 0;
          this.dispatchNativeHaptic(queued, tNow);
        } else {
          this.pendingHapticDur = 0;
        }
      }
    };
    void Haptics.impact({ style })
      .catch(() => Haptics.vibrate({ duration: Math.min(80, Math.max(8, Math.round(dur))) }).catch(() => {}))
      .then(finish, finish);
  }
}

export const nativeBridge = new NativeBridgeImpl();

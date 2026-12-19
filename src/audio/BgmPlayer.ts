import { clamp } from '../utils/math';

export type BgmTrackId = 'lobby' | 'neon' | 'cruiser' | 'touge' | 'sakura';

export const BGM_TRACK_FILES: Readonly<Record<BgmTrackId, string>> = Object.freeze({
  lobby: './audio/bgm/bgm_lobby_synthwave.mp3',
  neon: './audio/bgm/bgm_neon_cyber.mp3',
  cruiser: './audio/bgm/bgm_midnight_cruiser.mp3',
  touge: './audio/bgm/bgm_electric_stream.mp3',
  sakura: './audio/bgm/bgm_blossom_mountain.mp3',
});

/**
 * Maps each NEON APEX circuit/theme to its curated CC0 BGM track.
 */
export function resolveRaceBgmTrack(trackId: string, theme?: string): BgmTrackId {
  if (trackId === 'sakura-cloudline' || theme === 'sakura') return 'sakura';
  if (
    trackId === 'super-akina' ||
    trackId === 'akina-touge' ||
    trackId === 'nujiang-72' ||
    theme === 'akina' ||
    theme === 'mountain' ||
    theme === 'nujiang'
  ) {
    return 'touge';
  }
  if (
    trackId === 'hyperion-bay' ||
    trackId === 'monaco-harbor' ||
    trackId === 'apex-island' ||
    trackId === 'redrock-canyon' ||
    trackId === 'isle-of-man' ||
    theme === 'bridge' ||
    theme === 'island' ||
    theme === 'canyon' ||
    theme === 'manx'
  ) {
    return 'cruiser';
  }
  return 'neon';
}

interface BgmDeck {
  el: HTMLAudioElement;
  trackId: BgmTrackId | null;
  weight: number;
}

/**
 * Lightweight hardware-decoded streaming BGM player with dual-deck crossfade.
 * Uses native HTMLAudioElement streaming (no ~60MB uncompressed PCM AudioBuffer RAM spikes)
 * and automatically notifies the caller to fall back to procedural synthwave if playback fails.
 */
export class BgmPlayer {
  private readonly decks: [BgmDeck, BgmDeck] | null = null;
  private activeIdx: 0 | 1 = 0;
  private targetTrack: BgmTrackId = 'lobby';
  private unlocked = false;
  private suspended = false;
  private muted = false;
  private masterVol = 0.75;
  private musicVol = 0.48;
  private racingMode = false;
  private failed = false;
  private fadeTimer: number | null = null;
  private readonly onFallbackNeeded?: () => void;

  constructor(onFallbackNeeded?: () => void) {
    this.onFallbackNeeded = onFallbackNeeded;
    if (typeof window === 'undefined' || typeof Audio === 'undefined') {
      this.failed = true;
      return;
    }
    try {
      const a = this.createDeck();
      const b = this.createDeck();
      this.decks = [a, b];
    } catch {
      this.failed = true;
    }
  }

  private createDeck(): BgmDeck {
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0;
    el.setAttribute('playsinline', '');
    el.addEventListener('error', () => {
      if (this.failed) return;
      this.failed = true;
      this.stopAllDecks();
      this.onFallbackNeeded?.();
    });
    return { el, trackId: null, weight: 0 };
  }

  public isActive(): boolean {
    return !this.failed && this.decks !== null;
  }

  public getCurrentTrack(): BgmTrackId {
    return this.targetTrack;
  }

  public unlock(): void {
    this.unlocked = true;
    if (this.failed || !this.decks) {
      this.onFallbackNeeded?.();
      return;
    }
    this.ensurePlayingTarget(false);
  }

  public setTrack(trackId: BgmTrackId): void {
    const changed = this.targetTrack !== trackId;
    this.targetTrack = trackId;
    if (this.failed || !this.decks || !this.unlocked) return;
    if (changed || this.decks[this.activeIdx].trackId !== trackId) {
      this.ensurePlayingTarget(true);
    }
  }

  public setVolumes(master: number, music: number): void {
    this.masterVol = clamp(master, 0, 1);
    this.musicVol = clamp(music, 0, 1);
    this.syncDeckVolumes();
    if (this.unlocked && !this.suspended && this.effectiveTargetVolume() > 0.001) {
      this.ensurePlayingTarget(false);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncDeckVolumes();
    if (!muted && this.unlocked && !this.suspended) {
      this.ensurePlayingTarget(false);
    }
  }

  public setRacingMode(racing: boolean): void {
    if (this.racingMode === racing) return;
    this.racingMode = racing;
    this.syncDeckVolumes();
  }

  public suspend(): void {
    this.suspended = true;
    this.stopFade();
    if (!this.decks) return;
    for (const d of this.decks) {
      try {
        if (!d.el.paused) d.el.pause();
      } catch {
        // Ignore pause errors
      }
    }
  }

  public resume(): void {
    this.suspended = false;
    if (this.failed || !this.decks || !this.unlocked) return;
    this.ensurePlayingTarget(false);
  }

  public dispose(): void {
    this.stopFade();
    this.stopAllDecks();
  }

  private effectiveTargetVolume(): number {
    if (this.muted || this.suspended) return 0;
    // Calibrated for -15 LUFS normalized tracks so BGM feels rich without masking engine roar/SFX
    const sceneScale = this.racingMode ? 0.62 : 0.46;
    return clamp(this.masterVol * this.musicVol * sceneScale, 0, 1);
  }

  private syncDeckVolumes(): void {
    if (!this.decks) return;
    const gain = this.effectiveTargetVolume();
    for (const d of this.decks) {
      d.el.volume = clamp(d.weight * gain, 0, 1);
    }
    if (gain <= 0.0005 && this.fadeTimer === null) {
      for (const d of this.decks) {
        if (!d.el.paused) d.el.pause();
      }
    }
  }

  private ensurePlayingTarget(crossfade: boolean): void {
    if (this.failed || !this.decks || this.suspended) return;
    const gain = this.effectiveTargetVolume();
    if (gain <= 0.0005) {
      this.syncDeckVolumes();
      return;
    }

    const current = this.decks[this.activeIdx];
    const url = BGM_TRACK_FILES[this.targetTrack];

    // Already loaded on active deck — just resume if paused
    if (current.trackId === this.targetTrack && current.el.src) {
      current.weight = 1;
      const other = this.decks[this.activeIdx === 0 ? 1 : 0];
      if (!crossfade) {
        other.weight = 0;
        if (!other.el.paused) other.el.pause();
      }
      this.syncDeckVolumes();
      if (current.el.paused) {
        this.safePlay(current.el);
      }
      return;
    }

    const nextIdx: 0 | 1 = current.trackId === null || !crossfade ? this.activeIdx : (this.activeIdx === 0 ? 1 : 0);
    const next = this.decks[nextIdx];
    const prev = this.decks[nextIdx === 0 ? 1 : 0];

    next.trackId = this.targetTrack;
    next.el.src = url;
    next.el.currentTime = 0;
    this.activeIdx = nextIdx;

    if (!crossfade || prev === next || prev.el.paused || prev.weight <= 0.01) {
      prev.weight = 0;
      if (prev !== next && !prev.el.paused) prev.el.pause();
      next.weight = 1;
      this.syncDeckVolumes();
      this.safePlay(next.el);
      return;
    }

    next.weight = 0;
    this.syncDeckVolumes();
    this.safePlay(next.el);
    this.startCrossfade(prev, next);
  }

  private startCrossfade(fromDeck: BgmDeck, toDeck: BgmDeck): void {
    this.stopFade();
    const durationMs = 650;
    const startAt = performance.now();
    const startFrom = fromDeck.weight;

    this.fadeTimer = window.setInterval(() => {
      const t = clamp((performance.now() - startAt) / durationMs, 0, 1);
      fromDeck.weight = startFrom * (1 - t);
      toDeck.weight = t;
      this.syncDeckVolumes();
      if (t >= 1) {
        this.stopFade();
        fromDeck.weight = 0;
        try {
          if (!fromDeck.el.paused) fromDeck.el.pause();
        } catch {
          // Ignore pause errors
        }
        toDeck.weight = 1;
        this.syncDeckVolumes();
      }
    }, 40);
  }

  private safePlay(el: HTMLAudioElement): void {
    try {
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err: unknown) => {
          const name = (err as { name?: string } | null)?.name;
          // NotAllowedError just means browser wants another gesture; AbortError happens on quick track switch
          if (name === 'NotAllowedError' || name === 'AbortError') return;
          if (!this.failed) {
            this.failed = true;
            this.stopAllDecks();
            this.onFallbackNeeded?.();
          }
        });
      }
    } catch {
      if (!this.failed) {
        this.failed = true;
        this.stopAllDecks();
        this.onFallbackNeeded?.();
      }
    }
  }

  private stopFade(): void {
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private stopAllDecks(): void {
    if (!this.decks) return;
    for (const d of this.decks) {
      d.weight = 0;
      try {
        d.el.pause();
        d.el.removeAttribute('src');
        d.el.load();
      } catch {
        // Ignore cleanup errors
      }
      d.trackId = null;
    }
  }
}

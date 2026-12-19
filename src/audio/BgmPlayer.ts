import { clamp } from '../utils/math';

export type BgmTrackId =
  | 'lobby'
  | 'neon'
  | 'cruiser'
  | 'touge'
  | 'sakura'
  | 'dune'
  | 'coaster'
  | 'aurora';

export interface BgmTrackMeta {
  id: BgmTrackId;
  file: string;
  titleEn: string;
  titleZh: string;
}

export const BGM_TRACK_LIST: readonly BgmTrackMeta[] = Object.freeze([
  { id: 'lobby', file: './audio/bgm/bgm_lobby_synthwave.mp3', titleEn: 'Midnight Alloy', titleZh: '午夜合金 · 展厅' },
  { id: 'neon', file: './audio/bgm/bgm_neon_cyber.mp3', titleEn: 'Redline Velocity', titleZh: '红线疾速 · 霓虹都市' },
  { id: 'cruiser', file: './audio/bgm/bgm_midnight_cruiser.mp3', titleEn: 'Velocity Bay', titleZh: '疾风海湾 · 海岸公路' },
  { id: 'touge', file: './audio/bgm/bgm_electric_stream.mp3', titleEn: 'Apex at Midnight', titleZh: '午夜弯心 · 极限山道' },
  { id: 'sakura', file: './audio/bgm/bgm_blossom_mountain.mp3', titleEn: 'Petals in the Slipstream', titleZh: '尾流樱吹雪 · 云海花道' },
  { id: 'dune', file: './audio/bgm/bgm_solar_dune.mp3', titleEn: 'Apex of the Canyon', titleZh: '沙海金字塔 · 炽热峡谷' },
  { id: 'coaster', file: './audio/bgm/bgm_apex_coaster.mp3', titleEn: 'Midnight Meridian', titleZh: '午夜子午线 · 星穹回环' },
  { id: 'aurora', file: './audio/bgm/bgm_aurora_fjord.mp3', titleEn: 'Fjord at Midnight', titleZh: '极光峡湾 · 午夜狂飙' },
]);

export const BGM_TRACK_FILES: Readonly<Record<BgmTrackId, string>> = Object.freeze({
  lobby: './audio/bgm/bgm_lobby_synthwave.mp3',
  neon: './audio/bgm/bgm_neon_cyber.mp3',
  cruiser: './audio/bgm/bgm_midnight_cruiser.mp3',
  touge: './audio/bgm/bgm_electric_stream.mp3',
  sakura: './audio/bgm/bgm_blossom_mountain.mp3',
  dune: './audio/bgm/bgm_solar_dune.mp3',
  coaster: './audio/bgm/bgm_apex_coaster.mp3',
  aurora: './audio/bgm/bgm_aurora_fjord.mp3',
});

const RACE_PLAYLIST: readonly BgmTrackId[] = Object.freeze([
  'neon',
  'cruiser',
  'touge',
  'sakura',
  'dune',
  'coaster',
  'aurora',
]);

const ALL_PLAYLIST: readonly BgmTrackId[] = Object.freeze([
  'lobby',
  ...RACE_PLAYLIST,
]);

export function getBgmTrackMeta(trackId: BgmTrackId): BgmTrackMeta {
  return BGM_TRACK_LIST.find((m) => m.id === trackId) ?? BGM_TRACK_LIST[0];
}

export function getNextBgmTrackId(current: BgmTrackId, raceOnly = false): BgmTrackId {
  const list = raceOnly ? RACE_PLAYLIST : ALL_PLAYLIST;
  const idx = list.indexOf(current);
  return list[(idx + 1) % list.length];
}

/**
 * Maps each NEON APEX circuit/theme to its dedicated custom Lyria soundtrack.
 */
export function resolveRaceBgmTrack(trackId: string, theme?: string): BgmTrackId {
  if (trackId === 'sakura-cloudline' || theme === 'sakura') return 'sakura';
  if (trackId === 'solar-dune' || trackId === 'redrock-canyon' || theme === 'dune' || theme === 'canyon') {
    return 'dune';
  }
  if (trackId === 'apex-coaster' || theme === 'coaster') return 'coaster';
  if (trackId === 'aurora-fjord' || trackId === 'isle-of-man' || theme === 'fjord' || theme === 'manx') {
    return 'aurora';
  }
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
    theme === 'bridge' ||
    theme === 'island'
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
 * Lightweight hardware-decoded streaming BGM player with dual-deck crossfade and
 * Forza-style racing radio auto-advance on long circuits.
 */
export class BgmPlayer {
  private readonly decks: [BgmDeck, BgmDeck] | null = null;
  private activeIdx: 0 | 1 = 0;
  private targetTrack: BgmTrackId = 'lobby';
  private unlocked = false;
  private suspended = false;
  private muted = false;
  private masterVol = 0.8;
  private musicVol = 0.65;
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
      const a = this.createDeck(0);
      const b = this.createDeck(1);
      this.decks = [a, b];
    } catch {
      this.failed = true;
    }
  }

  private createDeck(deckIndex: 0 | 1): BgmDeck {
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
    el.addEventListener('ended', () => {
      if (this.failed || this.suspended || this.activeIdx !== deckIndex) return;
      // On long endurance circuits, smoothly rotate through the racing soundtrack playlist!
      if (this.racingMode) {
        const next = getNextBgmTrackId(this.targetTrack, true);
        this.setTrack(next);
      }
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

  public nextTrack(raceOnly = this.racingMode): BgmTrackId {
    const next = getNextBgmTrackId(this.targetTrack, raceOnly);
    this.setTrack(next);
    return next;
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
    if (this.decks) {
      // Loop in lobby/showroom; auto-advance to next race anthem when a track ends on long circuits
      for (const d of this.decks) {
        d.el.loop = !racing;
      }
    }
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
    if (this.muted || this.suspended || this.masterVol <= 0.0001 || this.musicVol <= 0.0001) return 0;
    // Calibrated for -15 LUFS normalized tracks: crisp showroom presence (~-21 LUFS) and
    // arcade-racer balance (~-20 LUFS, 2-3 dB under roaring engine/nitro) even for legacy 48% saves.
    const sceneScale = this.racingMode ? 1.05 : 0.88;
    return clamp(this.masterVol * Math.pow(this.musicVol, 0.85) * sceneScale, 0, 1);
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

    if (current.trackId === this.targetTrack && current.el.src) {
      current.el.loop = !this.racingMode;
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
    next.el.loop = !this.racingMode;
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

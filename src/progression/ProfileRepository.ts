import { computeSaveChecksum } from '@rgc/game-kit/core';
import type { CloudSaveEnvelope, KeyValueStorageLike, RgcGameSdk, SyncCoordinator } from '@rgc/game-kit/sdk';
import {
  check,
  isFreshEmpty,
  mergeProfiles,
  normalizeProfile,
  project,
  same,
  type Baseline,
  portableKeys, totalMastery, validFavorite,
  type Portable, type NeonApexProfileV2 as Profile,
} from '../core/profile';
import { applyWrites } from '../core/profile/transactions';
import { reconcile } from '../core/profile/wallet';
import { bindRecordsManager, recordsManager, type StorageLike } from '../records/RecordsManager';
import { bindCurrencyManager, currencyManager } from './CurrencyManager';
import { bindMasteryManager, masteryManager } from './MasteryManager';
import { bindCosmeticManager, cosmeticManager } from './CosmeticManager';
import { bindPerformanceManager, performanceManager } from './PerformanceManager';
import { bindBuilds, buildKey } from './SavedBuilds';
import { ALL_CAR_IDS, isValidCarId, type CarId } from './VehicleVisualLoadout';
import { CAR_SHOP_CATALOG_VERSION, getCarPrice, isCarOwnedInShop } from './CarShop';
import {
  computeNewlyEarnedAchievements,
  type AchievementDef,
  type AchievementRunContext,
} from './AchievementManager';
import {
  HUD_CUSTOM_SLOT_IDS,
  normalizeHudLayoutConfig,
  type HudLayoutConfig,
} from '../settings/TouchHudLayout';
import { newWriter, ProfileSlots, type LocalState } from './ProfileSlots';

export let liveProfile: ProfileRepository | undefined;
export const AD_REWARD_CR = 6000;
export const AD_LIMITS = { post_race_bonus: 3, daily_supply: 1 } as const;
export type RewardScene = keyof typeof AD_LIMITS;

// One monotonic ledger writer per local day and placement. Its sequence is the claim index:
// cloud merges take the maximum, never add two devices' copies of the same reward.
function rewardKey(scene: RewardScene) {
  const date = new Date(Date.now());
  const day = date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  return `ad_${day}_${scene === 'daily_supply' ? 'd' : 'r'}`;
}
export type SaveEvent = 'settlement' | 'build' | 'preferences';
export class ProfileRepository implements StorageLike {
  private currentSlots: ProfileSlots;
  get slots() { return this.currentSlots; }
  private state: LocalState;
  private projection: Map<string, string>;
  private draft?: Map<string, string>;
  private readonly pending = new Set<() => void>();
  private sync?: SyncCoordinator<Profile>;
  private generation = 0;
  private readonly edits = new Set<(kind: SaveEvent) => void>();
  onEdit(cb: (kind: SaveEvent) => void) {
    this.edits.add(cb);
    return () => this.edits.delete(cb);
  }
  private readonly restored = new Set<() => void>();
  onRestore(cb: () => void) {
    this.restored.add(cb);
    return () => this.restored.delete(cb);
  }
  private readonly shopListeners = new Set<() => void>();
  onShopChange(cb: () => void) {
    this.shopListeners.add(cb);
    return () => this.shopListeners.delete(cb);
  }
  private readonly achievementListeners = new Set<() => void>();
  onAchievementsChange(cb: () => void) {
    this.achievementListeners.add(cb);
    return () => this.achievementListeners.delete(cb);
  }

  constructor(
    storage: KeyValueStorageLike | null,
    options: { scope?: string; sdk?: RgcGameSdk['storage']; writable?: boolean } = {}
  ) {
    this.currentSlots = new ProfileSlots(storage, options.scope ?? 'guest', options.sdk, options.writable);
    this.state = this.slots.load();
    this.projection = project(this.state.profile);
  }
  get healthy() {
    return this.slots.healthy;
  }
  get version() {
    return this.generation;
  }
  snapshot(): Profile {
    return JSON.parse(JSON.stringify(this.state.profile));
  }
  updatePreferences(patch: Partial<Portable>) {
    if (this.draft) return false;
    const profile = this.snapshot();
    let changed = false;
    for (const key of portableKeys) {
      const value = patch[key], old = profile.prefs[key];
      if (value === undefined || value === old?.value) continue;
      Object.assign(profile.prefs, { [key]: { value, clock: (old?.clock ?? 0) + 1, writer: this.state.writer } });
      changed = true;
    }
    return !changed || this.commit({ ...this.state, profile: normalizeProfile(profile) }, 'preferences');
  }
  updateHudLayout(rawConfig: HudLayoutConfig) {
    if (this.draft) return false;
    const cfg = normalizeHudLayoutConfig(rawConfig);
    const profile = this.snapshot();
    const cur = profile.hudLayouts ?? {};
    let changed = false;
    if (cur.active?.value !== cfg.activeId) {
      cur.active = { value: cfg.activeId, clock: (cur.active?.clock ?? 0) + 1, writer: this.state.writer };
      changed = true;
    }
    for (const slotId of HUD_CUSTOM_SLOT_IDS) {
      const nextSlot = cfg.customSlots[slotId];
      const oldReg = cur.slots?.[slotId];
      if (!nextSlot) {
        if (oldReg && cur.slots) {
          const nextSlots = { ...cur.slots };
          delete nextSlots[slotId];
          cur.slots = Object.keys(nextSlots).length ? nextSlots : undefined;
          changed = true;
        }
        continue;
      }
      if (oldReg && same(oldReg.value, nextSlot)) continue;
      cur.slots = {
        ...(cur.slots ?? {}),
        [slotId]: { value: nextSlot, clock: (oldReg?.clock ?? 0) + 1, writer: this.state.writer },
      };
      changed = true;
    }
    if (!changed) return true;
    profile.hudLayouts = cur;
    return this.commit({ ...this.state, profile: normalizeProfile(profile) }, 'build');
  }
  favoriteRoutes() {
    return Object.entries(this.state.profile.favorites).filter(([, r]) => r.value).map(([id]) => id);
  }
  setFavorite(id: string, value: boolean) {
    if (this.draft || !validFavorite(id)) return false;
    const profile = this.snapshot();
    const old = profile.favorites[id];
    if (old?.value === value) return true;
    profile.favorites[id] = { value, clock: (old?.clock ?? 0) + 1, writer: this.state.writer };
    return this.commit({ ...this.state, profile: normalizeProfile(profile) }, 'preferences');
  }
  getItem(key: string) {
    return this.draft?.get(key) ?? this.projection.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.setMany([{ key, value }]);
  }
  setMany(writes: { key: string; value: string }[]) {
    const changes = this.draft ?? new Map<string, string>();
    for (const { key, value } of writes) {
      check(this.projection.has(key));
      changes.set(key, value);
    }
    if (!this.draft) {
      const profile = applyWrites(this.state.profile, changes, this.state.writer, Date.now());
      const build = ALL_CAR_IDS.some(id => changes.has(buildKey(id)));
      check(this.commit({ ...this.state, profile }, build ? 'build' : 'settlement'), 'storage');
    }
  }
  defer(cb: () => void) {
    if (this.draft) this.pending.add(cb);
    else {
      try {
        cb();
      } catch {
        /* a subscriber cannot undo a committed save */
      }
    }
  }
  bind() {
    liveProfile = this;
    bindRecordsManager(this);
    bindMasteryManager(this);
    bindPerformanceManager(this);
    bindCosmeticManager(this);
    bindCurrencyManager(this);
    bindBuilds(this);
  }
  private refresh(notify: boolean) {
    if (this !== liveProfile) return;
    const managers = [recordsManager, masteryManager, cosmeticManager, currencyManager];
    performanceManager.reload();
    for (const m of managers) m.reload();
    if (notify) {
      for (const m of managers) m.notify();
      for (const callback of this.shopListeners) this.defer(callback);
      for (const callback of this.achievementListeners) this.defer(callback);
      for (const callback of this.restored) this.defer(callback);
    }
  }
  isCarOwned(carId: string): boolean {
    return isCarOwnedInShop(carId, this.state.profile.shop);
  }
  getShopSnapshot(): Profile['shop'] {
    return JSON.parse(JSON.stringify(this.state.profile.shop));
  }
  purchaseCar(
    carId: string
  ): { ok: boolean; reason?: 'invalid' | 'already_owned' | 'insufficient' | 'debt' | 'storage'; cost: number; balance: number } {
    const balance = this.state.profile.wallet.credits;
    if (!isValidCarId(carId)) return { ok: false, reason: 'invalid', cost: 0, balance };
    if (this.isCarOwned(carId)) return { ok: true, reason: 'already_owned', cost: 0, balance };
    const cost = getCarPrice(carId);
    if (this.draft || !this.healthy) return { ok: false, reason: 'storage', cost, balance };
    if (this.state.profile.wallet.debtCr > 0) return { ok: false, reason: 'debt', cost, balance };
    if (balance < cost) return { ok: false, reason: 'insufficient', cost, balance };
    const profile = this.snapshot();
    profile.shop.paidCars[carId] = [CAR_SHOP_CATALOG_VERSION, cost];
    profile.wallet = reconcile(profile.wallet, profile.ownedByCar, profile.shop, profile.achievements);
    const next = { ...this.state, profile: normalizeProfile(profile) };
    if (!this.commit(next, 'settlement')) return { ok: false, reason: 'storage', cost, balance };
    if (this === liveProfile) {
      currencyManager.reload();
      currencyManager.notify();
    }
    for (const cb of this.shopListeners) this.defer(cb);
    return { ok: true, cost, balance: this.state.profile.wallet.credits };
  }
  getUnlockedAchievements(): ReadonlySet<string> {
    return new Set(this.state.profile.achievements?.unlocked ?? []);
  }
  getAchievementsSnapshot(): { unlocked: string[]; unlockedAt: Record<string, number> } {
    const a = this.state.profile.achievements;
    return {
      unlocked: [...(a?.unlocked ?? [])],
      unlockedAt: { ...(a?.unlockedAt ?? {}) },
    };
  }
  evaluateAchievements(ctx?: AchievementRunContext): AchievementDef[] {
    if (this.draft || !this.healthy) return [];
    const newly = computeNewlyEarnedAchievements(this.state.profile, ctx);
    if (!newly.length) return [];
    const profile = this.snapshot();
    const now = Date.now();
    const unlocked = new Set(profile.achievements?.unlocked ?? []);
    const unlockedAt: Record<string, number> = { ...(profile.achievements?.unlockedAt ?? {}) };
    for (const def of newly) {
      unlocked.add(def.id);
      if (unlockedAt[def.id] === undefined) unlockedAt[def.id] = now;
    }
    profile.achievements = { unlocked: [...unlocked].sort(), unlockedAt };
    profile.wallet = reconcile(profile.wallet, profile.ownedByCar, profile.shop, profile.achievements);
    const next = { ...this.state, profile: normalizeProfile(profile) };
    if (!this.commit(next, 'settlement')) return [];
    if (this === liveProfile) {
      currencyManager.reload();
      currencyManager.notify();
    }
    for (const cb of this.achievementListeners) this.defer(cb);
    return newly;
  }
  private commit(next: LocalState, kind: SaveEvent | 'cloud' = 'settlement') {
    const projection = kind === 'preferences' ? this.projection : project(next.profile);
    if (!this.slots.save(next)) return false;
    this.state = next;
    this.projection = projection;
    this.generation++;
    if (kind !== 'cloud') {
      for (const cb of this.edits) this.defer(() => cb(kind));
      this.sync?.markDirty();
    }
    return true;
  }
  adRemaining(scene: RewardScene) {
    return Math.max(0, AD_LIMITS[scene] - (this.state.profile.wallet.earned[rewardKey(scene)]?.[0] ?? 0));
  }
  canRewardRun(runId?: string) {
    return !!runId && this.state.runs.includes(runId) && !this.state.rewardedRuns?.includes(runId);
  }
  grantAdReward(scene: RewardScene, runId?: string) {
    const race = scene === 'post_race_bonus';
    if (this.draft || !this.healthy || (race && !this.canRewardRun(runId))) return false;
    const profile = this.snapshot();
    const key = rewardKey(scene);
    const index = (profile.wallet.earned[key]?.[0] ?? 0) + 1;
    if (index > AD_LIMITS[scene]) return false;
    profile.wallet.earned[key] = [index, index * AD_REWARD_CR];
    profile.wallet = reconcile(profile.wallet, profile.ownedByCar, profile.shop, profile.achievements);
    const next = { ...this.state, profile };
    if (race) next.rewardedRuns = [...(this.state.rewardedRuns ?? []), runId!];
    if (!this.commit(next)) return false;
    if (this === liveProfile) {
      currencyManager.reload();
      currencyManager.notify();
    }
    return true;
  }
  /** Execute synchronous manager operations in isolation. Only flush callbacks after read-back. */
  settle<T>(runId: string, settlement: () => T): T | null {
    if (this.draft || this.state.runs.includes(runId)) return null;
    this.draft = new Map();
    let committed = false;
    try {
      const result = settlement();
      let profile: Profile;
      try {
        profile = applyWrites(this.state.profile, this.draft, this.state.writer, Date.now());
      } catch {
        return null;
      }
      const runs = [...this.state.runs, runId].slice(-64);
      const rewardedRuns = this.state.rewardedRuns?.filter(id => runs.includes(id));
      committed = this.commit({ ...this.state, profile, runs, rewardedRuns });
      return committed ? result : null;
    } finally {
      this.draft = undefined;
      this.refresh(false);
      const callbacks = [...this.pending];
      this.pending.clear();
      if (committed) callbacks.forEach((cb) => this.defer(cb));
    }
  }
  private checkClock(p: Profile) {
    const limit = Date.now() + 86400000;
    for (const map of [p.setups, ...Object.values(p.builds), ...Object.values(p.deleted)]) {
      for (const stamp of Object.values(map)) check(stamp.updatedAtMs <= limit);
    }
    return p;
  }
  preview(remote: Profile, choice?: Baseline) {
    const merged = this.checkClock(mergeProfiles(this.state.profile, remote, choice));
    return { version: this.generation, merged };
  }
  restore(remote: Profile, version: number, choice?: Baseline) {
    if (this.draft || version !== this.generation) return false;
    const { merged } = this.preview(remote, choice);
    if (!this.commit({ ...this.state, writer: newWriter(), profile: merged })) return false;
    this.refresh(true);
    return true;
  }
  /** Keep manager bindings and subscribers alive when the active account changes. */
  switchTo(next: ProfileRepository, claimGuestFor?: string) {
    check(!this.draft && next.healthy, 'storage');
    if (claimGuestFor && !isFreshEmpty(this.state.profile) &&
        (!this.state.claimedBy || this.state.claimedBy === claimGuestFor)) {
      const { merged } = next.preview(this.state.profile);
      // Reserve before copying: a crash can retry the idempotent merge, never give it to a second account.
      if (!this.state.claimedBy) check(this.commit({ ...this.state, claimedBy: claimGuestFor }), 'storage');
      if (!same(merged, next.state.profile)) check(next.commit({ ...next.state, profile: merged }), 'storage');
    }
    this.sync = undefined;
    this.currentSlots = next.slots;
    this.state = next.state;
    this.projection = next.projection;
    this.generation++;
    this.refresh(true);
  }

  createCloudSync(storage: RgcGameSdk['storage'], nativeActive?: () => boolean) {
    const slots = this.slots;
    const options = {
      slot: 'main',
      schemaVersion: 2,
      ...(nativeActive ? { autoUploadCooldownMs: 6000, manualUploadCooldownMs: 6000, pullBeforePush: true } : {}),
      isFreshEmpty,
      readLocal: () => {
        check(this.slots === slots && this.healthy && (!nativeActive || nativeActive()), 'storage');
        const local = this.snapshot();
        check(new TextEncoder().encode(JSON.stringify(local)).length <= 131072, 'size');
        return local;
      },
      scoreProgress: (p: Profile) => ALL_CAR_IDS.reduce((sum, id) => sum + (totalMastery(p, id)?.[0] ?? 0), 0),
      localGeneration: () => this.generation,
      validateRemote: (env: CloudSaveEnvelope<Profile>) => {
        check(env.gameId === 'neon-apex' && env.slot === 'main' && [1, 2].includes(env.schemaVersion));
        check(env.schemaVersion === env.payload.schemaVersion);
        const json = JSON.stringify(env.payload);
        check(new TextEncoder().encode(json).length <= 131072 && env.checksum === computeSaveChecksum(json));
        const payload = this.checkClock(normalizeProfile(env.payload));
        check(new TextEncoder().encode(JSON.stringify(payload)).length <= 131072, 'size');
        return { ...env, schemaVersion: 2, payload };
      },
      merge: mergeProfiles,
      writeLocal: (profile: Profile) => {
        check(this.slots === slots && (!nativeActive || nativeActive()), 'scope');
        check(new TextEncoder().encode(JSON.stringify(profile)).length <= 131072, 'size');
        check(!this.draft && this.commit({ ...this.state, profile: normalizeProfile(profile) }, 'cloud'), 'storage');
        this.refresh(true);
      },
    };
    const coordinator = storage.createCloudSync<Profile>(options);
    // A pre-hook SDK must not silently fall back to winner-takes-all resolution.
    check('supportsMerge' in coordinator && coordinator.supportsMerge, 'upgrade SDK');
    return (this.sync = coordinator);
  }
}

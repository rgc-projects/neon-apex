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
  type NeonApexProfileV1 as Profile,
} from '../core/profile';
import { applyWrites } from '../core/profile/transactions';
import { bindRecordsManager, recordsManager, type StorageLike } from '../records/RecordsManager';
import { bindCurrencyManager, currencyManager } from './CurrencyManager';
import { bindMasteryManager, masteryManager } from './MasteryManager';
import { bindCosmeticManager, cosmeticManager } from './CosmeticManager';
import { bindPerformanceManager, performanceManager } from './PerformanceManager';
import { bindBuilds } from './SavedBuilds';
import { newWriter, ProfileSlots, type LocalState } from './ProfileSlots';

export let liveProfile: ProfileRepository | undefined;
export class ProfileRepository implements StorageLike {
  private currentSlots: ProfileSlots;
  get slots() { return this.currentSlots; }
  private state: LocalState;
  private projection: Map<string, string>;
  private draft?: Map<string, string>;
  private readonly pending = new Set<() => void>();
  private sync?: SyncCoordinator<Profile>;
  private generation = 0;
  private readonly restored = new Set<() => void>();
  onRestore(cb: () => void) {
    this.restored.add(cb);
    return () => this.restored.delete(cb);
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
      check(this.commit({ ...this.state, profile }), 'storage');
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
      for (const callback of this.restored) this.defer(callback);
    }
  }
  private commit(next: LocalState, cloud = false) {
    const projection = project(next.profile);
    if (!this.slots.save(next)) return false;
    this.state = next;
    this.projection = projection;
    this.generation++;
    if (!cloud) this.sync?.markDirty();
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
      committed = this.commit({ ...this.state, profile, runs });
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

  createCloudSync(storage: RgcGameSdk['storage']) {
    const slots = this.slots;
    const options = {
      slot: 'main',
      schemaVersion: 1,
      isFreshEmpty,
      readLocal: () => {
        check(this.slots === slots && this.healthy, 'storage');
        const local = this.snapshot();
        check(new TextEncoder().encode(JSON.stringify(local)).length <= 131072, 'size');
        return local;
      },
      scoreProgress: (p: Profile) => Object.values(p.mastery).reduce((sum, m) => sum + m[0], 0),
      localGeneration: () => this.generation,
      validateRemote: (env: CloudSaveEnvelope<Profile>) => {
        check(env.gameId === 'neon-apex' && env.slot === 'main' && env.schemaVersion === 1);
        const json = JSON.stringify(env.payload);
        check(new TextEncoder().encode(json).length <= 131072 && env.checksum === computeSaveChecksum(json));
        return { ...env, payload: this.checkClock(normalizeProfile(env.payload)) };
      },
      merge: mergeProfiles,
      writeLocal: (profile: Profile) => {
        check(this.slots === slots, 'scope');
        check(new TextEncoder().encode(JSON.stringify(profile)).length <= 131072, 'size');
        check(!this.draft && this.commit({ ...this.state, profile: normalizeProfile(profile) }, true), 'storage');
        this.refresh(true);
      },
    };
    const coordinator = storage.createCloudSync<Profile>(options);
    // A pre-hook SDK must not silently fall back to winner-takes-all resolution.
    check('supportsMerge' in coordinator && coordinator.supportsMerge, 'upgrade SDK');
    return (this.sync = coordinator);
  }
}

import { computeSaveChecksum } from '@rgc/game-kit/core';
import { DualSlotLocalStore, type KeyValueStorageLike, type RgcGameSdk } from '@rgc/game-kit/sdk';
import {
  check,
  migrateLegacyToProfile,
  normalizeProfile,
  writerId,
  importPortable,
  type NeonApexProfileV2,
} from '../core/profile';

export type LocalState = {
  schemaVersion: 1;
  profile: NeonApexProfileV2;
  writer: string;
  runs: string[];
  rewardedRuns?: string[];
  claimedBy?: string;
};
export function newWriter() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
function validate(raw: unknown): LocalState {
  const s = raw as LocalState;
  check(s?.schemaVersion === 1, 'version');
  check(
    Array.isArray(s.runs) &&
      s.runs.length <= 64 &&
      s.runs.every((id) => typeof id === 'string' && id.length <= 256)
  );
  if (s.claimedBy !== undefined) check(/^tap_[a-f0-9]{56}$/.test(s.claimedBy));
  if (s.rewardedRuns) check(Array.isArray(s.rewardedRuns) && s.rewardedRuns.length <= 64 &&
    s.rewardedRuns.every(id => s.runs.includes(id)));
  return { schemaVersion: 1, profile: normalizeProfile(s.profile), writer: writerId(s.writer), runs: s.runs,
    ...(s.rewardedRuns ? { rewardedRuns: s.rewardedRuns } : {}),
    ...(s.claimedBy ? { claimedBy: s.claimedBy } : {}) };
}
const empty = { getItem: () => null };
export class ProfileSlots {
  readonly primary: string;
  readonly backup: string;
  private readonly store: DualSlotLocalStore<LocalState>;
  private readonly staged = new Map<string, string>();
  private expected: string | null = null;
  private blocked = false;
  healthy = false;

  constructor(
    private backend: KeyValueStorageLike | null,
    private scope: string,
    sdk?: RgcGameSdk['storage'],
    private writable = true
  ) {
    check(/^[a-zA-Z0-9_-]{1,64}$/.test(scope) && !scope.endsWith('__bak'));
    // SDK rotation happens in a staging area. Only verified bytes touch real storage.
    const options = {
      storageKey: 'rgc_neon-apex_save:' + scope,
      saveCodePrefix: 'NAP1',
      migrate: validate,
      createDefault: (): LocalState => {
        throw Error('no profile');
      },
      backend: {
        getItem: (k: string) => this.staged.get(k) ?? null,
        setItem: (k: string, v: string) => {
          this.staged.set(k, v);
        },
        removeItem: (k: string) => {
          this.staged.delete(k);
        },
      },
    };
    this.store = sdk ? sdk.createLocalStore(options) : new DualSlotLocalStore(options);
    this.primary = this.store.storageKey;
    this.backup = this.store.backupKey;
  }
  private decode(raw: string | null) {
    if (!raw) return null;
    try {
      const rec = JSON.parse(raw);
      if (!rec.data || computeSaveChecksum(JSON.stringify(rec.data)) !== rec.checksum) return null;
      return {
        state: validate(rec.data),
        upgrade: rec.data.profile.schemaVersion === 1 || (rec.data.profile.wallet?.scaleVersion ?? 1) !== 2,
      };
    } catch (err) {
      if (err instanceof Error && err.message === 'version') this.blocked = true;
      return null;
    }
  }
  load(): LocalState {
    const read = (k: string) => {
      try {
        return this.backend?.getItem(k) ?? null;
      } catch {
        this.blocked = true;
        return null;
      }
    };
    const a = read(this.primary),
      b = read(this.backup);
    this.expected = a;
    const primary = this.decode(a),
      backup = this.decode(b);
    const decoded = primary ?? backup;
    if (decoded) {
      const { state, upgrade } = decoded;
      this.healthy = a === b && !this.blocked && this.writable;
      if (!this.healthy && !this.blocked && this.writable) {
        // Never rotate a corrupt slot over the sole valid copy.
        const key = primary ? this.backup : this.primary;
        const valid = (primary ? a : b)!;
        try {
          this.backend!.setItem(key, valid);
          this.healthy = this.backend!.getItem(key) === valid;
          if (this.healthy) this.expected = valid;
        } catch {
          /* usable in degraded mode */
        }
        if (!primary && !this.healthy) this.blocked = true;
      }
      if (upgrade) {
        if (this.scope === 'guest') importPortable(state.profile, read);
        state.profile = normalizeProfile(state.profile);
        if (this.healthy) this.save(state);
      }
      return state;
    }
    if (a !== null || b !== null) this.blocked = true;
    const writer = newWriter();
    try {
      const source = !this.blocked && this.scope === 'guest' && this.backend ? this.backend : empty;
      const initial: LocalState = { schemaVersion: 1, writer, profile: migrateLegacyToProfile(source), runs: [] };
      if (this.scope === 'guest' && !this.blocked) {
        importPortable(initial.profile, read);
        initial.profile = normalizeProfile(initial.profile);
      }
      this.save(initial);
      return initial;
    } catch {
      this.blocked = true;
      return { schemaVersion: 1, writer, profile: migrateLegacyToProfile(empty), runs: [] };
    }
  }
  save(next: LocalState): boolean {
    const backend = this.backend;
    if (!backend || this.blocked || !this.writable) return false;
    const undo: [string, string | null][] = [];
    try {
      this.staged.clear();
      this.store.save(next);
      const raw = this.staged.get(this.primary);
      check(raw && raw === this.staged.get(this.backup));
      check(backend.getItem(this.primary) === this.expected, 'stale');
      // Primary is the commit point; an interrupted staged write cannot replace a valid primary.
      for (const key of [this.backup, this.primary]) {
        const old = backend.getItem(key);
        backend.setItem(key, raw);
        undo.push([key, old]);
        check(backend.getItem(key) === raw);
      }
      this.expected = raw;
      this.healthy = true;
      return true;
    } catch {
      this.healthy = false;
      for (const [key, old] of undo.reverse()) {
        try {
          if (old === null) backend.removeItem(key);
          else backend.setItem(key, old);
        } catch {
          this.blocked = true;
        }
      }
      return false;
    }
  }
}

import type { TapSdkPlugin } from '@rgc/game-kit/adapter/capacitor';
import type { KeyValueStorageLike, PlayerIdentity, RgcGameSdk } from '@rgc/game-kit/sdk';
import { ProfileRepository, type SaveEvent } from './ProfileRepository';

type Coordinator = ReturnType<ProfileRepository['createCloudSync']>;

async function scopeFor(id: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id));
  return 'tap_' + Array.from(new Uint8Array(hash, 0, 28), b => b.toString(16).padStart(2, '0')).join('');
}

export let tapSession: TapCloudSession | undefined;

export class TapCloudSession {
  private sync?: Coordinator;
  private unsubscribe?: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private accountEpoch = 0;
  private lastPull = -Infinity;
  private deadlines = new Map<SaveEvent, number>();
  private prefsLimit = Infinity;
  private readonly listeners = new Set<() => void>();
  private readonly offPause: () => void;
  private readonly offResume: () => void;
  private busy = false;
  private disposed = false;
  private failed = false;
  private expired = false;
  isConfigured = false;
  player?: PlayerIdentity;

  constructor(
    private sdk: RgcGameSdk,
    private plugin: TapSdkPlugin | undefined,
    private repo: ProfileRepository,
    private storage: KeyValueStorageLike | null,
  ) {
    this.offPause = sdk.platform.onPause(() => void this.flush());
    this.offResume = sdk.platform.onResume(() => void this.resume());
  }

  get isAvailable() { return !!this.plugin && this.sdk.platform.cloudProviderId === 'taptap-cloud'; }
  get snapshot() { return this.sync?.getSnapshot(); }
  get working() { return this.busy; }
  get status() {
    if (this.expired) return 'auth-required';
    if (this.failed) return 'error';
    return this.snapshot?.status ?? 'idle';
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private notify() { for (const listener of [...this.listeners]) listener(); }

  async start() {
    if (!this.isAvailable || !this.repo.healthy || this.disposed || this.player || this.busy) return false;
    const epoch = ++this.accountEpoch;
    const configured = await this.plugin!.isConfigured().catch(() => null);
    if (epoch !== this.accountEpoch || !configured?.configured) return false;
    this.isConfigured = true;
    tapSession = this;
    this.notify();
    return this.connect(false);
  }
  login() { return this.connect(true); }
  private connect(interactive: boolean) {
    if (this.player || this.busy || this.disposed || !this.isConfigured) return Promise.resolve(false);
    const epoch = ++this.accountEpoch;
    const active = () => epoch === this.accountEpoch;
    return this.run(async () => {
      const player = await this.sdk.player.login({ interactive });
      if (!active() || !player.isAuthorized || player.provider !== 'taptap') return false;
      const scope = await scopeFor(player.id);
      if (!active()) return false;
      this.repo.switchTo(new ProfileRepository(this.storage, { scope, sdk: this.sdk.storage }), scope);
      this.player = player;
      this.expired = false;
      this.sync = this.repo.createCloudSync(this.sdk.storage, active);
      const offEdit = this.repo.onEdit(kind => {
        if (!active()) return;
        const now = Date.now();
        if (kind === 'preferences') this.prefsLimit = Math.min(this.prefsLimit, now + 15_000);
        this.deadlines.set(kind, kind === 'preferences' ? Math.min(now + 5000, this.prefsLimit)
          : now + (kind === 'build' ? 1500 : 800));
        this.schedule();
      });
      const offStatus = this.sync.subscribe(() => { if (active()) this.notify(); });
      this.unsubscribe = () => { offEdit(); offStatus(); };
      return this.pull();
    });
  }

  private async run(action: () => Promise<boolean>) {
    if (!this.isConfigured || this.disposed || this.busy) return false;
    const epoch = this.accountEpoch;
    this.busy = true;
    this.failed = false;
    this.notify();
    try {
      const ok = await action();
      if (epoch !== this.accountEpoch) return false;
      if (this.snapshot?.status === 'auth-required') {
        this.expired = true;
        await this.disconnect();
      }
      return ok;
    } catch {
      if (epoch === this.accountEpoch) this.failed = true;
      return false;
    } finally {
      if (epoch === this.accountEpoch) {
        this.busy = false;
        this.schedule();
        this.notify();
      }
    }
  }

  private resetDeadlines() {
    clearTimeout(this.timer);
    this.deadlines.clear();
    this.prefsLimit = Infinity;
  }
  private pull(manual = false) {
    this.resetDeadlines();
    this.lastPull = Date.now();
    return this.sync!.pullAndMerge({ manual });
  }
  async resume() {
    if (!this.sync || Date.now() - Math.max(this.lastPull, this.snapshot!.lastSyncedAtMs) < 30_000) return false;
    return this.run(() => this.pull());
  }
  private schedule() {
    clearTimeout(this.timer);
    const snap = this.snapshot;
    if (this.busy || this.disposed || !snap || !this.player) return;
    const due = this.deadlines.size ? Math.min(...this.deadlines.values()) : 0;
    if (!this.deadlines.size && (this.failed || snap.status === 'error' ||
        (!snap.hasDirtyChanges && snap.status !== 'pending'))) return;
    const epoch = this.accountEpoch;
    this.timer = setTimeout(() => {
      if (epoch === this.accountEpoch) void this.flush();
    }, Math.max(0, Math.max(due, snap.nextAutoSyncAtMs) - Date.now()));
  }
  async flush() {
    const snap = this.snapshot;
    if (!snap || (!snap.hasDirtyChanges && snap.status !== 'pending') || snap.nextAutoSyncAtMs > Date.now()) return false;
    return this.run(() => {
      if (!snap.initialPullCompleted) return this.pull();
      this.resetDeadlines();
      this.lastPull = Date.now(); // native push includes a revision refresh
      return this.sync!.push();
    });
  }
  async syncNow() {
    if (!this.sync || !this.player) return false;
    const snap = this.sync.getSnapshot();
    if (snap.hasDirtyChanges && snap.nextAutoSyncAtMs > Date.now()) return false;
    return this.run(() => this.pull(true));
  }
  logout() {
    if (this.disposed || !this.player) return Promise.resolve(false);
    return this.disconnect();
  }
  private async disconnect() {
    const epoch = ++this.accountEpoch;
    this.busy = true;
    this.resetDeadlines();
    this.unsubscribe?.();
    this.sync = undefined;
    this.player = undefined;
    this.notify();
    try {
      const guest = new ProfileRepository(this.storage, { sdk: this.sdk.storage });
      this.repo.switchTo(guest);
      await this.sdk.player.logout();
      return epoch === this.accountEpoch;
    } catch {
      if (epoch === this.accountEpoch) this.failed = true;
      return false;
    } finally {
      if (epoch === this.accountEpoch) {
        this.busy = false;
        this.notify();
      }
    }
  }
  dispose() {
    this.disposed = true;
    this.accountEpoch++;
    this.resetDeadlines();
    this.offPause();
    this.offResume();
    this.unsubscribe?.();
    this.listeners.clear();
    if (tapSession === this) tapSession = undefined;
  }
}

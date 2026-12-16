import type { TapSdkPlugin } from '@rgc/game-kit/adapter/capacitor';
import type { KeyValueStorageLike, PlayerIdentity, RgcGameSdk } from '@rgc/game-kit/sdk';
import { ProfileRepository } from './ProfileRepository';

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
    this.offResume = sdk.platform.onResume(() => void this.flush());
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
    if (!this.isAvailable || !this.repo.healthy) return false;
    this.isConfigured = (await this.plugin!.isConfigured().catch(() => null))?.configured ?? false;
    if (!this.isConfigured || this.disposed) return false;
    tapSession = this;
    return this.connect(false);
  }
  login() { return this.connect(true); }
  private connect(interactive: boolean) {
    return this.run(async () => {
      if (this.player) return false;
      const player = await this.sdk.player.login({ interactive });
      if (this.disposed || !player.isAuthorized || player.provider !== 'taptap') return false;
      const scope = await scopeFor(player.id);
      if (this.disposed) return false;
      this.repo.switchTo(new ProfileRepository(this.storage, { scope, sdk: this.sdk.storage }), scope);
      this.player = player;
      this.expired = false;
      this.sync = this.repo.createCloudSync(this.sdk.storage);
      this.unsubscribe = this.sync.subscribe(() => {
        this.notify();
        if (!this.busy) this.schedule();
      });
      return this.sync.pullAndMerge();
    });
  }

  private async run(action: () => Promise<boolean>) {
    if (!this.isConfigured || this.disposed || this.busy) return false;
    this.busy = true;
    this.failed = false;
    this.notify();
    try {
      const ok = await action();
      if (this.snapshot?.status === 'auth-required') {
        this.expired = true;
        await this.disconnect();
      }
      return ok;
    } catch {
      this.failed = true;
      return false;
    } finally {
      this.busy = false;
      this.schedule();
      this.notify();
    }
  }

  /** Coalesce writes in one transaction, including checkout and race settlement. */
  private schedule() {
    clearTimeout(this.timer);
    const snap = this.snapshot;
    if (this.disposed || this.failed || !snap || snap.status === 'error' || !this.player) return;
    if (!snap.hasDirtyChanges && snap.status !== 'pending') return;
    const wait = Math.max(0, snap.nextAutoSyncAtMs - Date.now());
    this.timer = setTimeout(() => void this.flush(), wait);
  }
  async flush() {
    const snap = this.snapshot;
    if (!snap || (!snap.hasDirtyChanges && snap.status !== 'pending') || snap.nextAutoSyncAtMs > Date.now()) return false;
    return this.run(() => snap.initialPullCompleted ? this.sync!.push() : this.sync!.pullAndMerge());
  }
  async syncNow() {
    if (!this.sync || !this.player) return false;
    const snap = this.sync.getSnapshot();
    if (snap.hasDirtyChanges && snap.nextAutoSyncAtMs > Date.now()) return false;
    return this.run(() => this.sync!.pullAndMerge());
  }
  logout() {
    return this.run(async () => {
      if (!this.player) return false;
      await this.disconnect();
      return true;
    });
  }
  private async disconnect() {
    const guest = new ProfileRepository(this.storage, { sdk: this.sdk.storage });
    this.repo.switchTo(guest);
    clearTimeout(this.timer);
    this.unsubscribe?.();
    this.sync = undefined;
    this.player = undefined;
    await this.sdk.player.logout();
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    this.offPause();
    this.offResume();
    this.unsubscribe?.();
    this.listeners.clear();
    if (tapSession === this) tapSession = undefined;
  }
}

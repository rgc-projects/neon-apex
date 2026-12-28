/**
 * Deterministic, phase-aligned frame pacer for variable-refresh displays (60/90/119.88/120/144Hz).
 * Fixes the early-release modulo bug where `deltaMs < targetInterval` left `lastRenderAt` unchanged
 * and caused 60 FPS caps to run at ~120 FPS on 120Hz phones/tablets.
 */
export class FramePacer {
  private lastRenderAt: number;
  private readonly toleranceMs: number;

  constructor(initialNow = 0, toleranceMs = 2.0) {
    this.lastRenderAt = initialNow;
    this.toleranceMs = toleranceMs;
  }

  public reset(now: number): void {
    this.lastRenderAt = now;
  }

  /**
   * Returns `true` if a frame should render at timestamp `now` (ms) for the requested `fpsCap` (`0` = uncapped).
   */
  public shouldRender(now: number, fpsCap: number): boolean {
    if (!Number.isFinite(now)) return true;
    if (fpsCap <= 0 || !Number.isFinite(fpsCap)) {
      this.lastRenderAt = now;
      return true;
    }

    const targetInterval = 1000 / fpsCap;
    const deltaMs = now - this.lastRenderAt;

    // Handle monotonic clock rollback or uninitialized anchor cleanly
    if (deltaMs < 0) {
      this.lastRenderAt = now;
      return true;
    }

    if (deltaMs < targetInterval - this.toleranceMs) {
      return false;
    }

    // After a long pause/stall (> 2.5 frames), snap anchor to `now`; otherwise advance by at least 1 full interval
    // so an early-accepted frame (within -2ms tolerance) strictly advances the schedule forward.
    if (deltaMs > targetInterval * 2.5) {
      this.lastRenderAt = now;
    } else {
      const steps = Math.max(1, Math.floor(deltaMs / targetInterval));
      this.lastRenderAt += steps * targetInterval;
    }
    return true;
  }

  public getLastRenderAt(): number {
    return this.lastRenderAt;
  }
}

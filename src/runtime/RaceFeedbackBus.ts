export interface NitroFeedbackHandler {
  onConfirmedNitroStart(isSuper: boolean): void;
}

/**
 * Pre-allocated, zero-GC per-frame feedback confirmation bus.
 * Defers `onNitroStart` side effects (SFX, haptics, camera shake, HUD callout) until
 * `CarPhysics.step()` finishes so same-frame hard-braking cancellation cannot trigger
 * 60-120/sec feedback storms while leaving baseline CarPhysics untouched.
 */
export class RaceFeedbackBus {
  private pendingNitroStart = false;
  private pendingSuperNitro = false;
  private confirmedCount = 0;
  private suppressedCount = 0;

  public reset(): void {
    this.pendingNitroStart = false;
    this.pendingSuperNitro = false;
  }

  public beginFrame(): void {
    this.pendingNitroStart = false;
    this.pendingSuperNitro = false;
  }

  public queueNitroStart(isSuper: boolean): void {
    this.pendingNitroStart = true;
    if (isSuper) this.pendingSuperNitro = true;
  }

  public flush(
    finalNitroActive: boolean,
    finalSuperNitro: boolean,
    handler: NitroFeedbackHandler
  ): boolean {
    if (!this.pendingNitroStart) return false;
    const isSuper = this.pendingSuperNitro || finalSuperNitro;
    this.pendingNitroStart = false;
    this.pendingSuperNitro = false;

    if (!finalNitroActive) {
      this.suppressedCount++;
      return false;
    }

    this.confirmedCount++;
    handler.onConfirmedNitroStart(isSuper);
    return true;
  }

  public getStats(): { confirmed: number; suppressed: number } {
    return { confirmed: this.confirmedCount, suppressed: this.suppressedCount };
  }
}

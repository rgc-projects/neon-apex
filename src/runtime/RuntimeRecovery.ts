export type OptionalSubsystem = 'audio' | 'hud' | 'touch' | 'vfx' | 'scenery';

export type LoopErrorAction = 'continue' | 'safe-pause';

/**
 * Clean 4-state runtime fault isolation & recovery manager:
 * 1. Optional subsystems (audio / hud / touch / vfx / scenery) isolate independently (3 faults each).
 * 2. Core JS loop failures (3 consecutive frames) trigger a recoverable `safe-pause` (normal Pause menu),
 *    NEVER trapping the player behind a fake WebGL Context Lost overlay.
 * 3. True `webglcontextlost` / `webglcontextrestored` uses an explicit `recovering` mutex so
 *    `precompileScene()` runs only AFTER `contextLost` is cleared while the main rAF loop stays gated.
 */
export class RuntimeRecovery {
  public static readonly OPTIONAL_FAULT_LIMIT = 3;
  public static readonly CORE_LOOP_ERROR_LIMIT = 3;

  private readonly optionalFaults: Record<OptionalSubsystem, number> = {
    audio: 0,
    hud: 0,
    touch: 0,
    vfx: 0,
    scenery: 0,
  };

  private consecutiveCoreErrors = 0;
  private totalCoreErrors = 0;
  private contextLost = false;
  private recovering = false;
  private contextLossCount = 0;
  private lastLogAt = 0;

  public get isContextLost(): boolean {
    return this.contextLost;
  }

  public get isRecovering(): boolean {
    return this.recovering;
  }

  public get shouldPauseRenderLoop(): boolean {
    return this.contextLost || this.recovering;
  }

  public get coreErrorStreak(): number {
    return this.consecutiveCoreErrors;
  }

  public get totalCoreErrorCount(): number {
    return this.totalCoreErrors;
  }

  public get totalContextLosses(): number {
    return this.contextLossCount;
  }

  public isSubsystemAllowed(name: OptionalSubsystem): boolean {
    return this.optionalFaults[name] < RuntimeRecovery.OPTIONAL_FAULT_LIMIT;
  }

  public getSubsystemFaultCount(name: OptionalSubsystem): number {
    return this.optionalFaults[name];
  }

  public recordOptionalFault(name: OptionalSubsystem, now: number): { count: number; shouldLog: boolean } {
    this.optionalFaults[name] += 1;
    const shouldLog = now - this.lastLogAt > 2000;
    if (shouldLog) this.lastLogAt = now;
    return { count: this.optionalFaults[name], shouldLog };
  }

  public resetOptionalFaults(): void {
    this.optionalFaults.audio = 0;
    this.optionalFaults.hud = 0;
    this.optionalFaults.touch = 0;
    this.optionalFaults.vfx = 0;
    this.optionalFaults.scenery = 0;
  }

  public onCoreFrameSuccess(): void {
    this.consecutiveCoreErrors = 0;
  }

  public recordCoreLoopError(now: number): { action: LoopErrorAction; streak: number; shouldLog: boolean } {
    this.consecutiveCoreErrors += 1;
    this.totalCoreErrors += 1;
    const shouldLog = now - this.lastLogAt > 2000;
    if (shouldLog) this.lastLogAt = now;
    if (this.consecutiveCoreErrors >= RuntimeRecovery.CORE_LOOP_ERROR_LIMIT) {
      // Reset streak once escalated so clicking "Resume" gives the loop a clean slate.
      const streak = this.consecutiveCoreErrors;
      this.consecutiveCoreErrors = 0;
      return { action: 'safe-pause', streak, shouldLog: true };
    }
    return { action: 'continue', streak: this.consecutiveCoreErrors, shouldLog };
  }

  public onWebGLContextLost(): void {
    this.contextLost = true;
    this.recovering = false;
    this.contextLossCount += 1;
  }

  /**
   * Begins WebGL context restoration: keeps `shouldPauseRenderLoop === true` via `recovering`,
   * while allowing `markContextReadyForPrecompile()` to clear `contextLost` BEFORE `precompileScene()`.
   */
  public beginWebGLRestore(): void {
    this.recovering = true;
  }

  public markContextReadyForPrecompile(): void {
    this.contextLost = false;
  }

  public finishWebGLRestore(): void {
    this.contextLost = false;
    this.recovering = false;
    this.consecutiveCoreErrors = 0;
  }

  public failWebGLRestore(): void {
    this.contextLost = true;
    this.recovering = false;
  }

  public getFaultSummary(): Record<OptionalSubsystem, number> & {
    coreErrors: number;
    contextLosses: number;
  } {
    return {
      ...this.optionalFaults,
      coreErrors: this.totalCoreErrors,
      contextLosses: this.contextLossCount,
    };
  }
}

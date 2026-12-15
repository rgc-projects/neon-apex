import { MedalTier, RaceRouteDef } from '../types';
import { clamp, signedTrackDelta, wrapDistance } from '../utils/math';

export interface CheckpointCrossEvent {
  index: number;       // 0-based checkpoint index
  total: number;
  splitTimeSec: number;
  deltaSec: number | null; // negative = faster than personal best
}

export interface SectorOutcome {
  finished: boolean;
  finishTime: number | null;
  medal: MedalTier;
  licensePassed: boolean;
  checkpointTimes: number[];
}

/**
 * Computes the forward arc length in meters between startT and endT on a closed loop of `totalLength`.
 * Supports seam-wrapping routes where endT < startT (e.g. 0.88 -> 0.24 = 0.36 * totalLength).
 */
export function computeRouteDistance(totalLength: number, startT: number, endT: number): number {
  if (Math.abs(endT - startT) >= 0.999) return totalLength;
  const spanT = endT >= startT ? endT - startT : 1 - startT + endT;
  return Math.max(200, spanT * totalLength);
}

export function computeCheckpointTs(route: RaceRouteDef): number[] {
  if (route.kind !== 'sector' || !route.checkpointFractions || route.checkpointFractions.length === 0) {
    return [];
  }
  const spanT =
    route.endT >= route.startT ? route.endT - route.startT : 1 - route.startT + route.endT;
  return route.checkpointFractions.map((frac) => (route.startT + spanT * frac) % 1);
}

export function evaluateSectorMedal(
  route: RaceRouteDef,
  finishTime: number,
  drifts: number,
  heavyWallHits: number
): { medal: MedalTier; licensePassed: boolean } {
  if (route.mode === 'license' && route.licenseGoals) {
    const g = route.licenseGoals;
    const passed =
      finishTime <= g.targetTimeSec &&
      drifts >= g.minDrifts &&
      heavyWallHits <= g.maxHeavyWallHits;
    if (!passed) return { medal: null, licensePassed: false };
    if (finishTime <= g.targetTimeSec * 0.82 && heavyWallHits === 0) {
      return { medal: 'gold', licensePassed: true };
    }
    if (finishTime <= g.targetTimeSec * 0.92 && heavyWallHits <= 1) {
      return { medal: 'silver', licensePassed: true };
    }
    return { medal: 'bronze', licensePassed: true };
  }

  if (route.targetTimes) {
    if (finishTime <= route.targetTimes.gold) return { medal: 'gold', licensePassed: false };
    if (finishTime <= route.targetTimes.silver) return { medal: 'silver', licensePassed: false };
    if (finishTime <= route.targetTimes.bronze) return { medal: 'bronze', licensePassed: false };
  }
  return { medal: null, licensePassed: false };
}

/**
 * Decoupled progress & anti-cheat state machine for Sector Time Trials and License Challenges.
 * Runs cleanly on top of a closed-loop TrackSpline without slicing geometry:
 * - Tracks true cumulative signed progress from startS (handles 0-seam wrap seamlessly).
 * - Driving backwards subtracts from progress and can NEVER wrap backwards into finish!
 * - Sequential checkpoints MUST all be crossed before the finish gate activates.
 * - Track resets preserve progress continuity without falsely advancing checkpoints.
 */
export class RaceProgressTracker {
  public readonly route: RaceRouteDef;
  public readonly totalTrackLength: number;
  public readonly startS: number;
  public readonly endS: number;
  public readonly targetDistance: number;
  public readonly checkpointDistances: number[];
  public readonly checkpointTs: number[];

  private prevWrappedS: number;
  private cumulativeDistance = 0;
  private maxReachedDistance = 0;
  private nextCheckpointIndex = 0;
  private readonly checkpointTimes: number[] = [];
  private readonly bestCheckpointTimes: number[];
  public finished = false;
  public finishTime: number | null = null;
  public lastDeltaSec: number | null = null;
  public lastDeltaTimer = 0;

  constructor(
    route: RaceRouteDef,
    totalTrackLength: number,
    bestCheckpointTimes: number[] = []
  ) {
    this.route = route;
    this.totalTrackLength = totalTrackLength;
    this.startS = wrapDistance(route.startT * totalTrackLength, totalTrackLength);
    this.endS = wrapDistance(route.endT * totalTrackLength, totalTrackLength);
    this.targetDistance = computeRouteDistance(totalTrackLength, route.startT, route.endT);
    this.checkpointTs = computeCheckpointTs(route);
    this.checkpointDistances = (route.checkpointFractions ?? []).map(
      (f) => clamp(f, 0.05, 0.95) * this.targetDistance
    );
    this.bestCheckpointTimes = bestCheckpointTimes.slice();
    this.prevWrappedS = this.startS;
  }

  public get progressNorm(): number {
    return clamp(this.cumulativeDistance / Math.max(this.targetDistance, 1), 0, 1);
  }

  public get crossedCheckpoints(): number {
    return this.nextCheckpointIndex;
  }

  public get totalCheckpoints(): number {
    return this.checkpointDistances.length;
  }

  public get recordedCheckpointTimes(): number[] {
    return this.checkpointTimes.slice();
  }

  /** Resyncs wrapped reference position after a track reset so resets never cause false jumps */
  public notifyReset(currentWrappedS: number): void {
    this.prevWrappedS = wrapDistance(currentWrappedS, this.totalTrackLength);
  }

  public update(
    currentWrappedS: number,
    raceTime: number,
    dt: number
  ): { checkpointEvent: CheckpointCrossEvent | null; justFinished: boolean } {
    if (this.lastDeltaTimer > 0) {
      this.lastDeltaTimer = Math.max(0, this.lastDeltaTimer - dt);
      if (this.lastDeltaTimer === 0) {
        this.lastDeltaSec = null;
      }
    }

    const wrappedS = wrapDistance(currentWrappedS, this.totalTrackLength);
    if (this.finished) {
      this.prevWrappedS = wrappedS;
      return { checkpointEvent: null, justFinished: false };
    }

    const delta = signedTrackDelta(this.prevWrappedS, wrappedS, this.totalTrackLength);
    this.prevWrappedS = wrappedS;

    // Guard against absurd single-frame teleport jumps (> 250m in one tick)
    if (Math.abs(delta) <= 250) {
      this.cumulativeDistance += delta;
    }

    // Clamp lower bound slightly negative so reversing past start never wraps into finish
    if (this.cumulativeDistance < -120) {
      this.cumulativeDistance = -120;
    }

    if (this.cumulativeDistance > this.maxReachedDistance) {
      this.maxReachedDistance = this.cumulativeDistance;
    }

    // Sequential checkpoint crossings
    let checkpointEvent: CheckpointCrossEvent | null = null;
    while (
      this.nextCheckpointIndex < this.checkpointDistances.length &&
      this.cumulativeDistance >= this.checkpointDistances[this.nextCheckpointIndex]
    ) {
      const idx = this.nextCheckpointIndex;
      const splitTimeSec = raceTime;
      this.checkpointTimes[idx] = splitTimeSec;
      const prevBest = this.bestCheckpointTimes[idx];
      const deltaSec =
        typeof prevBest === 'number' && Number.isFinite(prevBest) && prevBest > 0
          ? splitTimeSec - prevBest
          : null;
      this.lastDeltaSec = deltaSec;
      this.lastDeltaTimer = 3.2;
      checkpointEvent = {
        index: idx,
        total: this.checkpointDistances.length,
        splitTimeSec,
        deltaSec,
      };
      this.nextCheckpointIndex++;
    }

    // Valid finish requires ALL sequential checkpoints crossed AND true forward cumulative progress >= targetDistance
    let justFinished = false;
    if (
      this.nextCheckpointIndex >= this.checkpointDistances.length &&
      this.cumulativeDistance >= this.targetDistance &&
      this.maxReachedDistance >= this.targetDistance
    ) {
      this.finished = true;
      this.finishTime = raceTime;
      justFinished = true;
    }

    return { checkpointEvent, justFinished };
  }
}

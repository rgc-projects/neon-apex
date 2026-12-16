import { AIRacerProfile } from '../config/cars';
import { AIDifficulty } from '../settings/SettingsManager';
import { InputState } from '../types';
import { TrackSpline } from '../track/TrackSpline';
import { clamp, signedTrackDelta } from '../utils/math';
import { RacerPhysics } from '../vehicle/CarPhysics';
import { DIFFICULTY_PROFILES } from './AILoadoutMatcher';

export class AIDriver {
  public readonly profile: AIRacerProfile;
  private laneOffsetTimer = 0;
  private dynamicLaneBias = 0;
  private nitroCooldown = 0;

  constructor(profile: AIRacerProfile) {
    this.profile = profile;
    this.dynamicLaneBias = profile.preferredLine;
  }

  public computeInput(
    dt: number,
    self: RacerPhysics,
    allRacers: RacerPhysics[],
    player: RacerPhysics,
    spline: TrackSpline,
    difficulty: AIDifficulty = 'pro',
    raceElapsedSec = 15
  ): { input: InputState; paceScale: number } {
    this.laneOffsetTimer -= dt;
    this.nitroCooldown = Math.max(0, this.nitroCooldown - dt);

    if (this.laneOffsetTimer <= 0) {
      this.laneOffsetTimer = 2.5 + Math.random() * 3.0;
      this.dynamicLaneBias = this.profile.preferredLine + (Math.random() - 0.5) * 0.35;
    }

    const halfW = spline.halfWidth;
    const fHere = spline.getFrameAtDistance(self.s + 6);
    const fNear = spline.getFrameAtDistance(self.s + 22);
    const fMid = spline.getFrameAtDistance(self.s + 48);
    const fFar = spline.getFrameAtDistance(self.s + 86);

    const avgCurv = (fHere.curvature * 1.1 + fNear.curvature * 1.4 + fMid.curvature * 1.2 + fFar.curvature * 0.6) / 4.3;
    const peakCurv = Math.max(Math.abs(fHere.curvature), Math.abs(fNear.curvature), Math.abs(fMid.curvature));

    // 1. Optimal racing line (hug corner apex on tight 90° & 180° bends, cruise preferred line on straights)
    let targetD = this.dynamicLaneBias * (halfW - 3.6);
    if (Math.abs(avgCurv) > 0.0028) {
      // Curvature > 0 = turning right => apex is +d (right side)
      const apexSign = Math.sign(avgCurv);
      targetD = apexSign * (halfW - 3.6) * clamp(Math.abs(avgCurv) * 115, 0.35, 0.92);
    }

    // 2. Aim for upcoming Boost Pads & Jump Ramps!
    const L = spline.totalLength;
    for (const pad of spline.config.boostPads) {
      const ds = signedTrackDelta(self.s, pad.t * L, L);
      if (ds > 8 && ds < 68 && Math.abs(pad.d - self.d) < 7.5) {
        targetD = pad.d;
        break;
      }
    }
    for (const ramp of spline.config.jumpRamps) {
      const ds = signedTrackDelta(self.s, ramp.tStart * L, L);
      if (ds > -20 && ds < 65) {
        targetD = clamp(targetD, -halfW * ramp.widthRatio * 0.65, halfW * ramp.widthRatio * 0.65);
      }
    }

    // 3. Overtaking & Car Avoidance Steering
    for (const other of allRacers) {
      if (other === self) continue;
      const ds = signedTrackDelta(self.s, other.s, L);
      if (ds > 2 && ds < 34) {
        const latGap = other.d - self.d;
        if (Math.abs(latGap) < 4.2) {
          // Steer cleanly around the car ahead toward the more open side of the track
          const avoidSide = other.d > 0 ? -1 : 1;
          targetD = clamp(other.d + avoidSide * 4.8, -(halfW - 3.0), halfW - 3.0);
        }
      }
    }

    targetD = clamp(targetD, -(halfW - 2.8), halfW - 2.8);

    // 4. Compute desired heading offset to smoothly converge on targetD
    const lookaheadDist = clamp(self.speed * 0.38, 14, 36);
    const desiredYaw = Math.atan2(targetD - self.d, lookaheadDist) + fHere.curvature * 11.5;
    const yawError = desiredYaw - self.yawOffset;

    const steerDeadzone = 0.04;
    const left = yawError < -steerDeadzone;
    const right = yawError > steerDeadzone;

    // 5. Engage real arcade corner-flow drifting on 90° corners & 180° hairpins!
    const sharpCorner = (peakCurv > 0.0068 || Math.abs(avgCurv) > 0.0048) && self.speed > 38;
    const drift = sharpCorner && ((avgCurv > 0 && right) || (avgCurv < 0 && left));

    // With corner-flow drift physics, AI smoothly glides through hairpins without harsh braking
    const needsEntryBrake = false;

    // 6. Fair Nitro deployment across 4 difficulty tiers
    const straightAhead = Math.abs(fNear.curvature) < 0.004 && Math.abs(fMid.curvature) < 0.004 && Math.abs(fFar.curvature) < 0.0045;
    const progressGap = self.totalProgress - player.totalProgress;
    let nitro = false;
    const maxLeadForNitro =
      difficulty === 'rookie' ? 22 : difficulty === 'pro' ? 48 : difficulty === 'expert' ? 72 : 120;
    const nitroThreshold =
      difficulty === 'rookie'
        ? 86
        : difficulty === 'pro'
          ? (this.profile.aggression > 0.7 ? 58 : 78)
          : difficulty === 'expert'
            ? (this.profile.aggression > 0.68 ? 50 : 68)
            : (this.profile.aggression > 0.65 ? 42 : 58);

    if (
      self.inHyperZone &&
      straightAhead &&
      self.speed > 55 &&
      progressGap < maxLeadForNitro + 35 &&
      (difficulty !== 'rookie' || progressGap < 20)
    ) {
      nitro = true;
    } else if (self.isNitroActive && self.nitro > 16 && straightAhead && progressGap < maxLeadForNitro + 20) {
      nitro = true;
    } else if (
      this.nitroCooldown <= 0 &&
      straightAhead &&
      self.speed > 52 &&
      progressGap < maxLeadForNitro &&
      self.nitro >= nitroThreshold
    ) {
      nitro = true;
      const cdBase = difficulty === 'rookie' ? 6.8 : difficulty === 'pro' ? 4.8 : difficulty === 'expert' ? 4.0 : 3.2;
      this.nitroCooldown = cdBase + Math.random() * 2.8;
    }

    // 7. Time-Gap-Based Anti-Slingshot Rubber-Banding (fair on both 3km sprints and 60.7km Isle of Man):
    //    - Disabled during opening 10s start & final 15% of race; ZERO rubber-banding on Apex!
    //    - Catch-up activates smoothly only when 3..10s behind player (never teleports or breaks physics top speed).
    const diffProfile = DIFFICULTY_PROFILES[difficulty] ?? DIFFICULTY_PROFILES.pro;
    let rubberBand = 0;
    const totalRaceMeters = Math.max(1, spline.totalLength * Math.max(1, player.totalLaps));
    const raceFraction = clamp(player.totalProgress / totalRaceMeters, 0, 1);
    const refSpeed = Math.max(45, Math.max(player.speed, self.spec.maxSpeed * 0.68));
    // Positive when AI is behind player; negative when AI is leading player
    const timeBehindPlayer = -progressGap / refSpeed;

    if (!player.finished && raceElapsedSec >= 10 && raceFraction < 0.85) {
      if (timeBehindPlayer >= 3 && diffProfile.maxCatchupBoost > 0) {
        rubberBand = clamp((timeBehindPlayer - 3) / 7, 0, 1) * diffProfile.maxCatchupBoost;
      } else if (timeBehindPlayer <= -1.2 && diffProfile.maxLeadEase > 0) {
        rubberBand = -clamp((-timeBehindPlayer - 1.2) / 5.5, 0, 1) * diffProfile.maxLeadEase;
      }
    }

    // Driving efficiency modulates cornering & line pace cleanly without cheating physics
    const efficiencyOffset = (diffProfile.drivingEfficiency - 0.92) * 0.9;
    const minPace = difficulty === 'rookie' ? 0.74 : difficulty === 'pro' ? 0.84 : difficulty === 'expert' ? 0.90 : 0.94;
    const maxPace = difficulty === 'rookie' ? 0.94 : difficulty === 'pro' ? 1.00 : difficulty === 'expert' ? 1.03 : 1.055;
    let paceScale = clamp(this.profile.skill + efficiencyOffset + rubberBand, minPace, maxPace);

    // 8. Gentle chassis fairness guard only on casual Rookie/Pro when AI out-specs player
    if ((difficulty === 'rookie' || difficulty === 'pro') && self.spec.maxSpeed > player.spec.maxSpeed && progressGap > -25) {
      const classRatio = player.spec.maxSpeed / self.spec.maxSpeed;
      const maxFairSpeedRatio =
        difficulty === 'rookie' ? classRatio * 0.96 : Math.min(1.01, classRatio * 1.015);
      paceScale = Math.min(paceScale, Math.max(minPace, maxFairSpeedRatio));
    }

    return {
      input: {
        throttle: !needsEntryBrake,
        brake: needsEntryBrake,
        left,
        right,
        drift,
        nitro,
      },
      paceScale,
    };
  }
}

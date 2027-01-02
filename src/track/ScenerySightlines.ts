import * as THREE from 'three';
import { forwardT } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';

interface CorridorGuard {
  cx: number;
  cz: number;
  boundSq: number;
  clearLat: number;
  pts: { x: number; z: number }[];
}

interface VistaFan {
  targetX: number;
  targetZ: number;
  corridorHalfW: number;
  maxTargetDist: number;
  eyes: { x: number; z: number }[];
}

interface ExclusionDisk {
  x: number;
  z: number;
  r: number;
}

/**
 * Reusable 3D/2D landmark sightline & corridor protector for v3.7 natural biomes.
 * Ensures newly generated groves, ridge silhouettes, cliffs and regional props never
 * block torii approaches, summit pagodas, lakes, Fuji vistas, or volcanic corridors
 * in either forward or reverse route directions.
 */
export class ScenerySightlines {
  private readonly corridors: CorridorGuard[] = [];
  private readonly fans: VistaFan[] = [];
  private readonly disks: ExclusionDisk[] = [];

  /** Add symmetric bidirectional approach clearance along the spline around each normalized landmark t. */
  public addSplineCorridors(
    spline: TrackSpline,
    landmarkTs: readonly number[],
    clearAlongM: number,
    clearLateralM: number,
    minAlongM = 5
  ): this {
    const trackLen = spline.totalLength;
    const bound = clearAlongM + clearLateralM + 12;
    const boundSq = bound * bound;
    for (const tt of landmarkTs) {
      const center = spline.getFrameAtDistance(forwardT(spline, tt) * trackLen).pos;
      const pts: { x: number; z: number }[] = [];
      for (let si = 0; si < spline.sampleCount; si += 2) {
        const tf = forwardT(spline, si / spline.sampleCount);
        const delta = Math.abs(tt - tf);
        const along = Math.min(delta, 1 - delta) * trackLen;
        if (along > minAlongM && along < clearAlongM) {
          pts.push({ x: spline.samples[si].pos.x, z: spline.samples[si].pos.z });
        }
      }
      this.corridors.push({ cx: center.x, cz: center.z, boundSq, clearLat: clearLateralM, pts });
    }
    return this;
  }

  /** Protect horizontal sightline fan from a road mileage range [tStart, tEnd] toward a landmark (tx, tz). */
  public addVistaFan(
    spline: TrackSpline,
    tStart: number,
    tEnd: number,
    targetX: number,
    targetZ: number,
    corridorHalfW: number,
    maxTargetDist = 2600,
    eyeSteps = 7
  ): this {
    const eyes: { x: number; z: number }[] = [];
    for (let i = 0; i < eyeSteps; i++) {
      const u = eyeSteps <= 1 ? 0.5 : i / (eyeSteps - 1);
      const t = tStart + (tEnd - tStart) * u;
      const p = spline.getFrameAtDistance(forwardT(spline, ((t % 1) + 1) % 1) * spline.totalLength).pos;
      eyes.push({ x: p.x, z: p.z });
    }
    this.fans.push({ targetX, targetZ, corridorHalfW, maxTargetDist, eyes });
    return this;
  }

  /** Exclude placements inside a horizontal disk around a landmark plaza or structure. */
  public addExclusionDisk(x: number, z: number, radius: number): this {
    this.disks.push({ x, z, r: radius });
    return this;
  }

  /** Returns true if an object centered at (x, z) with bounding radius `radius` clears all protected sightlines. */
  public allows(x: number, z: number, radius: number): boolean {
    for (const d of this.disks) {
      const lim = d.r + radius;
      if ((x - d.x) ** 2 + (z - d.z) ** 2 < lim * lim) return false;
    }
    for (const c of this.corridors) {
      const limLat = c.clearLat + radius;
      if ((x - c.cx) ** 2 + (z - c.cz) ** 2 > c.boundSq + radius * radius) continue;
      const limLatSq = limLat * limLat;
      for (const pt of c.pts) {
        if ((x - pt.x) ** 2 + (z - pt.z) ** 2 < limLatSq) return false;
      }
    }
    for (const fan of this.fans) {
      const hw = fan.corridorHalfW + radius;
      const hwSq = hw * hw;
      for (const eye of fan.eyes) {
        const vx = fan.targetX - eye.x;
        const vz = fan.targetZ - eye.z;
        const lenSq = vx * vx + vz * vz;
        if (lenSq < 1) continue;
        const len = Math.sqrt(lenSq);
        const px = x - eye.x;
        const pz = z - eye.z;
        const proj = (px * vx + pz * vz) / len;
        if (proj < 14 || proj > Math.min(len - 18, fan.maxTargetDist)) continue;
        const ux = vx / len, uz = vz / len;
        const perpX = px - ux * proj;
        const perpZ = pz - uz * proj;
        if (perpX * perpX + perpZ * perpZ < hwSq) return false;
      }
    }
    return true;
  }
}

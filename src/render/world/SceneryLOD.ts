import * as THREE from 'three';
import { QualityPreset } from '../../settings/SettingsManager';

export type SceneryLodTier = 'detail' | 'near' | 'mid';

export interface SceneryLodBand {
  object: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  tier: SceneryLodTier;
}

interface PresetRanges {
  detail: number;
  near: number;
  mid: number;
}

const PRESET_LOD_RANGES: Record<QualityPreset, PresetRanges> = {
  low: { detail: 55, near: 90, mid: 220 },
  medium: { detail: 85, near: 135, mid: 360 },
  high: { detail: 115, near: 185, mid: 520 },
  ultra: { detail: 145, near: 235, mid: 680 },
  custom: { detail: 115, near: 185, mid: 520 },
};

/**
 * Hysteresis-stabilized distance LOD controller for newly added detail prop buckets.
 * - Uses 15% hysteresis (show at R, hide at 1.15*R) to eliminate threshold pop-in flicker.
 * - Controls ONLY supplemental detail layers; never shrinks core road, barriers, or hero landmarks.
 * - Zero per-frame heap allocations.
 */
export class SceneryLOD {
  private readonly entries: SceneryLodBand[] = [];
  private detailDist: number;
  private nearDist: number;
  private midDist: number;

  constructor(preset: QualityPreset = 'high') {
    const r = PRESET_LOD_RANGES[preset] ?? PRESET_LOD_RANGES.high;
    this.detailDist = r.detail;
    this.nearDist = r.near;
    this.midDist = r.mid;
  }

  public setPreset(preset: QualityPreset): void {
    const r = PRESET_LOD_RANGES[preset] ?? PRESET_LOD_RANGES.high;
    this.detailDist = r.detail;
    this.nearDist = r.near;
    this.midDist = r.mid;
  }

  public add(object: THREE.Object3D, center: THREE.Vector3, radius: number, tier: SceneryLodTier): void {
    this.entries.push({
      object,
      center: center.clone(),
      radius: Math.max(0, radius),
      tier,
    });
  }

  public addInstancedBuckets(meshes: readonly THREE.InstancedMesh[], tier: SceneryLodTier): void {
    for (const m of meshes) {
      if (!m.boundingSphere) m.computeBoundingSphere();
      const s = m.boundingSphere;
      if (s) {
        this.add(m, s.center, s.radius, tier);
      }
    }
  }

  public update(camPos: THREE.Vector3): void {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const base = e.tier === 'detail' ? this.detailDist : e.tier === 'near' ? this.nearDist : this.midDist;
      const showLimit = base + e.radius;
      const hideLimit = base * 1.15 + e.radius;

      const dx = camPos.x - e.center.x;
      const dy = camPos.y - e.center.y;
      const dz = camPos.z - e.center.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (e.object.visible) {
        if (distSq > hideLimit * hideLimit) {
          e.object.visible = false;
        }
      } else if (distSq <= showLimit * showLimit) {
        e.object.visible = true;
      }
    }
  }

  public getEntryCount(): number {
    return this.entries.length;
  }
}

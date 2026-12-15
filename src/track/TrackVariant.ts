import { BoostPadDef, JumpRampDef, TrackConfig, TrackDirection, TrackZone } from '../types';

function wrapUnit(t: number): number {
  const m = t % 1;
  return m < 0 ? m + 1 : m;
}

/**
 * Pure pre-build track configuration converter.
 * Reverses the circuit BEFORE TrackSpline & TrackBuilder construct geometry, so CarPhysics,
 * AIDriver, corner signage, and HUD all operate in standard forward coordinates with zero
 * scattered `isReverse` branches!
 */
export function createTrackVariant(base: TrackConfig, direction: TrackDirection): TrackConfig {
  if (direction === 'forward') {
    return base;
  }

  // Keep control point 0 anchored at the start/finish line; reverse points [1..N-1].
  // Designer-authored `inwardBankDeg` magnitudes stay intact; TrackSpline automatically derives
  // the flipped inward banking sign from the reversed spline curvature.
  const reversedPoints =
    base.points.length > 1
      ? [
          { ...base.points[0] },
          ...base.points
            .slice(1)
            .reverse()
            .map((p) => ({ ...p })),
        ]
      : base.points.map((p) => ({ ...p }));

  // Reverse boost pads: mirror t around 0 and flip lateral offset d (left <-> right)
  const reversedPads: BoostPadDef[] = base.boostPads
    .map((pad) => ({
      ...pad,
      t: wrapUnit(1 - pad.t),
      d: -pad.d,
    }))
    .filter((pad) => pad.t > 0.02 && pad.t < 0.98)
    .sort((a, b) => a.t - b.t);

  // Reverse tunnel zones: [tStart, tEnd] -> [1 - tEnd, 1 - tStart]
  const reversedTunnels: TrackZone[] = base.tunnelZones
    .map((z) => {
      const a = Math.max(0, Math.min(1, 1 - z.tEnd));
      const b = Math.max(0, Math.min(1, 1 - z.tStart));
      return { tStart: Math.min(a, b), tEnd: Math.max(a, b) };
    })
    .filter((z) => z.tEnd - z.tStart > 0.002)
    .sort((a, b) => a.tStart - b.tStart);

  // Reverse jump ramps: [tStart, tEnd] -> [1 - tEnd, 1 - tStart]
  // Note: TrackSpline elevates smoothly from new tStart -> new tEnd so cars always enter the low toe
  // of the ramp rather than hitting a vertical back wall! Exclude ramps too close to grid or inside tunnels.
  const reversedRamps: JumpRampDef[] = base.jumpRamps
    .map((r) => {
      const a = Math.max(0.03, Math.min(0.95, 1 - r.tEnd));
      const b = Math.max(0.03, Math.min(0.95, 1 - r.tStart));
      return {
        ...r,
        tStart: Math.min(a, b),
        tEnd: Math.max(a, b),
      };
    })
    .filter((r) => {
      if (r.tEnd - r.tStart < 0.002) return false;
      // Never place a reversed jump ramp inside a tunnel zone
      return !reversedTunnels.some((z) => r.tStart < z.tEnd + 0.01 && r.tEnd > z.tStart - 0.01);
    })
    .sort((a, b) => a.tStart - b.tStart);

  // Reverse cone clusters: mirror t and flip track side
  const reversedCones = base.coneClusters
    .map((c) => ({
      t: wrapUnit(1 - c.t),
      side: (c.side === 1 ? -1 : 1) as -1 | 1,
      count: c.count,
    }))
    .filter((c) => c.t > 0.025 && c.t < 0.975)
    .sort((a, b) => a.t - b.t);

  return {
    ...base,
    railLeftColor: base.railRightColor,
    railRightColor: base.railLeftColor,
    points: reversedPoints,
    boostPads: reversedPads,
    jumpRamps: reversedRamps,
    tunnelZones: reversedTunnels,
    coneClusters: reversedCones,
    isReverseVariant: true,
  };
}

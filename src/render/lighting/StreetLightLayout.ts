import * as THREE from 'three';
import type { TrackSpline } from '../../track/TrackSpline';
import type { TrackConfig, TrackTheme } from '../../types';
import { buildTunnelRoadAttribute, evaluateTunnelEnvelopeAtDistance, getTunnelZonesInMeters, TUNNEL_RAIL_OFFSET } from './TunnelLighting';
import { resolveLightingRegime } from './PhotometryResolver';
import { TUNNEL_PHOTOMETRY } from './PhotometrySpec';
import { isDaytimeTrack } from './WorldLighting';

export function getStreetLightStyle(theme: TrackTheme) {
  const enabled = !isDaytimeTrack(theme);
  const sodium = theme === 'akina' || theme === 'mountain';
  const coaster = theme === 'coaster';
  const fjord = theme === 'fjord';
  const dusk = theme === 'bridge' || theme === 'island';
  return {
    enabled,
    dusk,
    // Chromatic-adapted warm-white (touge 0xffe0b2) & champagne-white (dusk 0xfff0d8) preserve clean dark-slate
    // asphalt without ACES dark-orange-to-terracotta shift, while lensColor keeps warm golden fixtures.
    color: sodium ? 0xffe0b2 : dusk ? 0xfff0d8 : 0xcceeff,
    lensColor: sodium || dusk ? 0xffe4ad : 0xeaf6ff,
    intensity: !enabled ? 0 : dusk ? 0.96 : sodium ? 1.12 : 1.04,
    // Balanced against calibrated night/dusk charcoal-slate asphalt albedo (0.0335–0.0345):
    // breathable readable urban roadways (0.24), clean warm mountain touge (0.92), restrained dusk & fjord.
    diffuseIntensity: !enabled ? 0 : coaster ? 0 : sodium ? 0.92 : dusk ? 0.48 : fjord ? 0.36 : 0.24,
    specIntensity: !enabled ? 0 : coaster ? 0.42 : sodium ? 1.52 : dusk ? 1.18 : fjord ? 1.10 : 1.38,
  };
}

export type StreetLightStyle = ReturnType<typeof getStreetLightStyle>;

export interface StreetLightStation {
  sample: number;
  s: number;
  left: THREE.Vector3;
  right: THREE.Vector3;
}

export interface StreetLightLayout {
  style: StreetLightStyle;
  stations: StreetLightStation[];
  dense: boolean;
  spacingSamples: number;
  phaseOffset: number;
  nominalPitchM: number;
  road?: Float32Array;
  overlap?: Float32Array;
  ruralLampEnv?: Float32Array;
  spill?: Uint8Array;
  tunnel?: Float32Array;
  /** O(1) per-sample nearest station indices for Wave B vehicle lighting. */
  stationBefore: Uint16Array;
  stationAfter: Uint16Array;
}

export const TUNNEL_LENS_OFFSET = TUNNEL_RAIL_OFFSET;

const DENSE_URBAN_IDS = new Set(['neo-tokyo', 'monaco-harbor', 'hyperion-bay', 'sub-zero']);

export function isDenseUrbanStreetLightTrack(cfg: TrackConfig, entryMobile = false): boolean {
  return !entryMobile && DENSE_URBAN_IDS.has(cfg.id);
}

/** Strict 4-track whitelist for IES Type III continuous sparse highway illumination (touge, island & fjord). */
export function isRuralLampTrack(cfg: TrackConfig): boolean {
  return (
    (cfg.id === 'akina-touge' && cfg.theme === 'mountain') ||
    (cfg.id === 'super-akina' && cfg.theme === 'akina') ||
    (cfg.id === 'apex-island' && cfg.theme === 'island') ||
    (cfg.id === 'aurora-fjord' && cfg.theme === 'fjord')
  );
}

/** Return CIE 88 tunnel zone spans in meters along the active route direction for every tunnel circuit. */
export function tunnelLightRuns(spline: TrackSpline) {
  return getTunnelZonesInMeters(spline);
}

/** Signed shortest arc delta on a closed loop of length L, in [-L/2, L/2]. */
function signedLoopDelta(s: number, sRef: number, totalLength: number): number {
  let d = s - sRef;
  if (d > totalLength * 0.5) d -= totalLength;
  else if (d < -totalLength * 0.5) d += totalLength;
  return d;
}

/** Check whether the arc interval between `sA` and `sB` crosses any tunnel portal. */
function crossesTunnelPortal(
  sA: number,
  sB: number,
  zones: readonly { start: number; end: number }[],
  totalLength: number
): boolean {
  if (zones.length === 0) return false;
  const ds = signedLoopDelta(sB, sA, totalLength);
  for (const z of zones) {
    for (const portal of [z.start, z.end]) {
      const dp = signedLoopDelta(portal, sA, totalLength);
      if (ds >= 0 ? dp >= -1 && dp <= ds + 1 : dp <= 1 && dp >= ds - 1) return true;
    }
  }
  return false;
}

export function buildStreetLightLayout(spline: TrackSpline, entryMobile = false): StreetLightLayout {
  const { config: cfg, sampleCount: n, samples, halfWidth, totalLength } = spline;
  const style = getStreetLightStyle(cfg.theme);
  const dense = isDenseUrbanStreetLightTrack(cfg, entryMobile);
  const lampInterval = dense ? 15 : 26;
  // Align forward (phase 7) & reverse (phase 8) on 1500-sample dense circuits so world stations correspond.
  const phaseOffset = dense ? (cfg.isReverseVariant ? 8 : 7) : 18;
  const startIdx = dense ? phaseOffset : 18;
  const endIdx = dense ? n - 6 : n - 18;
  const step = totalLength / n;
  const nominalPitchM = lampInterval * step;
  const zones = getTunnelZonesInMeters(spline);
  const regime = resolveLightingRegime(cfg.theme);
  const portalExclusionM = TUNNEL_PHOTOMETRY.portal.streetlightExclusionM;

  const stations: StreetLightStation[] = [];
  for (let i = startIdx; i < endIdx; i += lampInterval) {
    const t = i / n;
    const s = i * step;
    const f = samples[i];
    if (spline.isInTunnel(t) || f.up.y < 0.78) continue;
    // Exclude poles within 18m of any tunnel portal (including wrapped loop seams) so fixtures never clip collars.
    const nearPortal = zones.some(
      (z) =>
        Math.abs(signedLoopDelta(s, z.start, totalLength)) < portalExclusionM ||
        Math.abs(signedLoopDelta(s, z.end, totalLength)) < portalExclusionM
    );
    if (nearPortal) continue;
    const routeT = cfg.isReverseVariant ? 1 - t : t;
    if (cfg.theme === 'manx') {
      const inTown = routeT < 0.052 || (routeT > 0.328 && routeT < 0.402) ||
        (routeT > 0.558 && routeT < 0.590) || routeT > 0.962;
      if (!inTown) continue;
    } else if (cfg.theme === 'nujiang') {
      const inZone = t < 0.048 || (routeT > 0.485 && routeT < 0.545 && (routeT < 0.501 || routeT > 527 / 1000)) || t > 0.955;
      if (!inZone) continue;
    } else if (!style.enabled && t > 0.045 && t < 0.945) continue;

    const center = f.pos.clone().addScaledVector(f.up, 10.85);
    stations.push({
      sample: i,
      s: i * step,
      left: center.clone().addScaledVector(f.right, 3.2 - halfWidth),
      right: center.addScaledVector(f.right, halfWidth - 3.2),
    });
  }

  const active = style.enabled && stations.length > 0;
  const rural = active && !dense && isRuralLampTrack(cfg);
  const spill = active ? new Uint8Array(n + 1) : undefined;
  const road = active ? new Float32Array((n + 1) * 16) : undefined;
  const overlap = active && dense ? new Float32Array((n + 1) * 2) : undefined;
  const ruralLampEnv = rural ? new Float32Array(n + 1) : undefined;
  const stationBefore = new Uint16Array(n);
  const stationAfter = new Uint16Array(n);

  if (stations.length > 0) {
    for (let k = 0; k < stations.length; k++) {
      const a = stations[k];
      const nextK = (k + 1) % stations.length;
      const b = stations[nextK];
      const end = b.sample + (b.sample <= a.sample ? n : 0);
      for (let j = a.sample; j < end; j++) {
        const i = j % n;
        stationBefore[i] = k;
        stationAfter[i] = nextK;
      }
    }
  }

  const ruralGauss = (u: number) => {
    const au = Math.abs(u);
    if (au >= 2.0) return 0;
    return Math.exp(-5.7 * u * u) * (1 - THREE.MathUtils.smoothstep(au, 1.75, 2.0));
  };
  const ruralNorm = 1 + 2 * ruralGauss(1);
  const forwardArc = (fromS: number, toS: number) => {
    const d = (toS - fromS) % totalLength;
    return d < 0 ? d + totalLength : d;
  };

  if (road && spill) {
    for (let k = 0; k < stations.length; k++) {
      const a = stations[k], b = stations[(k + 1) % stations.length];
      const end = b.sample + (b.sample <= a.sample ? n : 0);
      const spanSamples = Math.max(1, end - a.sample);
      const mid = Math.floor((a.sample + end) / 2);
      const spanCrossesTunnel = ruralLampEnv ? crossesTunnelPortal(a.s, b.s, zones, totalLength) : false;
      const prevSt = stations[(k - 1 + stations.length) % stations.length];
      const next2St = stations[(k + 2) % stations.length];
      // Pre-resolve nearest tunnel portals for intervals spanning a tunnel portal
      let portalAfterA = totalLength;
      let portalBeforeB = totalLength;
      if (spanCrossesTunnel) {
        for (const z of zones) {
          for (const portal of [z.start, z.end]) {
            const da = forwardArc(a.s, portal);
            if (da > 0 && da < portalAfterA) portalAfterA = da;
            const db = forwardArc(portal, b.s);
            if (db > 0 && db < portalBeforeB) portalBeforeB = db;
          }
        }
      }
      for (let j = a.sample; j < end; j++) {
        const i = j % n;
        const station = j <= mid ? a : b;
        const ds = (j <= mid ? j - a.sample : j - end) * step;
        const sRow = i * step;
        const tunPresence = zones.length > 0 ? evaluateTunnelEnvelopeAtDistance(sRow, zones, regime).presence : 0;
        const openVis = 1 - tunPresence;
        // Mask both ends of any triangle crossing a switch or portal. Keep
        // the actual head coordinates even at zero weight for adjacent faces.
        const inTunnelRow = cfg.tunnelZones.some(z => (i + 1) / n >= z.tStart && (i - 1) / n <= z.tEnd);
        const blocked = j === mid || j === mid + 1 || inTunnelRow;
        const mask = blocked ? 0 : 1 - THREE.MathUtils.smoothstep(Math.abs(ds), 16, 24);
        const p = i * 16;
        station.left.toArray(road, p);
        road[p + 3] = ds;
        station.right.toArray(road, p + 4);
        road[p + 7] = mask;
        road.copyWithin(p + 8, p, p + 8);

        if (ruralLampEnv) {
          let rEnv = 0;
          if (!inTunnelRow) {
            if (!spanCrossesTunnel) {
              const tSpan = (j - a.sample) / spanSamples;
              const beforeVis = !crossesTunnelPortal(prevSt.s, sRow, zones, totalLength);
              const afterVis = !crossesTunnelPortal(sRow, next2St.s, zones, totalLength);
              rEnv =
                (ruralGauss(tSpan) +
                  ruralGauss(1 - tSpan) +
                  (beforeVis ? ruralGauss(tSpan + 1) : 0) +
                  (afterVis ? ruralGauss(2 - tSpan) : 0)) /
                ruralNorm;
            } else {
              // Keep outdoor rural lamp envelope continuous right up to the tunnel portal;
              // RoadSurfaceMaterial multiplies by tunnelFade = (1 - tunnelP) for a single
              // complementary crossfade with the CIE 88 tunnel LED ramp (no premature double-fade dip).
              const aVis = !crossesTunnelPortal(a.s, sRow, zones, totalLength);
              const bVis = !crossesTunnelPortal(sRow, b.s, zones, totalLength);
              if (aVis && portalAfterA < totalLength) {
                const dA = forwardArc(a.s, sRow);
                const u = Math.sqrt(0.75 / 5.7) * dA / Math.max(1, portalAfterA);
                const prevVis = !crossesTunnelPortal(prevSt.s, sRow, zones, totalLength);
                rEnv = (ruralGauss(u) + (prevVis ? ruralGauss(1 + u) : 0)) / ruralNorm;
              } else if (bVis && portalBeforeB < totalLength) {
                const dB = forwardArc(sRow, b.s);
                const u = Math.sqrt(0.75 / 5.7) * dB / Math.max(1, portalBeforeB);
                const nextVis = !crossesTunnelPortal(sRow, next2St.s, zones, totalLength);
                rEnv = (ruralGauss(u) + (nextVis ? ruralGauss(1 + u) : 0)) / ruralNorm;
              }
            }
          }
          ruralLampEnv[i] = rEnv;
        }

        if (overlap) {
          // Baked smooth 4-station Gaussian overlap envelope E(s) for dense urban routes:
          // eliminates 3.0-3.25 Hz periodic dark seams while respecting tunnel portals.
          let env = 0;
          if (!inTunnelRow) {
            const prevIdx = (k - 1 + stations.length) % stations.length;
            const nextIdx = (k + 1) % stations.length;
            const next2Idx = (k + 2) % stations.length;
            const candidates = [prevIdx, k, nextIdx, next2Idx];
            const seen = new Set<number>();
            for (const cIdx of candidates) {
              if (seen.has(cIdx)) continue;
              seen.add(cIdx);
              const st = stations[cIdx];
              const dM = signedLoopDelta(sRow, st.s, totalLength);
              const u = Math.abs(dM) / nominalPitchM;
              if (u >= 2.0) continue;
              if (crossesTunnelPortal(st.s, sRow, zones, totalLength)) continue;
              const g = Math.exp(-2.0 * u * u) * (1 - THREE.MathUtils.smoothstep(u, 1.75, 2.0));
              env += g;
            }
            env = Math.min(1.12, env / 1.25307);
          }
          overlap[i * 2] = overlap[i * 2 + 1] = env;
          spill[i] = Math.round(255 * Math.min(1, env * 0.92 * openVis));
        } else {
          spill[i] = Math.round(255 * mask * Math.exp(-ds * ds / 144) * openVis);
        }
      }
    }
    road.copyWithin(n * 16, 0, 16);
    spill[n] = spill[0];
    if (overlap) {
      overlap[n * 2] = overlap[0];
      overlap[n * 2 + 1] = overlap[1];
    }
    if (ruralLampEnv) {
      ruralLampEnv[n] = ruralLampEnv[0];
    }
  }

  // Continuous CIE 88 tunnel envelope (illuminationScale, presence) for all tunnel circuits.
  const tunnel = buildTunnelRoadAttribute(spline);
  return {
    style,
    stations,
    dense,
    spacingSamples: lampInterval,
    phaseOffset,
    nominalPitchM,
    road,
    overlap,
    ruralLampEnv,
    spill,
    tunnel,
    stationBefore,
    stationAfter,
  };
}

export function attachRoadLampAttributes(geometry: THREE.BufferGeometry, layout: StreetLightLayout, roadStride = 2) {
  if (layout.ruralLampEnv) {
    const env = layout.ruralLampEnv;
    const expanded = new Float32Array(env.length * roadStride);
    for (let i = 0; i < env.length; i++) {
      expanded.fill(env[i], i * roadStride, (i + 1) * roadStride);
    }
    geometry.setAttribute('ruralLampEnv', new THREE.BufferAttribute(expanded, 1));
  }
  if (roadStride <= 2) {
    if (layout.tunnel) geometry.setAttribute('tunnelLight', new THREE.BufferAttribute(layout.tunnel, 2));
    if (layout.overlap) geometry.setAttribute('lampOverlap', new THREE.BufferAttribute(layout.overlap, 1));
    if (!layout.road) return;
    const buffer = new THREE.InterleavedBuffer(layout.road, 8);
    geometry.setAttribute('lampLeft', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
    geometry.setAttribute('lampRight', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
    return;
  }

  if (layout.tunnel) {
    const rowCount = layout.tunnel.length / 4;
    const expanded = new Float32Array(rowCount * roadStride * 2);
    for (let i = 0; i < rowCount; i++) {
      const a = layout.tunnel[i * 4];
      const b = layout.tunnel[i * 4 + 1];
      const base = i * roadStride * 2;
      for (let j = 0; j < roadStride; j++) {
        expanded[base + j * 2] = a;
        expanded[base + j * 2 + 1] = b;
      }
    }
    geometry.setAttribute('tunnelLight', new THREE.BufferAttribute(expanded, 2));
  }

  if (layout.overlap) {
    const rowCount = layout.overlap.length / 2;
    const expanded = new Float32Array(rowCount * roadStride);
    for (let i = 0; i < rowCount; i++) {
      const v = layout.overlap[i * 2];
      expanded.fill(v, i * roadStride, (i + 1) * roadStride);
    }
    geometry.setAttribute('lampOverlap', new THREE.BufferAttribute(expanded, 1));
  }

  if (!layout.road) return;
  const rowCount = layout.road.length / 16;
  const expanded = new Float32Array(rowCount * roadStride * 8);
  for (let i = 0; i < rowCount; i++) {
    const src = i * 16;
    const dstRow = i * roadStride * 8;
    for (let j = 0; j < roadStride; j++) {
      const dst = dstRow + j * 8;
      for (let k = 0; k < 8; k++) expanded[dst + k] = layout.road[src + k];
    }
  }
  const buffer = new THREE.InterleavedBuffer(expanded, 8);
  geometry.setAttribute('lampLeft', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('lampRight', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
}

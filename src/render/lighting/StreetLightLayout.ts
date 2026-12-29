import * as THREE from 'three';
import type { TrackSpline } from '../../track/TrackSpline';
import type { TrackTheme } from '../../types';
import { isDaytimeTrack } from './WorldLighting';

export function getStreetLightStyle(theme: TrackTheme) {
  const enabled = !isDaytimeTrack(theme);
  const sodium = theme === 'akina' || theme === 'mountain';
  const polar = theme === 'fjord' || theme === 'coaster';
  const dusk = theme === 'bridge' || theme === 'island';
  return {
    enabled,
    color: sodium || dusk ? 0xffc266 : 0xcceeff,
    lensColor: sodium || dusk ? 0xffd28a : 0xe0f2fe,
    intensity: !enabled ? 0 : dusk ? 0.8 : 1,
    diffuseIntensity: !enabled ? 0 : sodium ? 1.15 : dusk ? 0.72 : polar ? 1.64 : 0.95,
    specIntensity: !enabled ? 0 : sodium ? 1.35 : dusk ? 0.95 : polar ? 1.4 : 1.15,
  };
}

export type StreetLightStyle = ReturnType<typeof getStreetLightStyle>;

interface Station {
  sample: number;
  left: THREE.Vector3;
  right: THREE.Vector3;
}

export const TUNNEL_LENS_OFFSET = 5.5;

/** Align identical half-pitch end bays to each portal, also in reverse. */
export function tunnelLightRuns(spline: TrackSpline) {
  if (spline.config.theme !== 'city' && spline.config.theme !== 'tunnel') return [];
  return spline.config.tunnelZones.map(({ tStart, tEnd }) => {
    const start = tStart * spline.totalLength, end = tEnd * spline.totalLength;
    const count = Math.max(1, Math.round((end - start) / 12));
    return { start, end, count, pitch: (end - start) / count };
  });
}

export function buildStreetLightLayout(spline: TrackSpline) {
  const { config: cfg, sampleCount: n, samples, halfWidth } = spline;
  const style = getStreetLightStyle(cfg.theme);
  const stations: Station[] = [];
  const lampInterval = 26;
  for (let i = 18; i < n - 18; i += lampInterval) {
    const t = i / n;
    const f = samples[i];
    if (spline.isInTunnel(t) || f.up.y < 0.78) continue;
    const routeT = cfg.isReverseVariant ? 1 - t : t;
    if (cfg.theme === 'manx') {
      const inTown = routeT < 0.052 || (routeT > 0.328 && routeT < 0.402) ||
        (routeT > 0.558 && routeT < 0.590) || routeT > 0.962;
      if (!inTown) continue;
    } else if (cfg.theme === 'nujiang') {
      const inZone = t < 0.048 || (routeT > 0.485 && routeT < 0.545 && (routeT < 0.501 || routeT > 0.527)) || t > 0.955;
      if (!inZone) continue;
    } else if (!style.enabled && t > 0.045 && t < 0.945) continue;

    const center = f.pos.clone().addScaledVector(f.up, 10.85);
    stations.push({
      sample: i,
      left: center.clone().addScaledVector(f.right, 3.2 - halfWidth),
      right: center.addScaledVector(f.right, halfWidth - 3.2),
    });
  }

  const active = style.enabled && stations.length > 0;
  const spill = active ? new Uint8Array(n + 1) : undefined;
  const road = active ? new Float32Array((n + 1) * 16) : undefined;
  if (road && spill) {
    // Uniform arc sampling lets us sweep consecutive pairs, including the
    // last-to-first interval, in linear time. Each edge gets two vec4s.
    const step = spline.totalLength / n;
    for (let k = 0; k < stations.length; k++) {
      const a = stations[k], b = stations[(k + 1) % stations.length];
      const end = b.sample + (b.sample <= a.sample ? n : 0);
      const mid = Math.floor((a.sample + end) / 2);
      for (let j = a.sample; j < end; j++) {
        const i = j % n;
        const station = j <= mid ? a : b;
        const ds = (j <= mid ? j - a.sample : j - end) * step;
        // Mask both ends of any triangle crossing a switch or portal. Keep
        // the actual head coordinates even at zero weight for adjacent faces.
        const blocked = j === mid || j === mid + 1 ||
          cfg.tunnelZones.some(z => (i + 1) / n >= z.tStart && (i - 1) / n <= z.tEnd);
        const mask = blocked ? 0 : 1 - THREE.MathUtils.smoothstep(Math.abs(ds), 16, 24);
        const p = i * 16;
        station.left.toArray(road, p);
        road[p + 3] = ds;
        station.right.toArray(road, p + 4);
        road[p + 7] = mask;
        road.copyWithin(p + 8, p, p + 8);
        spill[i] = Math.round(255 * mask * Math.exp(-ds * ds / 144));
      }
    }
    road.copyWithin(n * 16, 0, 16);
    spill[n] = spill[0];
  }
  // Continuous fixture coordinates avoid interpolation across a wrapped phase.
  // The apron picks up light from the first and last bay just outside the vault.
  const runs = tunnelLightRuns(spline);
  const tunnel = runs.length ? new Float32Array((n + 1) * 4) : undefined;
  if (tunnel) {
    const step = spline.totalLength / n;
    for (const { start, end, pitch } of runs) {
      for (let i = Math.max(0, Math.floor((start - 9) / step)); i <= Math.min(n, Math.ceil((end + 9) / step)); i++) {
        const s = i * step;
        const fade = THREE.MathUtils.smoothstep(Math.min(s - start, end - s), -8, 12);
        const phase = (s - start) / pitch;
        tunnel[4 * i] = tunnel[4 * i + 2] = phase;
        tunnel[4 * i + 1] = tunnel[4 * i + 3] = fade;
      }
    }
  }
  return { style, stations, road, spill, tunnel };
}

export function attachRoadLampAttributes(geometry: THREE.BufferGeometry, layout: ReturnType<typeof buildStreetLightLayout>) {
  if (layout.tunnel) geometry.setAttribute('tunnelLight', new THREE.BufferAttribute(layout.tunnel, 2));
  if (!layout.road) return;
  const buffer = new THREE.InterleavedBuffer(layout.road, 8);
  geometry.setAttribute('lampLeft', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('lampRight', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
}

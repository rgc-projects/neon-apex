import * as THREE from 'three';
import type { TrackSpline } from '../../track/TrackSpline';
import type { TrackTheme } from '../../types';
import { isDaytimeTrack } from './WorldLighting';

export function getStreetLightStyle(theme: TrackTheme) {
  const enabled = !isDaytimeTrack(theme);
  const sodium = theme === 'akina' || theme === 'mountain';
  const dusk = theme === 'bridge' || theme === 'island';
  const brightSky = theme === 'fjord' || theme === 'coaster';
  return {
    enabled,
    color: sodium || dusk ? 0xffc266 : 0xcceeff,
    lensColor: sodium || dusk ? 0xffd28a : 0xe0f2fe,
    intensity: !enabled ? 0 : dusk || brightSky ? 0.8 : 1,
    diffuseIntensity: !enabled ? 0 : sodium ? 1.15 : dusk ? 0.72 : 0.95,
    specIntensity: !enabled ? 0 : sodium ? 1.35 : dusk ? 0.95 : brightSky ? 0.8 : 1.15,
  };
}

export type StreetLightStyle = ReturnType<typeof getStreetLightStyle>;

interface Station {
  sample: number;
  left: THREE.Vector3;
  right: THREE.Vector3;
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
  return { style, stations, road, spill };
}

export function attachRoadLampAttributes(geometry: THREE.BufferGeometry, layout: ReturnType<typeof buildStreetLightLayout>) {
  if (!layout.road) return;
  const buffer = new THREE.InterleavedBuffer(layout.road, 8);
  geometry.setAttribute('lampLeft', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('lampRight', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
}

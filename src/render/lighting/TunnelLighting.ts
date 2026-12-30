import * as THREE from 'three';
import type { TrackSpline } from '../../track/TrackSpline';
import type { TrackTheme } from '../../types';
import { createConcreteTexture } from '../../utils/textures';
import { resolveLightingRegime } from './PhotometryResolver';
import { logLuminanceMix, PHOTOMETRY_GLSL, quinticSmoothstep, scaleColorToLuminance } from './PhotometryShader';
import { TUNNEL_PHOTOMETRY, type LightingRegime } from './PhotometrySpec';

export const TUNNEL_RAIL_OFFSET = TUNNEL_PHOTOMETRY.railOffsetM;

export interface TunnelZoneMetrics {
  readonly index: number;
  readonly tStart: number;
  readonly tEnd: number;
  readonly start: number;
  readonly end: number;
  readonly length: number;
  readonly approachM: number;
  readonly thresholdM: number;
  readonly transitionM: number;
  readonly exitM: number;
}

export interface TunnelEnvelopeSample {
  /** Smooth 0..1 tunnel lighting presence (0 outside approach, 1 inside vault). */
  readonly presence: number;
  /** Smooth CIE 88 spatial adaptation luminance scale (1.0 in steady interior). */
  readonly illuminationScale: number;
  /** Smooth 0..1 daytime headlight beam visibility factor across portals. */
  readonly headlightFactor: number;
}

export interface ContinuousTunnelLightOptions {
  readonly includeHousing?: boolean;
  readonly railOffset?: number;
  readonly lensY?: number;
  readonly namePrefix?: string;
}

/**
 * Compute CIE 88 portal zone lengths in meters along the active route direction.
 * Short tunnels scale threshold/transition/exit proportionally to keep >=20% steady interior.
 */
export function getTunnelZonesInMeters(spline: TrackSpline): TunnelZoneMetrics[] {
  const { approachM, thresholdM, transitionM, exitM, minInteriorFraction } = TUNNEL_PHOTOMETRY.portal;
  return spline.config.tunnelZones.map(({ tStart, tEnd }, index) => {
    const start = tStart * spline.totalLength;
    const end = tEnd * spline.totalLength;
    const length = Math.max(1, end - start);
    const maxAdapting = length * (1 - minInteriorFraction);
    const requested = thresholdM + transitionM + exitM;
    const scale = requested > maxAdapting ? maxAdapting / requested : 1;
    return {
      index,
      tStart,
      tEnd,
      start,
      end,
      length,
      approachM: Math.min(approachM, length * 0.45),
      thresholdM: thresholdM * scale,
      transitionM: transitionM * scale,
      exitM: exitM * scale,
    };
  });
}

/**
 * Evaluate smooth, discontinuity-free CIE 88 tunnel lighting envelope at arc distance `s`.
 * Uses C2 quintic smoothstep in logarithmic luminance space; never pumps global exposure.
 */
export function evaluateTunnelEnvelopeAtDistance(
  s: number,
  zones: readonly TunnelZoneMetrics[],
  regime: LightingRegime
): TunnelEnvelopeSample {
  if (zones.length === 0) {
    return { presence: 0, illuminationScale: 1, headlightFactor: 0 };
  }
  const thresholdBoost = TUNNEL_PHOTOMETRY.thresholdBoostByRegime[regime];
  const exitBoost = TUNNEL_PHOTOMETRY.exitBoostByRegime[regime];

  let bestPresence = 0;
  let bestScale = 1;
  let bestHeadlight = 0;

  for (const z of zones) {
    const distFromStart = s - z.start;
    const distToEnd = z.end - s;
    const edgeMargin = Math.max(z.approachM, 12);
    if (s < z.start - edgeMargin || s > z.end + edgeMargin) continue;

    // Smooth quintic presence ramp across entrance & exit aprons (zero step at portal)
    const enterPresence = quinticSmoothstep(-z.approachM * 0.45, 10, distFromStart);
    const exitPresence = quinticSmoothstep(-z.approachM * 0.45, 10, distToEnd);
    const presence = Math.min(enterPresence, exitPresence);

    // Daytime headlight beams ramp cleanly over the approach distance before entry
    const enterBeam = quinticSmoothstep(-z.approachM, 0, distFromStart);
    const exitBeam = quinticSmoothstep(-z.approachM, 0, distToEnd);
    const headlightFactor = Math.min(enterBeam, exitBeam);

    // CIE 88 spatial adaptation curve in log-luminance space:
    // Approach (1 -> thresholdBoost) -> Threshold -> Transition (-> 1.0) -> Steady interior -> Exit (-> exitBoost -> 1.0)
    let scale = 1;
    if (thresholdBoost > 1.0001 || exitBoost > 1.0001) {
      if (distFromStart < 0) {
        const u = Math.max(0, Math.min(1, (distFromStart + z.approachM) / Math.max(z.approachM, 1e-4)));
        scale = logLuminanceMix(1, thresholdBoost, u);
      } else if (distFromStart <= z.thresholdM) {
        scale = thresholdBoost;
      } else if (distFromStart < z.thresholdM + z.transitionM) {
        const u = (distFromStart - z.thresholdM) / Math.max(z.transitionM, 1e-4);
        scale = logLuminanceMix(thresholdBoost, 1, u);
      } else if (distToEnd < z.exitM && distToEnd >= 0) {
        const u = 1 - distToEnd / Math.max(z.exitM, 1e-4);
        scale = logLuminanceMix(1, exitBoost, u);
      } else if (distToEnd < 0) {
        const u = Math.max(0, Math.min(1, -distToEnd / Math.max(z.approachM, 1e-4)));
        scale = logLuminanceMix(exitBoost, 1, u);
      }
    }

    if (presence > bestPresence) {
      bestPresence = presence;
    }
    if (Math.abs(scale - 1) > Math.abs(bestScale - 1)) {
      bestScale = scale;
    }
    if (headlightFactor > bestHeadlight) {
      bestHeadlight = headlightFactor;
    }
  }

  return {
    presence: bestPresence,
    illuminationScale: bestScale,
    headlightFactor: bestHeadlight,
  };
}

/** Convenience wrapper for runtime car headlight adaptation along the spline. */
export function evaluateTunnelHeadlightFactor(spline: TrackSpline, t: number): number {
  const zones = getTunnelZonesInMeters(spline);
  if (zones.length === 0) return 0;
  const s = (((t % 1) + 1) % 1) * spline.totalLength;
  return evaluateTunnelEnvelopeAtDistance(s, zones, resolveLightingRegime(spline.config.theme)).headlightFactor;
}

/**
 * Analytical continuous transverse road irradiance inside a tunnel.
 * Contains ZERO longitudinal phase terms so interior ripple R = Ymax/Ymin = 1.000 (< 1.15).
 */
export function evaluateTunnelRoadIrradiance(
  lateralM: number,
  presence: number,
  illuminationScale: number,
  halfWidth: number
): { overhead: number; amberEdge: number; total: number } {
  const c = TUNNEL_PHOTOMETRY.roadTransverse;
  const absLat = Math.abs(lateralM);
  const across = absLat - TUNNEL_RAIL_OFFSET;
  const pool = Math.exp(-c.lateralFalloff * across * across);
  const overhead = presence * illuminationScale * (c.baseIrradiance + c.railIrradiance * pool);
  const amberEdge = presence * c.amberEdgeGain * Math.exp(-c.amberEdgeFalloff * Math.max(0, halfWidth - absLat));
  return { overhead, amberEdge, total: overhead + amberEdge };
}

/** Build per-vertex tunnel road attribute `vec2(illuminationScale, presence)` for ALL tunnel tracks. */
export function buildTunnelRoadAttribute(spline: TrackSpline): Float32Array | undefined {
  const zones = getTunnelZonesInMeters(spline);
  if (zones.length === 0) return undefined;
  const n = spline.sampleCount;
  const step = spline.totalLength / n;
  const regime = resolveLightingRegime(spline.config.theme);
  const attr = new Float32Array((n + 1) * 4);
  for (let i = 0; i <= n; i++) {
    const s = i === n ? spline.totalLength : i * step;
    const env = evaluateTunnelEnvelopeAtDistance(s, zones, regime);
    attr[4 * i] = attr[4 * i + 2] = env.illuminationScale;
    attr[4 * i + 1] = attr[4 * i + 3] = env.presence;
  }
  return attr;
}

export function getTunnelDiffuserColor(theme: TrackTheme): THREE.Color {
  const urban = theme === 'city' || theme === 'tunnel';
  const hex = urban ? 0xedf4ff : 0xfff3de;
  const targetY = urban ? TUNNEL_PHOTOMETRY.urbanLedTargetY : TUNNEL_PHOTOMETRY.mountainLedTargetY;
  return scaleColorToLuminance(hex, targetY);
}

export function getTunnelAmberStripColor(): THREE.Color {
  return scaleColorToLuminance(0xff741a, TUNNEL_PHOTOMETRY.amberStripTargetY);
}

/**
 * Sweep twin unbroken recessed linear LED diffuser rails (merged into 1 opaque mesh)
 * plus optional recessed metal trough housings along every tunnel zone on the circuit.
 * Eliminates all discrete fixture gaps, additive halo cards, and 2.5–15 Hz strobe sources.
 */
export function buildContinuousTunnelLighting(
  spline: TrackSpline,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  options: ContinuousTunnelLightOptions = {}
): { rails: THREE.Mesh; housings: THREE.Mesh | null } | null {
  const zones = getTunnelZonesInMeters(spline);
  if (zones.length === 0) return null;

  const railOffset = options.railOffset ?? TUNNEL_RAIL_OFFSET;
  const radius = spline.halfWidth + 2.4;
  const lensY = options.lensY ?? Math.sqrt(Math.max(1, radius * radius - railOffset * railOffset)) * 0.72 - 0.16;
  const includeHousing = options.includeHousing ?? false;
  const regime = resolveLightingRegime(spline.config.theme);
  const baseDiffuser = getTunnelDiffuserColor(spline.config.theme);

  const railPos: number[] = [];
  const railCol: number[] = [];
  const railUv: number[] = [];
  const railIdx: number[] = [];

  const housePos: number[] = [];
  const houseNorm: number[] = [];
  const houseIdx: number[] = [];

  const halfDiffW = 0.18;
  const houseHalfW = 0.27;
  const houseDepth = 0.12;
  const v = new THREE.Vector3();

  for (const zone of zones) {
    const ringCount = Math.max(8, Math.ceil(zone.length / 4.0));
    const stepM = zone.length / ringCount;

    for (const sign of [-1, 1] as const) {
      // Tilt diffuser slightly inward (~16 deg) toward road centerline so driver sees a sleek continuous ribbon
      const tilt = -sign * 0.28;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      const railBase = railPos.length / 3;
      const houseBase = housePos.length / 3;

      for (let r = 0; r <= ringCount; r++) {
        const localS = r * stepM;
        const distS = zone.start + localS;
        const frame = spline.getFrameAtDistance(distS);
        const { right, up } = frame;

        // Smoothly taper diffuser luminance at the exact 2.5m portal ends so rails never pop abruptly
        const endFade = Math.min(
          quinticSmoothstep(0, 2.5, localS),
          quinticSmoothstep(0, 2.5, zone.length - localS)
        );
        const env = evaluateTunnelEnvelopeAtDistance(distS, [zone], regime);
        // Keep interior LED brightness strictly within TUNNEL_PHOTOMETRY.ledDiffuserY
        const scale = (0.28 + 0.72 * endFade) * Math.min(1.22, 1 + (env.illuminationScale - 1) * 0.5);

        const cx = sign * railOffset;
        const cy = lensY;

        for (const edge of [-1, 1] as const) {
          const lx = edge * halfDiffW;
          const rx = cx + lx * cosT;
          const ry = cy + lx * sinT;
          v.copy(frame.pos).addScaledVector(right, rx).addScaledVector(up, ry);
          railPos.push(v.x, v.y, v.z);
          railCol.push(baseDiffuser.r * scale, baseDiffuser.g * scale, baseDiffuser.b * scale);
          railUv.push(edge < 0 ? 0 : 1, localS);
        }

        if (r > 0) {
          const cur = railBase + r * 2;
          const prev = cur - 2;
          // Downward-facing continuous quad (DoubleSide on material guarantees visibility in both directions)
          railIdx.push(prev, prev + 1, cur, cur, prev + 1, cur + 1);
        }

        if (includeHousing) {
          // 4-point recessed trough outside the luminous aperture (brackets never cross the light face)
          const profile: readonly [number, number, number, number][] = [
            [-houseHalfW, -0.02, -1, 0],
            [-houseHalfW, houseDepth, 0, 1],
            [houseHalfW, houseDepth, 0, 1],
            [houseHalfW, -0.02, 1, 0],
          ];
          for (const [px, py, nx, ny] of profile) {
            const rx = cx + px * cosT - py * sinT;
            const ry = cy + px * sinT + py * cosT;
            v.copy(frame.pos).addScaledVector(right, rx).addScaledVector(up, ry);
            housePos.push(v.x, v.y, v.z);
            houseNorm.push(
              right.x * nx + up.x * ny,
              right.y * nx + up.y * ny,
              right.z * nx + up.z * ny
            );
          }
          if (r > 0) {
            const cur = houseBase + r * 4;
            const prev = cur - 4;
            for (let k = 0; k < 3; k++) {
              houseIdx.push(prev + k, prev + k + 1, cur + k, cur + k, prev + k + 1, cur + k + 1);
            }
          }
        }
      }
    }
  }

  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
  railGeo.setAttribute('color', new THREE.Float32BufferAttribute(railCol, 3));
  railGeo.setAttribute('uv', new THREE.Float32BufferAttribute(railUv, 2));
  railGeo.setIndex(railIdx);
  // Transverse diffuser feathering + recessed aluminum bezel edges (zero longitudinal ripple)
  const railMat = new THREE.ShaderMaterial({
    uniforms: {
      uRailLimit: { value: new THREE.Vector2(TUNNEL_PHOTOMETRY.ledDiffuserY[0], TUNNEL_PHOTOMETRY.ledDiffuserY[1]) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vCol;
      varying vec2 vUv;
      void main() {
        vCol = color;
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${PHOTOMETRY_GLSL}
      uniform vec2 uRailLimit;
      varying vec3 vCol;
      varying vec2 vUv;
      void main() {
        float x = abs(vUv.x * 2.0 - 1.0);
        // Dark metallic recessed aluminum bezel along outer 11% edges; soft feathered diffuser across aperture
        float bezel = smoothstep(0.84, 0.92, x);
        float profile = (1.0 - 0.24 * smoothstep(0.55, 0.88, x)) / 0.9496;
        vec3 lit = limitLuminance(vCol * profile, uRailLimit.x * 1.15, uRailLimit.y);
        vec3 finalRgb = mix(lit, vec3(0.06, 0.08, 0.11), bezel);
        gl_FragColor = vec4(finalRgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  railMat.userData.preserveShader = true;
  const rails = new THREE.Mesh(railGeo, railMat);
  rails.name = (options.namePrefix ?? 'tunnel') + '_led_rails';
  group.add(rails);
  resources.push(railGeo, railMat);

  let housings: THREE.Mesh | null = null;
  if (includeHousing && housePos.length > 0) {
    const houseGeo = new THREE.BufferGeometry();
    houseGeo.setAttribute('position', new THREE.Float32BufferAttribute(housePos, 3));
    houseGeo.setAttribute('normal', new THREE.Float32BufferAttribute(houseNorm, 3));
    houseGeo.setIndex(houseIdx);
    const houseMat = new THREE.MeshStandardMaterial({
      color: 0x1e2633,
      roughness: 0.62,
      metalness: 0.45,
      side: THREE.DoubleSide,
    });
    housings = new THREE.Mesh(houseGeo, houseMat);
    housings.name = (options.namePrefix ?? 'tunnel') + '_rail_housings';
    group.add(housings);
    resources.push(houseGeo, houseMat);
  }

  return { rails, housings };
}

/**
 * Sweep a continuous arched concrete highway tunnel vault + continuous recessed LED rails
 * for non-urban mountain/canyon/island circuits (eliminating segmented box gaps and 13.2 Hz strobe).
 */
export function buildContinuousConcreteTunnel(
  spline: TrackSpline,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): void {
  const zones = getTunnelZonesInMeters(spline);
  if (zones.length === 0) return;

  const radius = spline.halfWidth + 2.4;
  const outerR = radius + 1.65;
  const height = radius * 0.72;
  const outerH = outerR * 0.72;
  const segs = 22;

  const innerProfile: [number, number, number][] = [];
  for (let s = 0; s <= segs; s++) {
    const a = -0.04 + (s / segs) * (Math.PI + 0.08);
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * height;
    const nearRail = Math.exp(-0.28 * (Math.abs(x) - TUNNEL_RAIL_OFFSET) ** 2);
    // Steady cross-sectional illumination with subtle highlight near continuous LED rails (zero longitudinal ripple)
    const shade = 0.56 + 0.52 * nearRail;
    innerProfile.push([x, y, shade]);
  }
  const outerProfile: [number, number][] = [];
  for (let s = 0; s <= segs; s += 2) {
    const a = -0.04 + (s / segs) * (Math.PI + 0.08);
    outerProfile.push([Math.cos(a) * outerR, Math.sin(a) * outerH]);
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const fans: THREE.Matrix4[] = [];
  const ringStride = innerProfile.length + outerProfile.length;
  const regime = resolveLightingRegime(spline.config.theme);
  const isDaylightTunnel = regime === 'DAYLIGHT';
  const pos = new THREE.Vector3();

  for (const zone of zones) {
    // Use denser ring sampling on daylight tunnels so the 15m portal daylight wash is silky smooth
    const targetStep = isDaylightTunnel ? 3.2 : 4.5;
    const ringCount = Math.max(10, Math.ceil(zone.length / targetStep));
    const stepM = zone.length / ringCount;

    for (let r = 0; r <= ringCount; r++) {
      const localS = r * stepM;
      const frame = spline.getFrameAtDistance(zone.start + localS);
      const { right, up, tangent } = frame;
      const base = positions.length / 3;
      const portalDist = Math.min(localS, zone.length - localS);
      const daylightWash = isDaylightTunnel ? 1 - quinticSmoothstep(0, 15, portalDist) : 0;
      const washR = 1 + 0.42 * daylightWash;
      const washG = 1 + 0.39 * daylightWash;
      const washB = 1 + 0.33 * daylightWash;

      for (let j = 0; j < innerProfile.length; j++) {
        const [x, y, shade] = innerProfile[j];
        pos.copy(frame.pos).addScaledVector(right, x).addScaledVector(up, y);
        positions.push(pos.x, pos.y, pos.z);
        const vGrime = 0.06 + 0.86 * (1 - Math.max(0, Math.min(1, y / height)));
        uvs.push(localS / 18, vGrime);
        colors.push(shade * 0.92 * washR, shade * 0.94 * washG, shade * 0.97 * washB);
        if (r > 0 && j > 0) {
          const k = base + j;
          indices.push(k - 1, k, k - ringStride - 1, k - ringStride - 1, k, k - ringStride);
        }
      }
      for (let j = 0; j < outerProfile.length; j++) {
        const [x, y] = outerProfile[j];
        pos.copy(frame.pos).addScaledVector(right, x).addScaledVector(up, y);
        positions.push(pos.x, pos.y, pos.z);
        uvs.push(j / outerProfile.length, localS / 12);
        colors.push(0.26, 0.28, 0.31);
        if (r > 0 && j > 0) {
          const k = base + innerProfile.length + j;
          indices.push(k - 1, k - ringStride - 1, k, k, k - ringStride - 1, k - ringStride);
        }
      }

      // Portal end caps joining inner and outer shells
      if (r === 0 || r === ringCount) {
        const outerBase = base + innerProfile.length;
        for (let j = 0; j < outerProfile.length - 1; j++) {
          const i0 = base + j * 2;
          const i1 = i0 + 1;
          const i2 = i0 + 2;
          const o0 = outerBase + j;
          const o1 = o0 + 1;
          indices.push(o0, i0, i1, o0, i1, i2, o0, i2, o1);
        }
      }

      // Jet ventilation fans spaced cleanly ~54m apart (outside 2.5-15Hz flicker band)
      if (localS > 20 && zone.length - localS > 20 && r % 12 === 6) {
        const basis = new THREE.Matrix4().makeBasis(right, up, tangent.clone().negate());
        fans.push(basis.setPosition(pos.copy(frame.pos).addScaledVector(up, height - 0.92)));
      }
    }
  }

  const concreteTex = createConcreteTexture();
  concreteTex.wrapT = THREE.MirroredRepeatWrapping;
  resources.push(concreteTex);

  const vaultGeo = new THREE.BufferGeometry();
  vaultGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  vaultGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  vaultGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  vaultGeo.setIndex(indices);
  const vaultMat = new THREE.MeshBasicMaterial({
    map: concreteTex,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const vault = new THREE.Mesh(vaultGeo, vaultMat);
  vault.name = 'concrete_vault';
  group.add(vault);
  resources.push(vaultGeo, vaultMat);

  buildContinuousTunnelLighting(spline, group, resources, {
    includeHousing: true,
    railOffset: TUNNEL_RAIL_OFFSET,
    lensY: Math.sqrt(Math.max(1, radius * radius - TUNNEL_RAIL_OFFSET * TUNNEL_RAIL_OFFSET)) * 0.72 - 0.16,
    namePrefix: 'tunnel',
  });

  if (fans.length > 0) {
    const fanGeo = new THREE.CylinderGeometry(0.92, 0.92, 2.8, 12);
    fanGeo.rotateX(Math.PI / 2);
    const fanMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.75,
      roughness: 0.35,
    });
    const fanInst = new THREE.InstancedMesh(fanGeo, fanMat, fans.length);
    fanInst.name = 'tunnel_vents';
    fans.forEach((m, i) => fanInst.setMatrixAt(i, m));
    group.add(fanInst);
    resources.push(fanGeo, fanMat);
  }
}

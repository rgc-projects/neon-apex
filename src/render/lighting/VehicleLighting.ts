import * as THREE from 'three';
import type { TrackSpline } from '../../track/TrackSpline';
import { resolveLightingRegime } from './PhotometryResolver';
import { PHOTOMETRY_GLSL } from './PhotometryShader';
import { INTERACTION_PHOTOMETRY, TUNNEL_PHOTOMETRY, type LightingRegime } from './PhotometrySpec';
import type { StreetLightLayout } from './StreetLightLayout';
import {
  evaluateTunnelEnvelopeAtDistance,
  getTunnelZonesInMeters,
  TUNNEL_RAIL_OFFSET,
  type TunnelZoneMetrics,
} from './TunnelLighting';

export interface VehicleLightingUniforms {
  uCarLampL: { value: THREE.Vector4 };
  uCarLampR: { value: THREE.Vector4 };
  uCarLampAxis: { value: THREE.Vector3 };
  uCarLampColor: { value: THREE.Vector3 };
  uCarTunnelRailL: { value: THREE.Vector4 };
  uCarTunnelRailR: { value: THREE.Vector4 };
  uCarRailAxis: { value: THREE.Vector3 };
  uCarTunnelColor: { value: THREE.Vector3 };
  /** Race-only night/dusk hero-car readability fill (rgb = warm-neutral tint, w = strength; 0 in showroom/daylight). */
  uCarHeroFill: { value: THREE.Vector4 };
}

export function createVehicleLightingUniforms(): VehicleLightingUniforms {
  return {
    uCarLampL: { value: new THREE.Vector4(0, 12, 0, 0) },
    uCarLampR: { value: new THREE.Vector4(0, 12, 0, 0) },
    uCarLampAxis: { value: new THREE.Vector3(1, 0, 0) },
    uCarLampColor: { value: new THREE.Vector3(0, 0, 0) },
    uCarTunnelRailL: { value: new THREE.Vector4(-5.5, 8, 0, 0) },
    // uCarTunnelRailR.w stores outdoor visibility (1.0 outside tunnel, attenuated inside tunnel)
    uCarTunnelRailR: { value: new THREE.Vector4(5.5, 8, 0, 1) },
    uCarRailAxis: { value: new THREE.Vector3(0, 0, -1) },
    uCarTunnelColor: { value: new THREE.Vector3(0.76, 0.88, 1.0) },
    uCarHeroFill: { value: new THREE.Vector4(1.0, 0.96, 0.91, 0) },
  };
}

/**
 * Compute exact world-space tunnel ceiling rail height above road deck matching
 * `TunnelLighting.ts` / `UrbanTunnel.ts` arch vault geometry.
 */
export function computeTunnelRailHeight(halfWidth: number, railOffset = TUNNEL_RAIL_OFFSET): number {
  const outer = halfWidth + 2.4;
  return 0.72 * Math.sqrt(Math.max(1, outer * outer - railOffset * railOffset)) - 0.16;
}

/**
 * Brian Karis representative-point tube-light GGX + bounded clearcoat & diffuse wrap
 * for real-time overhead streetlights and continuous twin tunnel LED rails.
 * GLSL ES 1.00 compatible, zero dynamic lights, zero extra draw calls.
 */
export const VEHICLE_LIGHTING_DECLARATIONS_GLSL = /* glsl */ `
${PHOTOMETRY_GLSL}
uniform vec4 uCarLampL;
uniform vec4 uCarLampR;
uniform vec3 uCarLampAxis;
uniform vec3 uCarLampColor;
uniform vec4 uCarTunnelRailL;
uniform vec4 uCarTunnelRailR;
uniform vec3 uCarRailAxis;
uniform vec3 uCarTunnelColor;
uniform vec4 uCarHeroFill;

// Karis representative-point closest point on tube segment [center - axis*halfLen, center + axis*halfLen]
// relative to shaded surface point P (all in view space).
void evalCarTubeLight(
  vec3 P,
  vec3 N,
  vec3 V,
  vec3 center,
  vec3 axis,
  float halfLen,
  float radius,
  out vec3 outL,
  out float outDist2
) {
  vec3 R = reflect(-V, N);
  vec3 rel = center - P;
  vec3 A = rel - axis * halfLen;
  vec3 B = rel + axis * halfLen;
  vec3 D = B - A;
  float rd = dot(R, D);
  float denom = max(dot(D, D) - rd * rd, 1e-5);
  float t = clamp((dot(R, A) * rd - dot(A, D)) / denom, 0.0, 1.0);
  vec3 C = A + t * D;
  vec3 Q = R * max(dot(R, C), 0.0) - C;
  float qLen = max(length(Q), 1e-4);
  vec3 closest = C + Q * min(radius / qLen, 1.0);
  outDist2 = max(dot(closest, closest), 1.0);
  outL = closest * inversesqrt(outDist2);
}

float carTubeEnergyNorm(float rough, float radius, float dist2) {
  float alpha = max(rough * rough, 0.008);
  float alphaPrime = clamp(alpha + radius * 0.5 * inversesqrt(dist2), 0.01, 1.0);
  return clamp(alpha / alphaPrime, 0.24, 1.0);
}
`;

export function buildVehicleLightingFragmentChunk(isGlass: boolean): string {
  const lampSpecMax = INTERACTION_PHOTOMETRY.vehicleLampSpecularMaxY.toFixed(3);
  const lampSpecKnee = (INTERACTION_PHOTOMETRY.vehicleLampSpecularMaxY * 0.68).toFixed(3);
  const tunnelSpecMax = INTERACTION_PHOTOMETRY.vehicleTunnelSpecularMaxY.toFixed(3);
  const tunnelSpecKnee = (INTERACTION_PHOTOMETRY.vehicleTunnelSpecularMaxY * 0.68).toFixed(3);
  const diffMax = INTERACTION_PHOTOMETRY.vehicleDiffuseWrapMaxY.toFixed(3);
  const diffKnee = (INTERACTION_PHOTOMETRY.vehicleDiffuseWrapMaxY * 0.68).toFixed(3);

  return /* glsl */ `
#include <lights_fragment_end>
{
  // Shared tunnel outdoor occlusion on car paint, glass & clearcoat so cars inside daylight tunnels
  // do not continue reflecting direct outdoor sunlight.
  float carOutdoorVis = clamp(uCarTunnelRailR.w, 0.0, 1.0);
  if (carOutdoorVis < 0.999) {
    reflectedLight.directDiffuse *= carOutdoorVis;
    reflectedLight.indirectDiffuse *= carOutdoorVis;
    reflectedLight.directSpecular *= carOutdoorVis;
    reflectedLight.indirectSpecular *= carOutdoorVis;
    #ifdef USE_CLEARCOAT
      clearcoatSpecularDirect *= carOutdoorVis;
      clearcoatSpecularIndirect *= carOutdoorVis;
    #endif
  }

  vec3 carP = -vViewPosition;
  vec3 carV = geometryViewDir;
  vec3 carN = normal;
  vec3 vLampSpec = vec3(0.0);
  vec3 vTunnelSpec = vec3(0.0);
  ${isGlass ? '' : 'vec3 vCarDiffWrap = vec3(0.0);'}

  // 1. Overhead Cobra Streetlights (2 physical tube fixtures: halfLen=0.58m, radius=0.16m)
  float lampW = max(uCarLampL.w, uCarLampR.w);
  if (lampW > 0.002) {
    vec3 lampAxis = normalize(uCarLampAxis);
    for (int i = 0; i < 2; ++i) {
      vec4 lamp = i == 0 ? uCarLampL : uCarLampR;
      if (lamp.w <= 0.002) continue;
      vec3 L;
      float d2;
      evalCarTubeLight(carP, carN, carV, lamp.xyz, lampAxis, 0.58, 0.16, L, d2);
      float ndl = saturate(dot(carN, L));
      float atten = lamp.w * min(1.0, 130.0 / (d2 + 12.0));
      float normBase = carTubeEnergyNorm(material.roughness, 0.16, d2);
      vec3 incident = uCarLampColor * atten;
      vLampSpec += incident * BRDF_GGX(L, carV, carN, material) * ndl * normBase * ${isGlass ? '1.35' : '1.15'};
      #ifdef USE_CLEARCOAT
        PhysicalMaterial carCoat = material;
        carCoat.roughness = max(material.clearcoatRoughness, 0.065);
        carCoat.specularColor = vec3(0.045);
        carCoat.specularF90 = 1.0;
        float normCoat = carTubeEnergyNorm(carCoat.roughness, 0.16, d2);
        vLampSpec += incident * BRDF_GGX(L, carV, clearcoatNormal, carCoat)
          * saturate(dot(clearcoatNormal, L)) * material.clearcoat * normCoat * 1.45;
      #endif
      ${
        isGlass
          ? ''
          : `float wrap = saturate((dot(carN, L) + 0.12) / 1.12);
      vCarDiffWrap += incident * material.diffuseColor * wrap * 0.075;`
      }
    }
    reflectedLight.directSpecular += limitLuminance(vLampSpec, ${lampSpecKnee}, ${lampSpecMax});
  }

  // 2. Continuous Twin Recessed Tunnel LED Rails (halfLen=12.0m, radius=0.18m)
  float tunW = uCarTunnelRailL.w;
  if (tunW > 0.002) {
    vec3 railAxis = normalize(uCarRailAxis);
    for (int i = 0; i < 2; ++i) {
      vec3 railCenter = i == 0 ? uCarTunnelRailL.xyz : uCarTunnelRailR.xyz;
      vec3 L;
      float d2;
      evalCarTubeLight(carP, carN, carV, railCenter, railAxis, 12.0, 0.18, L, d2);
      float ndl = saturate(dot(carN, L));
      float atten = tunW * min(1.0, 72.0 / (d2 + 8.0));
      float normBase = carTubeEnergyNorm(material.roughness, 0.18, d2);
      vec3 incident = uCarTunnelColor * atten;
      vTunnelSpec += incident * BRDF_GGX(L, carV, carN, material) * ndl * normBase * ${isGlass ? '1.65' : '1.45'};
      #ifdef USE_CLEARCOAT
        PhysicalMaterial tunCoat = material;
        tunCoat.roughness = max(material.clearcoatRoughness, 0.06);
        tunCoat.specularColor = vec3(0.05);
        tunCoat.specularF90 = 1.0;
        float normCoat = carTubeEnergyNorm(tunCoat.roughness, 0.18, d2);
        vTunnelSpec += incident * BRDF_GGX(L, carV, clearcoatNormal, tunCoat)
          * saturate(dot(clearcoatNormal, L)) * material.clearcoat * normCoat * 1.85;
      #endif
      ${
        isGlass
          ? ''
          : `float wrap = saturate((dot(carN, L) + 0.12) / 1.12);
      vCarDiffWrap += incident * material.diffuseColor * wrap * 0.085;`
      }
    }
    reflectedLight.directSpecular += limitLuminance(vTunnelSpec, ${tunnelSpecKnee}, ${tunnelSpecMax});
  }

  ${isGlass ? '' : `reflectedLight.directDiffuse += limitLuminance(vCarDiffWrap, ${diffKnee}, ${diffMax});
  // 3. AAA Racing Hero-Car Night/Dusk Readability Fill (dark-paint adaptive so dark red/black cars pop
  // while pearl-white / bright-silver paint never glows or blows out; 0 in showroom/daylight)
  float heroW = uCarHeroFill.w;
  if (heroW > 0.002) {
    float paintAl = max(luma709(material.diffuseColor), luma709(material.specularColor) * 0.72);
    float darkAdapt = mix(1.0, 0.16, smoothstep(0.18, 0.62, paintAl));
    float effW = heroW * darkAdapt;
    vec3 heroTint = uCarHeroFill.rgb;
    // Camera-anchored upper-rear-right key restores rich pigment & metallic specular on vertical rear bumpers
    vec3 Lh = normalize(vec3(0.28, 0.68, 0.68));
    float ndh = saturate(dot(carN, Lh));
    float wrapH = saturate((dot(carN, Lh) + 0.35) / 1.35);
    float upWrap = 0.55 + 0.45 * clamp(carN.y * 0.5 + 0.5, 0.0, 1.0);
    // Warm-neutral diffuse pigment lift + subtle metallic base-coat IBL floor (prevents 0.84-metalness crimson turning dark brown)
    vec3 heroDiff = material.diffuseColor * heroTint * (0.22 * wrapH + 0.075 * upWrap) * effW;
    PhysicalMaterial heroBase = material;
    heroBase.roughness = clamp(max(material.roughness * 1.45, 0.28), 0.28, 0.68);
    vec3 heroSpec = heroTint * (
      BRDF_GGX(Lh, carV, carN, heroBase) * (0.38 * ndh + 0.14 * wrapH)
      + material.specularColor * (0.095 * upWrap * (0.45 + 0.55 * saturate(dot(carN, carV))))
    ) * effW;
    // Crisp upper-left-rear contour clearcoat rim separates car silhouette cleanly from dark night sky
    #ifdef USE_CLEARCOAT
      vec3 Lr = normalize(vec3(-0.56, 0.62, 0.55));
      PhysicalMaterial heroCoat = material;
      heroCoat.roughness = max(material.clearcoatRoughness, 0.11);
      heroCoat.specularColor = vec3(0.045);
      heroCoat.specularF90 = 1.0;
      heroSpec += heroTint * BRDF_GGX(Lr, carV, clearcoatNormal, heroCoat)
        * saturate(dot(clearcoatNormal, Lr)) * material.clearcoat * (0.42 * effW);
    #endif
    reflectedLight.indirectDiffuse += limitLuminance(heroDiff, 0.13, 0.22);
    reflectedLight.indirectSpecular += limitLuminance(heroSpec, 0.26, 0.44);
  }`}
}
`;
}

/**
 * Allocation-free runtime controller that resolves nearest streetlights and cached
 * CIE 88 tunnel ceiling rails for every racer in O(1) time per frame.
 */
export class VehicleLightingController {
  private spline: TrackSpline | null = null;
  private layout: StreetLightLayout | null = null;
  private zones: readonly TunnelZoneMetrics[] = [];
  private regime: LightingRegime = resolveLightingRegime('city');
  private railHeight = 8.0;
  private heroFillStrength = 0;
  private readonly heroFillTint = new THREE.Color(1.0, 0.96, 0.91);
  private readonly lampColorLin = new THREE.Color(0xcceeff);
  private readonly tunnelColorLin = new THREE.Color(0.76, 0.88, 1.0);

  // Zero-allocation per-frame scratch buffers
  private readonly _vL = new THREE.Vector3();
  private readonly _vR = new THREE.Vector3();
  private readonly _axis = new THREE.Vector3();
  private readonly _railL = new THREE.Vector3();
  private readonly _railR = new THREE.Vector3();
  private readonly _railAxis = new THREE.Vector3();
  private readonly _camPos = new THREE.Vector3();
  private readonly _viewRot = new THREE.Matrix3();

  public setTrack(spline: TrackSpline, layout: StreetLightLayout): void {
    this.spline = spline;
    this.layout = layout;
    this.zones = getTunnelZonesInMeters(spline);
    this.regime = resolveLightingRegime(spline.config.theme);
    this.railHeight = computeTunnelRailHeight(spline.halfWidth, TUNNEL_RAIL_OFFSET);
    this.lampColorLin.setHex(layout.style.color).multiplyScalar(layout.style.intensity * 1.35);
    const urban = spline.config.theme === 'city' || spline.config.theme === 'tunnel';
    if (urban) this.tunnelColorLin.setRGB(0.76, 0.88, 1.0);
    else this.tunnelColorLin.setRGB(0.95, 0.88, 0.78);
    // Hero-car race-only night/dusk readability fill (0 on daylight tracks & in showroom)
    if (this.regime === 'DAYLIGHT') {
      this.heroFillStrength = 0;
    } else if (this.regime === 'GOLDEN_DUSK') {
      this.heroFillStrength = 0.34;
      this.heroFillTint.setRGB(1.0, 0.92, 0.84);
    } else if (this.regime === 'URBAN_NIGHT_AND_TUNNEL') {
      this.heroFillStrength = 0.88;
      this.heroFillTint.setRGB(1.0, 0.96, 0.91);
    } else {
      this.heroFillStrength = 0.95;
      this.heroFillTint.setRGB(1.0, 0.96, 0.92);
    }
  }

  public clearTrack(): void {
    this.spline = null;
    this.layout = null;
    this.zones = [];
  }

  /** Fast cached CIE 88 tunnel headlight visibility factor (0 allocations). */
  public evaluateCachedTunnelHeadlightFactor(t: number): number {
    if (!this.spline || this.zones.length === 0) return 0;
    const s = (((t % 1) + 1) % 1) * this.spline.totalLength;
    return evaluateTunnelEnvelopeAtDistance(s, this.zones, this.regime).headlightFactor;
  }

  public clearCarUniforms(u: VehicleLightingUniforms): void {
    u.uCarLampL.value.w = 0;
    u.uCarLampR.value.w = 0;
    u.uCarTunnelRailL.value.w = 0;
    u.uCarTunnelRailR.value.w = 1;
    u.uCarHeroFill.value.w = 0;
  }

  /**
   * Populate per-car view-space lighting uniforms in O(1) without allocations.
   * Call once per visible racer right before `renderer.render()` after camera matrices are current.
   */
  public updateCar(
    u: VehicleLightingUniforms,
    camera: THREE.Camera,
    carWorldPos: THREE.Vector3,
    routeT: number,
    isPlayer: boolean,
    enabled: boolean
  ): void {
    if (!enabled || !this.spline || !this.layout) {
      this.clearCarUniforms(u);
      return;
    }

    const spline = this.spline;
    const layout = this.layout;
    const n = spline.sampleCount;
    const tNorm = ((routeT % 1) + 1) % 1;
    const s = tNorm * spline.totalLength;

    // Distance fade on distant AI racers (player always gets 1.0)
    let distFade = 1;
    if (!isPlayer) {
      this._camPos.setFromMatrixPosition(camera.matrixWorld);
      const dist = this._camPos.distanceTo(carWorldPos);
      if (dist > 115) {
        this.clearCarUniforms(u);
        return;
      }
      distFade = 1 - THREE.MathUtils.smoothstep(dist, 48, 115);
    }

    const viewMat = camera.matrixWorldInverse;
    this._viewRot.setFromMatrix4(viewMat);

    // 1. Evaluate cached CIE 88 tunnel envelope, outdoor occlusion & twin ceiling rails
    const tunEnv = evaluateTunnelEnvelopeAtDistance(s, this.zones, this.regime);
    const tunPresence = tunEnv.presence;
    const outdoorVis = 1 - tunPresence * TUNNEL_PHOTOMETRY.outdoorOcclusionByRegime[this.regime];
    // Apply decoupled hero-car night/dusk readability fill (gently attenuated inside tunnels where LED rails take over)
    const heroW = this.heroFillStrength * distFade * (1 - 0.35 * tunPresence);
    u.uCarHeroFill.value.set(this.heroFillTint.r, this.heroFillTint.g, this.heroFillTint.b, heroW);
    if (tunPresence > 0.002) {
      const f = spline.getFrameAtDistance(s);
      const h = this.railHeight;
      this._railL.copy(f.pos).addScaledVector(f.up, h).addScaledVector(f.right, -TUNNEL_RAIL_OFFSET);
      this._railR.copy(f.pos).addScaledVector(f.up, h).addScaledVector(f.right, TUNNEL_RAIL_OFFSET);
      this._railL.applyMatrix4(viewMat);
      this._railR.applyMatrix4(viewMat);
      this._railAxis.copy(f.tangent).applyMatrix3(this._viewRot).normalize();

      const tunWeight = tunPresence * Math.min(1.4, tunEnv.illuminationScale) * distFade;
      u.uCarTunnelRailL.value.set(this._railL.x, this._railL.y, this._railL.z, tunWeight);
      u.uCarTunnelRailR.value.set(this._railR.x, this._railR.y, this._railR.z, outdoorVis);
      u.uCarRailAxis.value.copy(this._railAxis);
      u.uCarTunnelColor.value.set(this.tunnelColorLin.r, this.tunnelColorLin.g, this.tunnelColorLin.b);
    } else {
      u.uCarTunnelRailL.value.w = 0;
      u.uCarTunnelRailR.value.w = 1;
    }

    // 2. O(1) nearest streetlight lookup with smooth midpoint fade-out (zero highlight teleport!)
    const openMask = (1 - tunPresence) * distFade;
    if (!layout.style.enabled || layout.stations.length === 0 || openMask <= 0.002) {
      u.uCarLampL.value.w = 0;
      u.uCarLampR.value.w = 0;
      return;
    }

    const idx = Math.min(n - 1, Math.floor(tNorm * n));
    const kBefore = layout.stationBefore[idx];
    const kAfter = layout.stationAfter[idx];
    const stA = layout.stations[kBefore];
    const stB = layout.stations[kAfter];

    const totalLen = spline.totalLength;
    let dA = s - stA.s;
    if (dA > totalLen * 0.5) dA -= totalLen;
    else if (dA < -totalLen * 0.5) dA += totalLen;

    let dB = s - stB.s;
    if (dB > totalLen * 0.5) dB -= totalLen;
    else if (dB < -totalLen * 0.5) dB += totalLen;

    const absA = Math.abs(dA);
    const absB = Math.abs(dB);
    const chosen = absA <= absB ? stA : stB;
    const absD = Math.min(absA, absB);

    // Distance between the two bracketing stations along the loop
    let spanM = stB.s - stA.s;
    if (spanM <= 0) spanM += totalLen;
    const halfSpan = Math.min(Math.max(spanM * 0.5, 14), 34);
    const lampFade = 1 - THREE.MathUtils.smoothstep(absD, halfSpan * 0.55, halfSpan * 0.96);

    if (lampFade <= 0.002) {
      u.uCarLampL.value.w = 0;
      u.uCarLampR.value.w = 0;
      return;
    }

    this._vL.copy(chosen.left).applyMatrix4(viewMat);
    this._vR.copy(chosen.right).applyMatrix4(viewMat);
    const stFrame = spline.samples[chosen.sample];
    this._axis.copy(stFrame.right).applyMatrix3(this._viewRot).normalize();

    const w = lampFade * openMask;
    u.uCarLampL.value.set(this._vL.x, this._vL.y, this._vL.z, w);
    u.uCarLampR.value.set(this._vR.x, this._vR.y, this._vR.z, w);
    u.uCarLampAxis.value.copy(this._axis);
    u.uCarLampColor.value.set(this.lampColorLin.r, this.lampColorLin.g, this.lampColorLin.b);
  }
}

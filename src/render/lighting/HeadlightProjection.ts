import * as THREE from 'three';
import type { TrackConfig } from '../../types';
import { PHOTOMETRY_GLSL, quinticSmoothstep } from './PhotometryShader';
import { INTERACTION_PHOTOMETRY } from './PhotometrySpec';

export interface HeadlightUniformBlock {
  uHeadlightPos: { value: THREE.Vector3 };
  uHeadlightDir: { value: THREE.Vector3 };
  uHeadlightRight: { value: THREE.Vector3 };
  uHeadlightUp: { value: THREE.Vector3 };
  uHeadlightColor: { value: THREE.Vector3 };
  uHeadlightFactor: { value: number };
  /** (halfLampSpacingM, trafficSide [+1 RHT / -1 LHT], routeTotalLengthM) */
  uHeadlightMount: { value: THREE.Vector3 };
  uHeadlightRouteS: { value: number };
}

/**
 * Shared per-frame uniform block referenced by road asphalt, steel W-beam guardrails,
 * and retroreflective cat's-eye road studs. Updating this singleton once per frame
 * updates every receiver chunk with zero per-mesh traversal or allocation.
 */
export const SHARED_HEADLIGHT_UNIFORMS: HeadlightUniformBlock = {
  uHeadlightPos: { value: new THREE.Vector3(0, 0.7, 0) },
  uHeadlightDir: { value: new THREE.Vector3(0, 0, -1) },
  uHeadlightRight: { value: new THREE.Vector3(1, 0, 0) },
  uHeadlightUp: { value: new THREE.Vector3(0, 1, 0) },
  uHeadlightColor: { value: new THREE.Vector3(0.95, 0.97, 1.0) },
  uHeadlightFactor: { value: 0 },
  uHeadlightMount: { value: new THREE.Vector3(0.74, 1.0, 4000.0) },
  uHeadlightRouteS: { value: 0 },
};

const LHT_THEMES = new Set(['akina', 'mountain', 'city', 'manx', 'sakura']);

/** Traffic convention: -1 raises left shoulder (Japan/UK), +1 raises right shoulder (EU/US). */
export function getTrackTrafficSide(cfg: TrackConfig): -1 | 1 {
  return LHT_THEMES.has(cfg.theme) ? -1 : 1;
}

const _worldPos = new THREE.Vector3();
const _pivotFwd = new THREE.Vector3();
const _f0 = new THREE.Vector3();
const _worldFwd = new THREE.Vector3();
const _worldRight = new THREE.Vector3();
const _worldUp = new THREE.Vector3();
const _roadUp = new THREE.Vector3();
const _viewRot = new THREE.Matrix3();
const _tmpCol = new THREE.Color();

let smoothedAimPitch = 0;
let smoothedAirAtten = 1;

export function resetHeadlightSmoothing(): void {
  smoothedAimPitch = 0;
  smoothedAirAtten = 1;
}

export function resetSharedHeadlightUniforms(): void {
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightFactor.value = 0;
  resetHeadlightSmoothing();
}

/** Pure airborne ground-projection attenuation curve (0.15m..1.80m clearance -> 1..0.015). */
export function evaluateAirborneHeadlightAttenuation(heightAboveRoadM: number, isAirborne: boolean): number {
  if (!isAirborne) return 1;
  const hc = Math.max(0, heightAboveRoadM);
  const ah = 1 - quinticSmoothstep(0.15, 1.80, hc);
  return 0.015 + 0.985 * ah;
}

/**
 * Update shared analytical dual-headlight uniforms in view space once per frame:
 * - Optical center anchored to `chassis` world matrix (follows suspension/dive accurately).
 * - Horizontal aim projected from `driftYawPivot` onto banked road plane with clamped pitch stabilization.
 * - Smooth airborne height attenuation (35ms attack / 120ms recovery) prevents detached ground cones on jumps.
 */
export function updateSharedHeadlightUniforms(params: {
  camera: THREE.Camera;
  chassis: THREE.Object3D;
  driftYawPivot: THREE.Object3D;
  roadUp: THREE.Vector3;
  headlightFactor: number;
  headlightTintHex: number;
  halfLampSpacingM: number;
  noseForwardZ: number;
  mountHeightY: number;
  trafficSide: -1 | 1;
  routeTotalLengthM: number;
  routeS: number;
  heightAboveRoadM?: number;
  isAirborne?: boolean;
  dt?: number;
  resetSmoothing?: boolean;
}): void {
  if (params.resetSmoothing) {
    resetHeadlightSmoothing();
  }
  const dt = Math.max(0, Math.min(0.1, params.dt ?? 0.016));
  const airTarget = evaluateAirborneHeadlightAttenuation(
    params.heightAboveRoadM ?? 0,
    Boolean(params.isAirborne)
  );
  const airTau = airTarget < smoothedAirAtten ? 0.035 : 0.12;
  smoothedAirAtten += (airTarget - smoothedAirAtten) * (1 - Math.exp(-dt / airTau));

  const baseFactor = Math.max(0, Math.min(1, Number.isFinite(params.headlightFactor) ? params.headlightFactor : 0));
  const factor = baseFactor * smoothedAirAtten;
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightFactor.value = factor;
  if (factor <= 0.002) return;

  params.driftYawPivot.updateWorldMatrix(true, false);
  params.chassis.updateWorldMatrix(true, false);
  const pmw = params.driftYawPivot.matrixWorld;

  // Optical lens center from chassis world transform (local -Z is nose, +Y is up)
  _worldPos.set(0, params.mountHeightY, -params.noseForwardZ).applyMatrix4(params.chassis.matrixWorld);

  // Project driftYawPivot forward vector onto banked road plane to prevent airborne pitch from pointing at the ground
  _pivotFwd.set(-pmw.elements[8], -pmw.elements[9], -pmw.elements[10]).normalize();
  _roadUp.copy(params.roadUp).normalize();
  const upDot = THREE.MathUtils.clamp(_pivotFwd.dot(_roadUp), -0.95, 0.95);
  _f0.copy(_pivotFwd).addScaledVector(_roadUp, -upDot);
  if (_f0.lengthSq() < 1e-6) {
    _f0.set(-pmw.elements[8], -pmw.elements[9], -pmw.elements[10]).normalize();
  } else {
    _f0.normalize();
  }

  const maxPitch = params.isAirborne ? 0.012 : 0.025;
  const rawPitch = THREE.MathUtils.clamp(Math.asin(upDot), -maxPitch, maxPitch);
  smoothedAimPitch += (rawPitch - smoothedAimPitch) * (1 - Math.exp(-12 * dt));

  const cosP = Math.cos(smoothedAimPitch);
  const sinP = Math.sin(smoothedAimPitch);
  _worldRight.crossVectors(_f0, _roadUp).normalize();
  _worldFwd.copy(_f0).multiplyScalar(cosP).addScaledVector(_roadUp, sinP).normalize();
  _worldUp.crossVectors(_worldRight, _worldFwd).normalize();

  const viewMat = params.camera.matrixWorldInverse;
  _viewRot.setFromMatrix4(viewMat);

  SHARED_HEADLIGHT_UNIFORMS.uHeadlightPos.value.copy(_worldPos).applyMatrix4(viewMat);
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightDir.value.copy(_worldFwd).applyMatrix3(_viewRot).normalize();
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightRight.value.copy(_worldRight).applyMatrix3(_viewRot).normalize();
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightUp.value.copy(_worldUp).applyMatrix3(_viewRot).normalize();

  _tmpCol.setHex(params.headlightTintHex);
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightColor.value.set(_tmpCol.r, _tmpCol.g, _tmpCol.b);
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightMount.value.set(
    params.halfLampSpacingM,
    params.trafficSide,
    Math.max(100, params.routeTotalLengthM)
  );
  SHARED_HEADLIGHT_UNIFORMS.uHeadlightRouteS.value = params.routeS;
}

/**
 * Pure CPU reference implementation of the wide dual-lobe ECE R112-inspired
 * asymmetric low-beam pattern (with upper cutoff AND lower vertical cutoff).
 */
export function evaluateHeadlightBeamCPU(params: {
  xMeters: number;
  yMeters: number;
  zMeters: number;
  halfSpacingM?: number;
  trafficSide?: -1 | 1;
  fadeStartM?: number;
  maxRangeM?: number;
  softRoadCutoff?: boolean;
}): number {
  const {
    xMeters,
    yMeters,
    zMeters,
    halfSpacingM = 0.74,
    trafficSide = 1,
    fadeStartM = 55,
    maxRangeM = 75,
    softRoadCutoff = false,
  } = params;
  if (zMeters <= 0.4 || zMeters >= maxRangeM) return 0;
  const lowerCutoffMargin = softRoadCutoff ? 0.014 : 0.006;
  let total = 0;
  for (const side of [-1, 1]) {
    const dx = xMeters - side * halfSpacingM;
    const invZ = 1 / Math.max(zMeters, 0.5);
    const x = dx * invZ;
    const y = yMeters * invZ;
    const cutoff = -0.012 + Math.min(0.022, Math.max(trafficSide * x, 0) * 0.268);
    const upper = 1 - THREE.MathUtils.smoothstep(y, cutoff - lowerCutoffMargin, cutoff + 0.006);
    const lower = THREE.MathUtils.smoothstep(y, -0.32, -0.12);
    const vertical = upper * lower;
    const horizontal =
      0.72 * Math.exp(-((x / 0.40) * (x / 0.40))) +
      0.28 * Math.exp(-((x / 0.68) * (x / 0.68)));
    const range =
      THREE.MathUtils.smoothstep(zMeters, 0.5, 3.5) *
      (1 - THREE.MathUtils.smoothstep(zMeters, fadeStartM, maxRangeM));
    total += (vertical * horizontal * range) / (1 + 0.00065 * zMeters * zMeters);
  }
  return total;
}

/**
 * GLSL ES 1.00 shared ECE R112 asymmetric dual-beam headlight evaluator.
 * Assumes `limitLuminance` is already declared in the host fragment shader.
 */
export const HEADLIGHT_PROJECTION_GLSL = /* glsl */ `
uniform vec3 uHeadlightPos;
uniform vec3 uHeadlightDir;
uniform vec3 uHeadlightRight;
uniform vec3 uHeadlightUp;
uniform vec3 uHeadlightColor;
uniform float uHeadlightFactor;
uniform vec3 uHeadlightMount;
uniform float uHeadlightRouteS;

float headlightRouteWindow(float fragRouteS, float maxForwardM) {
  float totalLen = uHeadlightMount.z;
  float ds = fragRouteS - uHeadlightRouteS;
  float halfLen = totalLen * 0.5;
  if (ds > halfLen) ds -= totalLen;
  else if (ds < -halfLen) ds += totalLen;
  return step(-8.0, ds) * (1.0 - smoothstep(maxForwardM, maxForwardM + 16.0, ds));
}

// Evaluates both physical left/right headlamps independently in view space.
// Returns combined irradiance weight; outputs forward distance z and average unit L toward lamps.
float evalDualHeadlightBeam(
  vec3 P,
  float fragRouteS,
  float fadeStartM,
  float maxRangeM,
  out float outZ,
  out vec3 outL
) {
  outZ = 0.0;
  outL = vec3(0.0, 1.0, 0.0);
  if (uHeadlightFactor <= 0.002) return 0.0;
  float routeMask = headlightRouteWindow(fragRouteS, maxRangeM);
  if (routeMask <= 0.001) return 0.0;

  vec3 F = uHeadlightDir;
  vec3 R = uHeadlightRight;
  vec3 U = uHeadlightUp;
  float halfSep = uHeadlightMount.x;
  float trafficSide = uHeadlightMount.y;

  vec3 dCenter = P - uHeadlightPos;
  float z = dot(dCenter, F);
  outZ = z;
  if (z <= 0.4 || z >= maxRangeM) return 0.0;

  float invZ = 1.0 / max(z, 0.5);
  float range = smoothstep(0.5, 3.5, z) * (1.0 - smoothstep(fadeStartM, maxRangeM, z));
  float atten = range / (1.0 + 0.00065 * z * z);

  float sumBeam = 0.0;
  vec3 sumL = vec3(0.0);
  for (int i = 0; i < 2; ++i) {
    float sgn = i == 0 ? -1.0 : 1.0;
    vec3 lampOrigin = uHeadlightPos + R * (sgn * halfSep);
    vec3 d = P - lampOrigin;
    float x = dot(d, R) * invZ;
    float y = dot(d, U) * invZ;
    // Wide dual-lobe ECE R112 low-beam with upper horizontal cutoff AND lower vertical cutoff
    // (rejects geometrically implausible steep downward projection beneath airborne cars)
    float cutoff = -0.012 + min(0.022, max(trafficSide * x, 0.0) * 0.268);
    #ifdef ROAD_HEADLIGHT_SOFT_CUTOFF
      float upper = 1.0 - smoothstep(cutoff - 0.014, cutoff + 0.006, y);
    #else
      float upper = 1.0 - smoothstep(cutoff - 0.006, cutoff + 0.006, y);
    #endif
    float lower = smoothstep(-0.32, -0.12, y);
    float vertical = upper * lower;
    float horizontal = 0.72 * exp(-(x / 0.40) * (x / 0.40)) + 0.28 * exp(-(x / 0.68) * (x / 0.68));
    float b = vertical * horizontal * atten;
    sumBeam += b;
    sumL += normalize(lampOrigin - P) * max(b, 0.0001);
  }
  outL = normalize(sumL);
  return sumBeam * uHeadlightFactor * routeMask;
}
`;

/**
 * Beveled dark-grey aluminum cat's-eye highway road stud geometry with inset
 * front & rear micro-prismatic reflector lenses encoded via `aReflector` attribute.
 */
export function createRetroStudGeometry(): THREE.BufferGeometry {
  // Trapezoidal housing (0.28m wide x 0.055m tall x 0.38m long), tapered top
  const positions: number[] = [];
  const normals: number[] = [];
  const reflectors: number[] = [];
  const indices: number[] = [];

  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    refl: number
  ) => {
    const base = positions.length / 3;
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const vc = new THREE.Vector3(...c);
    const n = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va)).normalize();
    for (const p of [a, b, c, d]) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n.x, n.y, n.z);
      reflectors.push(refl);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const bw = 0.14;
  const tw = 0.105;
  const bl = 0.19;
  const tl = 0.11;
  const h = 0.052;
  // Top face (dark cast aluminum)
  pushQuad([-tw, h, -tl], [-tw, h, tl], [tw, h, tl], [tw, h, -tl], 0);
  // Left & Right sloped casing cheeks
  pushQuad([-bw, 0, -bl], [-bw, 0, bl], [-tw, h, tl], [-tw, h, -tl], 0);
  pushQuad([tw, h, -tl], [tw, h, tl], [bw, 0, bl], [bw, 0, -bl], 0);
  // Front & Rear beveled faces (+Z faces oncoming car heading -Z; -Z faces reverse traffic)
  pushQuad([-bw, 0, bl], [bw, 0, bl], [tw, h, tl], [-tw, h, tl], 0);
  pushQuad([bw, 0, -bl], [-bw, 0, -bl], [-tw, h, -tl], [tw, h, -tl], 0);

  // Inset raised micro-prismatic reflector strips on both beveled slopes (slightly proud by 2mm)
  const rw = 0.088;
  const ry0 = 0.011;
  const ry1 = 0.044;
  const rz0 = THREE.MathUtils.lerp(bl, tl, ry0 / h) + 0.003;
  const rz1 = THREE.MathUtils.lerp(bl, tl, ry1 / h) + 0.003;
  pushQuad([-rw, ry0, rz0], [rw, ry0, rz0], [rw, ry1, rz1], [-rw, ry1, rz1], 1);
  pushQuad([rw, ry0, -rz0], [-rw, ry0, -rz0], [-rw, ry1, -rz1], [rw, ry1, -rz1], 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aReflector', new THREE.Float32BufferAttribute(reflectors, 1));
  geo.setIndex(indices);
  return geo;
}

/**
 * Physically retroreflective highway cat's-eye stud material.
 * Dark aluminum casing by day; crisp amber/white retroreflective return from 10-95m
 * under analytical player headlights (`pow(max(dot(toCam, toLamp), 0), 96)`), capped at Y <= 1.25.
 * Encodes `routeT = instanceColor.r` and `sideFlag = instanceColor.g` so spatial bucketing works natively.
 */
export function createRetroStudMaterial(
  routeTotalLengthM: number,
  entryMobile = false
): THREE.ShaderMaterial {
  const maxY = INTERACTION_PHOTOMETRY.retroStudReturnMaxY;
  const kneeY = maxY * 0.68;

  if (entryMobile) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uHeadlightFactor: SHARED_HEADLIGHT_UNIFORMS.uHeadlightFactor,
      },
      vertexShader: /* glsl */ `
        attribute float aReflector;
        varying float vRefl;
        varying float vDist;
        varying float vSide;
        void main() {
          vRefl = aReflector;
          #ifdef USE_INSTANCING_COLOR
            vSide = instanceColor.g;
          #else
            vSide = 0.0;
          #endif
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vDist = length(mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uHeadlightFactor;
        varying float vRefl;
        varying float vDist;
        varying float vSide;
        void main() {
          vec3 casing = vec3(0.08, 0.095, 0.115);
          vec3 tint = mix(vec3(1.0, 0.66, 0.16), vec3(0.95, 0.96, 1.0), vSide);
          float distFade = smoothstep(7.0, 11.0, vDist) * (1.0 - smoothstep(65.0, 90.0, vDist));
          vec3 col = mix(casing, casing + tint * (0.48 * distFade * uHeadlightFactor), vRefl);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
  }

  return new THREE.ShaderMaterial({
    uniforms: {
      ...SHARED_HEADLIGHT_UNIFORMS,
      uStudTotalLen: { value: Math.max(100, routeTotalLengthM) },
    },
    vertexShader: /* glsl */ `
      uniform float uStudTotalLen;
      attribute float aReflector;
      varying float vRefl;
      varying float vRouteS;
      varying float vSide;
      varying vec3 vViewPos;
      varying vec3 vViewNorm;
      void main() {
        vRefl = aReflector;
        #ifdef USE_INSTANCING_COLOR
          vRouteS = instanceColor.r * uStudTotalLen;
          vSide = instanceColor.g;
        #else
          vRouteS = 0.0;
          vSide = 0.0;
        #endif
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewPos = mvPos.xyz;
        vViewNorm = normalize(mat3(modelViewMatrix * instanceMatrix) * normal);
        gl_Position = projectionMatrix * mvPos;
      }`,
    fragmentShader: /* glsl */ `
      ${PHOTOMETRY_GLSL}
      ${HEADLIGHT_PROJECTION_GLSL}
      varying float vRefl;
      varying float vRouteS;
      varying float vSide;
      varying vec3 vViewPos;
      varying vec3 vViewNorm;
      void main() {
        vec3 N = normalize(vViewNorm);
        vec3 toCam = normalize(-vViewPos);
        // Dark beveled cast-aluminum housing with subtle ambient bevel shading
        float skyShade = 0.55 + 0.45 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = vec3(0.055, 0.065, 0.082) * skyShade;

        if (vRefl > 0.5 && uHeadlightFactor > 0.002) {
          float z;
          vec3 toLamp;
          float beam95 = evalDualHeadlightBeam(vViewPos, vRouteS, 80.0, 95.0, z, toLamp);
          if (beam95 > 0.0005) {
            // Physically retroreflective corner-cube return peaks tightly along the viewer-to-lamp axis
            float retro = pow(max(dot(toCam, toLamp), 0.0), 96.0);
            float faceVis = smoothstep(-0.15, 0.35, dot(N, toLamp));
            float window = smoothstep(7.0, 10.0, z) * (1.0 - smoothstep(80.0, 95.0, z));
            float ret = beam95 * retro * faceVis * window * 18.0;
            // Left shoulder = warm amber cat's-eye, right shoulder = crisp white cat's-eye
            vec3 lensTint = mix(vec3(1.0, 0.62, 0.12), vec3(0.96, 0.98, 1.0), vSide);
            vec3 retRgb = uHeadlightColor * lensTint * ret;
            col += limitLuminance(retRgb, ${kneeY.toFixed(3)}, ${maxY.toFixed(3)});
          }
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

import * as THREE from 'three';
import { PHOTOMETRY_GLSL } from './PhotometryShader';
import { INTERACTION_PHOTOMETRY } from './PhotometrySpec';
import type { StreetLightStyle } from './StreetLightLayout';

/**
 * Clean linear-HDR optical lens flare for cobra-head streetlights (Forza / GT7 clear-night optics).
 * Renders pure linear radiance directly into the HDR EffectComposer buffer (NO double-gamma
 * colorspace_fragment!) combining a white-hot luminaire core, tight inverse-square Mie halo,
 * and subtle anamorphic horizontal glint without murky fog halos.
 */
export function createStreetLightHaloMaterial(style: StreetLightStyle): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uLampColor: { value: new THREE.Color(style.color).multiplyScalar(style.intensity) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vOffset;
      varying vec2 vDown2d;
      varying float vFade;
      void main() {
        vec4 center = modelViewMatrix * instanceMatrix[3];
        vec3 downView = normalize((modelViewMatrix * instanceMatrix * vec4(0.0, -1.0, 0.0, 0.0)).xyz);
        vec3 viewToLamp = normalize(-center.xyz);
        // Only suppress glow when looking from steeply above the solid metallic cobra hood
        // (keeps lamps crisp & radiant across uphill crests, dips, and 31-deg banked turns)
        float underHood = smoothstep(-0.28, 0.04, dot(downView, viewToLamp));
        float d = length(center.xyz);
        vFade = underHood * smoothstep(2.0, 7.5, d) * (1.0 - smoothstep(130.0, 340.0, d));
        vDown2d = normalize(downView.xy + vec2(0.0001, -0.001));
        vOffset = uv * 2.0 - 1.0;
        center.xy += position.xy;
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLampColor;
      varying vec2 vOffset;
      varying vec2 vDown2d;
      varying float vFade;
      void main() {
        float downProj = dot(vOffset, vDown2d);
        float below = smoothstep(-0.14, 0.16, downProj);
        vec2 q = vOffset - vDown2d * 0.05;
        float r2 = dot(q, q);
        float mask = 1.0 - smoothstep(0.50, 1.0, dot(vOffset, vOffset));
        // 1. White-hot physical emitter core (triggers crisp tight MipmapBloom)
        float core = exp(-62.0 * r2);
        // 2. Clean inverse-square optical Mie halo (crystal-clear falloff, zero muddy fog blob)
        float invSq = 1.0 / ((1.0 + 18.0 * r2) * (1.0 + 18.0 * r2));
        float mie = invSq * mix(0.32, 1.0, below);
        // 3. Restrained cinematic anamorphic horizontal lens glint + faint diagonal diffraction
        float streakH = exp(-9.5 * q.x * q.x - 165.0 * q.y * q.y) * smoothstep(-0.26, 0.06, downProj);
        vec2 d1 = vec2(q.x * 0.866 - q.y * 0.5, q.x * 0.5 + q.y * 0.866);
        vec2 d2 = vec2(q.x * 0.866 + q.y * 0.5, -q.x * 0.5 + q.y * 0.866);
        float star = (exp(-28.0 * d1.x * d1.x - 220.0 * d1.y * d1.y) + exp(-28.0 * d2.x * d2.x - 220.0 * d2.y * d2.y)) * 0.5;
        vec3 coreColor = mix(uLampColor, vec3(1.0, 0.98, 0.94), 0.62);
        vec3 rgb = (coreColor * (1.42 * core) + uLampColor * (0.20 * mie + 0.24 * streakH + 0.075 * star)) * (vFade * mask);
        gl_FragColor = vec4(rgb, 1.0);
      }`,
  });
}

/** Compact 3.4m linear optical air-scatter skirt right below the cobra lens (no 10m dirty fog triangles on clear nights). */
export function createStreetLightMistConeGeometry(): THREE.BufferGeometry {
  const height = 3.4;
  const geo = new THREE.CylinderGeometry(0.22, 1.45, height, 8, 1, true);
  // Shift so top aperture sits at y = -0.04 right beneath recessed luminaire glass
  geo.translate(0, -height * 0.5 - 0.04, 0);
  return geo;
}

/**
 * Ultra-clean linear-HDR near-lens optical air scatter (strictly linear, no double-gamma sRGB washout).
 */
export function createStreetLightMistConeMaterial(style: StreetLightStyle): THREE.ShaderMaterial {
  const strength = style.dusk ? 0.0085 : 0.015;
  const ceilY = INTERACTION_PHOTOMETRY.streetlightMistMaxY;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: false,
    uniforms: {
      uLampColor: { value: new THREE.Color(style.color).multiplyScalar(style.intensity) },
      uMistParams: { value: new THREE.Vector3(strength, ceilY * 0.7, ceilY) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vDownT;
      varying float vDistFade;
      void main() {
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vNormalView = normalize(mat3(modelViewMatrix * instanceMatrix) * normal);
        vViewDir = normalize(-mvPos.xyz);
        // uv.y is 1 at top (lens) and 0 at bottom on CylinderGeometry
        vDownT = 1.0 - uv.y;
        float dist = length(mvPos.xyz);
        vDistFade = smoothstep(4.0, 10.0, dist) * (1.0 - smoothstep(65.0, 140.0, dist));
        gl_Position = projectionMatrix * mvPos;
      }`,
    fragmentShader: /* glsl */ `
      ${PHOTOMETRY_GLSL}
      uniform vec3 uLampColor;
      uniform vec3 uMistParams;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vDownT;
      varying float vDistFade;
      void main() {
        if (vDistFade < 0.005) discard;
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.0);
        float vertical = smoothstep(0.0, 0.12, vDownT) * pow(1.0 - vDownT, 2.2);
        float mist = uMistParams.x * edge * vertical * vDistFade;
        vec3 rgb = limitLuminance(uLampColor * mist, uMistParams.y, uMistParams.z);
        gl_FragColor = vec4(rgb, 1.0);
      }`,
  });
}

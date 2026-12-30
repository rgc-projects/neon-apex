import * as THREE from 'three';
import { PHOTOMETRY_GLSL } from './PhotometryShader';
import { INTERACTION_PHOTOMETRY } from './PhotometrySpec';
import type { StreetLightStyle } from './StreetLightLayout';

/**
 * Downward-biased optical lens flare for cobra-head streetlights.
 * Projects the fixture's local downward axis into view space so glow never leaks
 * upward above the solid metallic hood.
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
        // Suppress lens halo when viewed from above the opaque metallic cobra hood
        float underHood = smoothstep(-0.18, 0.14, dot(downView, viewToLamp));
        float d = length(center.xyz);
        vFade = underHood * smoothstep(2.0, 9.0, d) * (1.0 - smoothstep(105.0, 310.0, d));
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
        float below = smoothstep(-0.06, 0.22, downProj);
        vec2 q = vOffset - vDown2d * 0.10;
        float r2 = dot(q, q);
        float core = exp(-42.0 * r2);
        float scatter = exp(-7.5 * r2) * below;
        float streak = exp(-5.0 * q.x * q.x - 95.0 * q.y * q.y) * smoothstep(-0.22, 0.08, downProj);
        float mask = 1.0 - smoothstep(0.55, 1.0, dot(vOffset, vOffset));
        float weight = vFade * mask * (0.34 * core + 0.075 * scatter + 0.095 * streak);
        gl_FragColor = vec4(uLampColor * weight, weight);
        #include <colorspace_fragment>
      }`,
  });
}

/** Open 8-sided downward tapered volumetric mist cone hanging cleanly beneath the cobra lens (y: 0 -> -10.6m). */
export function createStreetLightMistConeGeometry(): THREE.BufferGeometry {
  const height = 10.6;
  const geo = new THREE.CylinderGeometry(0.24, 3.6, height, 8, 1, true);
  // Shift so top aperture sits at y = -0.04 (just below recessed lens) and bottom kisses road at y = -10.64
  geo.translate(0, -height * 0.5 - 0.04, 0);
  return geo;
}

/**
 * Lightweight single-pass Fresnel-faded downward streetlight mist cone.
 * Visually connects the overhead cobra lens to the road IES pool with zero raymarching.
 */
export function createStreetLightMistConeMaterial(style: StreetLightStyle): THREE.ShaderMaterial {
  const strength = style.dusk ? 0.011 : 0.022;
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
        // uv.y is 1 at top (lens) and 0 at bottom (road) on CylinderGeometry
        vDownT = 1.0 - uv.y;
        float dist = length(mvPos.xyz);
        vDistFade = smoothstep(4.0, 11.0, dist) * (1.0 - smoothstep(70.0, 150.0, dist));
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
        float edge = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.5);
        float vertical = smoothstep(0.0, 0.08, vDownT) * (1.0 - smoothstep(0.68, 1.0, vDownT));
        float mist = uMistParams.x * edge * vertical * exp(-1.35 * vDownT) * vDistFade;
        vec3 rgb = limitLuminance(uLampColor * mist, uMistParams.y, uMistParams.z);
        gl_FragColor = vec4(rgb, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

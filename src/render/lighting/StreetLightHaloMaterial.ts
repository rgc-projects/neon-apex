import * as THREE from 'three';
import type { StreetLightStyle } from './StreetLightLayout';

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
    vertexShader: `
      varying vec2 vOffset;
      varying float vFade;
      void main() {
        // Only the lens center follows banking. Expand in camera space.
        vec4 center = modelViewMatrix * instanceMatrix[3];
        float d = length(center.xyz);
        vFade = smoothstep(2.0, 9.0, d) * (1.0 - smoothstep(110.0, 340.0, d));
        vOffset = uv * 2.0 - 1.0;
        center.xy += position.xy;
        gl_Position = projectionMatrix * center;
      }`,
    fragmentShader: `
      uniform vec3 uLampColor;
      varying vec2 vOffset;
      varying float vFade;
      void main() {
        vec2 sq = vOffset * vOffset;
        float r2 = sq.x + sq.y;
        float core = exp(-32.0 * r2);
        float scatter = exp(-5.0 * r2);
        float flare = exp(-3.0 * sq.x - 65.0 * sq.y);
        float weight = vFade * (1.0 - smoothstep(0.55, 1.0, r2));
        gl_FragColor = vec4(uLampColor, weight * (0.60 * core + 0.135 * scatter + 0.17 * flare));
        #include <colorspace_fragment>
      }`,
  });
}

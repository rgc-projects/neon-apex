import * as THREE from 'three';
import type { TrackTheme } from '../../types';
import { resolveTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';

const varyings = `
  varying highp vec2 vParcel;
  flat varying highp vec2 vFoundation;
  flat varying float vDeck;
`;

/** Instanced unit boxes only. The street shader ends at the physical quay edge. */
export class CityGroundMaterial extends THREE.MeshStandardMaterial {
  constructor(
    aerial: AerialPerspectiveConfig,
    parcelScale: number,
    lampColor = 0xffb569,
    theme: TrackTheme = 'city'
  ) {
    super({ color: 0x394354, roughness: 0.78, metalness: 0.12, precision: 'highp' });
    const limit = resolveTrackPhotometry(theme).cityGroundLimit;
    this.onBeforeCompile = shader => {
      shader.uniforms.uParcelScale = { value: parcelScale };
      shader.uniforms.uStreetLamp = { value: new THREE.Color(lampColor) };
      shader.uniforms.uGroundLimit = { value: new THREE.Vector2(limit.knee, limit.ceiling) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uParcelScale;\n' + varyings)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec2 extent = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz));
          vParcel = position.xz * extent;
          vFoundation = 0.5 * extent / uParcelScale;
          vDeck = normal.y;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${PHOTOMETRY_GLSL}\nuniform vec3 uStreetLamp;\nuniform vec2 uGroundLimit;\n` + varyings)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (vDeck > 0.5) {
            vec2 gap = abs(vParcel) - vFoundation;
            float dist = length(max(gap, vec2(0.0)));
            vec2 aa = max(fwidth(vParcel), vec2(0.01));
            // Align the last intersection with the service road around each podium.
            vec2 street = abs(mod(gap - 4.8 + 14.0, 28.0) - 14.0);
            vec2 road = 1.0 - smoothstep(vec2(2.5) - aa, vec2(2.5) + aa, street);
            float contact = smoothstep(0.0, 1.4, dist);
            diffuseColor.rgb *= (0.42 + 0.58 * contact) * (1.0 - 0.57 * max(road.x, road.y));
            float pool = exp(-0.071 * dot(street, street));
            float spill = exp(-0.47 * dist) * (0.24 + 0.76 * contact);
            float horizon = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            float detail = 1.0 - smoothstep(3.0, 14.0, max(aa.x, aa.y));
            vec3 groundGlow = vec3(0.0);
            #ifdef SERVICE_GRID
              // Crisp curb lines, loading bays and staggered service-lane reflectors.
              vec2 curb = 1.0 - smoothstep(vec2(0.085), vec2(0.085) + aa, abs(street - 2.65));
              vec2 mark = 1.0 - smoothstep(vec2(0.09), vec2(0.09) + aa, street);
              vec2 dash = step(vec2(0.6), fract(vParcel.yx / 4.0));
              float lane = max(road.x, road.y);
              float stripe = dot(mark, dash) + 0.53 * (curb.x + curb.y);
              float lines = stripe * (1.0 - smoothstep(0.16, 1.2, max(aa.x, aa.y)));
              groundGlow = vec3(0.43, 0.69, 1.0) * (0.010 + 0.055 * lines)
                + uStreetLamp * (0.008 + 0.030 * lane + 0.070 * spill + 0.28 * pool) * detail;
            #else
              groundGlow = uStreetLamp * (0.018 + 0.032 * horizon +
                mix(0.05, 0.36 * pool + 0.22 * spill, detail));
            #endif
            totalEmissiveRadiance += limitLuminance(groundGlow, uGroundLimit.x, uGroundLimit.y);
          } else {
            diffuseColor.rgb *= 0.48;
          }`);
    };
    applyAerialPerspective(this, aerial, undefined, 'city_ground_v2');
  }
}

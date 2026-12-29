import * as THREE from 'three';
import { getTrackLighting, urbanSkyGrade } from '../lighting/WorldLighting';

// Shared angular field for the inside of the dome and the reflected wave ray.
// Integer azimuth frequencies keep the panorama seam continuous as it drifts.
export const nightSky = `
  ${urbanSkyGrade}
  #ifdef ARCTIC
  vec3 curtain(float az, float elevation, float t, float phase) {
    float a = az + phase + 0.014 * t;
    float wave = sin(3.0 * a + 0.09 * t) + 0.44 * sin(7.0 * a - 0.13 * t);
    float fold = a + 0.11 * wave + 0.032 * sin(18.0 * a + wave + t * 0.09);
    float base = 0.18 + phase * 0.055 + 0.068 * wave + 0.027 * sin(15.0 * fold);
    float h = elevation - base;
    float u = fold + 0.071 * h;
    float rays = 0.60 + 0.17 * sin(114.0 * u + wave) + 0.12 * sin(243.0 * u - t * 0.25)
               + 0.09 * sin(481.0 * u + 8.0 * wave);
    float arc = 0.50 + 0.50 * cos(5.0 * fold + t * 0.08);
    float skirt = smoothstep(-0.033, 0.008, h) * exp(-max(h, 0.0) * (7.0 + 8.0 * arc));
    float haze = exp(-abs(h) * 14.0);
    vec3 hue = mix(vec3(0.014, 0.87, 0.42), vec3(0.018, 0.52, 0.73), arc);
    hue = mix(hue, vec3(0.53, 0.074, 0.74), smoothstep(0.03, 0.22, h + 0.047 * phase));
    return hue * (skirt * rays + 0.14 * haze) * (0.21 + 0.63 * arc);
  }
  #endif

  vec3 polarSky(vec3 sky, vec3 dir, float v, vec3 moon, float t) {
    vec3 light = urbanSky(sky, v) * vec3(0.55, 0.58, 0.64);
    float d = length(dir - moon);
    light += vec3(0.56, 0.82, 1.0) * (3.2 * (1.0 - smoothstep(0.013, 0.016, d))
      + 0.13 * exp(-d * 14.0) + 0.31 * exp(-d * 58.0));
    #ifdef ARCTIC
      float az = atan(dir.z, -dir.x);
      light += curtain(az, dir.y, t, 0.0) + 0.74 * curtain(az, dir.y, -0.71 * t, 1.9)
             + 0.42 * curtain(az, dir.y, t * 0.48, 3.6);
    #endif
    return light;
  }`;

export function installNightSky(material: THREE.MeshBasicMaterial, theme: 'fjord' | 'coaster') {
  // Render last among opaque draws, shading only sky pixels that survived depth testing.
  material.depthTest = true;
  const clock = { value: 0 };
  material.defines = theme === 'fjord' ? { ARCTIC: 1 } : {};
  material.onBeforeCompile = shader => {
    shader.uniforms.uSkyTime = clock;
    shader.uniforms.uMoon = { value: getTrackLighting(theme).sunDir };
    shader.vertexShader = 'varying vec3 vSkyDir;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvSkyDir = position;').replace('#include <project_vertex>',
      '#include <project_vertex>\ngl_Position.z = gl_Position.w;');
    shader.fragmentShader = nightSky + `
      varying vec3 vSkyDir;
      uniform vec3 uMoon;
      uniform float uSkyTime;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 skyDir = normalize(vSkyDir);
      diffuseColor.rgb = polarSky(diffuseColor.rgb, skyDir, vMapUv.y, uMoon, uSkyTime);
      // A sparse, subpixel-filtered star field over the photographic panorama.
      vec2 cell = vMapUv * vec2(1450.0, 725.0);
      vec3 hash = fract(floor(cell).xyx * vec3(0.1031, 0.1030, 0.0973));
      hash += dot(hash, hash.yzx + 33.33);
      vec3 seed = fract((hash.xxy + hash.yzz) * hash.zyx);
      float star = length(fract(cell) - (0.24 + 0.52 * seed.xy));
      diffuseColor.rgb += vec3(0.79, 0.89, 1.0) * smoothstep(0.966, 1.0, seed.z)
        * exp(-star * star * 31.0) * smoothstep(0.01, 0.16, skyDir.y);
    `);
  };
  material.customProgramCacheKey = () => 'midnight_' + theme;
  return clock;
}

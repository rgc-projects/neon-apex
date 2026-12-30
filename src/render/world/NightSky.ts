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

/**
 * Shared procedural moonlit night clouds + crisp multi-scale starfield GLSL helper
 * for alpine touge (`akina`, `mountain`) and metropolitan night skies (`city`, `tunnel`).
 * Leaves horizon pixels (`dir.y <= 0.04`) strictly untouched so water/horizon convergence stays < 1.25:1.
 */
export const NIGHT_CLOUD_STARS_GLSL = /* glsl */ `
float nightSkyHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float nightSkyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(nightSkyHash(i), nightSkyHash(i + vec2(1.0, 0.0)), u.x),
    mix(nightSkyHash(i + vec2(0.0, 1.0)), nightSkyHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float nightCloudFbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * nightSkyNoise(p);
    p = rot * p * 2.03 + vec2(17.3, 9.1);
    a *= 0.50;
  }
  return v;
}

vec3 applyMoonlitNightCloudsAndStars(
  vec3 baseSky,
  vec3 dir,
  vec2 uv,
  vec3 moonDir,
  float t,
  float starGain,
  float cloudGain,
  vec3 cloudBaseCol,
  vec3 cloudRimCol
) {
  float skyMask = smoothstep(0.035, 0.22, dir.y);
  if (skyMask <= 0.001) return baseSky;

  // Dome-projected drifting nocturnal cloud deck with moonlight silver-rim scattering
  vec2 cloudUv = dir.xz / (dir.y + 0.26) * 0.95 + vec2(t * 0.0045, -t * 0.0022);
  float n1 = nightCloudFbm(cloudUv);
  float n2 = nightCloudFbm(cloudUv * 2.15 + vec2(4.2, -2.7));
  float wisps = smoothstep(0.42, 0.82, n1 * 0.72 + n2 * 0.28);
  float cloudAlpha = wisps * skyMask * cloudGain;

  float moonAlign = max(dot(dir, moonDir), 0.0);
  float silverRim = pow(moonAlign, 6.0) * (1.0 - smoothstep(0.55, 0.95, wisps));
  vec3 cloudLit = cloudBaseCol * (0.55 + 0.45 * n2) + cloudRimCol * (0.35 * pow(moonAlign, 3.0) + 1.15 * silverRim);

  // Crisp 2-octave subpixel starfield occluded naturally behind thicker clouds
  float clearSky = (1.0 - cloudAlpha * 0.92) * skyMask;
  vec2 c1 = uv * vec2(1280.0, 640.0);
  vec3 h1 = fract(floor(c1).xyx * vec3(0.1031, 0.1030, 0.0973));
  h1 += dot(h1, h1.yzx + 33.33);
  vec3 s1 = fract((h1.xxy + h1.yzz) * h1.zyx);
  float d1 = length(fract(c1) - (0.24 + 0.52 * s1.xy));
  float brightStar = smoothstep(0.968, 1.0, s1.z) * exp(-d1 * d1 * 34.0);
  vec3 starTint = mix(vec3(0.84, 0.91, 1.0), vec3(1.0, 0.93, 0.82), s1.x);

  vec2 c2 = uv * vec2(2200.0, 1100.0);
  vec3 h2 = fract(floor(c2).xyx * vec3(0.131, 0.107, 0.091));
  h2 += dot(h2, h2.yzx + 19.19);
  vec3 s2 = fract((h2.xxy + h2.yzz) * h2.zyx);
  float d2 = length(fract(c2) - (0.25 + 0.50 * s2.xy));
  float fineStar = smoothstep(0.955, 1.0, s2.z) * exp(-d2 * d2 * 40.0) * 0.42;

  vec3 stars = (starTint * brightStar + vec3(0.75, 0.86, 1.0) * fineStar) * clearSky * starGain;

  // Subtle milky-way stardust ribbon arching high overhead on clear alpine nights
  float mwBand = exp(-pow((dir.x * 0.65 - dir.z * 0.76 + 0.12), 2.0) * 6.5) * smoothstep(0.20, 0.65, dir.y);
  vec3 mw = vec3(0.012, 0.019, 0.036) * mwBand * (0.65 + 0.35 * n2) * clearSky * starGain;

  vec3 skyWithStars = baseSky + stars + mw;
  return mix(skyWithStars, max(skyWithStars, cloudLit), cloudAlpha);
}
`;

export function installTougeNightSky(material: THREE.MeshBasicMaterial, theme: 'akina' | 'mountain') {
  const clock = { value: 0 };
  material.onBeforeCompile = shader => {
    shader.uniforms.uSkyTime = clock;
    shader.uniforms.uMoon = { value: getTrackLighting(theme).sunDir };
    shader.vertexShader = 'varying vec3 vSkyDir;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvSkyDir = position;');
    shader.fragmentShader = urbanSkyGrade + '\n' + NIGHT_CLOUD_STARS_GLSL + `
      varying vec3 vSkyDir;
      uniform vec3 uMoon;
      uniform float uSkyTime;
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 skyDir = normalize(vSkyDir);
      vec3 base = urbanSky(diffuseColor.rgb, vMapUv.y) * vec3(0.88, 0.94, 1.08);
      // Crisp silver moon disc + atmospheric alpine moon halo
      float md = length(skyDir - uMoon);
      base += vec3(0.76, 0.88, 1.0) * (2.6 * (1.0 - smoothstep(0.014, 0.018, md))
        + 0.10 * exp(-md * 12.0) + 0.24 * exp(-md * 48.0));
      diffuseColor.rgb = applyMoonlitNightCloudsAndStars(
        base, skyDir, vMapUv, uMoon, uSkyTime,
        0.76, 0.68,
        vec3(0.045, 0.078, 0.145),
        vec3(0.18, 0.27, 0.42)
      );
    `);
  };
  material.customProgramCacheKey = () => 'touge_night_sky_v2_' + theme;
  return clock;
}

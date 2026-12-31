import { nightSky } from './NightSky';
import * as THREE from 'three';
import { createSeededRandom } from '../../utils/math';
import type { TrackTheme } from '../../types';
import { resolveTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { getTrackLighting, urbanSkyGrade } from '../lighting/WorldLighting';
import { URBAN_ATMOSPHERE_FUNCTIONS_GLSL } from './UrbanAtmosphere';

const palette: Partial<Record<TrackTheme, [number, number]>> = {
  dune: [0x095f6e, 0x45cdd6],
  sakura: [0x0e4d8a, 0x62b4f6],
  manx: [0x0a2e45, 0x35698a],
  nujiang: [0x0c5968, 0x54b3bc],
  akina: [0x04101e, 0x1b3759],
  island: [0x0a384b, 0x4d8299],
  bridge: [0x082d46, 0x457396],
  fjord: [0x031322, 0x153655],
  city: [0x030f21, 0x10335c],
  coaster: [0x050d20, 0x201d45],
};

// Periodic wave slopes. Integer wave vectors join at the tile boundaries.
// Bake once on the CPU so both moving bands cost just two filtered reads.
let slopes: Uint8Array<ArrayBuffer> | undefined;
export function createWaveNormal(): THREE.DataTexture {
  const size = 256;
  if (!slopes) {
    const random = createSeededRandom(4781);
    const sum = new Float32Array(size * size * 2);
    const sine = Float32Array.from({ length: size }, (_, i) => Math.sin(i * 2 * Math.PI / size));
    for (let i = 0; i < 40; i++) {
      const frequency = 4 + i;
      const angle = random() * Math.PI;
      const dx = Math.round(Math.cos(angle) * frequency);
      const dy = Math.round(Math.sin(angle) * frequency);
      const weight = 16 / (frequency * (1 + i * 0.055));
      const phase = Math.floor(random() * size);
      for (let y = 0, k = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const wave = sine[(phase + x * dx + y * dy) & (size - 1)] * weight;
          sum[k++] += wave * dx;
          sum[k++] += wave * dy;
        }
      }
    }
    slopes = Uint8Array.from(sum, value => THREE.MathUtils.clamp(128 + value, 0, 255));
  }
  const normal = new THREE.DataTexture(slopes, size, size, THREE.RGFormat);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.generateMipmaps = true;
  normal.minFilter = THREE.LinearMipmapLinearFilter;
  normal.magFilter = THREE.LinearFilter;
  normal.needsUpdate = true;
  return normal;
}

/** Two wave bands share one mipmapped normal texture. The scenery owns both textures. */
export class WaterMaterial extends THREE.ShaderMaterial {
  constructor(theme: TrackTheme, normal: THREE.Texture, sky: THREE.Texture) {
    const light = getTrackLighting(theme);
    const reflLimit = resolveTrackPhotometry(theme).waterReflectionLimit;
    const [deep, reflection] = palette[theme] ?? palette.city!;
    super({
      defines: theme === 'bridge' || theme === 'island' ? { REFLECT_SKY: 1, BAY: 1 }
        : theme === 'fjord' ? { REFLECT_SKY: 1, ARCTIC: 1 }
        : theme === 'coaster' ? { REFLECT_SKY: 1, STAR_PORT: 1 }
        : theme === 'city' ? { REFLECT_SKY: 1, MARINA: 1 }
        : ['dune', 'sakura', 'akina'].includes(theme) ? { REFLECT_SKY: 1 } : {},
      uniforms: {
        waves: { value: normal },
        skyMap: { value: sky },
        skyTransform: { value: sky.matrix },
        deepColor: { value: new THREE.Color(deep) },
        skyColor: { value: new THREE.Color(reflection) },
        sunDir: { value: light.sunDir },
        sunColor: { value: new THREE.Color(light.sunColor).multiplyScalar(light.sunIntensity) },
        reflLimit: { value: new THREE.Vector2(reflLimit.knee, reflLimit.ceiling) },
        time: { value: 0 },
        flow: { value: theme === 'nujiang' ? 1.85 : theme === 'akina' ? 0.48 : 1 },
      },
      vertexShader: `
        varying vec3 waterPos;
        void main() {
          waterPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(waterPos, 1.0);
        }`,
      fragmentShader: `
        ${PHOTOMETRY_GLSL}
        #if defined(ARCTIC) || defined(STAR_PORT)
          ${nightSky}
        #elif defined(MARINA)
          ${urbanSkyGrade}
          ${URBAN_ATMOSPHERE_FUNCTIONS_GLSL}
        #endif
        uniform sampler2D waves, skyMap;
        uniform mat3 skyTransform;
        uniform vec3 deepColor, skyColor, sunDir, sunColor;
        uniform vec2 reflLimit;
        uniform float time, flow;
        varying vec3 waterPos;
        void main() {
          vec3 eye = cameraPosition - waterPos;
          float dist = max(length(eye), 0.001);
          vec3 V = eye / dist;
          float detail = 1.0 - smoothstep(65.0, 920.0, dist);
          vec2 uv = waterPos.xz / 24.0;
          uv += 0.095 * sin(uv.yx * vec2(1.17, 1.63) + time * 0.21);
          vec2 a = texture2D(waves, uv + vec2(0.018, 0.027) * time * flow).rg;
          mat2 rotate = mat2(0.6, 0.8, -0.8, 0.6);
          vec2 b = texture2D(waves, rotate * uv * 0.57 + vec2(0.011, -0.009) * time).rg;
          vec2 slope = (a - 0.5 + (b - 0.5) * rotate * 0.84) * detail;
          #if defined(ARCTIC) || defined(STAR_PORT)
            slope *= 0.38;
          #endif
          vec3 N = normalize(vec3(slope.x, 1.0, slope.y));
          float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
          vec3 water = mix(deepColor, skyColor, fresnel);
          float highlight = clamp(dot(N, normalize(V + sunDir)), 0.0, 1.0);
          water += sunColor * detail * (1.8 * pow(highlight, 380.0) + 0.14 * pow(highlight, 42.0));

          // Match the inside of the sky sphere, including mirrored HDRI panoramas.
          // Blend before tone mapping. The angular fade covers shallow viewing angles.
          vec2 skyUv = vec2(atan(-V.z, V.x) * 0.15915494, 0.5 - asin(clamp(V.y, 0.0, 1.0)) * 0.31830989);
          skyUv.x = fract(skyUv.x);
          vec3 mist = texture2D(skyMap, (skyTransform * vec3(skyUv, 1.0)).xy).rgb;
          #ifdef REFLECT_SKY
            vec3 R = reflect(-V, N);
            vec2 reflectedUv = vec2(fract(atan(R.z, -R.x) * 0.15915494),
              0.5 + asin(clamp(R.y, 0.0, 1.0)) * 0.31830989);
            vec3 reflectedSky = texture2D(skyMap, (skyTransform * vec3(reflectedUv, 1.0)).xy).rgb;
            #if defined(ARCTIC) || defined(STAR_PORT)
              mist = urbanSky(mist, skyUv.y) * vec3(0.55, 0.58, 0.64);
              reflectedSky = polarSky(reflectedSky, R, reflectedUv.y, sunDir, time);
            #elif defined(MARINA)
              vec3 horizonDir = normalize(vec3(-V.x, max(0.0, V.y), -V.z));
              mist = urbanSkyWithAtmosphere(mist, horizonDir, 0.5);
              reflectedSky = urbanSkyWithAtmosphere(reflectedSky, normalize(R), reflectedUv.y);
            #endif
            reflectedSky = limitLuminance(reflectedSky, reflLimit.x, reflLimit.y);
            water = mix(water, reflectedSky, 0.13 + 0.56 * fresnel);
          #endif
          #ifdef MARINA
            float haze = max(smoothstep(360.0, 1750.0, dist), 1.0 - smoothstep(0.0, 0.068, V.y));
          #else
            float haze = max(smoothstep(340.0, 1650.0, dist), 1.0 - smoothstep(0.0, 0.045, V.y));
          #endif
          #ifdef MARINA
            // Broken, vertical glints from warm quay lights over the two moving wave bands.
            float bearing = atan(R.z, -R.x);
            float glint = pow(0.5 + 0.5 * cos(92.0 * bearing), 14.0);
            float row = smoothstep(0.25, 0.9, cos(bearing * 17.0 + 0.35));
            water += vec3(0.53, 0.24, 0.065) * glint * row * detail * fresnel;
          #endif
          #ifdef STAR_PORT
            // Ripples scatter the two neon rims around the actual bearing of the pier.
            vec2 pier = vec2(-225.0, -560.0) - waterPos.xz;
            float along = dot(pier, R.xz);
            float crossRay = dot(pier, vec2(-R.z, R.x));
            float rim = length(vec2(crossRay, along * R.y - 88.0));
            float wheel = (1.0 - smoothstep(1.0, 8.0, abs(rim - 72.0))) * step(0.0, along);
            float az = atan(R.z, -R.x);
            float lines = pow(0.5 + 0.5 * sin(87.0 * az + 3.1 * cos(18.0 * az)), 12.0);
            vec3 neon = mix(vec3(1.0, 0.022, 0.31), vec3(0.015, 0.59, 0.93), smoothstep(-0.5, 0.5, sin(19.0 * az)));
            water += (neon * 0.32 * lines * fresnel + vec3(0.58, 0.18, 0.49) * wheel) * detail;
          #endif
          #ifdef BAY
            float sunBearing = max(0.0, dot(normalize(-V.xz), normalize(sunDir.xz)));
            float sunsetPath = pow(sunBearing, 10.0) * (0.55 + 0.45 * detail);
            float sunsetBroad = pow(sunBearing, 3.8);
            vec3 bayGold = vec3(0.46, 0.20, 0.042) * sunsetPath * fresnel
              + vec3(0.20, 0.095, 0.028) * sunsetBroad * fresnel;
            water += limitLuminance(bayGold, reflLimit.x * 0.75, reflLimit.y * 0.85);
            haze *= 0.68;
          #endif
          gl_FragColor = vec4(mix(water, mist, haze), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.userData.preserveShader = true;
  }

  customProgramCacheKey(): string { return 'water_v3'; }

  setSky(sky: THREE.Texture): void {
    this.uniforms.skyMap.value = sky;
    this.uniforms.skyTransform.value = sky.matrix;
  }

  update(elapsed: number): void {
    this.uniforms.time.value = elapsed;
  }
}

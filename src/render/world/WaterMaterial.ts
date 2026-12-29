import * as THREE from 'three';
import { createSeededRandom } from '../../utils/math';
import type { TrackTheme } from '../../types';
import { getTrackLighting } from '../lighting/WorldLighting';

const palette: Partial<Record<TrackTheme, [number, number]>> = {
  dune: [0x095f6e, 0x45cdd6],
  sakura: [0x0e4d8a, 0x62b4f6],
  manx: [0x0a2e45, 0x35698a],
  nujiang: [0x0c5968, 0x54b3bc],
  akina: [0x04101e, 0x1b3759],
  island: [0x061b2d, 0x384968],
  bridge: [0x06182b, 0x354566],
  fjord: [0x061b30, 0x326387],
  city: [0x050d21, 0x21375d],
  coaster: [0x070d26, 0x352966],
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
    const [deep, reflection] = palette[theme] ?? palette.city!;
    super({
      defines: theme === 'bridge' || theme === 'island' ? { REFLECT_SKY: 1, BAY: 1 }
        : ['dune', 'sakura', 'akina'].includes(theme) ? { REFLECT_SKY: 1 } : {},
      uniforms: {
        waves: { value: normal },
        skyMap: { value: sky },
        skyTransform: { value: sky.matrix },
        deepColor: { value: new THREE.Color(deep) },
        skyColor: { value: new THREE.Color(reflection) },
        sunDir: { value: light.sunDir },
        sunColor: { value: new THREE.Color(light.sunColor).multiplyScalar(light.sunIntensity) },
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
        uniform sampler2D waves, skyMap;
        uniform mat3 skyTransform;
        uniform vec3 deepColor, skyColor, sunDir, sunColor;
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
            water = mix(water, reflectedSky, 0.13 + 0.56 * fresnel);
          #endif
          float haze = max(smoothstep(340.0, 1650.0, dist), 1.0 - smoothstep(0.0, 0.045, V.y));
          #ifdef BAY
            float sunset = pow(max(0.0, dot(normalize(-V.xz), normalize(sunDir.xz))), 6.0);
            water += vec3(0.35, 0.124, 0.031) * sunset * fresnel;
            haze *= 0.72;
          #endif
          gl_FragColor = vec4(mix(water, mist, haze), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.userData.preserveShader = true;
  }

  customProgramCacheKey(): string { return 'water_v1'; }

  setSky(sky: THREE.Texture): void {
    this.uniforms.skyMap.value = sky;
    this.uniforms.skyTransform.value = sky.matrix;
  }

  update(elapsed: number): void {
    this.uniforms.time.value = elapsed;
  }
}

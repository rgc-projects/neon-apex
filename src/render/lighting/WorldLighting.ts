import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { TrackTheme } from '../../types';
import { createProceduralEnvMap } from '../../utils/textures';
import { resolveLightingRegime } from './PhotometryResolver';
import { GLOBAL_PHOTOMETRY_INVARIANTS } from './PhotometrySpec';

export interface TrackLightingProfile {
  readonly sunDir: THREE.Vector3;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly skyColor: number;
  readonly groundColor: number;
  readonly hemiIntensity: number;
  readonly rimColor: number;
  readonly rimIntensity: number;
  readonly exposure: number;
  readonly envIntensity: number;
  readonly hdriPath?: string;
  readonly skyPath?: string;
}

function envPath(file: string): string {
  if (typeof window === 'undefined') return `./world/env/${file}`;
  return `${import.meta.env.BASE_URL}world/env/${file}`;
}

// Attenuate the bright photographic horizon in linear space, preserving the
// high-altitude stars. The marina samples exactly the same graded panorama.
export const urbanSkyGrade = `
  vec3 urbanSky(vec3 sky, float v) {
    float altitude = smoothstep(0.5, 0.64, v);
    vec3 limit = vec3(0.035, 0.076, 0.185);
    vec3 graded = sky * mix(vec3(0.06, 0.10, 0.24), vec3(0.94), altitude);
    return mix(graded * limit / (graded + limit), graded, smoothstep(0.61, 0.73, v))
      + vec3(0.008, 0.015, 0.043) * (1.0 - altitude);
  }`;

// Directions point toward the sun. Match the panoramas' bright azimuth, lifting
// the overcast Manx key above the horizon for legible road shadows.
const profiles: Record<TrackTheme, TrackLightingProfile> = {
  bridge: {
    // Azimuth -117.95 deg (left-front 28 deg on bridge -Z straight, exact px=176 center on sunset-bay.hdr)
    sunDir: new THREE.Vector3(-0.433519, 0.38, -0.817106).normalize(), sunColor: 0xffb46b, sunIntensity: 1.24,
    skyColor: 0x4c78b0, groundColor: 0x16273d, hemiIntensity: 0.38,
    rimColor: 0xffcfa0, rimIntensity: 0.42, exposure: 1.01, envIntensity: 0.34,
    hdriPath: envPath('sunset-bay.hdr'), skyPath: envPath('sunset-bay-sky.webp'),
  },
  island: {
    sunDir: new THREE.Vector3(-0.433519, 0.38, -0.817106).normalize(), sunColor: 0xffb870, sunIntensity: 1.23,
    skyColor: 0x5280b8, groundColor: 0x182b42, hemiIntensity: 0.39,
    rimColor: 0xffcca0, rimIntensity: 0.42, exposure: 1.01, envIntensity: 0.36,
    hdriPath: envPath('sunset-bay.hdr'), skyPath: envPath('sunset-bay-sky.webp'),
  },
  nujiang: {
    sunDir: new THREE.Vector3(0.481, 0.803, 0.352).normalize(), sunColor: 0xffe8be, sunIntensity: 3.65,
    skyColor: 0x9fceff, groundColor: 0x583e2b, hemiIntensity: 0.92,
    rimColor: 0x98c9fd, rimIntensity: 0.32, exposure: 1.16, envIntensity: 0.62,
    hdriPath: envPath('nujiang.hdr'), skyPath: envPath('nujiang-sky.webp'),
  },
  manx: {
    sunDir: new THREE.Vector3(0.76, 0.50, 0.65).normalize(), sunColor: 0xffe2aa, sunIntensity: 3.45,
    skyColor: 0xa8caff, groundColor: 0x304a33, hemiIntensity: 1.02,
    rimColor: 0x98c9fd, rimIntensity: 0.32, exposure: 1.16, envIntensity: 0.68,
    hdriPath: envPath('manx.hdr'), skyPath: envPath('manx-sky.webp'),
  },
  fjord: {
    sunDir: new THREE.Vector3(0.78502, 0.42, 0.57109).normalize(), sunColor: 0x9edfff, sunIntensity: 1.02,
    skyColor: 0x30537a, groundColor: 0x0c182a, hemiIntensity: 0.40,
    rimColor: 0x6feada, rimIntensity: 0.57, exposure: 1.00, envIntensity: 0.31,
    hdriPath: envPath('touge-night.hdr'), skyPath: envPath('touge-night-sky.webp'),
  },
  coaster: {
    sunDir: new THREE.Vector3(0.78502, 0.42, 0.57109).normalize(), sunColor: 0xa5bfff, sunIntensity: 0.94,
    skyColor: 0x2c376c, groundColor: 0x201330, hemiIntensity: 0.38,
    rimColor: 0x60cbff, rimIntensity: 0.62, exposure: 1.00, envIntensity: 0.31,
    hdriPath: envPath('touge-night.hdr'), skyPath: envPath('touge-night-sky.webp'),
  },
  akina: {
    sunDir: new THREE.Vector3(0.78502, 0.42, 0.57109).normalize(), sunColor: 0x9ec4ff, sunIntensity: 0.96,
    skyColor: 0x263f73, groundColor: 0x0c1422, hemiIntensity: 0.36,
    rimColor: 0x7cb6ff, rimIntensity: 0.50, exposure: 1.00, envIntensity: 0.31,
    hdriPath: envPath('touge-night.hdr'), skyPath: envPath('touge-night-sky.webp'),
  },
  tunnel: {
    sunDir: new THREE.Vector3(0.78502, 0.42, 0.57109).normalize(), sunColor: 0x91bfff, sunIntensity: 0.86,
    skyColor: 0x253b60, groundColor: 0x101825, hemiIntensity: 0.35,
    rimColor: 0x6aceff, rimIntensity: 0.56, exposure: 0.99, envIntensity: 0.28,
    hdriPath: envPath('touge-night.hdr'), skyPath: envPath('touge-night-sky.webp'),
  },
  mountain: {
    sunDir: new THREE.Vector3(0.78502, 0.42, 0.57109).normalize(), sunColor: 0x9ec4ff, sunIntensity: 0.90,
    skyColor: 0x243b6b, groundColor: 0x0b1220, hemiIntensity: 0.34,
    rimColor: 0x78b0ff, rimIntensity: 0.48, exposure: 0.99, envIntensity: 0.29,
    hdriPath: envPath('touge-night.hdr'), skyPath: envPath('touge-night-sky.webp'),
  },
  canyon: {
    sunDir: new THREE.Vector3(0.59077, 0.68285, 0.42978).normalize(), sunColor: 0xfff0cc, sunIntensity: 3.55,
    skyColor: 0x9bd2ff, groundColor: 0xb86436, hemiIntensity: 0.90,
    rimColor: 0xa8d4ff, rimIntensity: 0.30, exposure: 1.15, envIntensity: 0.60,
    hdriPath: envPath('canyon.hdr'), skyPath: envPath('canyon-sky.webp'),
  },
  dune: {
    sunDir: new THREE.Vector3(0.61070, 0.65549, 0.44427).normalize(), sunColor: 0xfff4d4, sunIntensity: 3.50,
    skyColor: 0x9ad8ff, groundColor: 0xc99346, hemiIntensity: 0.88,
    rimColor: 0x7dd3fc, rimIntensity: 0.28, exposure: 1.14, envIntensity: 0.58,
    hdriPath: envPath('dune.hdr'), skyPath: envPath('dune-sky.webp'),
  },
  sakura: {
    sunDir: new THREE.Vector3(0.59077, 0.68285, 0.42978).normalize(), sunColor: 0xfff7e6, sunIntensity: 3.40,
    skyColor: 0xa8dcff, groundColor: 0x6e9478, hemiIntensity: 0.96,
    rimColor: 0xfbcfe8, rimIntensity: 0.34, exposure: 1.15, envIntensity: 0.62,
    hdriPath: envPath('sakura.hdr'), skyPath: envPath('sakura-sky.webp'),
  },
  city: {
    sunDir: new THREE.Vector3(0.78502, 0.42, 0.57109).normalize(), sunColor: 0xa3c4ff, sunIntensity: 0.90,
    skyColor: 0x2e417a, groundColor: 0x171627, hemiIntensity: 0.36,
    rimColor: 0x80caff, rimIntensity: 0.60, exposure: 1.01, envIntensity: 0.31,
    hdriPath: envPath('touge-night.hdr'), skyPath: envPath('touge-night-sky.webp'),
  },
};

export function getTrackLighting(theme: TrackTheme): TrackLightingProfile {
  return profiles[theme] || profiles.city;
}

export function isDaytimeTrack(theme: TrackTheme): boolean {
  return resolveLightingRegime(theme) === 'DAYLIGHT';
}

const IBL_KNEE = GLOBAL_PHOTOMETRY_INVARIANTS.iblClampKnee;
const IBL_MAX = GLOBAL_PHOTOMETRY_INVARIANTS.iblClampMax;
const IBL_SPAN = IBL_MAX - IBL_KNEE;
const IBL_KNEE_HALF = THREE.DataUtils.toHalfFloat(IBL_KNEE);

/**
 * Soft-compresses extreme sun-disc radiance spikes (65,000–110,000+ in Pure Sky HDRIs)
 * before PMREM integration. Preserve corona radiance and chromaticity while
 * leaving the direct solar highlight to the directional light.
 */
export function clampIblRadiance(texture: THREE.DataTexture): void {
  const raw: unknown = texture.image?.data;
  const isHalf = texture.type === THREE.HalfFloatType && raw instanceof Uint16Array;
  const isFloat = texture.type === THREE.FloatType && raw instanceof Float32Array;
  if (!isHalf && !isFloat) return;
  const halfData = isHalf ? (raw as Uint16Array) : null;
  const floatData = isFloat ? (raw as Float32Array) : null;
  const len = halfData ? halfData.length : floatData!.length;

  for (let i = 0; i < len; i += 4) {
    if (halfData) {
      const hr = halfData[i], hg = halfData[i + 1], hb = halfData[i + 2];
      // Nonnegative binary16 values sort in unsigned bit order.
      if (hr < IBL_KNEE_HALF && hg < IBL_KNEE_HALF && hb < IBL_KNEE_HALF) continue;
    }
    let r = halfData ? THREE.DataUtils.fromHalfFloat(halfData[i]) : floatData![i];
    let g = halfData ? THREE.DataUtils.fromHalfFloat(halfData[i + 1]) : floatData![i + 1];
    let b = halfData ? THREE.DataUtils.fromHalfFloat(halfData[i + 2]) : floatData![i + 2];

    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      r = Number.isFinite(r) ? Math.min(Math.max(r, 0), IBL_MAX) : IBL_MAX;
      g = Number.isFinite(g) ? Math.min(Math.max(g, 0), IBL_MAX) : IBL_MAX;
      b = Number.isFinite(b) ? Math.min(Math.max(b, 0), IBL_MAX) : IBL_MAX;
    } else {
      const peak = Math.max(r, g, b);
      if (peak <= IBL_KNEE) continue;
      const excess = peak - IBL_KNEE;
      const scale = (IBL_KNEE + IBL_SPAN * (excess / (excess + IBL_SPAN))) / peak;
      r *= scale;
      g *= scale;
      b *= scale;
    }
    if (halfData) {
      halfData[i] = THREE.DataUtils.toHalfFloat(r);
      halfData[i + 1] = THREE.DataUtils.toHalfFloat(g);
      halfData[i + 2] = THREE.DataUtils.toHalfFloat(b);
    } else {
      floatData![i] = r;
      floatData![i + 1] = g;
      floatData![i + 2] = b;
    }
  }
}

/** Probe lifetime follows the GL context. */
export class WorldLighting {
  readonly hemisphere = new THREE.HemisphereLight();
  readonly sun = new THREE.DirectionalLight();
  readonly rim = new THREE.DirectionalLight();
  private profile = profiles.city;
  private fallback: THREE.WebGLRenderTarget | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private readonly probes = new Map<string, THREE.WebGLRenderTarget>();
  private readonly pending = new Map<string, Promise<void>>();
  private generator?: THREE.PMREMGenerator;
  private generation = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {
    this.rim.position.set(-140, 175, -85);
    scene.add(this.hemisphere, this.sun, this.sun.target, this.rim);
    this.apply(this.profile);
  }

  get environment(): THREE.Texture | null {
    return this.envTarget?.texture ?? this.fallback?.texture ?? null;
  }

  apply(profile: TrackLightingProfile): void {
    this.profile = profile;
    this.hemisphere.color.setHex(profile.skyColor);
    this.hemisphere.groundColor.setHex(profile.groundColor);
    this.hemisphere.intensity = profile.hemiIntensity;
    this.sun.color.setHex(profile.sunColor);
    this.sun.intensity = profile.sunIntensity;
    this.sun.position.copy(this.sun.target.position).addScaledVector(profile.sunDir, 140);
    this.rim.color.setHex(profile.rimColor);
    this.rim.intensity = profile.rimIntensity;
    this.scene.environmentIntensity = profile.envIntensity;
    if (typeof window === 'undefined') return;
    if (!this.fallback) this.fallback = createProceduralEnvMap(this.renderer);
    const path = profile.hdriPath;
    this.envTarget = path ? this.probes.get(path) ?? null : null;
    this.scene.environment = this.environment;
    this.preload(profile);
  }

  preload(profile: TrackLightingProfile): void {
    const path = profile.hdriPath;
    if (typeof window === 'undefined' || !path || this.probes.has(path) || this.pending.has(path)) return;
    const generation = this.generation;
    this.pending.set(path, this.loadEnvironment(path, generation).finally(() => {
      if (generation === this.generation) this.pending.delete(path);
    }));
  }

  get environmentReady(): Promise<void> {
    return this.pending.get(this.profile.hdriPath ?? '') ?? Promise.resolve();
  }

  private async loadEnvironment(path: string, generation: number): Promise<void> {
    let source: THREE.DataTexture | undefined;
    try {
      if (!this.generator) {
        this.generator = new THREE.PMREMGenerator(this.renderer);
        this.generator.compileEquirectangularShader();
      }
      source = await new RGBELoader().loadAsync(path);
      if (generation !== this.generation) return;
      clampIblRadiance(source);
      const target = this.generator.fromEquirectangular(source);
      this.probes.set(path, target);
      // A new track or a studio backdrop may have taken over during decoding.
      if (this.profile.hdriPath !== path) return;
      this.envTarget = target;
      if (this.scene.environment === this.fallback?.texture) this.scene.environment = target.texture;
    } catch (error) {
      if (generation === this.generation) console.warn('Using procedural track reflections', error);
    } finally {
      source?.dispose();
    }
  }

  invalidate(): void {
    ++this.generation;
    this.scene.environment = null;
    this.pending.clear();
    for (const probe of this.probes.values()) probe.dispose();
    this.probes.clear();
    this.generator?.dispose();
    this.generator = undefined;
    this.fallback?.dispose();
    this.envTarget = this.fallback = null;
  }

  restore(): void {
    this.apply(this.profile);
  }

  dispose(): void {
    this.invalidate();
    this.scene.remove(this.hemisphere, this.sun, this.sun.target, this.rim);
  }
}

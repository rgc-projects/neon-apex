import * as THREE from 'three';
import type { QualityPreset } from '../../settings/SettingsManager';

const dayTiers = {
  ultra: { size: 1536, coverage: 84 },
  high: { size: 1024, coverage: 68 },
  medium: { size: 1024, coverage: 56 },
};

const nightTiers = {
  ultra: { size: 1024, coverage: 64 },
  high: { size: 1024, coverage: 56 },
  medium: { size: 512, coverage: 48 },
};

const SHOWCASE_COVERAGE = 30;
const TRACK_NEAR = 5;
const TRACK_FAR = 280;
const SHOWCASE_NEAR = 60;
const SHOWCASE_FAR = 220;

/**
 * Computes texel-scaled shadow biases for Three.js PCFSoftShadowMap.
 * PCFSoftShadowMap's 9-tap bilinear filter reaches +/-1.5 texels (2.12 texel diagonal);
 * scaling normalBias to 2.25 * texelSize prevents self-shadowing acne on curved car hoods
 * across all quality tiers and grazing sun elevations without detaching grounded shadows.
 */
export function computeShadowBiases(
  coverage: number,
  mapSize: number,
  near: number,
  far: number,
  directionY = 1
): {
  texelSize: number;
  bias: number;
  normalBias: number;
} {
  const safeSize = Math.max(256, mapSize);
  const texelSize = coverage / safeSize;
  const depthSpan = Math.max(1, far - near);
  // Bounded slope compensation for grazing dusk/night sun elevations (e.g. ~22 deg -> +0.51 texel).
  const grazing = 1 - THREE.MathUtils.smoothstep(Math.abs(directionY), 0.32, 0.62);
  return {
    texelSize,
    bias: -Math.min(0.0004, (texelSize * (0.25 + 0.20 * grazing)) / depthSpan),
    normalBias: Math.max(0.02, texelSize * (2.25 + 0.55 * grazing)),
  };
}

/** A fixed light basis keeps the texel grid anchored to the world as the racer moves. */
export class SunShadowController {
  private readonly direction = new THREE.Vector3();
  private readonly lightToWorld = new THREE.Matrix4();
  private readonly worldToLight = new THREE.Matrix4();
  private readonly ls = new THREE.Vector3();
  private baseCoverage = 0;
  private mapSize = 1024;
  private coverage = 0;
  private texelSize = 1;
  private showcaseActive = false;

  constructor(private readonly sun: THREE.DirectionalLight) {
    this.setDirection(this.direction.subVectors(sun.position, sun.target.position));
  }

  setDirection(direction: THREE.Vector3): void {
    this.direction.copy(direction).normalize();
    this.lightToWorld.lookAt(this.direction, this.ls.set(0, 0, 0), this.sun.shadow.camera.up);
    this.worldToLight.copy(this.lightToWorld).transpose();
    if (this.coverage > 0 && this.sun.castShadow) {
      const cam = this.sun.shadow.camera;
      const biases = computeShadowBiases(this.coverage, this.mapSize, cam.near, cam.far, this.direction.y);
      this.sun.shadow.bias = biases.bias;
      this.sun.shadow.normalBias = biases.normalBias;
    }
  }

  configure(preset: QualityPreset, entryMobile: boolean, daytime = true): void {
    if (entryMobile || preset === 'low') {
      this.dispose();
      return;
    }
    const table = daytime ? dayTiers : nightTiers;
    const tier = table[preset === 'custom' ? 'high' : preset];
    const shadow = this.sun.shadow;
    if (tier.size !== shadow.mapSize.x) this.releaseMap();
    this.sun.castShadow = true;
    this.baseCoverage = tier.coverage;
    this.mapSize = tier.size;
    this.showcaseActive = false;
    shadow.mapSize.set(tier.size, tier.size);
    this.applyFrustum(tier.coverage, TRACK_NEAR, TRACK_FAR);
  }

  private applyFrustum(coverage: number, near: number, far: number): void {
    const shadow = this.sun.shadow;
    const biases = computeShadowBiases(coverage, this.mapSize, near, far, this.direction.y);
    this.coverage = coverage;
    this.texelSize = biases.texelSize;
    shadow.bias = biases.bias;
    shadow.normalBias = biases.normalBias;
    const camera = shadow.camera;
    camera.left = camera.bottom = -coverage / 2;
    camera.right = camera.top = coverage / 2;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }

  update(targetPos: THREE.Vector3, forward: THREE.Vector3): void {
    if (!this.sun.castShadow) return;
    if (this.showcaseActive) {
      this.showcaseActive = false;
      this.applyFrustum(this.baseCoverage, TRACK_NEAR, TRACK_FAR);
    }
    const ls = this.ls.copy(targetPos).addScaledVector(forward, this.coverage * 0.24)
      .applyMatrix4(this.worldToLight);
    const texelSize = this.texelSize;
    ls.x = Math.round(ls.x / texelSize) * texelSize;
    ls.y = Math.round(ls.y / texelSize) * texelSize;
    const center = this.sun.target.position.copy(ls).applyMatrix4(this.lightToWorld);
    this.sun.position.copy(center).addScaledVector(this.direction, 140);
    this.sun.target.updateMatrixWorld();
  }

  /** Tightens the shadow frustum around the stationary lobby turntable car for crisp closeup shadows. */
  updateShowcase(origin: THREE.Vector3): void {
    if (!this.sun.castShadow) return;
    if (!this.showcaseActive) {
      this.showcaseActive = true;
      this.applyFrustum(Math.min(this.baseCoverage, SHOWCASE_COVERAGE), SHOWCASE_NEAR, SHOWCASE_FAR);
    }
    const ls = this.ls.copy(origin).applyMatrix4(this.worldToLight);
    const texelSize = this.texelSize;
    ls.x = Math.round(ls.x / texelSize) * texelSize;
    ls.y = Math.round(ls.y / texelSize) * texelSize;
    const center = this.sun.target.position.copy(ls).applyMatrix4(this.lightToWorld);
    this.sun.position.copy(center).addScaledVector(this.direction, 140);
    this.sun.target.updateMatrixWorld();
  }

  private releaseMap(): void {
    const shadow = this.sun.shadow;
    shadow.dispose();
    // Three r170 allocates the new size only when the old reference is cleared.
    shadow.map = null;
    shadow.mapPass = null;
  }

  dispose(): void {
    this.sun.castShadow = false;
    this.releaseMap();
  }
}

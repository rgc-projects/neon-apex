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

/** A fixed light basis keeps the texel grid anchored to the world as the racer moves. */
export class SunShadowController {
  private readonly direction = new THREE.Vector3();
  private readonly lightToWorld = new THREE.Matrix4();
  private readonly worldToLight = new THREE.Matrix4();
  private readonly ls = new THREE.Vector3();
  private coverage = 0;
  private texelSize = 1;

  constructor(private readonly sun: THREE.DirectionalLight) {
    this.setDirection(this.direction.subVectors(sun.position, sun.target.position));
  }

  setDirection(direction: THREE.Vector3): void {
    this.direction.copy(direction).normalize();
    this.lightToWorld.lookAt(this.direction, this.ls.set(0, 0, 0), this.sun.shadow.camera.up);
    this.worldToLight.copy(this.lightToWorld).transpose();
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
    this.coverage = tier.coverage;
    this.texelSize = tier.coverage / tier.size;
    shadow.mapSize.set(tier.size, tier.size);
    shadow.bias = -0.0002;
    shadow.normalBias = 0.038;
    const camera = shadow.camera;
    camera.left = camera.bottom = -tier.coverage / 2;
    camera.right = camera.top = tier.coverage / 2;
    camera.near = 5;
    camera.far = 280;
    camera.updateProjectionMatrix();
  }

  update(targetPos: THREE.Vector3, forward: THREE.Vector3): void {
    if (!this.sun.castShadow) return;
    const ls = this.ls.copy(targetPos).addScaledVector(forward, this.coverage * 0.24)
      .applyMatrix4(this.worldToLight);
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

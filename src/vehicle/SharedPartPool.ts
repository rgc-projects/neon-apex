import * as THREE from 'three';
import {
  createContactShadowTexture,
  createHeadlightBeamTexture,
  createParticleGlowTexture,
} from '../utils/textures';

/**
 * Tier-4 Global Shared Resource Pool (owned globally; never disposed by single CarModel or PartHandle).
 * Keeps repeated customization swaps & car switches at zero texture/shader allocation churn.
 */
class SharedPartPoolImpl {
  private shadowTex: THREE.CanvasTexture | null = null;
  private glowTex: THREE.CanvasTexture | null = null;
  private beamTex: THREE.CanvasTexture | null = null;
  private underglowTex: THREE.CanvasTexture | null = null;

  public getContactShadowTexture(): THREE.CanvasTexture {
    if (!this.shadowTex) {
      this.shadowTex = createContactShadowTexture();
    }
    return this.shadowTex;
  }

  public getGlowTexture(): THREE.CanvasTexture {
    if (!this.glowTex) {
      this.glowTex = createParticleGlowTexture();
    }
    return this.glowTex;
  }

  public getHeadlightBeamTexture(): THREE.CanvasTexture {
    if (!this.beamTex) {
      this.beamTex = createHeadlightBeamTexture();
    }
    return this.beamTex;
  }

  /**
   * Soft chassis-shaped additive ground halo texture for mobile Bloom-OFF underglow.
   * Bright neon ring around the car skirt perimeter with smooth radial falloff on asphalt.
   */
  public getUnderglowTexture(): THREE.CanvasTexture {
    if (this.underglowTex) return this.underglowTex;

    const w = 128;
    const h = 256;
    if (typeof document === 'undefined') {
      const data = new Uint8Array([255, 255, 255, 255]);
      const fallback = new THREE.DataTexture(data, 1, 1);
      fallback.needsUpdate = true;
      return fallback as unknown as THREE.CanvasTexture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);

    // Outer feathered tarmac neon pool
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(1, h / w);
    const outer = ctx.createRadialGradient(0, 0, w * 0.14, 0, 0, w * 0.49);
    outer.addColorStop(0.0, 'rgba(255,255,255,0.68)');
    outer.addColorStop(0.45, 'rgba(255,255,255,0.88)');
    outer.addColorStop(0.72, 'rgba(255,255,255,0.34)');
    outer.addColorStop(0.92, 'rgba(255,255,255,0.06)');
    outer.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = outer;
    ctx.fillRect(-w * 0.5, -w * 0.5, w, w);
    ctx.restore();

    // Subtle dark center cutout directly beneath the solid chassis floor for realistic skirt-edge light spill
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(1, h / w);
    const inner = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.28);
    inner.addColorStop(0.0, 'rgba(0,0,0,0.42)');
    inner.addColorStop(0.75, 'rgba(0,0,0,0.18)');
    inner.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = inner;
    ctx.fillRect(-w * 0.35, -w * 0.35, w * 0.7, w * 0.7);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    this.underglowTex = tex;
    return tex;
  }
}

export const sharedPartPool = new SharedPartPoolImpl();

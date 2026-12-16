import * as THREE from 'three';
import type { TireStyleId } from '../progression/VehicleVisualLoadout';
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
  private readonly sidewallTexCache = new Map<string, THREE.Texture>();

  /** Only at global teardown, after all cars have released their handles. */
  public dispose(): void {
    for (const texture of this.sidewallTexCache.values()) texture.dispose();
    this.sidewallTexCache.clear();
    for (const tex of [this.shadowTex, this.glowTex, this.beamTex, this.underglowTex]) tex?.dispose();
    this.shadowTex = this.glowTex = this.beamTex = this.underglowTex = null;
  }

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

  /**
   * Procedural high-contrast Tire Sidewall Decal Ring texture (cached globally per TireStyleId).
   * Renders crisp curved motorsport lettering or FIA colored sidewall rings with zero external PNGs.
   */
  public getTireSidewallTexture(style: TireStyleId, low = false): THREE.Texture | null {
    if (style === 'stock') return null;
    const key = `${style}:${low}`;
    const cached = this.sidewallTexCache.get(key);
    if (cached) return cached;

    if (typeof document === 'undefined') {
      const data = new Uint8Array([255, 255, 255, 255]);
      const fallback = new THREE.DataTexture(data, 1, 1);
      fallback.needsUpdate = true;
      this.sidewallTexCache.set(key, fallback);
      return fallback;
    }

    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = low ? 256 : size;
    const ctx = canvas.getContext('2d')!;
    if (low) ctx.scale(0.5, 0.5);
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    const ringRadius = size * 0.425;
    const drawArcText = (text: string, startAngle: number, color: string, fontSize = 26) => {
      ctx.save();
      ctx.font = `900 ${fontSize}px "Segoe UI", Arial, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const step = 0.088;
      const offset = -((text.length - 1) * step) * 0.5;
      for (let i = 0; i < text.length; i++) {
        const ang = startAngle + offset + i * step;
        ctx.save();
        ctx.translate(cx + Math.cos(ang) * ringRadius, cy + Math.sin(ang) * ringRadius);
        ctx.rotate(ang + Math.PI / 2);
        ctx.fillText(text[i], 0, 0);
        ctx.restore();
      }
      ctx.restore();
    };

    const drawRing = (r: number, width: number, color: string, dash: number[] = []) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.restore();
    };

    if (style === 'racing-white') {
      drawArcText('NEON APEX', -Math.PI * 0.5, '#f8fafc', 29);
      drawArcText('PRO SLICK R20', Math.PI * 0.5, '#f8fafc', 26);
      drawRing(size * 0.425, 3, 'rgba(248,250,252,0.5)', [18, 22]);
    } else if (style === 'neon-red') {
      drawRing(size * 0.435, 11, '#ef4444');
      drawRing(size * 0.402, 3, 'rgba(255,255,255,0.65)', [28, 34]);
      drawArcText('APEX SOFT', -Math.PI * 0.5, '#ffffff', 24);
      drawArcText('P-ZERO GT', Math.PI * 0.5, '#fecaca', 22);
    } else if (style === 'neon-cyan') {
      drawRing(size * 0.435, 10, '#22d3ee');
      drawRing(size * 0.402, 3, 'rgba(165,243,252,0.75)', [24, 20]);
      drawArcText('CYBER GRIP', -Math.PI * 0.5, '#cffafe', 24);
      drawArcText('HYPER SPEC', Math.PI * 0.5, '#67e8f9', 22);
    } else if (style === 'gold-stripe') {
      drawRing(size * 0.435, 10, '#f59e0b');
      drawRing(size * 0.398, 2.5, 'rgba(253,230,138,0.72)');
      drawArcText('APEX GT3', -Math.PI * 0.5, '#fef3c7', 24);
      drawArcText('TROFEO R', Math.PI * 0.5, '#fde68a', 22);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    this.sidewallTexCache.set(key, tex);
    return tex;
  }
}

export const sharedPartPool = new SharedPartPoolImpl();

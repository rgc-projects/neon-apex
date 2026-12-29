import * as THREE from 'three';

export type WorldTextureId =
  | 'nujiang-horizon'
  | 'manx-horizon'
  | 'basalt-rock'
  | 'basalt-rock-norm'
  | 'nujiang-rock'
  | 'nujiang-rock-norm'
  | 'manx-terrain'
  | 'manx-terrain-norm'
  | 'canyon-rock'
  | 'canyon-rock-norm'
  | 'dune-sand'
  | 'dune-sand-norm'
  | 'shared-trim'
  | 'shared-trim-norm';

interface WorldTextureSpec {
  path: string;
  srgb: boolean;
  wrapRepeat: boolean;
}

const WORLD_TEXTURES: Record<WorldTextureId, WorldTextureSpec> = {
  'nujiang-horizon': { path: './world/nujiang-horizon.webp', srgb: true, wrapRepeat: false },
  'manx-horizon': { path: './world/manx-horizon.webp', srgb: true, wrapRepeat: false },
  'basalt-rock': { path: './world/basalt-rock.webp', srgb: true, wrapRepeat: true },
  'basalt-rock-norm': { path: './world/basalt-rock-norm.webp', srgb: false, wrapRepeat: true },
  'nujiang-rock': { path: './world/nujiang-rock.webp', srgb: true, wrapRepeat: true },
  'nujiang-rock-norm': { path: './world/nujiang-rock-norm.webp', srgb: false, wrapRepeat: true },
  'manx-terrain': { path: './world/manx-terrain.webp', srgb: true, wrapRepeat: true },
  'manx-terrain-norm': { path: './world/manx-terrain-norm.webp', srgb: false, wrapRepeat: true },
  'canyon-rock': { path: './world/canyon-rock.webp', srgb: true, wrapRepeat: true },
  'canyon-rock-norm': { path: './world/canyon-rock-norm.webp', srgb: false, wrapRepeat: true },
  'dune-sand': { path: './world/dune-sand.webp', srgb: true, wrapRepeat: true },
  'dune-sand-norm': { path: './world/dune-sand-norm.webp', srgb: false, wrapRepeat: true },
  'shared-trim': { path: './world/shared-trim.webp', srgb: true, wrapRepeat: true },
  'shared-trim-norm': { path: './world/shared-trim-norm.webp', srgb: false, wrapRepeat: true },
};

function makeFallbackTexture(srgb: boolean, wrapRepeat: boolean): THREE.DataTexture {
  const data = srgb ? new Uint8Array([215, 210, 205, 255]) : new Uint8Array([128, 128, 255, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads compressed WebP world textures with safe headless/offline fallback and proper color space.
 * Caller owns the returned texture (push into track/scenery `disposables`) so track switching
 * releases VRAM deterministically with zero leaks.
 */
export function loadWorldTexture(
  id: WorldTextureId,
  options?: {
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
    onLoad?: (tex: THREE.Texture) => void;
    onFallback?: () => void;
  }
): THREE.Texture {
  const spec = WORLD_TEXTURES[id];
  const rx = options?.repeatX ?? 1;
  const ry = options?.repeatY ?? 1;
  const aniso = options?.anisotropy ?? 4;

  // Headless Node tests (no DOM Image/browser) get an immediate safe 1x1 fallback texture
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    const fb = makeFallbackTexture(spec.srgb, spec.wrapRepeat);
    fb.repeat.set(rx, ry);
    return fb;
  }

  const loader = new THREE.TextureLoader();
  const tex = loader.load(
    import.meta.env.BASE_URL + spec.path.slice(2),
    (loaded) => {
      loaded.needsUpdate = true;
      options?.onLoad?.(loaded);
    },
    undefined,
    () => {
      options?.onFallback?.();
    }
  );

  tex.colorSpace = spec.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = spec.wrapRepeat ? THREE.RepeatWrapping : THREE.RepeatWrapping;
  tex.wrapT = spec.wrapRepeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = aniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/**
 * Applies a trim-sheet horizontal band `[vMin, vMax]` to every vertex UV of a geometry (0..1 -> vMin..vMax),
 * keeping 8px mipmap-safe margin inside the band to avoid cross-band bleed at grazing angles.
 */
export function remapGeometryUvBand(
  geo: THREE.BufferGeometry,
  vMin: number,
  vMax: number,
  uScale = 1,
  vInset = 0.015
): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  const lo = vMin + vInset;
  const hi = Math.max(lo + 0.01, vMax - vInset);
  const span = hi - lo;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, u * uScale, lo + v * span);
  }
  uv.needsUpdate = true;
}

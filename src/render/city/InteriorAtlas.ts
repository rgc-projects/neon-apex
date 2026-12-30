import * as THREE from 'three';

type AtlasKey = 'interior-2k' | 'interior-1k' | 'commercial';

const atlasCache = new Map<AtlasKey, THREE.Texture>();

function createPlaceholderAtlas(kind: 'interior' | 'commercial'): THREE.Texture {
  let tex: THREE.Texture;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    const rgb = kind === 'interior' ? [185, 165, 138, 255] : [48, 72, 108, 255];
    tex = new THREE.DataTexture(new Uint8Array(rgb), 1, 1);
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = kind === 'interior' ? '#b9a58a' : '#24344d';
    ctx.fillRect(0, 0, 64, 64);
    tex = new THREE.CanvasTexture(canvas);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  // Interior atlas is sampled inside per-room discontinuous atlas tiles only when pane > 8px;
  // LinearFilter + anisotropy=1 avoids hardware derivative-explosion mip/aniso stalls at tile seams.
  const useMips = kind === 'commercial';
  tex.generateMipmaps = useMips;
  tex.minFilter = useMips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = useMips ? 4 : 1;
  tex.needsUpdate = true;
  return tex;
}

function loadAtlasAsync(key: AtlasKey, texture: THREE.Texture, file: string, anisotropy: number): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  const url = `${import.meta.env.BASE_URL}world/city/${file}`;
  void (async () => {
    let image: HTMLImageElement | ImageBitmap;
    try {
      const response = await fetch(url);
      if (!response.ok) return;
      image = await createImageBitmap(await response.blob(), {
        imageOrientation: 'none',
        colorSpaceConversion: 'none',
      });
    } catch {
      try {
        image = await new THREE.ImageLoader().loadAsync(url);
      } catch {
        return;
      }
    }
    if (atlasCache.get(key) !== texture) {
      if ('close' in image) image.close();
      return;
    }
    texture.dispose();
    texture.image = image;
    texture.flipY = false;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
  })();
}

export function getInteriorAtlasTexture(entryMobile: boolean): THREE.Texture {
  const key: AtlasKey = entryMobile ? 'interior-1k' : 'interior-2k';
  const cached = atlasCache.get(key);
  if (cached) return cached;
  const tex = createPlaceholderAtlas('interior');
  tex.flipY = false;
  atlasCache.set(key, tex);
  loadAtlasAsync(key, tex, entryMobile ? 'interior-atlas-1k.webp' : 'interior-atlas.webp', 1);
  return tex;
}

export function getCommercialAtlasTexture(entryMobile: boolean): THREE.Texture {
  const cached = atlasCache.get('commercial');
  if (cached) return cached;
  const tex = createPlaceholderAtlas('commercial');
  tex.flipY = false;
  atlasCache.set('commercial', tex);
  loadAtlasAsync('commercial', tex, 'commercial-atlas.webp', entryMobile ? 2 : 4);
  return tex;
}

export function releaseCityAtlasBuffers(): void {
  for (const tex of atlasCache.values()) tex.dispose();
}

export function disposeCityAtlases(): void {
  releaseCityAtlasBuffers();
  for (const tex of atlasCache.values()) {
    if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) {
      tex.image.close();
    }
  }
  atlasCache.clear();
}

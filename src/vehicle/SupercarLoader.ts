import * as THREE from 'three';
import { loadLocalScene, releaseDecodersIfIdle } from '../render/assets/LocalGLTF';

/**
 * Multi-GLB offline vehicle asset manager.
 * Loads locally bundled Draco-compressed supercar meshes from public/models/
 * using local Draco WASM decoders in public/draco/ (zero external runtime network requests).
 */
class SupercarAssetManager {
  private readonly templatePromises = new Map<string, Promise<THREE.Group>>();
  private readonly cachedTemplates = new Map<string, THREE.Group>();
  public releaseDecodersIfIdle(): void {
    releaseDecodersIfIdle();
  }

  public loadModel(modelFile = 'supercar.glb'): Promise<THREE.Group> {
    const cached = this.cachedTemplates.get(modelFile);
    if (cached) {
      return Promise.resolve(cached);
    }
    const pending = this.templatePromises.get(modelFile);
    if (pending) {
      return pending;
    }

    const promise = loadLocalScene(`models/${modelFile}`).then(root => {
      this.cachedTemplates.set(modelFile, root);
      return root;
    }).finally(() => this.templatePromises.delete(modelFile));

    this.templatePromises.set(modelFile, promise);
    return promise;
  }

  public getCachedSync(modelFile = 'supercar.glb'): THREE.Group | null {
    return this.cachedTemplates.get(modelFile) ?? null;
  }

  /**
   * Warm-loads all distinct vehicle models offline in order so garage switching
   * and AI race grids render immediately without fallback flashes.
   */
  public preloadAll(modelFiles: string[]): void {
    const unique = Array.from(new Set(modelFiles));
    if (unique.length === 0) return;
    // Load the primary showcase car immediately, then stagger the remaining fleet
    const [first, ...rest] = unique;
    void this.loadModel(first)
      .catch(() => undefined)
      .then(() =>
        Promise.allSettled(
          rest.map((file) =>
            this.loadModel(file).catch(() => {
              // Individual fallback handled per CarModel instance
            })
          )
        )
      )
      .finally(() => {
        this.releaseDecodersIfIdle();
      });
  }
}

export const supercarAssets = new SupercarAssetManager();

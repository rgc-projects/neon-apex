import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

let draco: DRACOLoader | undefined;
let loader: GLTFLoader | undefined;
let pending = 0;

// Vehicle preloading and track switches can overlap. Never terminate another
// consumer's worker, even if its scene has already been removed.
export function releaseDecodersIfIdle(): void {
  if (pending) return;
  draco?.dispose();
  draco = loader = undefined;
}

export async function loadLocalScene(path: string) {
  if (!loader) {
    draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    loader = new GLTFLoader().setDRACOLoader(draco);
  }
  pending++;
  try {
    const { scene } = await loader.loadAsync(import.meta.env.BASE_URL + path);
    scene.updateMatrixWorld(true);
    return scene;
  } finally {
    pending--;
  }
}

import { restoreCutout, widenLeafCards } from './Foliage';
import * as THREE from 'three';
import { loadLocalScene, releaseDecodersIfIdle } from './LocalGLTF';
import { AerialPerspectiveConfig, applyAerialPerspective } from '../world/AerialPerspective';
import { buildSpatialInstancedBuckets } from '../../track/spatial/InstanceBuckets';
import type { SceneryLOD, SceneryLodTier } from '../world/SceneryLOD';

export type KitName = 'mountainside' | 'coastal_cliff_01' | 'boulder_01' | 'island_tree_01' | 'shrub_04';
interface Primitive {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}
interface Template {
  parts: Primitive[];
  dispose(): void;
}

function partIsLeaf(material: THREE.Material): boolean {
  return material.name === 'shrub_04' || material.name === 'island_tree_01_leaves';
}

async function decode(name: KitName): Promise<Template> {
  const root = await loadLocalScene(`world/kits/${name}.glb`).finally(releaseDecodersIfIdle);
  const parts: Primitive[] = [];
  const bounds = new THREE.Box3();
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  const sources = new Set<THREE.BufferGeometry>();
  root.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    sources.add(mesh.geometry);
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(mat);
      for (const property of Object.values(mat)) {
        if (property instanceof THREE.Texture) textures.add(property);
      }
    }
    if (!(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
    parts.push({ geometry, material: mesh.material });
  });
  sources.forEach(geo => geo.dispose());
  function dispose() {
    for (const part of parts) part.geometry.dispose();
    materials.forEach(mat => mat.dispose());
    const images = new Set<ImageBitmap>();
    textures.forEach(tex => {
      tex.dispose();
      if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) images.add(tex.image);
    });
    images.forEach(image => image.close());
  }
  if (!parts.length) {
    dispose();
    throw new Error('Empty environment kit ' + name);
  }
  // A single transform for the whole GLB preserves trunk/branch/leaf alignment.
  // Unit bounds [-.5,.5] x [0,1] x [-.5,.5] allow exact metre-sized footprints.
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.001, 0.001, 0.001));
  try {
    for (const { geometry, material } of parts) {
      geometry.translate(-center.x, -bounds.min.y, -center.z);
      geometry.scale(1 / size.x, 1 / size.y, 1 / size.z);
      if (partIsLeaf(material) && material.map) {
        restoreCutout(material.map, name === 'shrub_04');
        widenLeafCards(geometry, name === 'shrub_04');
      }
      geometry.computeBoundingSphere();
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { parts, dispose };
}

const cache = new Map<KitName, { refs: number; promise: Promise<Template> }>();

function wind(material: THREE.Material, time: THREE.IUniform<number>): void {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uWindTime = time;
    shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float phase = dot(instanceMatrix[3].xz, vec2(0.37, 0.23)) + position.x * 3.5;
  transformed.xz += position.y * position.y * vec2(
    0.012 * sin(uWindTime * 1.65 + phase), 0.008 * sin(uWindTime * 2.4 + 1.7 * phase));
#endif`);
  };
  material.customProgramCacheKey = () => key + '_leaf_wind_v1';
}

/** One owner per scenery generation. Buckets belong to the scenery group,
 * material variants to this owner, and shared geometry/textures to the cache. */
export class EnvironmentKitLoader {
  private readonly mounts: Promise<void>[] = [];
  private readonly releases: (() => void)[] = [];
  private readonly leaves: THREE.Material[] = [];
  private readonly time = { value: 0 };
  private closed = false;
  constructor(private readonly parent: THREE.Group, private readonly lod: SceneryLOD,
    private readonly isActive: () => boolean, private msaa: boolean) {}

  update(elapsed: number): void { this.time.value = elapsed; }

  setMSAA(enabled: boolean): void {
    if (this.msaa === enabled) return;
    this.msaa = enabled;
    for (const leaf of this.leaves) {
      leaf.alphaToCoverage = enabled;
      leaf.needsUpdate = true;
    }
  }

  /** Snapshot the initial kit requests for off-scene shader preparation. */
  whenReady(): Promise<void[]> {
    return Promise.all(this.mounts);
  }

  mount(name: KitName, matrices: THREE.Matrix4[], aerial: AerialPerspectiveConfig,
    tier: SceneryLodTier, tint: number, onReady?: () => void): Promise<void> {
    const task = this.mountKit(name, matrices, aerial, tier, tint, onReady);
    this.mounts.push(task);
    return task;
  }

  private async mountKit(name: KitName, matrices: THREE.Matrix4[], aerial: AerialPerspectiveConfig,
    tier: SceneryLodTier, tint: number, onReady?: () => void): Promise<void> {
    if (typeof window === 'undefined' || !this.isActive() || this.closed || !matrices.length) return;
    const entry = cache.get(name) ?? { refs: 0, promise: decode(name) };
    cache.set(name, entry);
    entry.refs++;
    this.releases.push(() => {
      if (--entry.refs === 0) {
        if (cache.get(name) === entry) cache.delete(name);
        void entry.promise.then(template => template.dispose(), () => {});
      }
    });
    try {
      const template = await entry.promise;
      if (this.closed || !this.isActive()) return;
      const castsShadow = name !== 'shrub_04' && tier === 'near';
      const cellSize = tier === 'detail' ? 65 : tier === 'near' ? 95 : 215;
      for (const part of template.parts) {
        const mat = part.material.clone();
        this.releases.push(() => mat.dispose());
        const leaf = partIsLeaf(mat);
        mat.color.multiply(new THREE.Color(tint));
        if (name === 'coastal_cliff_01') mat.color.multiplyScalar(2.1);
        applyAerialPerspective(mat, aerial, undefined, 'kit_v1');
        let depth: THREE.MeshDepthMaterial | undefined;
        if (leaf) {
          mat.color.setRGB(1.15, 1.72, 0.83);
          mat.transparent = false;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
          mat.alphaTest = 0.42;
          mat.alphaToCoverage = this.msaa;
          this.leaves.push(mat);
          wind(mat, this.time);
          if (castsShadow) {
            depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking,
              map: mat.map, alphaTest: mat.alphaTest, side: THREE.DoubleSide });
            wind(depth, this.time);
            this.releases.push(() => depth!.dispose());
          }
        }
        const { meshes } = buildSpatialInstancedBuckets(part.geometry, mat, matrices, {
          parent: this.parent, namePrefix: name + '_' + mat.name, cellSize,
        });
        for (const mesh of meshes) {
          mesh.castShadow = castsShadow;
          mesh.receiveShadow = true;
          if (depth) mesh.customDepthMaterial = depth;
          mesh.visible = false; // SceneryLOD admits only in-range cells on the next frame.
        }
        this.lod.addInstancedBuckets(meshes, tier);
      }
      onReady?.();
    } catch (error) {
      if (cache.get(name) === entry) cache.delete(name);
      if (!this.closed) console.warn('Environment kit unavailable', name, error);
    }
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    for (const release of this.releases) release();
    this.releases.length = this.leaves.length = 0;
  }
}

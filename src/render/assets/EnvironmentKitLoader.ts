import { restoreCutout, widenLeafCards } from './Foliage';
import * as THREE from 'three';
import { loadLocalScene, releaseDecodersIfIdle } from './LocalGLTF';
import { AerialPerspectiveConfig, applyAerialPerspective } from '../world/AerialPerspective';
import { buildSpatialInstancedBuckets } from '../../track/spatial/InstanceBuckets';
import type { SceneryLOD, SceneryLodTier } from '../world/SceneryLOD';

export type KitName = 'mountainside' | 'coastal_cliff_01' | 'boulder_01' | 'island_tree_01' | 'shrub_04';
export interface KitStyle {
  leafTint?: number;
  barkTint?: number;
  translucency?: number;
  translucencyColor?: number;
}

interface Primitive {
  geometry: THREE.BufferGeometry;
  reduced?: THREE.BufferGeometry;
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
    for (const part of parts) {
      part.geometry.dispose();
      part.reduced?.dispose();
    }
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

interface CacheEntry {
  refs: number;
  promise: Promise<Template>;
  ready?: Promise<void>;
}
const cache = new Map<KitName, CacheEntry>();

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

// Reuse the atlas cutout and its veins without multiplying pink petals by green.
function styleLeaves(mat: THREE.MeshStandardMaterial, style: KitStyle, sunDir: THREE.Vector3): void {
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.uLeafSun = { value: sunDir };
    shader.uniforms.uTransmit = {
      value: new THREE.Color(style.translucencyColor ?? 0xffffff).multiplyScalar(style.translucency ?? 0),
    };
    shader.fragmentShader = 'uniform vec3 uLeafSun, uTransmit;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec4 leaf = texture2D(map, vMapUv);
          diffuseColor.a *= leaf.a;
          diffuseColor.rgb *= 0.38 + 0.72 * sqrt(clamp(leaf.g * 3.2, 0.0, 1.0));
        #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 toSun = mat3(viewMatrix) * uLeafSun;
        float backlight = pow(max(dot(-normalize(vViewPosition), toSun), 0.0), 3.0);
        totalEmissiveRadiance += uTransmit * diffuseColor.rgb * backlight;`);
  };
  mat.customProgramCacheKey = () => key + '_tinted_foliage';
}

// A scanned boulder has 54k triangles. Reindex the decoded mesh once per
// template, retaining UV seams, vertex normals and the original material maps.
async function prepareRock(template: Template): Promise<void> {
  try {
    const { MeshoptSimplifier } = await import('meshoptimizer');
    if (!MeshoptSimplifier.supported) return;
    await MeshoptSimplifier.ready;
    for (const part of template.parts) {
      const geo = part.geometry;
      if (part.reduced || !geo.index || geo.index.count <= 18000) continue;
      const positions = geo.getAttribute('position');
      if (!(positions.array instanceof Float32Array)) continue;
      // The source uses split face normals. Weld coincident vertices only
      // within the same UV island, otherwise nearly every edge is locked.
      const uv = geo.getAttribute('uv');
      const weld = new Map<number, number>();
      const remap = new Uint32Array(positions.count);
      const xyz = new Float32Array(positions.count * 3);
      const tex = new Float32Array(positions.count * 2);
      let count = 0;
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
        const u = uv.getX(i), v = uv.getY(i);
        const key = Math.round(x * 65535) * 4294967296 + Math.round(y * 65535) * 65536 + Math.round(z * 65535);
        const j = weld.get(key);
        if (j !== undefined && tex[j * 2] === u && tex[j * 2 + 1] === v) {
          remap[i] = j;
          continue;
        }
        xyz[count * 3] = x;
        xyz[count * 3 + 1] = y;
        xyz[count * 3 + 2] = z;
        tex[count * 2] = u;
        tex[count * 2 + 1] = v;
        weld.set(key, count);
        remap[i] = count++;
      }
      const source = Uint32Array.from(geo.index.array, i => remap[i]);
      const vertices = xyz.subarray(0, count * 3);
      const [indices] = MeshoptSimplifier.simplify(source, vertices, 3, 18000, 0.007);
      const reduced = new THREE.BufferGeometry();
      reduced.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
      reduced.setAttribute('uv', new THREE.BufferAttribute(tex.subarray(0, count * 2), 2));
      reduced.setIndex(new THREE.BufferAttribute(indices, 1));
      reduced.computeVertexNormals();
      part.reduced = reduced;
    }
  } catch {
    // Unsupported WASM or constrained WebView: the full Draco mesh is usable.
  }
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
    private readonly isActive: () => boolean, private msaa: boolean, private readonly compact = false) {}

  update(elapsed: number): void { this.time.value = elapsed; }

  // Procedural conifers share the same wind clock and MSAA transitions.
  registerFoliage(mat: THREE.MeshStandardMaterial, depth?: THREE.MeshDepthMaterial): void {
    mat.alphaToCoverage = this.msaa;
    this.leaves.push(mat);
    wind(mat, this.time);
    if (depth) wind(depth, this.time);
  }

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
    tier: SceneryLodTier, tint: number, onReady?: () => void, style?: KitStyle): Promise<void> {
    const task = this.mountKit(name, matrices, aerial, tier, tint, onReady, style);
    this.mounts.push(task);
    return task;
  }

  private async mountKit(name: KitName, matrices: THREE.Matrix4[], aerial: AerialPerspectiveConfig,
    tier: SceneryLodTier, tint: number, onReady?: () => void, style?: KitStyle): Promise<void> {
    if (typeof window === 'undefined' || !this.isActive() || this.closed || !matrices.length) return;
    const entry: CacheEntry = cache.get(name) ?? { refs: 0, promise: decode(name) };
    cache.set(name, entry);
    entry.refs++;
    this.releases.push(() => {
      if (--entry.refs === 0) {
        if (cache.get(name) === entry) cache.delete(name);
        void entry.promise.then(async template => {
          await entry.ready;
          template.dispose();
        }, () => {});
      }
    });
    try {
      const template = await entry.promise;
      if (this.closed || !this.isActive()) return;
      if (this.compact && name === 'boulder_01') {
        if (!entry.ready) entry.ready = prepareRock(template);
        await entry.ready;
        if (this.closed || !this.isActive()) return;
      }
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
        if (!leaf && name === 'island_tree_01' && style?.barkTint !== undefined) {
          mat.color.multiply(new THREE.Color(style.barkTint));
        }
        if (leaf) {
          if (style?.leafTint !== undefined) {
            mat.color.setHex(style.leafTint);
            styleLeaves(mat, style, aerial.sunDir);
          } else {
            mat.color.setRGB(1.15, 1.72, 0.83);
          }
          mat.transparent = false;
          mat.depthWrite = true;
          mat.side = THREE.DoubleSide;
          mat.alphaTest = 0.42;
          if (castsShadow) {
            depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking,
              map: mat.map, alphaTest: mat.alphaTest, side: THREE.DoubleSide });
            this.releases.push(() => depth!.dispose());
          }
          this.registerFoliage(mat, depth);
        }
        if (this.compact) {
          const batch = new THREE.InstancedMesh(part.reduced ?? part.geometry, mat, matrices.length);
          batch.name = name + '_' + mat.name;
          batch.castShadow = castsShadow;
          batch.receiveShadow = true;
          if (depth) batch.customDepthMaterial = depth;
          batch.visible = false;
          this.parent.add(batch);
          this.lod.addBatch(batch, matrices, tier);
          continue;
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

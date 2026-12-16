import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sharedPartPool } from '../src/vehicle/SharedPartPool';
import * as THREE from 'three';
import { CAR_SPECS } from '../src/config/cars';
import {
  BodyKitId,
  RIM_STYLE_OPTIONS, createDefaultLoadout,
  EXHAUST_STYLE_OPTIONS,
  SPOILER_OPTIONS,
  TireStyleId,
} from '../src/progression/VehicleVisualLoadout';
import { buildBodyKitPart } from '../src/vehicle/AeroKitBuilder';
import { getModelMountProfile } from '../src/vehicle/ModelMountProfiles';
import { buildSpoilerPart } from '../src/vehicle/SpoilerBuilder';
import { buildExhaustPart } from '../src/vehicle/ExhaustBuilder';
import { CarModel } from '../src/vehicle/CarModel';
import { LIVERY_PRESETS } from '../src/progression/LiveryPresets';
import { COSMETIC_PACKS } from '../src/progression/CosmeticManager';
import { supercarAssets } from '../src/vehicle/SupercarLoader';
import { buildCustomRimPart, buildTireSidewallPart } from '../src/vehicle/WheelBuilder';

const paintMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
const secondaryPaintMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
const carbonMat = new THREE.MeshStandardMaterial({ color: 0x222222 });
const darkAlloyMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xcccccc });
const brakeDiscMat = new THREE.MeshStandardMaterial({ color: 0x555555 });
const glowMat = new THREE.MeshBasicMaterial({ color: 0x00f2ff });

const SPOILERS = SPOILER_OPTIONS.map(o=>o.id);
const BODY_KITS: BodyKitId[] = ['stock', 'carbon-street', 'gt-wide'];
const RIM_STYLES = RIM_STYLE_OPTIONS.map(o=>o.id);
const TIRE_STYLES: TireStyleId[] = ['stock', 'racing-white', 'neon-red', 'neon-cyan', 'gold-stripe'];

function watchDisposal(
  handle: { group: THREE.Group; geometryCount: number; dispose(): void },
  expectNonZero: boolean
) {
  const observed = new Map<THREE.BufferGeometry, number>();
  handle.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || observed.has(o.geometry)) return;
    const geo = o.geometry;
    observed.set(geo, 0);
    geo.addEventListener('dispose', () => observed.set(geo, observed.get(geo)! + 1));
  });
  return () => {
    handle.dispose();
    handle.dispose();
    assert.equal(observed.size, handle.geometryCount);
    if (expectNonZero) assert.ok(observed.size > 0);
    assert.ok([...observed.values()].every((n) => n === 1));
    return observed.size;
  };
}

// 1. Validate mount profiles across all 5 cars
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  if (spec.id === 'phantom-x') {
    assert.equal(prof.wingStrategy, 'augment');
    assert.ok(prof.preservedNodeNames?.includes('lod_a_wing_rear_mm_badges'));
  } else if (spec.id === 'valkyrie-gt') {
    assert.equal(prof.wingStrategy, 'active-dual');
  } else {
    assert.equal(prof.wingStrategy, 'replace');
  }
  assert.equal(prof.discSource, 'builtin', `${spec.id} must not duplicate built-in brake discs`);
}

// 2. Verify all 5 cars x 8 spoilers build distinct silhouettes & dispose cleanly
let totalDisposedGeos = 0;
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  const sigs = new Set<string>();

  for (const sp of SPOILERS) {
    const handle = buildSpoilerPart(spec, prof, sp, {
      paintMat,
      secondaryPaintMat,
      carbonMat,
      glowMat,
    });
    if (prof.wingStrategy === 'active-dual') {
      assert.ok(handle.wingBlade, `VALKYRIE ${sp} must preserve active main blade`);
      if (sp !== 'cyber-blade') assert.ok(handle.wingFlap, `VALKYRIE ${sp} must preserve active upper DRS flap`);
    }

    let vertCount = 0;
    const box = new THREE.Box3();
    handle.group.updateMatrixWorld(true);
    handle.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        vertCount += o.geometry.getAttribute('position')?.count ?? 0;
        box.expandByObject(o);
      }
    });
    const size = box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
    sigs.add(`${vertCount}:${size.x.toFixed(2)}:${size.y.toFixed(2)}:${size.z.toFixed(2)}`);

    totalDisposedGeos += watchDisposal(handle, sp !== 'stock')();
    assert.equal(handle.group.parent, null);
  }

  assert.equal(sigs.size, 8, `${spec.id} must have 8 visually distinct spoiler silhouettes`);
}

// 3. Verify all 5 cars x 3 body kits respect ground clearance (>= 0.10m in chassis space) & dispose cleanly
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  const kitSigs = new Set<string>();
  for (const kitId of BODY_KITS) {
    const handle = buildBodyKitPart(spec, prof, kitId, {
      carbonMat,
      secondaryPaintMat,
      darkAlloyMat,
    });
    const box = new THREE.Box3().setFromObject(handle.group);
    if (kitId !== 'stock') {
      assert.ok(!box.isEmpty(), `${spec.id} ${kitId} must have geometry`);
      assert.ok(
        box.min.y >= 0.1,
        `${spec.id} ${kitId} minY=${box.min.y.toFixed(3)}m must stay >= 0.10m so slammed stance never clips tarmac`
      );
      const size = box.getSize(new THREE.Vector3());
      assert.ok(size.x <= 2.65, `${spec.id} ${kitId} width ${size.x.toFixed(2)}m exceeds safe lateral bound`);
      kitSigs.add(`${size.x.toFixed(2)}:${size.y.toFixed(2)}:${size.z.toFixed(2)}`);
    } else {
      kitSigs.add('stock');
    }
    totalDisposedGeos += watchDisposal(handle, kitId !== 'stock')();
  }
  assert.equal(kitSigs.size, 3, `${spec.id} must have 3 distinct body kits`);
}

// 4. All rim styles and sidewalls build distinct meshes within wheel bounds.
const fit = { bead: 0.3, sidewallX: 0.15, brakeX: 0.1, brakeRadius: 0.26, supportY: [0.39, 0.394, 0.398] as [number, number, number] };
const mounts = ([-1, 1] as const).map(side => ({
  fit, side, steerPivot: new THREE.Group(), camberPivot: new THREE.Group(), spinPivot: new THREE.Group(),
}));
for (const { side } of mounts) {
  const rimSigs = new Set<string>();
  for (const style of RIM_STYLES) {
    const handle = buildCustomRimPart({ style, fit, side, mats: { rimMat } });
    const hash = createHash('sha256');
    assert.equal(handle.geometryCount, style === 'stock' ? 0 : 1);
    for (const mesh of handle.group.children as THREE.Mesh[]) {
      const p = mesh.geometry.getAttribute('position');
      hash.update(Buffer.from(p.array.buffer));
      assert.equal(mesh.geometry.getAttribute('color').count, p.count);
      let lip = 0, nut = 0, hub = 0;
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getY(i), p.getZ(i)), x = p.getX(i) * side;
        lip = Math.max(lip, r);
        if (r < fit.bead * 0.14) nut = Math.max(nut, x);
        if (r > fit.bead * 0.2 && r < fit.bead * 0.3) hub = Math.max(hub, x);
      }
      assert.ok(lip >= fit.bead && lip <= fit.bead + 0.004);
      assert.ok(nut > hub, `${style} ${side}: buried center lock`);
    }
    rimSigs.add(hash.digest('hex'));
    totalDisposedGeos += watchDisposal(handle, style !== 'stock')();
  }
  assert.equal(rimSigs.size, 8);
}

// Exercise the browser CanvasTexture branch. Only rasterization is stubbed, not Three resources.
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const context = new Proxy({}, { get: () => () => {} });
const textures = new Map<THREE.Texture, number>();
try {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement(tag: string) { assert.equal(tag, 'canvas'); return { getContext: () => context }; },
  } });
  for (const low of [false, true]) for (const style of TIRE_STYLES) {
    const handle = buildTireSidewallPart(style, mounts, low);
    const dispose = watchDisposal(handle, style !== 'stock');
    if (style === 'stock') { dispose(); continue; }
    const mesh = handle.group.children[0] as THREE.InstancedMesh;
    const mat = mesh.material as THREE.MeshBasicMaterial;
    const tex = mat.map!;
    assert.ok(tex instanceof THREE.CanvasTexture);
    assert.equal(tex.image.width, low ? 256 : 512);
    assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
    assert.equal(tex, sharedPartPool.getTireSidewallTexture(style, low));
    textures.set(tex, 0);
    tex.addEventListener('dispose', () => textures.set(tex, textures.get(tex)! + 1));
    let mats = 0, instances = 0;
    mat.addEventListener('dispose', () => mats++);
    mesh.addEventListener('dispose', () => instances++);
    assert.deepEqual([...mesh.geometry.getAttribute('uv').array], [0,1,1,1,0,0,1,0]);
    mounts.forEach(({ side }, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      const normal = new THREE.Vector3(0,0,1).transformDirection(matrix);
      assert.ok(normal.x * side > 0.999);
      assert.ok(Math.abs(side * matrix.elements[12] - fit.sidewallX - 0.004) < 1e-6);
    });
    totalDisposedGeos += dispose();
    assert.equal(mats, 1);
    assert.equal(instances, 1);
    assert.equal(textures.get(tex), 0);
  }
  sharedPartPool.dispose();
  sharedPartPool.dispose();
  assert.equal(textures.size, 8);
  for (const count of textures.values()) assert.equal(count, 1);
} finally {
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
}

// 5. 100x stress swaps per car across spoilers, body kits, and custom rims
const root = new THREE.Group();
for (const spec of CAR_SPECS) {
  const prof = getModelMountProfile(spec.modelFile);
  for (let i = 0; i < 100; i++) {
    const sp = SPOILERS[i % SPOILERS.length];
    const kit = BODY_KITS[i % BODY_KITS.length];
    const rim = RIM_STYLES[i % RIM_STYLES.length];
    const hSp = buildSpoilerPart(spec, prof, sp, { paintMat, secondaryPaintMat, carbonMat, glowMat });
    const hKit = buildBodyKitPart(spec, prof, kit, { carbonMat, secondaryPaintMat, darkAlloyMat });
    const hRim = buildCustomRimPart({
      style: rim,
      fit,
      side: i % 2 === 0 ? -1 : 1,
      mats: { rimMat },
    });
    root.add(hSp.group, hKit.group, hRim.group);
    assert.equal(root.children.length, 3);
    totalDisposedGeos += watchDisposal(hSp, sp !== 'stock')();
    totalDisposedGeos += watchDisposal(hKit, kit !== 'stock')();
    totalDisposedGeos += watchDisposal(hRim, rim !== 'stock')();
    assert.equal(root.children.length, 0);
  }
}

// Check actual CarModel swaps as well as detached handles. Count GPU instance
// buffers separately from their cone geometries; shared PBR assets stay alive.
const originalCache = supercarAssets.getCachedSync;
const stubTexture = new THREE.Texture();
const textureMethods = ['getContactShadowTexture','getGlowTexture','getHeadlightBeamTexture','getUnderglowTexture'] as const;
try {
  supercarAssets.getCachedSync = () => new THREE.Group();
  for (const name of textureMethods) sharedPartPool[name] = () => stubTexture;
  for (const spec of CAR_SPECS) {
    const car = new CarModel(spec,undefined,undefined,true);
    const paint = car.inspection.materials.paint;
    const version = paint.version;
    let paintReleases = 0;
    paint.addEventListener('dispose',()=>paintReleases++);
    for (const {recipe} of LIVERY_PRESETS) {
      car.applyVisualLoadout({ ...createDefaultLoadout(), ...recipe },COSMETIC_PACKS[0]);
      assert.equal(car.inspection.materials.paint,paint);
      assert.equal(paint.version,version);
      assert.equal(paint.color.getHex(),recipe.primaryRgb);
      assert.equal(paintReleases,0);
    }
    const profile = getModelMountProfile(spec.modelFile);
    for (const { id } of EXHAUST_STYLE_OPTIONS) {
      const handle = buildExhaustPart(profile,id);
      totalDisposedGeos += watchDisposal(handle,id!=='stock')();
    }
    const observe = () => {
      let expected = 0, disposed = 0;
      const track = (resource: THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh) => {
        expected++;
        let seen = false;
        resource.addEventListener('dispose', () => { assert.equal(seen,false); seen=true; disposed++; });
      };
      for (const root of [car.inspection.flames, car.inspection.exhaust]) root.traverse(o=>{
        if (!(o instanceof THREE.Mesh)) return;
        track(o.geometry);
        track(o.material);
        if (o instanceof THREE.InstancedMesh) track(o);
      });
      assert.ok(expected>=6);
      return () => assert.equal(disposed,expected);
    };
    for (let i=1;i<=100;i++) {
      const verify = observe();
      const style = EXHAUST_STYLE_OPTIONS[i%EXHAUST_STYLE_OPTIONS.length].id;
      car.setExhaustStyle(style);
      verify();
      const handle = car.inspection.exhaust.children[0];
      car.setExhaustStyle(style);
      assert.equal(car.inspection.exhaust.children[0],handle);
      assert.equal(car.inspection.exhaust.children.length,1);
      assert.equal(car.inspection.flames.children.length,2);
    }
    car.setExhaustStyle('quad-titanium');
    const verify = observe();
    car.dispose();
    car.dispose();
    assert.equal(paintReleases,1);
    verify();
  }
} finally {
  supercarAssets.getCachedSync = originalCache;
  for (const name of textureMethods) Reflect.deleteProperty(sharedPartPool,name);
  stubTexture.dispose();
}

paintMat.dispose();
secondaryPaintMat.dispose();
carbonMat.dispose();
darkAlloyMat.dispose();
rimMat.dispose();
brakeDiscMat.dispose();
glowMat.dispose();

console.log(
  `[PASS] 5 cars × (8 spoilers + 3 body kits + 8 rims + 5 tire decals + 6 exhausts + 12 liveries) + 5 × 100 swaps incl. flames (${totalDisposedGeos} handle geometry releases)`
);

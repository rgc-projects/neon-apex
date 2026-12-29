import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { TrackSpline } from '../src/track/TrackSpline';
import { createTrackVariant } from '../src/track/TrackVariant';
import { createSeededRandom } from '../src/utils/math';
import { buildRoadsideRibbon, addRailPosts } from '../src/render/road/RoadsideGeometry';
import { createRoadSurfaceMaterial, createShoulderMaterial, disposeRoadTextures, releaseRoadTextureBuffers } from '../src/render/road/RoadSurfaceMaterial';
import { TriplanarTerrainMaterial } from '../src/render/terrain/TriplanarTerrainMaterial';
import { EnvironmentKitLoader } from '../src/render/assets/EnvironmentKitLoader';
import { createWaveNormal, WaterMaterial } from '../src/render/world/WaterMaterial';
import { SceneryLOD } from '../src/render/world/SceneryLOD';
import { buildIsleOfManWorld, buildNujiangGorgeWorld } from '../src/track/SceneryBuilder';
import { createManxTerrainModel, forwardT } from '../src/track/PilotRoadside';
import { createViaductSupports, GROUND_Y } from '../src/track/ViaductSupports';
import { finishBuild } from '../src/track/BuildSteps';

// Independent of the placement samplers. Batch downward THREE.Ray queries
// against the real indexed faces, including mesh transforms and backface culling.
function raycastSurface(meshes: THREE.Mesh[]) {
  const cells = new Map<number, THREE.Triangle[]>();
  const cell = (n: number) => Math.floor(n / 70);
  const key = (x: number, z: number) => x * 65536 + z;
  const box = new THREE.Box3();
  for (const mesh of meshes) {
    mesh.updateMatrixWorld();
    const idx = mesh.geometry.index!, p = mesh.geometry.getAttribute('position');
    const vertex = (i: number) => new THREE.Vector3().fromBufferAttribute(p, idx.getX(i)).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < idx.count; i += 3) {
      const tri = new THREE.Triangle(vertex(i), vertex(i + 1), vertex(i + 2));
      box.setFromPoints([tri.a, tri.b, tri.c]);
      for (let x = cell(box.min.x); x <= cell(box.max.x); x++) {
        for (let z = cell(box.min.z); z <= cell(box.max.z); z++) {
          const k = key(x, z);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k)!.push(tri);
        }
      }
    }
  }
  const ray = new THREE.Ray(), hit = new THREE.Vector3();
  ray.direction.set(0, -1, 0);
  return (x: number, z: number) => {
    ray.origin.set(x, 2000, z);
    let y = -Infinity;
    for (const t of cells.get(key(cell(x), cell(z))) ?? []) {
      if (ray.intersectTriangle(t.a, t.b, t.c, true, hit)) y = Math.max(y, hit.y);
    }
    return y;
  };
}

function auditDeck(spline: TrackSpline, surface: (x: number, z: number) => number,
  model?: ReturnType<typeof createManxTerrainModel>) {
  const point = new THREE.Vector3();
  let clearance = Infinity, worst = 0;
  let spanClearance = Infinity;
  const hw = spline.halfWidth;
  const offsets = [-hw - 1.35, -hw, -hw / 2, 0, hw / 2, hw, hw + 1.35];
  for (const [i, f] of spline.samples.entries()) {
    const span = !model || model.townGradeAt(i) === 0;
    for (const offset of offsets) {
      point.copy(f.pos).addScaledVector(f.right, offset);
      const gap = point.y - surface(point.x, point.z);
      if (gap < clearance) { clearance = gap; worst = f.t; }
      if (span) spanClearance = Math.min(spanClearance, gap);
    }
  }
  console.log(spline.config.theme, 'minimum sampled deck clearance', clearance, 'at', worst);
  console.log('Minimum span clearance', spanClearance);
  assert.ok(clearance >= 3.6 && spanClearance >= 9);
}

function auditManx(spline: TrackSpline, group: THREE.Group, trees: THREE.Matrix4[], shrubs: THREE.Matrix4[]) {
  const walls = group.getObjectByName('manx_cottages') as THREE.InstancedMesh;
  const bases = group.getObjectByName('manx_plinths') as THREE.InstancedMesh;
  const surface = raycastSurface(['manx_island', 'manx_hills'].map(k => group.getObjectByName(k) as THREE.Mesh));
  const waterY = GROUND_Y.manx;
  const model = createManxTerrainModel(spline, waterY);
  auditDeck(spline, surface, model);
  const indexAt = (t: number) => Math.round(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount;
  const lawn = new THREE.Vector3();
  for (const t of [0, 0.015, 0.08, 0.365, 0.52, 0.99]) {
    const i = indexAt(t);
    const f = spline.samples[i];
    assert.equal(model.townGradeAt(i), 1);
    const roadY = f.pos.y - spline.halfWidth * Math.sin(Math.abs(f.bank));
    for (const side of [-1, 1]) for (const [offset, rise] of [[16, -0.55], [26, -0.35], [48, 0.45]]) {
      lawn.copy(f.pos).addScaledVector(f.flatRight, side * offset);
      assert.ok(Math.abs(surface(lawn.x, lawn.z) - roadY - rise) < 0.35, 'street grade at ' + t);
    }
  }
  const ramp = [0.151, 0.153, 0.15425, 0.155, 0.157].map(t => model.townGradeAt(indexAt(t)));
  assert.ok(ramp[0] === 1 && ramp[4] === 0 && Math.abs(ramp[2] - 0.5) < 0.02);
  assert.ok(ramp.slice(1).every((value, i) => value < ramp[i]));

  const material = new THREE.MeshBasicMaterial();
  const supports = createViaductSupports(spline, () => material)!;
  const matrix = new THREE.Matrix4();
  let count = 0;
  for (let i = 0; i < spline.sampleCount; i += 32) {
    const f = spline.samples[i];
    const top = f.pos.y - Math.abs(f.right.y) * spline.roadWidth * 0.24 - f.up.y * 4.35;
    if (model.townGradeAt(i) > 0.65 || top <= waterY + 3.5) continue;
    supports.caps.getMatrixAt(count++, matrix);
    assert.ok(lawn.setFromMatrixPosition(matrix).distanceTo(f.pos.clone().addScaledVector(f.up, -4.35)) < 0.002);
  }
  assert.equal(supports.caps.count, count);
  assert.equal(supports.columns.count, 2 * count);
  for (const mesh of [supports.caps, supports.columns]) {
    mesh.geometry.dispose();
    mesh.dispose();
  }
  material.dispose();
  const hills = (group.getObjectByName('manx_hills') as THREE.Mesh).geometry;
  const row = new THREE.Vector3();
  // In the open span every hit must come from the island alone.
  const island = raycastSurface([group.getObjectByName('manx_island') as THREE.Mesh]);
  for (let i = 0; i < spline.sampleCount; i += 5) {
    const f = spline.samples[i];
    if (model.viaductFactorAt(i) >= 0.98) {
      for (const offset of [-55, 0, 55]) {
        row.copy(f.pos).addScaledVector(f.flatRight, offset);
        assert.equal(surface(row.x, row.z), island(row.x, row.z));
      }
    }
  }
  assert.ok(hills.index!.count > 0);
  const problems = { buriedOver05m: 0, floating: 0, submerged: 0 };
  assert.ok(walls.count >= 180 && walls.count <= 260);
  assert.equal(walls.count, bases.count);
  assert.ok(trees.length > 1000 && shrubs.length >= 500 && shrubs.length <= 700);
  const wall = new THREE.Matrix4(), base = new THREE.Matrix4(), point = new THREE.Vector3();
  const roofs: { x: number; z: number; radius: number }[] = [];
  for (let i = 0; i < walls.count; i++) {
    walls.getMatrixAt(i, wall);
    bases.getMatrixAt(i, base);
    const floor = wall.elements[13] - wall.elements[5] / 2;
    const bottom = base.elements[13] - base.elements[5] / 2;
    const { x, z } = point.setFromMatrixPosition(wall);
    const size = new THREE.Vector3().setFromMatrixScale(wall);
    const radius = Math.hypot(size.x * 0.56, size.z * 0.54);
    let nearest = Infinity, index = 0;
    for (const [j, f] of spline.samples.entries()) {
      const d = (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2;
      if (d < nearest) { nearest = d; index = j; }
    }
    const setback = model.townGradeAt(index) > 0.5 ? 10 : 16;
    assert.ok(Math.sqrt(nearest) >= spline.halfWidth + radius + setback);
    assert.ok(roofs.every(o => Math.hypot(o.x - x, o.z - z) >= radius + o.radius));
    roofs.push({ x, z, radius });
    let high = -Infinity, low = Infinity;
    for (const u of [-0.51, 0, 0.51]) for (const v of [-0.51, 0, 0.51]) {
      point.set(u, 0, v).applyMatrix4(base);
      const y = surface(point.x, point.z);
      high = Math.max(high, y);
      low = Math.min(low, y);
    }
    if (high - floor > 0.5) problems.buriedOver05m++;
    if (bottom > low || floor > high) problems.floating++;
    if (low <= waterY + 2.5) problems.submerged++;
    assert.ok(high - low <= 2.301 && bottom <= low - 2 && Math.abs(high - floor - 0.05) < 0.005);
  }
  for (const instances of [trees, shrubs]) for (const matrix of instances) {
    const { x, y, z } = point.setFromMatrixPosition(matrix);
    const size = new THREE.Vector3().setFromMatrixScale(matrix);
    const shrub = instances === shrubs;
    assert.ok(size.y >= (shrub ? 1.2 : 9) && size.y <= (shrub ? 2.4 : 16));
    const radius = Math.hypot(size.x, size.z) / 2;
    assert.ok(roofs.every(o => Math.hypot(o.x - x, o.z - z) > o.radius + radius));
    let nearest = Infinity, t = 0;
    for (const f of spline.samples) {
      const d = (f.pos.x - x) ** 2 + (f.pos.z - z) ** 2;
      if (d < nearest) { nearest = d; t = forwardT(spline, f.t); }
    }
    assert.ok(t < 0.60 || t > 0.92, 'Snaefell must remain tree-free');
    const dist = Math.sqrt(nearest);
    assert.ok(dist >= spline.halfWidth + radius + 1.35 && dist <= 120);
    if (!shrub) {
      point.set(-0.05, 0, 0.07).applyMatrix4(matrix);
      const rootDepth = surface(point.x, point.z) - point.y;
      assert.ok(rootDepth > 0 && rootDepth <= 0.5);
    }
    const ground = surface(x, z);
    if (ground - y > 0.5) problems.buriedOver05m++;
    if (ground < y) problems.floating++;
    if (ground <= waterY + 1.5) problems.submerged++;
  }
  console.log('[Manx raycast]', spline.config.isReverseVariant ? 'reverse' : 'forward',
    { cottages: walls.count, trees: trees.length, shrubs: shrubs.length, ...problems });
  assert.deepEqual(problems, { buriedOver05m: 0, floating: 0, submerged: 0 });
}


const aerial = {
  sunDir: new THREE.Vector3(1, 2, 3), sunColor: 0xffffff, mistColor: 0xab8899,
  baseHeight: 0, heightFalloff: 100, nearStart: 50, farEnd: 1400, maxDensity: 0.7, sunScatterStrength: 0.4,
};
const parent = new THREE.Group();
const loader = new EnvironmentKitLoader(parent, new SceneryLOD(), () => true, true);
await loader.mount('island_tree_01', [new THREE.Matrix4()], aerial, 'near', 0xffffff);
assert.equal(parent.children.length, 0);
loader.dispose();

for (const cfg of TRACK_CONFIGS) {
  const road = createRoadSurfaceMaterial(cfg);
  const shader = {
    uniforms: {}, fragmentShader: '#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>',
  };
  road.onBeforeCompile(shader as Parameters<typeof road.onBeforeCompile>[0], {} as THREE.WebGLRenderer);
  assert.doesNotMatch(shader.fragmentShader, /\brut(Dist)?\b/);
  assert.doesNotMatch(shader.fragmentShader, /\bpatches\b/);
  if (cfg.theme === 'manx') {
    assert.deepEqual(road.color.toArray(), [0.46, 0.49, 0.54]);
    assert.match(shader.fragmentShader, /0.62, 0.74/);
  }
  road.dispose();
  const apron = createShoulderMaterial(cfg.theme);
  const concrete = ['city', 'bridge', 'coaster', 'tunnel', 'fjord', 'manx', 'nujiang'].includes(cfg.theme);
  assert.equal(apron.name, concrete ? 'concrete' : 'gravel');
  assert.equal(!apron.map, concrete);
  apron.dispose();
  if (['manx', 'nujiang', 'bridge', 'city', 'coaster', 'island', 'fjord'].includes(cfg.theme)) {
    const normal = createWaveNormal(), sky = new THREE.Texture();
    assert.equal(normal.image.data.length, 256 * 256 * 2);
    assert.equal(normal.generateMipmaps, true);
    const water = new WaterMaterial(cfg.theme, normal, sky);
    assert.ok(water.userData.preserveShader);
    assert.equal(water.customProgramCacheKey(), 'water_v1');
    water.update(12);
    assert.equal(water.uniforms.time.value, 12);
    water.dispose();
    normal.dispose();
    sky.dispose();
  }
}
for (const theme of ['nujiang', 'manx'] as const) {
  const cfg = TRACK_CONFIGS.find(c => c.theme === theme)!;
  for (const create of [() => createRoadSurfaceMaterial(cfg), () => createShoulderMaterial('mountain')]) {
    const material = create();
    const maps = new Set([material.map!, material.normalMap!, material.roughnessMap!]);
    assert.equal(material.map!.colorSpace, THREE.SRGBColorSpace);
    assert.equal(material.aoMap, material.roughnessMap);
    let released = 0;
    maps.forEach(map => map.addEventListener('dispose', () => released++));
    material.dispose();
    const next = create();
    assert.equal(next.map, material.map);
    assert.equal(next.normalMap, material.normalMap);
    assert.equal(next.roughnessMap, material.roughnessMap);
    next.dispose();
    assert.equal(released, 0);
    releaseRoadTextureBuffers();
    assert.equal(released, 3);
    const restored = create();
    assert.equal(restored.map, material.map);
    restored.dispose();
    disposeRoadTextures();
    assert.equal(released, 6);
  }
  const terrain = new TriplanarTerrainMaterial(theme, aerial, true);
  const full = terrain.customProgramCacheKey();
  terrain.setFullQuality(false);
  assert.notEqual(terrain.customProgramCacheKey(), full);
  terrain.setFullQuality(true);
  assert.equal(terrain.customProgramCacheKey(), full);
  terrain.dispose();

  for (const direction of ['forward', 'reverse'] as const) {
    const spline = new TrackSpline(createTrackVariant(cfg, direction));
    const n = spline.sampleCount;
    for (const rail of [false, true]) {
      const { geometry, indicesPerSeg } = buildRoadsideRibbon(spline, rail, rail ? 0.82 : 0);
      const positions = geometry.getAttribute('position');
      const stride = rail ? 8 : 6;
      assert.equal(indicesPerSeg, rail ? 36 : 24);
      if (!rail) for (let i = 0; i < n; i += 37) for (const side of [-1, 1]) {
        const f = spline.samples[i];
        const outer = new THREE.Vector3().fromBufferAttribute(positions, i * stride + (side < 0 ? 2 : 5));
        const expected = f.pos.clone().addScaledVector(f.right, side * (spline.halfWidth + 1.35)).addScaledVector(f.up, -0.1);
        assert.ok(outer.distanceTo(expected) < 0.001);
      }
      assert.equal(positions.count, (n + 1) * stride);
      assert.equal(geometry.index!.count, indicesPerSeg * n);
      for (let i = 0; i < geometry.index!.count; i++) {
        const local = geometry.index!.getX(i) - Math.floor(i / indicesPerSeg) * stride;
        assert.ok(local >= 0 && local < stride * 2);
      }
      for (let i = 0; i < stride; i++) {
        assert.deepEqual(new THREE.Vector3().fromBufferAttribute(positions, i),
          new THREE.Vector3().fromBufferAttribute(positions, n * stride + i));
      }
      geometry.dispose();
    }
    const posts = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial();
    const postGeo = addRailPosts(spline, posts, 0.82, metal);
    let count = 0;
    for (const post of posts.children) {
      assert.ok(post instanceof THREE.InstancedMesh && post.castShadow && post.receiveShadow);
      count += post.count;
      post.dispose();
    }
    assert.equal(count, 2 * Math.round(spline.totalLength / 7));
    postGeo.dispose();
    metal.dispose();

    const world = new THREE.Group(), lod = new SceneryLOD();
    const kits = new EnvironmentKitLoader(world, lod, () => true, true);
    const instances: Record<string, THREE.Matrix4[]> = {};
    kits.mount = async (name, matrices) => { instances[name] = matrices; };
    const rand = createSeededRandom(cfg.id.length * 9137 + 109);
    const resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
    if (theme === 'manx') {
      finishBuild(buildIsleOfManWorld(spline, world, resources, rand, GROUND_Y.manx, lod, kits, true));
      assert.equal(world.getObjectByName('verge_bank'), undefined);
      auditManx(spline, world, instances.island_tree_01, instances.shrub_04);
      resources.forEach(r => r.dispose());
      kits.dispose();
      continue;
    }
    finishBuild(buildNujiangGorgeWorld(spline, world, resources, rand, GROUND_Y.nujiang, [], lod, kits, true));
    assert.equal(world.getObjectByName('verge_bank'), undefined);
    const terrain = world.getObjectByName('nujiang_terrain') as THREE.Mesh<THREE.PlaneGeometry>;
    // The summit seen from the pass must be inside the grid, not its NW corner.
    const positions = terrain.geometry.getAttribute('position');
    const stride = terrain.geometry.parameters.widthSegments + 1;
    let summit = 0;
    for (let i = 0; i < positions.count; i++) {
      if (positions.getX(i) + terrain.position.x > -540 || positions.getZ(i) + terrain.position.z > -1060) continue;
      if (positions.getY(i) > positions.getY(summit)) summit = i;
    }
    assert.ok(summit % stride >= 3 && Math.floor(summit / stride) >= 3);
    assert.ok(positions.getY(summit) > 256);
    const surface = raycastSurface([terrain]);
    auditDeck(spline, surface);
    const chortens = world.children.filter(o => o.name === 'nujiang_chorten');
    assert.equal(chortens.length, 3);
    for (const stupa of chortens) {
      const p = stupa.position;
      const terrace = stupa.children[0];
      stupa.updateMatrixWorld();
      const terrain = [];
      for (const dx of [-5.7, 0, 5.7]) for (const dz of [-5.7, 0, 5.7]) {
        const point = new THREE.Vector3(dx, 0, dz).applyMatrix4(stupa.matrixWorld);
        terrain.push(surface(point.x, point.z) - p.y);
      }
      assert.ok(Math.abs(Math.max(...terrain)) < 0.001);
      assert.ok(Math.min(...terrain) > terrace.position.y - terrace.scale.y * 2.8);
    }
    const rocks = { mountainside: instances.mountainside, coastal: instances.coastal_cliff_01, boulders: instances.boulder_01 };
    console.log('[Nujiang]', direction, 'mountainsides', rocks.mountainside.length, 'coastal cliffs', rocks.coastal.length);
    assert.ok(rocks.mountainside.length > 0 && rocks.coastal.length > 0);
    assert.equal(rocks.mountainside.length + rocks.coastal.length, 96);
    assert.ok(rocks.boulders.length >= 16 && rocks.boulders.length <= 24);
    const footprint = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    const tri = new THREE.Triangle();
    let maxFootGap = -Infinity;
    const placements = [...rocks.coastal, ...rocks.mountainside, ...rocks.boulders];
    for (const matrix of placements) {
      const inv = matrix.clone().invert();
      const center = p.setFromMatrixPosition(matrix);
      const ground = surface(center.x, center.z);
      const size = new THREE.Vector3().setFromMatrixScale(matrix);
      assert.ok(ground > GROUND_Y.nujiang && center.y <= ground && center.y + size.y > ground);
      for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
        q.set(u, 0, v).applyMatrix4(matrix);
        maxFootGap = Math.max(maxFootGap, q.y - surface(q.x, q.z));
      }
      const edges = (i: number) => {
        const f = spline.samples[i % n];
        return [-1, 1].map(side => f.pos.clone().addScaledVector(f.right, side * spline.halfWidth).applyMatrix4(inv));
      };
      for (let i = 0; i < n; i++) {
        q.subVectors(center, spline.samples[i].pos);
        assert.ok(q.x ** 2 + q.z ** 2 >= (spline.halfWidth + size.z / 2 + 8) ** 2);
        if (q.lengthSq() > 100 * 100) continue;
        const [a, b] = edges(i), [c, d] = edges(i + 1);
        assert.ok(!footprint.intersectsTriangle(tri.set(a, b, c)));
        assert.ok(!footprint.intersectsTriangle(tri.set(b, d, c)));
      }
    }
    resources.forEach(r => r.dispose());
    kits.dispose();
    assert.ok(maxFootGap <= 0, 'all rock feet must meet the terrain');
    console.log('[PASS]', direction, placements.length, 'rock bounds,', rocks.boulders.length, 'boulders, 0 road intersections');
  }
}
console.log('[PASS] Headless kit fallback, texture disposal, terrain tiers, ribbon seams, indices and post spacing');

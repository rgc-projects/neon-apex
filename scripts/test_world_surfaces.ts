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
import { buildIsleOfManWorld, buildNujiangGorgeWorld, buildSolarDuneWorld, buildRedrockCanyonWorld, buildSakuraCloudlineWorld } from '../src/track/SceneryBuilder';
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
  const wide = ['dune', 'canyon', 'sakura'].includes(spline.config.theme);
  const edge = hw + (wide ? 3.6 : 1.35);
  const offsets = [-edge, -hw, -hw / 2, 0, hw / 2, hw, edge];
  for (const [i, f] of spline.samples.entries()) {
    const span = !model || model.townGradeAt(i) === 0;
    for (const offset of offsets) {
      point.copy(f.pos).addScaledVector(f.right, offset);
      if (wide && Math.abs(offset) === edge) point.addScaledVector(f.up, -0.55);
      const gap = point.y - surface(point.x, point.z);
      if (gap < clearance) { clearance = gap; worst = f.t; }
      if (span) spanClearance = Math.min(spanClearance, gap);
    }
  }
  console.log(spline.config.theme, 'minimum sampled deck clearance', clearance, 'at', worst);
  console.log('Minimum span clearance', spanClearance);
  const theme = spline.config.theme;
  const min = theme === 'sakura' ? 8.5 : theme === 'canyon' || theme === 'dune' ? 9.5 : 9;
  assert.ok(Number.isFinite(clearance) && clearance >= 3.6 && spanClearance >= min);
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


// Test the whole clear opening, including the interior frame and glow strips.
function auditOpening(parent: THREE.Object3D, halfWidth: number, height: number, depth: number) {
  const opening = new THREE.Box3(new THREE.Vector3(-halfWidth + 0.001, -1, -depth),
    new THREE.Vector3(halfWidth - 0.001, height - 0.001, depth));
  const inv = parent.matrixWorld.clone().invert();
  const tri = new THREE.Triangle();
  parent.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const m = inv.clone().multiply(mesh.matrixWorld);
    const p = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    for (let i = 0; i < (index?.count ?? p.count); i += 3) {
      tri.a.fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(m);
      tri.b.fromBufferAttribute(p, index ? index.getX(i + 1) : i + 1).applyMatrix4(m);
      tri.c.fromBufferAttribute(p, index ? index.getX(i + 2) : i + 2).applyMatrix4(m);
      assert.ok(!opening.intersectsTriangle(tri), parent.name + ' opening ' + mesh.name);
    }
  });
}

type Mount = { name: string; tier: string; matrices: THREE.Matrix4[] };
function auditDaytime(spline: TrackSpline, world: THREE.Group, mounts: Mount[]) {
  const { theme } = spline.config;
  world.updateMatrixWorld(true);
  assert.equal(world.getObjectByName('verge_bank'), undefined);
  const terrain = world.getObjectByName(theme + '_terrain') as THREE.Mesh<THREE.PlaneGeometry>;
  assert.equal(terrain.geometry.index!.count, 220 * 220 * 6);
  assert.ok(terrain.material instanceof TriplanarTerrainMaterial);
  const surface = raycastSurface([terrain]);
  auditDeck(spline, surface);
  const errors = { floating: 0, buried: 0, road: 0, submerged: 0 };
  const counts: Record<string, number> = {};
  const count = (k: string) => { counts[k] = (counts[k] || 0) + 1; };
  const waters = world.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material instanceof WaterMaterial);
  assert.equal(waters.length, theme === 'dune' ? 3 : theme === 'canyon' ? 0 : 1);
  const p = new THREE.Vector3(), size = new THREE.Vector3(), q = new THREE.Vector3();
  // Conservative disc vs every continuous centreline segment. The segment
  // swept by halfWidth + shoulder contains both rendered road triangles.
  function checkSite(pos: THREE.Vector3, radius: number, depth: number, waterAllowed = false) {
    const h = surface(pos.x, pos.z);
    assert.ok(Number.isFinite(h));
    if (pos.y > h + 0.001) errors.floating++;
    if (pos.y < h - depth - 0.001) errors.buried++;
    const closest = (radius + spline.halfWidth + 3.6) ** 2;
    for (let i = 0; i < spline.sampleCount; i++) {
      const a = spline.samples[i].pos, b = spline.samples[(i + 1) % spline.sampleCount].pos;
      const dx = b.x - a.x, dz = b.z - a.z, x = pos.x - a.x, z = pos.z - a.z;
      const t = THREE.MathUtils.clamp((x * dx + z * dz) / (dx * dx + dz * dz), 0, 1);
      if ((x - t * dx) ** 2 + (z - t * dz) ** 2 < closest) { errors.road++; break; }
    }
    if (!waterAllowed) for (const water of waters) {
      water.geometry.computeBoundingSphere();
      if (Math.hypot(pos.x - water.position.x, pos.z - water.position.z) < radius + water.geometry.boundingSphere!.radius) {
        errors.submerged++;
      }
    }
  }
  for (const { name, tier, matrices } of mounts) {
    assert.ok(matrices.length > 0);
    for (const m of matrices) {
      count(name + '/' + tier);
      p.setFromMatrixPosition(m);
      size.setFromMatrixScale(m);
      const radius = Math.hypot(size.x, size.z) / 2;
      const plant = name === 'shrub_04' || name === 'island_tree_01';
      checkSite(p, radius, plant ? 0.5 : 0.38 * size.y);
      if (name === 'island_tree_01') {
        q.set(-0.05, 0, 0.07).applyMatrix4(m);
        const root = surface(q.x, q.z) - q.y;
        assert.ok(root >= 0 && root <= 0.5);
      }
      if (!plant) for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
        q.set(u, 0, v).applyMatrix4(m);
        const gap = surface(q.x, q.z) - q.y;
        assert.ok(gap >= 0 && gap < 0.38 * size.y);
      }
    }
  }
  const m = new THREE.Matrix4();
  world.traverse(o => {
    const name = o.name;
    if (o instanceof THREE.InstancedMesh) {
      const cactus = name.startsWith('saguaro_'), palm = name.startsWith('date_palm_');
      if (!cactus && !palm && name !== 'obelisk_pedestal') return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        size.setFromMatrixScale(m);
        if (!cactus && !palm) p.y -= 2.75;
        count(cactus ? 'cacti' : palm ? 'palms' : 'obelisks');
        checkSite(p, palm ? 0.7 * size.y : cactus ? size.x * 0.5 : 4.6, 0.11);
      }
    }
    if (name === 'solar_pyramid') auditOpening(o, 24, 26, 85);
    if (name === 'canyon_arch') auditOpening(o, spline.halfWidth + 1.35, 24, 14);
    if (name === 'mountain_torii') auditOpening(o, spline.halfWidth + 1.35, 21, 3);
    if (name === 'solar_gate') auditOpening(o, spline.halfWidth + 1.35, 21.7, 3);
    if (['solar_pyramid', 'canyon_arch', 'mountain_torii', 'lake_torii', 'solar_gate'].includes(name)) count(name);
    if (!(o instanceof THREE.Mesh)) return;
    if (name === 'canyon_mesa' || name === 'canyon_pillar' || name === 'fuji') {
      count(name);
      const pos = o.geometry.getAttribute('position');
      const stride = o.geometry.parameters.points.length;
      let r = 0;
      for (let i = 0; i < pos.count; i += stride) {
        q.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        r = Math.max(r, Math.hypot(q.x - o.position.x, q.z - o.position.z));
        assert.ok(Math.abs(surface(q.x, q.z) - q.y) < 0.002, name + ' skirt');
      }
      checkSite(o.position, r, 0);
    }
    const bases: Record<string, number> = { tower_core: 17, temple_plinth: 21, nemaki: 2.1,
      atrium_leg: 1.85, solar_gate_leg: 2.1, horizon_pyramid: o.scale.x };
    if (name in bases) {
      count(name);
      o.geometry.computeBoundingBox();
      p.set(0, o.geometry.boundingBox!.min.y, 0).applyMatrix4(o.matrixWorld);
      checkSite(p, bases[name], 0.002, o.parent?.name === 'lake_torii');
    }
  });
  const required = theme === 'canyon' ? { canyon_mesa: 24, canyon_arch: 4, canyon_pillar: 8, tower_core: 1 }
    : theme === 'dune' ? { solar_gate: 4, solar_pyramid: 1, atrium_leg: 10, horizon_pyramid: 2 }
      : { mountain_torii: 3, lake_torii: 1, nemaki: 8, temple_plinth: 1, fuji: 1 };
  console.log('[Daytime raycast]', theme, spline.config.isReverseVariant ? 'reverse' : 'forward', counts, errors);
  for (const [key, n] of Object.entries(required)) assert.equal(counts[key], n, key);
  assert.ok(counts['boulder_01/near'] > 0);
  if (theme === 'dune') assert.ok(counts.palms > 20 && counts.obelisks > 0 && counts['boulder_01/mid'] > 0);
  if (theme === 'canyon') assert.ok(counts.cacti > 0 && counts['mountainside/mid'] && counts['coastal_cliff_01/mid']);
  if (theme === 'sakura') assert.equal(mounts.filter(m => m.name === 'island_tree_01' && m.tier === 'near').length, 2);
  if (theme !== 'dune') assert.ok(counts['shrub_04/detail'] > 0);
  assert.deepEqual(errors, { floating: 0, buried: 0, road: 0, submerged: 0 });
}

const aerial = {
  sunDir: new THREE.Vector3(1, 2, 3), sunColor: 0xffffff, mistColor: 0xab8899,
  baseHeight: 0, heightFalloff: 100, nearStart: 50, farEnd: 1400, maxDensity: 0.7, sunScatterStrength: 0.4,
};
// The camera sees a distant instance, but only the nearby off-camera tree
// falls into the local sun shadow pass. Switching tiers must invalidate neither buffer.
{
  const lod = new SceneryLOD('ultra');
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const batch = new THREE.InstancedMesh(geometry, material, 4);
  batch.castShadow = true;
  const places = [-190, 20, 290, -500].map(z => new THREE.Matrix4().makeTranslation(0, 0, z));
  lod.addBatch(batch, places, 'near');
  lod.updateVisibility(camera);
  assert.equal(batch.count, 2);
  const matrix = new THREE.Matrix4();
  batch.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[14], 20);
  const version = batch.instanceMatrix.version;
  lod.updateVisibility(camera);
  assert.equal(batch.instanceMatrix.version, version);
  batch.onBeforeShadow(...([] as unknown as Parameters<typeof batch.onBeforeShadow>));
  assert.equal(batch.count, 1);
  batch.onAfterShadow(...([] as unknown as Parameters<typeof batch.onAfterShadow>));
  assert.equal(batch.count, 2);
  lod.setPreset('low');
  lod.updateVisibility(camera);
  assert.equal(batch.count, 1);
  camera.position.z = -1200;
  camera.updateMatrixWorld();
  lod.updateVisibility(camera);
  assert.equal(batch.visible, false);
  batch.dispose();
  geometry.dispose();
  material.dispose();
}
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
  if (['manx', 'nujiang', 'bridge', 'city', 'coaster', 'island', 'fjord', 'dune', 'sakura'].includes(cfg.theme)) {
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
for (const theme of ['nujiang', 'manx', 'canyon', 'dune', 'sakura'] as const) {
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
        const apron = theme === 'manx' || theme === 'nujiang';
        const expected = f.pos.clone().addScaledVector(f.right, side * (spline.halfWidth + (apron ? 1.35 : 3.6)))
          .addScaledVector(f.up, apron ? -0.1 : -0.55);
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
    if (theme === 'canyon' || theme === 'dune' || theme === 'sakura') {
      const mounts: Mount[] = [];
      kits.mount = async (name, matrices, _aerial, tier) => { mounts.push({ name, tier, matrices }); };
      const args = [spline, world, resources, rand, GROUND_Y[theme], lod, kits, true] as const;
      if (theme === 'canyon') finishBuild(buildRedrockCanyonWorld(...args));
      else {
        const normal = createWaveNormal(), sky = new THREE.Texture();
        const water = new WaterMaterial(theme, normal, sky);
        resources.push(water, normal, sky);
        if (theme === 'dune') finishBuild(buildSolarDuneWorld(...args, water, []));
        else finishBuild(buildSakuraCloudlineWorld(...args, water, []));
        const panorama = new THREE.Texture();
        resources.push(panorama);
        water.setSky(panorama);
        assert.equal(water.uniforms.skyMap.value, panorama);
        assert.equal(water.uniforms.skyTransform.value, panorama.matrix);
        water.update(7);
        assert.equal(water.uniforms.time.value, 7);
      }
      auditDaytime(spline, world, mounts);
      world.traverse(o => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
      resources.forEach(r => r.dispose());
      kits.dispose();
      continue;
    }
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

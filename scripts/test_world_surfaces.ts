import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { buildTrackMesh } from '../src/track/TrackBuilder';
import { buildStreetLightLayout, tunnelLightRuns, TUNNEL_LENS_OFFSET } from '../src/render/lighting/StreetLightLayout';
import { TrackSpline } from '../src/track/TrackSpline';
import { createTrackVariant } from '../src/track/TrackVariant';
import { createSeededRandom } from '../src/utils/math';
import { buildRoadsideRibbon, addRailPosts } from '../src/render/road/RoadsideGeometry';
import { createRoadSurfaceMaterial, createShoulderMaterial, disposeRoadTextures, releaseRoadTextureBuffers } from '../src/render/road/RoadSurfaceMaterial';
import { TriplanarTerrainMaterial } from '../src/render/terrain/TriplanarTerrainMaterial';
import { EnvironmentKitLoader } from '../src/render/assets/EnvironmentKitLoader';
import { createWaveNormal, WaterMaterial } from '../src/render/world/WaterMaterial';
import { buildCitySkyline, CityRole } from '../src/render/city/CitySkyline';
import { CurtainWallMaterial } from '../src/render/city/CurtainWallMaterial';
import { CityGroundMaterial } from '../src/render/city/CityGroundMaterial';
import { SceneryLOD } from '../src/render/world/SceneryLOD';
import { buildScenery, buildSuperAkinaWorld, buildRealisticMountainPass, buildRealisticSuspensionBridge, buildGrandIslandWorld,
  buildIsleOfManWorld, buildNujiangGorgeWorld, buildSolarDuneWorld, buildRedrockCanyonWorld, buildSakuraCloudlineWorld } from '../src/track/SceneryBuilder';
import { createManxTerrainModel, forwardT } from '../src/track/PilotRoadside';
import { createViaductSupports, GROUND_Y } from '../src/track/ViaductSupports';
import { finishBuild } from '../src/track/BuildSteps';
import { buildAuroraFjordWorld, buildCoasterHarbor } from '../src/track/SpectacleScenery';
import type { WorldResources } from '../src/track/DaytimeTerrain';

// Exercise the real instanced lenses and pooled geometry. Only Canvas2D
// rasterization for the unrelated signs and track textures is stubbed.
function auditStreetLights(spline: TrackSpline) {
  const { config, sampleCount: n } = spline;
  const layout = buildStreetLightLayout(spline);
  const { style, stations, spacingSamples, phaseOffset, dense } = layout;
  if (config.id === 'sub-zero') {
    assert.ok(dense && layout.overlap?.length === (n + 1) * 2);
    assert.equal(spacingSamples, 15);
    assert.equal(phaseOffset, config.isReverseVariant ? 8 : 7);
    assert.ok(Math.abs(layout.nominalPitchM - 34) < 0.1);
  }
  const daytime = ['manx', 'nujiang', 'canyon', 'dune', 'sakura'].includes(config.theme);
  assert.equal(style.enabled, !daytime);
  assert.ok(stations.length > 0);
  const track = buildTrackMesh(spline);
  assert.equal(track.streetLightLayout.stations.length, stations.length);
  const lenses = track.group.getObjectByName('streetlight_lenses') as THREE.InstancedMesh;
  const halos = track.group.getObjectByName('streetlight_halos') as THREE.InstancedMesh | undefined;
  const mist = track.group.getObjectByName('streetlight_mist') as THREE.InstancedMesh | undefined;
  const roads: THREE.Mesh[] = [];
  let disposed = 0;
  track.group.traverse(obj => {
    assert.ok(!(obj instanceof THREE.PointLight));
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.name.startsWith('track_road')) {
      roads.push(obj);
      obj.geometry.addEventListener('dispose', () => disposed++);
    }
    if (/^track_(steel|curb)/.test(obj.name)) {
      assert.equal(obj.geometry.hasAttribute('lampSpill'), !daytime);
    }
  });
  const geometry = roads[0].geometry;
  const left = geometry.getAttribute('lampLeft'), right = geometry.getAttribute('lampRight');
  const overlap = geometry.getAttribute('lampOverlap');
  const tunnel = geometry.getAttribute('tunnelLight');
  assert.equal(!!tunnel, tunnelLightRuns(spline).length > 0);
  assert.equal(!!overlap, !daytime && dense);
  for (const mesh of roads) assert.equal(mesh.geometry.getAttribute('tunnelLight'), tunnel);
  const material = roads[0].material as THREE.MeshStandardMaterial;
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  assert.equal('uLampColor' in shader.uniforms, !daytime);
  if (!daytime) {
    assert.deepEqual(shader.uniforms.uLampParams.value.toArray(), [style.diffuseIntensity, style.specIntensity]);
    assert.match(shader.fragmentShader, /BRDF_GGX\(L, V, normal, film\)/);
  }
  assert.equal(lenses.count, 2 * stations.length);
  assert.equal(halos, undefined);
  assert.equal(mist, undefined);
  assert.equal(Boolean(left || right), !daytime);
  if (daytime) {
    assert.deepEqual([style.intensity, style.diffuseIntensity, style.specIntensity], [0, 0, 0]);
  } else {
    for (const mesh of roads) {
      assert.equal(mesh.geometry.getAttribute('lampLeft'), left);
      assert.equal(mesh.geometry.getAttribute('lampRight'), right);
    }
    const matrix = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const roadStride = Math.round(right.count / (n + 1));
    assert.ok(roadStride === 2 || roadStride === 5, `Unexpected roadStride=${roadStride}`);
    const mask = (i: number) => right.getW(roadStride * (i % n));
    const step = spline.totalLength / n;
    for (const [k, station] of stations.entries()) {
      const i = station.sample, f = spline.samples[i];
      assert.equal((i - phaseOffset) % spacingSamples, 0);
      assert.ok(!spline.isInTunnel(i / n) && f.up.y >= 0.78);
      const next = stations[k + 1]?.sample ?? stations[0].sample + n;
      const mid = Math.floor((i + next) / 2);
      assert.equal(mask(mid), 0);
      assert.equal(mask(mid + 1), 0);
      for (let j = i; j < next; j++) {
        const row = j % n;
        const ds = (j <= mid ? j - i : j - next) * step;
        const portal = config.tunnelZones.some(z => z.tStart <= (row + 1) / n && z.tEnd >= (row - 1) / n);
        const fade = 1 - THREE.MathUtils.smoothstep(Math.abs(ds), 16, 24);
        const expected = portal || j === mid || j === mid + 1 ? 0 : fade;
        assert.ok(Math.abs(mask(row) - expected) < 1e-6);
        for (let col = 1; col < roadStride; col++) {
          assert.equal(right.getW(roadStride * row + col), mask(row));
        }
        assert.ok(Math.abs(left.getW(roadStride * row) - ds) < 0.001);
        if (!expected) continue;
        for (const side of [0, 1]) {
          lenses.getMatrixAt(2 * (j <= mid ? k : (k + 1) % stations.length) + side, matrix);
          p.setFromMatrixPosition(matrix);
          const attr = side ? right : left;
          for (let col = 0; col < roadStride; col++) {
            assert.ok(p.equals(new THREE.Vector3().fromBufferAttribute(attr, roadStride * row + col)));
          }
          if (i === j) {
            const head = f.pos.clone().addScaledVector(f.up, 10.85)
              .addScaledVector(f.right, (side ? 1 : -1) * (spline.halfWidth - 3.2));
            assert.ok(p.distanceTo(head) < 0.002);
          }
        }
      }
    }
    assert.equal(mask(0), 0);
    for (const attr of [left, right]) {
      for (let col = 0; col < roadStride; col++) {
        assert.deepEqual(new THREE.Vector4().fromBufferAttribute(attr, col),
          new THREE.Vector4().fromBufferAttribute(attr, roadStride * n + col));
      }
    }
  }
  track.dispose();
  assert.equal(disposed, roads.length);
}

{
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  try {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
      createElement: () => ({ getContext: () => context }),
    } });
    for (const cfg of TRACK_CONFIGS) {
      let forward: ReturnType<typeof auditUrban> | undefined;
      let harbor: ReturnType<typeof auditCoaster> | undefined;
      for (const direction of ['forward', 'reverse'] as const) {
        const spline = new TrackSpline(createTrackVariant(cfg, direction));
        auditStreetLights(spline);
        if (cfg.theme === 'coaster') {
          const layout = auditCoaster(spline);
          if (direction === 'forward') harbor = layout;
          else assert.deepEqual(layout, harbor, 'coaster reversed waterfront');
        }
        if (cfg.theme === 'city' || cfg.theme === 'tunnel') {
          const layout = auditUrban(spline);
          if (direction === 'forward') forward = layout;
          else assert.deepEqual(layout, forward, cfg.id + ' reversed urban layout');
        }
      }
    }
    // Force overlap at the midpoint (13 * 1.45 m < 24 m) and place a
    // portal clear of station 18's 18m exclusion zone so both midpoint zeroing and portal masking are exercised.
    const base = TRACK_CONFIGS.find(cfg => cfg.theme === 'city')!;
    const scale = 1500 * 1.45 / new TrackSpline(base).totalLength;
    const compact = new TrackSpline({
      ...base,
      id: 'compact-legacy-test',
      points: base.points.map(p => ({ ...p, x: p.x * scale, y: p.y * scale, z: p.z * scale })),
      tunnelZones: [{ tStart: 62.5 / 1500, tEnd: 72.5 / 1500 }],
    });
    auditStreetLights(compact);
    const { spill } = buildStreetLightLayout(compact);
    assert.ok(spill![18] > 0 && spill![20] > 0 && spill![44] > 0);
    for (const i of [31, 32, 63, 67, 72]) assert.equal(spill![i], 0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original);
    else Reflect.deleteProperty(globalThis, 'document');
  }
  console.log('[PASS] Streetlight lens alignment, reach, portals, seam, daylight and pooled disposal');
}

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
  const wide = ['city', 'tunnel', 'akina', 'mountain', 'bridge', 'island', 'dune', 'canyon', 'sakura'].includes(spline.config.theme);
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
  // The unmodified Hyperion shoulder dips to 3.297585m over open water.
  // There is no land beneath this bridge, so guard its actual water gap.
  const min = theme === 'akina' ? 10.5 : theme === 'mountain' ? 8.5 : theme === 'island' ? 9.5 :
    theme === 'bridge' ? 3.2975 : theme === 'sakura' ? 8.5 : theme === 'canyon' || theme === 'dune' ? 9.5 : 9;
  assert.ok(Number.isFinite(clearance) && spanClearance >= min);
  if (theme !== 'bridge') assert.ok(clearance >= 3.6);
}

function auditTokyo(spline: TrackSpline, buildings: THREE.Box3[], glassBatches: THREE.InstancedMesh[], group: THREE.Group) {
  // 299 glass buildings + 1 Bayshore Lattice Landmark Tower at (720, 576) = 300 total sites
  assert.equal(buildings.length, 299);
  const towerSteel = group.getObjectByName('bayshore_tower_steel') as THREE.Mesh;
  const towerLights = group.getObjectByName('bayshore_tower_lights') as THREE.Mesh;
  assert.ok(towerSteel && towerLights, 'missing BayshoreTower landmark meshes');
  assert.equal(towerSteel.position.x, 720);
  assert.equal(towerSteel.position.z, 576);
  const glass = glassBatches[0];
  const anchors = [[-288, -648, 290], [-288, 432, 235]];
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  // Map every podium site to its max top Y across ALL silhouette glass batches (box, chamfer, cylinder, slanted, diagrid)
  const siteMaxTop = new Array<number>(buildings.length).fill(-Infinity);
  const partCenter = new THREE.Vector3();
  for (const batch of glassBatches) {
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      const bx = matrix.elements[12], bz = matrix.elements[14];
      const topY = matrix.elements[13] + matrix.elements[5] / 2;
      partCenter.set(bx, 0, bz);
      for (let b = 0; b < buildings.length; b++) {
        const box = buildings[b];
        if (bx >= box.min.x - 0.05 && bx <= box.max.x + 0.05 && bz >= box.min.z - 0.05 && bz <= box.max.z + 0.05) {
          if (topY > siteMaxTop[b]) siteMaxTop[b] = topY;
          break;
        }
      }
    }
  }
  const roles = glass.geometry.getAttribute('aBldgSeed');
  const podiumIndices: number[] = [];
  for (let i = 0; i < glass.count; i++) {
    if (roles.getW(i) === CityRole.Podium) podiumIndices.push(i);
  }
  assert.equal(podiumIndices.length, buildings.length);
  let canyon = 0, landmarks = 0, rotated = 0;
  const bands = [0, 0, 0, 0];
  for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
    const box = buildings[bIdx];
    glass.getMatrixAt(podiumIndices[bIdx], matrix);
    const x = matrix.elements[12], z = matrix.elements[14];
    scale.setFromMatrixScale(matrix);
    assert.ok(scale.x >= 32 && scale.x <= 46 && scale.z >= 26 && scale.z <= 44);
    assert.ok(box.max.x <= 612 || box.min.z >= 396 || box.max.z <= -396, 'bay frontage');
    // The avenues extend out of Turn 1 beyond the financial canyon.
    assert.ok(box.min.z >= -396 || box.min.x >= 36 || box.max.x <= -36, 'north avenue');
    assert.ok(box.min.x >= 0 || box.min.z >= -396 || box.max.z <= -468, 'west avenue');
    let distance = Infinity, gap = Infinity;
    for (const { pos } of spline.samples) {
      distance = Math.min(distance, Math.hypot(pos.x - x, pos.z - z));
      gap = Math.min(gap, Math.hypot(Math.max(0, box.min.x - pos.x, pos.x - box.max.x),
        Math.max(0, box.min.z - pos.z, pos.z - box.max.z)) - spline.halfWidth);
    }
    const yaw = Math.abs(Math.atan2(matrix.elements[8], matrix.elements[10]));
    assert.ok(yaw <= (distance >= 200 ? Math.PI / 30 : 0));
    if (yaw > 0.01) rotated++;
    const height = siteMaxTop[bIdx] - box.min.y;
    if (Math.abs(x) === 56) {
      assert.ok([-144, -216, -288].includes(z) && height >= 72 && height <= 102);
      assert.ok(gap >= 17 && gap <= 23);
      canyon++;
      continue;
    }
    assert.ok(gap >= 22, 'Tokyo road-edge setback');
    const anchor = anchors.find(([a, b]) => a === x && b === z);
    if (anchor) {
      assert.ok(Math.abs(height - anchor[2]) < 0.001);
      landmarks++;
      continue;
    }
    const cbd = [[-288, -648], [720, 576], [-288, 432]].some(([a, b]) => Math.hypot(x - a, z - b) <= 180);
    const band = distance < 80 ? 0 : distance < 200 ? 1 : cbd ? 3 : 2;
    const [low, high] = [[18, 36], [45, 95], [85, 140], [145, 200]][band];
    assert.ok(height >= low && height <= high);
    bands[band]++;
  }
  assert.ok(canyon === 6 && landmarks === 2 && rotated > 0 && bands.every(n => n > 0));

  // Independently raycast in plan against rendered bounds. The reverse run
  // checks the opposite approaches, including the start/finish wrap.
  const obstacles = buildings.map(b => {
    const expanded = b.clone().expandByScalar(4);
    expanded.min.y = -1;
    expanded.max.y = 1;
    return expanded;
  });
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), aim = new THREE.Vector3();
  for (const { pos, s } of spline.samples) {
    ray.origin.set(pos.x, 0, pos.z);
    for (const ahead of [75, 120, 150]) {
      const target = spline.getFrameAtDistance(s + ahead);
      for (const side of [-1, 0, 1]) {
        aim.copy(target.pos).addScaledVector(target.right, side * spline.halfWidth).setY(0);
        ray.lookAt(aim);
        const lengthSq = ray.origin.distanceToSquared(aim);
        for (const obstacle of obstacles) {
          if (ray.intersectBox(obstacle, hit) && ray.origin.distanceToSquared(hit) <= lengthSq) {
            assert.fail(`Tokyo sightline blocked at ${s}m, looking ${ahead}m ahead, side ${side}`);
          }
        }
      }
    }
  }
}

// Stage D: measure architectural height from the rendered podium, excluding roof plant.
function auditHarborHeights(heights: Map<THREE.Box3, number>, surface: (x: number, z: number) => number) {
  const shore: number[] = [], ridge: number[] = [];
  let corridor = 0, hotels = 0, middle = 0;
  for (const i of [14, 15]) for (const j of [-6, 0]) {
    assert.equal(surface(i * 66, j * 66), GROUND_Y.city + 3, 'missing pier deck');
  }
  for (const [base, h] of heights) {
    const { x, z } = base.getCenter(new THREE.Vector3());
    const i = x / 66, j = z / 66;
    assert.ok(Number.isInteger(i) && Number.isInteger(j));
    assert.ok(!((i === 14 || i === 15) && (j === -6 || j === 0)), 'occupied pier reserve');
    // Expand the three basin rectangles in grid space, including both projecting piers.
    const byWater = (r: number) => (i >= 12 - r && i <= 17 + r) ||
      (i >= 5 - r && i <= 13 + r && j >= 2 - r) ||
      (i >= 4 - r && i <= 8 + r && j >= -3 - r && j <= 1 + r);
    const terrace = Math.round((base.min.y - GROUND_Y.city - 3) / 12);
    // Forward t=0.56 is at (732, -339), facing south along the waterfront.
    const exit = Math.abs(x - 732) <= 150 && z >= -339 && z <= -159;
    if (exit) corridor++;
    if (byWater(1)) shore.push(h);
    if (exit || byWater(1)) {
      assert.ok(h >= 17.999 && h <= 28.5, `harbor shore/exit (${x},${z}) ${h}m`);
    } else if (terrace === 0 && byWater(2)) {
      assert.ok(h >= 25.999 && h <= 40.001, 'hotel street');
      hotels++;
    } else if (terrace >= 4) {
      assert.ok(h >= 43.999 && h <= 68.001, 'harbor ridge');
      ridge.push(h);
    } else {
      assert.ok(h >= 31.999 && h <= 52.001, 'hillside district');
      middle++;
    }
  }
  assert.deepEqual([shore.length, corridor, hotels, middle, ridge.length], [56, 4, 42, 187, 142]);
  const mean = (a: number[]) => a.reduce((sum, h) => sum + h, 0) / a.length;
  assert.ok(mean(ridge) > mean(shore) + 25, 'ridge must rise above the waterfront');
}

function auditIndustrialHeights(spline: TrackSpline, heights: Map<THREE.Box3, number>) {
  const exits = [0.22, 0.68, 0.985].map(t => ({ t, early: [] as number[], late: [] as number[] }));
  let start = 0, lowBasin = 0, towers = 0, plant = 0, landmarks = 0;
  for (const [base, h] of heights) {
    const { x, z } = base.getCenter(new THREE.Vector3());
    let distance = Infinity, t = 0;
    for (const sample of spline.samples) {
      const d = Math.hypot(sample.pos.x - x, sample.pos.z - z);
      if (d < distance) {
        distance = d;
        t = forwardT(spline, sample.t);
      }
    }
    let ramp = false;
    for (const exit of exits) {
      const run = ((t - exit.t + 1) % 1) * spline.totalLength;
      if (distance > 210 || run > 160) continue;
      ramp = true;
      (run <= 80 ? exit.early : exit.late).push(h);
      if (exit.t === 0.985) assert.ok(h >= 49.999 && h <= 80.001, 'last exit across lap seam');
    }
    if ((t >= 0.985 || t <= 0.015) && distance <= 168) {
      assert.ok(h >= 49.999 && h <= 80.001, 'start corridor');
      start++;
    } else if (t >= 0.22 && t <= 0.46) {
      if (distance <= 168 || ramp) {
        assert.ok(h >= 45.999 && h <= 72.001, 'near basin');
        lowBasin++;
      } else {
        assert.ok(h >= 89.999 && h <= 144.001, 'outer basin');
        if (h >= 120) towers++;
      }
    } else if (t >= 0.68 && t <= 0.86) {
      if (h > 105.001) {
        assert.ok(!ramp && distance > 168 && h >= 114.999 && h <= 140.001, 'energy tower');
        landmarks++;
      } else {
        assert.ok(h >= 59.999, 'energy plant');
        plant++;
      }
    }
  }
  assert.ok(start > 0 && lowBasin > 0 && towers > 0);
  assert.ok(landmarks > 0 && landmarks < plant / 5, 'sparse energy landmarks');
  for (const { t, early, late } of exits) {
    assert.ok(early.length && late.length, `empty exit samples at ${t}`);
    assert.ok(Math.max(...early) < (t === 0.68 ? 86 : 65), `tall building at exit ${t}`);
    assert.ok(Math.min(...late) > Math.max(...early), `missing uphill skyline at exit ${t}`);
  }
}

function auditUrban(spline: TrackSpline) {
  const { config: cfg } = spline;
  const world = buildScenery(spline);
  const get = (name: string) => {
    const mesh = world.group.getObjectByName(name);
    assert.ok(mesh instanceof THREE.InstancedMesh, name);
    return mesh;
  };
  const ground = get('urban_ground'), glass = get('urban_glass');
  assert.ok(ground.material instanceof CityGroundMaterial && glass.material instanceof CurtainWallMaterial);
  const extraGlass = ['chamfer', 'cylinder', 'slanted', 'diagrid']
    .map(s => world.group.getObjectByName('urban_glass_' + s))
    .filter((m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh);
  const glassBatches = [glass, ...extraGlass];
  const roofs = get('urban_roofs');
  const batch = [...glassBatches, roofs, get('urban_lights')];
  const matrix = new THREE.Matrix4();
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const surface = raycastSurface(Array.from({ length: ground.count }, (_, i) => {
    const tile = new THREE.Mesh(ground.geometry, ground.material);
    ground.getMatrixAt(i, tile.matrix);
    tile.matrixAutoUpdate = false;
    tile.matrixWorldNeedsUpdate = true;
    return tile;
  }));
  const floor = GROUND_Y[cfg.theme];
  const marina = cfg.id === 'monaco-harbor';
  const tokyo = cfg.id === 'neo-tokyo';
  const water = world.group.children.find(o => o instanceof THREE.Mesh && o.material instanceof WaterMaterial);
  assert.equal(!!water, marina || tokyo);
  if (water instanceof THREE.Mesh) assert.ok(water.material.defines.MARINA && water.material.defines.REFLECT_SKY);
  if (tokyo) {
    assert.ok(water instanceof THREE.Mesh);
    const bay = raycastSurface([water]);
    for (let z = -395; z <= 395; z += 10) {
      assert.equal(surface(611, z), floor);
      for (const x of [613, 648, 792, 936, 1080, 1152]) {
        assert.equal(surface(x, z), -Infinity, 'parcel covering bay');
        assert.ok(Math.abs(bay(x, z) - (floor - 1)) < 0.001);
      }
    }
    for (const z of [-397, 397]) assert.equal(surface(648, z), floor);
  }
  auditDeck(spline, (x, z) => Math.max(water?.position.y ?? -Infinity, surface(x, z)));
  const buildings: THREE.Box3[] = [], parts: THREE.Box3[] = [];
  const bodyParts = new Set<THREE.Box3>();
  const role = glass.geometry.getAttribute('aBldgSeed');
  for (const mesh of batch) {
    assert.equal(mesh.userData.cityProfile, cfg.id === 'sub-zero' ? 'sub-zero-industrial' : cfg.id);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const box = unit.clone().applyMatrix4(matrix);
      if (water) assert.ok(box.min.y > water.position.y, 'submerged building');
      // Industrial chimneys are in the roof batch. Equipment and gallery slabs are <= 4 m.
      if (!tokyo && (mesh === glass || (mesh === roofs && matrix.elements[5] > 4))) bodyParts.add(box);
      if (mesh === glass && role.getW(i) === CityRole.Podium) {
        buildings.push(box);
        for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
          const p = new THREE.Vector3(u, -0.5, v).applyMatrix4(matrix);
          assert.ok(Math.abs(p.y - surface(p.x, p.z)) < 0.002, 'floating or buried podium');
        }
      }
      parts.push(box);
    }
  }
  assert.equal(buildings.length, tokyo ? 299 : marina ? 430 : 338);
  if (tokyo) auditTokyo(spline, buildings, glassBatches, world.group);
  // Every rendered tier, stack, roof and beacon must bear on the next lower solid.
  const heights = new Map<THREE.Box3, number>();
  const center = new THREE.Vector3();
  const contains = (b: THREE.Box3) => center.x >= b.min.x && center.x <= b.max.x &&
    center.z >= b.min.z && center.z <= b.max.z;
  for (const box of parts) {
    box.getCenter(center);
    const base = buildings.find(contains)!;
    assert.ok(base && box.min.x >= base.min.x - 0.001 && box.max.x <= base.max.x + 0.001 &&
      box.min.z >= base.min.z - 0.001 && box.max.z <= base.max.z + 0.001);
    if (bodyParts.has(box)) heights.set(base, Math.max(heights.get(base) ?? 0, box.max.y - base.min.y));
    if (box === base) continue;
    assert.ok(parts.some(other => contains(other) && Math.abs(other.max.y - box.min.y) < 0.002),
      'unsupported roof, service deck or beacon');
  }
  if (!tokyo) {
    assert.equal(heights.size, buildings.length);
    if (marina) auditHarborHeights(heights, surface);
    else auditIndustrialHeights(spline, heights);
  }
  // Sweep the road edges plus 5 m for tunnel shell, poles and signage.
  const road = new THREE.Box3();
  const p = new THREE.Vector3();
  for (let i = 0; i < spline.sampleCount; i++) {
    road.makeEmpty();
    for (const f of [spline.samples[i], spline.samples[(i + 1) % spline.sampleCount]]) {
      for (const sign of [-1, 1]) road.expandByPoint(p.copy(f.pos).addScaledVector(f.right, sign * (spline.halfWidth + 5)));
    }
    assert.ok(!buildings.some(b => b.min.x <= road.max.x && b.max.x >= road.min.x &&
      b.min.z <= road.max.z && b.max.z >= road.min.z), 'road envelope intersects building');
  }
  const columns = get('viaduct_columns'), caps = get('viaduct_caps');
  let piers = 0;
  for (let i = 0; i < spline.sampleCount; i += 32) {
    const f = spline.samples[i];
    if (cfg.theme === 'tunnel' && cfg.tunnelZones.some(z =>
      f.s >= z.tStart * spline.totalLength - 3 && f.s <= z.tEnd * spline.totalLength + 3)) continue;
    caps.getMatrixAt(piers++, matrix);
    assert.ok(p.setFromMatrixPosition(matrix).distanceTo(f.pos.clone().addScaledVector(f.up, -4.35)) < 0.001);
  }
  assert.ok(piers > 0 && caps.count === piers && columns.count === piers * 2);
  assert.equal(piers, cfg.id === 'sub-zero' ? (cfg.isReverseVariant ? 20 : 21) : 47);
  for (let i = 0; i < columns.count; i++) {
    columns.getMatrixAt(i, matrix);
    p.set(0, -0.5, 0).applyMatrix4(matrix);
    assert.ok(Math.abs(p.y - (marina ? floor : surface(p.x, p.z))) < 0.002);
  }
  const vault = world.group.getObjectByName('urban_vault') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  assert.equal(vault.material.map!.wrapT, THREE.MirroredRepeatWrapping);
  assert.equal(world.group.getObjectByName('tunnel_lenses'), undefined);
  assert.equal(world.group.getObjectByName('tunnel_halos'), undefined);
  const rails = world.group.getObjectByName('tunnel_led_rails') as THREE.Mesh;
  assert.ok(rails && rails.geometry.getAttribute('position').count > 0);
  const ray = new THREE.Raycaster();
  let railCheckCount = 0;
  for (const { start, end } of tunnelLightRuns(spline)) {
    const samples = Math.max(4, Math.floor((end - start) / 40));
    for (let i = 1; i < samples; i++) {
      const f = spline.getFrameAtDistance(start + ((end - start) * i) / samples);
      for (const d of [0, spline.halfWidth, -spline.halfWidth]) {
        ray.set(p.copy(f.pos).addScaledVector(f.right, d), f.up);
        const hit = ray.intersectObject(vault, false)[0];
        assert.ok(hit && hit.distance > (d === 0 ? 10 : 4), 'road to tunnel lining clearance');
      }
      for (const sign of [-1, 1]) {
        ray.set(p.copy(f.pos).addScaledVector(f.right, sign * TUNNEL_LENS_OFFSET), f.up);
        const railHit = ray.intersectObject(rails, false)[0];
        assert.ok(railHit && railHit.distance > 9, 'continuous LED rail clearance & presence');
        railCheckCount++;
      }
    }
  }
  assert.ok(railCheckCount > 0);
  if (cfg.id === 'sub-zero') assert.equal(railCheckCount, 84);
  const pending = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture | THREE.InstancedMesh>();
  world.group.traverse(obj => {
    assert.ok(!(obj instanceof THREE.PointLight));
    if (!(obj instanceof THREE.Mesh)) return;
    pending.add(obj.geometry);
    pending.add(obj.material);
    if (obj.material.map) pending.add(obj.material.map);
    if (obj instanceof THREE.InstancedMesh) pending.add(obj);
    if (obj.material instanceof WaterMaterial) pending.add(obj.material.uniforms.waves.value);
  });
  for (const resource of pending) {
    const events: THREE.EventDispatcher<{ dispose: {} }> = resource;
    events.addEventListener('dispose', () => assert.ok(pending.delete(resource)));
  }
  world.dispose();
  assert.equal(pending.size, 0);
  console.log('[Urban raycast]', cfg.id, cfg.isReverseVariant ? 'reverse' : 'forward', buildings.length, 'sites,', piers, 'piers,', railCheckCount, 'rail checks');
  return [ground, ...batch].map(mesh => mesh.instanceMatrix.array);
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
    { cottages: walls.count, trees: trees.length, shrubs: shrubs.length, dryStoneWalls: Boolean(group.getObjectByName('manx_drystone_walls')), ...problems });
  assert.ok(group.getObjectByName('manx_drystone_walls'), 'manx_drystone_walls must be mounted');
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
    // The stays are tested in world space against the banked corridor below.
    if (mesh instanceof THREE.InstancedMesh && mesh.name === 'steel_stays') return;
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
  const obeliskCoords: THREE.Vector3[] = [];
  world.traverse(o => {
    const name = o.name;
    if (o instanceof THREE.InstancedMesh) {
      const cactus = name.startsWith('saguaro_'), palm = name.startsWith('date_palm_'), cedar = name.startsWith('sugi_');
      const lantern = name === 'sakura_toro_lanterns';
      if (!cactus && !palm && !cedar && !lantern && name !== 'obelisk_pedestal') return;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        size.setFromMatrixScale(m);
        if (name === 'obelisk_pedestal') {
          obeliskCoords.push(p.clone());
          const pedH = 5.5 * size.y;
          p.y -= 2.75 * size.y;
          // 9-point rotated footprint grounding: every corner/edge/center must meet or embed into the dune mesh
          for (const lx of [-3.25, 0, 3.25]) for (const lz of [-3.25, 0, 3.25]) {
            q.set(lx, -2.75, lz).applyMatrix4(m);
            const h = surface(q.x, q.z);
            assert.ok(Number.isFinite(h), `obelisk ${i} footprint off-terrain`);
            if (q.y > h + 0.001) errors.floating++;
            assert.ok(h - q.y <= 0.42 * pedH, `obelisk ${i} corner buried ${(h - q.y).toFixed(3)}m > 42% of ${pedH.toFixed(2)}m`);
          }
          count('obelisks');
          checkSite(p, 4.6, 0.42 * pedH);
        } else if (cedar) {
          count('cedars');
          checkSite(p, size.x * 0.34, 0.16);
        } else if (lantern) {
          count('lanterns');
          checkSite(p, 1.2, 0.25);
        } else {
          count(cactus ? 'cacti' : 'palms');
          checkSite(p, palm ? 0.7 * size.y : size.x * 0.5, 0.11);
        }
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
  if (theme === 'dune') {
    assert.ok(counts.palms > 20 && counts.obelisks >= 14 && counts['boulder_01/mid'] > 0);
    // Every Solar Gate approach must have its ceremonial pair (left + right) of obelisks
    for (const gt of [0.22, 0.49, 0.72, 0.87]) {
      const approachT = gt === 0.87 ? 0.830 : gt - 0.024;
      const frame = spline.getFrameAtDistance(forwardT(spline, approachT) * spline.totalLength);
      let left = 0, right = 0;
      for (const pos of obeliskCoords) {
        const dx = pos.x - frame.pos.x, dz = pos.z - frame.pos.z;
        const along = Math.abs(dx * frame.tangent.x + dz * frame.tangent.z);
        const across = dx * frame.flatRight.x + dz * frame.flatRight.z;
        if (along < 18 && Math.abs(across) > spline.halfWidth + 20 && Math.abs(across) < spline.halfWidth + 55) {
          if (across < 0) left++; else right++;
        }
      }
      assert.ok(left >= 1 && right >= 1,
        `solar_gate ${gt} (${spline.config.isReverseVariant ? 'reverse' : 'forward'}) missing ceremonial obelisk pair (L=${left}, R=${right})`);
    }
  }
  if (theme === 'canyon') {
    assert.equal(counts.cacti, 300);
    assert.equal(counts['boulder_01/near'], 30);
    assert.equal(counts['shrub_04/detail'], 280);
    assert.equal(mounts.some(m => m.name === 'mountainside'), false, 'canyon must not mount dark cliff scans');
  }
  if (theme === 'sakura') {
    assert.equal(mounts.filter(m => m.name === 'island_tree_01' && m.tier === 'near').length, 3);
    const totalTrees = (counts['island_tree_01/near'] ?? 0) + (counts['island_tree_01/mid'] ?? 0);
    assert.ok(totalTrees >= 750, `sakura photo-scanned tree count ${totalTrees} < 750`);
    assert.equal(counts['mountainside/mid'] ?? 0, 0, 'sakura should not mount dark mountainside cliff chunks');
    assert.ok((counts['boulder_01/near'] ?? 0) <= 24, `sakura boulders ${counts['boulder_01/near']} > 24 mobile cap`);
    assert.ok((counts.lanterns ?? 0) >= 10, `sakura toro lanterns ${counts.lanterns ?? 0} < 10`);
  }
  if (theme !== 'dune') assert.ok(counts['shrub_04/detail'] > 0);
  assert.deepEqual(errors, { floating: 0, buried: 0, road: 0, submerged: 0 });
}

// Stage C: collect each building's full height across all facade shapes, including twin shafts.
function auditIslandHarbor(spline: TrackSpline, world: THREE.Group) {
  const meshes: THREE.InstancedMesh[] = [];
  world.traverse(o => {
    if (o instanceof THREE.InstancedMesh && o.name.startsWith('harbor_')) meshes.push(o);
  });
  assert.equal(meshes.length, 8);
  assert.equal(new Set(meshes.map(mesh => mesh.material)).size, 4);
  const plots: { x: number; z: number; radius: number; base: number; seed: number }[] = [];
  const tops = new Map<number, number>();
  const matrix = new THREE.Matrix4(), size = new THREE.Vector3();
  for (const mesh of meshes) {
    const data = mesh.geometry.getAttribute('aBldgSeed');
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      size.setFromMatrixScale(matrix);
      if (mesh.name === 'harbor_roofs') {
        // Normal roof equipment fits within 5 m. Antenna masts are 21 m tall.
        assert.ok(size.y <= 5, `island roof ${i} has a mast`);
      }
      if (!data) continue;
      const seed = data.getY(i), y = matrix.elements[13];
      tops.set(seed, Math.max(tops.get(seed) ?? -Infinity, y + size.y / 2));
      if (data.getW(i) !== CityRole.Podium) continue;
      plots.push({ x: matrix.elements[12], z: matrix.elements[14], radius: 0.53 * Math.hypot(size.x, size.z),
        base: y - size.y / 2, seed });
    }
  }
  assert.equal(plots.length, 145);
  assert.equal(tops.size, plots.length);
  const zones = [0, 0, 0, 0, 0];
  const ranges = [[15, 25], [20, 32], [18, 30], [48, 68], [26, 42]];
  for (const [i, { x, z, radius, base, seed }] of plots.entries()) {
    const zone = x < 270 ? 0 : z < -205 ? 1 : z >= 220 ? 2
      : Math.hypot((x - 540) / 105, (z - 95) / 90) <= 1 ? 3 : 4;
    zones[zone]++;
    const [min, max] = ranges[zone], h = tops.get(seed)! - base;
    assert.ok(h >= min && h <= max, `island plot ${i} height ${h} outside ${min}-${max} m`);
    const distance = Math.abs(z + 0.244 * x) / Math.hypot(1, 0.244);
    assert.ok(distance >= 26 + radius, `island plot ${i} blocks the volcano corridor`);
    for (let j = 0; j < i; j++) {
      const other = plots[j];
      assert.ok(Math.hypot(x - other.x, z - other.z) >= radius + other.radius,
        `island plots ${i} and ${j} overlap`);
    }
  }
  assert.deepEqual(zones, [33, 31, 33, 8, 40]);

  const peak = new THREE.Vector3(1316.41, 324.94, -320.50);
  for (const t of [0, 0.928, 0.945]) {
    const eye = spline.getFrameAtDistance(forwardT(spline, t) * spline.totalLength).pos.clone();
    eye.y += 2;
    const ray = new THREE.Raycaster(eye, peak.clone().sub(eye).normalize(), 0, eye.distanceTo(peak));
    const [hit] = ray.intersectObjects(meshes, false);
    assert.ok(!hit, `island volcano blocked at t=${t} by ${hit?.object.name} instance ${hit?.instanceId}`);
  }
  return meshes.map(mesh => ({
    name: mesh.name, matrices: mesh.instanceMatrix.array.slice(),
    seeds: mesh.geometry.getAttribute('aBldgSeed')?.array.slice(),
  }));
}

// Minimum distance to the continuous road, independent of the builders' spatial index.
function intersectsRoad(spline: TrackSpline, pos: THREE.Vector3, radius: number, shoulder = 3.6) {
  const limit = (spline.halfWidth + shoulder + radius) ** 2;
  for (let i = 0; i < spline.sampleCount; i++) {
    const a = spline.samples[i].pos, b = spline.samples[(i + 1) % spline.sampleCount].pos;
    const x = pos.x - a.x, z = pos.z - a.z;
    if (x * x + z * z > limit * 2) continue;
    const dx = b.x - a.x, dz = b.z - a.z, lengthSq = dx * dx + dz * dz;
    const t = lengthSq ? THREE.MathUtils.clamp((x * dx + z * dz) / lengthSq, 0, 1) : 0;
    if ((x - t * dx) ** 2 + (z - t * dz) ** 2 < limit) return true;
  }
  return false;
}

// Stage E: use the actual quay and facade transforms, including shafts in non-box batches.
function auditWaterfront(spline: TrackSpline, world: THREE.Group, entryMobile: boolean) {
  const { theme } = spline.config, fjord = theme === 'fjord';
  const batches = world.children.filter((o): o is THREE.InstancedMesh =>
    o instanceof THREE.InstancedMesh && o.name.startsWith(theme + '_'));
  assert.equal(batches.length, fjord ? 4 : 8);
  const quays = batches.find(o => o.name === theme + '_quays')!;
  assert.ok(quays.material instanceof CityGroundMaterial);
  assert.equal(quays.count, fjord ? 44 : 244);
  const matrix = new THREE.Matrix4(), center = new THREE.Vector3(), size = new THREE.Vector3();
  const cube = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const plots = Array.from({ length: quays.count }, (_, i) => {
    quays.getMatrixAt(i, matrix);
    center.setFromMatrixPosition(matrix);
    size.setFromMatrixScale(matrix);
    assert.ok(Math.abs(size.y - (fjord ? 0.55 : 4.5)) < 0.001);
    assert.ok(!intersectsRoad(spline, center, Math.hypot(size.x, size.z) / 2), theme + ' quay on road ' + i);
    return { x: center.x, z: center.z, deck: cube.clone().applyMatrix4(matrix), height: 0, peak: 0 };
  });
  for (const [i, { deck }] of plots.entries()) {
    for (let j = 0; j < i; j++) {
      const other = plots[j].deck;
      assert.ok(deck.min.x >= other.max.x || other.min.x >= deck.max.x ||
        deck.min.z >= other.max.z || other.min.z >= deck.max.z, theme + ' quay overlap ' + i + ',' + j);
    }
  }
  let podiums = 0;
  for (const mesh of batches) {
    if (mesh === quays) continue;
    assert.equal(mesh.userData.cityProfile, fjord ? 'aurora-village' : 'coaster-harbor');
    const data = mesh.geometry.getAttribute('aBldgSeed');
    if (data) {
      assert.ok(mesh.material instanceof CurtainWallMaterial);
      assert.equal(!!mesh.material.defines.CITY_ENTRY, entryMobile);
    }
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const box = cube.clone().applyMatrix4(matrix);
      // Containment in a road-clear, disjoint deck also covers offset twins, roofs and lights.
      const plot = plots.find(({ deck }) => box.min.x >= deck.min.x && box.max.x <= deck.max.x &&
        box.min.z >= deck.min.z && box.max.z <= deck.max.z);
      assert.ok(plot && box.min.y >= plot.deck.max.y - 0.002, mesh.name + ' off quay ' + i);
      plot.peak = Math.max(plot.peak, box.max.y - plot.deck.max.y);
      if (!data) continue;
      if (data.getW(i) === CityRole.Podium) {
        assert.equal(plot, plots[podiums++]);
        assert.equal(matrix.elements[12], plot.x);
        assert.equal(matrix.elements[14], plot.z);
        assert.ok(Math.abs(box.min.y - plot.deck.max.y) < 0.002);
        const scale = fjord ? 1.42 : 1.62;
        plot.deck.getSize(size);
        assert.ok(Math.abs(size.x - matrix.elements[0] * scale) < 0.001);
        assert.ok(Math.abs(size.z - matrix.elements[10] * scale) < 0.001);
      }
      plot.height = Math.max(plot.height, box.max.y - plot.deck.max.y);
    }
  }
  assert.equal(podiums, plots.length);
  const layout = batches.map(mesh => ({
    name: mesh.name, matrices: mesh.instanceMatrix.array, seeds: mesh.geometry.getAttribute('aBldgSeed')?.array,
  }));
  return { plots, layout };
}

function auditCoaster(spline: TrackSpline) {
  const world = buildScenery(spline);
  const { plots, layout } = auditWaterfront(spline, world.group, false);
  const water = GROUND_Y.coaster;
  let loop = 0, anchors = 0, maxLoop = 0;
  for (const { x, z, deck, height, peak } of plots) {
    assert.ok(deck.min.y < water && deck.max.y === water + 4);
    assert.ok(Math.hypot(x + 225, z + 560) >= 185 && Math.hypot(x - 695, z + 805) >= 240);
    const seam = (x === -188 && z === -1140) || (x === -130 && z === -1164);
    assert.ok(Math.abs(deck.max.x - deck.min.x - (seam ? 56.7 : 61.56)) < 0.001);
    assert.ok(Math.abs(deck.max.z - deck.min.z - 61.56) < 0.001);
    if (Math.abs(x) <= 260) {
      loop++;
      maxLoop = Math.max(maxLoop, peak);
      assert.ok(height >= 23 && peak <= 55, 'loop backdrop including roof ' + peak);
    } else if (x < 0 && z < -360) {
      assert.ok(height >= 23 && height <= 55, 'wheel backdrop ' + height);
    } else if (height >= 180) {
      assert.ok(z === -1350 && height <= 230, 'tower outside far north shore');
      anchors++;
    } else if (x > 260 && z < -400) {
      assert.ok(height >= 90 && height <= 165, 'helix backdrop ' + height);
    }
  }
  assert.ok(loop > 0 && anchors > 0 && anchors <= 3);
  const left = plots.find(p => p.x === -188 && p.z === -1140)!;
  const right = plots.find(p => p.x === -130 && p.z === -1164)!;
  const gap = right.deck.min.x - left.deck.max.x;
  assert.ok(Math.abs(gap - 1.3) < 0.001);

  const wheel = world.group.getObjectByName('coaster_ferris')!;
  assert.deepEqual(wheel.position.toArray(), [-225, water, -560]);
  const spire = world.group.children.find(o => o.position.x === 695 && o.position.z === -805)!;
  for (const landmark of [wheel, spire]) {
    const bounds = new THREE.Box3().setFromObject(landmark);
    const size = bounds.getSize(new THREE.Vector3());
    assert.ok(!intersectsRoad(spline, bounds.getCenter(new THREE.Vector3()), Math.hypot(size.x, size.z) / 2));
  }

  // Vertical columns must stop below every deck, including the lower helix approach.
  const columns = world.group.children.find(o => o instanceof THREE.InstancedMesh &&
    o.geometry instanceof THREE.CylinderGeometry && o.geometry.parameters.radiusBottom === 2.2);
  assert.ok(columns instanceof THREE.InstancedMesh && columns.count > 0);
  columns.geometry.computeBoundingBox();
  const matrix = new THREE.Matrix4();
  const tubes = Array.from({ length: columns.count }, (_, i) => {
    columns.getMatrixAt(i, matrix);
    return columns.geometry.boundingBox!.clone().applyMatrix4(matrix);
  });
  const edge = spline.samples.map(f => {
    const bottom = f.pos.clone().addScaledVector(f.up, -3.3);
    return [bottom.clone().addScaledVector(f.right, -spline.halfWidth), bottom.addScaledVector(f.right, spline.halfWidth)];
  });
  for (const [i, [a, b]] of edge.entries()) {
    const [c, d] = edge[(i + 1) % edge.length];
    const section = new THREE.Box3().setFromPoints([a, b, c, d]);
    for (const tube of tubes) {
      if (!tube.intersectsBox(section)) continue;
      assert.ok(!tube.intersectsTriangle(new THREE.Triangle(a, b, c)) &&
        !tube.intersectsTriangle(new THREE.Triangle(b, d, c)), 'column enters deck at sample ' + i);
    }
  }
  const entry = new THREE.Group(), resources: WorldResources = [];
  buildCoasterHarbor(spline, entry, resources, createSeededRandom(spline.config.id.length * 9137 + 109), water, true);
  assert.deepEqual(auditWaterfront(spline, entry, true).layout, layout, 'coaster entryMobile changed layout');
  entry.traverse(o => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
  resources.forEach(r => r.dispose());
  world.dispose();
  console.log('[Stage E] coaster', spline.config.isReverseVariant ? 'reverse' : 'forward',
    plots.length, 'quays, 0 overlaps, seam', gap.toFixed(2), 'm, loop roof max', maxLoop.toFixed(2), 'm,',
    anchors, 'north towers,', tubes.length, 'columns, 0 road intersections');
  return layout;
}

function auditFjord(spline: TrackSpline, entryMobile: boolean) {
  const water = GROUND_Y.fjord, reverse = !!spline.config.isReverseVariant;
  const world = new THREE.Group(), resources: WorldResources = [];
  const lod = new SceneryLOD(entryMobile ? 'low' : 'ultra');
  const kits = new EnvironmentKitLoader(world, lod, () => true, true, true);
  const mounts: Mount[] = [];
  kits.mount = async (name, matrices, _aerial, tier) => { mounts.push({ name, matrices, tier }); };
  const rand = createSeededRandom(spline.config.id.length * 9137 + 109);
  finishBuild(buildAuroraFjordWorld(spline, world, resources, rand, water, [], lod, kits, !entryMobile, entryMobile));
  const { plots, layout } = auditWaterfront(spline, world, entryMobile);
  const terrain = world.getObjectByName('fjord_terrain') as THREE.Mesh<THREE.PlaneGeometry>;
  const { widthSegments, heightSegments } = terrain.geometry.parameters;
  assert.deepEqual([widthSegments, heightSegments, terrain.geometry.index!.count], [260, 260, 260 * 260 * 6]);
  assert.ok(terrain.material instanceof TriplanarTerrainMaterial);
  const surface = raycastSurface([terrain]);
  auditDeck(spline, (x, z) => {
    const y = surface(x, z);
    assert.ok(Number.isFinite(y), 'missing fjord terrain below deck');
    return y;
  });

  const villages = [
    [-766, -962], [-422, -1120], [218, -858], [674, -656],
    [860, 120], [274, 696], [-544, 780], [-984, -308],
  ];
  const houses = villages.map(() => 0), tall = villages.map(() => 0);
  const point = new THREE.Vector3(), size = new THREE.Vector3(), matrix = new THREE.Matrix4();
  for (const { x, z, deck, height } of plots) {
    const village = villages.findIndex(([vx, vz]) =>
      [-45, -15, 15, 45].includes(x - vx) && [-26, 7, 36].includes(z - vz));
    assert.ok(village >= 0 && Math.abs(deck.min.y - (water + 4)) < 0.002, 'fjord house outside dry village');
    houses[village]++;
    if (height >= 9 && height <= 11) tall[village]++;
    else assert.ok(height >= 6.2 && height <= 8, 'unexpected house height ' + height);
    for (const u of [deck.min.x, x, deck.max.x]) for (const v of [deck.min.z, z, deck.max.z]) {
      assert.ok(Math.abs(surface(u, v) - deck.min.y) < 0.002, 'fjord quay off terrace');
    }
  }
  assert.deepEqual(houses, [6, 4, 4, 8, 3, 6, 5, 8]);
  assert.deepEqual(tall, [0, 0, 0, 2, 0, 0, 0, 2]);

  const beacon = world.getObjectByName('fjord_lighthouse')!;
  assert.deepEqual(beacon.position.toArray(), [-120, 241, -240]);
  assert.ok(!intersectsRoad(spline, beacon.position, 12));
  const tower = beacon.children[0] as THREE.Mesh<THREE.CylinderGeometry>;
  tower.updateWorldMatrix(true, false);
  const base = new THREE.Box3().setFromObject(tower);
  for (const x of [base.min.x, beacon.position.x, base.max.x]) {
    for (const z of [base.min.z, beacon.position.z, base.max.z]) {
      assert.ok(Math.abs(base.min.y - surface(x, z)) < 0.002, 'lighthouse off summit');
    }
  }

  let cedars = 0, cedarBatches = 0;
  world.traverse(o => {
    if (!(o instanceof THREE.InstancedMesh) || !o.name.startsWith('sugi_')) return;
    cedarBatches++;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, matrix);
      point.setFromMatrixPosition(matrix);
      size.setFromMatrixScale(matrix);
      assert.ok(point.y > water && Math.abs(point.y - surface(point.x, point.z)) < 0.002, 'cedar off ground');
      assert.ok(!intersectsRoad(spline, point, size.x * 0.34), 'cedar on road');
      cedars++;
    }
  });
  assert.equal(cedars, 1150);
  assert.ok(cedarBatches <= (reverse ? 152 : 148), 'extra cedar batches');

  assert.deepEqual(mounts.map(m => [m.name, m.tier, m.matrices.length]),
    [['mountainside', 'mid', 72], ['boulder_01', 'near', 125]]);
  let probes = 0, maxBurial = 0;
  for (const { name, tier, matrices } of mounts) {
    // EnvironmentKitLoader partitions each scan part by these XZ cells.
    const cells = new Set<string>(), step = tier === 'mid' ? 215 : 95;
    for (const [i, m] of matrices.entries()) {
      point.setFromMatrixPosition(m);
      size.setFromMatrixScale(m);
      cells.add(Math.floor(point.x / step) + ',' + Math.floor(point.z / step));
      assert.ok(!intersectsRoad(spline, point, Math.hypot(size.x, size.z) / 2), name + ' on road');
      const baseY = point.y, centerY = surface(point.x, point.z);
      let minY = Infinity;
      for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
        point.set(u, 0, v).applyMatrix4(m);
        const y = surface(point.x, point.z), depth = y - point.y;
        assert.ok(point.y > water && y > water + 0.5, name + ' submerged ' + i);
        assert.ok(Math.abs(y - centerY) <= size.y * 0.12 + 0.002, name + ' steep footprint ' + i);
        assert.ok(depth >= -0.002 && depth <= size.y * 0.38 + 0.002, name + ' invalid burial ' + i + ': ' + depth);
        minY = Math.min(minY, y);
        maxBurial = Math.max(maxBurial, depth / size.y);
        probes++;
      }
      assert.ok(Math.abs(baseY - (minY - size.y * 0.05)) < 0.002, name + ' wrong embed depth ' + i);
    }
    assert.ok(cells.size <= (tier === 'mid' ? 35 : reverse ? 60 : 63), 'extra ' + name + ' batches');
  }
  assert.equal(probes, 1773);
  world.traverse(o => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
  kits.dispose();
  resources.forEach(r => r.dispose());
  if (!entryMobile) console.log('[Stage E] fjord', reverse ? 'reverse' : 'forward', plots.length,
    'houses,', cedars, 'cedars, 72 + 125 rocks,', probes, 'probes, max burial', (100 * maxBurial).toFixed(2) + '%',
    '0 floating, 0 overburied, 0 submerged, 0 road intersections');
  return layout;
}

{
  const cfg = TRACK_CONFIGS.find(c => c.theme === 'fjord')!;
  let forward: ReturnType<typeof auditFjord> | undefined;
  for (const direction of ['forward', 'reverse'] as const) {
    const spline = new TrackSpline(createTrackVariant(cfg, direction));
    const layout = auditFjord(spline, false);
    assert.deepEqual(auditFjord(spline, true), layout, 'fjord entryMobile changed layout ' + direction);
    if (direction === 'forward') forward = layout;
    else assert.deepEqual(layout, forward, 'fjord reversed village layout');
  }
}

// Audit the generated transforms separately from the placement sampler.
function auditTwilight(spline: TrackSpline, world: THREE.Group, mounts: Mount[], ocean: THREE.Mesh) {
  const { theme } = spline.config;
  const floor = GROUND_Y[theme];
  const bay = theme === 'bridge';
  world.updateMatrixWorld(true);
  assert.equal(world.getObjectByName('verge_bank'), undefined);
  const terrain = world.getObjectByName(theme + '_terrain') as THREE.Mesh<THREE.PlaneGeometry>;
  if (!bay) {
    const n = theme === 'akina' ? 240 : theme === 'mountain' ? 200 : 220;
    assert.equal(terrain.geometry.index!.count, n * n * 6);
    assert.ok(terrain.material instanceof TriplanarTerrainMaterial);
  }
  const surface = raycastSurface([bay ? ocean : terrain]);
  auditDeck(spline, surface);
  if (theme === 'island') {
    for (const z of [-990, -1130, -1360]) for (const x of [240, 350, 460]) assert.ok(surface(x, z) < floor);
    for (const z of [-400, 0, 360]) assert.ok(surface(0, z) < floor);
  }
  const lake = world.getObjectByName('lake_haruna') as THREE.Mesh<THREE.CircleGeometry>;
  if (theme === 'akina') {
    assert.ok(lake.material instanceof WaterMaterial);
    assert.deepEqual(lake.position.toArray(), [640, 204, -960]);
    assert.equal(lake.geometry.parameters.radius, 460);
    assert.ok(Math.abs(surface(640, -960) - 182) < 0.001);
  }
  const counts: Record<string, number> = {};
  const errors = { floating: 0, buried: 0, road: 0, submerged: 0 };
  const count = (name: string) => { counts[name] = (counts[name] || 0) + 1; };
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Vector3(), size = new THREE.Vector3();
  function checkRoad(pos: THREE.Vector3, radius: number, shoulder = 3.6) {
    if (intersectsRoad(spline, pos, radius, shoulder)) errors.road++;
  }
  function ground(pos: THREE.Vector3, depth: number, radius = 0) {
    const y = surface(pos.x, pos.z);
    assert.ok(Number.isFinite(y));
    if (pos.y > y + 0.002) errors.floating++;
    if (pos.y < y - depth - 0.002) errors.buried++;
    if (!bay && (pos.y <= floor || (lake && pos.y <= lake.position.y &&
      Math.hypot(pos.x - lake.position.x, pos.z - lake.position.z) <= 460 + radius))) errors.submerged++;
  }
  function footprint(matrix: THREE.Matrix4, depth: number, base: number) {
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
      ground(q.set(u, base, v).applyMatrix4(matrix), depth);
    }
  }
  if (bay || theme === 'island') {
    const quays = world.getObjectByName('harbor_quays') as THREE.InstancedMesh;
    const glass = world.getObjectByName('harbor_glass') as THREE.InstancedMesh;
    assert.ok(quays.material instanceof CityGroundMaterial && quays.material.userData.preserveShader);
    assert.ok(glass.material instanceof CurtainWallMaterial && glass.material.userData.preserveShader);
    assert.equal(quays.count, bay ? 110 : 145);
    const dim = glass.geometry.getAttribute('aBldgDim');
    const data = glass.geometry.getAttribute('aBldgSeed');
    const styles = new Set<number>(), seeds = new Set<number>();
    const base = new THREE.Matrix4(), parcel = new THREE.Vector3();
    const supports: THREE.Box3[] = [];
    const cube = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    let tower = 0;
    for (let i = 0; i < glass.count; i++) {
      glass.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      size.setFromMatrixScale(m);
      assert.deepEqual(size.toArray(), [dim.getX(i), dim.getY(i), dim.getZ(i)]);
      const box = cube.clone().applyMatrix4(m);
      if (data.getW(i) === CityRole.Podium) {
        count('harbor_glass');
        styles.add(data.getX(i));
        seeds.add(data.getY(i));
        quays.getMatrixAt(tower++, base);
        parcel.setFromMatrixScale(base);
        checkRoad(p, Math.hypot(parcel.x, parcel.z) / 2);
        assert.ok(Math.abs(parcel.x / size.x - (bay ? 1.46 : 1.05)) < 0.001);
        assert.ok(Math.abs(parcel.z / size.z - (bay ? 1.46 : 1.05)) < 0.001);
        assert.equal(parcel.y, bay ? 13 : 1);
        // Audit both the original footprint and the outer quay against rendered triangles.
        footprint(m, 0.012, -0.5 - (bay ? 7 : 1) / size.y);
        footprint(base, 0.012, -0.5 + (bay ? 6 / 13 : 0));
        const quay = cube.clone().applyMatrix4(base);
        if (bay) {
          assert.ok(quay.min.y < floor && quay.max.y > floor);
          // Stage B: Keep the northwest / left-front golden sunset ocean vista completely open on bridge.
          assert.ok(!(p.x < -120 && p.z < 180), `bridge harbor tower (${p.x.toFixed(0)}, ${p.z.toFixed(0)}) intrudes into NW sunset vista`);
        }
        assert.equal(p.x, base.elements[12]);
        assert.equal(p.z, base.elements[14]);
        supports.length = 0;
        supports.push(quay);
      }
      if (box.min.y <= floor) errors.submerged++;
      checkRoad(p, Math.hypot(size.x, size.z) * 0.5);
      const deck = supports[0];
      assert.ok(box.min.x >= deck.min.x && box.max.x <= deck.max.x &&
        box.min.z >= deck.min.z && box.max.z <= deck.max.z);
      // Each tier must bear on a solid below its center, including both twin shafts.
      const support = Math.max(...supports.filter(b => p.x >= b.min.x && p.x <= b.max.x &&
        p.z >= b.min.z && p.z <= b.max.z).map(b => b.max.y));
      if (box.min.y - support > 0.002) errors.floating++;
      if (support - box.min.y > 0.002) errors.buried++;
      supports.push(box);
    }
    assert.equal(tower, quays.count);
    assert.equal(seeds.size, tower);
    assert.equal(styles.size, 5);
  }
  for (const { name, tier, matrices } of mounts) {
    assert.ok(matrices.length, name);
    assert.equal(tier, name === 'shrub_04' ? 'detail' :
      !bay && (name === 'boulder_01' || name === 'island_tree_01') ? 'near' : 'mid');
    for (const matrix of matrices) {
      count(name);
      p.setFromMatrixPosition(matrix);
      size.setFromMatrixScale(matrix);
      const radius = Math.hypot(size.x, size.z) * 0.5;
      checkRoad(p, radius + (bay ? 150 : 0));
      if (name === 'island_tree_01' || name === 'shrub_04') {
        ground(p, 0.5, radius);
        if (name === 'island_tree_01') ground(q.set(-0.05, 0, 0.07).applyMatrix4(matrix), 0.5);
      } else {
        footprint(matrix, size.y * 0.38, 0);
        if (bay) assert.ok(p.y < floor && p.y + size.y > floor);
      }
    }
  }
  world.traverse(o => {
    const name = o.name;
    if (name === 'pass_torii') {
      count(name);
      auditOpening(o, spline.halfWidth + 3.6, 9, 3);
    }
    if (name === 'bay_pylon') {
      count(name);
      // Check the actual cross beams and ribs in the upright opening.
      auditOpening(o, spline.halfWidth + 3.6, 48, 5);
    }
    if (['summit_tower', 'tea_pavilion', 'headland_lighthouse'].includes(name)) {
      count(name);
      const radius = name === 'summit_tower' ? 7 : name === 'tea_pavilion' ? 14 : 9;
      checkRoad(o.position, radius);
      ground(o.position, 0);
      if (name !== 'summit_tower') footprint(m.makeScale(name === 'tea_pavilion' ? 12 : 18, 1, 18)
        .setPosition(o.position), 0.01, 0);
    }
    if (!(o instanceof THREE.Mesh)) return;
    if (['nemaki', 'tower_leg', 'pier_caisson'].includes(name)) {
      count(name);
      o.geometry.computeBoundingBox();
      p.set(0, o.geometry.boundingBox!.min.y, 0).applyMatrix4(o.matrixWorld);
      checkRoad(p, name === 'nemaki' ? 1.65 : name === 'tower_leg' ? 0.56 : 5.1);
      if (name === 'pier_caisson') {
        // Marine foundations extend to the seabed, never count them as land props.
        assert.ok(p.y < floor);
        if (!bay) assert.ok(Math.abs(surface(p.x, p.z) - p.y) < 0.002);
      } else ground(p, 0);
    }
    if (!(o instanceof THREE.InstancedMesh)) return;
    if (name === 'bay_shelves') {
      assert.fail('bridge open bay must not mount legacy lathe mud-mound bay_shelves');
    }
    if (name === 'steel_stays') {
      assert.equal(o.count, 32);
      for (let i = 0; i < o.count; i++) {
        count(name);
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
        for (let k = 0; k <= 80; k++) {
          q.set(0, k / 80 - 0.5, 0).applyMatrix4(m);
          // Beyond the highest possible banked deck, the stays can fly over the road.
          if (q.y > 100) break;
          checkRoad(q, k === 0 ? 0.56 : 0.16, 1.35);
        }
      }
    }
    const cedar = name.startsWith('sugi_');
    const lantern = name === 'touge_toro_stone';
    const palm = name.startsWith('island_palm');
    if (!cedar && name !== 'ikaho_inns' && !lantern && !palm) return;
    if (cedar) {
      assert.equal(o.geometry.index!.count / 3, 158);
      assert.equal(o.castShadow, name.startsWith('sugi_near'));
      assert.equal(!!o.customDepthMaterial, o.castShadow);
      assert.ok(o.material.alphaTest > 0 && o.material.alphaToCoverage);
    }
    for (let i = 0; i < o.count; i++) {
      count(cedar ? 'cedars' : palm ? 'palms' : name);
      o.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      size.setFromMatrixScale(m);
      if (lantern) {
        checkRoad(p, 1.4);
        ground(p, 0.15, 0.9);
      } else if (palm) {
        checkRoad(p, size.x * 0.42);
        ground(p, 0.12, size.x * 0.35);
      } else if (cedar) {
        checkRoad(p, size.x * 0.34);
        ground(p, 0.12, size.x * 0.31);
        if (theme === 'mountain' || theme === 'akina' || theme === 'island') {
          const toriiTs = theme === 'mountain'
            ? [0.06, 0.34, 0.68, 0.90]
            : theme === 'island'
              ? [0.285, 0.365, 0.435, 0.495]
              : [0.072, 0.155, 0.248, 0.352, 0.472, 0.682, 0.778, 0.875, 0.986];
          const clearDist = theme === 'mountain' ? 64 : 52;
          const clearLat = spline.halfWidth + (theme === 'mountain' ? 28 : 24);
          // Project cedar onto nearest spline sample; verify torii symmetric sight-corridor is respected
          let bestIdx = 0, bestD2 = Infinity;
          for (let si = 0; si < spline.sampleCount; si++) {
            const sp = spline.samples[si].pos;
            const d2 = (p.x - sp.x) ** 2 + (p.z - sp.z) ** 2;
            if (d2 < bestD2) { bestD2 = d2; bestIdx = si; }
          }
          const tNearest = forwardT(spline, bestIdx / spline.sampleCount);
          const latDist = Math.sqrt(bestD2);
          for (const tt of toriiTs) {
            const delta = Math.abs(tt - tNearest);
            const alongDist = Math.min(delta, 1 - delta) * spline.totalLength;
            if (alongDist > 8 && alongDist < clearDist - 2) {
              assert.ok(latDist >= clearLat - 0.5,
                `${theme} (${spline.config.isReverseVariant ? 'reverse' : 'forward'}) cedar intrudes torii ${tt} corridor: along=${alongDist.toFixed(1)}m lat=${latDist.toFixed(1)}m < ${clearLat}m`);
            }
          }
        }
      } else {
        checkRoad(p, Math.hypot(size.x, size.z) * 0.62);
        footprint(m, 0.012, -0.5);
      }
    }
  });
  console.log('[Twilight raycast]', theme, spline.config.isReverseVariant ? 'reverse' : 'forward', counts, errors);
  assert.deepEqual(errors, { floating: 0, buried: 0, road: 0, submerged: 0 });
  if (!bay) {
    if (theme === 'island') {
      assert.ok(counts.cedars >= 1650 && counts.cedars <= 1900, `island cedar count ${counts.cedars} out of [1650, 1900]`);
      assert.ok((counts.palms ?? 0) >= 80, `island coastal palms too low: ${counts.palms}`);
    } else if (theme === 'akina') {
      assert.ok(counts.cedars >= 3000 && counts.cedars <= 3350, `akina cedar count ${counts.cedars} out of [3000, 3350]`);
      assert.ok((counts.touge_toro_stone ?? 0) >= 16, `akina touge lanterns too low: ${counts.touge_toro_stone}`);
    } else {
      assert.ok(counts.cedars >= 1000 && counts.cedars <= 1200, `mountain cedar count ${counts.cedars} out of [1000, 1200]`);
      assert.ok((counts.touge_toro_stone ?? 0) >= 8, `mountain touge lanterns too low: ${counts.touge_toro_stone}`);
    }
    assert.equal(counts.pass_torii, theme === 'akina' ? 9 : 4);
    assert.equal(counts.nemaki, counts.pass_torii * 2);
    assert.ok(counts.shrub_04 && counts.boulder_01 && counts.mountainside);
    assert.ok(counts.island_tree_01);
  }
  if (theme === 'akina') {
    assert.equal(counts.ikaho_inns, 160);
    const inns = world.getObjectByName('ikaho_inns') as THREE.InstancedMesh;
    let westSum = 0, westN = 0, coreSum = 0, coreN = 0, eastSum = 0, eastN = 0;
    for (let i = 0; i < inns.count; i++) {
      inns.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      size.setFromMatrixScale(m);
      assert.ok(size.y >= 13 && size.y <= 32.1, `ikaho inn height ${size.y.toFixed(2)}m out of [13, 32]m`);
      if (p.x < 1550) { westSum += size.y; westN++; }
      else if (p.x < 2180) { coreSum += size.y; coreN++; }
      else { eastSum += size.y; eastN++; }
    }
    assert.ok(westN > 20 && coreN > 40 && eastN > 20, `ikaho 3-quarter counts too small: ${westN}/${coreN}/${eastN}`);
    const coreAvg = coreSum / coreN, westAvg = westSum / westN, eastAvg = eastSum / eastN;
    assert.ok(coreAvg - westAvg >= 5.5 && coreAvg - eastAvg >= 5.5,
      `ikaho core average (${coreAvg.toFixed(2)}m) must stand clearly above west (${westAvg.toFixed(2)}m) and east (${eastAvg.toFixed(2)}m)`);
    assert.equal(counts.tower_leg, 4);
    assert.equal(counts.summit_tower, 1);
    assert.equal(counts.tea_pavilion, 1);
    assert.equal(mounts.filter(m => m.name === 'island_tree_01').length, 2);
  }
  if (bay || theme === 'island') {
    assert.equal(counts.bay_pylon, 2);
    assert.equal(counts.pier_caisson, 4);
    assert.equal(counts.steel_stays, 64);
    assert.equal(counts.harbor_glass, bay ? 110 : 145);
    if (bay) {
      assert.equal(counts.mountainside ?? 0, 0, 'bridge open bay must not mount flat-topped mountainside slabs');
      assert.equal(counts.boulder_01 ?? 0, 0, 'bridge open bay must not mount marine boulder mounds');
      assert.ok(world.getObjectByName('bay_seawall'), 'bridge must mount continuous reclaimed bay_seawall');
      assert.ok(world.getObjectByName('bay_seawall_lights'), 'bridge must mount bay_seawall_lights promenade beacons');
    } else {
      assert.equal(counts.headland_lighthouse, 1);
    }
  }
}

for (const theme of ['akina', 'mountain', 'bridge', 'island'] as const) {
  let forwardHarbor: ReturnType<typeof auditIslandHarbor> | undefined;
  const cfg = TRACK_CONFIGS.find(c => c.theme === theme)!;
  for (const direction of ['forward', 'reverse'] as const) {
    const spline = new TrackSpline(createTrackVariant(cfg, direction));
    const world = new THREE.Group(), lod = new SceneryLOD('ultra');
    const kits = new EnvironmentKitLoader(world, lod, () => true, true, true);
    const mounts: Mount[] = [];
    kits.mount = async (name, matrices, _aerial, tier) => { mounts.push({ name, matrices, tier }); };
    const normal = createWaveNormal(), sky = new THREE.Texture();
    const water = new WaterMaterial(theme, normal, sky);
    const plane = new THREE.PlaneGeometry(7600, 7600).rotateX(-Math.PI / 2);
    const ocean = new THREE.Mesh(plane, water);
    ocean.position.y = GROUND_Y[theme];
    const resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [normal, sky, water, plane];
    const rand = createSeededRandom(cfg.id.length * 9137 + 109);
    const args = [spline, world, resources, rand, GROUND_Y[theme], lod, kits, true] as const;
    const steps = theme === 'akina' ? buildSuperAkinaWorld(...args, water)
      : theme === 'mountain' ? buildRealisticMountainPass(...args)
      : theme === 'bridge' ? buildRealisticSuspensionBridge(...args, plane)
      : buildGrandIslandWorld(...args, []);
    while (!steps.next().done) assert.equal(mounts.length, 0, 'yield before acquiring shared kits');
    auditTwilight(spline, world, mounts, ocean);
    if (theme === 'island') {
      const harbor = auditIslandHarbor(spline, world);
      if (direction === 'forward') forwardHarbor = harbor;
      else assert.deepEqual(harbor, forwardHarbor, 'island harbor matrices or seeds changed in reverse');
    }
    const terrain = world.getObjectByName(theme + '_terrain') as THREE.Mesh | undefined;
    if (terrain) {
      const geometry = terrain.geometry as THREE.PlaneGeometry;
      const positions = geometry.getAttribute('position'), indices = geometry.index!;
      const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 9800);
      const frustum = new THREE.Frustum(), v = new THREE.Vector3();
      let culled = false;
      for (const axis of [-1, 1]) {
        camera.position.copy(spline.samples[0].pos);
        camera.lookAt(camera.position.clone().add(new THREE.Vector3(0, 0, axis)));
        camera.updateMatrixWorld();
        lod.updateVisibility(camera);
        frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const { start, count } = geometry.drawRange;
        assert.ok(count > 0 && start + count <= indices.count);
        if (count < indices.count) culled = true;
        for (let i = 0; i < indices.count; i++) {
          if (i >= start && i < start + count) continue;
          assert.ok(!frustum.containsPoint(v.fromBufferAttribute(positions, indices.getX(i))));
        }
      }
      assert.ok(culled);
      const mat = terrain.material as TriplanarTerrainMaterial;
      assert.equal(mat.textures.length, 2);
      const full = mat.customProgramCacheKey();
      mat.setFullQuality(false);
      assert.notEqual(mat.customProgramCacheKey(), full);
      mat.setFullQuality(true);
      assert.equal(mat.customProgramCacheKey(), full);
      const pending = new Set(mat.textures);
      mat.textures.forEach(tex => tex.addEventListener('dispose', () => pending.delete(tex)));
      mat.addEventListener('dispose', () => assert.equal(pending.size, 0));
    }
    const pendingHarbor = new Set<THREE.InstancedMesh | THREE.Material | THREE.BufferGeometry>();
    world.traverse(o => {
      if (!(o instanceof THREE.InstancedMesh) || !o.name.startsWith('harbor_')) return;
      for (const item of [o, o.geometry, o.material]) {
        if (pendingHarbor.has(item)) continue;
        pendingHarbor.add(item);
        item.addEventListener('dispose', () => assert.ok(pendingHarbor.delete(item)));
      }
    });
    if (theme === 'bridge' || theme === 'island') assert.ok(pendingHarbor.size >= 12 && pendingHarbor.size <= 24);
    kits.setMSAA(false);
    world.traverse(o => {
      if (o instanceof THREE.InstancedMesh) {
        if (o.name.startsWith('sugi_')) assert.equal(o.material.alphaToCoverage, false);
        o.dispose();
      }
    });
    kits.dispose();
    resources.forEach(r => r.dispose());
    assert.equal(pendingHarbor.size, 0);
  }
}

const aerial = {
  sunDir: new THREE.Vector3(1, 2, 3), sunColor: 0xffffff, mistColor: 0xab8899,
  baseHeight: 0, heightFalloff: 100, nearStart: 50, farEnd: 1400, maxDensity: 0.7, sunScatterStrength: 0.4,
};
// The same sites produce identical GPU inputs on either hardware tier.
for (const profile of ['bay-harbor', 'neo-tokyo', 'monaco-harbor', 'sub-zero-industrial',
  'aurora-village', 'coaster-harbor'] as const) {
  const sites = Array.from({ length: 12 }, (_, i) =>
    ({ x: i * 90, y: 3, z: -120, width: 32, depth: 26, height: 75 + 12 * i }));
  const full = buildCitySkyline({ profile, sites, aerial, entryMobile: false });
  const entry = buildCitySkyline({ profile, sites, aerial, entryMobile: true });
  assert.equal(full.length, entry.length);
  assert.ok(full.length >= 3 && full.length <= 7);
  for (const [i, mesh] of full.entries()) {
    assert.equal(mesh.material.transparent, false);
    assert.equal(mesh.userData.cityProfile, profile);
    assert.deepEqual(mesh.instanceMatrix.array, entry[i].instanceMatrix.array);
    assert.deepEqual(mesh.instanceColor?.array, entry[i].instanceColor?.array);
  }
  for (const key of ['aBldgDim', 'aBldgBase', 'aBldgSeed']) {
    const attribute = full[0].geometry.getAttribute(key);
    assert.ok(attribute instanceof THREE.InstancedBufferAttribute);
    assert.equal(attribute.itemSize, key === 'aBldgDim' ? 3 : key === 'aBldgBase' ? 1 : 4);
    assert.equal(attribute.count, full[0].count);
    assert.deepEqual(attribute.array, entry[0].geometry.getAttribute(key).array);
  }
  const occupancy = {
    'bay-harbor': 0.38, 'neo-tokyo': 0.30, 'monaco-harbor': 0.39,
    'sub-zero-industrial': 0.25, 'aurora-village': 0.76, 'coaster-harbor': 0.40,
  }[profile];
  const seeds = full[0].geometry.getAttribute('aBldgSeed');
  for (let i = 0; i < seeds.count; i++) {
    assert.ok(Math.abs(seeds.getZ(i) - occupancy) <= (profile === 'aurora-village' ? 0.17 : 0.035));
    if (seeds.getW(i) !== CityRole.Podium) assert.equal(seeds.getZ(i), seeds.getZ(i - 1));
  }
  assert.notEqual(full[0].material.customProgramCacheKey(), entry[0].material.customProgramCacheKey());
  for (const mesh of [...full, ...entry]) {
    if (mesh.material instanceof CurtainWallMaterial) {
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
      mesh.material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      assert.match(shader.vertexShader, /aBldgDim/);
      assert.match(shader.fragmentShader, /vec3 sampleInteriorRoom/);
      assert.match(shader.fragmentShader, /float suiteLight/);
      assert.match(shader.fragmentShader, /cityHash\(suiteId\)/);
      assert.match(shader.fragmentShader, /sampleInteriorRoom\(suiteUv/);
      assert.equal(!!mesh.material.defines.TOKYO, profile === 'neo-tokyo');
      if (profile === 'neo-tokyo') assert.equal(mesh.material.color.getHex(), 0x101b30);
      assert.match(shader.fragmentShader, /vAerialFactor/);
      assert.equal(!!mesh.material.defines.CITY_ENTRY, entry.includes(mesh));
    }
    mesh.dispose();
    mesh.material.dispose();
    mesh.geometry.dispose();
  }
}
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
    uniforms: {},
    vertexShader: '#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <lights_fragment_end>',
  };
  road.onBeforeCompile(shader as Parameters<typeof road.onBeforeCompile>[0], {} as THREE.WebGLRenderer);
  assert.ok(!('uLampColor' in shader.uniforms));
  assert.doesNotMatch(shader.fragmentShader, /\brut(Dist)?\b/);
  assert.doesNotMatch(shader.fragmentShader, /\bpatches\b/);
  if (cfg.theme === 'akina' || cfg.theme === 'mountain') {
    assert.equal(road.roughness, 0.64);
    assert.match(shader.fragmentShader, /0.58, 0.65/);
  }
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
    assert.equal(water.customProgramCacheKey(), 'water_v3');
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
    kits.mount = async (name, matrices) => { (instances[name] ??= []).push(...matrices); };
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
    const rocks = { mountainside: instances.mountainside, boulders: instances.boulder_01 };
    console.log('[Nujiang]', direction, 'mountainsides', rocks.mountainside.length);
    assert.equal(rocks.mountainside.length, 96);
    assert.ok(rocks.boulders.length >= 16 && rocks.boulders.length <= 24);
    const footprint = new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    const tri = new THREE.Triangle();
    let maxFootGap = -Infinity;
    const placements = [...rocks.mountainside, ...rocks.boulders];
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

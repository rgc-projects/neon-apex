import * as THREE from 'three';
import { plantCedars } from '../render/assets/ConiferBuilder';
import type { EnvironmentKitLoader } from '../render/assets/EnvironmentKitLoader';
import type { SceneryLOD } from '../render/world/SceneryLOD';
import { applyAerialPerspective } from '../render/world/AerialPerspective';
import { loadWorldTexture } from '../render/world/WorldMaterialLibrary';
import type { WaterMaterial } from '../render/world/WaterMaterial';
import type { TrackSpline } from './TrackSpline';
import { scatter, WorldResources } from './DaytimeTerrain';
import { buildTwilightTerrain, haruna, roadSetback, twilightAir, TwilightSurface } from './TwilightTerrain';
import { summit, torii } from './TwilightLandmarks';
import { bridgeTowers, harbor, lighthouse } from './BayLandmarks';
import { createPlaneSampler } from './PilotRoadside';

type WorldArgs = [spline: TrackSpline, group: THREE.Group, resources: WorldResources, rand: () => number,
  floor: number, lod: SceneryLOD, kits: EnvironmentKitLoader, full: boolean];

function* forest(land: TwilightSurface, ...[spline, group, resources, rand, , lod, kits]: WorldArgs) {
  const akina = spline.config.theme === 'akina', island = spline.config.theme === 'island';
  lod.addTerrain(land.geometry);
  plantCedars(spline, group, resources, land, lod, kits, rand, akina ? 1650 : island ? 660 : 520);
  yield;
  const trees = scatter(spline, land, rand, 'tree', akina ? 230 : island ? 125 : 0, 11, 19, 16, 90);
  const shrubs = scatter(spline, land, rand, 'shrub', akina ? 640 : island ? 260 : 150, 1.6, 3.7, 8, 67);
  const rocks = scatter(spline, land, rand, 'rock', akina ? 86 : 38, 4, 12, 12, 87);
  const cliffs = scatter(spline, land, rand, 'rock', akina ? 72 : island ? 32 : 20, 29, 72, 73, 360);
  yield;
  if (akina) {
    for (const [index, tint] of [0xd33921, 0xff9425].entries()) {
      void kits.mount('island_tree_01', trees.filter((_, i) => i % 2 === index), land.aerial, 'near',
        0xffffff, undefined, { leafTint: tint, barkTint: 0x785848, translucency: 0.38, translucencyColor: 0xffb464 });
    }
  } else if (island) {
    void kits.mount('island_tree_01', trees, land.aerial, 'near', 0xffffff);
  }
  void kits.mount('shrub_04', shrubs, land.aerial, 'detail', 0xffffff, undefined, { leafTint: 0x648846 });
  void kits.mount('boulder_01', rocks, land.aerial, 'near', 0x949ca4);
  // Use solid mountainside peaks across all terrestrial slopes (avoids coastal_cliff_01 thin overhang claw artifacts)
  void kits.mount('mountainside', cliffs, land.aerial, 'mid', island ? 0x8e939a : 0x858795);
}

export function* buildSuperAkinaWorld(...args: [...WorldArgs, WaterMaterial]) {
  const [spline, group, resources, rand, floor, lod, kits, full, water] = args;
  const land = yield* buildTwilightTerrain('akina', spline, group, resources, floor, full);
  const basin = new THREE.CircleGeometry(haruna.radius, 96).rotateX(-Math.PI / 2);
  const lake = new THREE.Mesh(basin, water);
  lake.name = 'lake_haruna';
  lake.position.set(haruna.x, haruna.y, haruna.z);
  group.add(lake);
  resources.push(basin);
  torii(spline, group, resources, land, [0.072, 0.155, 0.248, 0.352, 0.472, 0.682, 0.778, 0.875, 0.986]);
  summit(group, resources, land, rand);
  yield;
  yield* forest(land, spline, group, resources, rand, floor, lod, kits, full);
}

export function* buildRealisticMountainPass(...args: WorldArgs) {
  const [spline, group, resources, , floor, , , full] = args;
  const land = yield* buildTwilightTerrain('mountain', spline, group, resources, floor, full);
  torii(spline, group, resources, land, [0.06, 0.34, 0.68, 0.90]);
  yield;
  yield* forest(land, ...args);
}

export function* buildGrandIslandWorld(...args: [...WorldArgs, THREE.Object3D[]]) {
  const [spline, group, resources, rand, floor, lod, kits, full, beacons] = args;
  const land = yield* buildTwilightTerrain('island', spline, group, resources, floor, full);
  bridgeTowers(spline, group, resources, floor, land.height);
  harbor(spline, group, resources, rand, floor, land.height, land);
  lighthouse(group, resources, land, beacons);
  torii(spline, group, resources, land, [0.285, 0.365, 0.435, 0.495]);
  yield;
  yield* forest(land, spline, group, resources, rand, floor, lod, kits, full);
}

export function* buildRealisticSuspensionBridge(...args: [...WorldArgs, THREE.PlaneGeometry]) {
  const [spline, group, resources, rand, floor, , kits, , ocean] = args;
  const aerial = twilightAir(spline), setback = roadSetback(spline);
  const water = createPlaneSampler(ocean);
  const waterline = (x: number, z: number) => floor + water(x, z)!.y;
  bridgeTowers(spline, group, resources, floor, waterline);
  const sites = harbor(spline, group, resources, rand, floor, waterline);
  yield;
  // Marine formations extend through the waterline. Reject the whole
  // rotated footprint against the highway and harbor before mounting.
  const names = ['mountainside', 'boulder_01'] as const;
  const stacks = new Map<typeof names[number], THREE.Matrix4[]>();
  for (const name of names) {
    const matrices: THREE.Matrix4[] = [];
    const size = name === 'mountainside' ? 190 : 62;
    const cap = name === 'mountainside' ? 16 : 8;
    for (let i = 0; i < 1800 && matrices.length < cap; i++) {
      const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
      const dist = (260 + rand() * 350) * (rand() < 0.5 ? -1 : 1);
      const x = f.pos.x + dist * f.flatRight.x, z = f.pos.z + dist * f.flatRight.z;
      const w = size * (0.68 + rand() * 0.52), h = w * (0.52 + rand() * 0.34);
      const radius = w * 0.85;
      if (!setback(x, z, radius + 156) || sites.some(o => Math.hypot(x - o.x, z - o.z) < radius + o.radius)) continue;
      const y = waterline(x, z);
      matrices.push(new THREE.Matrix4().makeRotationY(rand() * 6.28)
        .scale(new THREE.Vector3(w, h, w * 0.78)).setPosition(x, y - h * 0.21, z));
      sites.push({ x, z, radius });
    }
    stacks.set(name, matrices);
  }
  // Low wave-cut shelves tie the asymmetrical scan silhouettes into the
  // waterline even when the distant scan buckets are outside the LOD range.
  const shelf = new THREE.LatheGeometry([[0.76, 0.08], [0.72, 0.23], [0.51, 0.35],
    [0.44, 0.45], [0.3, 0.54], [0, 0.58]].map(([r, y]) => new THREE.Vector2(r, y)), 24);
  const p = shelf.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), p.getZ(i));
    const r = 1 + 0.06 * Math.sin(a * 5) + 0.037 * Math.cos(a * 9 + p.getY(i) * 8);
    p.setXYZ(i, p.getX(i) * r, p.getY(i) + 0.115 * Math.sin(a * 7 + p.getY(i) * 12) * p.getX(i), p.getZ(i) * r);
  }
  shelf.computeVertexNormals();
  const repeat = { repeatX: 9, repeatY: 2, anisotropy: 2 };
  const map = loadWorldTexture('basalt-rock', repeat);
  const normalMap = loadWorldTexture('basalt-rock-norm', repeat);
  const lava = new THREE.MeshStandardMaterial({ map, normalMap, color: 0x888e9b, roughness: 0.81 });
  applyAerialPerspective(lava, aerial);
  resources.push(shelf, lava, map, normalMap);
  const totalStacks = [...stacks.values()].reduce((sum, list) => sum + list.length, 0);
  const bases = new THREE.InstancedMesh(shelf, lava, totalStacks);
  bases.name = 'bay_shelves';
  let index = 0;
  for (const matrices of stacks.values()) for (const m of matrices) bases.setMatrixAt(index++, m);
  bases.count = index;
  group.add(bases);
  yield;
  for (const name of names) void kits.mount(name, stacks.get(name)!, aerial, 'mid', 0x848e99);
}

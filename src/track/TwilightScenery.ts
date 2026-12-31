import * as THREE from 'three';
import { plantCedars } from '../render/assets/ConiferBuilder';
import type { EnvironmentKitLoader } from '../render/assets/EnvironmentKitLoader';
import type { SceneryLOD } from '../render/world/SceneryLOD';
import type { WaterMaterial } from '../render/world/WaterMaterial';
import type { TrackSpline } from './TrackSpline';
import { scatter, WorldResources } from './DaytimeTerrain';
import { buildTwilightTerrain, haruna, TwilightSurface } from './TwilightTerrain';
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
  const [spline, group, resources, rand, floor, , , , ocean] = args;
  const water = createPlaneSampler(ocean);
  const waterline = (x: number, z: number) => floor + water(x, z)!.y;
  bridgeTowers(spline, group, resources, floor, waterline);
  harbor(spline, group, resources, rand, floor, waterline);
  yield;
}

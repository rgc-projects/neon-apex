import * as THREE from 'three';
import { mountCedarForest } from '../render/assets/ConiferBuilder';
import type { EnvironmentKitLoader } from '../render/assets/EnvironmentKitLoader';
import { applyAerialPerspective } from '../render/world/AerialPerspective';
import { buildSpatialInstancedBuckets } from './spatial/InstanceBuckets';
import type { SceneryLOD } from '../render/world/SceneryLOD';
import type { WaterMaterial } from '../render/world/WaterMaterial';
import { lerp } from '../utils/math';
import {
  generateCedarClusters,
  OccupancyHash,
  tintTerrainUnderGroves,
  tryGroundBroadleaf,
  tryGroundRock,
  type GroveAnchor,
} from './BiomeDressing';
import { palmGeometry } from './DaytimeLandmarks';
import type { TrackSpline } from './TrackSpline';
import { scatter, WorldResources } from './DaytimeTerrain';
import { buildTwilightTerrain, haruna, TwilightSurface } from './TwilightTerrain';
import { summit, torii } from './TwilightLandmarks';
import { bridgeTowers, harbor, lighthouse } from './BayLandmarks';
import { createPlaneSampler, forwardT } from './PilotRoadside';
import { buildTougeLanterns } from './RegionalProps';
import { ScenerySightlines } from './ScenerySightlines';

type WorldArgs = [spline: TrackSpline, group: THREE.Group, resources: WorldResources, rand: () => number,
  floor: number, lod: SceneryLOD, kits: EnvironmentKitLoader, full: boolean];

const MOUNTAIN_TORII = [0.06, 0.34, 0.68, 0.90] as const;
const AKINA_TORII = [0.072, 0.155, 0.248, 0.352, 0.472, 0.682, 0.778, 0.875, 0.986] as const;
const ISLAND_TORII = [0.285, 0.365, 0.435, 0.495] as const;

/**
 * Wave 3 (NEON APEX v3.7 Living Landscapes): Continuous nocturnal Japanese touge ecosystem
 * for `mountain` (akina-touge) and `akina` (super-akina).
 * - Continuous valley-to-midslope cedar forest massing (158 tris/tree, mobile-scaled, 0 hilltop Mohawks)
 * - Contour-aligned autumn maple pockets near torii, switchbacks & Ikaho/Haruna landmarks
 * - Glowing nocturnal stone Tōrō lanterns flanking torii approaches
 * - Symmetric bidirectional torii sight-corridors & Lake Haruna vista protection
 */
function* buildTougeEcosystem(land: TwilightSurface, ...[spline, group, resources, rand, , lod, kits, full]: WorldArgs) {
  const akina = spline.config.theme === 'akina';
  const toriiTs = akina ? AKINA_TORII : MOUNTAIN_TORII;
  lod.addTerrain(land.geometry);

  // 1. Protect bidirectional torii corridors, Lake Haruna vista, and summit landmark pads
  const sightlines = new ScenerySightlines();
  sightlines.addSplineCorridors(
    spline,
    toriiTs,
    akina ? 56 : 66,
    spline.halfWidth + (akina ? 27 : 31),
    4
  );
  if (akina) {
    sightlines.addExclusionDisk(haruna.x, haruna.z, haruna.radius + 32);
    sightlines.addExclusionDisk(land.tower.x, land.tower.z, 26);
    sightlines.addExclusionDisk(land.tea.x, land.tea.z, 30);
    // Keep cross-lake vista fans open along the eastern/southern Lake Haruna approaches
    sightlines.addVistaFan(spline, 0.66, 0.80, haruna.x, haruna.z, 46, 1600, 9);
  }

  const occupancy = new OccupancyHash(22);
  const groveAnchors: GroveAnchor[] = [];
  const cedars: THREE.Matrix4[] = [];

  // 2. Roadside framing nocturnal cedars (11m..68m) — sets immediate touge enclosure & open vista windows
  const roadsideTarget = akina ? (full ? 980 : 480) : (full ? 380 : 200);
  for (let k = 0; k < roadsideTarget * 32 && cedars.length < roadsideTarget; k++) {
    const t = rand();
    const f = spline.samples[Math.floor(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount];
    let d = (spline.halfWidth + 10.5 + rand() ** 1.35 * (akina ? 62 : 52)) * (rand() < 0.5 ? -1 : 1);

    if (!akina) {
      // Mountain pass: dense pine corridor at 0.30..0.38 vs open outer valley window at 0.70..0.80
      if (t >= 0.30 && t <= 0.38 && Math.abs(d) > spline.halfWidth + 48) {
        d = Math.sign(d) * (spline.halfWidth + 11 + rand() * 38);
      } else if (t >= 0.70 && t <= 0.80) {
        const outerSign = f.curvature >= 0 ? -1 : 1;
        if (Math.sign(d) === outerSign && Math.abs(d) < spline.halfWidth + 50) {
          d = -outerSign * (spline.halfWidth + 14 + rand() * 68);
        }
      }
    } else {
      // Super Akina: open backlit hairpin skyline at 0.42..0.48 + Lake Haruna lakeside window
      if (t >= 0.42 && t <= 0.48) {
        const outerSign = f.curvature >= 0 ? -1 : 1;
        if (Math.sign(d) === outerSign && Math.abs(d) < spline.halfWidth + 46) {
          d = -outerSign * (spline.halfWidth + 16 + rand() * 82);
        }
      }
      const candX = f.pos.x + f.flatRight.x * d;
      const candZ = f.pos.z + f.flatRight.z * d;
      const lakeDx = haruna.x - f.pos.x, lakeDz = haruna.z - f.pos.z;
      const lakeDist = Math.hypot(candX - haruna.x, candZ - haruna.z);
      if (lakeDist < haruna.radius + 120 && ((candX - f.pos.x) * lakeDx + (candZ - f.pos.z) * lakeDz) > 0 &&
          Math.abs(d) < spline.halfWidth + 56) {
        d = -d;
      }
    }

    const x = f.pos.x + f.flatRight.x * d;
    const z = f.pos.z + f.flatRight.z * d;
    const h = 16.5 + rand() * 17.5;
    const w = h * (0.78 + rand() * 0.28);
    const clearR = w * 0.34;
    const ground = land.sample(x, z);
    if (!ground || ground.slope > 1.15 || !land.clear(x, z, clearR) || !sightlines.allows(x, z, clearR)) continue;
    if (!occupancy.accepts(x, z, 4.6)) continue;

    occupancy.add(x, z, 4.2);
    cedars.push(
      new THREE.Matrix4()
        .makeRotationY(rand() * Math.PI * 2)
        .scale(new THREE.Vector3(w, h, w))
        .setPosition(x, ground.y - 0.1, z)
    );
  }
  yield;

  // 3. Continuous lower-to-midslope hillside cedar clusters (climbs volcanic flanks organically, 0 bald cones!)
  const bands: [number, number][] = akina
    ? [[0.0, 0.1], [0.1, 0.2], [0.2, 0.3], [0.3, 0.4], [0.4, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.0]]
    : [[0.0, 0.167], [0.167, 0.333], [0.333, 0.5], [0.5, 0.667], [0.667, 0.833], [0.833, 1.0]];
  const hillsideTarget = akina ? (full ? 2320 : 1020) : (full ? 770 : 360);
  const hillsideCedars = generateCedarClusters(
    spline,
    land,
    sightlines,
    occupancy,
    rand,
    {
      targetCount: hillsideTarget,
      nearDist: akina ? 24 : 22,
      farDist: akina ? 335 : 210,
      minHeight: akina ? 17 : 16,
      maxHeight: akina ? 35 : 33,
      treeLineStart: akina ? 420 : 210,
      treeLineEnd: akina ? 560 : 295,
      maxSlope: 1.15,
      clusterMin: akina ? 11 : 8,
      clusterMax: akina ? 26 : 20,
      majorRadius: akina ? 64 : 46,
      minorRadius: akina ? 30 : 22,
      gladeThreshold: akina ? 0.14 : 0.18,
      tBands: bands,
    },
    groveAnchors
  );
  cedars.push(...hillsideCedars);

  const nearCedars: THREE.Matrix4[] = [];
  const midCedars: THREE.Matrix4[] = [];
  for (let i = 0; i < cedars.length; i++) {
    if (i % 3 === 0) nearCedars.push(cedars[i]);
    else midCedars.push(cedars[i]);
  }
  mountCedarForest(nearCedars, midCedars, group, resources, land.aerial, lod, kits, rand);
  yield;

  // 4. Contour-aligned nocturnal autumn maple pockets (island_tree_01) near torii shoulders & scenic bends
  const mapleTarget = akina ? (full ? 220 : 120) : (full ? 84 : 44);
  const maples: THREE.Matrix4[] = [];
  const mapleOccupancy = new OccupancyHash(18);
  const placeMaplePocket = (ax: number, az: number, count: number, spread: number) => {
    let placed = 0;
    for (let k = 0; k < count * 5 && placed < count && maples.length < mapleTarget; k++) {
      const a = rand() * Math.PI * 2;
      const r = placed === 0 ? 0 : Math.sqrt(rand()) * spread;
      const x = ax + Math.cos(a) * r;
      const z = az + Math.sin(a) * r;
      if (!mapleOccupancy.accepts(x, z, 6.2)) continue;
      const size = lerp(11.5, 18.5, rand());
      const m = tryGroundBroadleaf(land, sightlines, x, z, size, rand() * Math.PI * 2, 0.85, true);
      if (!m) continue;
      mapleOccupancy.add(x, z, 5.5);
      maples.push(m);
      placed++;
    }
    if (placed >= 2) {
      const g = land.sample(ax, az);
      if (g) groveAnchors.push({ x: ax, y: g.y, z: az, radius: spread * 0.9, kind: 'sakura' });
    }
  };

  // Seed scenic autumn maple groves flanking each torii shoulder (just beyond the sight corridor)
  for (const tt of toriiTs) {
    const f = spline.getFrameAtDistance(forwardT(spline, tt) * spline.totalLength);
    for (const side of [-1, 1] as const) {
      const dist = spline.halfWidth + (akina ? 36 : 40) + rand() * 24;
      placeMaplePocket(
        f.pos.x + f.flatRight.x * side * dist,
        f.pos.z + f.flatRight.z * side * dist,
        akina ? 7 : 6,
        24
      );
    }
  }
  // Fill remaining autumn maple pockets organically along the touge bends
  for (let attempt = 0; attempt < mapleTarget * 8 && maples.length < mapleTarget; attempt++) {
    const t = rand();
    const f = spline.samples[Math.floor(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(16, akina ? 98 : 82, rand() ** 1.15);
    placeMaplePocket(
      f.pos.x + f.flatRight.x * side * dist,
      f.pos.z + f.flatRight.z * side * dist,
      4 + Math.floor(rand() * 5),
      22
    );
  }
  yield;

  // 5. Mobile-lean understory shrubs, boulders & distant volcanic crags
  const shrubTarget = akina ? (full ? 520 : 280) : (full ? 160 : 90);
  const shrubs = scatter(spline, land, rand, 'shrub', shrubTarget, 1.6, 3.7, 8, 67);
  const boulderTarget = akina ? (full ? 68 : 36) : (full ? 32 : 18);
  const rocks: THREE.Matrix4[] = [];
  for (let k = 0; k < boulderTarget * 16 && rocks.length < boulderTarget; k++) {
    const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(12, 88, rand() ** 1.1);
    const m = tryGroundRock(land, sightlines, f.pos.x + f.flatRight.x * side * dist,
      f.pos.z + f.flatRight.z * side * dist, lerp(4, 11.5, rand()), rand() * Math.PI * 2, 0.40);
    if (m) rocks.push(m);
  }
  const cliffTarget = akina ? (full ? 24 : 14) : (full ? 10 : 6);
  const cliffs: THREE.Matrix4[] = [];
  for (let k = 0; k < cliffTarget * 28 && cliffs.length < cliffTarget; k++) {
    const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(120, 365, rand());
    const m = tryGroundRock(land, sightlines, f.pos.x + f.flatRight.x * side * dist,
      f.pos.z + f.flatRight.z * side * dist, lerp(24, 46, rand()), rand() * Math.PI * 2, 0.36);
    if (m) cliffs.push(m);
  }

  // Mount dual nocturnal autumn maple tints (deep maple crimson + warm amber)
  const mapleTints = akina ? [0xc8341e, 0xe88624] : [0xc2341e, 0xdf7e24];
  for (const [index, tint] of mapleTints.entries()) {
    const subset = maples.filter((_, i) => i % 2 === index);
    if (subset.length > 0) {
      void kits.mount('island_tree_01', subset, land.aerial, 'near',
        0xffffff, undefined, { leafTint: tint, barkTint: 0x725444, translucency: 0.34, translucencyColor: 0xffa858 });
    }
  }
  void kits.mount('shrub_04', shrubs, land.aerial, 'detail', 0xffffff, undefined, { leafTint: 0x52723c });
  void kits.mount('boulder_01', rocks, land.aerial, 'near', 0x8c949c);
  void kits.mount('mountainside', cliffs, land.aerial, 'mid', 0x7d8090);

  // 6. Glowing stone Tōrō lanterns flanking torii approaches & Ikaho summit tea terrace
  const extraLanternSites: { x: number; z: number; yaw: number }[] = [];
  if (akina) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.55;
      extraLanternSites.push({ x: land.tea.x + Math.cos(a) * 20, z: land.tea.z + Math.sin(a) * 20, yaw: a });
    }
  }
  buildTougeLanterns(spline, land, land.aerial, toriiTs, extraLanternSites, group, resources, rand);

  // 7. Build-time forest-floor vertex tinting under cedar & maple groves (0 extra draw calls)
  tintTerrainUnderGroves(land.geometry, groveAnchors);
}

/**
 * Wave 4 (NEON APEX v3.7 Living Landscapes): Full-island coastal-to-volcano vertical ecological zoning
 * for `island` (apex-island).
 * - Zone A (Shoreline & Coves, floor+2..34m): Volcanic coastal boulders, hardy salt-scrub & procedural coastal palms
 * - Zone B (Foothills, floor+4..98m): Contour-aligned subtropical broadleaf groves (`island_tree_01`)
 * - Zone C (Volcanic Slopes, floor+20..255m): Continuous inland cedar clusters (`sugi`, 158 tris/tree, mobile-scaled)
 * - Strictly preserves all 145 harbor plots, the 52m harbor-to-volcano sight corridor, 4 torii, and lighthouse headland.
 */
function* buildIslandEcosystem(land: TwilightSurface, ...[spline, group, resources, rand, floor, lod, kits, full]: WorldArgs) {
  lod.addTerrain(land.geometry);

  const sightlines = new ScenerySightlines();
  // Protect all 4 volcanic pass torii & both suspension bridge tower approaches
  sightlines.addSplineCorridors(spline, ISLAND_TORII, 56, spline.halfWidth + 27, 4);
  sightlines.addSplineCorridors(spline, [0.095, 0.132], 65, spline.halfWidth + 30, 4);
  // Protect headland lighthouse beacon & surrounding promontory
  sightlines.addExclusionDisk(land.light.x, land.light.z, 36);
  // Keep harbor-to-volcano 52m sight corridor clear of tall vegetation (matches BayLandmarks.ts `sightDistance`)
  const volcanoCorridorClear = (x: number, z: number, r: number) =>
    !(x >= 100 && x <= 1450 && Math.abs(z + 0.244 * x) / Math.hypot(1, 0.244) < 26 + r);
  const islandAllows = (x: number, z: number, r: number) =>
    sightlines.allows(x, z, r) && volcanoCorridorClear(x, z, r);
  const islandSightGuard = { allows: islandAllows } as ScenerySightlines;

  const occupancy = new OccupancyHash(22);
  const groveAnchors: GroveAnchor[] = [];
  const cedars: THREE.Matrix4[] = [];

  // 1. Zone C — Roadside framing cedars across the volcanic highlands (t in [0.16, 0.88], y >= floor + 20)
  const roadsideTarget = full ? 480 : 240;
  for (let k = 0; k < roadsideTarget * 42 && cedars.length < roadsideTarget; k++) {
    const t = 0.16 + rand() * 0.72;
    const f = spline.samples[Math.floor(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + 11 + rand() ** 1.35 * 62;
    const x = f.pos.x + f.flatRight.x * side * dist;
    const z = f.pos.z + f.flatRight.z * side * dist;
    const ground = land.sample(x, z);
    if (!ground || ground.y < floor + 20 || ground.y > floor + 255 || ground.slope > 1.15) continue;
    const h = 15.5 + rand() * 16.5;
    const w = h * (0.78 + rand() * 0.28);
    const clearR = w * 0.34;
    if (!land.clear(x, z, clearR) || !islandAllows(x, z, clearR)) continue;
    if (!occupancy.accepts(x, z, 4.6)) continue;

    occupancy.add(x, z, 4.2);
    cedars.push(
      new THREE.Matrix4()
        .makeRotationY(rand() * Math.PI * 2)
        .scale(new THREE.Vector3(w, h, w))
        .setPosition(x, ground.y - 0.1, z)
    );
  }
  yield;

  // 2. Zone C — Continuous inland volcanic flank cedar clusters (climbs organically, leaves crater rim bare!)
  const islandBands: [number, number][] = [
    [0.16, 0.26], [0.26, 0.35], [0.35, 0.44], [0.44, 0.53],
    [0.53, 0.62], [0.62, 0.71], [0.71, 0.80], [0.80, 0.89],
  ];
  const hillsideTarget = full ? 1370 : 580;
  const hillsideCedars = generateCedarClusters(
    spline,
    land,
    islandSightGuard,
    occupancy,
    rand,
    {
      targetCount: hillsideTarget,
      nearDist: 20,
      farDist: 350,
      minHeight: 16,
      maxHeight: 33,
      treeLineStart: floor + 195,
      treeLineEnd: floor + 268,
      minElevation: floor + 18,
      maxSlope: 1.15,
      clusterMin: 10,
      clusterMax: 24,
      majorRadius: 60,
      minorRadius: 28,
      gladeThreshold: 0.14,
      tBands: islandBands,
    },
    groveAnchors
  );
  cedars.push(...hillsideCedars);

  const nearCedars: THREE.Matrix4[] = [];
  const midCedars: THREE.Matrix4[] = [];
  for (let i = 0; i < cedars.length; i++) {
    if (i % 3 === 0) nearCedars.push(cedars[i]);
    else midCedars.push(cedars[i]);
  }
  mountCedarForest(nearCedars, midCedars, group, resources, land.aerial, lod, kits, rand);
  yield;

  // 3. Zone A — Coastal palm groves (`palmGeometry()`, 0 KB new assets, 2 tiny batched DrawCalls)
  const palmTarget = full ? 160 : 88;
  const palms: THREE.Matrix4[] = [];
  const palmOcc = new OccupancyHash(16);
  const placePalmCluster = (ax: number, az: number, count: number, spread: number) => {
    let placed = 0;
    for (let k = 0; k < count * 6 && placed < count && palms.length < palmTarget; k++) {
      const a = rand() * Math.PI * 2;
      const r = placed === 0 ? 0 : Math.sqrt(rand()) * spread;
      const x = ax + Math.cos(a) * r;
      const z = az + Math.sin(a) * r;
      const ground = land.sample(x, z);
      if (!ground || ground.y < floor + 2.6 || ground.y > floor + 34 || ground.slope > 0.46) continue;
      const h = 9.2 + rand() * 6.2;
      const clearR = h * 0.45;
      if (!land.clear(x, z, clearR) || !islandAllows(x, z, clearR)) continue;
      if (!palmOcc.accepts(x, z, 6.4)) continue;
      palmOcc.add(x, z, 5.6);
      palms.push(
        new THREE.Matrix4()
          .makeRotationY(rand() * Math.PI * 2)
          .scale(new THREE.Vector3(h, h, h))
          .setPosition(x, ground.y - 0.09, z)
      );
      placed++;
    }
  };
  // Seed coastal bays, northern headland (t=0.16..0.34), southern coves & lighthouse promontory (t=0.64..0.94)
  for (let attempt = 0; attempt < palmTarget * 28 && palms.length < palmTarget; attempt++) {
    const t = rand() < 0.45 ? 0.14 + rand() * 0.24 : 0.62 + rand() * 0.34;
    const f = spline.samples[Math.floor(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(12, 165, rand() ** 1.15);
    placePalmCluster(
      f.pos.x + f.flatRight.x * side * dist,
      f.pos.z + f.flatRight.z * side * dist,
      3 + Math.floor(rand() * 5),
      26
    );
  }
  if (palms.length > 0) {
    const { trunk, leaves } = palmGeometry();
    const bark = new THREE.MeshStandardMaterial({ color: 0x6c4c34, roughness: 0.88 });
    const frond = new THREE.MeshStandardMaterial({
      color: 0x8ea86e,
      vertexColors: true,
      roughness: 0.70,
      side: THREE.DoubleSide,
    });
    resources.push(trunk, leaves, bark, frond);
    for (const [geometry, material, name] of [[trunk, bark, 'island_palm'], [leaves, frond, 'island_fronds']] as const) {
      applyAerialPerspective(material, land.aerial);
      const { meshes } = buildSpatialInstancedBuckets(geometry, material, palms, {
        parent: group, namePrefix: name, cellSize: 260,
      });
      lod.addInstancedBuckets(meshes, 'mid');
    }
  }
  yield;

  // 4. Zone B — Contour-aligned subtropical broadleaf foothill groves (`island_tree_01`, floor+4..102m)
  const broadleafTarget = full ? 210 : 110;
  const broadleaf: THREE.Matrix4[] = [];
  const broadleafOcc = new OccupancyHash(18);
  const placeBroadleafPocket = (ax: number, az: number, count: number, spread: number) => {
    let placed = 0;
    for (let k = 0; k < count * 5 && placed < count && broadleaf.length < broadleafTarget; k++) {
      const a = rand() * Math.PI * 2;
      const r = placed === 0 ? 0 : Math.sqrt(rand()) * spread;
      const x = ax + Math.cos(a) * r;
      const z = az + Math.sin(a) * r;
      const g = land.sample(x, z);
      if (!g || g.y < floor + 4 || g.y > floor + 104) continue;
      if (!broadleafOcc.accepts(x, z, 6.2)) continue;
      const size = lerp(11.5, 19.0, rand());
      const m = tryGroundBroadleaf(land, islandSightGuard, x, z, size, rand() * Math.PI * 2, 0.85, true);
      if (!m) continue;
      broadleafOcc.add(x, z, 5.5);
      broadleaf.push(m);
      placed++;
    }
    if (placed >= 2) {
      const g = land.sample(ax, az);
      if (g) groveAnchors.push({ x: ax, y: g.y, z: az, radius: spread * 0.9, kind: 'cedar' });
    }
  };
  for (let attempt = 0; attempt < broadleafTarget * 14 && broadleaf.length < broadleafTarget; attempt++) {
    const t = 0.14 + rand() * 0.80;
    const f = spline.samples[Math.floor(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(16, 225, rand() ** 1.15);
    placeBroadleafPocket(
      f.pos.x + f.flatRight.x * side * dist,
      f.pos.z + f.flatRight.z * side * dist,
      4 + Math.floor(rand() * 5),
      28
    );
  }
  yield;

  // 5. Mobile-lean coastal scrub, volcanic boulders & distant rocky crags
  const shrubTarget = full ? 280 : 150;
  const shrubs = scatter(spline, land, rand, 'shrub', shrubTarget, 1.6, 3.7, 8, 72);
  const boulderTarget = full ? 42 : 22;
  const rocks: THREE.Matrix4[] = [];
  for (let k = 0; k < boulderTarget * 18 && rocks.length < boulderTarget; k++) {
    const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(12, 110, rand() ** 1.1);
    const m = tryGroundRock(land, islandSightGuard, f.pos.x + f.flatRight.x * side * dist,
      f.pos.z + f.flatRight.z * side * dist, lerp(4, 12, rand()), rand() * Math.PI * 2, 0.40);
    if (m) rocks.push(m);
  }
  const cliffTarget = full ? 16 : 10;
  const cliffs: THREE.Matrix4[] = [];
  for (let k = 0; k < cliffTarget * 32 && cliffs.length < cliffTarget; k++) {
    const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = spline.halfWidth + lerp(105, 340, rand());
    const x = f.pos.x + f.flatRight.x * side * dist;
    const z = f.pos.z + f.flatRight.z * side * dist;
    const g = land.sample(x, z);
    if (!g || g.y < floor + 30) continue;
    const m = tryGroundRock(land, islandSightGuard, x, z, lerp(26, 48, rand()), rand() * Math.PI * 2, 0.36);
    if (m) cliffs.push(m);
  }

  // Mount dual subtropical dusk broadleaf tones (lush coastal emerald + sun-kissed warm olive)
  const islandLeafTints = [0x4e7c44, 0x6b843e] as const;
  for (const [index, tint] of islandLeafTints.entries()) {
    const subset = broadleaf.filter((_, i) => i % 2 === index);
    if (subset.length > 0) {
      void kits.mount('island_tree_01', subset, land.aerial, 'near',
        0xffffff, undefined, { leafTint: tint, barkTint: 0x6e5644, translucency: 0.28, translucencyColor: 0xc2b862 });
    }
  }
  void kits.mount('shrub_04', shrubs, land.aerial, 'detail', 0xffffff, undefined, { leafTint: 0x5d8242 });
  void kits.mount('boulder_01', rocks, land.aerial, 'near', 0x7a8088);
  void kits.mount('mountainside', cliffs, land.aerial, 'mid', 0x7c828a);

  // 6. Build-time forest-floor vertex tinting under volcanic cedar & broadleaf groves (0 extra DrawCalls)
  tintTerrainUnderGroves(land.geometry, groveAnchors);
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
  torii(spline, group, resources, land, [...AKINA_TORII]);
  summit(group, resources, land, rand);
  yield;
  yield* buildTougeEcosystem(land, spline, group, resources, rand, floor, lod, kits, full);
}

export function* buildRealisticMountainPass(...args: WorldArgs) {
  const [spline, group, resources, , floor, , , full] = args;
  const land = yield* buildTwilightTerrain('mountain', spline, group, resources, floor, full);
  torii(spline, group, resources, land, [...MOUNTAIN_TORII]);
  yield;
  yield* buildTougeEcosystem(land, ...args);
}

export function* buildGrandIslandWorld(...args: [...WorldArgs, THREE.Object3D[]]) {
  const [spline, group, resources, rand, floor, lod, kits, full, beacons] = args;
  const land = yield* buildTwilightTerrain('island', spline, group, resources, floor, full);
  bridgeTowers(spline, group, resources, floor, land.height);
  harbor(spline, group, resources, rand, floor, land.height, land);
  lighthouse(group, resources, land, beacons);
  torii(spline, group, resources, land, [...ISLAND_TORII]);
  yield;
  yield* buildIslandEcosystem(land, spline, group, resources, rand, floor, lod, kits, full);
}

export function* buildRealisticSuspensionBridge(...args: [...WorldArgs, THREE.PlaneGeometry]) {
  const [spline, group, resources, rand, floor, , , , ocean] = args;
  const water = createPlaneSampler(ocean);
  const waterline = (x: number, z: number) => floor + water(x, z)!.y;
  bridgeTowers(spline, group, resources, floor, waterline);
  harbor(spline, group, resources, rand, floor, waterline);
  yield;
}

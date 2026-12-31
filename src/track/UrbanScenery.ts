import * as THREE from 'three';
import { buildBayshoreTower } from '../render/city/BayshoreTower';
import { buildCitySkyline, type CitySite } from '../render/city/CitySkyline';
import { extractTrafficLanes, extractWaterfrontEdges, type ParcelCell } from '../render/city/CityStreetLayout';
import { buildCityTrafficTrails } from '../render/city/CityTrafficTrails';
import { buildCommercialFrontage } from '../render/city/CommercialFrontage';
import { CityGroundMaterial } from '../render/city/CityGroundMaterial';
import { buildWaterfront } from '../render/city/WaterfrontBuilder';
import { getTrackLighting } from '../render/lighting/WorldLighting';
import { createSeededRandom } from '../utils/math';
import { forwardT } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';
import { GROUND_Y } from './ViaductSupports';

function centerlineDistance(spline: TrackSpline, x: number, z: number, half = 0, halfDepth = half) {
  let best = Infinity;
  for (const { pos } of spline.samples) {
    const dx = Math.max(0, Math.abs(pos.x - x) - half);
    const dz = Math.max(0, Math.abs(pos.z - z) - halfDepth);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best);
}

// Every point on a road triangle is within half a sample interval + halfWidth
// of some center sample. Measure from the entire footprint, including quay walls.
function clearance(spline: TrackSpline, x: number, z: number, half: number, halfDepth = half) {
  return centerlineDistance(spline, x, z, half, halfDepth)
    - spline.halfWidth - 0.5 * spline.totalLength / spline.sampleCount;
}

const landmarks = [
  { x: -288, z: -648, height: 290 },
  { x: 720, z: 576, height: 260 },
  { x: -288, z: 432, height: 235 },
];

// Sweep the whole road width along each chord. This includes sightlines from
// either lane to the center and both banked edges, with 4 m to spare.
function tokyoSightlines(spline: TrackSpline) {
  const end = spline.getFrameAtDistance(0);
  const margin = spline.halfWidth + 4;
  const distances = [-150, -120, -75, 75, 120, 150];
  // Interpolate each target only once, outside the parcel loop.
  const stride = 2 * distances.length;
  const targets = new Float32Array(spline.sampleCount * stride);
  let cursor = 0;
  for (const { s } of spline.samples) {
    for (const ahead of distances) {
      const target = spline.getFrameAtDistance(s + ahead, end).pos;
      targets[cursor++] = target.x;
      targets[cursor++] = target.z;
    }
  }
  return (x: number, z: number, halfX: number, halfZ: number) => {
    const w = halfX + margin, d = halfZ + margin;
    for (let i = 0; i < spline.sampleCount; i++) {
      const pos = spline.samples[i].pos;
      const ax = pos.x - x, az = pos.z - z;
      if (Math.abs(ax) > w + 150 || Math.abs(az) > d + 150) continue;
      for (let j = i * stride; j < (i + 1) * stride; j += 2) {
        const bx = targets[j] - x, bz = targets[j + 1] - z;
        // Segment vs expanded rectangle on X, Z and the chord normal.
        if (Math.min(ax, bx) > w || Math.max(ax, bx) < -w ||
            Math.min(az, bz) > d || Math.max(az, bz) < -d) continue;
        if (Math.abs(ax * bz - az * bx) <= w * Math.abs(bz - az) + d * Math.abs(bx - ax)) return true;
      }
    }
    return false;
  };
}

function tokyoSite(spline: TrackSpline, blocksView: ReturnType<typeof tokyoSightlines>,
  x: number, z: number, rand: () => number) {
  // Continue the start straight north and the first cross street west.
  if ((x === 0 && z < 0) || (z === -432 && x < 0)) return;
  const canyon = Math.abs(x) === 72 && z <= -144 && z >= -288;
  if (canyon) x = Math.sign(x) * 56;
  const landmark = landmarks.find(t => t.x === x && t.z === z);
  const cbd = landmarks.some(t => Math.hypot(t.x - x, t.z - z) <= 180);
  const priority = canyon || landmark ? 0 : rand() / (cbd ? 1.6 : 1);
  const width = canyon ? (x < 0 ? 36 : 42) + 4 * rand() : 32 + 14 * rand();
  const depth = 26 + 18 * rand();
  const distance = centerlineDistance(spline, x, z);
  const yaw = distance >= 200 ? (rand() * 2 - 1) * Math.PI / 30 : 0;
  const c = Math.cos(yaw), s = Math.abs(Math.sin(yaw));
  const halfX = (width * c + depth * s) / 2, halfZ = (depth * c + width * s) / 2;
  // Every point of a 150 m chord is within 75 m of one of its ends.
  // Background sites are well outside that range, even after expansion.
  if (distance < 200 && (clearance(spline, x, z, halfX, halfZ) < (canyon ? 17 : 22)
    || blocksView(x, z, halfX, halfZ))) return;
  const height = landmark?.height ?? (canyon ? 72 + 30 * rand() :
    distance < 80 ? 18 + 18 * rand() : distance < 200 ? 45 + 50 * rand() :
    cbd ? 145 + 55 * rand() : 85 + 55 * rand());
  return { priority, distance, site: { x, z, y: 0, width, depth, height, yaw, financial: canyon || !!landmark } };
}

const harborBlock = 66;

// The same water mask drives parcel exclusion, the two piers and the seawalls.
function harborWater(i: number, j: number) {
  const x = i * harborBlock, z = j * harborBlock;
  return (x > 730 && i < 18 && j !== -6 && j !== 0) ||
    (z > 105 && x > 295 && x < 900) || (z > -245 && z < 90 && x > 220 && x < 580);
}

function harborSkyline(spline: TrackSpline) {
  const exit = spline.getFrameAtDistance(forwardT(spline, 0.56) * spline.totalLength);
  const heading = exit.tangent.clone().setY(0).normalize();
  if (spline.config.isReverseVariant) heading.negate();
  return (i: number, j: number, terraces: number, roll: number) => {
    // Look across both blocks, even where the neighboring hairpin is closer.
    const dx = i * harborBlock - exit.pos.x, dz = j * harborBlock - exit.pos.z;
    const ahead = dx * heading.x + dz * heading.z;
    if (ahead >= 0 && ahead <= 180 && Math.abs(dx * heading.z - dz * heading.x) <= 150) {
      return 18 + 10 * roll;
    }
    // Count diagonal neighbors at basin corners as part of the same shore row.
    let row = 3;
    for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) {
      if (harborWater(i + di, j + dj)) row = Math.min(row, Math.max(Math.abs(di), Math.abs(dj)));
    }
    if (row <= 1) return 18 + 10 * roll;
    if (row === 2 && terraces === 0) return 26 + 14 * roll;
    return terraces >= 4 ? 44 + 24 * roll : 32 + 20 * roll;
  };
}

function industrialHeight(spline: TrackSpline, x: number, z: number, roll: number) {
  // Project the parcel center onto the road in plan view, independent of banking.
  let distanceSq = Infinity, nearest = 0;
  for (const { pos, t } of spline.samples) {
    const dx = x - pos.x, dz = z - pos.z;
    const d = dx * dx + dz * dz;
    if (d < distanceSq) {
      distanceSq = d;
      nearest = t;
    }
  }
  // Canonicalize the sample index before comparing zone boundaries in reverse.
  const n = spline.sampleCount;
  const t = (Math.round(forwardT(spline, nearest) * n) % n) / n;
  const basin = t >= 0.22 && t <= 0.46;
  const energy = t >= 0.68 && t <= 0.86;
  const start = t >= 0.985 || t <= 0.015;
  const near = distanceSq <= 168 * 168; // Two 84 m blocks, widened by half a block at exits.
  // Wrap the last exit across the start line. Round away sub-mm differences in
  // forward/reverse arc lengths before using distance as a continuous height input.
  const exit = basin ? 0.22 : energy ? 0.68 : 0.985;
  const run = Math.round(((t - exit + 1) % 1) * spline.totalLength * 1000) / 1000;
  const ramp = run <= 160 && distanceSq <= 210 * 210;
  const variation = ramp ? 0.8 * (run / 160) + 0.2 * roll : roll;
  if (basin) return near || ramp ? 46 + 26 * variation : 90 + 54 * roll;
  if (energy) {
    if (!near && !ramp && roll > 0.93) return 115 + 25 * (roll - 0.93) / 0.07;
    return 60 + 45 * variation;
  }
  if ((start && near) || ramp) return 50 + 30 * variation;
  return 46 + 98 * roll;
}

export function buildUrbanScenery(
  spline: TrackSpline,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  entryMobile: boolean,
  animatedUpdaters?: ((dt: number, elapsed: number) => void)[]
) {
  const cfg = spline.config;
  const marina = cfg.id === 'monaco-harbor';
  const industrial = cfg.id === 'sub-zero';
  const tokyo = cfg.id === 'neo-tokyo';
  const profile = marina ? 'monaco-harbor' : industrial ? 'sub-zero-industrial' : 'neo-tokyo';
  const floor = GROUND_Y[cfg.theme];
  const light = getTrackLighting(cfg.theme);
  const aerial = {
    mistColor: marina ? 0x142343 : industrial ? 0x101d30 : 0x0d1834,
    sunColor: light.sunColor, sunDir: light.sunDir, sunScatterStrength: 0.03,
    baseHeight: floor + 18, heightFalloff: 230, nearStart: tokyo ? 260 : 240,
    farEnd: industrial ? 1250 : marina ? 1500 : 1550, maxDensity: tokyo ? 0.48 : 0.50,
  };

  const block = industrial ? 84 : marina ? harborBlock : 72;
  const harborHeight = marina && harborSkyline(spline);
  const scale = industrial ? 1.36 : marina ? 1.32 : 1.55;
  const geometry = new THREE.BoxGeometry();
  const material = new CityGroundMaterial(aerial, scale, industrial ? 0xff9c46 : marina ? 0xffc379 : 0xffaf71);
  material.defines.SERVICE_GRID = 1;
  // Flat yards tile edge-to-edge. Only the marina exposes vertical quay faces.
  if (!marina) {
    const top = geometry.groups[2];
    geometry.setIndex(Array.from(geometry.index!.array.slice(top.start, top.start + top.count)));
    geometry.clearGroups();
  }
  const decks: THREE.Matrix4[] = [];
  const parcels: ParcelCell[] = [];
  const sites: CitySite[] = [];
  const candidates: NonNullable<ReturnType<typeof tokyoSite>>[] = [];
  const blocksView = tokyo && tokyoSightlines(spline);
  // Sample the same unit geometry and float32 transform that go to the GPU.
  const parcel = new THREE.Mesh(geometry, material);
  parcel.matrixAutoUpdate = false;
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const bounds = new THREE.Box3().setFromPoints(spline.samples.map(f => f.pos)).expandByScalar(520);
  for (let i = Math.floor(bounds.min.x / block); i <= Math.ceil(bounds.max.x / block); i++) {
    for (let j = Math.floor(bounds.min.z / block); j <= Math.ceil(bounds.max.z / block); j++) {
      const x = i * block, z = j * block;
      // Eleven missing rows expose 792 m of water, beginning at x = 612.
      if (tokyo && x >= 648 && Math.abs(z) <= 360) continue;
      const gap = clearance(spline, x, z, block / 2);
      if (gap > 540) continue;
      // An open eastern harbor with two projecting piers and a sheltered inner basin.
      if (marina && (gap < 6 || harborWater(i, j))) continue;

      const rand = createSeededRandom(Math.imul(i + 127, 73856093) ^ Math.imul(j + 83, 19349663));
      const terraces = marina ? Math.min(6, Math.floor(Math.max(0, -x - 10, -z - 630) / block)) : 0;
      const thickness = marina ? 3 + terraces * 12 : 1;
      const deckTopY = (marina ? floor : floor - 1) + thickness;
      const deck = new THREE.Matrix4().makeScale(block, thickness, block)
        .setPosition(x, (marina ? floor : floor - 1) + thickness / 2, z);
      decks.push(deck);
      parcels.push({ i, j, x, z, topY: deckTopY });
      let site: CitySite;
      if (blocksView) {
        const candidate = tokyoSite(spline, blocksView, x, z, rand);
        if (!candidate) continue;
        candidates.push(candidate);
        site = candidate.site;
      } else {
        const width = block / scale;
        if (gap < 6 && clearance(spline, x, z, width / 2) < 7) continue;
        if (marina && (i === 14 || i === 15) && (j === -6 || j === 0)) continue;
        if (rand() < (industrial ? 0.23 : 0.11)) continue;
        const height = harborHeight ? harborHeight(i, j, terraces, rand()) : industrialHeight(spline, x, z, rand());
        site = { x, z, y: 0, height, width, depth: width * (0.7 + 0.3 * rand()) };
        sites.push(site);
      }
      parcel.matrixWorld.fromArray(new Float32Array(deck.elements));
      ray.ray.origin.set(site.x, 1000, site.z);
      const surface = ray.intersectObject(parcel, false)[0];
      if (!surface) throw new Error('Missing city foundation');
      site.y = surface.point.y;
    }
  }
  // A fixed budget across the original 666 parcels, including reserved sites.
  let bayshoreSite: CitySite | undefined;
  if (tokyo) {
    const selected = candidates.sort((a, b) => a.priority - b.priority).slice(0, 300);
    // Submit roadside towers first so early depth tests skip occluded offices.
    // Reserve the (720, 576) bayshore headland anchor for the 260m illuminated steel lattice landmark tower.
    for (const { site } of selected.sort((a, b) => a.distance - b.distance)) {
      if (site.x === 720 && site.z === 576) {
        bayshoreSite = site;
        continue;
      }
      sites.push(site);
    }
  }
  const ground = new THREE.InstancedMesh(geometry, material, decks.length);
  ground.name = 'urban_ground';
  decks.forEach((m, i) => ground.setMatrixAt(i, m));
  const skyline = buildCitySkyline({ profile, sites, aerial, entryMobile, name: 'urban' });
  const uniqueResources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  for (const mesh of [ground, ...skyline]) {
    // Allow the track and tunnel depth to reject hidden facade fragments.
    mesh.renderOrder = 2;
    group.add(mesh);
    uniqueResources.add(mesh.geometry);
    uniqueResources.add(mesh.material as THREE.Material);
  }
  for (const r of uniqueResources) resources.push(r);

  if (tokyo && bayshoreSite) {
    buildBayshoreTower(
      { x: bayshoreSite.x, y: bayshoreSite.y, z: bayshoreSite.z, height: bayshoreSite.height, aerial },
      group,
      resources
    );
  }

  if (tokyo || marina) {
    buildCommercialFrontage(
      { spline, sites, aerial, theme: cfg.theme, entryMobile, name: 'urban' },
      group,
      resources
    );
  }

  // M3: Single-draw-call GPU vertex-animated distant city street traffic (0 per-vehicle CPU work)
  const trafficLanes = extractTrafficLanes(parcels, bayshoreSite ? [...sites, bayshoreSite] : sites, block);
  const traffic = buildCityTrafficTrails(
    { lanes: trafficLanes, aerial, theme: cfg.theme, entryMobile, name: 'urban' },
    group,
    resources
  );
  if (traffic && animatedUpdaters) {
    animatedUpdaters.push((_dt, elapsed) => traffic.update(elapsed));
  }

  // M3: Continuous concrete seawalls, promenade lamps & Tokyo Bayshore industrial port gantry cranes
  if (tokyo || marina) {
    const waterY = floor - (tokyo ? 1 : 0);
    const isWaterCell = (wx: number, wz: number, wi: number, wj: number): boolean => {
      if (tokyo) return wx >= 648 && Math.abs(wz) <= 360;
      return harborWater(wi, wj);
    };
    const wfEdges = extractWaterfrontEdges(parcels, block, isWaterCell);
    buildWaterfront(
      { spline, edges: wfEdges, waterY, aerial, industrialCranes: tokyo, name: 'urban' },
      group,
      resources
    );
  }
}

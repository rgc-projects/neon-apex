import * as THREE from 'three';
import { buildCitySkyline, type CitySite } from '../render/city/CitySkyline';
import { CityGroundMaterial } from '../render/city/CityGroundMaterial';
import { getTrackLighting } from '../render/lighting/WorldLighting';
import { createSeededRandom } from '../utils/math';
import type { TrackSpline } from './TrackSpline';
import { GROUND_Y } from './ViaductSupports';

/** Conservative XZ distance to the entire parcel, including any quay walls.
 * Every point on a road triangle is within half a sample interval + halfWidth
 * of some center sample. Reserve the tunnel shell and street furniture too. */
function clearance(spline: TrackSpline, x: number, z: number, half: number) {
  let best = Infinity;
  for (const { pos } of spline.samples) {
    const dx = Math.max(0, Math.abs(pos.x - x) - half);
    const dz = Math.max(0, Math.abs(pos.z - z) - half);
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best) - spline.halfWidth - 0.5 * spline.totalLength / spline.sampleCount;
}

export function buildUrbanScenery(spline: TrackSpline, group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[], entryMobile: boolean) {
  const cfg = spline.config;
  const marina = cfg.id === 'monaco-harbor';
  const industrial = cfg.id === 'sub-zero';
  const profile = marina ? 'monaco-harbor' : industrial ? 'sub-zero-industrial' : 'neo-tokyo';
  const floor = GROUND_Y[cfg.theme];
  const light = getTrackLighting(cfg.theme);
  const aerial = {
    mistColor: marina ? 0x263356 : industrial ? 0x17283c : 0x202e58,
    sunColor: light.sunColor, sunDir: light.sunDir, sunScatterStrength: 0.035,
    baseHeight: floor + 18, heightFalloff: 230, nearStart: 75,
    farEnd: industrial ? 660 : 840, maxDensity: 0.84,
  };

  const block = industrial ? 84 : marina ? 66 : 72;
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
  const sites: CitySite[] = [];
  // Sample the same unit geometry and float32 transform that go to the GPU.
  const parcel = new THREE.Mesh(geometry, material);
  parcel.matrixAutoUpdate = false;
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const bounds = new THREE.Box3().setFromPoints(spline.samples.map(f => f.pos)).expandByScalar(520);
  for (let i = Math.floor(bounds.min.x / block); i <= Math.ceil(bounds.max.x / block); i++) {
    for (let j = Math.floor(bounds.min.z / block); j <= Math.ceil(bounds.max.z / block); j++) {
      const x = i * block, z = j * block;
      const gap = clearance(spline, x, z, block / 2);
      if (gap > 540) continue;
      // An open eastern harbor with two projecting piers and a sheltered inner basin.
      if (marina && (gap < 6 || (x > 730 && i < 18 && j !== -6 && j !== 0) ||
        (z > 105 && x > 295 && x < 900) || (z > -245 && z < 90 && x > 220 && x < 580))) continue;

      const rand = createSeededRandom(Math.imul(i + 127, 73856093) ^ Math.imul(j + 83, 19349663));
      const terraces = marina ? Math.min(6, Math.floor(Math.max(0, -x - 10, -z - 630) / block)) : 0;
      const thickness = marina ? 3 + terraces * 12 : 1;
      const deck = new THREE.Matrix4().makeScale(block, thickness, block)
        .setPosition(x, (marina ? floor : floor - 1) + thickness / 2, z);
      decks.push(deck);
      const width = block / scale;
      if (gap < 6 && clearance(spline, x, z, width / 2) < 7) continue;
      if (marina && (i === 14 || i === 15) && (j === -6 || j === 0)) continue;
      if (rand() < (industrial ? 0.23 : marina ? 0.11 : 0.08)) continue;

      parcel.matrixWorld.fromArray(new Float32Array(deck.elements));
      ray.ray.origin.set(x, 1000, z);
      const surface = ray.intersectObject(parcel, false)[0];
      if (!surface) throw new Error('Missing city foundation');
      const height = industrial ? 46 + 98 * rand() : marina ? 22 + 46 * rand() :
        48 + 117 * rand() + (rand() < 0.24 ? 120 : 0);
      sites.push({ x, z, y: surface.point.y, height, width, depth: width * (0.7 + 0.3 * rand()) });
    }
  }
  const ground = new THREE.InstancedMesh(geometry, material, decks.length);
  ground.name = 'urban_ground';
  decks.forEach((m, i) => ground.setMatrixAt(i, m));
  const skyline = buildCitySkyline({ profile, sites, aerial, entryMobile, name: 'urban' });
  for (const mesh of [ground, ...skyline]) {
    // Allow the track and tunnel depth to reject hidden facade fragments.
    mesh.renderOrder = 2;
    group.add(mesh);
    resources.push(mesh.geometry, mesh.material);
  }
}

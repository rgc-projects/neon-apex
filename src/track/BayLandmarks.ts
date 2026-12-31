import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPbrConcreteTexture } from '../utils/textures';
import { CityGroundMaterial } from '../render/city/CityGroundMaterial';
import { buildCitySkyline, type CitySite } from '../render/city/CitySkyline';
import { scaleColorToLuminance } from '../render/lighting/PhotometryShader';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../render/world/AerialPerspective';
import { getHardwareCapabilities } from '../settings/SettingsManager';
import type { WorldResources } from './DaytimeTerrain';
import { forwardT } from './PilotRoadside';
import type { TrackSpline } from './TrackSpline';
import { workshop } from './TwilightLandmarks';
import { roadSetback, twilightAir, TwilightSurface } from './TwilightTerrain';

const up = new THREE.Vector3(0, 1, 0);

export function bridgeTowers(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  waterY: number, height: TwilightSurface['height']) {
  const { box, part, round, finish, glow, mount } = workshop(resources);
  const stone = finish(0xd8c4b0, 0.06, 0.72), steel = finish(0x526175, 0.72, 0.32);
  stone.emissive.setHex(0x3a2110);
  stone.emissiveIntensity = 0.16;
  if (typeof document !== 'undefined') {
    stone.map = createPbrConcreteTexture();
    stone.map.repeat.set(3, 9);
    resources.push(stone.map);
  }
  const silver = finish(0xdee4ea, 0.77, 0.28);
  const warm = glow(0xffb660, 2.25), beacon = glow(0xff2611, 4);
  const strand = new THREE.CylinderGeometry(0.155, 0.155, 1, 7, 1, true);
  resources.push(strand);
  const span = spline.halfWidth + 9;
  const island = spline.config.theme === 'island';
  for (const t of island ? [0.095, 0.132] : [0.025, 0.115]) {
    const distance = forwardT(spline, t) * spline.totalLength;
    const f = spline.getFrameAtDistance(distance);
    const tower = new THREE.Group();
    tower.name = 'bay_pylon';
    tower.position.set(f.pos.x, waterY, f.pos.z);
    tower.rotation.y = Math.atan2(-f.flatRight.z, f.flatRight.x);
    const cables = new THREE.InstancedMesh(strand, silver, 32);
    cables.name = 'steel_stays';
    const dummy = new THREE.Object3D();
    let i = 0;
    for (const side of [-1, 1]) {
      const x = side * span;
      const foot = tower.localToWorld(new THREE.Vector3(x, 0, 0));
      const bottom = height(foot.x, foot.z) - waterY - (island ? 0 : 12);
      round(tower, stone, x, (bottom + 6) / 2, 0, 4.6, 5.1, 6 - bottom, 12).name = 'pier_caisson';
      round(tower, steel, x, 5.9, 0, 4.8, 4.8, 0.66, 12);
      for (const [start, end, width] of [[6, 60, 3.94], [60, 113, 3.5], [113, 150, 3.13]]) {
        const h = end - start, center = (start + end) / 2;
        const leg = new THREE.CylinderGeometry(width * 0.91, width, h, 8, 1, false, Math.PI / 8);
        part(tower, stone, leg, x, center, 0).scale.x = 0.84;
        for (const sign of [-1, 1]) {
          const rib = box(tower, steel, x, center, sign * width * 0.881, 1.48, h, 0.15);
          rib.rotation.x = -sign * Math.atan(width * 0.083 / h);
          for (const edge of [-1, 1]) {
            box(tower, stone, x + edge * 0.86, center, rib.position.z, 0.26, h, 0.47).rotation.x = rib.rotation.x;
          }
        }
      }
      round(tower, steel, x, 150.25, 0, 1.45, 2.45, 0.55);
      round(tower, beacon, x, 151, 0, 0.75, 0.93, 1.25);
      for (let c = 1; c <= 8; c++) for (const dir of [-1, 1]) {
        // Attach to the actual shoulder at each station, including grade and banking.
        const deck = spline.getFrameAtDistance(distance + dir * c * 21);
        const anchor = tower.worldToLocal(deck.pos.clone()
          .addScaledVector(deck.right, side * (spline.halfWidth + 2.97)).addScaledVector(deck.up, -0.41));
        const top = new THREE.Vector3(x, 75 + c * 8.75, 0);
        const delta = top.clone().sub(anchor);
        const length = delta.length();
        dummy.quaternion.setFromUnitVectors(up, delta.normalize());
        dummy.position.lerpVectors(anchor, top, 0.5);
        dummy.scale.set(1, length, 1);
        dummy.updateMatrix();
        cables.setMatrixAt(i++, dummy.matrix);
        const point = anchor.addScaledVector(delta, 1.15);
        round(tower, steel, point.x, point.y, point.z, 0.36, 0.56, 2.5, 8).quaternion.copy(dummy.quaternion);
      }
    }
    for (const y of [61, 112, 146]) {
      box(tower, stone, 0, y, 0, span * 2, 4, 4.4);
      for (const face of [-1, 1]) {
        box(tower, steel, 0, y, face * 2.2, span * 2 - 4, 2.1, 0.26);
        box(tower, warm, 0, y - 0.88, face * 2.36, span * 2 - 4.5, 0.26, 0.31);
      }
      for (const side of [-1, 1]) {
        box(tower, stone, side * (span - 5), y - 4.2, 0, 2.7, 10, 3.7).rotation.z = side * 0.78;
      }
    }
    tower.add(cables);
    mount(group, tower);
  }
}

interface BridgeDistrictSpec {
  id: number;
  quota: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  coreX: number;
  coreZ: number;
  rx: number;
  rz: number;
  stepX: number;
  stepZ: number;
  baseW: [number, number];
  heightRange: [number, number];
  landmarks: number;
  landmarkH: [number, number];
  /** Bay-facing edge used to taper front-row towers lower for a stepped waterfront skyline. */
  frontAxis: 'minX' | 'minZ' | 'maxX';
}

const BRIDGE_DISTRICTS: readonly BridgeDistrictSpec[] = [
  // 1. Northeast / Right-Front Main Financial CBD Peninsula (52 towers, 2 supertall landmarks framed in bridge right-third)
  {
    id: 0,
    quota: 52,
    minX: 780,
    maxX: 1580,
    minZ: -1620,
    maxZ: -580,
    coreX: 1160,
    coreZ: -1160,
    rx: 390,
    rz: 480,
    stepX: 96,
    stepZ: 96,
    baseW: [38, 72],
    heightRange: [44, 218],
    landmarks: 2,
    landmarkH: [262, 290],
    frontAxis: 'minX',
  },
  // 2A. East Bayfront Commercial District (22 towers, 1 secondary landmark)
  {
    id: 1,
    quota: 22,
    minX: 1360,
    maxX: 1880,
    minZ: -160,
    maxZ: 640,
    coreX: 1600,
    coreZ: 220,
    rx: 280,
    rz: 380,
    stepX: 98,
    stepZ: 98,
    baseW: [36, 64],
    heightRange: [42, 168],
    landmarks: 1,
    landmarkH: [204, 224],
    frontAxis: 'minX',
  },
  // 2B. South Bayfront Marina Terrace (14 towers, mid-rise waterfront crescent)
  {
    id: 2,
    quota: 14,
    minX: 540,
    maxX: 1320,
    minZ: 880,
    maxZ: 1260,
    coreX: 940,
    coreZ: 1060,
    rx: 360,
    rz: 200,
    stepX: 98,
    stepZ: 96,
    baseW: [36, 60],
    heightRange: [38, 138],
    landmarks: 0,
    landmarkH: [0, 0],
    frontAxis: 'minZ',
  },
  // 3. Far Southwest Low-Density Harbor Wharf (22 towers, leaves NW left-front sunset vista 100% open!)
  {
    id: 3,
    quota: 22,
    minX: -1240,
    maxX: -560,
    minZ: 240,
    maxZ: 1020,
    coreX: -880,
    coreZ: 620,
    rx: 340,
    rz: 380,
    stepX: 102,
    stepZ: 102,
    baseW: [34, 56],
    heightRange: [30, 96],
    landmarks: 0,
    landmarkH: [0, 0],
    frontAxis: 'maxX',
  },
];

function pushColoredBox(
  list: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: THREE.Color
): void {
  const raw = new THREE.BoxGeometry(w, h, d);
  raw.translate(x, y, z);
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  list.push(geo);
}

/**
 * Unify each waterfront CBD cluster's individual building quays into a continuous reclaimed
 * coastal seawall & illuminated waterfront promenade (only 2 static merged draw calls total).
 */
function buildBaySeawalls(
  bounds: ReadonlyMap<number, { minX: number; maxX: number; minZ: number; maxZ: number }>,
  waterY: number,
  aerial: AerialPerspectiveConfig,
  group: THREE.Group,
  resources: WorldResources
): void {
  const solidParts: THREE.BufferGeometry[] = [];
  const lightParts: THREE.BufferGeometry[] = [];

  const wallCol = new THREE.Color(0x3a4658);
  const terraceCol = new THREE.Color(0x465366);
  const copingCol = new THREE.Color(0x748296);
  const parapetCol = new THREE.Color(0x2b3544);
  const warmPromenade = scaleColorToLuminance(0xffc980, 0.85);

  // Lower the slab with the apron so the apron stays visible at +6.81 m, 19 cm below the quays.
  const deckTop = waterY + 6.78;
  const wallBot = waterY - 12.0;
  const slabH = deckTop - wallBot;
  const slabY = wallBot + slabH * 0.5;
  const margin = 16;

  for (const [id, b] of bounds.entries()) {
    const minX = b.minX - margin;
    const maxX = b.maxX + margin;
    const minZ = b.minZ - margin;
    const maxZ = b.maxZ + margin;
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    // 1. Main reclaimed coastal seawall mass descending below waterline
    pushColoredBox(solidParts, w, slabH, d, cx, slabY, cz, wallCol);
    // Subtle inner terrace apron for visual depth at sea level
    pushColoredBox(solidParts, Math.max(8, w - 7), 0.34, Math.max(8, d - 7), cx, deckTop - 0.14, cz, terraceCol);

    // 2. Chamfered concrete seawall coping rim + harbor parapet around all 4 waterfront edges
    const rimW = 3.2;
    const copingY = deckTop + 0.18;
    const railY = deckTop + 1.05;
    // West / East edges
    for (const sx of [-1, 1]) {
      const ex = sx < 0 ? minX + rimW * 0.5 : maxX - rimW * 0.5;
      pushColoredBox(solidParts, rimW, 0.44, d + 0.4, ex, copingY, cz, copingCol);
      pushColoredBox(solidParts, 0.65, 1.05, d, sx < 0 ? minX + 0.55 : maxX - 0.55, railY, cz, parapetCol);
    }
    // North / South edges
    for (const sz of [-1, 1]) {
      const ez = sz < 0 ? minZ + rimW * 0.5 : maxZ - rimW * 0.5;
      pushColoredBox(solidParts, w + 0.4, 0.44, rimW, cx, copingY, ez, copingCol);
      pushColoredBox(solidParts, w, 1.05, 0.65, cx, railY, sz < 0 ? minZ + 0.55 : maxZ - 0.55, parapetCol);
    }

    // 3. Steady warm golden waterfront promenade lamps along the bay-facing coastline(s)
    const addPromenadeLine = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const count = Math.max(4, Math.floor(len / 36));
      for (let k = 0; k < count; k++) {
        const u = (k + 0.5) / count;
        const lx = x0 + (x1 - x0) * u;
        const lz = z0 + (z1 - z0) * u;
        pushColoredBox(solidParts, 0.52, 7.2, 0.52, lx, deckTop + 3.6, lz, parapetCol);
        pushColoredBox(lightParts, 2.8, 1.35, 2.8, lx, deckTop + 7.35, lz, warmPromenade);
      }
    };

    if (id === 0 || id === 1) {
      // West-facing bayfront overlooking bridge & east causeway
      addPromenadeLine(minX + 2.4, minZ + 12, minX + 2.4, maxZ - 12);
      if (id === 0) addPromenadeLine(minX + 12, maxZ - 2.4, maxX - 12, maxZ - 2.4);
    } else if (id === 2) {
      // North-facing bayfront overlooking southern 32° U-turn
      addPromenadeLine(minX + 12, minZ + 2.4, maxX - 12, minZ + 2.4);
    } else if (id === 3) {
      // East-facing harbor wharf overlooking return straight
      addPromenadeLine(maxX - 2.4, minZ + 12, maxX - 2.4, maxZ - 12);
    }
  }

  if (solidParts.length > 0) {
    const seawallGeo = mergeGeometries(solidParts, false);
    for (const g of solidParts) g.dispose();
    const seawallMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.08,
    });
    applyAerialPerspective(seawallMat, aerial, undefined, 'bay_seawall_v1');
    const seawallMesh = new THREE.Mesh(seawallGeo, seawallMat);
    seawallMesh.name = 'bay_seawall';
    group.add(seawallMesh);
    resources.push(seawallGeo, seawallMat);
  }

  if (lightParts.length > 0) {
    const lightsGeo = mergeGeometries(lightParts, false);
    for (const g of lightParts) g.dispose();
    const lightsMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    applyAerialPerspective(lightsMat, aerial, undefined, 'bay_seawall_lights_v1');
    const lightsMesh = new THREE.Mesh(lightsGeo, lightsMat);
    lightsMesh.name = 'bay_seawall_lights';
    group.add(lightsMesh);
    resources.push(lightsGeo, lightsMat);
  }
}

export function harbor(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  rand: () => number, waterY: number, height: TwilightSurface['height'], land?: TwilightSurface) {
  const target = land ? 145 : 110;
  const aerial = land?.aerial ?? twilightAir(spline);
  const scale = land ? 1.05 : 1.46;
  const quays = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new CityGroundMaterial(aerial, scale, 0xffb569, land ? 'city' : 'bridge'),
    target
  );
  quays.name = 'harbor_quays';
  const towers: CitySite[] = [];
  const setback = roadSetback(spline);
  const sites = land?.reserved ?? [];
  const m = new THREE.Matrix4();

  if (land) {
    // Finish the original rejection sampling before moving any parcel. The forest shares this RNG.
    const layout: { x: number; y: number; z: number; w: number; d: number; radius: number; u: number }[] = [];
    const occupied = sites.slice();
    const flat = (x: number, y: number, z: number, w: number, d: number) => {
      if (y <= waterY + 1) return false;
      for (const a of [-0.5, 0, 0.5]) for (const b of [-0.5, 0, 0.5]) {
        if (Math.abs(height(x + w * a, z + d * b) - y) > 0.01) return false;
      }
      return true;
    };
    for (let k = 0; k < 4500 && layout.length < target; k++) {
      // Preserve the legacy angle and radius draws, even for rejected candidates.
      void rand(); void rand();
      const x = 147 + rand() * 592;
      const z = -390 + rand() * 830;
      const w = 21 + rand() * 24;
      const d = w * (0.7 + rand() * 0.5), r = 0.53 * Math.hypot(w, d);
      if (!setback(x, z, r + 14) ||
        occupied.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.radius) ** 2)) continue;
      const y = height(x, z);
      if (!flat(x, y, z, w, d)) continue;
      const plot = { x, y, z, w, d, radius: r, u: rand() };
      occupied.push(plot);
      layout.push(plot);
    }

    // Accepted indices, in order from the original layout. Keep a 52 m view to the volcano.
    const moves: Partial<Record<number, [number, number]>> = {
      16: [299, -30], 25: [675, -214], 30: [155, -86], 33: [395, -54], 42: [595, -102],
      44: [251, -6], 61: [475, -62], 84: [179, 2], 85: [427, -150], 87: [739, -70],
      103: [507, -166], 104: [579, -190], 106: [211, -6], 123: [243, -102], 140: [691, -278],
    };
    const sightDistance = (x: number, z: number) => Math.abs(z + 0.244 * x) / Math.hypot(1, 0.244);
    const adjusted = layout.map((plot, i) => {
      const destination = moves[i];
      if (!destination || sightDistance(plot.x, plot.z) >= 26 + plot.radius) return plot;
      const [x, z] = destination, w = 22, d = 18;
      return { x, y: height(x, z), z, w, d, radius: 0.53 * Math.hypot(w, d), u: plot.u };
    });
    // Validate all destinations together, including the outer quay and a metre between circles.
    // Publish only one complete layout so a failed move cannot leave a stale reservation.
    const safe = adjusted.every((plot, i) => {
      const { x, y, z, w, d, radius: r } = plot;
      if (sightDistance(x, z) < 26 + r) return false;
      if (plot === layout[i]) return true;
      const overlaps = (o: typeof sites[number]) =>
        o !== plot && (o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.radius + 1) ** 2;
      return setback(x, z, r + 14) && flat(x, y, z, w, d) && flat(x, y, z, w * scale, d * scale) &&
        !sites.some(overlaps) && !adjusted.some(overlaps);
    });
    for (const { x, y, z, w, d, radius, u } of safe ? adjusted : layout) {
      const h = x < 270 ? 15 + 10 * u                       // West coast apartments
        : z < -205 ? 20 + 12 * u                           // North shore hotels
        : z >= 220 ? 18 + 12 * u                           // South marina
        : Math.hypot((x - 540) / 105, (z - 95) / 90) <= 1
          ? 48 + 20 * u : 26 + 16 * u;                     // Central hotels / inland resort
      sites.push({ x, z, radius });
      quays.setMatrixAt(towers.length, m.makeScale(w * scale, 1, d * scale).setPosition(x, y + 0.5, z));
      towers.push({ x, y: y + 1, z, width: w, depth: d, height: h, antenna: false });
    }
  } else {
    // Bridge Stage B: 3 stepped waterfront CBD clusters + continuous reclaimed seawall,
    // leaving the northwest / left-front golden sunset ocean vista 100% open.
    const districtBounds = new Map<number, { minX: number; maxX: number; minZ: number; maxZ: number }>();

    type BridgeTower = {
      districtId: number; x: number; z: number; w: number; d: number; r: number;
      h: number; financial: boolean; antenna: boolean;
    };
    const layout: BridgeTower[] = [];
    const recordTower = ({ districtId, x, z, w, d, r, h, financial, antenna }: BridgeTower) => {
      const y = height(x, z);
      sites.push({ x, z, radius: r });
      const qw = w * scale;
      const qd = d * scale;
      quays.setMatrixAt(towers.length, m.makeScale(qw, 13, qd).setPosition(x, y + 0.5, z));
      towers.push({
        x, y: y + 7, z, width: w, depth: d, height: 1.21 * h - 7,
        financial, antenna,
      });
      const prev = districtBounds.get(districtId);
      const minX = x - qw * 0.5, maxX = x + qw * 0.5;
      const minZ = z - qd * 0.5, maxZ = z + qd * 0.5;
      if (!prev) {
        districtBounds.set(districtId, { minX, maxX, minZ, maxZ });
      } else {
        prev.minX = Math.min(prev.minX, minX);
        prev.maxX = Math.max(prev.maxX, maxX);
        prev.minZ = Math.min(prev.minZ, minZ);
        prev.maxZ = Math.max(prev.maxZ, maxZ);
      }
    };

    const clearParcel = (x: number, z: number, r: number, parcels: BridgeTower[], self?: BridgeTower) =>
      !(x < -120 && z < 180) && setback(x, z, r + 460) &&
      !parcels.some(o => o !== self && (o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.r) ** 2);

    const tryPlaceCandidate = (
      spec: BridgeDistrictSpec, x: number, z: number, isLandmark: boolean
    ): boolean => {
      const [wMin, wMax] = spec.baseW;
      const w = isLandmark
        ? wMax * (0.86 + rand() * 0.14)
        : wMin + rand() * (wMax - wMin);
      const d = w * (isLandmark ? (0.84 + rand() * 0.22) : (0.72 + rand() * 0.44));
      const r = 0.53 * Math.hypot(w, d);
      if (!clearParcel(x, z, r, layout)) return false;
      const y = height(x, z);
      for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
        if (Math.abs(height(x + w * u, z + d * v) - y) > 0.01) return false;
      }

      // Compute stepped skyline height envelope: lower along bayfront & outer flanks, peaking at CBD core
      const rad = Math.hypot((x - spec.coreX) / spec.rx, (z - spec.coreZ) / spec.rz);
      const coreFactor = Math.exp(-rad * rad * 1.15);
      let frontFrac = 1.0;
      if (spec.frontAxis === 'minX') {
        frontFrac = THREE.MathUtils.smoothstep(x, spec.minX - 20, spec.minX + 260);
      } else if (spec.frontAxis === 'minZ') {
        frontFrac = THREE.MathUtils.smoothstep(z, spec.minZ - 20, spec.minZ + 180);
      } else {
        frontFrac = THREE.MathUtils.smoothstep(spec.maxX - x, -20, 240);
      }
      const envelope = THREE.MathUtils.clamp(coreFactor * (0.48 + 0.52 * frontFrac), 0, 1);

      let h: number;
      if (isLandmark) {
        h = spec.landmarkH[0] + rand() * (spec.landmarkH[1] - spec.landmarkH[0]);
      } else {
        const [hMin, hMax] = spec.heightRange;
        const spread = (hMax - hMin) * (0.18 + 0.82 * envelope);
        h = hMin + spread * (0.62 + 0.38 * rand());
      }
      const financial = isLandmark || (spec.id === 0 && coreFactor > 0.65 && rand() < 0.45);
      const antenna = isLandmark || (spec.id < 2 && h > 168);
      layout.push({ districtId: spec.id, x, z, w, d, r, h, financial, antenna });
      return true;
    };

    for (const spec of BRIDGE_DISTRICTS) {
      let placed = 0;
      let landmarksLeft = spec.landmarks;
      // Structured waterfront grid candidates sorted by proximity to district core (for clean silhouette peak)
      const candidates: { x: number; z: number; score: number }[] = [];
      for (let gx = spec.minX; gx <= spec.maxX; gx += spec.stepX) {
        for (let gz = spec.minZ; gz <= spec.maxZ; gz += spec.stepZ) {
          const jx = gx + (rand() - 0.5) * 20;
          const jz = gz + (rand() - 0.5) * 20;
          const rad = Math.hypot((jx - spec.coreX) / spec.rx, (jz - spec.coreZ) / spec.rz);
          // Organic elliptical peninsula footprint with gentle shoreline undulation
          if (rad > 1.18 + (rand() - 0.5) * 0.22) continue;
          candidates.push({ x: jx, z: jz, score: rad + rand() * 0.24 });
        }
      }
      candidates.sort((a, b) => a.score - b.score);

      for (const c of candidates) {
        if (placed >= spec.quota || layout.length >= target) break;
        const wantLandmark = landmarksLeft > 0 && c.score < 0.42;
        if (tryPlaceCandidate(spec, c.x, c.z, wantLandmark)) {
          placed++;
          if (wantLandmark) landmarksLeft--;
        }
      }

      // Deterministic local fill within the same district sector if grid spacing left any quota unfilled
      for (let tries = 0; tries < 900 && placed < spec.quota && layout.length < target; tries++) {
        const x = spec.minX - 60 + rand() * (spec.maxX - spec.minX + 120);
        const z = spec.minZ - 60 + rand() * (spec.maxZ - spec.minZ + 120);
        if (tryPlaceCandidate(spec, x, z, landmarksLeft > 0)) {
          placed++;
          if (landmarksLeft > 0) landmarksLeft--;
        }
      }
    }

    // Finish seeded placement first. Check all moves together so neighbors can vacate their old parcels.
    const adjusted = layout.map(tower => {
      let { x, z } = tower;
      if (tower.districtId === 0 && x < 1000 && z < -1300) x -= Math.min(180, (-1300 - z) * 0.8);
      if (tower.districtId === 2) z -= 140;
      return { ...tower, x, z };
    });
    const safe = adjusted.every(t => clearParcel(t.x, t.z, t.r, adjusted, t));
    for (const tower of safe ? adjusted : layout) recordTower(tower);
    buildBaySeawalls(districtBounds, waterY, aerial, group, resources);
  }
  quays.count = towers.length;
  const skyline = buildCitySkyline({ profile: 'bay-harbor', name: 'harbor', sites: towers, aerial,
    entryMobile: getHardwareCapabilities().entryMobile });
  const seen = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  for (const mesh of [quays, ...skyline]) {
    seen.add(mesh.geometry);
    seen.add(mesh.material as THREE.Material);
    group.add(mesh);
  }
  for (const r of seen) resources.push(r);
  return sites;
}

export function lighthouse(group: THREE.Group, resources: WorldResources, land: TwilightSurface,
  beacons: THREE.Object3D[]) {
  const { finish, glow, part, round, mount } = workshop(resources);
  const white = finish(0xf1ebd6), red = finish(0xc63020), iron = finish(0x233240, 0.58);
  const lens = glow(0xffce74, 4.2), glass = finish(0xbfeaff, 0.15, 0.12);
  glass.transparent = true;
  glass.opacity = 0.33;
  glass.depthWrite = false;
  const g = new THREE.Group(), { x, z } = land.light;
  g.name = 'headland_lighthouse';
  g.position.set(x, land.height(x, z), z);
  land.reserved.push({ x, z, radius: 16 });
  round(g, iron, 0, 1.1, 0, 8, 9, 2.2, 32);
  for (let i = 0; i < 4; i++) {
    const masonry = new THREE.CylinderGeometry(6.15 - i * 0.85, 7 - i * 0.85, 15, 64);
    const p = masonry.getAttribute('position');
    for (let j = 0; j < p.count; j++) {
      const s = 1 + 0.014 * Math.cos(32 * Math.atan2(p.getX(j), p.getZ(j)));
      p.setXYZ(j, p.getX(j) * s, p.getY(j), p.getZ(j) * s);
    }
    masonry.computeVertexNormals();
    part(g, i % 2 ? red : white, masonry, 0, 9.7 + i * 15, 0);
  }
  round(g, iron, 0, 63, 0, 5.4, 4.25, 1.7, 24);
  round(g, glass, 0, 66.7, 0, 3.2, 3.2, 5.9, 24);
  round(g, lens, 0, 66.7, 0, 1.9, 1.9, 3.6, 16);
  for (let i = 0; i < 24; i++) {
    const a = Math.PI * i / 12;
    round(g, iron, 5.1 * Math.sin(a), 64.6, 5.1 * Math.cos(a), 0.07, 0.07, 1.7, 6);
    if (i % 3 === 0) round(g, iron, 3.2 * Math.sin(a), 66.7, 3.2 * Math.cos(a), 0.13, 0.13, 6, 6);
  }
  part(g, iron, new THREE.TorusGeometry(5.1, 0.09, 5, 24).rotateX(Math.PI / 2), 0, 65.4, 0);
  round(g, red, 0, 71.8, 0, 0.38, 4.4, 4.6, 24);
  const pivot = new THREE.Group();
  pivot.position.y = 66.7;
  const beam = new THREE.MeshBasicMaterial({ color: 0xffc47a, transparent: true, opacity: 0.14,
    depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true });
  const shaft = new THREE.CylinderGeometry(1, 17, 218, 24, 6, true);
  const colors = new Float32Array(shaft.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors.fill((0.5 + shaft.attributes.position.getY(i / 3) / 218) ** 2, i, i + 3);
  }
  shaft.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  shaft.translate(0, -109, 0).rotateX(Math.PI / 2);
  resources.push(beam, shaft);
  const beamA = new THREE.Mesh(shaft, beam), beamB = beamA.clone();
  beamB.rotation.y = Math.PI;
  pivot.add(beamA, beamB);
  beacons.push(pivot);
  g.add(pivot);
  mount(group, g);
}

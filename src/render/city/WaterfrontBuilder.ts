import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TrackSpline } from '../../track/TrackSpline';
import { scaleColorToLuminance } from '../lighting/PhotometryShader';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';
import type { WaterfrontEdge } from './CityStreetLayout';

export interface WaterfrontOptions {
  spline: TrackSpline;
  edges: readonly WaterfrontEdge[];
  waterY: number;
  aerial: AerialPerspectiveConfig;
  industrialCranes?: boolean;
  name?: string;
}

export interface WaterfrontResult {
  seawall: THREE.Mesh;
  lights: THREE.Mesh | null;
  craneCount: number;
  edgeCount: number;
}

const _up = new THREE.Vector3(0, 1, 0);
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();

function pushTintedBox(
  list: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  color: THREE.Color
): void {
  const raw = new THREE.BoxGeometry(w, h, d);
  _quat.setFromAxisAngle(_up, yaw);
  _pos.set(x, y, z);
  _scale.set(1, 1, 1);
  _mat.compose(_pos, _quat, _scale);
  raw.applyMatrix4(_mat);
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
 * Build continuous concrete seawalls, chamfered coping, bollards, harbor railings,
 * steady waterfront promenade lamps, and optional Tokyo Bayshore industrial port gantry cranes.
 * Runs along actual exposed parcel-to-water boundaries so no building or deck floats above water.
 */
export function buildWaterfront(
  opts: WaterfrontOptions,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): WaterfrontResult | null {
  const { spline, edges, waterY, aerial, industrialCranes = false } = opts;
  if (edges.length === 0) return null;

  const solidParts: THREE.BufferGeometry[] = [];
  const lightParts: THREE.BufferGeometry[] = [];

  const concreteCol = new THREE.Color(0x4a5568);
  const copingCol = new THREE.Color(0x6c7a8e);
  const bollardCol = new THREE.Color(0x283240);
  const craneRed = new THREE.Color(0x9e3d35);
  const craneWhite = new THREE.Color(0xcbd5e1);

  // Calibrated steady harbor lamps & crane aviation beacons (zero flicker, PhotometrySpec-capped)
  const warmLamp = scaleColorToLuminance(0xffc980, 0.88);
  const safetyRed = scaleColorToLuminance(0xff3020, 1.05);

  const craneSites: { x: number; z: number }[] = [];

  for (let idx = 0; idx < edges.length; idx++) {
    const e = edges[idx];
    const yaw = Math.atan2(e.nx, e.nz);
    const tx = Math.cos(yaw);
    const tz = -Math.sin(yaw);

    // 1. Continuous concrete seawall descending cleanly below water surface
    const wallTop = e.topY + 0.35;
    const wallBot = waterY - 1.6;
    const wallH = Math.max(2.2, wallTop - wallBot);
    const wallY = wallBot + wallH * 0.5;
    pushTintedBox(
      solidParts,
      e.length + 0.4,
      wallH,
      2.2,
      e.x - e.nx * 0.7,
      wallY,
      e.z - e.nz * 0.7,
      yaw,
      concreteCol
    );

    // Chamfered concrete coping & quay lip along top of seawall
    pushTintedBox(
      solidParts,
      e.length + 0.5,
      0.45,
      2.7,
      e.x - e.nx * 0.55,
      wallTop + 0.15,
      e.z - e.nz * 0.55,
      yaw,
      copingCol
    );

    // Protective harbor railing bar + cast bollards every 18m
    pushTintedBox(
      solidParts,
      e.length,
      0.12,
      0.14,
      e.x - e.nx * 0.15,
      wallTop + 1.12,
      e.z - e.nz * 0.15,
      yaw,
      copingCol
    );

    const postCount = Math.max(2, Math.round(e.length / 18));
    for (let k = 0; k < postCount; k++) {
      const along = ((k + 0.5) / postCount - 0.5) * (e.length - 4);
      const px = e.x - e.nx * 0.45 + tx * along;
      const pz = e.z - e.nz * 0.45 + tz * along;
      // Bollard + railing post
      pushTintedBox(solidParts, 0.48, 0.82, 0.48, px, wallTop + 0.52, pz, yaw, bollardCol);

      // Steady warm promenade lamp post every second station
      if (k % 2 === 0) {
        const lx = e.x - e.nx * 1.45 + tx * along;
        const lz = e.z - e.nz * 1.45 + tz * along;
        pushTintedBox(solidParts, 0.24, 6.4, 0.24, lx, wallTop + 3.2, lz, yaw, bollardCol);
        pushTintedBox(lightParts, 0.72, 0.28, 0.72, lx + e.nx * 0.35, wallTop + 6.45, lz + e.nz * 0.35, yaw, warmLamp);
      }
    }

    // 2. Place 3 iconic Tokyo Bayshore industrial port gantry cranes along open eastern waterfront
    if (
      industrialCranes &&
      craneSites.length < 3 &&
      e.nx > 0.5 &&
      Math.abs(e.z) >= 120 &&
      !craneSites.some((c) => Math.hypot(c.x - e.x, c.z - e.z) < 170)
    ) {
      const cx = e.x - e.nx * 9.5;
      const cz = e.z - e.nz * 9.5;
      // Strictly avoid the elevated highway deck & sightline corridor
      const near = spline.getNearestRoadInfo(cx, cz, spline.halfWidth + 32);
      if (!near) {
        craneSites.push({ x: cx, z: cz });
        const base = e.topY;
        // 4 portal legs spanning rail track
        for (const lx of [-6.5, 6.5]) {
          for (const lz of [-5.5, 5.5]) {
            const wx = cx + tx * lx + e.nx * lz;
            const wz = cz + tz * lx + e.nz * lz;
            pushTintedBox(solidParts, 1.35, 34, 1.35, wx, base + 17, wz, yaw, craneRed);
          }
        }
        // Horizontal portal girder & machinery house
        pushTintedBox(solidParts, 15.5, 2.4, 13.5, cx, base + 24, cz, yaw, craneWhite);
        pushTintedBox(solidParts, 9.0, 4.6, 11.5, cx - e.nx * 1.5, base + 35.5, cz - e.nz * 1.5, yaw, craneWhite);
        // Cantilevered container crane boom projecting out over Tokyo Bay water
        pushTintedBox(solidParts, 3.6, 2.6, 46, cx + e.nx * 13.5, base + 32.5, cz + e.nz * 13.5, yaw, craneRed);
        // High A-frame apex & stay beams
        pushTintedBox(solidParts, 13.5, 2.0, 2.2, cx - e.nx * 1.0, base + 46, cz - e.nz * 1.0, yaw, craneRed);
        for (const sx of [-5.8, 5.8]) {
          pushTintedBox(solidParts, 1.1, 14, 1.1, cx + tx * sx - e.nx * 1.0, base + 40, cz + tz * sx - e.nz * 1.0, yaw, craneWhite);
        }
        // Restrained boom tip & apex aviation beacons + warm work light under portal
        pushTintedBox(lightParts, 1.1, 1.1, 1.1, cx + e.nx * 36.2, base + 34.4, cz + e.nz * 36.2, yaw, safetyRed);
        pushTintedBox(lightParts, 1.2, 1.2, 1.2, cx - e.nx * 1.0, base + 47.6, cz - e.nz * 1.0, yaw, safetyRed);
        pushTintedBox(lightParts, 4.5, 0.4, 2.5, cx + e.nx * 6.0, base + 22.6, cz + e.nz * 6.0, yaw, warmLamp);
      }
    }
  }

  const seawallGeo = mergeGeometries(solidParts, false);
  for (const g of solidParts) g.dispose();
  if (!seawallGeo) return null;

  const seawallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.14,
  });
  applyAerialPerspective(seawallMat, aerial, undefined, 'waterfront_seawall_v1');

  const seawall = new THREE.Mesh(seawallGeo, seawallMat);
  seawall.name = (opts.name ?? 'urban') + '_seawall';
  seawall.renderOrder = 2;
  group.add(seawall);
  resources.push(seawallGeo, seawallMat);

  let lights: THREE.Mesh | null = null;
  if (lightParts.length > 0) {
    const lightGeo = mergeGeometries(lightParts, false);
    for (const g of lightParts) g.dispose();
    if (lightGeo) {
      const lightMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
      });
      applyAerialPerspective(lightMat, aerial, undefined, 'waterfront_lights_v1');
      lights = new THREE.Mesh(lightGeo, lightMat);
      lights.name = (opts.name ?? 'urban') + '_seawall_lights';
      lights.renderOrder = 2;
      group.add(lights);
      resources.push(lightGeo, lightMat);
    }
  }

  return { seawall, lights, craneCount: craneSites.length, edgeCount: edges.length };
}

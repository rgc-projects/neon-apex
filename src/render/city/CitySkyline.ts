import * as THREE from 'three';
import { createSeededRandom } from '../../utils/math';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';
import { createTowerSilhouetteGeometry, type TowerSilhouette } from './CityTowerGeometry';
import { CurtainWallMaterial, type WindowPalette } from './CurtainWallMaterial';

export type CityProfile = 'bay-harbor' | 'neo-tokyo' | 'monaco-harbor' | 'sub-zero-industrial'
  | 'aurora-village' | 'coaster-harbor';

export interface CitySite {
  /** Center of the supported footprint, on the finished deck. */
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  /** Architectural height excluding roof plant and antenna. */
  height: number;
  /** Rotate all tiers and their local offsets together about the podium. */
  yaw?: number;
  financial?: boolean;
  antenna?: boolean;
}

interface CityPalette extends WindowPalette {
  accent: number;
}

enum Style { Financial, Twins, Residential, Office, Hotel }
export const enum CityRole { Podium, Shaft, Crown }

interface Profile extends CityPalette {
  styles: Style[];
  occupancy: number;
}

const { Financial, Twins, Residential, Office, Hotel } = Style;
const profiles: Record<CityProfile, Profile> = {
  'bay-harbor': {
    glass: 0x45596e, warm: 0xffc887, cool: 0x9acaff, accent: 0x93ddff,
    styles: [Financial, Twins, Residential, Office, Hotel], occupancy: 0.34,
  },
  'neo-tokyo': {
    glass: 0x101b30, warm: 0xffbe69, cool: 0xb8ddff, accent: 0x34e5ff,
    styles: [Financial, Twins, Office, Hotel, Twins], occupancy: 0.30,
  },
  'monaco-harbor': {
    glass: 0xe5c49b, warm: 0xffbc6d, cool: 0xffe7c2, accent: 0x43efbe,
    styles: [Residential, Hotel, Hotel, Residential], occupancy: 0.39,
  },
  'sub-zero-industrial': {
    glass: 0x243449, warm: 0xffac55, cool: 0x97e3ff, accent: 0xff7026,
    styles: [Office, Twins, Office, Financial], occupancy: 0.25,
  },
  'aurora-village': {
    glass: 0xb35432, warm: 0xffab42, cool: 0xffda84, accent: 0xffb44b,
    styles: [Residential, Hotel, Residential], occupancy: 0.76,
  },
  'coaster-harbor': {
    glass: 0x514c70, warm: 0xffaf82, cool: 0x98baff, accent: 0x12ebff,
    styles: [Twins, Residential, Hotel, Financial], occupancy: 0.40,
  },
};

export interface CitySkylineOptions {
  profile: CityProfile;
  sites: readonly CitySite[];
  aerial: AerialPerspectiveConfig;
  entryMobile: boolean;
  palette?: Partial<CityPalette>;
  name?: string;
}

interface GlassBucket {
  matrices: THREE.Matrix4[];
  dimensions: number[];
  bases: number[];
  attributes: number[];
}

function emptyBucket(): GlassBucket {
  return { matrices: [], dimensions: [], bases: [], attributes: [] };
}

/**
 * Instanced city skyline with 6 architectural silhouette families (stepped box, chamfer/octagonal,
 * cylindrical glass, slanted-crown, structural diagrid, and twin/asymmetric towers) sharing one
 * CurtainWallMaterial for zero extra shader compilations.
 * Returns [glass_box, roofs, lights, ...extraSilhouetteGlassBatches].
 */
export function buildCitySkyline(opts: CitySkylineOptions): THREE.InstancedMesh[] {
  const village = opts.profile === 'aurora-village';
  const harbor = opts.profile === 'coaster-harbor';
  const richSilhouettes = opts.profile === 'neo-tokyo' || opts.profile === 'bay-harbor' || opts.profile === 'coaster-harbor';
  const profile = { ...profiles[opts.profile], ...opts.palette };

  const buckets: Record<TowerSilhouette, GlassBucket> = {
    box: emptyBucket(),
    chamfer: emptyBucket(),
    cylinder: emptyBucket(),
    slanted: emptyBucket(),
    diagrid: emptyBucket(),
  };
  const roofs: THREE.Matrix4[] = [];
  const lights: THREE.Matrix4[] = [];
  const colors: THREE.Color[] = [];

  for (const site of opts.sites) {
    const { x, y, z, width: w, depth: d, height: h } = site;
    // Independent of track RNG and traversal order, including reverse routes.
    const random = createSeededRandom(Math.imul(Math.round(x * 100), 73856093) ^
      Math.imul(Math.round(z * 100), 19349663));
    const seed = random();
    const shapeRoll = random();
    const style = site.financial ? Financial : profile.styles[Math.floor(random() * profile.styles.length)];
    const occupancy = profile.occupancy + (random() - 0.5) * (village ? 0.34 : 0.07);
    const transform = new THREE.Matrix4().makeRotationY(site.yaw ?? 0).setPosition(x, y, z);
    const podium = Math.min(h * 0.2, 8 + random() * 6);
    const accent = harbor ? (seed < 0.52 ? 0xff238e : profile.accent)
      : style === Hotel || (opts.profile === 'neo-tokyo' && style === Office)
      ? profile.warm : profile.accent;

    function box(batch: THREE.Matrix4[], base: number, height: number, width: number,
      depth: number, dx = 0, dz = 0) {
      batch.push(new THREE.Matrix4().makeScale(w * width, height, d * depth)
        .setPosition(w * dx, base + height / 2, d * dz).premultiply(transform));
    }
    function wall(role: CityRole, base: number, top: number, width: number,
      depth: number, dx = 0, dz = 0, silhouette: TowerSilhouette = 'box') {
      const b = buckets[silhouette];
      box(b.matrices, base, top - base, width, depth, dx, dz);
      b.dimensions.push(width * w, top - base, depth * d);
      b.bases.push(base);
      b.attributes.push(style, seed, occupancy, role);
    }
    function roof(top: number, width: number, depth: number, dx = 0, dz = 0, skipCrownPlant = false) {
      const strip = harbor ? 1.35 : style === Hotel ? 1.15 : 0.52;
      if (!skipCrownPlant) {
        box(lights, top, strip, width, depth, dx, dz);
        colors.push(new THREE.Color(accent).multiplyScalar(harbor ? 2.85 : style === Hotel ? 1.85 : 0.92));
        box(roofs, top + strip, 0.78, width, depth, dx, dz);
        box(roofs, top + strip + 0.78, 4.22 - strip, width * 0.57, depth * 0.55, dx, dz);
      }
      if (top === h && (site.antenna ?? h > 180)) {
        box(roofs, top + (skipCrownPlant ? 0 : 5), 21, 0.7 / w, 0.7 / d, dx, dz);
        box(lights, top + (skipCrownPlant ? 21 : 26), 1.45, 1.45 / w, 1.45 / d, dx, dz);
        colors.push(new THREE.Color(0xff3625).multiplyScalar(3.2));
      }
    }

    if (village) {
      wall(CityRole.Podium, 0, h, 1, 1);
      box(roofs, h, w * 0.32, 1.08, 1.08);
      for (const side of [-1, 1]) {
        box(lights, h - 0.36, 0.18, 0.76, 0.018, 0, 0.509 * side);
        colors.push(new THREE.Color(profile.accent).multiplyScalar(2.15));
      }
      continue;
    }

    // All podiums stay in primary box bucket so foundation audits and streetwall alignment remain exact
    wall(CityRole.Podium, 0, podium, 1, 1);

    if (opts.profile === 'sub-zero-industrial') {
      const gallery = (base: number, span: number) => {
        box(roofs, base, 1.6, span, span);
        box(lights, base + 1.6, 0.62, span, span);
        colors.push(new THREE.Color(seed < 0.38 ? profile.cool : profile.accent).multiplyScalar(1.55));
        return base + 2.22;
      };
      const waist = h * (style === Twins ? 0.38 : 0.53);
      wall(CityRole.Shaft, podium, waist, 0.84, 0.84);
      const upper = gallery(waist, 0.94);
      if (style === Office) {
        wall(CityRole.Shaft, upper, h * 0.82, 0.56, 0.56);
        wall(CityRole.Crown, h * 0.82, h, 0.68, 0.68);
        const top = gallery(h, 0.74);
        for (const side of [-1, 1]) box(roofs, top, 4, 0.22, 0.48, side * 0.16);
      } else {
        wall(CityRole.Shaft, upper, h * 0.66, 0.72, 0.66);
        const top = gallery(h * 0.66, 0.78);
        for (const side of [-1, 1]) {
          const dx = side * 0.19;
          const end = side < 0 ? h : h * (style === Twins ? 1 : 0.91);
          box(roofs, top, end - top, 0.13, 0.13, dx);
          box(lights, end, 1.3, 0.145, 0.145, dx);
          colors.push(new THREE.Color(0xff3922).multiplyScalar(2.8));
          box(roofs, end + 1.3, 2, 0.15, 0.15, dx);
        }
      }
      continue;
    }

    // Neo-Tokyo / modern metropolitan 6-family silhouette distribution:
    // 30% Stepped box | 22% Chamfered octagonal | 12% Cylindrical | 14% Slanted-crown | 12% Diagrid | 10% Twins
    if (richSilhouettes && h >= 34) {
      if (shapeRoll < 0.22) {
        // Chamfered / octagonal modern tower
        wall(CityRole.Shaft, podium, h * 0.76, 0.88, 0.88, 0, 0, 'chamfer');
        wall(CityRole.Crown, h * 0.76, h, 0.72, 0.72, 0, 0, 'chamfer');
        roof(h, 0.54, 0.54);
        continue;
      }
      if (shapeRoll < 0.34) {
        // Cylindrical glass skyscraper
        const cylW = Math.min(0.86, 0.86 * Math.min(w, d) / w);
        const cylD = Math.min(0.86, 0.86 * Math.min(w, d) / d);
        wall(CityRole.Shaft, podium, h * 0.82, cylW, cylD, 0, 0, 'cylinder');
        wall(CityRole.Crown, h * 0.82, h, cylW * 0.82, cylD * 0.82, 0, 0, 'cylinder');
        roof(h, cylW * 0.52, cylD * 0.52);
        continue;
      }
      if (shapeRoll < 0.48) {
        // Dramatic slanted-crown metropolitan tower
        wall(CityRole.Shaft, podium, h * 0.74, 0.88, 0.84, 0, 0, 'box');
        wall(CityRole.Crown, h * 0.74, h, 0.84, 0.78, 0, 0, 'slanted');
        if (site.antenna ?? h > 180) roof(h, 0.4, 0.4, 0, 0, true);
        continue;
      }
      if (shapeRoll < 0.60) {
        // Structural-ribbed / diagrid exoskeleton tower
        wall(CityRole.Shaft, podium, h * 0.72, 0.9, 0.9, 0, 0, 'diagrid');
        wall(CityRole.Crown, h * 0.72, h, 0.76, 0.76, 0, 0, 'diagrid');
        roof(h, 0.52, 0.52);
        continue;
      }
      if (shapeRoll < 0.70) {
        // Asymmetric twin towers
        wall(CityRole.Shaft, podium, h, 0.43, 0.78, -0.26, -0.09, 'box');
        wall(CityRole.Shaft, podium, h * 0.79, 0.4, 0.72, 0.27, 0.11, 'chamfer');
        roof(h, 0.43, 0.78, -0.26, -0.09);
        roof(h * 0.79, 0.34, 0.6, 0.27, 0.11);
        continue;
      }
    }

    // Classic stepped financial / office / hotel / residential box silhouettes
    switch (style) {
      case Financial:
        wall(CityRole.Shaft, podium, h * 0.67, 0.92, 0.94);
        wall(CityRole.Shaft, h * 0.67, h * 0.89, 0.76, 0.8);
        wall(CityRole.Crown, h * 0.89, h, 0.55, 0.59);
        roof(h, 0.55, 0.59);
        break;
      case Twins:
        wall(CityRole.Shaft, podium, h, 0.43, 0.78, -0.26, -0.09);
        wall(CityRole.Shaft, podium, h * 0.79, 0.4, 0.72, 0.27, 0.11);
        roof(h, 0.43, 0.78, -0.26, -0.09);
        roof(h * 0.79, 0.4, 0.72, 0.27, 0.11);
        break;
      case Residential:
        for (let i = 0; i < 4; i++) {
          const tier = (h - podium) / 4;
          wall(CityRole.Shaft, podium + i * tier, podium + (i + 1) * tier,
            0.94 - i * 0.15, 0.96 - i * 0.1, -0.07 * i, 0.045 * i);
        }
        roof(h, 0.49, 0.66, -0.21, 0.135);
        break;
      case Office:
        wall(CityRole.Shaft, podium, h * 0.83, 0.88, 0.85);
        wall(CityRole.Crown, h * 0.83, h, 0.79, 0.64);
        roof(h, 0.79, 0.64);
        break;
      case Hotel:
        wall(CityRole.Shaft, podium, h * 0.9, 0.84, 0.64);
        wall(CityRole.Crown, h * 0.9, h, 0.95, 0.78);
        roof(h, 0.95, 0.78);
        break;
    }
  }

  const theme = opts.profile === 'sub-zero-industrial' ? 'tunnel'
    : opts.profile === 'aurora-village' ? 'fjord'
    : opts.profile === 'coaster-harbor' ? 'coaster'
    : opts.profile === 'bay-harbor' ? 'bridge'
    : 'city';
  const facade = new CurtainWallMaterial(opts.aerial, profile, opts.entryMobile, theme);
  if (village) facade.defines.TIMBER = 1;
  if (opts.profile === 'neo-tokyo') facade.defines.TOKYO = 1;
  if (opts.profile === 'monaco-harbor') facade.defines.LIMESTONE = 1;
  if (opts.profile === 'sub-zero-industrial') facade.defines.UTILITY = 1;

  const metal = new THREE.MeshStandardMaterial({ color: 0x435268, metalness: 0.65, roughness: 0.39 });
  applyAerialPerspective(metal, opts.aerial, undefined, 'city_roof_v1');
  const emission = new THREE.MeshBasicMaterial();
  const name = opts.name ?? 'city';

  function buildGlassBatch(silhouette: TowerSilhouette, label: string): THREE.InstancedMesh {
    const b = buckets[silhouette];
    const geo = createTowerSilhouetteGeometry(silhouette);
    geo.setAttribute('aBldgDim', new THREE.InstancedBufferAttribute(new Float32Array(b.dimensions), 3));
    geo.setAttribute('aBldgBase', new THREE.InstancedBufferAttribute(new Float32Array(b.bases), 1));
    geo.setAttribute('aBldgSeed', new THREE.InstancedBufferAttribute(new Float32Array(b.attributes), 4));
    const mesh = new THREE.InstancedMesh(geo, facade, b.matrices.length);
    mesh.name = name + '_' + label;
    mesh.userData.cityProfile = opts.profile;
    mesh.userData.citySilhouette = silhouette;
    b.matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    return mesh;
  }

  function batch(label: string, matrices: THREE.Matrix4[], material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, matrices.length);
    mesh.name = name + '_' + label;
    mesh.userData.cityProfile = opts.profile;
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    return mesh;
  }

  const glass = buildGlassBatch('box', 'glass');
  const accents = batch('lights', lights, emission);
  if (opts.profile === 'sub-zero-industrial') {
    const n = accents.geometry.getAttribute('normal');
    const tint = new Float32Array(3 * n.count);
    for (let i = 0; i < n.count; i++) tint.fill(n.getY(i) ? 0.035 : 1, i * 3, i * 3 + 3);
    accents.geometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    emission.vertexColors = true;
  }
  colors.forEach((color, i) => accents.setColorAt(i, color));

  const tops = batch('roofs', roofs, metal);
  if (village) {
    const geo = tops.geometry, pos = geo.getAttribute('position');
    const tint = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0) pos.setX(i, pos.getX(i) * 0.018);
      new THREE.Color(geo.getAttribute('normal').getX(i) ? 0xddeafa : 0x81442b).toArray(tint, 3 * i);
    }
    geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    metal.color.set(0xffffff);
    metal.roughness = 0.88;
    metal.metalness = 0;
    metal.vertexColors = true;
  }

  const result: THREE.InstancedMesh[] = [glass, tops, accents];
  for (const sil of ['chamfer', 'cylinder', 'slanted', 'diagrid'] as const) {
    if (buckets[sil].matrices.length > 0) {
      result.push(buildGlassBatch(sil, 'glass_' + sil));
    }
  }
  return result;
}

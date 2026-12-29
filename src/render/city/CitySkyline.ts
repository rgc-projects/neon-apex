import * as THREE from 'three';
import { createSeededRandom } from '../../utils/math';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';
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
    styles: [Financial, Twins, Residential, Office, Hotel], occupancy: 0.43,
  },
  'neo-tokyo': {
    glass: 0x374769, warm: 0xffab80, cool: 0x70dbff, accent: 0xff459c,
    styles: [Financial, Twins, Office, Hotel, Twins], occupancy: 0.58,
  },
  'monaco-harbor': {
    glass: 0x69727c, warm: 0xffd59e, cool: 0xcce4ff, accent: 0xffb468,
    styles: [Residential, Hotel, Office, Residential], occupancy: 0.55,
  },
  'sub-zero-industrial': {
    glass: 0x435467, warm: 0xff9945, cool: 0x97e3ff, accent: 0xff7026,
    styles: [Office, Twins, Office, Financial], occupancy: 0.29,
  },
  'aurora-village': {
    glass: 0x536070, warm: 0xffbb71, cool: 0x8fe1dc, accent: 0x7dfaca,
    styles: [Residential, Hotel, Residential], occupancy: 0.39,
  },
  'coaster-harbor': {
    glass: 0x514c70, warm: 0xffaf82, cool: 0x98baff, accent: 0x58ffdf,
    styles: [Twins, Residential, Hotel, Financial], occupancy: 0.5,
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

/** Three opaque batches. The caller owns their meshes, materials and geometries. */
export function buildCitySkyline(opts: CitySkylineOptions) {
  const profile = { ...profiles[opts.profile], ...opts.palette };
  const walls: THREE.Matrix4[] = [], roofs: THREE.Matrix4[] = [], lights: THREE.Matrix4[] = [];
  const dimensions: number[] = [], attributes: number[] = [], colors: THREE.Color[] = [];

  for (const site of opts.sites) {
    const { x, y, z, width: w, depth: d, height: h } = site;
    // Independent of track RNG and traversal order, including reverse routes.
    const random = createSeededRandom(Math.imul(Math.round(x * 100), 73856093) ^
      Math.imul(Math.round(z * 100), 19349663));
    const seed = random();
    const style = profile.styles[Math.floor(random() * profile.styles.length)];
    const occupancy = profile.occupancy + (random() - 0.5) * 0.34;
    const podium = Math.min(h * 0.2, 8 + random() * 6);
    const accent = style === Hotel ? profile.warm : profile.accent;
    // Width, depth and horizontal offsets are fractions of the approved footprint.
    function box(batch: THREE.Matrix4[], base: number, height: number, width: number,
      depth: number, dx = 0, dz = 0) {
      batch.push(new THREE.Matrix4().makeScale(w * width, height, d * depth)
        .setPosition(x + w * dx, y + base + height / 2, z + d * dz));
    }
    function wall(role: CityRole, base: number, top: number, width: number,
      depth: number, dx = 0, dz = 0) {
      box(walls, base, top - base, width, depth, dx, dz);
      dimensions.push(width * w, top - base, depth * d);
      attributes.push(style, seed, occupancy, role);
    }
    function roof(top: number, width: number, depth: number, dx = 0, dz = 0) {
      const strip = style === Hotel ? 1.15 : 0.52;
      box(lights, top, strip, width, depth, dx, dz);
      colors.push(new THREE.Color(accent).multiplyScalar(style === Hotel ? 1.85 : 0.92));
      box(roofs, top + strip, 0.78, width, depth, dx, dz);
      box(roofs, top + strip + 0.78, 4.22 - strip, width * 0.57, depth * 0.55, dx, dz);
      if (top === h && (site.antenna ?? h > 180)) {
        box(roofs, top + 5, 21, 0.7 / w, 0.7 / d, dx, dz);
        box(lights, top + 26, 1.45, 1.45 / w, 1.45 / d, dx, dz);
        colors.push(new THREE.Color(0xff3625).multiplyScalar(3.2));
      }
    }

    wall(CityRole.Podium, 0, podium, 1, 1);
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

  const facade = new CurtainWallMaterial(opts.aerial, profile, opts.entryMobile);
  const metal = new THREE.MeshStandardMaterial({ color: 0x435268, metalness: 0.65, roughness: 0.39 });
  applyAerialPerspective(metal, opts.aerial, undefined, 'city_roof_v1');
  const emission = new THREE.MeshBasicMaterial();
  const name = opts.name ?? 'city';
  function batch(label: string, matrices: THREE.Matrix4[], material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, matrices.length);
    mesh.name = name + '_' + label;
    mesh.userData.cityProfile = opts.profile;
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    return mesh;
  }
  const glass = batch('glass', walls, facade);
  glass.geometry.setAttribute('aBldgDim', new THREE.InstancedBufferAttribute(new Float32Array(dimensions), 3));
  glass.geometry.setAttribute('aBldgSeed', new THREE.InstancedBufferAttribute(new Float32Array(attributes), 4));
  const accents = batch('lights', lights, emission);
  colors.forEach((color, i) => accents.setColorAt(i, color));
  return [glass, batch('roofs', roofs, metal), accents] as const;
}

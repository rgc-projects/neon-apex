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
    glass: 0x263650, warm: 0xffd0a0, cool: 0xaecfff, accent: 0x47dfff,
    styles: [Financial, Twins, Office, Hotel, Twins], occupancy: 0.30,
  },
  'monaco-harbor': {
    glass: 0xe5c49b, warm: 0xffbc6d, cool: 0xffe7c2, accent: 0x43efbe,
    styles: [Residential, Hotel, Hotel, Residential], occupancy: 0.39,
  },
  'sub-zero-industrial': {
    glass: 0x435467, warm: 0xff9945, cool: 0x97e3ff, accent: 0xff7026,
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

/** Three opaque batches. The caller owns their meshes, materials and geometries. */
export function buildCitySkyline(opts: CitySkylineOptions) {
  const village = opts.profile === 'aurora-village';
  const harbor = opts.profile === 'coaster-harbor';
  const profile = { ...profiles[opts.profile], ...opts.palette };
  const walls: THREE.Matrix4[] = [], roofs: THREE.Matrix4[] = [], lights: THREE.Matrix4[] = [];
  const dimensions: number[] = [], bases: number[] = [], attributes: number[] = [], colors: THREE.Color[] = [];

  for (const site of opts.sites) {
    const { x, y, z, width: w, depth: d, height: h } = site;
    // Independent of track RNG and traversal order, including reverse routes.
    const random = createSeededRandom(Math.imul(Math.round(x * 100), 73856093) ^
      Math.imul(Math.round(z * 100), 19349663));
    const seed = random();
    const style = site.financial ? Financial : profile.styles[Math.floor(random() * profile.styles.length)];
    const occupancy = profile.occupancy + (random() - 0.5) * (village ? 0.34 : 0.07);
    const transform = new THREE.Matrix4().makeRotationY(site.yaw ?? 0).setPosition(x, y, z);
    const podium = Math.min(h * 0.2, 8 + random() * 6);
    const accent = harbor ? (seed < 0.52 ? 0xff238e : profile.accent)
      : style === Hotel || (opts.profile === 'neo-tokyo' && style === Office)
      ? profile.warm : profile.accent;
    // Width, depth and horizontal offsets are fractions of the approved footprint.
    function box(batch: THREE.Matrix4[], base: number, height: number, width: number,
      depth: number, dx = 0, dz = 0) {
      batch.push(new THREE.Matrix4().makeScale(w * width, height, d * depth)
        .setPosition(w * dx, base + height / 2, d * dz).premultiply(transform));
    }
    function wall(role: CityRole, base: number, top: number, width: number,
      depth: number, dx = 0, dz = 0) {
      box(walls, base, top - base, width, depth, dx, dz);
      dimensions.push(width * w, top - base, depth * d);
      bases.push(base);
      attributes.push(style, seed, occupancy, role);
    }
    function roof(top: number, width: number, depth: number, dx = 0, dz = 0) {
      const strip = harbor ? 1.35 : style === Hotel ? 1.15 : 0.52;
      box(lights, top, strip, width, depth, dx, dz);
      colors.push(new THREE.Color(accent).multiplyScalar(harbor ? 2.85 : style === Hotel ? 1.85 : 0.92));
      box(roofs, top + strip, 0.78, width, depth, dx, dz);
      box(roofs, top + strip + 0.78, 4.22 - strip, width * 0.57, depth * 0.55, dx, dz);
      if (top === h && (site.antenna ?? h > 180)) {
        box(roofs, top + 5, 21, 0.7 / w, 0.7 / d, dx, dz);
        box(lights, top + 26, 1.45, 1.45 / w, 1.45 / d, dx, dz);
        colors.push(new THREE.Color(0xff3625).multiplyScalar(3.2));
      }
    }

    if (village) {
      wall(CityRole.Podium, 0, h, 1, 1);
      box(roofs, h, w * 0.32, 1.08, 1.08);
      // Amber lamps beneath the eaves, outside the timber facade.
      for (const side of [-1, 1]) {
        box(lights, h - 0.36, 0.18, 0.76, 0.018, 0, 0.509 * side);
        colors.push(new THREE.Color(profile.accent).multiplyScalar(2.15));
      }
      continue;
    }
    wall(CityRole.Podium, 0, podium, 1, 1);
    if (opts.profile === 'sub-zero-industrial') {
      // Service galleries project beyond the ribbed shaft. The same three
      // batches carry the flared cooling head, paired vents and stack caps.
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
  if (village) facade.defines.TIMBER = 1;
  if (opts.profile === 'neo-tokyo') facade.defines.TOKYO = 1;
  if (opts.profile === 'monaco-harbor') facade.defines.LIMESTONE = 1;
  if (opts.profile === 'sub-zero-industrial') facade.defines.UTILITY = 1;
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
  glass.geometry.setAttribute('aBldgBase', new THREE.InstancedBufferAttribute(new Float32Array(bases), 1));
  glass.geometry.setAttribute('aBldgSeed', new THREE.InstancedBufferAttribute(new Float32Array(attributes), 4));
  const accents = batch('lights', lights, emission);
  if (opts.profile === 'sub-zero-industrial') {
    // Light the service-deck fascia, keeping the steel walking surface dark.
    const n = accents.geometry.getAttribute('normal');
    const tint = new Float32Array(3 * n.count);
    for (let i = 0; i < n.count; i++) tint.fill(n.getY(i) ? 0.035 : 1, i * 3, i * 3 + 3);
    accents.geometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    emission.vertexColors = true;
  }
  colors.forEach((color, i) => accents.setColorAt(i, color));
  const tops = batch('roofs', roofs, metal);
  if (village) {
    // Fold the two long roof faces up to one ridge. Retain the box's split
    // corners so the timber gables have hard edges against the snow.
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
  return [glass, tops, accents] as const;
}

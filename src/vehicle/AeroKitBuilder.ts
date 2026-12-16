import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyKitId } from '../progression/VehicleVisualLoadout';
import type { CarSpec } from '../types';
import type { ModelMountProfile } from './ModelMountProfiles';

export interface BodyKitHandle {
  readonly kitId: BodyKitId;
  readonly group: THREE.Group;
  readonly geometryCount: number;
  dispose(): void;
}

export interface BodyKitMaterials {
  carbonMat: THREE.Material;
  secondaryPaintMat: THREE.Material;
  darkAlloyMat: THREE.Material;
}

function addBox(
  target: THREE.BufferGeometry[],
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  );
  g.applyMatrix4(m);
  target.push(g);
}

function emitMerged(
  group: THREE.Group,
  geos: THREE.BufferGeometry[],
  mat: THREE.Material,
  owned: THREE.BufferGeometry[],
  name: string
): void {
  if (geos.length === 0) return;
  if (geos.length === 1) {
    owned.push(geos[0]);
    const mesh = new THREE.Mesh(geos[0], mat);
    mesh.name = name;
    group.add(mesh);
    return;
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (merged) {
    owned.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    group.add(mesh);
  }
}

/**
 * Builds flush-fitted swappable front splitter / side skirts / dive-plane canards / rear diffuser kits
 * strictly tucked to each chassis's verified `ModelMountProfile.aero` sill & bumper contour.
 * The sill lengths exclude the swept wheel envelopes, not just the straight-ahead tires.
 */
export function buildBodyKitPart(
  spec: CarSpec,
  profile: ModelMountProfile,
  kitId: BodyKitId,
  mats: BodyKitMaterials,
  low = false
): BodyKitHandle {
  const group = new THREE.Group();
  group.name = `bodykit_${spec.id}_${kitId}`;
  const owned: THREE.BufferGeometry[] = [];

  if (kitId === 'stock') {
    return {
      kitId,
      group,
      geometryCount: 0,
      dispose() {
        group.removeFromParent();
      },
    };
  }

  const { aero } = profile;
  const carbonGeos: THREE.BufferGeometry[] = [];
  const accentGeos: THREE.BufferGeometry[] = [];

  if (kitId === 'carbon-street') {
    // 1. Flush Carbon Front Splitter Lip tucked tightly beneath nose contour
    const splitW = aero.splitterW - 0.08;
    const splitZ = aero.splitterZ + 0.06;
    addBox(carbonGeos, splitW, 0.028, 0.24, 0, 0.158, splitZ);
    addBox(accentGeos, splitW + 0.008, 0.01, 0.026, 0, 0.16, splitZ - 0.12);
    for (const s of [-1, 1]) {
      // Compact front lip end-winglets
      addBox(carbonGeos, 0.024, 0.095, 0.18, s * (splitW * 0.5), 0.195, splitZ + 0.03);
      // Flush OEM-style carbon side skirt blade + sculpted rear fin
      addBox(carbonGeos, 0.085, 0.026, aero.skirtLen - 0.06, s * (aero.skirtX - 0.015), 0.16, 0.08);
      addBox(carbonGeos, 0.024, 0.11, 0.18, s * (aero.skirtX + 0.015), 0.205, 0.08 + aero.skirtLen * 0.42);
    }
    // 4-fin Carbon Rear Diffuser tucked cleanly beneath rear valance (no floating rear shelf)
    const diffZ = aero.diffuserZ - 0.18;
    addBox(carbonGeos, aero.splitterW * 0.62, 0.028, 0.2, 0, 0.17, diffZ);
    for (const fx of [-0.46, -0.16, 0.16, 0.46]) {
      addBox(carbonGeos, 0.024, 0.13, 0.22, fx, 0.22, diffZ + 0.02);
    }
  } else if (kitId === 'gt-wide') {
    // Competition Time-Attack Front Splitter + twin metallic strut rods + tight bumper dive-plane canards
    const splitW = aero.splitterW + 0.02;
    const splitZ = aero.splitterZ + 0.01;
    addBox(carbonGeos, splitW, 0.032, 0.3, 0, 0.154, splitZ);
    addBox(accentGeos, splitW + 0.01, 0.012, 0.032, 0, 0.156, splitZ - 0.15);

    for (const s of [-1, 1]) {
      // Crisp front splitter endplates
      addBox(carbonGeos, 0.026, 0.135, 0.24, s * (splitW * 0.5), 0.21, splitZ + 0.03);
      // Twin metallic splitter support tie-rods angled back to grille
      if (!low) addBox(carbonGeos, 0.015, 0.18, 0.015, s * 0.38, 0.24, splitZ - 0.06, -0.26, 0, 0);

      // Tightly fitted dual bumper dive-plane canards hugging front fender corners
      addBox(carbonGeos, 0.14, 0.022, 0.18, s * (aero.skirtX - 0.05), 0.33, splitZ + 0.08, 0.08, s * 0.18, -s * 0.2);
      addBox(carbonGeos, 0.11, 0.02, 0.15, s * (aero.skirtX - 0.06), 0.44, splitZ + 0.13, 0.08, s * 0.18, -s * 0.22);

      // Sleek GT carbon side skirt wing + aero fences + accent pinstripe
      addBox(carbonGeos, 0.125, 0.028, aero.skirtLen, s * (aero.skirtX + 0.01), 0.156, 0.08);
      addBox(accentGeos, 0.014, 0.012, aero.skirtLen - 0.04, s * (aero.skirtX + 0.068), 0.158, 0.08);
      addBox(carbonGeos, 0.026, 0.15, 0.22, s * (aero.skirtX + 0.055), 0.22, 0.08 + aero.skirtLen * 0.43);
      addBox(carbonGeos, 0.024, 0.12, 0.18, s * (aero.skirtX + 0.05), 0.205, 0.08 - aero.skirtLen * 0.41);
    }

    // Deep 6-fin GT Motorsport Diffuser tucked neatly under rear valance
    const diffZ = aero.diffuserZ - 0.14;
    addBox(carbonGeos, aero.splitterW * 0.72, 0.032, 0.24, 0, 0.168, diffZ);
    addBox(accentGeos, aero.splitterW * 0.7, 0.012, 0.03, 0, 0.17, diffZ + 0.12);
    for (const fx of [-0.6, -0.36, -0.12, 0.12, 0.36, 0.6]) {
      addBox(carbonGeos, 0.026, 0.16, 0.26, fx, 0.23, diffZ + 0.02);
    }
  }

  emitMerged(group, carbonGeos, mats.carbonMat, owned, 'bodykit_carbon');
  emitMerged(group, accentGeos, mats.secondaryPaintMat, owned, 'bodykit_accent');

  return {
    kitId,
    group,
    geometryCount: owned.length,
    dispose() {
      group.removeFromParent();
      for (const g of owned) g.dispose();
      owned.length = 0;
    },
  };
}

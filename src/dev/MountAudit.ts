import * as THREE from 'three';
import type { CarModel } from '../vehicle/CarModel';
import { faces, hits } from './MeshIntersections';

export class WireframePreview {
  private originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private clones = new Map<THREE.Material, THREE.Material>();

  show(car: CarModel): void {
    this.clear();
    const clone = (m: THREE.Material) => {
      if (!('wireframe' in m)) return m;
      let copy = this.clones.get(m);
      if (!copy) {
        copy = m.clone();
        if ('wireframe' in copy) copy.wireframe = true;
        this.clones.set(m, copy);
      }
      return copy;
    };
    car.root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      this.originals.set(o, o.material);
      o.material = Array.isArray(o.material) ? o.material.map(clone) : clone(o.material);
    });
  }

  clear(): void {
    this.originals.forEach((m, mesh) => { mesh.material = m; });
    this.clones.forEach(m => m.dispose());
    this.originals.clear();
    this.clones.clear();
  }
}

// Wheel, kit and nozzle swaps do not move the spoiler's attachment to the GLB.
// Recheck after a part swap or any Lab socket nudge, without retaining triangles.
const mountCache = new WeakMap<THREE.Object3D, { matrix: THREE.Matrix4; contact: boolean }>();

function hasWingContact(car: CarModel): boolean {
  const { spoiler, solids, profile, spoilerId } = car.inspection;
  const part = spoiler.children[0];
  if (!part) return false;
  car.chassis.updateWorldMatrix(true, true);
  const cached = mountCache.get(part);
  if (cached?.matrix.equals(spoiler.matrix)) return cached.contact;
  const factory = profile.hasBuiltInWing && spoilerId() === 'stock';
  const deck: THREE.Mesh[] = [], mounts: THREE.Mesh[] = [];
  solids[0].traverseVisible(o => {
    if (o instanceof THREE.Mesh) (factory && o.name.includes('WING_REAR') ? mounts : deck).push(o);
  });
  spoiler.traverseVisible(o => { if (o instanceof THREE.Mesh) mounts.push(o); });
  const region = new THREE.Box3();
  for (const mount of mounts) region.expandByObject(mount,true);
  const contact = hits(faces(mounts), faces(deck,region)) > 0;
  mountCache.set(part,{matrix:spoiler.matrix.clone(),contact});
  return contact;
}

export function auditMounts(car: CarModel, template: THREE.Group) {
  const { materials, wheelMounts, wheels } = car.inspection;
  const quadrants = wheelMounts.map(m => (m.isFront ? 'F' : 'R') + (m.side < 0 ? 'L' : 'R')).sort();
  let rim = 0, caliper = 0, outside = 0, invalid = 0;
  const inWheel = new Set<THREE.Object3D>();
  wheels.traverse(o => inWheel.add(o));
  const all = (o: THREE.Mesh): THREE.Material[] => Array.isArray(o.material) ? o.material : [o.material];
  car.root.traverseVisible(o => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const mats = all(o);
    if (mats.includes(materials.rim) && !o.geometry.getAttribute('position').array.every(Number.isFinite)) invalid++;
    if (mats.includes(materials.rim)) rim++;
    if (mats.includes(materials.caliper)) caliper++;
    if (!inWheel.has(o) && (mats.includes(materials.rim) || mats.includes(materials.caliper))) outside++;
  });
  const original = new Map<THREE.Material, unknown>();
  template.traverse(o => {
    if (o instanceof THREE.Mesh) for (const m of all(o)) if ('wireframe' in m) original.set(m, m.wireframe);
  });
  const clean = () => [...original].every(([m, flag]) => 'wireframe' in m && m.wireframe === flag && !flag);
  const wire = new WireframePreview();
  let isolated = false;
  try { wire.show(car); isolated = clean(); } finally { wire.clear(); }
  const templateClean = isolated && clean();
  const count = wheels.children.length;
  const eachWheel = wheels.children.every(pivot => {
    const [spin, brakes] = pivot.children[0].children;
    const rolling = new Set<THREE.Material>(), stationary = new Set<THREE.Material>();
    spin.traverseVisible(o => { if (o instanceof THREE.Mesh) all(o).forEach(m => rolling.add(m)); });
    brakes.traverseVisible(o => { if (o instanceof THREE.Mesh) all(o).forEach(m => stationary.add(m)); });
    return rolling.has(materials.rim) && rolling.has(materials.tire) && rolling.has(materials.disc) &&
      !rolling.has(materials.caliper) && stationary.has(materials.caliper);
  });
  const wingContact = hasWingContact(car);
  const pass = count === 4 && quadrants.join() === 'FL,FR,RL,RR' && eachWheel && caliper === 4 && !outside && !invalid && templateClean && wingContact;
  return { carId: car.spec.id, count, quadrants, rim, caliper, outside, invalid, templateClean, wingContact, pass };
}

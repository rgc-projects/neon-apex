import * as THREE from 'three';
import type { TrackSpline } from './TrackSpline';
import type { WorldResources } from './DaytimeTerrain';
import { batchLandmark } from './DaytimeLandmarks';
import type { TwilightSurface } from './TwilightTerrain';
import { forwardT } from './PilotRoadside';

export function kasagi(w: number, cap: boolean) {
  const beam = new THREE.BoxGeometry(w * (cap ? 1.4 : 1.34), cap ? 1.12 : 1.9, cap ? 3.6 : 3, 24);
  const p = beam.getAttribute('position');
  for (let j = 0; j < p.count; j++) p.setY(j, p.getY(j) + 2.65 * (p.getX(j) / (w * 0.7)) ** 4);
  beam.computeVertexNormals();
  return beam;
}

// Primitive parts share finishes and are merged per landmark before rendering.
export function workshop(resources: WorldResources) {
  const cube = new THREE.BoxGeometry();
  resources.push(cube);
  function finish(color: number, metalness = 0.1, roughness = 0.55) {
    const mat = new THREE.MeshStandardMaterial({ color, metalness, roughness });
    resources.push(mat);
    return mat;
  }
  function glow(color: number, gain: number) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(gain) });
    resources.push(mat);
    return mat;
  }
  function part(g: THREE.Group, mat: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number) {
    if (geo !== cube) resources.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  }
  function box(g: THREE.Group, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = part(g, m, cube, x, y, z);
    mesh.scale.set(w, h, d);
    return mesh;
  }
  function round(g: THREE.Group, m: THREE.Material, x: number, y: number, z: number,
    top: number, bottom: number, h: number, sides = 16) {
    return part(g, m, new THREE.CylinderGeometry(top, bottom, h, sides), x, y, z);
  }
  function mount(parent: THREE.Group, g: THREE.Group) {
    batchLandmark(g, resources);
    for (const obj of g.children) if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      obj.castShadow = !obj.material.transparent;
    }
    parent.add(g);
  }
  return { finish, glow, part, box, round, mount, cube };
}

export function torii(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  land: TwilightSurface, sites: number[]) {
  const { finish, glow, part, box, round, mount } = workshop(resources);
  const lacquer = finish(0xc33218, 0.13, 0.39), tile = finish(0x22212b, 0.32);
  const brass = finish(0xd79b45, 0.72, 0.3), stone = finish(0x444653, 0.02, 0.9);
  const paper = glow(0xffaf50, 2.6);
  const w = spline.roadWidth + 15;
  for (const t of sites) {
    const f = spline.getFrameAtDistance(forwardT(spline, t) * spline.totalLength);
    const gate = new THREE.Group();
    gate.name = 'pass_torii';
    gate.position.copy(f.pos);
    gate.rotation.y = Math.atan2(-f.flatRight.z, f.flatRight.x);
    const h = 18 + Math.abs(f.right.y) * spline.halfWidth;
    for (const side of [-1, 1]) {
      const x = side * w * 0.5;
      const pos = gate.localToWorld(new THREE.Vector3(x, 0, 0));
      const base = land.height(pos.x, pos.z) - f.pos.y;
      land.reserved.push({ x: pos.x, z: pos.z, radius: 3 });
      round(gate, stone, x, base + 1.25, 0, 1.35, 1.65, 2.5).name = 'nemaki';
      round(gate, lacquer, x, (h + base + 2.4) / 2, 0, 0.88, 1.1, h - base - 2.4);
      round(gate, tile, x, h - 1.1, 0, 1.44, 1.42, 0.64);
      const hook = x - side * 2.7;
      round(gate, brass, hook, h - 5.72, 0, 0.07, 0.07, 1.1, 6);
      round(gate, paper, hook, h - 7, 0, 0.54, 0.54, 1.56, 12);
      for (const y of [-7.82, -6.18]) round(gate, tile, hook, h + y, 0, 0.62, 0.62, 0.16, 12);
      round(gate, brass, hook, h - 8.13, 0, 0.09, 0.19, 0.52, 8);
    }
    for (const cap of [false, true]) {
      part(gate, cap ? tile : lacquer, kasagi(w, cap), 0, h + (cap ? 1.16 : 0), 0).scale.set(1, 0.78, 0.78);
    }
    box(gate, lacquer, 0, h - 4.6, 0, w * 1.14, 1.13, 1.35);
    box(gate, brass, 0, h - 2.65, 0, 2.8, 3.4, 1.48);
    box(gate, tile, 0, h - 2.65, 0, 2.42, 3.02, 1.54);
    mount(group, gate);
  }
}

function hipRoof() {
  const geo = new THREE.BoxGeometry(1, 1, 1, 6, 2, 4);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5, x = p.getX(i), z = p.getZ(i);
    p.setXYZ(i, x * (1 - t * 0.52), t + 0.16 * (4 * x * z) ** 4 * (1 - t), z * (1 - t * 0.95));
  }
  geo.computeVertexNormals();
  return geo;
}

export function summit(group: THREE.Group, resources: WorldResources, land: TwilightSurface, rand: () => number) {
  const { finish, glow, part, box, round, mount, cube } = workshop(resources);
  const steel = finish(0x8c9cac, 0.65, 0.38), enamel = finish(0xf3ebd4, 0.26);
  const red = finish(0xb72e23), amber = glow(0xff4726, 4);
  const timber = finish(0x44291f), roof = finish(0x27313e, 0.32, 0.41), paper = glow(0xffb760, 1.7);
  function anchor(name: string, site: THREE.Vector3, radius: number) {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(site.x, land.height(site.x, site.z), site.z);
    land.reserved.push({ x: site.x, z: site.z, radius });
    return g;
  }
  const tank = anchor('summit_tower', land.tower, 8);
  for (const side of [-1, 1]) {
    for (const z of [-3.4, 3.4]) {
      const x = side * 3.4;
      const base = land.height(tank.position.x + x, tank.position.z + z) - tank.position.y;
      round(tank, steel, x, 12 + base / 2, z, 0.37, 0.56, 24 - base, 8).name = 'tower_leg';
    }
    for (const y of [4, 12, 20]) for (const dir of [-1, 1]) {
      box(tank, steel, 0, y, side * 3.4, 0.2, 10.45, 0.19).rotation.z = dir * 0.704;
      box(tank, steel, side * 3.4, y, 0, 0.19, 10.45, 0.2).rotation.x = dir * 0.704;
    }
  }
  round(tank, steel, 0, 24, 0, 6.9, 6.7, 0.46, 32);
  round(tank, enamel, 0, 28.6, 0, 5.6, 5.6, 9.2, 32);
  round(tank, red, 0, 29.1, 0, 5.65, 5.65, 1.7, 32);
  round(tank, steel, 0, 34.8, 0, 0.25, 5.85, 3.3, 32);
  round(tank, amber, 0, 36.9, 0, 0.42, 0.48, 1);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    round(tank, steel, 6.67 * Math.cos(a), 24.8, 6.67 * Math.sin(a), 0.05, 0.05, 1.4, 5);
  }
  part(tank, steel, new THREE.TorusGeometry(6.67, 0.07, 5, 24).rotateX(Math.PI / 2), 0, 25.48, 0);
  mount(group, tank);

  const pavilion = anchor('tea_pavilion', land.tea, 15);
  // The outlook stands above a masonry podium on the low side of the viaduct.
  box(pavilion, finish(0x524f51, 0.04, 0.86), 0, 4.5, 0, 12, 9, 18);
  box(pavilion, timber, 0, 9.1, 0, 14, 0.55, 20);
  const house = new THREE.Group();
  house.position.y = 9;
  box(house, timber, 0, 4, 0, 12, 8, 18);
  box(house, paper, 0, 5, 0, 12.15, 4.5, 18.15);
  for (const side of [-1, 1]) {
    for (let z = -9; z <= 9; z += 1.5) box(house, timber, 6 * side, 5, z, 0.32, 5, 0.13);
    for (let x = -6; x <= 6; x += 1.5) box(house, timber, x, 5, 9 * side, 0.13, 5, 0.32);
  }
  for (const y of [4, 6.5]) box(house, timber, 0, y, 0, 12.32, 0.12, 18.32);
  for (const y of [8, 10.8]) {
    part(house, roof, hipRoof(), 0, y, 0).scale.set(y === 8 ? 22 : 16, 4.6, y === 8 ? 16 : 11);
  }
  mount(pavilion, house);
  mount(group, pavilion);

  // Three stepped hot-spring quarters along the Ikaho terrace (West Entry 14-21m,
  // Central Onsen Core 20-32m, East Village 13-23m) with organic facade stagger.
  // All nine foundation probes must agree before admitting an inn to the batch.
  const tiles = hipRoof();
  resources.push(tiles);
  const walls = new THREE.InstancedMesh(cube, timber, 160);
  const roofs = new THREE.InstancedMesh(tiles, roof, 160);
  const windows = new THREE.InstancedMesh(cube, paper, 480);
  const lattice = new THREE.InstancedMesh(cube, timber, 160 * 6);
  walls.name = 'ikaho_inns';
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  let count = 0;
  for (let k = 0; k < 240 && count < 160; k++) {
    const col = k % 50;
    const sideSign = k % 4 < 2 ? 1 : -1;
    const baseDepth = k < 100 ? 46 : 84;
    const staggerX = ((Math.floor(k / 4) % 2) * 5 - 2.5) + rand() * 4;
    const staggerZ = ((k % 3) - 1) * 5.5 + (rand() - 0.5) * 6;
    const x = 1140 + col * 32 + staggerX;
    const z = 2446 + sideSign * (baseDepth + staggerZ);
    const core = x >= 1550 && x < 2180;
    const west = x < 1550;
    const w = (core ? 14.5 : 12.5) + rand() * 5.5;
    const d = (core ? 11 : 9.5) + rand() * 4.5;
    const hRoll = rand();
    const h = core ? 20 + hRoll * 12 : west ? 14 + hRoll * 7 : 13 + hRoll * 10;
    const yaw = (rand() - 0.5) * 0.22;
    const y = land.height(x, z);
    const radius = Math.hypot(w, d) * 0.63;
    if (!land.clear(x, z, radius)) continue;
    m.makeRotationY(yaw).setPosition(x, y, z);
    let flat = true;
    for (const u of [-0.5, 0, 0.5]) for (const t of [-0.5, 0, 0.5]) {
      v.set(u * w, 0, t * d).applyMatrix4(m);
      if (Math.abs(land.height(v.x, v.z) - y) > 0.005) flat = false;
    }
    if (!flat) continue;
    land.reserved.push({ x, z, radius });
    const transform = (a: number, b: number, c: number, dy: number) =>
      m.makeRotationY(yaw).scale(v.set(a, b, c)).setPosition(x, y + dy, z);
    walls.setMatrixAt(count, transform(w, h, d, h * 0.5));
    roofs.setMatrixAt(count, transform(w * 1.23, core ? 4.4 : 3.6, d * 1.23, h));
    const winH = Math.min(2.6, h * 0.14);
    for (let row = 0; row < 3; row++) {
      windows.setMatrixAt(3 * count + row, transform(w + 0.1, winH, d + 0.1, h * (0.22 + row * 0.29)));
    }
    for (let i = 0; i < 6; i++) {
      const dx = (i / 5 - 0.5) * w;
      lattice.setMatrixAt(6 * count + i, transform(0.27, h, d + 0.25, h / 2)
        .setPosition(x + dx * Math.cos(yaw), y + h / 2, z - dx * Math.sin(yaw)));
    }
    count++;
  }
  walls.count = roofs.count = count;
  windows.count = count * 3;
  lattice.count = count * 6;
  group.add(walls, roofs, windows, lattice);
}

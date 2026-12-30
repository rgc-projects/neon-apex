import * as THREE from 'three';
import { createPbrConcreteTexture } from '../utils/textures';
import { CityGroundMaterial } from '../render/city/CityGroundMaterial';
import { buildCitySkyline, type CitySite } from '../render/city/CitySkyline';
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

export function harbor(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  rand: () => number, waterY: number, height: TwilightSurface['height'], land?: TwilightSurface) {
  const target = land ? 145 : 110;
  const aerial = land?.aerial ?? twilightAir(spline);
  const scale = land ? 1.05 : 1.46;
  const quays = new THREE.InstancedMesh(new THREE.BoxGeometry(), new CityGroundMaterial(aerial, scale), target);
  quays.name = 'harbor_quays';
  const towers: CitySite[] = [];
  const setback = roadSetback(spline);
  const sites = land?.reserved ?? [];
  const m = new THREE.Matrix4();
  for (let k = 0; k < 4500 && towers.length < target; k++) {
    const angle = rand() * 2 * Math.PI, radius = 960 + rand() * 740;
    const x = land ? 147 + rand() * 592 : 350 + radius * Math.cos(angle);
    const z = land ? -390 + rand() * 830 : -340 + radius * Math.sin(angle);
    const w = land ? 21 + rand() * 24 : 34 + rand() * 52;
    const d = w * (0.7 + rand() * 0.5), r = 0.53 * Math.hypot(w, d);
    if (!setback(x, z, r + (land ? 14 : 460)) ||
      sites.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.radius) ** 2)) continue;
    const y = height(x, z);
    let flat = !land || y > waterY + 1;
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, 0, 0.5]) {
      if (Math.abs(height(x + w * u, z + d * v) - y) > 0.01) flat = false;
    }
    if (!flat) continue;
    sites.push({ x, z, radius: r });
    const h = 54 + rand() * (x < 245 && land ? 100 : 210);
    // Keep the original caisson (-6..+7 m) or land slab (0..+1 m) and roof elevation.
    quays.setMatrixAt(towers.length, m.makeScale(w * scale, land ? 1 : 13, d * scale).setPosition(x, y + 0.5, z));
    const deck = land ? 1 : 7;
    towers.push({ x, y: y + deck, z, width: w, depth: d, height: 1.21 * h - deck, antenna: h > 155 });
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

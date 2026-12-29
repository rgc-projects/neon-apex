import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createSeededRandom } from '../../utils/math';
import { buildSpatialInstancedBuckets } from '../../track/spatial/InstanceBuckets';
import type { WorldResources } from '../../track/DaytimeTerrain';
import type { TwilightSurface } from '../../track/TwilightTerrain';
import type { TrackSpline } from '../../track/TrackSpline';
import { forwardT } from '../../track/PilotRoadside';
import type { EnvironmentKitLoader } from './EnvironmentKitLoader';
import type { SceneryLOD } from '../world/SceneryLOD';
import { applyAerialPerspective } from '../world/AerialPerspective';

// One atlas for the ridged bark strip and the alternating sprays of needles.
function boughAtlas(arctic: boolean) {
  if (typeof document === 'undefined') return new THREE.Texture();
  const canvas = document.createElement('canvas'), random = createSeededRandom(315);
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#543d30';
  ctx.fillRect(0, 0, 159, 1024);
  function stroke(x: number, y: number, dx: number, dy: number, width: number, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
  for (let k = 0; k < 1700; k++) {
    stroke(random() * 155, random() * 1100 - 76, random() * 5 - 2, 18 + random() * 95,
      1 + random() * 4, random() < 0.5 ? '#28171170' : '#a4816040');
  }
  stroke(605, 1024, 0, -995, 13, '#493c26');
  const greens = ['#142a22', '#203c31', '#2b4f3a', '#36583e', '#416b49', '#688758'];
  if (arctic) greens.splice(0, 6, '#10232a', '#183238', '#214748', '#346060', '#789da8', '#c2dfeb');
  for (let k = 0; k < 41; k++) {
    const y = 1024 - k * 24, side = k % 2 ? 1 : -1;
    const dx = side * (1 - (1 - y / 1024) ** 1.55) * (147 + random() * 216);
    const dy = -(0.33 + random() * 0.52) * Math.abs(dx);
    stroke(605, y, dx, dy, 7, '#314633');
    for (let j = 0; j < 58; j++) {
      const t = random(), tip = (j % 2 ? 1 : -1) * (13 + random() * 32);
      stroke(605 + dx * t, y + dy * t, side * (19 - tip * 0.43), -tip - 18,
        4 + random() * 6, greens[Math.floor(random() * 4 + 2 * t)]);
    }
  }
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  return atlas;
}

// Six whorls of six bent sprays, four triangles per spray and a 14-triangle trunk.
function cedarGeometry() {
  const rand = createSeededRandom(817);
  const trunk = new THREE.CylinderGeometry(0.002, 0.018, 0.99, 7, 1, true).translate(0, 0.495, 0);
  const uv = trunk.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, 0.02 + uv.getX(i) * 0.105);
  const parts: THREE.BufferGeometry[] = [trunk];
  for (let tier = 0; tier < 6; tier++) for (let branch = 0; branch < 6; branch++) {
    const angle = branch * Math.PI / 3 + tier * 2.4 + rand() * 0.36;
    const radius = (0.213 - 0.022 * tier) * (0.74 + rand() * 0.45);
    const y = 0.438 + tier * 0.112 - rand() * 0.108;
    const bough = new THREE.PlaneGeometry(1, 1, 1, 2);
    const p = bough.getAttribute('position'), tex = bough.getAttribute('uv');
    const roll = (rand() - 0.5) * 1.56;
    const drop = 0.33 + rand() * 0.71;
    for (let i = 0; i < p.count; i++) {
      const t = tex.getY(i), x = p.getX(i) * radius * (0.85 + 0.38 * t);
      const sag = (drop * t + 0.25 * t * t) * radius;
      p.setXYZ(i, x, y - sag + x * roll, radius * t);
      tex.setX(i, 0.185 + tex.getX(i) * 0.81);
    }
    bough.computeVertexNormals();
    bough.rotateY(angle);
    parts.push(bough);
  }
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geometry;
}

export function plantCedars(spline: TrackSpline, group: THREE.Group, resources: WorldResources,
  land: Pick<TwilightSurface, 'aerial' | 'sample' | 'clear'>, lod: SceneryLOD, kits: EnvironmentKitLoader, rand: () => number, count: number) {
  const arctic = spline.config.theme === 'fjord';
  const geo = cedarGeometry(), map = boughAtlas(arctic);
  const mat = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.82, alphaTest: 0.28 });
  const depth = new THREE.MeshDepthMaterial({ map, alphaTest: mat.alphaTest, side: THREE.DoubleSide,
    depthPacking: THREE.RGBADepthPacking });
  applyAerialPerspective(mat, land.aerial);
  kits.registerFoliage(mat, depth);
  resources.push(geo, map, mat, depth);
  const island = spline.config.theme === 'island';
  const trees: THREE.Matrix4[] = [];
  for (let k = 0; k < count * 40 && trees.length < count; k++) {
    const t = island ? 0.23 + rand() * 0.29 : rand();
    const f = spline.samples[Math.floor(forwardT(spline, t) * spline.sampleCount) % spline.sampleCount];
    const d = (spline.halfWidth + 10 + rand() ** 1.85 * 163) * (rand() < 0.5 ? -1 : 1);
    const x = f.pos.x + f.flatRight.x * d, z = f.pos.z + f.flatRight.z * d;
    const h = 16 + rand() * 17, w = h * (0.77 + rand() * 0.3);
    const ground = land.sample(x, z);
    if (!ground || ground.slope > (arctic ? 0.36 : 1.18) || !land.clear(x, z, w * 0.34)) continue;
    if (trees.some(m => (m.elements[12] - x) ** 2 + (m.elements[14] - z) ** 2 < 4.5 ** 2)) continue;
    trees.push(new THREE.Matrix4().makeRotationY(rand() * Math.PI * 2)
      .scale(new THREE.Vector3(w, h, w)).setPosition(x, arctic ? ground.y : ground.y - 0.1, z));
  }
  for (const tier of ['near', 'mid'] as const) {
    const matrices = trees.filter((_, i) => (i % 3 === 0) === (tier === 'near'));
    const colors = matrices.map(() => new THREE.Color().setRGB(0.7 + rand() * 0.4, 0.78 + rand() * 0.36, 0.84 + rand() * 0.38));
    const { meshes } = buildSpatialInstancedBuckets(geo, mat, matrices, {
      parent: group, namePrefix: 'sugi_' + tier, cellSize: 225, colors, boundsPadding: 1.2,
    });
    for (const mesh of meshes) {
      mesh.visible = false;
      if (tier === 'near') { mesh.castShadow = true; mesh.customDepthMaterial = depth; }
    }
    lod.addInstancedBuckets(meshes, tier);
  }
}

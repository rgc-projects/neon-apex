import * as THREE from 'three';
import { getStreetLightStyle, TUNNEL_LENS_OFFSET, tunnelLightRuns } from '../render/lighting/StreetLightLayout';
import { createStreetLightHaloMaterial } from '../render/lighting/StreetLightHaloMaterial';
import { createConcreteTexture } from '../utils/textures';
import type { TrackSpline } from './TrackSpline';

// Atlas the recessed fan and brushed housing on one cylinder. Both end
// caps face traffic on the reversible course, so use the same grille twice.
function ventilationHousing(count: number, map: THREE.CanvasTexture) {
  const geometry = new THREE.CylinderGeometry(0.94, 0.94, 3.5, 24).rotateX(Math.PI / 2);
  const normal = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    const cap = Math.abs(normal.getZ(i)) > 0.9;
    uv.setY(i, (cap ? 0.5 : 0) + uv.getY(i) * 0.5);
  }
  return new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ map }), count);
}

function ventilationTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const steel = ctx.createLinearGradient(0, 0, 128, 0);
  for (const [t, color] of [[0, '#354050'], [0.22, '#98b0c5'], [0.38, '#485770'],
    [0.5, '#28364e'], [0.72, '#9fb5c8'], [1, '#354050']] as const) steel.addColorStop(t, color);
  ctx.fillStyle = steel;
  ctx.fillRect(0, 0, 128, 256);
  for (const y of [132, 151, 231, 250]) {
    ctx.fillStyle = '#192438';
    ctx.fillRect(0, y, 128, 3);
    ctx.fillStyle = '#a6b9cc';
    ctx.fillRect(0, y, 128, 1);
  }
  ctx.translate(64, 64);
  function disc(radius: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  disc(57, '#112034');
  disc(51, '#080e18');
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.fillStyle = '#475668';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(47, 0);
    ctx.lineTo(43, 11);
    ctx.fill();
  }
  disc(15, '#1a2638');
  disc(11, '#8697ab');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Sweep connected rings through the actual bank frames. Straight extruded
 * segments would separate at the outside of a turn and overlap on the inside. */
export function buildUrbanTunnel(spline: TrackSpline, group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]) {
  const runs = tunnelLightRuns(spline);
  if (!runs.length) return;
  const radius = spline.halfWidth + 2.4;
  const height = 0.72 * radius;
  const lensY = Math.sqrt(radius * radius - TUNNEL_LENS_OFFSET ** 2) * 0.72 - 0.20;
  const map = createConcreteTexture();
  // The concrete scan has grime on just one edge. Mirror successive
  // panels so that the grime never jumps at a texture wrap.
  map.wrapT = THREE.MirroredRepeatWrapping;
  resources.push(map);
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const fixtures: THREE.Matrix4[] = [], fans: THREE.Matrix4[] = [];

  // Section profile in local road coordinates. Side channels are cast into
  // the lining, with a recessed drain, emergency strip and two cable shelves.
  const section: [number, number, number][] = [];
  const side: [number, number, number][] = [
    [radius - 1.35, -0.4, 0.3], [radius - 1.35, 0.32, 0.8],
    [radius - 1.03, 0.32, 0.34], [radius - 0.97, 0.20, 0.1],
    [radius - 0.84, 0.32, 0.38], [radius, 0.32, 0.75],
    [radius - 0.16, 1.87, 0.6], [radius - 0.17, 1.9, -1],
    [radius - 0.18, 2.01, -1], [radius - 0.19, 2.04, 0.8],
    [radius - 0.64, 3.0, 0.9], [radius - 1.15, 3.0, 0.14],
    [radius - 1.15, 3.21, 0.46], [radius - 0.70, 3.21, 0.2],
    [radius - 0.83, 3.55, 0.42], [radius - 1.25, 3.55, 0.12],
    [radius - 1.25, 3.72, 0.53], [radius - 0.92, 3.72, 0.21],
  ];
  section.push(...side);
  const arc = Math.asin(4 / height);
  for (let i = 0; i <= 20; i++) {
    const a = arc + (Math.PI - 2 * arc) * i / 20;
    const x = Math.cos(a) * radius;
    const light = Math.exp(-0.26 * (Math.abs(x) - TUNNEL_LENS_OFFSET) ** 2);
    section.push([x, Math.sin(a) * height, 0.68 + light * 2.2]);
  }
  for (const [x, y, shade] of side.reverse()) section.push([-x, y, shade]);
  const inner = section.length;
  // Use a simple outer shell. Seal the portals against the detailed
  // inner ring, omitting hidden copies of the cable trays and drainage lips.
  const outer = [0, 10];
  for (let i = side.length; i < inner - side.length; i += 2) outer.push(i);
  outer.push(inner - 11, inner - 1);
  for (const i of outer) {
    const [x, y] = section[i];
    const outerX = (radius + 1.6) * Math.sqrt(Math.max(0, 1 - (y / height) ** 2));
    section.push([Math.sign(x) * outerX, y * 1.12, 0.28]);
  }
  function quad(a: number, b: number, c: number, d: number) {
    indices.push(a, b, c, c, b, d);
  }
  const pos = new THREE.Vector3();
  for (const { start, count, pitch } of runs) {
    for (let row = 0; row <= count * 2; row++) {
      const frame = spline.getFrameAtDistance(start + row * pitch * 0.5);
      const { right, up, tangent } = frame;
      const base = positions.length / 3;
      const atLens = row % 2 === 1;
      for (let j = 0; j < section.length; j++) {
        const [x, y, shade] = section[j];
        pos.copy(frame.pos).addScaledVector(right, x).addScaledVector(up, y);
        positions.push(pos.x, pos.y, pos.z);
        const u = Math.atan2(y / height, x / radius) * radius;
        uvs.push(u / 12, row * 0.125);
        const l = shade * (atLens ? 1.1 : 0.65);
        if (shade < 0) colors.push(atLens ? 18 : 5, atLens ? 4.2 : 1.1, 0.12);
        else colors.push(l * 0.83, l * 0.92, l);
        const k = base + j;
        if (j === 0 || j === inner) continue;
        if (row > 0) quad(k - 1, k, k - section.length - 1, k - section.length);
      }
      if (row === 0 || row === count * 2) {
        for (let k = 1; k < outer.length; k++) {
          const a = base + inner + k;
          for (let j = outer[k - 1]; j < outer[k]; j++) indices.push(a - 1, base + j, base + j + 1);
          indices.push(a - 1, base + outer[k], a);
        }
      }
      if (!atLens) continue;
      const basis = new THREE.Matrix4().makeBasis(right, up, tangent.clone().negate());
      for (const sign of [-1, 1]) {
        pos.copy(frame.pos).addScaledVector(right, sign * TUNNEL_LENS_OFFSET).addScaledVector(up, lensY);
        fixtures.push(basis.clone().scale(new THREE.Vector3(0.42, 0.46, pitch * 0.61)).setPosition(pos));
      }
      if (row % 12 === 5) fans.push(basis.setPosition(pos.copy(frame.pos).addScaledVector(up, height - 0.87)));
    }
  }
  const lining = new THREE.BufferGeometry();
  lining.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lining.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  lining.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  lining.setIndex(indices);
  const shell = new THREE.Mesh(lining, new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide }));
  shell.name = 'urban_vault';
  const style = getStreetLightStyle(spline.config.theme);
  const strips = new THREE.InstancedMesh(new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(style.lensColor).multiplyScalar(3.8) }), fixtures.length);
  strips.name = 'tunnel_lenses';
  const halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(4, 2),
    createStreetLightHaloMaterial({ ...style, intensity: 0.48 }), fixtures.length);
  halos.name = 'tunnel_halos';
  fixtures.forEach((m, i) => {
    strips.setMatrixAt(i, m);
    halos.setMatrixAt(i, m);
  });
  const fanMap = ventilationTexture();
  resources.push(fanMap);
  const vents = ventilationHousing(fans.length, fanMap);
  vents.name = 'tunnel_vents';
  fans.forEach((m, i) => vents.setMatrixAt(i, m));
  for (const mesh of [shell, strips, halos, vents]) {
    group.add(mesh);
    resources.push(mesh.geometry, mesh.material);
  }
}

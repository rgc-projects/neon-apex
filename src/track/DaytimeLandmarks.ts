import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from '../utils/math';
import type { DaytimeSurface, WorldResources } from './DaytimeTerrain';

export function vertexTint(geo: THREE.BufferGeometry, tint: number) {
  const p = geo.getAttribute('position');
  const color = new THREE.Color(tint);
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) color.toArray(colors, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// The lowest ring conforms to the actual triangles. Ridges line up through
// successive ledges, while narrow gullies cut deeper into the softer beds.
export function sandstone(surface: DaytimeSurface, x: number, z: number, radius: number,
  height: number, phase: number, pillar = false) {
  const profile = pillar
    ? [[1, 0], [0.95, 0.16], [0.79, 0.27], [0.74, 0.64], [0.68, 0.71], [0.72, 0.93], [0.64, 1], [0, 1]]
    : [[1, 0], [0.87, 0.18], [0.75, 0.29], [0.71, 0.49], [0.62, 0.53], [0.54, 0.61],
        [0.53, 0.87], [0.49, 0.9], [0.5, 0.97], [0.44, 1], [0, 1]];
  const geo = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), pillar ? 22 : 40);
  const p = geo.getAttribute('position');
  const base = surface.height(x, z);
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i);
    const a = Math.floor(i / profile.length) * 2 * Math.PI / geo.parameters.segments;
    const flute = 0.08 * Math.sin(5 * a + phase) + 0.05 * Math.sin(11 * a - phase + t)
      - 0.1 * Math.pow(Math.abs(Math.sin(a * 7 + phase)), 8);
    const u = p.getX(i) * radius * (1 + flute);
    const v = p.getZ(i) * radius * (0.89 + flute);
    const ground = surface.height(x + u, z + v) - base;
    const top = height * (1 + 0.023 * Math.sin(a * 3 + phase) * profile[i % profile.length][0]);
    p.setXYZ(i, u, ground * (1 - t) + top * t, v);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(vertexTint(geo, 0xffe4d6), surface.material);
}

export function saguaroGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const stem = (points: number[][], radius: number) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
    const geo = new THREE.TubeGeometry(curve, 9, radius, 16);
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const center = curve.getPointAt(Math.floor(i / 17) / 9);
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      v.lerp(center, (i % 17) % 2 === 0 ? 0.16 : 0.0);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    const tip = curve.getPoint(1);
    const cap = new THREE.SphereGeometry(radius, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    parts.push(geo, cap.translate(tip.x, tip.y, 0));
  };
  stem([[0, 0], [0.012, 0.47], [0, 0.95]], 0.067);
  for (const side of [-1, 1]) {
    const h = side < 0 ? 0.32 : 0.46;
    stem([[0, h], [side * 0.22, h + 0.02], [side * 0.31, h + 0.11], [side * 0.31, h + 0.35]], 0.052);
  }
  const result = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  return result;
}

export function palmGeometry() {
  const rings: THREE.Vector2[] = [];
  for (let j = 0; j <= 18; j++) {
    const t = j / 18, r = 0.035 - 0.016 * t;
    rings.push(new THREE.Vector2(r, t), new THREE.Vector2(r * 1.17, t + 0.013));
  }
  const trunk = new THREE.LatheGeometry(rings, 8);
  const p = trunk.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + 0.13 * p.getY(i) ** 2);
  trunk.computeVertexNormals();
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  for (let j = 0; j < 10; j++) {
    const a = 2.4 * j, c = Math.cos(a), s = Math.sin(a);
    const shade = new THREE.Color(j % 2 ? 0x5e8030 : 0x315e2a);
    const add = (t: number, side: number, width: number) => {
      const d = t * (0.52 - 0.015 * j);
      vertices.push(0.13 + c * d - s * side, 1 + t * (0.52 + 0.027 * j) - 0.82 * t * t - width, s * d + c * side);
      colors.push(shade.r * (0.85 + t), shade.g * (0.85 + t), shade.b);
    };
    for (let i = 0; i < 12; i++) {
      const t = i / 12, w = 0.092 * Math.sin(Math.PI * (0.06 + t * 0.94));
      for (const sign of [-1, 1]) {
        const k = vertices.length / 3;
        add(t, 0, 0);
        add(t + 1 / 12, 0, 0);
        add(t + 0.14, sign * w, w * 0.65);
        add(t + 0.09, sign * w, w * 0.68);
        indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  leaves.setIndex(indices);
  leaves.computeVertexNormals();
  return { trunk, leaves };
}

export function fujiGeometry(land: DaytimeSurface, base: THREE.Vector3) {
  const profile = Array.from({ length: 34 }, (_, j) => {
    const t = j / 33;
    return new THREE.Vector2(86 + 663 * (1 - t ** 0.72), 760 * t);
  });
  profile.push(new THREE.Vector2(48, 739), new THREE.Vector2(0, 730));
  const geo = new THREE.LatheGeometry(profile, 128);
  const p = geo.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  const snow = new THREE.Color(0xf6f9ff), rock = new THREE.Color(0x334a74);
  for (let i = 0; i < p.count; i++) {
    const a = Math.floor(i / profile.length) * Math.PI / 64;
    const t = p.getY(i) / 760;
    const ridge = Math.cos(18 * a + t * 3) + 0.52 * Math.sin(41 * a - t * 2) + 0.28 * Math.sin(59 * a);
    const r = 1 + 0.047 * ridge * Math.sin(t * 2.9);
    const y = p.getY(i) + 6 * t * Math.sin(9 * a) * Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) / 60);
    const x = p.getX(i) * r, z = p.getZ(i) * r;
    p.setXYZ(i, x, t === 0 ? land.height(base.x + x, base.z + z) - base.y : y, z);
    const line = 466 + 50 * ridge + 29 * Math.sin(7 * a + 1.3 * ridge);
    rock.clone().lerp(snow, smoothstep(line - 27, line + 22, y)).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function mistTexture(rand: () => number) {
  if (typeof document === 'undefined') return new THREE.Texture();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 68; i++) {
    const a = rand() * Math.PI * 2, d = rand() * 85;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, 32 + rand() * (94 - d));
    gradient.addColorStop(0, 'rgba(255,255,255,0.35)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(canvas);
}

// Batch static pieces within a single landmark. Ground contacts stay separate
// for the surface audit and animated subgroups keep their local transforms.
export function batchLandmark(parent: THREE.Group, resources: WorldResources) {
  const sets = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of parent.children) {
    if (!(child instanceof THREE.Mesh) || child.name || child.material.transparent) continue;
    if (!sets.has(child.material)) sets.set(child.material, []);
    sets.get(child.material)!.push(child);
  }
  for (const [material, parts] of sets) {
    if (parts.length < 2) continue;
    const geometries = parts.map(part => {
      part.updateMatrix();
      return part.geometry.clone().applyMatrix4(part.matrix);
    });
    const combined = mergeGeometries(geometries);
    geometries.forEach(geo => geo.dispose());
    resources.push(combined);
    parent.remove(...parts);
    parent.add(new THREE.Mesh(combined, material));
  }
}

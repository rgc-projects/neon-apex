import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TrackTheme } from '../../types';
import { createSeededRandom } from '../../utils/math';
import { resolveTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import type { AerialPerspectiveConfig } from '../world/AerialPerspective';
import type { TrafficLaneSegment } from './CityStreetLayout';

export interface CityTrafficOptions {
  lanes: readonly TrafficLaneSegment[];
  aerial: AerialPerspectiveConfig;
  theme: TrackTheme;
  entryMobile: boolean;
  maxVehicles?: number;
  name?: string;
}

export interface CityTrafficResult {
  mesh: THREE.InstancedMesh;
  update: (elapsed: number) => void;
  vehicleCount: number;
}

/**
 * Build one compact canonical distant-vehicle light cluster (+Z = forward travel direction):
 * - Twin warm-white headlights + subtle forward ground glow cone
 * - Twin crimson-red taillights + subtle trailing streak
 * Vertex color channel stores RGB emission tint.
 */
function buildVehicleLightGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const pushBox = (w: number, h: number, l: number, x: number, y: number, z: number, r: number, g: number, b: number) => {
    const raw = new THREE.BoxGeometry(w, h, l);
    raw.translate(x, y, z);
    const geo = raw.index ? raw.toNonIndexed() : raw;
    if (geo !== raw) raw.dispose();
    const n = geo.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = r;
      col[i * 3 + 1] = g;
      col[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(geo);
  };

  // Dark subtle car chassis silhouette connecting front & rear lights
  pushBox(1.85, 0.95, 4.1, 0, 0.65, 0, 0.04, 0.05, 0.07);
  // Twin warm-white headlights (+Z front)
  pushBox(0.46, 0.3, 0.35, -0.68, 0.72, 2.08, 1.35, 1.24, 0.98);
  pushBox(0.46, 0.3, 0.35, 0.68, 0.72, 2.08, 1.35, 1.24, 0.98);
  // Forward soft headlight road wash strip
  pushBox(1.9, 0.08, 3.6, 0, 0.16, 3.9, 0.48, 0.44, 0.34);
  // Twin crimson-red taillights (-Z rear)
  pushBox(0.52, 0.28, 0.32, -0.66, 0.76, -2.06, 1.45, 0.16, 0.11);
  pushBox(0.52, 0.28, 0.32, 0.66, 0.76, -2.06, 1.45, 0.16, 0.11);
  // Trailing red light reflection ribbon on lower street asphalt
  pushBox(1.65, 0.08, 3.2, 0, 0.15, -3.7, 0.45, 0.05, 0.035);

  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!merged) throw new Error('Failed to build CityTrafficTrails geometry');
  return merged;
}

/**
 * Single-draw-call GPU vertex-animated distant city street traffic.
 * Zero per-vehicle CPU updates per frame — only the shared `uTime` uniform advances.
 */
export function buildCityTrafficTrails(
  opts: CityTrafficOptions,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): CityTrafficResult | null {
  const { lanes, aerial, theme, entryMobile } = opts;
  if (lanes.length === 0) return null;

  const targetCount = opts.maxVehicles ?? (entryMobile ? 120 : 380);
  const rand = createSeededRandom(20260319);

  // Allocate vehicles proportionally to lane length
  const totalLen = lanes.reduce((sum, l) => sum + l.length, 0);
  if (totalLen <= 1) return null;

  const origins: number[] = [];
  const dirs: number[] = [];
  const metas: number[] = [];

  for (const lane of lanes) {
    const share = Math.max(1, Math.round((lane.length / totalLen) * targetCount));
    const spacing = lane.length / share;
    for (let k = 0; k < share; k++) {
      if (origins.length / 3 >= targetCount) break;
      const speed = 9.0 + rand() * 13.0; // 9 - 22 m/s realistic urban avenue flow
      const phase = (k + rand() * 0.65) * spacing;
      origins.push(lane.x0, lane.y + 0.08, lane.z0);
      dirs.push(lane.dx, lane.dz, lane.length, speed);
      metas.push(phase, 0.85 + rand() * 0.35, lane.laneSign, 0);
    }
    if (origins.length / 3 >= targetCount) break;
  }

  const count = origins.length / 3;
  if (count === 0) return null;

  const geo = buildVehicleLightGeometry();
  geo.setAttribute('aRouteOrigin', new THREE.InstancedBufferAttribute(new Float32Array(origins), 3));
  geo.setAttribute('aRouteDir', new THREE.InstancedBufferAttribute(new Float32Array(dirs), 4));
  geo.setAttribute('aTrafficMeta', new THREE.InstancedBufferAttribute(new Float32Array(metas), 4));

  const ceiling = resolveTrackPhotometry(theme).budget.signageEmissionCeilingY * 0.88;
  const knee = ceiling * 0.65;
  const timeUniform = { value: 0 };

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: timeUniform,
      uTrafficLimit: { value: new THREE.Vector2(knee, ceiling) },
      uMistColor: { value: new THREE.Color(aerial.mistColor) },
      uAerialRange: { value: new THREE.Vector3(aerial.nearStart, aerial.farEnd, aerial.maxDensity) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aRouteOrigin;
      attribute vec4 aRouteDir;
      attribute vec4 aTrafficMeta;
      uniform float uTime;
      uniform vec3 uAerialRange;
      varying vec3 vColor;
      varying float vFade;
      varying float vMist;

      void main() {
        float routeLen = max(aRouteDir.z, 1.0);
        float speed = aRouteDir.w;
        float travel = mod(speed * uTime + aTrafficMeta.x, routeLen);

        // Smooth endpoint fade so vehicles never pop at corridor ends
        float edgeFade = smoothstep(0.0, 16.0, travel) * smoothstep(0.0, 16.0, routeLen - travel);

        // Rotate local vehicle geometry (+Z forward) to align with lane direction (dx, dz)
        vec2 fwd = aRouteDir.xy;
        vec2 right = vec2(fwd.y, -fwd.x);
        vec3 localP = position;
        localP.z *= aTrafficMeta.y;
        vec3 worldP = aRouteOrigin;
        worldP.x += fwd.x * travel + right.x * localP.x + fwd.x * localP.z;
        worldP.y += localP.y;
        worldP.z += fwd.y * travel + right.y * localP.x + fwd.y * localP.z;

        vec4 mvPos = viewMatrix * vec4(worldP, 1.0);
        float dist = length(mvPos.xyz);
        // Distance filter prevents subpixel distant sparkle
        float distFade = 1.0 - smoothstep(420.0, 760.0, dist);
        vMist = smoothstep(uAerialRange.x, uAerialRange.y, dist) * uAerialRange.z;
        vFade = edgeFade * distFade;
        vColor = color;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      ${PHOTOMETRY_GLSL}
      uniform vec2 uTrafficLimit;
      uniform vec3 uMistColor;
      varying vec3 vColor;
      varying float vFade;
      varying float vMist;

      void main() {
        if (vFade < 0.02) discard;
        vec3 lit = limitLuminance(vColor * vFade, uTrafficLimit.x, uTrafficLimit.y);
        vec3 finalRgb = mix(lit, uMistColor, vMist * 0.72);
        gl_FragColor = vec4(finalRgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
    depthTest: true,
    depthWrite: true,
  });
  mat.userData.preserveShader = true;

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = (opts.name ?? 'urban') + '_traffic';
  // Disable per-instance frustum culling since GPU vertex shader moves instances along routes
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const id = new THREE.Matrix4();
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, id);

  group.add(mesh);
  resources.push(geo, mat);

  return {
    mesh,
    vehicleCount: count,
    update: (elapsed: number) => {
      timeUniform.value = elapsed;
    },
  };
}

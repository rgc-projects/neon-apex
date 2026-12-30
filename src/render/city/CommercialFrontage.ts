import * as THREE from 'three';
import type { TrackSpline } from '../../track/TrackSpline';
import type { TrackTheme } from '../../types';
import { createSeededRandom } from '../../utils/math';
import { resolveTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';
import type { CitySite } from './CitySkyline';
import { getCommercialAtlasTexture } from './InteriorAtlas';

export interface CommercialFrontageOptions {
  spline: TrackSpline;
  sites: readonly CitySite[];
  aerial: AerialPerspectiveConfig;
  theme: TrackTheme;
  entryMobile: boolean;
  name?: string;
}

interface SignPlacement {
  matrix: THREE.Matrix4;
  tileIndex: number;
  intensity: number;
  isBillboard: boolean;
}

function nearestTrackPoint(spline: TrackSpline, x: number, z: number): { dist: number; tx: number; tz: number; ty: number } {
  let bestD2 = Infinity;
  let tx = 0;
  let tz = 0;
  let ty = 0;
  for (let i = 0; i < spline.samples.length; i += 2) {
    const p = spline.samples[i].pos;
    const dx = p.x - x;
    const dz = p.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      tx = p.x;
      tz = p.z;
      ty = p.y;
    }
  }
  return { dist: Math.sqrt(bestD2), tx, tz, ty };
}

/**
 * Single-draw-call instanced commercial architecture layer:
 * double-height podium storefronts, vertical Tokyo blade signs, financial identity panels,
 * and restrained editorial LED billboards (1 max per 95m block, zero strobe, PhotometrySpec-capped).
 */
export function buildCommercialFrontage(
  opts: CommercialFrontageOptions,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): THREE.InstancedMesh | null {
  const { spline, sites, aerial, theme, entryMobile } = opts;
  const placements: SignPlacement[] = [];
  const billboardPositions: { x: number; z: number }[] = [];

  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const faceNormal = new THREE.Vector3();

  for (const site of sites) {
    const near = nearestTrackPoint(spline, site.x, site.z);
    // Only dress roadside & mid-ground urban blocks (22m - 215m from centerline)
    if (near.dist < 22 || near.dist > 215) continue;

    const rand = createSeededRandom(
      Math.imul(Math.round(site.x * 37), 73856093) ^ Math.imul(Math.round(site.z * 37), 19349663) ^ 0x51a7
    );
    // Treat ~24% of eligible roadside buildings with commercial frontage
    if (rand() > 0.24) continue;

    // Pick the building face pointing most directly toward the nearest track segment
    const yaw = site.yaw ?? 0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const toTrackX = near.tx - site.x;
    const toTrackZ = near.tz - site.z;
    // Transform toTrack into building local space
    const localX = toTrackX * cosY - toTrackZ * sinY;
    const localZ = toTrackX * sinY + toTrackZ * cosY;

    let faceSpan: number;
    let faceHalfDepth: number;
    let localNx = 0;
    let localNz = 0;
    if (Math.abs(localX) / Math.max(site.width, 1) >= Math.abs(localZ) / Math.max(site.depth, 1)) {
      localNx = localX >= 0 ? 1 : -1;
      faceSpan = site.depth;
      faceHalfDepth = site.width * 0.5;
    } else {
      localNz = localZ >= 0 ? 1 : -1;
      faceSpan = site.width;
      faceHalfDepth = site.depth * 0.5;
    }

    // World outward face normal
    faceNormal.set(localNx * cosY + localNz * sinY, 0, -localNx * sinY + localNz * cosY).normalize();
    const faceYaw = Math.atan2(faceNormal.x, faceNormal.z);
    q.setFromAxisAngle(up, faceYaw);

    const podiumH = Math.min(site.height * 0.22, 11);
    const offsetOut = faceHalfDepth + 0.18;
    const fx = site.x + faceNormal.x * offsetOut;
    const fz = site.z + faceNormal.z * offsetOut;

    // 1. Double-height podium retail storefront or financial identity header
    const isFinancial = !!site.financial || site.height > 95;
    const storeTile = isFinancial ? 8 + Math.floor(rand() * 4) : Math.floor(rand() * 4);
    const storeW = Math.min(faceSpan * 0.62, isFinancial ? 16 : 18);
    const storeH = isFinancial ? 4.2 : Math.min(podiumH * 0.72, 6.8);
    const storeY = site.y + (isFinancial ? podiumH - storeH * 0.5 - 0.6 : storeH * 0.5 + 0.6);
    pos.set(fx, storeY, fz);
    s.set(storeW, storeH, 1);
    placements.push({
      matrix: new THREE.Matrix4().compose(pos, q, s),
      tileIndex: storeTile,
      intensity: isFinancial ? 0.78 : 0.85,
      isBillboard: false,
    });

    // 2. Vertical architectural blade sign or selective editorial LED billboard (max 1 per 95m block)
    const canPlaceBillboard =
      site.height >= 42 &&
      !billboardPositions.some((b) => Math.hypot(b.x - site.x, b.z - site.z) < 95);

    if (canPlaceBillboard && rand() < 0.45) {
      billboardPositions.push({ x: site.x, z: site.z });
      const bbW = Math.min(faceSpan * 0.54, 15.5);
      const bbH = Math.min(10.5, site.height * 0.24);
      // Place cleanly above elevated highway deck sightline without blocking road signs
      const bbY = Math.max(site.y + podiumH + bbH * 0.5 + 3.5, Math.min(site.y + site.height * 0.55, near.ty + 18));
      if (bbY + bbH * 0.5 < site.y + site.height - 2) {
        pos.set(fx, bbY, fz);
        s.set(bbW, bbH, 1);
        placements.push({
          matrix: new THREE.Matrix4().compose(pos, q, s),
          tileIndex: 12 + Math.floor(rand() * 4),
          intensity: 0.92,
          isBillboard: true,
        });
      }
    } else if (site.height >= 28 && rand() < 0.65) {
      // Vertical Tokyo blade sign mounted near facade edge
      const bladeW = 3.2;
      const bladeH = Math.min(13.5, site.height * 0.32);
      const bladeY = Math.max(site.y + podiumH + bladeH * 0.5 + 2.0, Math.min(site.y + site.height * 0.5, near.ty + 14));
      if (bladeY + bladeH * 0.5 < site.y + site.height - 2) {
        const rightX = Math.cos(faceYaw);
        const rightZ = -Math.sin(faceYaw);
        const edgeSide = rand() < 0.5 ? -1 : 1;
        const alongEdge = edgeSide * (faceSpan * 0.34);
        pos.set(fx + rightX * alongEdge, bladeY, fz + rightZ * alongEdge);
        s.set(bladeW, bladeH, 1);
        placements.push({
          matrix: new THREE.Matrix4().compose(pos, q, s),
          tileIndex: 4 + Math.floor(rand() * 4),
          intensity: 0.88,
          isBillboard: false,
        });
      }
    }
  }

  if (placements.length === 0) return null;

  const geo = new THREE.PlaneGeometry(1, 1);
  const tileMeta = new Float32Array(placements.length * 4);
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    tileMeta[i * 4] = p.tileIndex % 4;
    tileMeta[i * 4 + 1] = Math.floor(p.tileIndex / 4);
    tileMeta[i * 4 + 2] = p.intensity;
    tileMeta[i * 4 + 3] = p.isBillboard ? 1 : 0;
  }
  geo.setAttribute('aSignTile', new THREE.InstancedBufferAttribute(tileMeta, 4));

  const atlas = getCommercialAtlasTexture(entryMobile);
  const ceiling = resolveTrackPhotometry(theme).budget.signageEmissionCeilingY;
  const knee = ceiling * 0.68;

  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCommercialAtlas = { value: atlas };
    shader.uniforms.uSignLimit = { value: new THREE.Vector2(knee, ceiling) };
    shader.vertexShader =
      `attribute vec4 aSignTile;\nvarying vec4 vSignTile;\nvarying vec2 vSignUv;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvSignTile = aSignTile;\nvSignUv = uv;`
      );
    shader.fragmentShader =
      `${PHOTOMETRY_GLSL}\nuniform sampler2D uCommercialAtlas;\nuniform vec2 uSignLimit;\nvarying vec4 vSignTile;\nvarying vec2 vSignUv;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `vec2 padUv = mix(vec2(0.025), vec2(0.975), vec2(vSignUv.x, 1.0 - vSignUv.y));
         vec2 atlasUv = (vSignTile.xy + padUv) * 0.25;
         vec3 signRgb = texture2D(uCommercialAtlas, atlasUv).rgb * vSignTile.z;
         diffuseColor.rgb = limitLuminance(signRgb, uSignLimit.x, uSignLimit.y);`
      );
  };
  applyAerialPerspective(mat, aerial, undefined, 'commercial_frontage_v1');

  const mesh = new THREE.InstancedMesh(geo, mat, placements.length);
  mesh.name = (opts.name ?? 'urban') + '_commercial';
  mesh.renderOrder = 2;
  placements.forEach((p, i) => mesh.setMatrixAt(i, p.matrix));
  group.add(mesh);
  resources.push(geo, mat);
  return mesh;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { scaleColorToLuminance } from '../lighting/PhotometryShader';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';

export interface BayshoreTowerOptions {
  x: number;
  y: number;
  z: number;
  height?: number;
  aerial: AerialPerspectiveConfig;
}

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _scale = new THREE.Vector3();

function strutBetween(a: THREE.Vector3, b: THREE.Vector3, radius: number, radialSegs = 6): THREE.BufferGeometry {
  _dir.subVectors(b, a);
  const len = _dir.length();
  _mid.addVectors(a, b).multiplyScalar(0.5);
  _dir.divideScalar(Math.max(len, 1e-4));
  _quat.setFromUnitVectors(_up, _dir);
  _scale.set(radius, len, radius);
  _mat.compose(_mid, _quat, _scale);
  const geo = new THREE.CylinderGeometry(1, 1, 1, radialSegs, 1, false);
  geo.applyMatrix4(_mat);
  return geo;
}

function tintGeometry(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();
  const count = nonIndexed.getAttribute('position').count;
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return nonIndexed;
}

/**
 * Original ~260m Tokyo Bayshore illuminated steel lattice landmark tower.
 * Built in exactly 2 opaque batches (steel lattice + calibrated architectural illumination)
 * and < 9,000 triangles so it reads crisply across the bay from both forward & reverse cameras.
 */
export function buildBayshoreTower(
  opts: BayshoreTowerOptions,
  group: THREE.Group,
  resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): { steel: THREE.Mesh; lights: THREE.Mesh; triangles: number } {
  const totalH = opts.height ?? 260;
  const spireBaseH = totalH * 0.74; // ~192m main lattice, ~68m tapered broadcast spire
  const deck1H = totalH * 0.43; // ~112m main observation deck
  const deck2H = totalH * 0.72; // ~187m upper sky observatory

  // Graceful hyperbolic-exponential profile (inspired by Japanese steel lattice towers)
  const halfSpanAt = (y: number): number => {
    const t = Math.max(0, Math.min(1, y / spireBaseH));
    return 2.6 + 15.6 * Math.pow(1 - t, 1.95);
  };

  const steelParts: THREE.BufferGeometry[] = [];
  const lightParts: THREE.BufferGeometry[] = [];

  const steelDark = new THREE.Color(0x5a6475);
  const steelWarm = new THREE.Color(0x9a6d52);
  const steelWhite = new THREE.Color(0xc2ccd8);

  // Calibrated architectural lighting (PhotometrySpec urban signage/landmark ceiling <= 1.20)
  const warmFlood = scaleColorToLuminance(0xff9c4a, 0.98);
  const champagneGlow = scaleColorToLuminance(0xffe7c2, 1.08);
  const skyDeckGlow = scaleColorToLuminance(0x9be2ff, 0.92);
  const aviationRed = scaleColorToLuminance(0xff2a20, 1.15);

  const levels = 14;
  const ringPts = (y: number): THREE.Vector3[] => {
    const r = halfSpanAt(y);
    return [
      new THREE.Vector3(-r, y, -r),
      new THREE.Vector3(r, y, -r),
      new THREE.Vector3(r, y, r),
      new THREE.Vector3(-r, y, r),
    ];
  };

  // 1. Base architectural plinth & 4 foundation piers grounded flush at y = 0
  const baseRing = ringPts(0);
  for (const p of baseRing) {
    const pier = new THREE.BoxGeometry(3.8, 12, 3.8);
    pier.translate(p.x, 6, p.z);
    steelParts.push(tintGeometry(pier, steelDark));
  }
  // Low-rise visitor pavilion tucked inside the 4 legs
  const hall = new THREE.BoxGeometry(19, 10, 19);
  hall.translate(0, 5, 0);
  steelParts.push(tintGeometry(hall, steelDark));
  const hallGlow = new THREE.BoxGeometry(19.4, 2.2, 19.4);
  hallGlow.translate(0, 7.6, 0);
  lightParts.push(tintGeometry(hallGlow, champagneGlow));

  // 2. Sweeping 4 corner legs + cross-braced X-trusses per bay (anchored inside foundation piers at y >= 1m)
  for (let lv = 0; lv < levels; lv++) {
    const y0 = lv === 0 ? 1.0 : (lv / levels) * spireBaseH;
    const y1 = ((lv + 1) / levels) * spireBaseH;
    const p0 = ringPts(y0);
    const p1 = ringPts(y1);
    const legR = 0.85 - (lv / levels) * 0.48;
    const braceR = 0.34 - (lv / levels) * 0.16;
    // Iconic alternating warm-vermilion & white painted steel bands
    const bandColor = lv % 3 === 1 ? steelWhite : steelWarm;

    for (let c = 0; c < 4; c++) {
      const next = (c + 1) % 4;
      // Main corner leg
      steelParts.push(tintGeometry(strutBetween(p0[c], p1[c], legR, 6), bandColor));
      // Horizontal ring beam
      steelParts.push(tintGeometry(strutBetween(p1[c], p1[next], braceR * 1.15, 5), bandColor));
      // Diagonal X-bracing on each face
      steelParts.push(tintGeometry(strutBetween(p0[c], p1[next], braceR, 4), bandColor));
      steelParts.push(tintGeometry(strutBetween(p0[next], p1[c], braceR, 4), bandColor));
    }

    // Subtle vertical corner architectural uplight strips along legs
    if (lv >= 1 && lv < levels - 1) {
      for (let c = 0; c < 4; c++) {
        const a = p0[c].clone().multiplyScalar(0.95);
        a.y = y0 + 0.6;
        const b = p1[c].clone().multiplyScalar(0.95);
        b.y = y1 - 0.6;
        lightParts.push(tintGeometry(strutBetween(a, b, 0.24, 4), lv % 2 === 0 ? warmFlood : champagneGlow));
      }
    }
  }

  // 3. Lower Main Observation Deck (~112m) & Upper Sky Observatory (~187m)
  const addDeck = (y: number, span: number, deckH: number, glowCol: THREE.Color) => {
    const body = new THREE.BoxGeometry(span, deckH, span);
    body.translate(0, y, 0);
    steelParts.push(tintGeometry(body, steelDark));

    const crown = new THREE.BoxGeometry(span * 1.06, 1.4, span * 1.06);
    crown.translate(0, y + deckH * 0.5 + 0.7, 0);
    steelParts.push(tintGeometry(crown, steelWhite));

    const windowBand = new THREE.BoxGeometry(span * 1.02, deckH * 0.52, span * 1.02);
    windowBand.translate(0, y, 0);
    lightParts.push(tintGeometry(windowBand, glowCol));

    const collar = new THREE.BoxGeometry(span * 1.08, 0.9, span * 1.08);
    collar.translate(0, y - deckH * 0.5 - 0.45, 0);
    lightParts.push(tintGeometry(collar, warmFlood));
  };

  addDeck(deck1H, halfSpanAt(deck1H) * 2.45, 11.5, champagneGlow);
  addDeck(deck2H, halfSpanAt(deck2H) * 2.65, 8.5, skyDeckGlow);

  // 4. Tapered illuminated broadcast spire reaching full 260m height
  const spireLen = totalH - spireBaseH;
  const spireLower = new THREE.CylinderGeometry(1.15, 2.55, spireLen * 0.58, 8);
  spireLower.translate(0, spireBaseH + spireLen * 0.29, 0);
  steelParts.push(tintGeometry(spireLower, steelWhite));

  const spireUpper = new THREE.CylinderGeometry(0.28, 1.12, spireLen * 0.42, 8);
  spireUpper.translate(0, spireBaseH + spireLen * 0.79, 0);
  steelParts.push(tintGeometry(spireUpper, steelWarm));

  // Crisp glowing beacon bands along spire + red aviation warning beacon at tip
  for (const frac of [0.22, 0.55, 0.82]) {
    const ring = new THREE.CylinderGeometry(1.5 - frac * 0.95, 1.5 - frac * 0.95, 1.6, 8);
    ring.translate(0, spireBaseH + spireLen * frac, 0);
    lightParts.push(tintGeometry(ring, frac > 0.7 ? aviationRed : champagneGlow));
  }
  const tipBeacon = new THREE.OctahedronGeometry(1.35, 1);
  tipBeacon.translate(0, totalH + 0.8, 0);
  lightParts.push(tintGeometry(tipBeacon, aviationRed));

  const steelGeo = mergeGeometries(steelParts, false);
  const lightGeo = mergeGeometries(lightParts, false);
  for (const g of steelParts) g.dispose();
  for (const g of lightParts) g.dispose();
  if (!steelGeo || !lightGeo) {
    throw new Error('Failed to merge BayshoreTower geometries');
  }

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    metalness: 0.62,
    roughness: 0.42,
  });
  applyAerialPerspective(steelMat, opts.aerial, undefined, 'bayshore_tower_steel_v1');

  const lightMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
  });
  applyAerialPerspective(lightMat, opts.aerial, undefined, 'bayshore_tower_light_v1');

  const steel = new THREE.Mesh(steelGeo, steelMat);
  steel.name = 'bayshore_tower_steel';
  steel.position.set(opts.x, opts.y, opts.z);
  steel.renderOrder = 2;

  const lights = new THREE.Mesh(lightGeo, lightMat);
  lights.name = 'bayshore_tower_lights';
  lights.position.set(opts.x, opts.y, opts.z);
  lights.renderOrder = 2;

  group.add(steel, lights);
  resources.push(steelGeo, steelMat, lightGeo, lightMat);

  const triangles = (steelGeo.getAttribute('position').count + lightGeo.getAttribute('position').count) / 3;
  return { steel, lights, triangles };
}

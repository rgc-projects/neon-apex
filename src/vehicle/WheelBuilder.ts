import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RimStyleId, TireStyleId } from '../progression/VehicleVisualLoadout';
import { sharedPartPool } from './SharedPartPool';
import type { WheelFit } from './ModelMountProfiles';

export interface WheelPartHandle {
  readonly group: THREE.Group;
  readonly geometryCount: number;
  dispose(): void;
}

export interface RimMaterials {
  rimMat: THREE.Material;
}

/** Measure once at mount, before spinning. The outer bead can be much larger than the inner bead. */
export function measureWheelFit(hub: THREE.Group, side: -1 | 1, tire: THREE.Material, disc: THREE.Material,
  caliperGroup: THREE.Group): WheelFit {
  const fit: WheelFit = { bead: Infinity, sidewallX: 0, brakeX: 0, brakeRadius: 0, supportY: [0, 0, 0] };
  hub.updateWorldMatrix(true, true);
  const inverse = hub.matrixWorld.clone().invert();
  const local = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const angles = [0, 2, 4].map(deg => THREE.MathUtils.degToRad(deg));
  const sin = angles.map(Math.sin), cos = angles.map(Math.cos);
  const measure = (mesh: THREE.Mesh, rubber: boolean) => {
    local.multiplyMatrices(inverse, mesh.matrixWorld);
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(local);
      const x = side * v.x, r = Math.hypot(v.y, v.z);
      if (rubber) {
        if (x > 0) fit.bead = Math.min(fit.bead, r);
        fit.sidewallX = Math.max(fit.sidewallX, x);
        for (let j = 0; j < 3; j++) fit.supportY[j] = Math.max(fit.supportY[j], r * cos[j] - x * sin[j]);
      } else {
        fit.brakeX = Math.max(fit.brakeX, x);
        fit.brakeRadius = Math.max(fit.brakeRadius, r);
      }
    }
  };
  hub.traverse(o => {
    if (o instanceof THREE.Mesh && (o.material === tire || o.material === disc)) measure(o, o.material === tire);
  });
  caliperGroup.traverse(o => { if (o instanceof THREE.Mesh) measure(o, false); });
  return fit;
}

function normalizeGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
  }
  g.morphAttributes = {};
  g.clearGroups();
  raw.dispose();
  return g;
}

function pushGeo(
  bucket: THREE.BufferGeometry[],
  raw: THREE.BufferGeometry,
  matrix?: THREE.Matrix4
): void {
  const g = normalizeGeo(raw);
  if (matrix) g.applyMatrix4(matrix);
  bucket.push(g);
}

function mergeBucket(
  group: THREE.Group,
  geos: THREE.BufferGeometry[],
  mat: THREE.Material,
  ownedGeos: THREE.BufferGeometry[],
  name: string
): void {
  if (geos.length === 0) return;
  if (geos.length === 1) {
    ownedGeos.push(geos[0]);
    const mesh = new THREE.Mesh(geos[0], mat);
    mesh.name = name;
    group.add(mesh);
    return;
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (merged) {
    ownedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    group.add(mesh);
  }
}

/**
 * Builds a single swappable forged rim against the measured outboard bead and brake envelope.
 * Faces outward strictly along `side * +X` (-1 = left side, +1 = right side).
 */
export function buildCustomRimPart(params: {
  style: RimStyleId;
  fit: WheelFit;
  side: -1 | 1;
  mats: RimMaterials;
}): WheelPartHandle {
  const { style, fit, side, mats } = params;
  const group = new THREE.Group();
  group.name = `custom_rim_${style}_${side < 0 ? 'L' : 'R'}`;
  const ownedGeos: THREE.BufferGeometry[] = [];

  if (style === 'stock') {
    return {
      group,
      geometryCount: 0,
      dispose() {
        group.removeFromParent();
      },
    };
  }

  const rimBucket: THREE.BufferGeometry[] = [];
  const darkBucket: THREE.BufferGeometry[] = [];
  const rimR = fit.bead;
  const width = 2 * fit.sidewallX;
  const outerFaceX = side * (fit.sidewallX - 0.004);
  const faceDepth = Math.min(0.044, fit.sidewallX - fit.brakeX - 0.010);
  const spokeCenterX = outerFaceX - side * faceDepth * 0.5;
  const six = style === 'te37-6spoke', lock = style === 'gt3-yspoke', star = style === 'deep-dish-star';
  const forged = six || lock || star;
  const hubDepth = faceDepth * (forged ? .46 : 1);
  const hubX = outerFaceX - side * (faceDepth - hubDepth / 2);
  const dish = faceDepth * 0.45 / (rimR * 0.74);

  // 1. Deep-dish outer lip torus + stepped inner barrel (open-ended cylinders rotated onto X axis)
  const lipTorus = new THREE.TorusGeometry(rimR - 0.012, 0.015, 8, 48);
  lipTorus.rotateY(Math.PI / 2);
  lipTorus.translate(outerFaceX, 0, 0);
  pushGeo(rimBucket, lipTorus);

  const innerLip = new THREE.TorusGeometry(rimR * 0.927, 0.009, 6, 40);
  innerLip.rotateY(Math.PI / 2);
  innerLip.translate(outerFaceX - side * faceDepth * 0.66, 0, 0);
  pushGeo(rimBucket, innerLip);

  // Lathed section closes both edges and winds the inside surface toward the axle.
  const inner = Math.max(rimR - 0.018, fit.brakeRadius + 0.006);
  const barrel = new THREE.LatheGeometry([
    new THREE.Vector2(rimR, -width * 0.46), new THREE.Vector2(rimR, width * 0.46),
    new THREE.Vector2(inner, width * 0.46), new THREE.Vector2(inner, -width * 0.46),
    new THREE.Vector2(rimR, -width * 0.46),
  ], 48);
  barrel.rotateZ(Math.PI / 2);
  pushGeo(darkBucket, barrel);

  // Center hub bell & center-lock anodized nut
  const hubBell = new THREE.CylinderGeometry(rimR * 0.24, rimR * 0.28, hubDepth, 24);
  hubBell.rotateZ(-side * Math.PI / 2);
  hubBell.translate(hubX, 0, 0);
  pushGeo(rimBucket, hubBell);

  const nutX = hubX + side * (hubDepth / 2 + (forged ? .006 : 0));
  const centerNut = new THREE.CylinderGeometry(rimR * (lock ? .157 : .11), rimR * (lock ? .166 : .13), .018, six ? 24 : 6);
  centerNut.rotateZ(-side * Math.PI / 2);
  centerNut.translate(nutX, 0, 0);
  pushGeo(lock ? rimBucket : darkBucket, centerNut);
  const anodized = lock ? rimBucket[rimBucket.length-1] : undefined;

  const mat4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3(1, 1, 1);

  if (forged) {
    // Loft chamfered spoke sections in radial, tangential and outboard hub space.
    // Each depth is a fraction of the measured gap from the brakes to the face.
    type Section = [radius: number, offset: number, halfWidth: number, depth: number];
    function spoke(angle: number, sections: Section[]) {
      const points: number[] = [], indices: number[] = [];
      for (const [r, offset, w, d] of sections) {
        const base = points.length / 3;
        for (const [t, h] of [[-1,0],[-1,.21],[-.7,.29],[.7,.29],[1,.21],[1,0]]) {
          points.push(outerFaceX - side * faceDepth * (1-d-h), rimR*r, rimR*(offset+t*w));
        }
        if (base) for (let i=0; i<6; i++) {
          const a = base+i, b = base+(i+1)%6;
          indices.push(a-6,b-6,a,a,b-6,b);
        }
      }
      if (side > 0) indices.reverse();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(points,3));
      geo.setIndex(indices);
      geo.rotateX(angle);
      pushGeo(rimBucket,geo);
    }
    const count = six ? 6 : 5;
    for (let i=0; i<count; i++) {
      const a = i * Math.PI * 2 / count;
      if (lock) {
        spoke(a, [[.19,0,.079,.07],[.46,0,.052,.31]]);
        for (const s of [-1,1]) spoke(a, [[.41,0,.049,.26],[.59,.113*s,.042,.46],[.89,.295*s,.034,.58]]);
      } else if (six) {
        spoke(a, [[.19,0,.096,.08],[.40,0,.103,.17],[.78,0,.084,.62],[.94,0,.108,.59]]);
      } else {
        spoke(a, [[.18,0,.15,.06],[.37,0,.13,.12],[.75,0,.054,.22],[.89,0,.074,.26]]);
      }
    }
    const step = star ? .81 : .91;
    const lip = new THREE.LatheGeometry([new THREE.Vector2(step*rimR,-faceDepth*.76),
      new THREE.Vector2(step*rimR,-faceDepth*.24), new THREE.Vector2((step+.018)*rimR,-faceDepth*.16),
      new THREE.Vector2(.958*rimR,0)].reverse(), 64);
    lip.rotateZ(-side * Math.PI / 2).translate(outerFaceX,0,0);
    pushGeo(rimBucket,lip);
    const collar = new THREE.TorusGeometry(rimR*(lock ? .18 : .14),.004,6,32);
    collar.rotateY(Math.PI / 2).translate(nutX,0,0);
    pushGeo(lock ? darkBucket : rimBucket,collar);
    const bolts = star ? 24 : six ? 6 : 0;
    for (let i=0;i<bolts;i++) {
      const a = (i+.5)*Math.PI*2/bolts, r = rimR*(star ? .86 : .195);
      const bolt = new THREE.CylinderGeometry(.005,.007,.009,6);
      bolt.rotateZ(-side*Math.PI/2).translate(star ? outerFaceX : nutX-side*.004, r*Math.cos(a),r*Math.sin(a));
      pushGeo(darkBucket,bolt);
    }
  } else if (style === 'forged-5') {
    // Deep-dish split Y-5-spoke track forged wheel
    const spokeLen = rimR * 0.72;
    const midR = rimR * 0.56;
    for (let i = 0; i < 5; i++) {
      const baseAng = (i / 5) * Math.PI * 2;
      for (const fork of [-1, 1]) {
        const ang = baseAng + fork * 0.13;
        const spoke = new THREE.BoxGeometry(faceDepth * 0.48, spokeLen, rimR * 0.095);
        // Subtle concave tilt toward center hub
        q.setFromEuler(new THREE.Euler(ang, 0, side * dish, 'XYZ'));
        vPos.set(spokeCenterX, Math.cos(ang) * midR, Math.sin(ang) * midR);
        mat4.compose(vPos, q, vScale);
        pushGeo(rimBucket, spoke, mat4);
      }
    }
  } else if (style === 'mesh-bbs') {
    // Classic 10-spoke cross-mesh motorsport wheel (20 angled slender spokes + outer bolt ring)
    const spokeLen = rimR * 0.71;
    const midR = rimR * 0.56;
    for (let i = 0; i < 10; i++) {
      const baseAng = (i / 10) * Math.PI * 2;
      for (const tilt of [-1, 1]) {
        const ang = baseAng + tilt * 0.11;
        const spoke = new THREE.BoxGeometry(faceDepth * 0.42, spokeLen, rimR * 0.055);
        q.setFromEuler(new THREE.Euler(ang + tilt * 0.18, 0, side * dish, 'XYZ'));
        vPos.set(spokeCenterX, Math.cos(ang) * midR, Math.sin(ang) * midR);
        mat4.compose(vPos, q, vScale);
        pushGeo(rimBucket, spoke, mat4);
      }
    }
    const boltRing = new THREE.TorusGeometry(rimR * 0.85, rimR * 0.022, 6, 20);
    boltRing.rotateY(Math.PI / 2);
    boltRing.translate(outerFaceX - side * faceDepth * 0.53, 0, 0);
    pushGeo(darkBucket, boltRing);
  } else if (style === 'turbofan') {
    // Le Mans retro aerodynamic cooling turbofan disc + radial vent vanes
    const fanDisc = new THREE.CylinderGeometry(rimR * 0.92, rimR * 0.88, faceDepth * 0.45, 36);
    fanDisc.rotateZ(-side * Math.PI / 2);
    fanDisc.translate(spokeCenterX, 0, 0);
    pushGeo(rimBucket, fanDisc);

    const ventRing = new THREE.TorusGeometry(rimR * 0.64, rimR * 0.04, 6, 24);
    ventRing.rotateY(Math.PI / 2);
    ventRing.translate(outerFaceX - side * 0.008, 0, 0);
    pushGeo(darkBucket, ventRing);

    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const vane = new THREE.BoxGeometry(width * 0.04, rimR * 0.24, rimR * 0.045);
      q.setFromEuler(new THREE.Euler(ang + 0.32, 0, 0, 'XYZ'));
      vPos.set(outerFaceX - side * 0.01, Math.cos(ang) * (rimR * 0.72), Math.sin(ang) * (rimR * 0.72));
      mat4.compose(vPos, q, vScale);
      pushGeo(darkBucket, vane, mat4);
    }
  } else if (style === 'cyber-blade') {
    // Futuristic directional 5-blade aero turbine rim
    const bladeLen = rimR * 0.73;
    const midR = rimR * 0.56;
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const mainBlade = new THREE.BoxGeometry(faceDepth * 0.48, bladeLen, rimR * 0.17);
      q.setFromEuler(new THREE.Euler(ang + 0.28, 0, side * dish, 'XYZ'));
      vPos.set(spokeCenterX, Math.cos(ang) * midR, Math.sin(ang) * midR);
      mat4.compose(vPos, q, vScale);
      pushGeo(rimBucket, mainBlade, mat4);

      const accentFin = new THREE.BoxGeometry(faceDepth * 0.49, bladeLen * 0.72, rimR * 0.045);
      q.setFromEuler(new THREE.Euler(ang + 0.36, 0, side * dish, 'XYZ'));
      vPos.set(spokeCenterX, Math.cos(ang + 0.14) * (rimR * 0.58), Math.sin(ang + 0.14) * (rimR * 0.58));
      mat4.compose(vPos, q, vScale);
      pushGeo(darkBucket, accentFin, mat4);
    }
  }

  for (const bucket of [rimBucket, darkBucket]) {
    for (const g of bucket) {
      const colors = new Float32Array(g.getAttribute('position').count * 3);
      colors.fill(bucket === rimBucket ? 1 : .21);
      if (g === anodized) for (let i=0;i<colors.length;i+=3) colors.set([1.8,.16,.042],i);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
  }
  mergeBucket(group, [...rimBucket, ...darkBucket], mats.rimMat, ownedGeos, 'rim_spokes');

  return {
    group,
    geometryCount: ownedGeos.length,
    dispose() {
      group.removeFromParent();
      for (const g of ownedGeos) g.dispose();
      ownedGeos.length = 0;
    },
  };
}

interface SidewallMount {
  fit: WheelFit;
  side: -1 | 1;
  steerPivot: THREE.Group;
  camberPivot: THREE.Group;
  spinPivot: THREE.Group;
}

/** A single draw for all decals; instance matrices follow the rolling hubs in yaw space. */
export function buildTireSidewallPart(style: TireStyleId, wheels: readonly SidewallMount[], low: boolean):
  WheelPartHandle & { sync(): void } {
  const group = new THREE.Group();
  group.name = 'tire_sidewalls';
  const tex = sharedPartPool.getTireSidewallTexture(style, low);
  if (!tex) return { group, geometryCount: 0, sync() {}, dispose() { group.removeFromParent(); } };

  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: style === 'racing-white' ? 0.9 : 0.96,
    depthWrite: false, toneMapped: style === 'racing-white',
  });
  const mesh = new THREE.InstancedMesh(geo, mat, wheels.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
  group.add(mesh);
  const offsets = wheels.map(({ side, fit }) => {
    // Center the texture's 0.425-radius lettering between bead and tread.
    const diameter = (fit.bead + fit.supportY[0]) / 0.85;
    return new THREE.Matrix4().makeRotationY(side * Math.PI / 2)
      .scale(new THREE.Vector3(diameter, diameter, 1)).setPosition(side * (fit.sidewallX + 0.004), 0, 0);
  });
  const matrix = new THREE.Matrix4();
  const sync = () => {
    for (let i = 0; i < wheels.length; i++) {
      const { steerPivot, camberPivot, spinPivot } = wheels[i];
      steerPivot.updateMatrix();
      camberPivot.updateMatrix();
      spinPivot.updateMatrix();
      matrix.multiplyMatrices(steerPivot.matrix, camberPivot.matrix).multiply(spinPivot.matrix).multiply(offsets[i]);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  sync();
  let disposed = false;
  return {
    group, geometryCount: 1, sync,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      mesh.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}

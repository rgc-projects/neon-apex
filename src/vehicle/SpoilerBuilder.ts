import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SpoilerId } from '../progression/VehicleVisualLoadout';
import { CarSpec } from '../types';
import { ModelMountProfile } from './ModelMountProfiles';

/**
 * Tier-3 Swappable Part Handle: owns ONLY the geometries/materials created for this slot.
 * Calling `dispose()` releases every geometry allocated by this spoiler cleanly with zero leakage
 * and never disposes shared CarModel PBR materials.
 */
export interface PartHandle {
  readonly spoilerId: SpoilerId;
  readonly group: THREE.Group;
  readonly wingBlade: THREE.Object3D | null;
  readonly wingFlap: THREE.Object3D | null;
  readonly wingBaseAngle: number;
  readonly geometryCount: number;
  dispose(): void;
}

export interface SpoilerMaterials {
  paintMat: THREE.Material;
  secondaryPaintMat: THREE.Material;
  carbonMat: THREE.Material;
  glowMat?: THREE.Material;
}

function addBoxPart(
  target: { geos: THREE.BufferGeometry[]; mat: THREE.Material },
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): void {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  );
  g.applyMatrix4(m);
  target.geos.push(g);
}

/**
 * Merge fixed components by material, keeping animated elements independent.
 */
function finalizeStaticBatches(
  group: THREE.Group,
  buckets: { geos: THREE.BufferGeometry[]; mat: THREE.Material }[],
  ownedGeos: THREE.BufferGeometry[]
): void {
  for (const b of buckets) {
    if (b.geos.length === 0) continue;
    if (b.geos.length === 1) {
      const g = b.geos[0];
      ownedGeos.push(g);
      group.add(new THREE.Mesh(g, b.mat));
    } else {
      const merged = mergeGeometries(b.geos, false);
      b.geos.forEach((g) => g.dispose());
      if (merged) {
        ownedGeos.push(merged);
        group.add(new THREE.Mesh(merged, b.mat));
      }
    }
  }
}

/**
 * Builds visual spoilers following the chassis's `wingStrategy`:
 * - `replace` (APEX-V12, KATANA-RS, ECLIPSE-EVO): distinct full silhouette swap
 * - `active-dual` (VALKYRIE-GT): preserves active biplane DRS + air-brake animation
 * - `augment` (PHANTOM-X): keeps factory built-in GLB wing and attaches clean motorsport extensions
 */
export function buildSpoilerPart(
  spec: CarSpec,
  profile: ModelMountProfile,
  spoilerId: SpoilerId,
  mats: SpoilerMaterials
): PartHandle {
  const group = new THREE.Group();
  group.name = `spoiler_${spec.id}_${spoilerId}`;
  const ownedGeos: THREE.BufferGeometry[] = [];
  const carbonBucket = { geos: [] as THREE.BufferGeometry[], mat: mats.carbonMat };
  const paintBucket = { geos: [] as THREE.BufferGeometry[], mat: mats.paintMat };
  const accentBucket = { geos: [] as THREE.BufferGeometry[], mat: mats.secondaryPaintMat };
  const glowBucket = { geos: [] as THREE.BufferGeometry[], mat: mats.glowMat ?? mats.secondaryPaintMat };

  let wingBlade: THREE.Object3D | null = null;
  let wingFlap: THREE.Object3D | null = null;
  const wing = profile.wing;
  let wingBaseAngle = wing.baseAngle;

  const makeAnimatedBlade = (
    w: number,
    h: number,
    d: number,
    y: number,
    z: number,
    angle: number,
    mat: THREE.Material = mats.carbonMat
  ): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    ownedGeos.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, y, z);
    mesh.rotation.x = angle;
    group.add(mesh);
    return mesh;
  };

  const attachStrip = (blade: THREE.Object3D, width: number, depth: number) => {
    const bar = new THREE.BoxGeometry(width, 0.024, 0.042);
    // Fold the Phantom's two illuminated returns into the animated light bar.
    let geo: THREE.BufferGeometry = bar;
    if (profile.wingStrategy === 'augment') {
      const tabs = [-1,1].map(side => new THREE.BoxGeometry(.046,.03,.35).translate(side*1.024,0,-.15));
      geo = mergeGeometries([bar,...tabs],false);
      bar.dispose();
      tabs.forEach(tab => tab.dispose());
    }
    ownedGeos.push(geo);
    const strip = new THREE.Mesh(geo, mats.glowMat ?? mats.secondaryPaintMat);
    strip.name = 'wingLightStrip';
    strip.position.z = depth / 2 + 0.012;
    blade.add(strip);
  };

  if (spoilerId === 'swan-neck' || spoilerId === 'ducktail-carbon' || spoilerId === 'chassis-gt') {
    const augment = profile.wingStrategy === 'augment';
    const active = profile.wingStrategy === 'active-dual';
    const duck = spoilerId === 'ducktail-carbon';
    const tall = spoilerId === 'chassis-gt';
    const span = wing.width + (duck ? -.18 : tall ? .34 : .13);
    const deck = profile.wing.deckY;
    const y = duck ? deck + .063 : wing.y + (tall ? .4 : .205);
    const z = duck ? wing.z + .065 : tall ? profile.exhaust.rearFace + .035 : wing.z + .12;
    const chord = duck ? .245 : .395;
    wingBaseAngle = duck ? -.035 : .075;

    // Taper the section and curve the span, keeping the pivot local for DRS.
    const foil = new THREE.BoxGeometry(span, duck ? .045 : .058, chord, 24, 1, 10);
    const pos = foil.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), t = (2*x/span)**2, v = pos.getZ(i)/chord + .5;
      const lift = duck ? .104*v*v - .06 - .055*t : .035*t + .019*Math.sin(v*Math.PI);
      pos.setXYZ(i, x, pos.getY(i)*(1-.59*v)+lift, pos.getZ(i)+(duck ? -.123 : tall ? .14 : .075)*t);
    }
    foil.computeVertexNormals();
    ownedGeos.push(foil);
    const blade = new THREE.Mesh(foil, mats.carbonMat);
    blade.position.set(0,y,z);
    blade.rotation.x = wingBaseAngle;
    group.add(blade);
    if (!duck || active) wingBlade = blade;
    if (active) {
      wingFlap = makeAnimatedBlade(span-.16, .025, duck ? .072 : .13,
        y+(duck ? .094 : .122), z+(duck ? .086 : .18), .2, mats.secondaryPaintMat);
    }

    // Extrude side profiles across X, indexed like the box batches.
    const plate = (x: number, width: number, points: [number, number][]) => {
      const path = new THREE.Shape(points.map(([pz,py]) => new THREE.Vector2(-pz,py)));
      const raw = new THREE.ExtrudeGeometry(path, { depth: width, bevelEnabled: false });
      raw.rotateY(Math.PI/2).translate(x-width/2,0,0);
      raw.setIndex(Array.from({ length: raw.attributes.position.count }, (_,i) => i));
      carbonBucket.geos.push(raw);
    };
    for (const side of [-1,1]) {
      if (duck) {
        // A continuous return lip seals the base; on the P1 it caps the factory foil.
        const x = side * span * .245;
        addBoxPart(carbonBucket,span*.49,.088,.112,x,deck-.025,z-.062, -.09,side*.069, -side*.027);
        addBoxPart(accentBucket,.035,.082,.17,side*span*.48,y-.013,z-.06,-.43);
        continue;
      }
      if (tall) {
        const x = side*.735;
        const foot = augment ? .753 : .69;
        const anchor = augment ? 1.91 : z-.48;
        plate(x,.055,[[anchor,foot],[z-.06,foot],[z+.104,foot+.14],[z+.065,y+.022],
          [z-.132,y+.022],[z-.035,y-.17],[z-.052,foot+.215],[anchor,foot+.125]]);
        // Split the endplate into a main sail and two louvers with open slots.
        const tip = side*span*.5;
        plate(tip,.036,[[z-.155,y-.12],[z+.41,y-.22],[z+.397,y+.08],[z+.13,y+.14],[z-.13,y+.042]]);
        for (const offset of [0,.064]) {
          addBoxPart(accentBucket,.04,.032,.324,tip,y+.156+offset,z+.253,.185);
        }
        addBoxPart(carbonBucket,.041,.259,.038,tip,y+.078,z+.403);
      } else {
        // A swept neck rises ahead of the leading edge, arcs over it and
        // returns to a clamp on the top skin. No strut below the foil.
        const x = side*wing.strutX;
        const foot = augment ? .67 : deck-.092;
        const arch: [number,number][] = [[z-.335,foot],[z-.226,y+.075]];
        for (let i=0; i<=12; i++) {
          const a = Math.PI*(1-i/12);
          arch.push([z-.119+.107*Math.cos(a),y+.075+.072*Math.sin(a)]);
        }
        arch.push([z-.012,y+.016],[z+.065,y+.016]);
        for (let i=0; i<=12; i++) {
          const a = Math.PI*i/12;
          arch.push([z-.119+.184*Math.cos(a),y+.075+.15*Math.sin(a)]);
        }
        arch.push([z-.504,foot]);
        plate(x,.058,arch);
        addBoxPart(accentBucket,.092,.04,.126,x,y+.053,z+.027);
        const tip = side*span*.5;
        plate(tip,.034,[[z-.156,y-.038],[z+.297,y-.137],[z+.324,y+.157],[z+.093,y+.185],[z-.174,y+.09]]);
      }
    }
    finalizeStaticBatches(group,[carbonBucket,accentBucket],ownedGeos);
  }
  // Strategy 1: PHANTOM-X (built-in GLB wing)
  else if (profile.wingStrategy === 'augment') {
    if (spoilerId === 'gt-carbon') {
      // Oversized motorsport carbon endplates + under-wing vortex strakes hugging factory wing tips
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.045, 0.44, 0.62, side * 1.055, 1.08, 2.26, 0.06, 0, 0);
        addBoxPart(paintBucket, 0.052, 0.09, 0.56, side * 1.06, 1.24, 2.27, 0.06, 0, 0);
        addBoxPart(carbonBucket, 0.03, 0.14, 0.42, side * 0.62, 1.02, 2.24, 0.04, 0, 0);
      }
    } else if (spoilerId === 'aero-fin') {
      // Carbon trailing-edge Gurney flap + twin sleek vertical stabilizer fins
      addBoxPart(carbonBucket, 1.96, 0.055, 0.06, 0, 1.235, 2.49, -0.35, 0, 0);
      addBoxPart(paintBucket, 0.04, 0.19, 0.46, 0, 1.09, 2.18, 0.12, 0, 0);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.036, 0.16, 0.36, side * 0.99, 1.24, 2.34, 0.14, 0, 0);
      }
    } else if (spoilerId === 'time-attack') {
      // Twin-tier overhead Time-Attack carbon secondary flap + towering chassis endplates
      wingBaseAngle = 0.12;
      wingFlap = makeAnimatedBlade(2.14, 0.04, 0.22, 1.38, 2.38, 0.2);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.048, 0.56, 0.68, side * 1.024, 1.19, 2.31, 0.04, 0, 0);
        addBoxPart(carbonBucket, 0.042, 0.4, 0.22, side * 0.52, 1.2, 2.32, -0.1, 0, 0);
      }
    } else if (spoilerId === 'cyber-blade') {
      // Glowing cyber light-bar trailing strip + swept neon-tipped outer winglets
      wingBaseAngle = -0.16;
      wingBlade = makeAnimatedBlade(2.08, 0.042, 0.12, 1.21, 2.47, wingBaseAngle);
      attachStrip(wingBlade, 2, 0.12);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.042, 0.3, 0.54, side * 1.025, 1.15, 2.32, 0.12, 0, side * -0.12);
      }
    }
    finalizeStaticBatches(group, [carbonBucket, paintBucket, accentBucket, glowBucket], ownedGeos);
  }
  // Strategy 2: VALKYRIE-GT (active dual-plane wedge hypercar wing)
  else if (profile.wingStrategy === 'active-dual') {
    if (spoilerId === 'stock') {
      wingBlade = makeAnimatedBlade(wing.width, 0.048, 0.34, wing.y, wing.z, wingBaseAngle);
      wingFlap = makeAnimatedBlade(wing.width - 0.18, 0.034, 0.16, wing.y + 0.11, wing.z + 0.09, 0.18);
      const strutH = Math.max(0.16, wing.y - wing.strutBaseY);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.048, strutH, 0.22, side * wing.strutX, wing.strutBaseY + strutH * 0.5, wing.z - 0.02);
        addBoxPart(paintBucket, 0.04, wing.endH, 0.44, side * wing.width * 0.5, wing.y - 0.02, wing.z);
      }
    } else if (spoilerId === 'gt-carbon') {
      // Wide SVJ-inspired high biplane carbon wing + center dorsal spine + aggressive tall endplates
      const w = wing.width + 0.16;
      const y = wing.y + 0.11;
      wingBaseAngle = wing.baseAngle + 0.03;
      wingBlade = makeAnimatedBlade(w, 0.052, 0.38, y, wing.z + 0.04, wingBaseAngle);
      wingFlap = makeAnimatedBlade(w - 0.12, 0.04, 0.2, y + 0.13, wing.z + 0.14, 0.22);
      const strutH = Math.max(0.2, y - wing.strutBaseY);
      for (const side of [-1, 1] as const) {
        // Swan-neck angled uprights + tall sculpted endplates
        addBoxPart(carbonBucket, 0.052, strutH + 0.06, 0.26, side * (wing.strutX + 0.06), wing.strutBaseY + strutH * 0.52, wing.z, -0.14, 0, 0);
        addBoxPart(carbonBucket, 0.045, 0.42, 0.58, side * w * 0.5, y + 0.03, wing.z + 0.06, 0.05, 0, 0);
        addBoxPart(paintBucket, 0.052, 0.08, 0.5, side * (w * 0.5 + 0.004), y + 0.2, wing.z + 0.07, 0.05, 0, 0);
      }
      // Central aero shark-fin spine
      addBoxPart(carbonBucket, 0.036, strutH + 0.08, 0.52, 0, wing.strutBaseY + strutH * 0.5, wing.z - 0.08, 0.1, 0, 0);
    } else if (spoilerId === 'aero-fin') {
      // aero-fin: low-drag compact dual active blade + sleek tucked endplates
      const w = wing.width - 0.16;
      const y = wing.y - 0.07;
      wingBaseAngle = 0.04;
      wingBlade = makeAnimatedBlade(w, 0.042, 0.28, y, wing.z + 0.02, wingBaseAngle);
      wingFlap = makeAnimatedBlade(w - 0.22, 0.028, 0.13, y + 0.075, wing.z + 0.09, 0.14);
      const strutH = Math.max(0.14, y - wing.strutBaseY);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.044, strutH, 0.22, side * (wing.strutX - 0.04), wing.strutBaseY + strutH * 0.5, wing.z);
        addBoxPart(paintBucket, 0.036, 0.16, 0.36, side * w * 0.5, y + 0.01, wing.z + 0.03, 0.08, 0, 0);
      }
    } else if (spoilerId === 'time-attack') {
      // Towering dual-element Time-Attack wing with aggressive chassis-mount pylons & center spine
      const w = wing.width + 0.24;
      const y = wing.y + 0.2;
      wingBaseAngle = wing.baseAngle + 0.06;
      wingBlade = makeAnimatedBlade(w, 0.056, 0.42, y, wing.z + 0.06, wingBaseAngle);
      wingFlap = makeAnimatedBlade(w - 0.08, 0.044, 0.24, y + 0.16, wing.z + 0.19, 0.24);
      const strutH = y - wing.strutBaseY + 0.08;
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.055, strutH, 0.28, side * (wing.strutX + 0.04), wing.strutBaseY + strutH * 0.5, wing.z, -0.16, 0, 0);
        addBoxPart(carbonBucket, 0.048, 0.54, 0.68, side * w * 0.5, y + 0.05, wing.z + 0.1, 0.05, 0, 0);
        addBoxPart(paintBucket, 0.054, 0.09, 0.6, side * (w * 0.5 + 0.004), y + 0.28, wing.z + 0.11, 0.05, 0, 0);
      }
      addBoxPart(carbonBucket, 0.038, strutH + 0.1, 0.58, 0, wing.strutBaseY + strutH * 0.52, wing.z - 0.06, 0.12, 0, 0);
    } else if (spoilerId === 'cyber-blade') {
      // Sleek swept cyber active wing with glowing neon rear edge & slanted blade endplates
      const w = wing.width + 0.12;
      const y = wing.y + 0.06;
      wingBaseAngle = 0.06;
      wingBlade = makeAnimatedBlade(w, 0.044, 0.34, y, wing.z + 0.04, wingBaseAngle);
      attachStrip(wingBlade, w - 0.14, 0.34);
      const strutH = Math.max(0.18, y - wing.strutBaseY);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.046, strutH + 0.08, 0.3, side * wing.strutX, wing.strutBaseY + strutH * 0.5, wing.z + 0.02, -0.2, 0, side * 0.16);
        addBoxPart(glowBucket, 0.048, 0.03, 0.42, side * (w * 0.5), y + 0.08, wing.z + 0.05, 0.08, 0, 0);
        addBoxPart(carbonBucket, 0.042, 0.26, 0.48, side * (w * 0.5), y + 0.01, wing.z + 0.05, 0.08, 0, 0);
      }
    }
    finalizeStaticBatches(group, [carbonBucket, paintBucket, accentBucket, glowBucket], ownedGeos);
  }
  // Strategy 3: Full procedural replacement (`APEX-V12`, `KATANA-RS`, `ECLIPSE-EVO`)
  else {
    if (spoilerId === 'stock') {
      // Exact v2.3.0 factory procedural wing
      wingBlade = makeAnimatedBlade(wing.width, 0.048, 0.34, wing.y, wing.z, wingBaseAngle);
      const strutH = Math.max(0.16, wing.y - wing.strutBaseY);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.048, strutH, 0.22, side * wing.strutX, wing.strutBaseY + strutH * 0.5, wing.z - 0.02);
        addBoxPart(paintBucket, 0.04, wing.endH, 0.44, side * wing.width * 0.5, wing.y - 0.02, wing.z);
      }
    } else if (spoilerId === 'gt-carbon') {
      if (spec.id === 'apex-v12') {
        // APEX-V12: High Swan-Neck Time-Attack GT Wing
        const w = wing.width + 0.2;
        const y = wing.y + 0.16;
        wingBaseAngle = wing.baseAngle + 0.04;
        wingBlade = makeAnimatedBlade(w, 0.056, 0.4, y, wing.z + 0.05, wingBaseAngle);
        const strutH = y - wing.strutBaseY + 0.06;
        for (const side of [-1, 1] as const) {
          // Tall swan-neck uprights hooking over top of blade
          addBoxPart(carbonBucket, 0.05, strutH, 0.22, side * (wing.strutX - 0.04), wing.strutBaseY + strutH * 0.48, wing.z - 0.06, -0.18, 0, 0);
          addBoxPart(carbonBucket, 0.054, 0.06, 0.3, side * (wing.strutX - 0.04), y + 0.055, wing.z + 0.03);
          // Large aggressive beveled endplates with painted top stripe
          addBoxPart(carbonBucket, 0.044, 0.42, 0.58, side * w * 0.5, y - 0.01, wing.z + 0.06, 0.05, 0, 0);
          addBoxPart(paintBucket, 0.05, 0.09, 0.52, side * (w * 0.5 + 0.004), y + 0.15, wing.z + 0.06, 0.05, 0, 0);
        }
      } else if (spec.id === 'drift-k') {
        // KATANA-RS: Wide-Stance Touge Drift Bi-Strut Wing with louvered endplates
        const w = wing.width + 0.22;
        const y = wing.y + 0.12;
        wingBaseAngle = wing.baseAngle + 0.03;
        wingBlade = makeAnimatedBlade(w, 0.055, 0.42, y, wing.z + 0.06, wingBaseAngle);
        const strutH = y - wing.strutBaseY;
        for (const side of [-1, 1] as const) {
          addBoxPart(carbonBucket, 0.052, strutH + 0.05, 0.26, side * (wing.strutX + 0.14), wing.strutBaseY + strutH * 0.5, wing.z + 0.02, -0.12, 0, side * -0.12);
          addBoxPart(carbonBucket, 0.044, 0.44, 0.58, side * w * 0.5, y - 0.02, wing.z + 0.06, 0.08, 0, 0);
          addBoxPart(paintBucket, 0.05, 0.08, 0.5, side * (w * 0.5 + 0.005), y + 0.16, wing.z + 0.07, 0.08, 0, 0);
        }
        // Rear upper stabilizer gurney trim
        addBoxPart(paintBucket, w - 0.06, 0.045, 0.045, 0, y + 0.05, wing.z + 0.25, 0.22, 0, 0);
      } else {
        // ECLIPSE-EVO: Floating Outer C-Pylon Futuristic Carbon Wing
        const w = wing.width + 0.16;
        const y = wing.y + 0.14;
        wingBaseAngle = wing.baseAngle + 0.02;
        wingBlade = makeAnimatedBlade(w, 0.046, 0.38, y, wing.z + 0.04, wingBaseAngle);
        const strutH = y - wing.strutBaseY;
        for (const side of [-1, 1] as const) {
          // Swept outer C-pylons giving a suspended hypercar wing silhouette
          addBoxPart(carbonBucket, 0.055, strutH + 0.08, 0.36, side * (w * 0.46), wing.strutBaseY + strutH * 0.52, wing.z + 0.02, -0.22, 0, side * 0.14);
          addBoxPart(accentBucket, 0.044, 0.32, 0.52, side * w * 0.5, y + 0.02, wing.z + 0.06, 0.06, 0, 0);
        }
        // Subtle secondary upper aero bridge
        addBoxPart(carbonBucket, w * 0.72, 0.03, 0.14, 0, y + 0.095, wing.z + 0.12, 0.16, 0, 0);
      }
    } else if (spoilerId === 'aero-fin') {
      // aero-fin variants (markedly lower / sleeker low-drag profile!)
      if (spec.id === 'apex-v12') {
        // APEX-V12: Swept Low-Drag Carbon Ducktail Lip + twin trunk strakes
        const y = wing.strutBaseY + 0.11;
        wingBaseAngle = 0.36;
        wingBlade = makeAnimatedBlade(wing.width - 0.08, 0.065, 0.28, y, wing.z + 0.14, wingBaseAngle);
        addBoxPart(paintBucket, wing.width - 0.14, 0.055, 0.18, 0, y - 0.045, wing.z + 0.04, 0.2, 0, 0);
        for (const side of [-1, 1] as const) {
          addBoxPart(carbonBucket, 0.036, 0.14, 0.34, side * 0.46, y + 0.03, wing.z + 0.08, 0.18, 0, 0);
        }
      } else if (spec.id === 'drift-k') {
        // KATANA-RS: Low Competition Pedestal Wing
        const w = wing.width - 0.22;
        const y = wing.strutBaseY + 0.17;
        wingBaseAngle = 0.1;
        wingBlade = makeAnimatedBlade(w, 0.045, 0.26, y, wing.z + 0.04, wingBaseAngle);
        for (const side of [-1, 1] as const) {
          addBoxPart(carbonBucket, 0.05, 0.16, 0.22, side * 0.46, wing.strutBaseY + 0.08, wing.z + 0.02);
          addBoxPart(paintBucket, 0.038, 0.15, 0.34, side * w * 0.5, y, wing.z + 0.05, 0.1, 0, 0);
        }
      } else {
        // ECLIPSE-EVO: Futuristic Twin Split Cyber Aero Fins (slim sculpted blade winglets)
        wingBaseAngle = 0.06;
        const baseY = wing.strutBaseY + 0.06;
        for (const side of [-1, 1] as const) {
          // Slim swept vertical cyber stabilizer blades nestled cleanly along rear haunches
          addBoxPart(carbonBucket, 0.032, 0.24, 0.56, side * 0.68, baseY + 0.1, wing.z - 0.02, 0.28, side * -0.1, side * -0.16);
          addBoxPart(paintBucket, 0.036, 0.045, 0.48, side * 0.695, baseY + 0.2, wing.z + 0.02, 0.28, side * -0.1, side * -0.16);
          // Sleek horizontal trailing mini-winglets
          addBoxPart(carbonBucket, 0.36, 0.026, 0.2, side * 0.52, baseY + 0.04, wing.z + 0.06, 0.12, 0, side * 0.08);
        }
      }
    } else if (spoilerId === 'time-attack') {
      // High-downforce twin-element Time Attack carbon wing + tall sculpted endplates + center DRS fin
      const w = wing.width + 0.24;
      const y = wing.y + 0.2;
      wingBaseAngle = wing.baseAngle + 0.05;
      wingBlade = makeAnimatedBlade(w, 0.056, 0.42, y, wing.z + 0.06, wingBaseAngle);
      wingFlap = makeAnimatedBlade(w - 0.08, 0.042, 0.22, y + 0.15, wing.z + 0.18, 0.24);
      const strutH = y - wing.strutBaseY + 0.06;
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.052, strutH, 0.26, side * (wing.strutX - 0.02), wing.strutBaseY + strutH * 0.48, wing.z - 0.04, -0.16, 0, 0);
        addBoxPart(carbonBucket, 0.054, 0.06, 0.32, side * (wing.strutX - 0.02), y + 0.06, wing.z + 0.05);
        addBoxPart(carbonBucket, 0.046, 0.54, 0.66, side * w * 0.5, y + 0.05, wing.z + 0.1, 0.06, 0, 0);
        addBoxPart(paintBucket, 0.052, 0.09, 0.58, side * (w * 0.5 + 0.004), y + 0.27, wing.z + 0.11, 0.06, 0, 0);
      }
      addBoxPart(carbonBucket, 0.036, strutH * 0.86, 0.46, 0, wing.strutBaseY + strutH * 0.44, wing.z - 0.08, 0.12, 0, 0);
    } else if (spoilerId === 'cyber-blade') {
      // Sleek forward-swept carbon blade with integrated glowing cyber light strip
      const w = wing.width + 0.12;
      const y = wing.y + 0.08;
      wingBaseAngle = 0.07;
      wingBlade = makeAnimatedBlade(w, 0.046, 0.34, y, wing.z + 0.04, wingBaseAngle);
      attachStrip(wingBlade, w - 0.12, 0.34);
      const strutH = Math.max(0.18, y - wing.strutBaseY);
      for (const side of [-1, 1] as const) {
        addBoxPart(carbonBucket, 0.05, strutH + 0.08, 0.3, side * wing.strutX, wing.strutBaseY + strutH * 0.5, wing.z + 0.02, -0.2, 0, side * 0.15);
        addBoxPart(carbonBucket, 0.042, 0.28, 0.48, side * w * 0.5, y + 0.01, wing.z + 0.05, 0.08, 0, 0);
        addBoxPart(glowBucket, 0.048, 0.03, 0.44, side * (w * 0.5 + 0.004), y + 0.1, wing.z + 0.06, 0.08, 0, 0);
      }
    }
    finalizeStaticBatches(group, [carbonBucket, paintBucket, accentBucket, glowBucket], ownedGeos);
  }

  let disposed = false;
  return {
    spoilerId,
    group,
    wingBlade,
    wingFlap,
    wingBaseAngle,
    geometryCount: ownedGeos.length,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const g of ownedGeos) {
        g.dispose();
      }
      ownedGeos.length = 0;
    },
  };
}

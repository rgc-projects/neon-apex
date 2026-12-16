import * as THREE from 'three';
import type { ExhaustStyleId } from '../progression/VehicleVisualLoadout';
import type { ModelMountProfile } from './ModelMountProfiles';

export interface ExhaustNozzle {
  pos: [number, number, number];
  yawRad: number;
  radiusScale: number;
  lenScale: number;
}

export interface ExhaustHandle {
  readonly style: ExhaustStyleId;
  readonly group: THREE.Group;
  readonly nozzles: ExhaustNozzle[];
  readonly geometryCount: number;
  dispose(): void;
}

// A single lathed batch, including the recessed bore. Each ring is specified
// relative to the exit plane so even the angled tips share the exact VFX frame.
export function buildExhaustPart(profile: ModelMountProfile, style: ExhaustStyleId): ExhaustHandle {
  const group = new THREE.Group();
  group.name = `exhaust_${style}`;
  const { offsets, y, z, rearFace, sillFace, cover } = profile.exhaust;
  const nozzles: ExhaustNozzle[] = [];
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  const color = new THREE.Color();
  const cannon = style === 'center-cannon';
  const side = style === 'dual-side-exit';
  const quad = style === 'quad-titanium';
  const segments = cannon ? 6 : 24;

  function pipe(pos: ExhaustNozzle['pos'], yawRad: number, radius: number, depth: number, lenScale: number) {
    nozzles.push({ pos, yawRad, radiusScale: radius / .15, lenScale });
    const c = Math.cos(yawRad), s = Math.sin(yawRad);
    let last = -1;
    function ring(distance: number, scale: number, hex: number, flush = false) {
      const start = vertices.length / 3;
      color.setHex(hex);
      for (let i = 0; i < segments; i++) {
        const angle = i * Math.PI * 2 / segments;
        const dx = Math.cos(angle) * radius * scale * (cannon ? 1.92 : 1);
        const dy = Math.sin(angle) * radius * scale;
        // Oblique back cut meets the flat side sill without slicing into the body.
        const dz = -distance - (flush && side ? dx*c/s : 0);
        vertices.push(pos[0]+dx*c+dz*s, pos[1]+dy, pos[2]+dz*c-dx*s);
        colors.push(color.r,color.g,color.b);
        if (last >= 0) {
          const j = (i+1)%segments;
          indices.push(last+i,last+j,start+i, start+i,last+j,start+j);
        }
      }
      last = start;
    }
    ring(depth, cannon ? 1.21 : 1.06, 0x161923, true);
    ring(.067, cannon ? 1.18 : 1.06, 0x343947);
    ring(.058, 1.02, 0x191d28);
    ring(.053, 1, 0xb4bbc6);
    ring(.032, 1, quad ? 0x9668ab : 0x8999ad);
    ring(.013, 1.025, quad ? 0x207af3 : 0xd7e1e9);
    ring(.003, 1.015, quad ? 0x5dd4ff : 0xcbd3dd);
    ring(0, .96, 0xe8edf4);
    ring(.002, .84, 0x8893a4);
    ring(.011, .82, 0x202436);
    ring(.058, .79, 0x05060b);
    ring(.064, 0, 0x030409);
  }

  // Some templates bake chrome tips into the bumper. Blank those openings with
  // a chamfered carbon insert in the same draw as the replacement pipes.
  if ((quad || side) && cover) {
    const [cy,w,h] = cover;
    const corners = [[w*.8,h],[-w*.8,h],[-w,h*.48],[-w,-h*.48],[-w*.74,-h],[w*.74,-h],[w,-h*.48],[w,h*.48]];
    for (const [scale,depth,hex] of [[1,0,0x161923],[.95,.024,0x505563],[.88,.025,0x323744],[.84,.016,0x10131b]]) {
      const offset = vertices.length/3;
      color.setHex(hex);
      for (const [x,y] of corners) {
        vertices.push(x*scale,cy+y*scale,rearFace+depth);
        colors.push(color.r,color.g,color.b);
      }
      if (offset>0) for (let i=0;i<8;i++) {
        const a = offset+i, b = offset+(i+1)%8;
        indices.push(a-8,b-8,a,a,b-8,b);
      }
    }
    const first = vertices.length/3-8;
    for (let i=1;i<7;i++) indices.push(first,first+i,first+i+1);
  }

  if (style === 'stock') {
    for (const x of offsets) nozzles.push({ pos: [x,y,z], yawRad: 0, radiusScale: 1, lenScale: 1 });
  } else if (side) {
    for (const sign of [-1,1]) {
      const yaw = sign * THREE.MathUtils.degToRad(42);
      const depth = .175;
      pipe([sign*sillFace + Math.sin(yaw)*depth,.285,.575], yaw,.075,depth,.75);
    }
  } else {
    const height = Math.max(y, .435);
    if (cannon) pipe([0,height,rearFace+.119],0,.138,.119,1.24);
    else if (quad) {
      for (const x of [-.559,-.397,.397,.559]) {
        const depth = Math.abs(x) > .5 ? .096 : .114;
        pipe([x,height,profile.exhaust.quadFace+depth],0,.073,depth,.83);
      }
    } else {
      for (const x of [-.121,.121]) pipe([x,height,rearFace+.134],0,.105,.134,1.05);
    }
  }

  let mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
  if (indices.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .86, roughness: .24 });
    mesh = new THREE.Mesh(geometry,material);
    group.add(mesh);
  }
  return {
    style, group, nozzles, geometryCount: mesh ? 1 : 0,
    dispose() {
      group.removeFromParent();
      if (!mesh) return;
      mesh.geometry.dispose();
      mesh.material.dispose();
      group.clear();
      mesh = undefined;
    },
  };
}

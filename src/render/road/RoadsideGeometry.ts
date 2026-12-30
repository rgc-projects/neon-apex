import * as THREE from 'three';
import { HEADLIGHT_PROJECTION_GLSL, SHARED_HEADLIGHT_UNIFORMS } from '../lighting/HeadlightProjection';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { INTERACTION_PHOTOMETRY } from '../lighting/PhotometrySpec';
import type { StreetLightStyle } from '../lighting/StreetLightLayout';
import { TrackSpline } from '../../track/TrackSpline';
import { buildSpatialInstancedBuckets } from '../../track/spatial/InstanceBuckets';

// Offsets from the asphalt edge, height above road and baked flute occlusion.
// The two raised beads fold back into a recessed central channel.
type Section = readonly [number, number, number][];
const verge: Section = [[0, 0, 1], [0.9, -0.035, 1], [3.6, -0.55, 1]];
const apron: Section = [[0, 0, 1], [0.9, -0.02, 1], [1.35, -0.10, 1]];
const beam: Section = [[0, 0.48, 0.88], [0.115, 0.625, 0.38], [0.115, 0.705, 0.47], [0, 0.87, 1]];

export function buildRoadsideRibbon(
  spline: TrackSpline,
  rail: boolean,
  offset = 0
) {
  const viaduct = spline.config.theme === 'manx' || spline.config.theme === 'nujiang';
  const profile = rail ? beam : viaduct ? apron : verge;
  const n = spline.sampleCount;
  const stride = 2 * profile.length;
  const vertices = (n + 1) * stride;
  const indicesPerSeg = 12 * (profile.length - 1);
  const indices = vertices > 65535 ? new Uint32Array(n * indicesPerSeg) : new Uint16Array(n * indicesPerSeg);
  const positions = new Float32Array(vertices * 3);
  const detail = rail ? new Uint8Array(vertices * 3) : new Float32Array(vertices * 2);
  const routeS = rail ? new Float32Array(vertices) : null;
  const p = new THREE.Vector3();
  let index = 0;
  for (let i = 0; i <= n; i++) {
    const si = i % n;
    const f = spline.samples[si];
    const sDist = i === n ? spline.totalLength : f.s;
    for (let side = -1; side <= 1; side += 2) {
      const start = i * stride + (side > 0 ? profile.length : 0);
      for (let j = 0; j < profile.length; j++) {
        const [dx, dy, shade] = profile[j];
        const a = start + j;
        p.copy(f.pos).addScaledVector(f.right, side * (spline.halfWidth + offset + dx))
          .addScaledVector(f.up, dy).toArray(positions, a * 3);
        if (routeS) routeS[a] = sDist;
        if (rail) detail.fill(Math.round(255 * shade), a * 3, a * 3 + 3);
        else {
          detail[a * 2] = side * dx / 3;
          detail[a * 2 + 1] = sDist / 3;
        }
        if (i === n || j === profile.length - 1) continue;
        const b = a + 1, c = a + stride, d = c + 1;
        indices[index++] = a;
        indices[index++] = side > 0 ? b : c;
        indices[index++] = side > 0 ? c : b;
        indices[index++] = b;
        indices[index++] = side > 0 ? d : c;
        indices[index++] = side > 0 ? c : d;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute(rail ? 'color' : 'uv', new THREE.BufferAttribute(detail, rail ? 3 : 2, rail));
  if (routeS) geometry.setAttribute('routeS', new THREE.BufferAttribute(routeS, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  if (!rail) geometry.computeVertexNormals();
  else {
    // Rolled galvanized edges catch sky light above and below the darker web.
    const normals = new THREE.BufferAttribute(new Float32Array(positions.length), 3);
    geometry.setAttribute('normal', normals);
    for (let i = 0; i <= n; i++) {
      const f = spline.samples[i % n];
      for (let j = 0; j < stride; j++) {
        const edge = j % profile.length;
        const side = j < profile.length ? 1 : -1;
        const tilt = edge === 0 ? -0.38 : edge === profile.length - 1 ? 0.68 : 0;
        p.copy(f.right).multiplyScalar(side).addScaledVector(f.up, tilt).normalize();
        normals.setXYZ(i * stride + j, p.x, p.y, p.z);
      }
    }
  }
  return { geometry, indicesPerSeg, stride };
}

// Composable roadside PBR lighting hook: combines tunnel outdoor occlusion,
// baked streetlight spill, and real-time analytical ECE R112 headlight projection onto rolled steel guardrails.
export function applyRoadsideLighting(
  geometry: THREE.BufferGeometry,
  material: THREE.MeshStandardMaterial,
  spill: Uint8Array | null,
  style: StreetLightStyle,
  enableHeadlights: boolean,
  tunnelPresence?: Uint8Array | null,
  tunnelOcclusion = 0
): void {
  const hasSpill = Boolean(spill);
  const hasTunnel = Boolean(tunnelPresence && tunnelOcclusion > 0.001);
  if (spill) {
    geometry.setAttribute('lampSpill', new THREE.BufferAttribute(spill, 1, true));
  }
  if (hasTunnel && tunnelPresence) {
    geometry.setAttribute('railTunnel', new THREE.BufferAttribute(tunnelPresence, 1, true));
  }
  if (!hasSpill && !enableHeadlights && !hasTunnel) return;
  const steelMax = INTERACTION_PHOTOMETRY.headlightSteelMaxY.toFixed(3);
  const steelKnee = (INTERACTION_PHOTOMETRY.headlightSteelMaxY * 0.68).toFixed(3);
  material.userData.preserveShader = true;
  material.customProgramCacheKey = () =>
    'roadside_lit_v3' + (hasTunnel ? '_tun' : '') + (hasSpill ? '_spill' : '') + (enableHeadlights ? '_hl' : '');
  material.onBeforeCompile = shader => {
    let vDecl = '';
    let vBody = '';
    let fDecl = '';
    let fBody = '';
    if (hasTunnel) {
      shader.uniforms.uRailTunnelOcc = { value: tunnelOcclusion };
      vDecl += 'attribute float railTunnel;\nvarying float vRailTunnel;\n';
      vBody += '\nvRailTunnel = railTunnel;';
      fDecl += 'uniform float uRailTunnelOcc;\nvarying float vRailTunnel;\n';
      fBody += `
float railOutdoor = 1.0 - vRailTunnel * uRailTunnelOcc;
reflectedLight.directDiffuse *= railOutdoor;
reflectedLight.indirectDiffuse *= railOutdoor;
reflectedLight.directSpecular *= railOutdoor;
reflectedLight.indirectSpecular *= railOutdoor;`;
    }
    if (hasSpill) {
      shader.uniforms.uLampSpill = { value: new THREE.Color(style.color).multiplyScalar(0.27 * style.diffuseIntensity) };
      vDecl += 'attribute float lampSpill;\nvarying float vLampSpill;\n';
      vBody += '\nvLampSpill = lampSpill;';
      fDecl += 'uniform vec3 uLampSpill;\nvarying float vLampSpill;\n';
      fBody += '\nreflectedLight.directDiffuse += uLampSpill * vLampSpill * material.diffuseColor;';
    }
    if (enableHeadlights) {
      Object.assign(shader.uniforms, SHARED_HEADLIGHT_UNIFORMS);
      vDecl += 'attribute float routeS;\nvarying highp float vRailRouteS;\n';
      vBody += '\nvRailRouteS = routeS;';
      fDecl += `varying highp float vRailRouteS;\n${PHOTOMETRY_GLSL}\n${HEADLIGHT_PROJECTION_GLSL}\n`;
      fBody += `
{
  float railZ;
  vec3 railL;
  float railBeam = evalDualHeadlightBeam(-vViewPosition, vRailRouteS, 55.0, 75.0, railZ, railL);
  if (railBeam > 0.0005) {
    float ndl = saturate(dot(normal, railL));
    float wrap = saturate((dot(normal, railL) + 0.25) / 1.25);
    vec3 steelDiff = uHeadlightColor * material.diffuseColor * (railBeam * wrap * 1.15);
    PhysicalMaterial railFilm = material;
    railFilm.roughness = max(material.roughness, 0.34);
    vec3 steelSpec = uHeadlightColor * BRDF_GGX(railL, geometryViewDir, normal, railFilm) * (railBeam * ndl * 0.92);
    reflectedLight.directDiffuse += limitLuminance(steelDiff, ${steelKnee}, ${steelMax});
    reflectedLight.directSpecular += limitLuminance(steelSpec, ${steelKnee}, ${steelMax});
  }
}`;
    }
    shader.vertexShader = vDecl + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + vBody);
    shader.fragmentShader = fDecl + shader.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>' + fBody);
  };
}

// One normalized byte per vertex. The existing PBR pass keeps the curb paint
// and rolled steel's vertex occlusion visible under the passing light.
export function applyRoadsideSpill(
  geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial,
  spill: Uint8Array, style: StreetLightStyle
): void {
  applyRoadsideLighting(geometry, material, spill, style, false);
}

export function addRailPosts(spline: TrackSpline, parent: THREE.Group, offset: number, material: THREE.Material) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.09, -0.076);
  for (const [x, z] of [[-0.07,-0.076], [-0.07,-0.012], [0.07,-0.012], [0.07,-0.076],
    [0.09,-0.076], [0.09,0.076], [0.07,0.076], [0.07,0.012], [-0.07,0.012], [-0.07,0.076], [-0.09,0.076]]) {
    shape.lineTo(x, z);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 1.22, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2).translate(0, -0.32, 0);
  const matrices: THREE.Matrix4[] = [];
  const count = Math.max(1, Math.round(spline.totalLength / 7));
  const position = new THREE.Vector3(), back = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const f = spline.getFrameAtDistance(spline.totalLength * i / count);
    for (const side of [-1, 1]) {
      position.copy(f.pos).addScaledVector(f.right, side * (spline.halfWidth + offset + 0.205));
      matrices.push(new THREE.Matrix4().makeBasis(f.right, f.up, back.copy(f.tangent).negate()).setPosition(position));
    }
  }
  const buckets = buildSpatialInstancedBuckets(geometry, material, matrices, {
    cellSize: 240, parent, namePrefix: 'track_h_post',
  });
  for (const mesh of buckets.meshes) mesh.castShadow = mesh.receiveShadow = true;
  return geometry;
}

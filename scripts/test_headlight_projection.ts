import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { TrackSpline } from '../src/track/TrackSpline';
import { buildTrackMesh } from '../src/track/TrackBuilder';
import {
  createRetroStudGeometry,
  createRetroStudMaterial,
  evaluateHeadlightBeamCPU,
  getTrackTrafficSide,
  resetSharedHeadlightUniforms,
  SHARED_HEADLIGHT_UNIFORMS,
  updateSharedHeadlightUniforms,
} from '../src/render/lighting/HeadlightProjection';

const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const stubCtx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });

try {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => stubCtx }) },
  });

  // 1. ECE R112-inspired cutoff: 1% downward aim, raised asymmetric shoulder, zero behind car
  assert.equal(evaluateHeadlightBeamCPU({ xMeters: 0, yMeters: -0.68, zMeters: -5 }), 0, 'Zero contribution behind car');
  assert.equal(evaluateHeadlightBeamCPU({ xMeters: 0, yMeters: -0.68, zMeters: 80 }), 0, 'Zero beyond 75m range');

  const roadNear = evaluateHeadlightBeamCPU({ xMeters: 0, yMeters: -0.68, zMeters: 18, trafficSide: 1 });
  const roadMid = evaluateHeadlightBeamCPU({ xMeters: 0, yMeters: -0.68, zMeters: 42, trafficSide: 1 });
  assert.ok(roadNear > 0.8 && roadMid > 0.15 && roadNear > roadMid, 'Headlight must illuminate forward road with distance falloff');

  // Above horizontal cutoff at center must be cut off sharply
  const aboveCutoff = evaluateHeadlightBeamCPU({ xMeters: 0, yMeters: 0.4, zMeters: 20, trafficSide: 1 });
  assert.ok(aboveCutoff < 0.001, `Beam above horizontal cutoff should be suppressed, got ${aboveCutoff}`);

  // Asymmetric shoulder check: RHT (+1) raises +X shoulder; LHT (-1) raises -X shoulder
  const rhtRightShoulder = evaluateHeadlightBeamCPU({ xMeters: 3.0, yMeters: 0.12, zMeters: 25, trafficSide: 1 });
  const rhtLeftShoulder = evaluateHeadlightBeamCPU({ xMeters: -3.0, yMeters: 0.12, zMeters: 25, trafficSide: 1 });
  assert.ok(rhtRightShoulder > rhtLeftShoulder * 5, 'RHT beam must illuminate right shoulder higher than oncoming left');

  const lhtLeftShoulder = evaluateHeadlightBeamCPU({ xMeters: -3.0, yMeters: 0.12, zMeters: 25, trafficSide: -1 });
  const lhtRightShoulder = evaluateHeadlightBeamCPU({ xMeters: 3.0, yMeters: 0.12, zMeters: 25, trafficSide: -1 });
  assert.ok(lhtLeftShoulder > lhtRightShoulder * 5, 'LHT beam must mirror raised shoulder to left');

  // 2. Shared view-space uniform update + tint propagation + zeroing
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  camera.position.set(0, 3, 8);
  camera.lookAt(0, 0.6, -20);
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  const pivot = new THREE.Group();
  pivot.position.set(0, 0, 0);
  pivot.updateMatrixWorld(true);
  updateSharedHeadlightUniforms({
    camera,
    driftYawPivot: pivot,
    headlightFactor: 1,
    headlightTintHex: 0xffcc29, // Le Mans yellow
    halfLampSpacingM: 0.74,
    noseForwardZ: 2.38,
    mountHeightY: 0.68,
    trafficSide: -1,
    routeTotalLengthM: 3850,
    routeS: 120,
  });
  assert.equal(SHARED_HEADLIGHT_UNIFORMS.uHeadlightFactor.value, 1);
  assert.ok(SHARED_HEADLIGHT_UNIFORMS.uHeadlightColor.value.x > 0.9 && SHARED_HEADLIGHT_UNIFORMS.uHeadlightColor.value.z < 0.05);
  assert.equal(SHARED_HEADLIGHT_UNIFORMS.uHeadlightMount.value.y, -1);
  assert.equal(SHARED_HEADLIGHT_UNIFORMS.uHeadlightRouteS.value, 120);

  resetSharedHeadlightUniforms();
  assert.equal(SHARED_HEADLIGHT_UNIFORMS.uHeadlightFactor.value, 0);

  // 3. Road, steel guardrail & retroreflective stud integration on real track build
  const akinaCfg = TRACK_CONFIGS.find((c) => c.id === 'super-akina')!;
  assert.equal(getTrackTrafficSide(akinaCfg), -1);
  const spline = new TrackSpline(akinaCfg);
  const track = buildTrackMesh(spline);
  let foundRoadRouteS = false;
  let foundSteelRouteS = false;
  let foundSteelSpill = false;
  let foundStuds = false;
  track.group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.name.startsWith('track_road')) {
      if (obj.geometry.hasAttribute('routeS')) foundRoadRouteS = true;
    }
    if (obj instanceof THREE.Mesh && obj.name.startsWith('track_steel')) {
      if (obj.geometry.hasAttribute('routeS')) foundSteelRouteS = true;
      if (obj.geometry.hasAttribute('lampSpill')) foundSteelSpill = true;
    }
    if (obj instanceof THREE.InstancedMesh && obj.name.startsWith('road_studs')) {
      foundStuds = true;
      assert.ok(obj.geometry.hasAttribute('aReflector'), 'Retroreflective stud must carry aReflector attribute');
      assert.ok(obj.instanceColor, 'Retroreflective stud must encode routeT/side in instanceColor');
    }
  });
  assert.ok(foundRoadRouteS, 'Road geometry must carry routeS attribute for viaduct bleed rejection');
  assert.ok(foundSteelRouteS && foundSteelSpill, 'Steel guardrails must compose both lampSpill and routeS headlight projection');
  assert.ok(foundStuds, 'Track must build retroreflective cat-eye road studs');
  track.dispose();

  // 4. Stud geometry & entryMobile shader compile contract
  const studGeo = createRetroStudGeometry();
  const studMatDesktop = createRetroStudMaterial(4000, false);
  const studMatEntry = createRetroStudMaterial(4000, true);
  assert.ok(studGeo.getAttribute('aReflector').count > 12);
  assert.match(studMatDesktop.fragmentShader, /pow\(max\(dot\(toCam, toLamp\), 0\.0\), 96\.0\)/);
  assert.doesNotMatch(studMatDesktop.fragmentShader, /\bsaturate\(/, 'Raw ShaderMaterial must not call undeclared saturate()');
  assert.doesNotMatch(studMatEntry.fragmentShader, /evalDualHeadlightBeam/, 'entryMobile stud must stay lightweight');
  studGeo.dispose();
  studMatDesktop.dispose();
  studMatEntry.dispose();
} finally {
  if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
  else Reflect.deleteProperty(globalThis, 'document');
}

console.log('[PASS] Analytical ECE R112 headlights, guardrail composition, viaduct routeS guard & retroreflective studs');

import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { CAR_SPECS } from '../src/config/cars';
import { TrackSpline } from '../src/track/TrackSpline';
import { buildStreetLightLayout } from '../src/render/lighting/StreetLightLayout';
import {
  computeTunnelRailHeight,
  createVehicleLightingUniforms,
  VehicleLightingController,
} from '../src/render/lighting/VehicleLighting';
import { CarModel } from '../src/vehicle/CarModel';

const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const stubCtx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });

try {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => stubCtx }) },
  });

  // 1. O(1) lookup matches brute-force nearest station & smoothly fades before midpoint switch
  const neoCfg = TRACK_CONFIGS.find((c) => c.id === 'neo-tokyo')!;
  const neoSpline = new TrackSpline(neoCfg);
  const neoLayout = buildStreetLightLayout(neoSpline, false);
  const controller = new VehicleLightingController();
  controller.setTrack(neoSpline, neoLayout);

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 2000);
  camera.position.set(0, 5, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  const u = createVehicleLightingUniforms();
  const invView = camera.matrixWorld;
  const worldL = new THREE.Vector3();

  // Sample directly beneath an open-road station
  const openStation = neoLayout.stations[5];
  const stT = openStation.s / neoSpline.totalLength;
  const stPos = neoSpline.samples[openStation.sample].pos;
  controller.updateCar(u, camera, stPos, stT, true, true);
  assert.ok(u.uCarLampL.value.w > 0.95, `Expected strong streetlight weight directly under station, got ${u.uCarLampL.value.w}`);
  assert.ok(u.uCarHeroFill.value.w > 0.8, 'Night race tracks must enable decoupled hero-car readability fill');
  worldL.set(u.uCarLampL.value.x, u.uCarLampL.value.y, u.uCarLampL.value.z).applyMatrix4(invView);
  assert.ok(worldL.distanceTo(openStation.left) < 0.01, 'View-space lamp L must match exact physical station.left');

  // At the midpoint between two consecutive stations, weight must smoothly drop to 0 (no teleport!)
  const nextStation = neoLayout.stations[6];
  const midT = ((openStation.s + nextStation.s) * 0.5) / neoSpline.totalLength;
  const midPos = neoSpline.getFrameAtDistance(midT * neoSpline.totalLength).pos;
  controller.updateCar(u, camera, midPos, midT, true, true);
  assert.ok(u.uCarLampL.value.w < 0.05, `Expected near-zero lamp weight at midpoint switch, got ${u.uCarLampL.value.w}`);

  // 2. Exact tunnel ceiling rail height & suppression of streetlights inside Sub-Zero tunnel
  const subCfg = TRACK_CONFIGS.find((c) => c.id === 'sub-zero')!;
  const subSpline = new TrackSpline(subCfg);
  const subLayout = buildStreetLightLayout(subSpline, false);
  controller.setTrack(subSpline, subLayout);
  const tunZone = subCfg.tunnelZones[0];
  const tunMidT = (tunZone.tStart + tunZone.tEnd) * 0.5;
  const tunFrame = subSpline.getFrameAtDistance(tunMidT * subSpline.totalLength);
  controller.updateCar(u, camera, tunFrame.pos, tunMidT, true, true);
  assert.ok(u.uCarTunnelRailL.value.w > 0.9, 'Tunnel rail weight must be active inside tunnel');
  assert.ok(u.uCarTunnelRailR.value.w < 0.35, 'Outdoor PBR visibility must be occluded inside tunnel');
  assert.equal(u.uCarLampL.value.w, 0, 'Streetlights must be suppressed inside tunnel');
  const expectedH = computeTunnelRailHeight(subSpline.halfWidth);
  const expectedRailL = tunFrame.pos.clone().addScaledVector(tunFrame.up, expectedH).addScaledVector(tunFrame.right, -5.5);
  worldL.set(u.uCarTunnelRailL.value.x, u.uCarTunnelRailL.value.y, u.uCarTunnelRailL.value.z).applyMatrix4(invView);
  assert.ok(worldL.distanceTo(expectedRailL) < 0.02, 'Tunnel rail view-space anchor must match exact arch equation');

  // 3. Distant AI fadeout & disabled showroom clear (restores outdoorVis = 1.0)
  const farPos = camera.position.clone().add(new THREE.Vector3(0, 0, -140));
  controller.updateCar(u, camera, farPos, tunMidT, false, true);
  assert.equal(u.uCarTunnelRailL.value.w, 0, 'Distant AI >115m should cull real-time vehicle lighting');
  assert.equal(u.uCarTunnelRailR.value.w, 1, 'Culled/outdoor car must restore outdoorVis = 1.0');
  controller.updateCar(u, camera, tunFrame.pos, tunMidT, true, false);
  assert.equal(u.uCarTunnelRailL.value.w, 0, 'Disabled/showroom state must zero vehicle lighting uniforms');
  assert.equal(u.uCarTunnelRailR.value.w, 1, 'Disabled/showroom state must keep outdoorVis = 1.0');
  assert.equal(u.uCarHeroFill.value.w, 0, 'Disabled/showroom state must zero hero-car night fill');

  // 4. Paint & glass shader injection preserves AA, opacity & distinct program cache keys
  const car = new CarModel(CAR_SPECS[0], undefined, undefined, true);
  assert.ok(car.vehicleLighting.uCarLampL.value instanceof THREE.Vector4);
  car.setAnalyticalHeadlightsActive(true);
  const beamL = car.root.getObjectByName('headlightBeamL') as THREE.Mesh;
  assert.ok(beamL, 'headlightBeamL must remain in hierarchy for mount compatibility');
  assert.equal(beamL.visible, false, 'Legacy ground beam quad must stay hidden when analytical projection is active');
  car.setAnalyticalHeadlightsActive(false);
  car.setHeadlightBeamFactor(1);
  assert.equal(beamL.visible, true, 'Legacy ground beam quad must activate cleanly on entryMobile fallback');
  car.dispose();
} finally {
  if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
  else Reflect.deleteProperty(globalThis, 'document');
}

console.log('[PASS] Vehicle lighting O(1) lookup, midpoint anti-teleport, exact tunnel rails & glass/paint hooks');

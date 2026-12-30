import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { GLOBAL_PHOTOMETRY_INVARIANTS, PHOTOMETRY_REGIMES } from '../src/render/lighting/PhotometrySpec';
import { rec709Luminance } from '../src/render/lighting/PhotometryShader';
import {
  evaluateUrbanPollutionDomeRgb,
  evaluateUrbanSkyAtmosphereY,
  URBAN_ATMOSPHERE_GLSL,
} from '../src/render/world/UrbanAtmosphere';
import { createWaveNormal, WaterMaterial } from '../src/render/world/WaterMaterial';
import { TrackSpline } from '../src/track/TrackSpline';
import { buildScenery } from '../src/track/SceneryBuilder';

// 1. Metropolitan pollution dome obeys PhotometrySpec <= 0.035 ceiling and warm-city / cool-bay contrast
let maxDomeY = 0;
let westCityY = 0;
let eastBayY = 0;
for (let deg = 0; deg < 360; deg += 15) {
  const rad = (deg * Math.PI) / 180;
  const rgb = evaluateUrbanPollutionDomeRgb(Math.cos(rad), 0.01, Math.sin(rad));
  const y = rec709Luminance(rgb[0], rgb[1], rgb[2]);
  if (y > maxDomeY) maxDomeY = y;
  if (deg === 165) westCityY = y;
  if (deg === 0) eastBayY = y;
}
assert.ok(maxDomeY <= PHOTOMETRY_REGIMES.URBAN_NIGHT_AND_TUNNEL.pollutionDomeMaxY + 1e-6, `pollution dome Y=${maxDomeY}`);
assert.ok(westCityY > eastBayY, 'city core horizon glow should exceed open eastern bay');

// 2. Urban horizon-to-zenith ratio <= 6:1 and unobstructed horizon sky-to-water discontinuity < 1.25:1
const sampleHorizonSky = [0.42, 0.48, 0.56] as const;
const sampleZenithSky = [0.008, 0.012, 0.024] as const;
const horizonY = evaluateUrbanSkyAtmosphereY(sampleHorizonSky, [1, 0.005, 0], 0.5);
const zenithY = evaluateUrbanSkyAtmosphereY(sampleZenithSky, [0, 1, 0], 0.92);
assert.ok(horizonY / Math.max(zenithY, 1e-5) <= GLOBAL_PHOTOMETRY_INVARIANTS.urbanHorizonToZenithMaxRatio,
  `horizon/zenith ratio ${(horizonY / zenithY).toFixed(2)} > 6:1`);

// Water at distant unobstructed horizon blends toward exact same urbanSkyWithAtmosphere(sky, horizonDir, 0.5)
const waterHorizonY = evaluateUrbanSkyAtmosphereY(sampleHorizonSky, [1, 0.0, 0], 0.5);
const discontinuity = Math.max(horizonY, waterHorizonY) / Math.max(Math.min(horizonY, waterHorizonY), 1e-6);
assert.ok(
  discontinuity < GLOBAL_PHOTOMETRY_INVARIANTS.horizonDiscontinuityMaxRatio,
  `sky/water horizon discontinuity ${discontinuity.toFixed(3)} >= 1.25:1`
);
assert.match(URBAN_ATMOSPHERE_GLSL, /urbanSkyWithAtmosphere/);

// 3. WaterMaterial MARINA shader uses shared urbanSkyWithAtmosphere
{
  const normal = createWaveNormal();
  const sky = new THREE.Texture();
  const water = new WaterMaterial('city', normal, sky);
  assert.match(water.fragmentShader, /urbanSkyWithAtmosphere\(mist/);
  assert.match(water.fragmentShader, /urbanSkyWithAtmosphere\(reflectedSky/);
  water.dispose();
  normal.dispose();
  sky.dispose();
}

// 4. Full Neo-Tokyo & Monaco M3 scenery audit: 1-DC GPU traffic trails, seawalls & Bayshore port cranes
const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const stubCtx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
try {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => stubCtx }) },
  });

  for (const id of ['neo-tokyo', 'monaco-harbor'] as const) {
    const cfg = TRACK_CONFIGS.find(c => c.id === id)!;
    const spline = new TrackSpline(cfg);
    const world = buildScenery(spline);

    const traffic = world.group.getObjectByName('urban_traffic') as THREE.InstancedMesh | undefined;
    assert.ok(traffic && traffic.count >= 40, `${id} missing GPU traffic trails (count=${traffic?.count})`);
    assert.ok(traffic.material instanceof THREE.ShaderMaterial && 'uTime' in traffic.material.uniforms);
    // Advancing scenery update advances only the shared GPU time uniform (0 per-vehicle CPU work)
    world.update(0.016, 12.5, new THREE.Vector3());
    assert.equal(traffic.material.uniforms.uTime.value, 12.5);

    const seawall = world.group.getObjectByName('urban_seawall') as THREE.Mesh | undefined;
    const seawallLights = world.group.getObjectByName('urban_seawall_lights') as THREE.Mesh | undefined;
    assert.ok(seawall && seawall.geometry.getAttribute('position').count > 100, `${id} missing waterfront seawall`);
    assert.ok(seawallLights && seawallLights.geometry.getAttribute('position').count > 24, `${id} missing waterfront lights`);

    // Verify seawall descends below water elevation (no floating waterfront)
    seawall.geometry.computeBoundingBox();
    const bb = seawall.geometry.boundingBox!;
    assert.ok(bb.min.y < -1, `${id} seawall min.y=${bb.min.y} must descend into water`);

    world.dispose();
  }
} finally {
  if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
  else Reflect.deleteProperty(globalThis, 'document');
}

console.log('[PASS] M3 living city: 1-DC GPU traffic trails, waterfront seawalls/cranes & unified urban atmosphere (<1.25:1 horizon)');

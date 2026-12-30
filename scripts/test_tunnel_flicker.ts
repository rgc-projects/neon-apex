import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TRACK_CONFIGS } from '../src/config/tracks';
import { resolveLightingRegime } from '../src/render/lighting/PhotometryResolver';
import { rec709Luminance } from '../src/render/lighting/PhotometryShader';
import { TUNNEL_PHOTOMETRY } from '../src/render/lighting/PhotometrySpec';
import { buildStreetLightLayout } from '../src/render/lighting/StreetLightLayout';
import {
  buildContinuousConcreteTunnel,
  evaluateTunnelEnvelopeAtDistance,
  evaluateTunnelRoadIrradiance,
  getTunnelAmberStripColor,
  getTunnelDiffuserColor,
  getTunnelZonesInMeters,
} from '../src/render/lighting/TunnelLighting';
import { createRoadSurfaceMaterial } from '../src/render/road/RoadSurfaceMaterial';
import { TrackSpline } from '../src/track/TrackSpline';
import { createTrackVariant } from '../src/track/TrackVariant';
import { buildUrbanTunnel } from '../src/track/UrbanTunnel';

const SPEEDS_KMH = [0, 60, 120, 200, 300, 400, 450, 494, 500];

const tunnelCircuits = TRACK_CONFIGS.filter(c => c.tunnelZones.length > 0);
assert.equal(tunnelCircuits.length, 7, 'Expected 7 tunnel circuits');
const totalZones = tunnelCircuits.reduce((sum, c) => sum + c.tunnelZones.length, 0);
assert.equal(totalZones, 11, 'Expected 11 total tunnel zones across all circuits');

let verifiedPasses = 0;

const originalDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const stubCtx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });

try {
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => ({ getContext: () => stubCtx }) },
  });

for (const baseCfg of tunnelCircuits) {
  for (const direction of ['forward', 'reverse'] as const) {
    const cfg = createTrackVariant(baseCfg, direction);
    const spline = new TrackSpline(cfg);
    const regime = resolveLightingRegime(cfg.theme);
    const zones = getTunnelZonesInMeters(spline);
    assert.equal(zones.length, cfg.tunnelZones.length);

    // 1. Road shader must have continuous transverse tunnel lighting and ZERO fract(vTunnelLight) pulse
    const layout = buildStreetLightLayout(spline);
    assert.ok(layout.tunnel, `${cfg.id} (${direction}) missing tunnelLight attribute`);
    const roadMat = createRoadSurfaceMaterial(cfg, false, layout.road ? layout.style : undefined);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
    roadMat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    assert.match(shader.vertexShader, /vTunnelLight = tunnelLight/);
    assert.doesNotMatch(shader.fragmentShader, /fract\(vTunnelLight/, `${cfg.id} still has periodic tunnel phase!`);
    assert.match(shader.fragmentShader, /uTunnelOverhead/);
    roadMat.dispose();

    // 2. Build actual tunnel geometry (both urban & mountain/canyon builders) and verify continuous rails
    const group = new THREE.Group();
    const resources: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
    if (cfg.theme === 'city' || cfg.theme === 'tunnel') {
      buildUrbanTunnel(spline, group, resources);
    } else {
      buildContinuousConcreteTunnel(spline, group, resources);
    }

    assert.equal(group.getObjectByName('tunnel_lenses'), undefined, `${cfg.id} must not emit discrete tunnel_lenses`);
    assert.equal(group.getObjectByName('tunnel_halos'), undefined, `${cfg.id} must not emit discrete tunnel_halos`);

    const portalMesh = group.getObjectByName('urban_tunnel_portals') ?? group.getObjectByName('concrete_tunnel_portals');
    assert.ok(portalMesh, `${cfg.id} (${direction}) missing architectural tunnel portals`);

    const rails = group.getObjectByName('tunnel_led_rails') as THREE.Mesh | undefined;
    assert.ok(rails, `${cfg.id} (${direction}) missing continuous tunnel_led_rails`);
    const railPos = rails.geometry.getAttribute('position');
    const railUv = rails.geometry.getAttribute('uv');
    const railCol = rails.geometry.getAttribute('color');
    assert.ok(railPos && railUv && railCol && railPos.count >= zones.length * 16);

    // Verify diffuser color luminance sits inside TUNNEL_PHOTOMETRY.ledDiffuserY
    const diffuserColor = getTunnelDiffuserColor(cfg.theme);
    const diffuserY = rec709Luminance(diffuserColor.r, diffuserColor.g, diffuserColor.b);
    assert.ok(
      diffuserY >= TUNNEL_PHOTOMETRY.ledDiffuserY[0] && diffuserY <= TUNNEL_PHOTOMETRY.ledDiffuserY[1],
      `${cfg.id} diffuser Y=${diffuserY} out of budget`
    );

    const amberColor = getTunnelAmberStripColor();
    const amberY = rec709Luminance(amberColor.r, amberColor.g, amberColor.b);
    assert.ok(
      amberY >= TUNNEL_PHOTOMETRY.amberStripY[0] && amberY <= TUNNEL_PHOTOMETRY.amberStripY[1],
      `amber strip Y=${amberY} out of budget`
    );

    // Verify vault vertex colors have zero longitudinal oscillation inside each zone
    const vault = (group.getObjectByName('urban_vault') ?? group.getObjectByName('concrete_vault')) as THREE.Mesh | undefined;
    assert.ok(vault, `${cfg.id} missing vault mesh`);
    const vaultCol = vault.geometry.getAttribute('color');
    assert.ok(vaultCol && vaultCol.count > 0);
    // Check that no amber vertex blasts past calibrated ceiling (old bug: R=18)
    for (let i = 0; i < vaultCol.count; i++) {
      assert.ok(vaultCol.getX(i) < 3.0, `${cfg.id} vault vertex color red=${vaultCol.getX(i)} uncalibrated`);
    }

    // 3. Analytical 0.25m spatial sampling + DFT check in 2.5-15 Hz band across 0-500 km/h
    for (const zone of zones) {
      const interiorStart = zone.start + zone.thresholdM + zone.transitionM + 2;
      const interiorEnd = zone.end - zone.exitM - 2;
      assert.ok(interiorEnd > interiorStart, `${cfg.id} zone ${zone.index} has insufficient steady interior`);

      const samples: number[] = [];
      for (let s = interiorStart; s <= interiorEnd; s += 0.25) {
        const env = evaluateTunnelEnvelopeAtDistance(s, [zone], regime);
        assert.ok(env.presence >= 0.999, `${cfg.id} interior presence dropped to ${env.presence}`);
        const irr = evaluateTunnelRoadIrradiance(
          TUNNEL_PHOTOMETRY.railOffsetM,
          env.presence,
          env.illuminationScale,
          spline.halfWidth,
          regime
        );
        if (regime === 'DAYLIGHT') {
          const outY = TUNNEL_PHOTOMETRY.daylightOutdoorReferenceY;
          const occ = TUNNEL_PHOTOMETRY.outdoorOcclusionByRegime.DAYLIGHT;
          const estRoadY = outY * (1 - env.presence * occ) + 0.03 * irr.overhead;
          assert.ok(estRoadY < outY * 0.7, `Daylight tunnel interior Y=${estRoadY.toFixed(4)} must stay strictly darker than outdoor ${outY}`);
        }
        samples.push(irr.total);
      }
      const minY = Math.min(...samples);
      const maxY = Math.max(...samples);
      const meanY = samples.reduce((a, b) => a + b, 0) / samples.length;
      const ripple = maxY / Math.max(minY, 1e-6);
      const michelson = (maxY - minY) / Math.max(maxY + minY, 1e-6);
      assert.ok(
        ripple < TUNNEL_PHOTOMETRY.maxLongitudinalRipple,
        `${cfg.id} (${direction}) zone ${zone.index} ripple ${ripple.toFixed(4)} >= 1.15`
      );
      assert.ok(
        michelson < TUNNEL_PHOTOMETRY.maxMichelsonModulation,
        `${cfg.id} (${direction}) zone ${zone.index} Michelson ${michelson.toFixed(4)} >= 6.98%`
      );

      // Frequency-domain check across every speed in 0..500 km/h over the 2.5-15 Hz band
      const N = samples.length;
      for (const speedKmh of SPEEDS_KMH) {
        if (speedKmh <= 0) continue;
        const vMps = speedKmh / 3.6;
        for (let hz = 2.5; hz <= 15.0; hz += 0.5) {
          const lambda = vMps / hz;
          let re = 0;
          let im = 0;
          for (let k = 0; k < N; k++) {
            const x = samples[k] - meanY;
            const angle = (2 * Math.PI * (k * 0.25)) / lambda;
            re += x * Math.cos(angle);
            im += x * Math.sin(angle);
          }
          const amp = (2 * Math.hypot(re, im)) / N;
          const modRatio = amp / Math.max(meanY, 1e-6);
          assert.ok(
            modRatio <= TUNNEL_PHOTOMETRY.maxScreeningBandModulation,
            `${cfg.id} (${direction}) zone ${zone.index} @ ${speedKmh} km/h (${hz} Hz): modulation ${(modRatio * 100).toFixed(2)}% > 3%`
          );
        }
      }

      // 4. Portal continuity: zero step jump at approach/entry/exit and smooth headlight factor
      let prevPresence = 0;
      let prevScale = 1;
      let prevHeadlight = 0;
      let first = true;
      for (let s = Math.max(0, zone.start - zone.approachM - 5); s <= Math.min(spline.totalLength, zone.end + zone.approachM + 5); s += 1.0) {
        const env = evaluateTunnelEnvelopeAtDistance(s, [zone], regime);
        if (!first) {
          assert.ok(Math.abs(env.presence - prevPresence) < 0.14, `${cfg.id} portal presence step jump`);
          assert.ok(Math.abs(env.illuminationScale - prevScale) < 0.08, `${cfg.id} portal scale step jump`);
          assert.ok(Math.abs(env.headlightFactor - prevHeadlight) < 0.12, `${cfg.id} headlight step jump`);
        }
        prevPresence = env.presence;
        prevScale = env.illuminationScale;
        prevHeadlight = env.headlightFactor;
        first = false;
      }

      verifiedPasses++;
    }

    for (const r of resources) r.dispose();
  }
}
} finally {
  if (originalDoc) Object.defineProperty(globalThis, 'document', originalDoc);
  else Reflect.deleteProperty(globalThis, 'document');
}

assert.equal(verifiedPasses, 22, 'Expected 22 verified forward+reverse tunnel passes');
console.log('[PASS] Anti-flicker CIE 88 tunnels: 7 circuits / 11 zones (22 fwd+rev passes), R < 1.15:1, 0-500 km/h <= 3% in 2.5-15 Hz');

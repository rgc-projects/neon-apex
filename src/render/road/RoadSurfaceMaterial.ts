import * as THREE from 'three';
import { isCyberNightTrack, resolveTrackPhotometry, type ResolvedTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { INTERACTION_PHOTOMETRY, TUNNEL_PHOTOMETRY } from '../lighting/PhotometrySpec';
import { HEADLIGHT_PROJECTION_GLSL, SHARED_HEADLIGHT_UNIFORMS } from '../lighting/HeadlightProjection';
import { TUNNEL_LENS_OFFSET, isRuralLampTrack, type StreetLightStyle } from '../lighting/StreetLightLayout';
import { isDaytimeTrack } from '../lighting/WorldLighting';
import type { TrackConfig, TrackTheme } from '../../types';

type Scan = 'asphalt-mountain' | 'asphalt-track' | 'shoulder-gravel';

// The same three samplers stay bound during loading. Small neutral maps also let
// the paint shader run on the first frame and survive an offline asset failure.
function placeholder(rgb: number[], color: boolean): THREE.Texture {
  let texture: THREE.Texture;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    texture = new THREE.DataTexture(new Uint8Array([...rgb, 255]), 1, 1);
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgb(' + rgb.join(',') + ')';
    ctx.fillRect(0, 0, 64, 64);
    if (color) {
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      for (let i = 0; i < 800; i++) ctx.fillRect(Math.random() * 64, Math.random() * 64, 1, 1);
    }
    texture = new THREE.CanvasTexture(canvas);
  }
  texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

type ScanMaps = { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture };
const scans = new Map<string, ScanMaps>();

// On context loss, detach GPU listeners even for scans from inactive routes.
// Preserve decoded images so the restored renderer can upload them again.
export function releaseRoadTextureBuffers(): void {
  for (const { map, normalMap, orm } of scans.values()) {
    map.dispose();
    normalMap.dispose();
    orm.dispose();
  }
}

export function disposeRoadTextures(): void {
  releaseRoadTextureBuffers();
  for (const { map, normalMap, orm } of scans.values()) {
    for (const texture of [map, normalMap, orm]) {
      if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
    }
  }
  scans.clear();
}

function getScan(scan: Scan, entry: boolean): ScanMaps {
  const key = scan + (entry ? '-1k' : '-2k');
  const cached = scans.get(key);
  if (cached) return cached;
  const gravel = scan === 'shoulder-gravel';
  const map = placeholder(gravel ? [124, 101, 78] : scan === 'asphalt-track' ? [37, 36, 38] : [88, 89, 90], true);
  const normalMap = placeholder([128, 128, 255], false);
  const orm = placeholder([255, 210, 0], false);
  const maps = { map, normalMap, orm };
  scans.set(key, maps);

  if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
    const load = async (texture: THREE.Texture, channel: string) => {
      const url = `${import.meta.env.BASE_URL}world/road/${scan}-${channel}.webp`;
      let image: HTMLImageElement | HTMLCanvasElement | ImageBitmap;
      // Decode from the compressed blob. Passing an HTMLImageElement to
      // createImageBitmap forces a synchronous decode on desktop Chrome.
      try {
        const response = await fetch(url);
        if (!response.ok) return;
        image = await createImageBitmap(await response.blob(), {
          imageOrientation: 'flipY', colorSpaceConversion: 'none',
          ...(entry ? { resizeWidth: 1024, resizeHeight: 1024 } : {}),
        });
      } catch {
        // Older WebViews may lack ImageBitmap or its flip/resize options.
        try {
          const original = await new THREE.ImageLoader().loadAsync(url);
          if (entry && original.width > 1024) {
            image = document.createElement('canvas');
            image.width = image.height = 1024;
            image.getContext('2d')!.drawImage(original, 0, 0, 1024, 1024);
          } else image = original;
        } catch { return; } // Leave the neutral placeholder intact offline.
      }
      if (scans.get(key) !== maps) {
        if ('close' in image) image.close();
        return;
      }
      // Release immutable WebGL storage before changing the image dimensions.
      texture.dispose();
      texture.image = image;
      texture.anisotropy = entry ? 2 : 8;
      texture.needsUpdate = true;
    };
    load(map, 'albedo');
    load(normalMap, 'norm');
    load(orm, 'orm');
  }
  return maps;
}

function scannedSurface(scan: Scan, entry: boolean): THREE.MeshStandardMaterial {
  const { map, normalMap, orm } = getScan(scan, entry);
  const material = new THREE.MeshStandardMaterial({
    map, normalMap, roughnessMap: orm, aoMap: orm, aoMapIntensity: 0.78,
    normalScale: new THREE.Vector2(0.65, 0.65),
  });
  material.userData.preserveShader = true;
  return material;
}

export function createShoulderMaterial(theme: TrackTheme, entry = false): THREE.MeshStandardMaterial {
  if (['city', 'bridge', 'coaster', 'tunnel', 'fjord', 'manx', 'nujiang'].includes(theme)) {
    const apron = new THREE.MeshStandardMaterial({ color: 0x353e50, roughness: 0.87, metalness: 0.02 });
    apron.name = 'concrete';
    return apron;
  }
  const material = scannedSurface('shoulder-gravel', entry);
  material.name = 'gravel';
  // This gravel ORM has a near-black G channel. Keep dry aggregate diffuse.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor = 0.83 + 0.14 * roughnessFactor;');
  };
  material.customProgramCacheKey = () => 'gravel_v1';
  return material;
}

// Normalized unit-luminance colors so regime irradiance coefficients map directly to scene-linear Y.
function unitLuminanceColor(r: number, g: number, b: number): THREE.Color {
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const inv = y > 1e-5 ? 1 / y : 1;
  return new THREE.Color(r * inv, g * inv, b * inv);
}

// Single ordered lighting composition after Three.js PBR:
//   L = (1 - P * O) * D + (1 - P) * Lamps + P * Tunnel + Headlights
// Consolidating into one injection avoids reverse-order `.replace` bugs and enforces the global luminance ladder.
function installOrderedRoadLighting(
  shader: THREE.WebGLProgramParametersWithUniforms,
  cfg: TrackConfig,
  photometry: ResolvedTrackPhotometry,
  activeLamps: StreetLightStyle | undefined,
  denseLamps: boolean,
  hasTunnel: boolean,
  enableHeadlights: boolean,
  cyber: boolean,
  hasRailNeon: boolean
) {
  let vDecl = '';
  let vBody = '';
  let fDecl = '';
  let fBody = '';

  const isUrbanNight = photometry.regime === 'URBAN_NIGHT_AND_TUNNEL';
  const isDaylight = photometry.regime === 'DAYLIGHT';

  // 1. Tunnel outdoor occlusion (applied FIRST before exterior lamps, tunnel lights, and headlights)
  if (hasTunnel) {
    const urban = cfg.theme === 'city' || cfg.theme === 'tunnel';
    const tc = TUNNEL_PHOTOMETRY.roadTransverse;
    const rt = TUNNEL_PHOTOMETRY.roadTransverseByRegime[photometry.regime];
    const occlusion = TUNNEL_PHOTOMETRY.outdoorOcclusionByRegime[photometry.regime];
    shader.uniforms.uTunnelOverhead = {
      value: urban ? unitLuminanceColor(0.76, 0.88, 1.0) : unitLuminanceColor(0.95, 0.88, 0.78),
    };
    shader.uniforms.uTunnelAmber = { value: unitLuminanceColor(1.0, 0.34, 0.05) };
    shader.uniforms.uTunnelParams = {
      value: new THREE.Vector4(rt.baseIrradiance, rt.railIrradiance, rt.grazingSpecGain, rt.amberEdgeGain),
    };
    shader.uniforms.uTunnelOcclusion = { value: occlusion };

    vDecl += 'attribute vec2 tunnelLight;\nvarying highp vec2 vTunnelLight;\n';
    vBody += '\nvTunnelLight = tunnelLight;';
    fDecl += `varying highp vec2 vTunnelLight;
uniform vec3 uTunnelOverhead;
uniform vec3 uTunnelAmber;
uniform vec4 uTunnelParams;
uniform float uTunnelOcclusion;
`;
    fBody += `
float tunnelP = clamp(vTunnelLight.y, 0.0, 1.0);
float outdoorVis = 1.0 - tunnelP * uTunnelOcclusion;
reflectedLight.directDiffuse *= outdoorVis;
reflectedLight.indirectDiffuse *= outdoorVis;
reflectedLight.directSpecular *= outdoorVis;
reflectedLight.indirectSpecular *= outdoorVis;
`;
  }

  // 2. All-track dry asphalt micro-cavity specular occlusion (eliminates milky white grazing sky-IBL veil
  // across daylight, dusk & night while preserving painted markings and direct sun/lamp/headlight specular).
  const specKnee = isUrbanNight ? '0.006' : isDaylight ? '0.011' : '0.008';
  const specCeil = isUrbanNight ? '0.014' : isDaylight ? '0.024' : '0.017';
  const specScale = isUrbanNight ? '0.85' : isDaylight ? '0.32' : '0.52';
  fBody += `
{
  vec3 occSpec = reflectedLight.indirectSpecular * (${specScale} + 0.14 * uRoad.y);
  reflectedLight.indirectSpecular = mix(
    limitLuminance(occSpec, ${specKnee}, ${specCeil}),
    reflectedLight.indirectSpecular,
    paint
  );
}
`;

  // 3. Exterior streetlights weighted by (1 - P)
  const ruralLamps = !denseLamps && isRuralLampTrack(cfg);
  if (activeLamps) {
    shader.uniforms.uLampColor = { value: new THREE.Color(activeLamps.color) };
    shader.uniforms.uLampParams = { value: new THREE.Vector2(activeLamps.diffuseIntensity, activeLamps.specIntensity) };
    shader.uniforms.uLampDiffLimit = {
      value: new THREE.Vector2(photometry.lampDiffuseLimit.knee, photometry.lampDiffuseLimit.ceiling),
    };
    shader.uniforms.uLampSpecLimit = {
      value: new THREE.Vector2(photometry.lampSpecularLimit.knee, photometry.lampSpecularLimit.ceiling),
    };
    vDecl += `attribute vec4 lampLeft;
attribute vec4 lampRight;
varying vec4 vLampLeft;
varying vec4 vLampRight;
${denseLamps ? 'attribute float lampOverlap;\nvarying float vLampOverlap;\n' : ''}${ruralLamps ? 'attribute float ruralLampEnv;\nvarying float vRuralLampEnv;\n' : ''}`;
    vBody += `
vLampLeft = vec4(mat3(modelViewMatrix) * (lampLeft.xyz - position), lampLeft.w);
vLampRight = vec4(mat3(modelViewMatrix) * (lampRight.xyz - position), lampRight.w);${denseLamps ? '\nvLampOverlap = lampOverlap;' : ''}${ruralLamps ? '\nvRuralLampEnv = ruralLampEnv;' : ''}`;
    fDecl += `varying vec4 vLampLeft;
varying vec4 vLampRight;
${denseLamps ? 'varying float vLampOverlap;\n' : ''}${ruralLamps ? 'varying float vRuralLampEnv;\n' : ''}uniform vec3 uLampColor;
uniform vec2 uLampParams;
uniform vec2 uLampDiffLimit;
uniform vec2 uLampSpecLimit;
`;
    const ruralGain = cfg.theme === 'island' ? '0.80' : '0.45';
    fBody += `
{
  float ds = vLampLeft.w;
  float tunnelFade = ${hasTunnel ? '(1.0 - tunnelP)' : '1.0'};
  float mask = min(vLampRight.w * tunnelFade, 1.0 - smoothstep(16.0, 24.0, abs(ds)));
  vec3 lampDiff = vec3(0.0);
  vec3 lampSpec = vec3(0.0);
  float diffGain = uLampParams.x * mix(mix(3.2, 2.8, uRoad.z), 1.35, paint);
  vec3 V = geometryViewDir;
  float viewDist = length(vViewPosition);
${denseLamps ? `
  float overlapEnv = vLampOverlap * tunnelFade;
  if (overlapEnv > 0.001) {
    // Calibrated stationary dense overlap: wide-deck bridge redistributes transverse lamp fill
    // energy-conservingly across its 32m deck so shaded 34-deg banked turns retain center readability.
    float laneDist = max(0.0, uRoad.x - 3.2 - lateral);
    float acrossLeft = lateral + (uRoad.x - 3.2);
    float transverse = exp(-pow2(laneDist / ${cfg.theme === 'bridge' ? '8.0' : '5.4'})) + exp(-pow2(acrossLeft / ${cfg.theme === 'bridge' ? '8.0' : '5.4'}));
    float smoothAtten = ${cfg.theme === 'bridge' ? '0.2328213' : '0.30'} * min(1.30, transverse);
    lampDiff += uLampColor * (overlapEnv * smoothAtten) * material.diffuseColor * diffGain;
  }` : ruralLamps ? `
  float ruralEnv = vRuralLampEnv * tunnelFade;
  if (ruralEnv > 0.001) {
    // IES Type III-inspired wide full-carriageway sodium illumination with natural 2.09:1 pole rhythm
    // and zero Voronoi mid-span seams, leaving specular localized to actual luminaire heads.
    float offsetM = uRoad.x - 3.2;
    float transverse = exp(-0.5 * pow2((lateral - offsetM) / 9.0)) + exp(-0.5 * pow2((lateral + offsetM) / 9.0));
    lampDiff += uLampColor * material.diffuseColor * (diffGain * ruralEnv * transverse * ${ruralGain});
  }` : ''}
  if (mask > 0.0) {
    vec3 axis = normalize(vLampRight.xyz - vLampLeft.xyz);
    PhysicalMaterial film = material;
    film.roughness = mix(${denseLamps ? '0.52, 0.62' : '0.48, 0.58'}, smoothstep(14.0, 85.0, viewDist));
    float sheen = uLampParams.y * ${denseLamps ? '0.28' : '0.32'} * smoothstep(6.0, 18.0, viewDist) * (1.0 - paint * 0.82);
    for (int head = 0; head < 2; ++head) {
      vec3 delta = head == 0 ? vLampLeft.xyz : vLampRight.xyz;
      float dist2 = max(dot(delta, delta), 16.0);
      vec3 L = delta * inversesqrt(dist2);
      float lateralM = dot(delta, axis);
      float radius2 = pow2(lateralM / 6.8) + pow2(ds / 11.5);
      float heightAtten = min(1.0, 118.0 / dist2);
      vec3 incident = uLampColor * (mask * heightAtten * saturate(dot(normal, L)));
${denseLamps || ruralLamps ? '' : '      lampDiff += incident * material.diffuseColor * diffGain * exp(-1.15 * radius2);\n'}      lampSpec += incident * BRDF_GGX(L, V, normal, film) * sheen * exp(-0.85 * radius2);
    }
  }
  reflectedLight.directDiffuse += limitLuminance(lampDiff, uLampDiffLimit.x, uLampDiffLimit.y);
  reflectedLight.directSpecular += limitLuminance(lampSpec, uLampSpecLimit.x, uLampSpecLimit.y);
}
`;
  }

  // 4. Continuous CIE 88 transverse-only tunnel illumination weighted by P
  if (hasTunnel) {
    const tc = TUNNEL_PHOTOMETRY.roadTransverse;
    fBody += `
if (tunnelP > 0.001) {
  float across = lateral - ${TUNNEL_LENS_OFFSET.toFixed(2)};
  float pool = exp(-${tc.lateralFalloff.toFixed(4)} * across * across);
  float amber = exp(-${tc.amberEdgeFalloff.toFixed(3)} * max(0.0, uRoad.x - lateral));
  float env = tunnelP * vTunnelLight.x;
  vec3 overhead = uTunnelOverhead * (uTunnelParams.x + uTunnelParams.y * pool);
  vec3 emergency = uTunnelAmber * (uTunnelParams.w * amber);
  float grazing = 1.0 - saturate(dot(geometryViewDir, normal));
  reflectedLight.directDiffuse += material.diffuseColor * (env * overhead + tunnelP * emergency);
  reflectedLight.directSpecular += (1.0 - 0.8 * paint) *
    (uTunnelParams.z * env * overhead * pool * pow2(grazing) + ${tc.amberSpecGain.toFixed(4)} * tunnelP * emergency);
}
`;
  }

  // 5. Analytical ECE R112 dual-beam player headlights
  if (enableHeadlights) {
    Object.assign(shader.uniforms, SHARED_HEADLIGHT_UNIFORMS);
    const p = INTERACTION_PHOTOMETRY;
    const asphaltMax = cyber ? p.cyberHeadlightAsphaltMaxY
      : isDaylight ? p.headlightDaylightTunnelAsphaltMaxY : p.headlightAsphaltMaxY;
    const paintMax = cyber ? p.cyberHeadlightPaintMaxY : p.headlightPaintMaxY;
    const specMax = cyber ? p.cyberHeadlightAsphaltSpecMaxY : p.headlightAsphaltSpecMaxY;
    // Keep the extra decimal needed for the cyber knees without changing other shader variants.
    const limits = (maxY: number, digits = 4) =>
      `${(maxY * 0.68).toFixed(cyber ? digits + 1 : digits)}, ${maxY.toFixed(digits)}`;

    vDecl += 'attribute float routeS;\nvarying highp float vRoadRouteS;\n';
    vBody += '\nvRoadRouteS = routeS;';
    fDecl += 'varying highp float vRoadRouteS;\n#define ROAD_HEADLIGHT_SOFT_CUTOFF 1\n' + HEADLIGHT_PROJECTION_GLSL;
    fBody += `
{
  float hlZ;
  vec3 hlL;
  float hlBeam = evalDualHeadlightBeam(-vViewPosition, vRoadRouteS, 55.0, 75.0, hlZ, hlL);
  if (hlBeam > 0.0005) {
    float ndl = saturate(dot(normal, hlL));
    float asphaltGain = hlBeam * (0.28 + 1.75 * ndl) * (1.0 - paint * 0.72);
    vec3 hlAsphalt = uHeadlightColor * material.diffuseColor * (asphaltGain * ${cyber ? '1.80' : '2.85'});
    vec3 hlPaint = uHeadlightColor * material.diffuseColor * (hlBeam * paint * ${cyber ? '4.20' : '3.60'});
    reflectedLight.directDiffuse += limitLuminance(hlAsphalt, ${limits(asphaltMax)})
      + limitLuminance(hlPaint, ${limits(paintMax, 3)});
    PhysicalMaterial hlFilm = material;
    hlFilm.roughness = clamp(material.roughness * 0.90, 0.44, 0.72);
    vec3 hlSpec = uHeadlightColor * BRDF_GGX(hlL, geometryViewDir, normal, hlFilm)
      * (hlBeam * ndl * (0.32 - 0.24 * paint));
    reflectedLight.directSpecular += limitLuminance(hlSpec, ${limits(specMax)});
  }
}
`;
  }

  // 5b. Analytical semi-wet obsidian neon guardrail reflections on cyber night tracks (0 extra RTs/passes)
  if (hasRailNeon) {
    const railKnee = INTERACTION_PHOTOMETRY.cyberRailReflKneeY.toFixed(3);
    const railMax = INTERACTION_PHOTOMETRY.cyberRailReflMaxY.toFixed(3);
    shader.uniforms.uRailLeftCol = { value: new THREE.Color(cfg.railLeftColor) };
    shader.uniforms.uRailRightCol = { value: new THREE.Color(cfg.railRightColor) };
    fDecl += 'uniform vec3 uRailLeftCol;\nuniform vec3 uRailRightCol;\n';
    fBody += `
{
  float dLeft = max(0.0, uRoad.x + roadM.x);
  float dRight = max(0.0, uRoad.x - roadM.x);
  float edgeL = exp(-dLeft / 2.85);
  float edgeR = exp(-dRight / 2.85);
  float ndv = saturate(dot(normal, geometryViewDir));
  float fresnel = pow2(1.0 - ndv) * (0.30 + 0.70 * (1.0 - ndv));
  // Real 2K asphalt normal-perturbed Fresnel + scanned micro-roughness breakup (no flat painted bands)
  float microGloss = clamp(0.42 + (0.69 - material.roughness) * 2.6, 0.28, 1.0);
  float railMask = ${hasTunnel ? '(1.0 - tunnelP) * ' : ''}(1.0 - paint * 0.78) * microGloss;
  vec3 railCol = uRailLeftCol * edgeL + uRailRightCol * edgeR;
  vec3 railRefl = railCol * ((0.028 + 0.092 * fresnel) * railMask);
  reflectedLight.indirectSpecular += limitLuminance(railRefl, ${railKnee}, ${railMax});
}
`;
  }

  // 6. Hard daylight tunnel ceiling guarantee: unpainted tunnel asphalt never exceeds outdoor broad daylight.
  if (hasTunnel && isDaylight) {
    const outY = TUNNEL_PHOTOMETRY.daylightOutdoorReferenceY.toFixed(4);
    const inMaxY = TUNNEL_PHOTOMETRY.daylightInteriorMaxY.toFixed(4);
    fBody += `
if (tunnelP > 0.001 && paint < 0.15) {
  float maxTunY = mix(${outY}, ${inMaxY}, tunnelP);
  vec3 totalRoad = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse
    + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
  float curY = luma709(totalRoad);
  if (curY > maxTunY) {
    float sc = mix(maxTunY / max(curY, 1e-5), 1.0, paint / 0.15);
    reflectedLight.directDiffuse *= sc;
    reflectedLight.indirectDiffuse *= sc;
    reflectedLight.directSpecular *= sc;
    reflectedLight.indirectSpecular *= sc;
  }
}
`;
  }

  shader.vertexShader = vDecl + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + vBody);
  shader.fragmentShader = fDecl + shader.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + fBody);
}

export function createRoadSurfaceMaterial(
  cfg: TrackConfig, entry = false, lamps?: StreetLightStyle, denseLamps = false
): THREE.MeshStandardMaterial {
  const photometry = resolveTrackPhotometry(cfg.theme);
  const cyber = isCyberNightTrack(cfg.theme);
  const activeLamps = lamps?.enabled && !photometry.isDaytime ? lamps : undefined;
  const hasTunnel = cfg.tunnelZones.length > 0;
  const mountain = ['nujiang', 'mountain', 'akina', 'canyon', 'sakura'].includes(cfg.theme);
  const touge = cfg.theme === 'akina' || cfg.theme === 'mountain';
  const wet = cfg.theme === 'manx';
  const dusk = photometry.regime === 'GOLDEN_DUSK';
  const urbanSatin = (cfg.theme === 'city' || cfg.theme === 'tunnel' || cfg.theme === 'coaster') && !entry;
  const hasRailNeon = urbanSatin;
  const material = scannedSurface(mountain ? 'asphalt-mountain' : 'asphalt-track', entry);

  // Calibrated base tint + measured decoded scan median Y + regime-matched charcoal-slate target
  // (night/dusk 0.0335–0.0345 prevents ACES black-void crush; bright daylight 0.0235–0.0245 stays crisp dark tarmac).
  let scanMedianY: number;
  let targetRoadY: number;
  if (mountain) {
    material.color.setRGB(0.22, 0.24, 0.28);
    scanMedianY = 0.0217;
    targetRoadY = photometry.isDaytime ? 0.0235 : 0.0345;
  } else if (photometry.isDaytime) {
    material.color.setRGB(0.46, 0.49, 0.54);
    scanMedianY = 0.0057;
    targetRoadY = 0.0245;
  } else if (cyber) {
    material.color.setRGB(0.54, 0.56, 0.60);
    scanMedianY = 0.00645;
    targetRoadY = 0.0335;
  } else {
    material.color.setRGB(0.54, 0.57, 0.62);
    scanMedianY = 0.0067;
    targetRoadY = 0.0345;
  }

  material.normalScale.setScalar(cyber ? 0.40 : wet ? 0.64 : dusk ? 0.45 : 0.56);
  material.roughness = touge ? 0.64 : wet ? 0.70 : mountain ? 0.86 : dusk ? 0.76 : 0.71;
  // Tiered highway marking widths, paint coverage & glass-bead retroreflective floor (daylight = no floor)
  const yellowW = cyber ? '0.100' : touge ? '0.096' : dusk ? '0.094' : '0.090';
  const edgeW = cyber ? '0.145' : touge ? '0.135' : dusk ? '0.130' : '0.120';
  const dashW = cyber ? '0.108' : touge ? '0.105' : dusk ? '0.102' : '0.098';
  const whiteMix = cyber ? '0.94' : touge ? '0.90' : dusk ? '0.88' : '0.85';
  const yellowMix = cyber ? '0.98' : touge ? '0.96' : dusk ? '0.95' : '0.94';
  const paintFloorExpr = cyber
    ? 'white * vec3(0.52, 0.55, 0.60) + yellow * vec3(0.58, 0.37, 0.018)'
    : touge
      ? 'white * vec3(0.22, 0.23, 0.25) + yellow * vec3(0.28, 0.175, 0.008)'
      : dusk
        ? 'white * vec3(0.16, 0.165, 0.175) + yellow * vec3(0.20, 0.125, 0.006)'
        : '';
  material.onBeforeCompile = shader => {
    shader.uniforms.uRoad = { value: new THREE.Vector3(cfg.roadWidth * 0.5, wet || touge ? 1 : 0, mountain ? 1 : 0) };
    shader.uniforms.uScanMedianY = { value: scanMedianY };
    shader.uniforms.uTargetRoadY = { value: targetRoadY };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${PHOTOMETRY_GLSL}
uniform vec3 uRoad;
uniform float uScanMedianY;
uniform float uTargetRoadY;
float stripe(float distanceM, float halfWidth, float aa) {
  return (1.0 - smoothstep(halfWidth - aa, halfWidth + aa, abs(distanceM))) * min(1.0, halfWidth / aa);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
// Proportional reflectance alignment: locks median tarmac to rich deep charcoal while preserving
// full 2K photogrammetry aggregate contrast (soft shoulder only caps extreme bright pebble outliers).
{
  float scanY = max(luma709(diffuseColor.rgb), 1e-5);
  float scaledY = scanY * (uTargetRoadY / uScanMedianY);
  float targetScanY = scaledY / (1.0 + max(0.0, scaledY - 0.072) * 10.0);
  diffuseColor.rgb *= targetScanY / scanY;
}
vec2 roadM = vMapUv * 6.0;
float lateral = abs(roadM.x);
float aa = max(0.002, 0.55 * fwidth(roadM.x));
float yellow = stripe(lateral - 0.16, ${yellowW}, aa);
float edge = uRoad.x - 1.15;
float dash = stripe(mod(roadM.y, 9.0) - 4.5, 1.85, max(0.01, 0.5 * fwidth(roadM.y)));
float white = max(stripe(lateral - edge, ${edgeW}, aa), dash * stripe(lateral - edge * 0.5, ${dashW}, aa));
float paint = max(white, yellow);
// Subtle realistic rubbered-in lane wear adds tonal depth across carriageways without striping
float laneCenter = abs(lateral - edge * 0.5);
float wear = exp(-pow2(laneCenter / max(1.6, edge * 0.24)));
diffuseColor.rgb *= mix(1.0, 0.90, wear * (1.0 - paint));
float dust = smoothstep(edge - 1.0, edge + 1.2, lateral) * uRoad.z;
diffuseColor.rgb *= mix(vec3(1.0), vec3(1.24, 1.20, 1.14), dust);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.86, 0.89), white * ${whiteMix});
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.68, 0.03), yellow * ${yellowMix});`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float grain = texelRoughness.g - 0.8;
${urbanSatin ? `float satinR = clamp(0.61 + 0.11 * grain, 0.52, 0.69);
roughnessFactor = mix(satinR, 0.72, paint);` : `float dryR = roughness + grain * 0.14;
float wetR = uRoad.z > 0.5 ? clamp(roughness + grain * 0.1, 0.58, 0.65)
                          : clamp(roughness + grain * 0.12, 0.62, 0.74);
roughnessFactor = mix(mix(dryR, clamp(dryR, 0.76, 0.88), uRoad.z), wetR, uRoad.y);
roughnessFactor = mix(roughnessFactor, 0.72, paint);`}`);
    installOrderedRoadLighting(shader, cfg, photometry, activeLamps, denseLamps, hasTunnel, !entry, cyber, hasRailNeon);
    if (paintFloorExpr) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
vec3 paintFloor = ${paintFloorExpr};
outgoingLight = max(outgoingLight, paintFloor);
#include <opaque_fragment>`);
    }
  };
  const ruralCacheSuffix = activeLamps && !denseLamps && isRuralLampTrack(cfg) ? '_rural_v1' : '';
  material.customProgramCacheKey = () =>
    'metric_road_v14_' + photometry.regime + (activeLamps ? '_lamps' : '') + (denseLamps ? '_dense' : '') + (denseLamps && cfg.theme === 'bridge' ? '_baywide' : '') + ruralCacheSuffix + (urbanSatin ? '_neo' : '') + (hasTunnel ? '_tunnel' : '') + (!entry ? '_hl' : '') + (cyber ? '_cyber' : '') + (hasRailNeon ? '_railrefl' : '');
  return material;
}

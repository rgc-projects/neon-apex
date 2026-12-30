import * as THREE from 'three';
import { resolveTrackPhotometry, type ResolvedTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { INTERACTION_PHOTOMETRY, TUNNEL_PHOTOMETRY } from '../lighting/PhotometrySpec';
import { HEADLIGHT_PROJECTION_GLSL, SHARED_HEADLIGHT_UNIFORMS } from '../lighting/HeadlightProjection';
import { TUNNEL_LENS_OFFSET, type StreetLightStyle } from '../lighting/StreetLightLayout';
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
    map, normalMap, roughnessMap: orm, aoMap: orm, aoMapIntensity: 0.55,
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

// The vectors to the two physical lenses interpolate exactly in view space
// on each triangle, even on banked turns. No texture lookup or light list.
function addRoadLamps(
  shader: THREE.WebGLProgramParametersWithUniforms,
  style: StreetLightStyle,
  photometry: ResolvedTrackPhotometry,
  hasTunnel: boolean,
  denseLamps: boolean,
  satinAsphalt: boolean
) {
  shader.uniforms.uLampColor = { value: new THREE.Color(style.color) };
  shader.uniforms.uLampParams = { value: new THREE.Vector2(style.diffuseIntensity, style.specIntensity) };
  shader.uniforms.uLampDiffLimit = {
    value: new THREE.Vector2(photometry.lampDiffuseLimit.knee, photometry.lampDiffuseLimit.ceiling),
  };
  shader.uniforms.uLampSpecLimit = {
    value: new THREE.Vector2(photometry.lampSpecularLimit.knee, photometry.lampSpecularLimit.ceiling),
  };
  const varyings = `
varying vec4 vLampLeft;
varying vec4 vLampRight;
${denseLamps ? 'varying float vLampOverlap;\n' : ''}`;
  shader.vertexShader = varyings + `
attribute vec4 lampLeft;
attribute vec4 lampRight;
${denseLamps ? 'attribute float lampOverlap;\n' : ''}` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vLampLeft = vec4(mat3(modelViewMatrix) * (lampLeft.xyz - position), lampLeft.w);
vLampRight = vec4(mat3(modelViewMatrix) * (lampRight.xyz - position), lampRight.w);${denseLamps ? '\nvLampOverlap = lampOverlap;' : ''}`);
  shader.fragmentShader = varyings + `
uniform vec3 uLampColor;
uniform vec2 uLampParams;
uniform vec2 uLampDiffLimit;
uniform vec2 uLampSpecLimit;
` + shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float ds = vLampLeft.w;
  float tunnelFade = ${hasTunnel ? '(1.0 - vTunnelLight.y)' : '1.0'};
  float mask = min(vLampRight.w * tunnelFade, 1.0 - smoothstep(16.0, 24.0, abs(ds)));
  vec3 lampDiff = vec3(0.0);
  vec3 lampSpec = vec3(0.0);
  float diffGain = uLampParams.x * mix(mix(5.2, 4.2, uRoad.z), 1.35, paint);
  vec3 V = geometryViewDir;
  float viewDist = length(vViewPosition);
${denseLamps ? `
  float overlapEnv = vLampOverlap * tunnelFade;
  if (overlapEnv > 0.001) {
    // Baked smooth 4-station Gaussian overlap field eliminates midpoint dark seams on dense urban circuits.
    float laneDist = max(0.0, uRoad.x - 3.2 - lateral);
    float acrossLeft = lateral + (uRoad.x - 3.2);
    float transverse = exp(-pow2(laneDist / 7.8)) + exp(-pow2(acrossLeft / 7.8));
    float smoothAtten = 0.42 * min(1.35, transverse);
    lampDiff += uLampColor * (overlapEnv * smoothAtten) * material.diffuseColor * diffGain;
${satinAsphalt ? `
    float grazing = pow2(1.0 - saturate(dot(V, normal)));
    float satinDist = smoothstep(8.0, 32.0, viewDist) * (1.0 - smoothstep(110.0, 220.0, viewDist));
    lampSpec += uLampColor * (overlapEnv * satinDist * grazing * 0.095 * (1.0 - paint * 0.82));` : ''}
  }` : ''}
  if (mask > 0.0) {
    vec3 axis = normalize(vLampRight.xyz - vLampLeft.xyz);
    PhysicalMaterial film = material;
    film.roughness = mix(${satinAsphalt ? '0.42, 0.52' : '0.46, 0.56'}, smoothstep(14.0, 85.0, viewDist));
    float sheen = uLampParams.y * ${denseLamps ? '0.24' : '0.32'} * smoothstep(6.0, 18.0, viewDist) * (1.0 - paint * 0.82);
    for (int head = 0; head < 2; ++head) {
      vec3 delta = head == 0 ? vLampLeft.xyz : vLampRight.xyz;
      float dist2 = max(dot(delta, delta), 16.0);
      vec3 L = delta * inversesqrt(dist2);
      float lateralM = dot(delta, axis);
      float radius2 = pow2(lateralM / 6.8) + pow2(ds / 11.5);
      float heightAtten = min(1.0, 118.0 / dist2);
      vec3 incident = uLampColor * (mask * heightAtten * saturate(dot(normal, L)));
${denseLamps ? '' : '      lampDiff += incident * material.diffuseColor * diffGain * exp(-1.15 * radius2);\n'}      lampSpec += incident * BRDF_GGX(L, V, normal, film) * sheen * exp(-0.85 * radius2);
    }
  }
  reflectedLight.directDiffuse += limitLuminance(lampDiff, uLampDiffLimit.x, uLampDiffLimit.y);
  reflectedLight.directSpecular += limitLuminance(lampSpec, uLampSpecLimit.x, uLampSpecLimit.y);
}`);
}

function addTunnelLights(shader: THREE.WebGLProgramParametersWithUniforms, theme: TrackTheme) {
  const urban = theme === 'city' || theme === 'tunnel';
  const tc = TUNNEL_PHOTOMETRY.roadTransverse;
  shader.uniforms.uTunnelOverhead = {
    value: urban ? new THREE.Color(0.76, 0.88, 1.0) : new THREE.Color(0.95, 0.88, 0.78),
  };
  shader.uniforms.uTunnelAmberGain = { value: urban ? tc.amberEdgeGain : tc.amberEdgeGain * 0.38 };
  const varying = 'varying highp vec2 vTunnelLight;\n';
  shader.vertexShader = varying + 'attribute vec2 tunnelLight;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTunnelLight = tunnelLight;');
  shader.fragmentShader = varying + `
uniform vec3 uTunnelOverhead;
uniform float uTunnelAmberGain;
` + shader.fragmentShader
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if (vTunnelLight.y > 0.0) {
        // Continuous CIE 88 transverse-only tunnel irradiance: zero longitudinal fixture phase.
        float across = lateral - ${TUNNEL_LENS_OFFSET.toFixed(2)};
        float pool = exp(-${tc.lateralFalloff.toFixed(4)} * across * across);
        float amber = exp(-${tc.amberEdgeFalloff.toFixed(3)} * max(0.0, uRoad.x - lateral));
        float env = vTunnelLight.y * vTunnelLight.x;
        vec3 overhead = uTunnelOverhead * (${tc.baseIrradiance.toFixed(3)} + ${tc.railIrradiance.toFixed(3)} * pool);
        vec3 emergency = vec3(1.0, 0.34, 0.05) * (uTunnelAmberGain * amber);
        float grazing = 1.0 - saturate(dot(geometryViewDir, normal));
        reflectedLight.directDiffuse += material.diffuseColor * (env * overhead + vTunnelLight.y * emergency);
        reflectedLight.directSpecular += (1.0 - 0.8 * paint) *
          (${tc.grazingSpecGain.toFixed(4)} * env * overhead * pool * pow2(grazing) + ${tc.amberSpecGain.toFixed(4)} * vTunnelLight.y * emergency);
      }`);
}

function addRoadHeadlights(shader: THREE.WebGLProgramParametersWithUniforms) {
  Object.assign(shader.uniforms, SHARED_HEADLIGHT_UNIFORMS);
  const asphaltMax = INTERACTION_PHOTOMETRY.headlightAsphaltMaxY.toFixed(3);
  const asphaltKnee = (INTERACTION_PHOTOMETRY.headlightAsphaltMaxY * 0.68).toFixed(3);
  const paintMax = INTERACTION_PHOTOMETRY.headlightPaintMaxY.toFixed(3);
  const paintKnee = (INTERACTION_PHOTOMETRY.headlightPaintMaxY * 0.68).toFixed(3);
  shader.vertexShader = 'attribute float routeS;\nvarying highp float vRoadRouteS;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadRouteS = routeS;');
  shader.fragmentShader = 'varying highp float vRoadRouteS;\n' + HEADLIGHT_PROJECTION_GLSL + shader.fragmentShader
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  float hlZ;
  vec3 hlL;
  float hlBeam = evalDualHeadlightBeam(-vViewPosition, vRoadRouteS, 55.0, 75.0, hlZ, hlL);
  if (hlBeam > 0.0005) {
    float ndl = saturate(dot(normal, hlL));
    // Reveal scanned asphalt micro-relief grain and retroreflective lane paint markings
    float asphaltGain = hlBeam * (0.28 + 1.85 * ndl) * (1.0 - paint * 0.72);
    vec3 hlAsphalt = uHeadlightColor * material.diffuseColor * (asphaltGain * 2.35);
    vec3 hlPaint = uHeadlightColor * material.diffuseColor * (hlBeam * paint * 3.85);
    reflectedLight.directDiffuse += limitLuminance(hlAsphalt, ${asphaltKnee}, ${asphaltMax})
      + limitLuminance(hlPaint, ${paintKnee}, ${paintMax});
    PhysicalMaterial hlFilm = material;
    hlFilm.roughness = clamp(material.roughness * 0.88, 0.38, 0.68);
    vec3 hlSpec = uHeadlightColor * BRDF_GGX(hlL, geometryViewDir, normal, hlFilm)
      * (hlBeam * ndl * (0.35 - 0.25 * paint));
    reflectedLight.directSpecular += limitLuminance(hlSpec, 0.045, 0.075);
  }
}`);
}

export function createRoadSurfaceMaterial(
  cfg: TrackConfig, entry = false, lamps?: StreetLightStyle, denseLamps = false
): THREE.MeshStandardMaterial {
  const photometry = resolveTrackPhotometry(cfg.theme);
  const activeLamps = lamps?.enabled && !photometry.isDaytime ? lamps : undefined;
  const hasTunnel = cfg.tunnelZones.length > 0;
  const mountain = ['nujiang', 'mountain', 'akina', 'canyon', 'sakura'].includes(cfg.theme);
  const touge = cfg.theme === 'akina' || cfg.theme === 'mountain';
  const wet = cfg.theme === 'manx';
  const satin = cfg.id === 'neo-tokyo' && !entry;
  const material = scannedSurface(mountain ? 'asphalt-mountain' : 'asphalt-track', entry);
  // Match the two scans' different reflectances in linear space. Leave envMap
  // unset so r170 uses the scene's PMREM and environmentIntensity.
  if (mountain) material.color.setRGB(0.22, 0.24, 0.28);
  else if (photometry.isDaytime) material.color.setRGB(0.46, 0.49, 0.54);
  else material.color.setRGB(0.54, 0.58, 0.65);
  material.normalScale.setScalar(wet ? 0.64 : satin ? 0.43 : 0.52);
  material.roughness = touge ? 0.62 : wet ? 0.68 : mountain ? 0.84 : satin ? 0.58 : 0.69;
  material.onBeforeCompile = shader => {
    shader.uniforms.uRoad = { value: new THREE.Vector3(cfg.roadWidth * 0.5, wet || touge ? 1 : 0, mountain ? 1 : 0) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${PHOTOMETRY_GLSL}
uniform vec3 uRoad;
float stripe(float distanceM, float halfWidth, float aa) {
  return (1.0 - smoothstep(halfWidth - aa, halfWidth + aa, abs(distanceM))) * min(1.0, halfWidth / aa);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec2 roadM = vMapUv * 6.0;
float lateral = abs(roadM.x);
float aa = max(0.002, 0.55 * fwidth(roadM.x));
float yellow = stripe(lateral - 0.16, 0.084, aa);
float edge = uRoad.x - 1.15;
float dash = stripe(mod(roadM.y, 9.0) - 4.5, 1.85, max(0.01, 0.5 * fwidth(roadM.y)));
float white = max(stripe(lateral - edge, 0.115, aa), dash * stripe(lateral - edge * 0.5, 0.095, aa));
float paint = max(white, yellow);
float dust = smoothstep(edge - 1.0, edge + 1.2, lateral) * uRoad.z;
diffuseColor.rgb *= mix(vec3(1.0), vec3(1.65, 1.26, 0.97), dust);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.69, 0.73, 0.77), white * 0.85);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.55, 0.025), yellow * 0.94);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float grain = texelRoughness.g - 0.8;
${satin ? `float satinR = clamp(0.58 + 0.10 * grain, 0.54, 0.64);
roughnessFactor = mix(satinR, 0.72, paint);` : `float dryR = roughness + grain * 0.14;
float wetR = uRoad.z > 0.5 ? clamp(roughness + grain * 0.1, 0.58, 0.65)
                          : clamp(roughness + grain * 0.12, 0.62, 0.74);
roughnessFactor = mix(mix(dryR, clamp(dryR, 0.76, 0.88), uRoad.z), wetR, uRoad.y);
roughnessFactor = mix(roughnessFactor, 0.72, paint);`}`);
    if (activeLamps) addRoadLamps(shader, activeLamps, photometry, hasTunnel, denseLamps, satin);
    if (hasTunnel) addTunnelLights(shader, cfg.theme);
    if (!entry) addRoadHeadlights(shader);
  };
  material.customProgramCacheKey = () =>
    'metric_road_v8' + (activeLamps ? '_lamps' : '') + (denseLamps ? '_dense' : '') + (satin ? '_satin' : '') + (hasTunnel ? '_tunnel' : '') + (!entry ? '_hl' : '');
  return material;
}

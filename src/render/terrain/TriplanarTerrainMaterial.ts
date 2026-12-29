import * as THREE from 'three';
import { applyAerialPerspective, AerialPerspectiveConfig } from '../world/AerialPerspective';
import { loadWorldTexture } from '../world/WorldMaterialLibrary';

// Right-handed U,V bases: (-sign(X) Z, Y), (sign(Y) X, -Z), (sign(Z) X, Y).
// UDN adds each tangent perturbation to the geometric world normal, preserving
// the original surface exactly for a flat normal map, even at projection seams.
const projections = `
// A smooth vertex normal alone can point upward on both edges of a
// vertical cut. Bias the projection toward the actual face in that case.
vec3 faceWorld = cross(dFdx(vTerrainWorldPos), dFdy(vTerrainWorldPos));
faceWorld *= inversesqrt(max(1e-16, dot(faceWorld, faceWorld)));
vec3 nWorld = normalize(mix(normalize(vTerrainWorldNormal), faceWorld, 0.72));
vec3 axisSign = step(vec3(0.0), nWorld) * 2.0 - 1.0;
vec3 p = vTerrainWorldPos / 14.0;
#ifndef MANX_MEADOW
  // Break the scanned sediment bands into tilted, irregular strata.
  p.y += 0.16 * sin(p.x * 1.9 + p.z) + 0.13 * cos(p.z * 2.1 - p.x);
  p.y += 0.038 * sin(dot(p, vec3(7.2, 3.2, 5.7)));
  // Macro-scale domain-warped coordinates (~78m tile) so 300-1000m canyon walls keep crisp crags & strata instead of blurring to smooth clay!
  #ifdef CANYON
    vec3 pm = vTerrainWorldPos / 72.0;
  #else
    vec3 pm = vTerrainWorldPos / 78.0;
  #endif
  pm.y += 0.22 * sin(pm.x * 2.3 - pm.z * 1.7) + 0.18 * cos(pm.z * 2.1 + pm.x * 1.4);
  vec2 mUvX = vec2(-axisSign.x * pm.z, pm.y);
  vec2 mUvY = vec2(axisSign.y * pm.x, -pm.z);
  vec2 mUvZ = vec2(axisSign.z * pm.x, pm.y);
#endif
vec2 uvX = vec2(-axisSign.x * p.z, p.y);
vec2 uvY = vec2(axisSign.y * p.x, -p.z);
vec2 uvZ = vec2(axisSign.z * p.x, p.y);
float steep = 1.0 - smoothstep(0.42, 0.84, abs(nWorld.y));
vec3 ground = texture2D(map, uvY).rgb;
#if defined(MANX_MEADOW) || defined(SAKURA)
  ground = mix(ground, texture2D(uRock, uvY).rgb, steep);
#endif
#ifdef FULL_TERRAIN
  vec3 weights = pow(abs(nWorld), vec3(4.0));
  weights /= dot(weights, vec3(1.0));
  vec3 surface = texture2D(uRock, uvX).rgb * weights.x + ground * weights.y
               + texture2D(uRock, uvZ).rgb * weights.z;
  #ifndef MANX_MEADOW
    vec3 macroSurf = texture2D(uRock, mUvX).rgb * weights.x
                   + texture2D(uRock, mUvY).rgb * weights.y
                   + texture2D(uRock, mUvZ).rgb * weights.z;
    #ifdef SAKURA
      macroSurf += weights.y * (1.0 - steep) *
        (texture2D(map, mUvY).rgb - texture2D(uRock, mUvY).rgb);
      surface = mix(surface, macroSurf, 0.42);
    #elif defined(DUNE)
      surface = mix(surface, macroSurf, 0.35);
    #elif defined(CANYON)
      surface = mix(surface, macroSurf, 0.58);
    #else
    // Blend micro grain with bold macro cliff face contrast & natural Hengduan mineral variation (grey-slate cliffs vs warm scree vs dry highland moss)
    surface = mix(surface, macroSurf, 0.56);
    float cragLuma = dot(macroSurf, vec3(0.30, 0.59, 0.11));
    float ravineShade = smoothstep(0.18, 0.72, cragLuma);
    vec3 cliffStone = vec3(0.56, 0.52, 0.48) * (0.72 + 0.58 * ravineShade);
    vec3 ochreScree = vec3(0.76, 0.62, 0.48) * (0.78 + 0.44 * ravineShade);
    float dryMoss = smoothstep(0.62, 0.88, abs(nWorld.y)) * smoothstep(210.0, 75.0, vTerrainWorldPos.y)
                  * smoothstep(0.32, 0.68, sin(vTerrainWorldPos.x * 0.019 + vTerrainWorldPos.z * 0.015) * 0.5 + 0.5);
    vec3 mineral = mix(ochreScree, cliffStone, smoothstep(0.28, 0.78, steep));
    mineral = mix(mineral, vec3(0.48, 0.52, 0.36), dryMoss * 0.42);
    surface = mix(surface * 0.82, mineral * (0.75 + 0.65 * surface), 0.68);
    #endif
  #endif
#else
  vec2 wallUV = abs(nWorld.x) > abs(nWorld.z) ? uvX : uvZ;
  vec3 surface = mix(ground, texture2D(uRock, wallUV).rgb, steep);
  #ifdef NUJIANG
    surface = mix(surface, vec3(dot(surface, vec3(0.30, 0.59, 0.11))), 0.32) * 0.74;
  #endif
#endif
#ifdef CANYON
  // Broad, organically warped sandstone mineral variation + scanned crag depth (no periodic contour stripes).
  float warp = 12.0 * sin(vTerrainWorldPos.x * 0.011 + vTerrainWorldPos.z * 0.008)
             + 7.5 * cos(vTerrainWorldPos.z * 0.019 - vTerrainWorldPos.x * 0.014);
  float bed = vTerrainWorldPos.y + warp;
  float strata = 0.5 + 0.5 * sin(bed * 0.085 + 0.55 * sin(bed * 0.041));
  float rockLuma = dot(surface, vec3(0.30, 0.59, 0.11));
  float crag = smoothstep(0.16, 0.78, rockLuma);
  vec3 deepRed = vec3(0.76, 0.27, 0.13);
  vec3 warmOchre = vec3(1.08, 0.54, 0.27);
  vec3 sunlitTan = vec3(1.14, 0.69, 0.40);
  vec3 oxide = mix(deepRed, warmOchre, strata);
  oxide = mix(oxide, sunlitTan, smoothstep(0.55, 0.92, crag) * 0.28);
  float sand = smoothstep(0.80, 0.98, nWorld.y) * (1.0 - smoothstep(10.0, 36.0, vTerrainWorldPos.y));
  surface = mix((surface * 0.98 + 0.055) * oxide * (0.82 + 0.34 * crag), vec3(0.68, 0.36, 0.17) * (0.78 + surface), sand);
#elif defined(DUNE)
  surface = (surface * 1.1 + 0.145) * vec3(1.0, 0.69, 0.31);
#elif defined(SAKURA)
  float grass = dot(surface, vec3(0.25, 0.65, 0.1));
  vec3 meadow = vec3(0.36, 0.91, 0.43) * (0.08 + grass * 0.84);
  vec3 slate = surface * vec3(0.44, 0.61, 0.58);
  surface = mix(meadow, slate, steep);
#endif
diffuseColor.rgb *= surface;
`;

const normals = `
#ifdef FULL_TERRAIN
  vec2 nx = texture2D(uRockNormal, uvX).xy * 2.0 - 1.0;
  vec2 ny = texture2D(uGroundNormal, uvY).xy * 2.0 - 1.0;
  vec2 nz = texture2D(uRockNormal, uvZ).xy * 2.0 - 1.0;
  #ifdef MANX_MEADOW
    ny = mix(ny, texture2D(uRockNormal, uvY).xy * 2.0 - 1.0, steep);
  #else
    // Combine macro 78m canyon crag normals with micro 14m rock normals so sunlight carves bold ridges & gullies across distant peaks!
    vec2 mnx = texture2D(uRockNormal, mUvX).xy * 2.0 - 1.0;
    vec2 mny = texture2D(uRockNormal, mUvY).xy * 2.0 - 1.0;
    vec2 mnz = texture2D(uRockNormal, mUvZ).xy * 2.0 - 1.0;
    #ifdef SAKURA
      ny = mix(ny, texture2D(uRockNormal, uvY).xy * 2.0 - 1.0, steep);
      mny = mix(texture2D(uGroundNormal, mUvY).xy * 2.0 - 1.0, mny, steep);
    #endif
    nx = nx * 0.58 + mnx * 0.88;
    ny = ny * 0.52 + mny * 0.82;
    nz = nz * 0.58 + mnz * 0.88;
  #endif
  vec3 perturb = weights.x * vec3(0.0, nx.y, -nx.x * axisSign.x)
               + weights.y * vec3(ny.x * axisSign.y, 0.0, -ny.y)
               + weights.z * vec3(nz.x * axisSign.z, nz.y, 0.0);
  #ifdef DUNE
    // Suppress unresolved crests and grains with their screen-space footprint.
    vec2 wind = vec2(0.94, 0.34);
    vec2 q = vTerrainWorldPos.xz;
    float phase = dot(q, wind) * 12.5 + 1.6 * sin(q.y * 1.2 + q.x * 0.27);
    float windward = smoothstep(0.80, 0.99, nWorld.y) * (1.0 - smoothstep(0.04, 0.43, dot(nWorld.xz, wind)));
    float ripple = sin(phase) * (1.0 - smoothstep(0.75, 3.1, fwidth(phase)));
    perturb *= 0.42;
    perturb.xz += 0.095 * wind * ripple * windward;
    vec2 grainUv = q * 21.0;
    float grain = sin(grainUv.x) * sin(grainUv.y + 2.0 * sin(grainUv.x * 0.41));
    float glitter = smoothstep(0.65, 0.98, grain) * (1.0 - smoothstep(0.6, 2.7, length(fwidth(grainUv))));
    vec3 halfSun = normalize(uSandSun + normalize(cameraPosition - vTerrainWorldPos));
    float glint = glitter * pow(max(0.0, dot(normalize(nWorld + perturb), halfSun)), 36.0);
    roughnessFactor = 0.84 - 0.28 * glint;
    totalEmissiveRadiance += vec3(0.11, 0.091, 0.055) * glint;
  #endif
  normal = normalize(mat3(viewMatrix) * (normalize(vTerrainWorldNormal) + 1.24 * perturb));
#endif
`;

export class TriplanarTerrainMaterial extends THREE.MeshStandardMaterial {
  readonly textures: readonly THREE.Texture[];

  constructor(theme: 'nujiang' | 'manx' | 'canyon' | 'dune' | 'sakura', aerial: AerialPerspectiveConfig, full: boolean) {
    const manx = theme === 'manx';
    const meadow = manx || theme === 'sakura';
    const id = theme === 'dune' ? 'dune-sand' : theme === 'canyon' ? 'canyon-rock' : 'nujiang-rock';
    const quality = theme === 'nujiang' || manx ? undefined : { anisotropy: 2 };
    const rock = loadWorldTexture(id, quality);
    const rockNormal = loadWorldTexture(`${id}-norm`, quality);
    const ground = meadow ? loadWorldTexture('manx-terrain', quality) : rock;
    const groundNormal = meadow ? loadWorldTexture('manx-terrain-norm', quality) : rockNormal;
    super({ map: ground, vertexColors: true, roughness: 0.91 });
    this.textures = meadow ? [rock, rockNormal, ground, groundNormal] : [rock, rockNormal];
    this.addEventListener('dispose', () => {
      for (const tex of this.textures) tex.dispose();
    });

    // Reuse the world varyings, macro strata, broken snow line and linear
    // outgoingLight mix from the shared aerial shader on both quality paths.
    applyAerialPerspective(this, aerial, theme !== 'nujiang' && !manx
      ? { cliffTint: 0xfffaf6, flatTint: 0xffffff, macroVariation: 0.12 }
      : manx
      ? { cliffTint: 0xb4b2b0, flatTint: 0xf4f2e8, macroVariation: 0.18 }
      : { cliffTint: 0xc8a38c, flatTint: 0xf4ebe4, ridgeAltitude: 256, macroVariation: 0.19 });
    const aerialCompile = this.onBeforeCompile;
    this.onBeforeCompile = (shader, renderer) => {
      aerialCompile(shader, renderer);
      if (theme === 'dune') shader.uniforms.uSandSun = { value: aerial.sunDir };
      shader.uniforms.uRock = { value: rock };
      shader.uniforms.uRockNormal = { value: rockNormal };
      shader.uniforms.uGroundNormal = { value: groundNormal };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
#ifdef DUNE
uniform vec3 uSandSun;
#endif
uniform sampler2D uRock;
uniform sampler2D uRockNormal;
uniform sampler2D uGroundNormal;`)
        .replace('#include <map_fragment>', projections)
        .replace('#include <normal_fragment_maps>', normals);
    };
    this.customProgramCacheKey = () => 'world_terrain_v2_' + theme + '_' + !!this.defines.FULL_TERRAIN;
    this.defines[manx ? 'MANX_MEADOW' : theme.toUpperCase()] = 1;
    this.setFullQuality(full);
  }

  setFullQuality(full: boolean): void {
    if (!!this.defines.FULL_TERRAIN === full) return;
    if (full) this.defines.FULL_TERRAIN = 1;
    else delete this.defines.FULL_TERRAIN;
    this.needsUpdate = true;
  }
}

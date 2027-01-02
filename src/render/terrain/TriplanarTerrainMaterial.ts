import * as THREE from 'three';
import { applyAerialPerspective, AerialPerspectiveConfig } from '../world/AerialPerspective';
import { loadWorldTexture } from '../world/WorldMaterialLibrary';

// Right-handed U,V bases: (-sign(X) Z, Y), (sign(Y) X, -Z), (sign(Z) X, Y).
// UDN adds each tangent perturbation to the geometric world normal, preserving
// the original surface exactly for a flat normal map, even at projection seams.
const projections = `
#ifdef MANX_MEADOW
// Use smooth interpolated vertex normals on Manx hills & Snaefell massif so coarse island triangles never show flat facets.
vec3 nWorld = normalize(vTerrainWorldNormal);
#else
// A smooth vertex normal alone can point upward on both edges of a
// vertical cut. Bias the projection toward the actual face in that case.
vec3 faceWorld = cross(dFdx(vTerrainWorldPos), dFdy(vTerrainWorldPos));
faceWorld *= inversesqrt(max(1e-16, dot(faceWorld, faceWorld)));
vec3 nWorld = normalize(mix(normalize(vTerrainWorldNormal), faceWorld, 0.72));
#endif
vec3 axisSign = step(vec3(0.0), nWorld) * 2.0 - 1.0;
vec3 p = vTerrainWorldPos / 14.0;
#ifdef MANX_MEADOW
  // Domain-warped near meadow UV (32 deg) + orthogonal macro UV (67 deg) completely eliminate directional parallel stripes
  p.y += 0.16 * sin(p.x * 1.4 + p.z * 0.9) + 0.12 * cos(p.z * 1.6 - p.x * 0.8);
  vec3 pm = vTerrainWorldPos / 44.0;
  vec3 prm = vTerrainWorldPos / 64.0;
  const mat2 meadowNearRot = mat2(0.8480, -0.5299, 0.5299, 0.8480);
  const mat2 meadowMacroRot = mat2(0.3907, -0.9205, 0.9205, 0.3907);
  const mat2 manxRockRot = mat2(0.8572, -0.5150, 0.5150, 0.8572);
  vec2 meadowWarp = 0.38 * vec2(sin(p.z * 0.55 + p.x * 0.25), cos(p.x * 0.48 - p.z * 0.31));
  vec2 mUvY = meadowMacroRot * (vec2(axisSign.y * pm.x, -pm.z) + meadowWarp * 0.22);
  vec2 mUvX = manxRockRot * vec2(-axisSign.x * prm.z, prm.y);
  vec2 mUvZ = manxRockRot * vec2(axisSign.z * prm.x, prm.y);
#else
  // Break the scanned sediment bands into tilted, irregular strata.
  p.y += 0.16 * sin(p.x * 1.9 + p.z) + 0.13 * cos(p.z * 2.1 - p.x);
  p.y += 0.038 * sin(dot(p, vec3(7.2, 3.2, 5.7)));
  // Macro-scale domain-warped coordinates (~78m tile) so 300-1000m canyon walls keep crisp crags & strata instead of blurring to smooth clay!
  #ifdef VOLCANIC
    vec3 pm = vTerrainWorldPos / 83.0;
    pm.xz += vec2(sin(pm.z * 1.76 + pm.y), cos(pm.x * 1.32 - pm.y)) * 0.14;
  #elif defined(CANYON)
    vec3 pm = vTerrainWorldPos / 72.0;
  #else
    vec3 pm = vTerrainWorldPos / 78.0;
  #endif
  pm.y += 0.22 * sin(pm.x * 2.3 - pm.z * 1.7) + 0.18 * cos(pm.z * 2.1 + pm.x * 1.4);
  #ifdef VOLCANIC
    // Rotate macro UVs by 37 deg so isotropic volcanic basalt never shows horizontal repetition bands
    const mat2 volcRot = mat2(0.7986, -0.6018, 0.6018, 0.7986);
    vec2 mUvX = volcRot * vec2(-axisSign.x * pm.z, pm.y);
    vec2 mUvY = volcRot * vec2(axisSign.y * pm.x, -pm.z);
    vec2 mUvZ = volcRot * vec2(axisSign.z * pm.x, pm.y);
  #else
    // Rotate macro UVs by 31 deg to eliminate horizontal canyon/cliff repetition bands at zero extra samples
    const mat2 macroRot = mat2(0.8572, -0.5150, 0.5150, 0.8572);
    vec2 mUvX = macroRot * vec2(-axisSign.x * pm.z, pm.y);
    vec2 mUvY = macroRot * vec2(axisSign.y * pm.x, -pm.z);
    vec2 mUvZ = macroRot * vec2(axisSign.z * pm.x, pm.y);
  #endif
#endif
vec2 uvX = vec2(-axisSign.x * p.z, p.y);
#ifdef MANX_MEADOW
  vec2 uvY = meadowNearRot * (vec2(axisSign.y * p.x, -p.z) + meadowWarp);
#else
  vec2 uvY = vec2(axisSign.y * p.x, -p.z);
#endif
vec2 uvZ = vec2(axisSign.z * p.x, p.y);
#ifdef MANX_MEADOW
  float steepWarp = 0.08 * sin(vTerrainWorldPos.x * 0.022 + vTerrainWorldPos.z * 0.018);
  float steep = 1.0 - smoothstep(0.32, 0.78, abs(nWorld.y) + steepWarp);
#else
  float steep = 1.0 - smoothstep(0.42, 0.84, abs(nWorld.y));
#endif
vec3 ground = texture2D(map, uvY).rgb;
#ifdef MANX_MEADOW
  vec3 meadowMacro = texture2D(map, mUvY).rgb;
  ground = mix(ground, meadowMacro, 0.58);
  // Seamless multi-octave Manx rolling meadow & Snaefell heather moorland variation (0 sharp cell seams, 0 extra tris)
  float broadSwell = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.0085 + vTerrainWorldPos.z * 0.0068 + 1.4 * cos(vTerrainWorldPos.z * 0.0055 - vTerrainWorldPos.x * 0.0062));
  float midMeadow = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.021 - vTerrainWorldPos.z * 0.017 + 1.1 * sin(vTerrainWorldPos.z * 0.012 + vTerrainWorldPos.x * 0.011));
  float fineClover = 0.5 + 0.5 * cos(vTerrainWorldPos.x * 0.043 + vTerrainWorldPos.z * 0.037);
  vec3 lushValley = vec3(0.76, 0.92, 0.72);
  vec3 sunlitPasture = vec3(1.06, 1.06, 0.82);
  vec3 warmGrass = vec3(1.14, 1.04, 0.78);
  vec3 lowlandTint = mix(lushValley, sunlitPasture, smoothstep(0.18, 0.82, broadSwell * 0.65 + midMeadow * 0.35));
  lowlandTint = mix(lowlandTint, warmGrass, smoothstep(0.55, 0.95, midMeadow) * 0.35);
  lowlandTint *= (0.94 + 0.12 * fineClover);
  // Snaefell highland transition: smoothly blend into wild russet-heather & bracken moorland above 110m
  float moorNoise = 22.0 * sin(vTerrainWorldPos.x * 0.008 + vTerrainWorldPos.z * 0.0065);
  float moorMask = smoothstep(105.0, 205.0, vTerrainWorldPos.y + moorNoise);
  vec3 moorTint = mix(vec3(0.80, 0.75, 0.60), vec3(0.68, 0.60, 0.58), midMeadow * 0.7 + fineClover * 0.3);
  ground *= mix(lowlandTint, moorTint, moorMask);
  vec3 manxSlateY = mix(texture2D(uRock, uvY).rgb, texture2D(uRock, mUvY).rgb, 0.52) * vec3(0.78, 0.82, 0.80);
  ground = mix(ground, manxSlateY, steep * 0.78);
#elif defined(SAKURA) || defined(VOLCANIC)
  ground = mix(ground, texture2D(uRock, uvY).rgb, steep);
#endif
#ifdef FULL_TERRAIN
  vec3 weights = pow(abs(nWorld), vec3(4.0));
  weights /= dot(weights, vec3(1.0));
  #ifdef MANX_MEADOW
    vec3 rockX = mix(texture2D(uRock, uvX).rgb, texture2D(uRock, mUvX).rgb, 0.56) * vec3(0.76, 0.80, 0.78);
    vec3 rockZ = mix(texture2D(uRock, uvZ).rgb, texture2D(uRock, mUvZ).rgb, 0.56) * vec3(0.76, 0.80, 0.78);
    vec3 surface = rockX * weights.x + ground * weights.y + rockZ * weights.z;
    // Blend mossy moorland grass back onto moderate Snaefell slopes so cliffs feel weathered & organic
    surface = mix(ground, surface, smoothstep(0.12, 0.72, steep));
  #else
    vec3 surface = texture2D(uRock, uvX).rgb * weights.x + ground * weights.y
                 + texture2D(uRock, uvZ).rgb * weights.z;
  #endif
  #ifdef VOLCANIC
    // Weathered basalt pockets break up the paler, exposed cliff scan.
    vec3 weathered = texture2D(map, uvX).rgb * weights.x + ground * weights.y
                   + texture2D(map, uvZ).rgb * weights.z;
    surface = mix(weathered, surface, 0.42 * steep);
  #endif
  #ifndef MANX_MEADOW
    vec3 macroSurf = texture2D(uRock, mUvX).rgb * weights.x
                   + texture2D(uRock, mUvY).rgb * weights.y
                   + texture2D(uRock, mUvZ).rgb * weights.z;
    #if defined(SAKURA)
      macroSurf += weights.y * (1.0 - steep) *
        (texture2D(map, mUvY).rgb - texture2D(uRock, mUvY).rgb);
      surface = mix(surface, macroSurf, 0.42);
    #elif defined(VOLCANIC)
      macroSurf += weights.y * (1.0 - steep) *
        (texture2D(map, mUvY).rgb - texture2D(uRock, mUvY).rgb);
      surface = mix(surface, macroSurf, 0.30);
    #elif defined(DUNE)
      surface = mix(surface, macroSurf, 0.35);
    #elif defined(FJORD)
      surface = mix(surface, macroSurf, 0.58);
    #elif defined(CANYON)
      surface = mix(surface, macroSurf, 0.58);
    #else
    // Blend micro grain with bold macro cliff face contrast & natural Hengduan mineral variation (grey-limestone cliffs vs restrained scree vs highland moss)
    surface = mix(surface, macroSurf, 0.56);
    float cragLuma = dot(macroSurf, vec3(0.30, 0.59, 0.11));
    float ravineShade = smoothstep(0.18, 0.72, cragLuma);
    vec3 cliffStone = vec3(0.54, 0.53, 0.52) * (0.72 + 0.56 * ravineShade);
    vec3 ochreScree = vec3(0.65, 0.57, 0.50) * (0.78 + 0.44 * ravineShade);
    float dryMoss = smoothstep(0.62, 0.88, abs(nWorld.y)) * smoothstep(210.0, 75.0, vTerrainWorldPos.y)
                  * smoothstep(0.32, 0.68, sin(vTerrainWorldPos.x * 0.019 + vTerrainWorldPos.z * 0.015) * 0.5 + 0.5);
    vec3 mineral = mix(ochreScree, cliffStone, smoothstep(0.22, 0.72, steep));
    mineral = mix(mineral, vec3(0.46, 0.50, 0.37), dryMoss * 0.42);
    surface = mix(surface * 0.82, mineral * (0.75 + 0.65 * surface), 0.70);
    #endif
  #endif
#else
  vec2 wallUV = abs(nWorld.x) > abs(nWorld.z) ? uvX : uvZ;
  vec3 surface = mix(ground, texture2D(uRock, wallUV).rgb, steep);
  #ifdef NUJIANG
    surface = mix(surface, vec3(dot(surface, vec3(0.30, 0.59, 0.11))), 0.32) * 0.74;
  #endif
#endif
#ifdef VOLCANIC
  float luma = dot(surface, vec3(0.27, 0.61, 0.12));
  vec3 basalt = (surface + 0.023) * vec3(0.43, 0.50, 0.62);
  vec3 cedar = (luma + 0.054) * vec3(0.22, 0.49, 0.34);
  #ifdef ISLAND
    float elevation = vTerrainWorldPos.y + 2.0;
    float summit = smoothstep(112.0, 202.0, elevation + 38.0 * luma);
    vec3 reef = (surface + 0.08) * vec3(1.05, 0.84, 0.63);
    surface = mix(reef, mix(cedar, basalt, max(steep, summit)), smoothstep(1.0, 19.0, elevation));
  #else
    float fleck = smoothstep(0.14, 0.74, luma);
    vec3 slate = basalt * vec3(0.46, 0.59, 0.75) * (0.66 + 0.62 * fleck);
    surface = mix(cedar * 0.76, slate, steep);
    surface += vec3(0.012, 0.019, 0.036) * smoothstep(45.0, 300.0, vTerrainWorldPos.y);
  #endif
#elif defined(FJORD)
  vec2 q = vTerrainWorldPos.xz;
  float drift = sin(dot(q, vec2(0.016, -0.009))) + 0.54 * cos(q.y * 0.042 + q.x * 0.027);
  float scree = dot(surface, vec3(0.26, 0.65, 0.09));
  float height = vTerrainWorldPos.y + 24.0 * drift + 54.0 * (scree - 0.22);
  float frost = smoothstep(98.0, 150.0, height) * smoothstep(0.23, 0.77, normalize(vTerrainWorldNormal).y + 0.12 * drift);
  vec3 basalt = (surface + 0.037) * mix(vec3(0.37, 0.52, 0.56), vec3(0.32, 0.39, 0.51), steep);
  surface = mix(basalt, vec3(0.63, 0.78, 0.91) * (0.84 + scree), frost);
#elif defined(CANYON)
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
  float hillVar = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.011 + vTerrainWorldPos.z * 0.009 + 1.2 * cos(vTerrainWorldPos.z * 0.007 - vTerrainWorldPos.x * 0.008));
  float scrubPatch = 0.5 + 0.5 * sin(vTerrainWorldPos.x * 0.027 - vTerrainWorldPos.z * 0.023 + 1.4 * sin(vTerrainWorldPos.z * 0.015 + vTerrainWorldPos.x * 0.013));
  float highland = smoothstep(55.0, 165.0, vTerrainWorldPos.y + 18.0 * (hillVar - 0.5));
  vec3 cedarFloor = vec3(0.21, 0.34, 0.18);
  vec3 warmOlive = vec3(0.38, 0.48, 0.25);
  vec3 susukiHigh = vec3(0.49, 0.53, 0.31);
  vec3 meadow = mix(cedarFloor, warmOlive, smoothstep(0.22, 0.78, hillVar * 0.65 + scrubPatch * 0.35));
  meadow = mix(meadow, susukiHigh, highland * (0.45 + 0.55 * scrubPatch) * 0.62);
  meadow *= (0.14 + grass * 0.84);
  vec3 slate = surface * vec3(0.44, 0.50, 0.48);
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
    #ifdef VOLCANIC
      nx = mix(texture2D(uGroundNormal, uvX).xy * 2.0 - 1.0, nx, 0.42 * steep);
      nz = mix(texture2D(uGroundNormal, uvZ).xy * 2.0 - 1.0, nz, 0.42 * steep);
    #endif
    #if defined(SAKURA) || defined(VOLCANIC)
      ny = mix(ny, texture2D(uRockNormal, uvY).xy * 2.0 - 1.0, steep);
      mny = mix(texture2D(uGroundNormal, mUvY).xy * 2.0 - 1.0, mny, steep);
    #endif
    #ifdef VOLCANIC
      const mat2 volcInvRot = mat2(0.7986, 0.6018, -0.6018, 0.7986);
      mnx = volcInvRot * mnx;
      mny = volcInvRot * mny;
      mnz = volcInvRot * mnz;
      nx = nx * 0.52 + mnx * 0.36;
      ny = ny * 0.52 + mny * 0.36;
      nz = nz * 0.52 + mnz * 0.36;
    #else
      const mat2 macroInvRot = mat2(0.8572, 0.5150, -0.5150, 0.8572);
      mnx = macroInvRot * mnx;
      mny = macroInvRot * mny;
      mnz = macroInvRot * mnz;
      nx = nx * 0.58 + mnx * 0.88;
      ny = ny * 0.52 + mny * 0.82;
      nz = nz * 0.58 + mnz * 0.88;
    #endif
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
  #ifdef VOLCANIC
    normal = normalize(mat3(viewMatrix) * (normalize(vTerrainWorldNormal) + 0.85 * perturb));
  #else
    normal = normalize(mat3(viewMatrix) * (normalize(vTerrainWorldNormal) + 1.24 * perturb));
  #endif
#endif
`;

export class TriplanarTerrainMaterial extends THREE.MeshStandardMaterial {
  readonly textures: readonly THREE.Texture[];

  constructor(theme: 'nujiang' | 'manx' | 'canyon' | 'dune' | 'sakura' | 'akina' | 'mountain' | 'island' | 'fjord', aerial: AerialPerspectiveConfig, full: boolean) {
    const manx = theme === 'manx';
    const volcanic = theme === 'akina' || theme === 'mountain' || theme === 'island';
    const meadow = manx || theme === 'sakura';
    const id =
      volcanic || theme === 'fjord' || manx
        ? 'basalt-rock'
        : theme === 'dune'
          ? 'dune-sand'
          : theme === 'canyon'
            ? 'canyon-rock'
            : 'nujiang-rock';
    const quality = theme === 'nujiang' || manx ? undefined : { anisotropy: 2 };
    const rock = loadWorldTexture(id, quality);
    const rockNormal = loadWorldTexture(`${id}-norm`, quality);
    const floor = meadow ? 'manx-terrain' : null;
    const ground = floor ? loadWorldTexture(floor, quality) : rock;
    const groundNormal = floor ? loadWorldTexture(`${floor}-norm`, quality) : rockNormal;
    super({ map: ground, vertexColors: true, roughness: volcanic ? 0.76 : 0.91 });
    if (volcanic) this.defines.VOLCANIC = 1;
    this.textures = floor ? [rock, rockNormal, ground, groundNormal] : [rock, rockNormal];
    this.addEventListener('dispose', () => {
      for (const tex of this.textures) tex.dispose();
    });

    // Reuse the world varyings, macro strata, broken snow line and linear
    // outgoingLight mix from the shared aerial shader on both quality paths.
    applyAerialPerspective(this, aerial, volcanic
      ? { cliffTint: 0xfffaf6, flatTint: 0xffffff, macroVariation: 0.08 }
      : theme !== 'nujiang' && !manx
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

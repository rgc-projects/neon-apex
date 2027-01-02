import * as THREE from 'three';

export interface AerialPerspectiveConfig {
  /** Base horizon/mist color */
  mistColor: number;
  /** Warm sun forward-scattering tint (Mie-like horizon glow) */
  sunColor: number;
  /** Normalized world-space direction toward the sun */
  sunDir: THREE.Vector3;
  /** World Y height where low-elevation valley mist is densest */
  baseHeight: number;
  /** Vertical falloff scale in meters (higher = taller mist layer) */
  heightFalloff: number;
  /** Distance (meters) where aerial perspective starts blending in */
  nearStart: number;
  /** Distance (meters) where aerial perspective reaches maxDensity */
  farEnd: number;
  /** Maximum aerial blend factor (0..1) */
  maxDensity: number;
  /** Sun-glow scattering strength (0..1) */
  sunScatterStrength: number;
}

export interface SlopeTerrainConfig {
  /** Steep-cliff rock tint multiplied into albedo on near-vertical slopes */
  cliffTint: number;
  /** Gentle-slope tint (snow ridge or sunlit meadow) */
  flatTint: number;
  /** Altitude (m) above which flat/gentle surfaces pick up alpine snow/ridge tint (Infinity = disabled) */
  ridgeAltitude?: number;
  /** Strength of macro anti-tiling variation (0..0.35) */
  macroVariation?: number;
}

/**
 * Zero-cost vertex-stage Aerial Perspective (height-attenuated atmospheric fog + sun forward scattering)
 * injected via `onBeforeCompile` with a deterministic `customProgramCacheKey`.
 *
 * - Zero ray-marching, zero extra render targets, zero full-screen passes.
 * - Fragment stage adds only 1 linear `mix()` -> safe for WebView 70-92, Mali, and Maleoon GPUs.
 * - Sets `material.userData.preserveShader = true` so mobile optimization retains the atmospheric look.
 */
export function applyAerialPerspective(
  material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial,
  aerial: AerialPerspectiveConfig,
  slope?: SlopeTerrainConfig,
  cacheTag = 'v1'
): void {
  // Three converts sRGB hex colors to linear working space here, before upload.
  const mistCol = new THREE.Color(aerial.mistColor);
  const sunCol = new THREE.Color(aerial.sunColor);
  const sunDir = aerial.sunDir.clone().normalize();
  const hasSlope = Boolean(slope);
  const cliffCol = slope ? new THREE.Color(slope.cliffTint) : new THREE.Color(0xffffff);
  const flatCol = slope ? new THREE.Color(slope.flatTint) : new THREE.Color(0xffffff);
  const ridgeAlt = slope?.ridgeAltitude ?? 99999;
  const macroVar = slope?.macroVariation ?? 0.14;

  material.userData.preserveShader = true;

  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);

    shader.uniforms.uAerialMistColor = { value: mistCol };
    shader.uniforms.uAerialSunColor = { value: sunCol };
    shader.uniforms.uAerialSunDir = { value: sunDir };
    shader.uniforms.uAerialParams = {
      value: new THREE.Vector4(
        aerial.baseHeight,
        Math.max(10, aerial.heightFalloff),
        aerial.nearStart,
        Math.max(aerial.nearStart + 50, aerial.farEnd)
      ),
    };
    shader.uniforms.uAerialStrength = {
      value: new THREE.Vector2(aerial.maxDensity, aerial.sunScatterStrength),
    };

    if (hasSlope) {
      shader.uniforms.uSlopeCliffTint = { value: cliffCol };
      shader.uniforms.uSlopeFlatTint = { value: flatCol };
      shader.uniforms.uSlopeParams = { value: new THREE.Vector2(ridgeAlt, macroVar) };
    }

    const vertHeader = `#include <common>
uniform vec3 uAerialMistColor;
uniform vec3 uAerialSunColor;
uniform vec3 uAerialSunDir;
uniform vec4 uAerialParams;
uniform vec2 uAerialStrength;
varying vec3 vAerialColor;
varying float vAerialFactor;${
      hasSlope
        ? `
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;`
        : ''
    }`;

    const vertInject = `#include <worldpos_vertex>
{
  vec4 apWp = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    apWp = instanceMatrix * apWp;
  #endif
  apWp = modelMatrix * apWp;
  vec3 apView = apWp.xyz - cameraPosition;
  float apDist = length( apView );
  vec3 apDir = apView / max( apDist, 0.0001 );
  float apDistFactor = smoothstep( uAerialParams.z, uAerialParams.w, apDist );
  float apHeightAtten = exp( -max( 0.0, apWp.y - uAerialParams.x ) / uAerialParams.y );
  float apBlend = clamp( apDistFactor * ( 0.42 + 0.58 * apHeightAtten ), 0.0, 1.0 ) * uAerialStrength.x;
  float apSunDot = max( dot( apDir, uAerialSunDir ), 0.0 );
  float apSunGlow = pow( apSunDot, 4.0 ) * uAerialStrength.y * apDistFactor;
  vAerialColor = mix( uAerialMistColor, uAerialSunColor, clamp( apSunGlow, 0.0, 0.85 ) );
  vAerialFactor = clamp( apBlend + apSunGlow * 0.22, 0.0, 0.92 );${
    hasSlope
      ? `
  vTerrainWorldPos = apWp.xyz;
  vTerrainWorldNormal = inverseTransformDirection( transformedNormal, viewMatrix );`
      : ''
  }
}`;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', vertHeader)
      .replace('#include <worldpos_vertex>', vertInject);

    const fragHeader = `#include <common>
varying vec3 vAerialColor;
varying float vAerialFactor;${
      hasSlope
        ? `
uniform vec3 uSlopeCliffTint;
uniform vec3 uSlopeFlatTint;
uniform vec2 uSlopeParams;
varying vec3 vTerrainWorldPos;
varying vec3 vTerrainWorldNormal;`
        : ''
    }`;

    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', fragHeader);

    if (hasSlope) {
      // Slope-aware strata & macro anti-tiling break-up right after map_fragment
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float upness = clamp( vTerrainWorldNormal.y, 0.0, 1.0 );
  float cliffMask = 1.0 - smoothstep( 0.48, 0.86, upness );
  // Subtle multi-frequency macro variation eliminates visible UV tiling across giant valleys
  float macroA = sin( vTerrainWorldPos.x * 0.011 + vTerrainWorldPos.z * 0.009 );
  float macroB = cos( vTerrainWorldPos.x * 0.029 - vTerrainWorldPos.z * 0.023 + vTerrainWorldPos.y * 0.06 );
  #if defined(VOLCANIC) || defined(FJORD) || defined(MANX_MEADOW)
    float strata = 0.5 + 0.5 * macroA * macroB;
  #else
    float strata = 0.5 + 0.5 * sin( vTerrainWorldPos.y * 0.34 + macroA * 2.2 );
  #endif
  float macroMul = 1.0 + ( macroA * 0.55 + macroB * 0.45 ) * uSlopeParams.y;
  vec3 slopeTint = mix( uSlopeFlatTint, uSlopeCliffTint * ( 0.88 + 0.24 * strata ), cliffMask );
  diffuseColor.rgb *= slopeTint * macroMul;
  // Break up alpine snow line naturally: jagged rocky outcrops pierce through high snowfields!
  if ( uSlopeParams.x < 9000.0 ) {
    float snowNoise = sin( vTerrainWorldPos.x * 0.048 + vTerrainWorldPos.z * 0.039 ) * 22.0
                    + cos( vTerrainWorldPos.x * 0.13 - vTerrainWorldPos.z * 0.11 ) * 11.0
                    + ( strata - 0.5 ) * 24.0;
    float exposure = smoothstep( 0.56, 0.86, upness + macroB * 0.12 );
    // Nujiang's distant north-west snowfield. Break up the snow line in world
    // space so neither the grid diagonals nor cliff strata dictate its shape.
    float alpine = smoothstep( 540.0, 800.0, -vTerrainWorldPos.x ) * smoothstep( 1060.0, 1320.0, -vTerrainWorldPos.z );
    float detail = 0.88 + 0.16 * strata;
    if ( alpine > 0.0 ) {
      vec2 q = vTerrainWorldPos.xz;
      float drift = sin( dot( q, vec2( 0.058, 0.028 ) ) + 1.3 * macroB )
                  * cos( dot( q, vec2( -0.019, 0.065 ) ) + macroA );
      float crag = sin( dot( q, vec2( 0.173, -0.097 ) ) + 1.5 * drift )
                 * cos( dot( q, vec2( 0.078, 0.161 ) ) + 1.7 * macroB );
      crag += 0.55 * sin( dot( q, vec2( 0.42, 0.24 ) ) + 2.4 * crag );
      snowNoise = mix( snowNoise, 29.0 * drift + 18.0 * crag + 8.0 * macroA, alpine );
      float cover = smoothstep( 0.38, 0.82, normalize( vTerrainWorldNormal ).y + macroA * 0.16 );
      // A little windblown snow clings to gullies on otherwise bare faces.
      float gully = smoothstep( -0.55, 0.82, drift + crag * 0.65 );
      exposure = mix( exposure, mix( cover, 1.0, 0.40 * gully ), alpine );
      detail = mix( detail, 0.96 + 0.09 * drift + 0.065 * crag, alpine );
    }
    float snowMask = smoothstep( uSlopeParams.x - 8.0, uSlopeParams.x + 36.0, vTerrainWorldPos.y + snowNoise ) * exposure;
    // Keep exposed rock strata visibly textured inside wind-scoured snow patches
    vec3 snowCol = mix( diffuseColor.rgb * 1.45, vec3( 0.82, 0.86, 0.92 ), 0.72 ) * detail;
    diffuseColor.rgb = mix( diffuseColor.rgb, snowCol, snowMask * 0.72 );
  }
}`
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `outgoingLight = mix( outgoingLight, vAerialColor, vAerialFactor );
#include <opaque_fragment>`
    );
  };

  material.customProgramCacheKey = () =>
    `neon_aerial_${hasSlope ? 'slope_' : 'std_'}${cacheTag}`;
}

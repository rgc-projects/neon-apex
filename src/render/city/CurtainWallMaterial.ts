import * as THREE from 'three';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';

export interface WindowPalette {
  warm: number;
  cool: number;
  glass: number;
}

const varyings = `
  varying highp vec2 vWallMeters;
  flat varying highp vec3 vWallSize;
  flat varying highp vec4 vBuilding;
  #ifndef CITY_ENTRY
    varying highp vec3 vRoomRay;
  #endif
`;

const vertex = `
  // Unit box. Orient horizontal coordinates to the right on each exterior face.
  vec3 across = vec3(normal.z, 0.0, -normal.x);
  vec3 local = position * aBldgDim;
  float span = dot(abs(across), aBldgDim);
  // Decorrelate faces, successive setbacks and the two wings of a twin tower.
  float section = fract(dot(instanceMatrix[3].xy, vec2(0.071, 0.031)));
  vWallSize = vec3(span, aBldgDim.y, section + dot(normal, vec3(1.0, 0.0, 2.0)));
  vWallMeters = vec2(dot(local, across), local.y) + 0.5 * vWallSize.xy;
  vBuilding = aBldgSeed;
  #ifndef CITY_ENTRY
    // Project the eye-to-surface vector on an orthonormal facade frame.
    // Strip the box scale before projection to keep all three axes in meters.
    highp mat3 axes = mat3(modelViewMatrix) * mat3(instanceMatrix);
    axes = mat3(normalize(axes[0]), normalize(axes[1]), normalize(axes[2]));
    highp vec3 ray = mvPosition.xyz * axes;
    vRoomRay = vec3(dot(ray, across), ray.y, -dot(ray, normal));
  #endif
`;

const functions = `
  uniform vec3 uWarm, uCool;
  float cityHash(vec2 cell) {
    vec3 p = fract(cell.xyx * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  #ifndef CITY_ENTRY
  // A distant office suite covers several windows. Filter adjoining suites
  // over the pixel footprint, then converge to the building mean at distance.
  float suiteLight(vec2 grid, vec2 footprint, float seed) {
    vec2 size = vec2(2.0 + fract(seed * 7.0) * 1.6, 1.0);
    vec2 p = grid / size - 0.5;
    vec2 cell = floor(p) + vec2(vWallSize.z * 83.0, seed * 431.0);
    vec2 width = footprint / size;
    vec2 t = clamp((fract(p) - 0.5) / min(1.6 * width, vec2(1.0)) + 0.5, 0.0, 1.0);
    vec4 suites = vec4(cityHash(cell), cityHash(cell + vec2(1.0, 0.0)),
                       cityHash(cell + vec2(0.0, 1.0)), cityHash(cell + 1.0));
    // Apply contrast before filtering to preserve average energy during motion.
    suites = 2.25 * smoothstep(vec4(0.23), vec4(0.89), suites);
    vec2 rows = mix(suites.xz, suites.yw, t.x);
    float contrast = 1.0 - smoothstep(0.38, 0.95, max(width.x, width.y));
    return mix(1.0, mix(rows.x, rows.y, t.y), contrast);
  }

  // Analytical interior mapping (Joost van Dongen). Start at the glass, z=0.
  // The first exit plane of the unit room gives the visible surface in one step.
  float roomLight(vec2 uv, vec2 pitch, float decor, float pixels) {
    vec3 origin = vec3(uv, 0.0);
    vec3 dir = vRoomRay / vec3(pitch, 3.2 + 2.6 * decor);
    vec3 positive = step(vec3(0.0), dir);
    vec3 t = mix(origin, 1.0 - origin, positive) / max(abs(dir), vec3(0.00001));
    vec3 hit = origin + dir * min(t.x, min(t.y, t.z));
    float light = 0.76 + 0.28 * hit.y;
    if (t.x < min(t.y, t.z)) {
      light = 0.42 + 0.32 * hit.y;
    } else if (t.y < t.z) {
      float band = 1.0 - smoothstep(0.055, 0.055 + 1.0 / pixels, abs(hit.z - 0.46));
      light = dir.y > 0.0 ? 0.84 + 1.8 * band : 0.25;
    }
    // Drapes and partially lowered blinds lie in the front plane.
    if (decor < 0.19) light *= 0.4 + 0.6 * smoothstep(0.11, 0.2, min(uv.x, 1.0 - uv.x));
    if (decor > 0.78 && uv.y > 0.34 + 2.0 * (decor - 0.78)) {
      light *= 0.45 + 0.12 * cos(uv.y * 62.83) * smoothstep(20.0, 36.0, pixels);
    }
    return light;
  }
  #endif
`;

const facade = `
  float style = vBuilding.x, seed = vBuilding.y, occupancy = vBuilding.z;
  float lobby = 1.0 - step(0.5, vBuilding.w);
  float residential = float(style == 2.0 || style == 4.0);
  vec2 pitch = vec2(1.6 + 0.8 * fract(seed * 13.7), 3.2 + seed);
  #ifdef LIMESTONE
    pitch.x *= 1.6;
  #endif
  #ifdef UTILITY
    pitch = vec2(2.6, 5.8);
  #endif
  #ifdef TIMBER
    pitch = vec2(vWallSize.x / max(1.0, floor(vWallSize.x / 3.2)), vWallSize.y / 2.0);
    pitch.x = max(pitch.x, 1.0);
  #endif
  vec2 grid = vWallMeters / pitch;
  vec2 footprint = max(fwidth(grid), vec2(0.0001));
  float pixels = 1.0 / max(footprint.x, footprint.y);
  float resolved = smoothstep(2.0, 4.0, pixels);
  float glazing = 0.0;
  if (vWallSize.x > 0.0) {
    vec2 edge = min(vWallMeters, vWallSize.xy - vWallMeters);
    vec2 aa = pitch * footprint * 0.5;
    float column = style == 3.0 ? 1.3 : 0.63;
    vec2 trim = smoothstep(vec2(column, 0.32) - aa, vec2(column, 0.32) + aa, edge);
    float wall = trim.x * trim.y;
    float warm = clamp(0.12 + 0.43 * residential + 0.31 * fract(seed * 11.0) + 0.56 * lobby, 0.0, 1.0);
    // Sample occupancy at the floor center so a room cannot switch halfway up its pane.
    float level = mix(grid.y, floor(grid.y) + 0.5, smoothstep(1.35, 2.0, pixels));
    float floorBand = 0.5 + 0.5 * cos(level * 0.64 + seed * 37.0);
    floorBand = mix(floorBand, 0.5, smoothstep(0.6, 2.0, footprint.y));
    float density = clamp(occupancy + 0.26 * (floorBand - 0.5) + lobby * 0.52, 0.04, 1.0);
    float spandrel = style == 2.0 ? 0.19 : style == 3.0 ? 0.16 : 0.11;
    // On oblique views the floor spacing can still be resolved after the
    // mullions disappear. Filter each axis before averaging whole suites.
    vec2 border = 0.5 - abs(fract(grid) - 0.5);
    vec2 line = vec2(0.045, spandrel);
    #ifdef LIMESTONE
      line = vec2(0.10, 0.19);
    #endif
    #ifdef UTILITY
      line.y = 0.33;
    #endif
    #ifdef TIMBER
      line = vec2(0.19, 0.21);
    #endif
    vec2 pane = clamp((border - line) / footprint + 0.5, 0.0, 1.0);
    float coverage = 0.91 * mix(pane.y, 1.0 - 2.0 * spandrel, smoothstep(0.28, 0.58, footprint.y));
    #if defined(LIMESTONE) || defined(UTILITY) || defined(TIMBER)
      coverage = (1.0 - 2.0 * line.x) * mix(pane.y, 1.0 - 2.0 * line.y, smoothstep(0.28, 0.58, footprint.y));
    #endif
    glazing = coverage;
    vec3 glow = mix(uCool, uWarm, warm) * (coverage * density * 0.82);
    #ifndef CITY_ENTRY
      if (resolved < 1.0) glow *= suiteLight(grid, footprint, seed);
    #endif
    if (resolved > 0.0) {
      vec2 cell = floor(grid);
      vec2 uv = fract(grid);
      float floorId = cell.y + seed * 431.0 + fract(vWallSize.z) * 17.0;
      float mechanical = float(mod(cell.y + floor(seed * 9.0), 13.0) == 12.0) * (1.0 - lobby);
      float windowMask = pane.x * pane.y * (1.0 - mechanical);
      float row = cityHash(vec2(floorId, seed));
      vec2 id = vec2(cell.x + 83.0 * vWallSize.z, floorId);
      float lit = step(cityHash(id), density + (row - 0.5) * 0.46);
      float decor = cityHash(id + 17.31);
      vec3 tint = mix(uCool, uWarm, step(decor, warm));
      float room = 0.82;
      #ifndef CITY_ENTRY
        if (pixels > 6.0 && lit * windowMask > 0.0) {
          room = mix(room, roomLight(uv, pitch, cityHash(id + 3.7), pixels), smoothstep(6.0, 9.0, pixels));
        }
      #endif
      glow = mix(glow, tint * (lit * windowMask * room * (0.66 + 0.68 * row)), resolved);
      glazing = mix(coverage, windowMask, resolved);
      // Inset spandrels with a narrow shadow under the slab.
      diffuseColor.rgb *= 1.0 - resolved * (1.0 - pane.y) * (0.38 + 0.32 * step(0.5, uv.y));
    }
    glazing *= wall;
    float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float fresnel = pow(grazing, 5.0);
    // Standard's PMREM specular lobe supplies Schlick reflections even in dark rooms.
    roughnessFactor = mix(0.54, 0.16 + 0.07 * seed, glazing);
    metalnessFactor = mix(0.32, 0.59, glazing);
    diffuseColor.rgb *= mix(vec3(0.42), vec3(0.76 + 0.38 * seed), glazing);
    #ifdef LIMESTONE
      // Cream slab fronts and a narrow brass rail across each recessed balcony.
      float balcony = 1.0 - smoothstep(0.012, 0.012 + footprint.y, abs(fract(grid.y) - 0.31));
      balcony *= resolved * (1.0 - lobby);
      glow *= 1.0 - 0.76 * balcony;
      totalEmissiveRadiance += vec3(0.14, 0.071, 0.026) *
        (0.24 * (1.0 - glazing) + 0.65 * balcony + 0.42 * (1.0 - wall));
    #endif
    #ifdef UTILITY
      float rib = 0.5 + 0.5 * cos(grid.x * 18.84956);
      diffuseColor.rgb *= 1.0 + (rib - 0.5) * resolved;
      totalEmissiveRadiance += vec3(0.022, 0.044, 0.072) * (0.6 + rib * resolved) *
        (1.0 - smoothstep(0.0, 9.0, edge.y));
    #endif
    #ifdef TIMBER
      float plank = cos(vWallMeters.x * 23.0);
      diffuseColor.rgb *= 1.0 + 0.31 * plank * smoothstep(9.0, 25.0, pixels);
      diffuseColor.rgb = mix(vec3(0.13, 0.15, 0.17), diffuseColor.rgb, smoothstep(0.45, 0.55, vWallMeters.y));
      metalnessFactor *= glazing;
      glow *= 2.45;
    #endif
    totalEmissiveRadiance += glow * wall * (0.58 + 0.45 * lobby) * (1.0 - 0.87 * fresnel);
  }
`;

export class CurtainWallMaterial extends THREE.MeshStandardMaterial {
  constructor(aerial: AerialPerspectiveConfig, palette: WindowPalette, entryMobile: boolean) {
    super({ color: palette.glass, roughness: 0.55, metalness: 0.34, precision: 'highp' });
    if (entryMobile) this.defines.CITY_ENTRY = 1;
    this.onBeforeCompile = shader => {
      shader.uniforms.uWarm = { value: new THREE.Color(palette.warm) };
      shader.uniforms.uCool = { value: new THREE.Color(palette.cool) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute highp vec3 aBldgDim;
          attribute highp vec4 aBldgSeed;
          ${varyings}`)
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + vertex);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + varyings + functions)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + facade);
    };
    applyAerialPerspective(this, aerial, undefined, entryMobile ? 'city_wall_entry_v1' : 'city_wall_v1');
  }
}

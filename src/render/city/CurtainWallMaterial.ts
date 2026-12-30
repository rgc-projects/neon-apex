import * as THREE from 'three';
import type { TrackTheme } from '../../types';
import { resolveTrackPhotometry } from '../lighting/PhotometryResolver';
import { PHOTOMETRY_GLSL } from '../lighting/PhotometryShader';
import { getTrackLighting } from '../lighting/WorldLighting';
import { applyAerialPerspective, type AerialPerspectiveConfig } from '../world/AerialPerspective';
import { getInteriorAtlasTexture } from './InteriorAtlas';

export interface WindowPalette {
  warm: number;
  cool: number;
  glass: number;
}

const varyings = `
  varying highp vec2 vWallMeters;
  flat varying highp vec4 vWallSize;
  flat varying highp vec4 vBuilding;
  flat varying float vDiagrid;
  #ifndef TIMBER
    flat varying highp vec4 vPaneLayout;
  #endif
  #ifndef CITY_ENTRY
    varying highp vec3 vRoomRay;
  #endif
  varying highp vec3 vWorldPos;
  varying highp vec3 vWorldNorm;
`;

const vertex = `
  // Universal orthonormal facade frame supporting box, chamfer, cylinder, slanted & diagrid towers.
  vec3 across = normalize(aFaceRight);
  float isFacade = step(0.5, aWallCoord.z);
  vDiagrid = step(1.5, aWallCoord.z);
  float span = length(across * aBldgDim) * aWallCoord.y;
  // Decorrelate faces, successive setbacks and the two wings of a twin tower.
  float section = fract(dot(instanceMatrix[3].xy, vec2(0.071, 0.031)));
  vWallSize = vec4(span * isFacade, aBldgDim.y, section + dot(normal, vec3(1.0, 0.0, 2.0)), aBldgBase);
  vWallMeters = vec2(aWallCoord.x * span, (position.y + 0.5) * aBldgDim.y);
  vBuilding = aBldgSeed;
  #ifndef TIMBER
    // Fit whole panes once per face and keep floor numbering across setbacks.
    vec2 pitch = vec2(1.6 + 0.8 * fract(aBldgSeed.y * 13.7), 3.2 + aBldgSeed.y);
    #ifdef LIMESTONE
      pitch.x *= 1.6;
    #endif
    #ifdef UTILITY
      pitch = vec2(2.6, 5.8);
    #endif
    float panes = max(2.0, floor(span / pitch.x + 0.5));
    float firstLevel = floor(aBldgBase / pitch.y + 0.5);
    float floors = max(1.0, floor((aBldgBase + aBldgDim.y) / pitch.y + 0.5) - firstLevel);
    vPaneLayout = vec4(max(0.1, span / panes), aBldgDim.y / floors, panes, firstLevel);
  #endif
  #ifndef CITY_ENTRY
    // Project the eye-to-surface vector onto the orthonormal facade frame in meters.
    highp mat3 axes = mat3(modelViewMatrix) * mat3(instanceMatrix);
    axes = mat3(normalize(axes[0]), normalize(axes[1]), normalize(axes[2]));
    highp vec3 ray = mvPosition.xyz * axes;
    vRoomRay = vec3(dot(ray, across), ray.y, -dot(ray, normal));
  #endif
  highp vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize((mat3(modelMatrix) * mat3(instanceMatrix)) * (objectNormal / max(aBldgDim * aBldgDim, vec3(0.0001))));
`;

const functions = `
  ${PHOTOMETRY_GLSL}
  uniform vec3 uWarm, uCool;
  uniform vec2 uInteriorLimit;
  uniform vec2 uGlassLimit;
  uniform vec3 uSunDir;
  #ifndef CITY_ENTRY
    uniform sampler2D uInteriorAtlas;
  #endif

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
    #ifdef GOLDEN_DUSK
      suites = 2.15 * smoothstep(vec4(0.36), vec4(0.88), suites);
      vec2 rows = mix(suites.xz, suites.yw, t.x);
      float midVal = mix(rows.x, rows.y, t.y);
      float midContrast = 1.0 - smoothstep(0.34, 0.82, max(width.x, width.y));
      // Mip-safe macro floor-band clusters (~12m x 5m) keep 1-1.8km harbor skylines crisp & architectural.
      vec2 mSize = vec2(5.6 + fract(seed * 13.0) * 2.2, 1.45);
      vec2 mp = grid / mSize - 0.5;
      vec2 mCell = floor(mp) + vec2(vWallSize.z * 59.0, seed * 271.0);
      vec2 mWidth = footprint / mSize;
      vec2 mt = clamp((fract(mp) - 0.5) / min(1.5 * mWidth, vec2(1.0)) + 0.5, 0.0, 1.0);
      vec4 mSuites = vec4(cityHash(mCell), cityHash(mCell + vec2(1.0, 0.0)),
                          cityHash(mCell + vec2(0.0, 1.0)), cityHash(mCell + 1.0));
      mSuites = 1.95 * smoothstep(vec4(0.42), vec4(0.86), mSuites);
      vec2 mRows = mix(mSuites.xz, mSuites.yw, mt.x);
      float macroVal = mix(mRows.x, mRows.y, mt.y);
      float macroContrast = 1.0 - smoothstep(0.45, 1.05, max(mWidth.x, mWidth.y));
      float farField = mix(0.28, macroVal, macroContrast);
      return mix(farField, midVal, midContrast);
    #else
      suites = 2.25 * smoothstep(vec4(0.23), vec4(0.89), suites);
      vec2 rows = mix(suites.xz, suites.yw, t.x);
      float contrast = 1.0 - smoothstep(0.38, 0.95, max(width.x, width.y));
      return mix(1.0, mix(rows.x, rows.y, t.y), contrast);
    #endif
  }

  // Analytical 5-face interior ray-box intersection sampling the 16-room 2K interior atlas.
  // Layout per 512x512 room tile (flipY=false, top-left origin):
  //   Back [0..0.5, 0..0.5] | Ceiling [0.5..1, 0..0.5]
  //   Floor [0..0.5, 0.5..1] | Left [0.5..0.75, 0.5..0.75] | Right [0.75..1, 0.5..0.75] | Decor [0.5..1, 0.75..1]
  vec3 sampleInteriorRoom(vec2 suiteUv, vec2 paneUv, vec2 roomSpan, float roomIdx, float decor) {
    vec3 origin = vec3(suiteUv, 0.0);
    vec3 dir = vRoomRay / vec3(roomSpan, 3.6 + 2.4 * decor);
    vec3 positive = step(vec3(0.0), dir);
    vec3 t = mix(origin, 1.0 - origin, positive) / max(abs(dir), vec3(0.00001));
    float tHit = min(t.x, min(t.y, t.z));
    vec3 hit = clamp(origin + dir * tHit, 0.0, 1.0);

    vec2 subOffset;
    vec2 subSize;
    vec2 faceUv;
    if (t.x < min(t.y, t.z)) {
      if (dir.x < 0.0) {
        // Left wall
        subOffset = vec2(0.5, 0.5);
        subSize = vec2(0.25, 0.25);
        faceUv = vec2(hit.z, 1.0 - hit.y);
      } else {
        // Right wall
        subOffset = vec2(0.75, 0.5);
        subSize = vec2(0.25, 0.25);
        faceUv = vec2(1.0 - hit.z, 1.0 - hit.y);
      }
    } else if (t.y < t.z) {
      if (dir.y > 0.0) {
        // Ceiling
        subOffset = vec2(0.5, 0.0);
        subSize = vec2(0.5, 0.5);
        faceUv = vec2(hit.x, hit.z);
      } else {
        // Floor
        subOffset = vec2(0.0, 0.5);
        subSize = vec2(0.5, 0.5);
        faceUv = vec2(hit.x, 1.0 - hit.z);
      }
    } else {
      // Back wall
      subOffset = vec2(0.0, 0.0);
      subSize = vec2(0.5, 0.5);
      faceUv = vec2(hit.x, 1.0 - hit.y);
    }

    // Clamp inside 4px extruded gutter to guarantee zero atlas bleed across mips.
    // Single primary interior texture fetch per resolved lit pane; subtle blinds/drapes stay analytical.
    vec2 safeFaceUv = mix(vec2(0.025), vec2(0.975), faceUv);
    vec2 tileOrigin = vec2(mod(roomIdx, 4.0), floor(roomIdx * 0.25)) * 0.25;
    vec2 atlasUv = tileOrigin + (subOffset + safeFaceUv * subSize) * 0.25;
    vec3 roomRgb = texture2D(uInteriorAtlas, atlasUv).rgb;
    if (decor < 0.22) {
      roomRgb *= 0.48 + 0.52 * smoothstep(0.09, 0.19, min(paneUv.x, 1.0 - paneUv.x));
    } else if (decor > 0.78 && paneUv.y > 0.38 + 1.8 * (decor - 0.78)) {
      roomRgb *= 0.52;
    }
    return roomRgb;
  }
  #endif
`;

const facade = `
  float style = vBuilding.x, seed = vBuilding.y, occupancy = vBuilding.z;
  float lobby = 1.0 - step(0.5, vBuilding.w);
  float residential = float(style == 2.0 || style == 4.0);
  #ifdef TIMBER
    vec2 pitch = vec2(vWallSize.x / max(1.0, floor(vWallSize.x / 3.2)), vWallSize.y / 2.0);
    pitch.x = max(pitch.x, 1.0);
  #else
    vec2 pitch = vPaneLayout.xy;
    float panes = vPaneLayout.z, firstLevel = vPaneLayout.w;
  #endif
  vec2 grid = vWallMeters / pitch;
  vec2 footprint = max(fwidth(grid), vec2(0.0001));
  float pixels = 1.0 / max(footprint.x, footprint.y);
  #ifdef GOLDEN_DUSK
    float resolved = smoothstep(4.0, 8.0, pixels);
  #else
    float resolved = smoothstep(3.0, 6.0, pixels);
  #endif
  float glazing = 0.0;
  if (vWallSize.x > 0.0) {
    vec2 edge = min(vWallMeters, vWallSize.xy - vWallMeters);
    vec2 aa = pitch * footprint * 0.5;
    float column = style == 3.0 ? 1.3 : 0.63;
    vec2 trim = smoothstep(vec2(column, 0.32) - aa, vec2(column, 0.32) + aa, edge);
    float wall = trim.x * trim.y;
    vec2 cell = floor(grid);
    float level = mix(grid.y, cell.y + 0.5, smoothstep(1.35, 2.0, pixels));
    #ifndef TIMBER
      level += firstLevel;
      lobby *= 1.0 - step(1.0, cell.y);
    #endif
    float floorBand = 0.5 + 0.5 * cos(level * 0.64 + seed * 37.0);
    floorBand = mix(floorBand, 0.5, smoothstep(0.6, 2.0, footprint.y));
    #ifdef TIMBER
      float warm = clamp(0.12 + 0.43 * residential + 0.31 * fract(seed * 11.0) + 0.56 * lobby, 0.0, 1.0);
      float density = clamp(occupancy + 0.26 * (floorBand - 0.5) + lobby * 0.52, 0.04, 1.0);
    #elif defined(TOKYO)
      float dominantWarm = step(0.36 - 0.24 * residential, fract(seed * 11.0));
      float warm = mix(0.18 + 0.72 * dominantWarm, 1.0, lobby);
      float density = mix(occupancy + 0.10 * (floorBand - 0.5), 0.80 + 0.15 * seed, lobby);
    #else
      float dominantWarm = step(0.60 - 0.34 * residential, fract(seed * 11.0));
      float warm = mix(0.15 + 0.70 * dominantWarm, 1.0, lobby);
      float density = mix(occupancy + 0.10 * (floorBand - 0.5), 0.80 + 0.15 * seed, lobby);
    #endif
    #ifdef GOLDEN_DUSK
      density *= 0.80;
      warm = mix(warm, 0.94, 0.85);
    #endif
    float spandrel = style == 2.0 ? 0.19 : style == 3.0 ? 0.16 : 0.11;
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
      vec2 uv = fract(grid);
      #ifdef TIMBER
        float floorId = cell.y + seed * 431.0 + fract(vWallSize.z) * 17.0;
        float mechanical = 0.0;
        float suites = max(1.0, vWallSize.x / pitch.x);
        float suiteCount = suites;
        vec2 suiteId = vec2(cell.x + 83.0 * vWallSize.z, floorId);
        vec2 suiteUv = uv;
        float suiteSpanX = pitch.x;
        float row = cityHash(vec2(floorId, seed));
        density += (row - 0.5) * 0.46;
      #else
        float story = firstLevel + cell.y;
        float floorId = story + seed * 431.0;
        float mechanical = float(mod(story, 13.0) == 12.0);
        float row = cityHash(vec2(floorId, seed));
        float suiteWidth = 2.0 + floor(4.0 * fract(row * 7.0));
        float suiteCount = max(1.0, min(floor(0.5 * panes), ceil(panes / suiteWidth)));
        float suiteCoord = (cell.x + uv.x) * suiteCount / max(panes, 1.0);
        vec2 suiteId = vec2(floor(suiteCoord) + 83.0 * vWallSize.z, floorId);
        vec2 suiteUv = vec2(fract(suiteCoord), uv.y);
        float suiteSpanX = max(pitch.x, vWallSize.x / suiteCount);
        density = mix(density, 1.0, step(0.96, row) * (1.0 - lobby));
      #endif
      float windowMask = pane.x * pane.y * (1.0 - mechanical);
      float lit = step(cityHash(suiteId), density);
      vec3 tint = mix(uCool, uWarm, step(cityHash(suiteId + 17.31), warm));
      vec3 roomColor = tint * (0.76 + 0.48 * row);
      #ifndef CITY_ENTRY
        if (pixels > 7.5 && lit * windowMask > 0.0) {
          // Select authentic room variant by floor role (lobby / residential / utility / corporate office)
          float rPick = cityHash(suiteId + 41.7);
          float roomIdx = floor(rPick * 4.0);
          if (lobby > 0.5) {
            roomIdx = 8.0 + floor(rPick * 4.0);
          } else if (residential > 0.5) {
            roomIdx = rPick > 0.82 ? 15.0 : 4.0 + floor(rPick * 4.0 / 0.82);
          } else {
            #ifdef UTILITY
              roomIdx = 12.0 + floor(rPick * 4.0);
            #else
              roomIdx = rPick > 0.72 ? (12.0 + floor((rPick - 0.72) / 0.28 * 4.0)) : floor((rPick / 0.72) * 4.0);
            #endif
          }
          roomIdx = clamp(roomIdx, 0.0, 15.0);
          vec3 atlasRgb = sampleInteriorRoom(suiteUv, uv, vec2(suiteSpanX, pitch.y), roomIdx, cityHash(suiteId + 3.7));
          // Harmonize room atlas RGB gently with building architectural temperature while preserving furniture colors
          #ifdef TOKYO
            vec3 detailed = atlasRgb * mix(vec3(1.0), tint * 1.22, 0.38) * (1.12 + 0.35 * row);
          #else
            vec3 detailed = atlasRgb * mix(vec3(1.0), tint * 1.20, 0.34) * (1.11 + 0.35 * row);
          #endif
          // Smooth 8px -> 16px transition prevents high-speed distance sparkle
          roomColor = mix(roomColor, detailed, smoothstep(8.0, 16.0, pixels));
        }
      #endif
      glow = mix(glow, roomColor * (lit * windowMask), resolved);
      glazing = mix(coverage, windowMask, resolved);
      // Inset spandrels with a narrow shadow under the slab.
      diffuseColor.rgb *= 1.0 - resolved * (1.0 - pane.y) * (0.38 + 0.32 * step(0.5, uv.y));
    }

    // Filtered structural steel diagrid exoskeleton overlay on diagrid towers
    if (vDiagrid > 0.5) {
      vec2 diagUv = vec2(vWallMeters.x + vWallMeters.y * 0.58, vWallMeters.x - vWallMeters.y * 0.58) / 7.5;
      vec2 diagFw = max(fwidth(diagUv), vec2(0.002));
      vec2 dEdge = abs(fract(diagUv) - 0.5);
      vec2 brace = 1.0 - smoothstep(vec2(0.055) - diagFw, vec2(0.055) + diagFw, dEdge);
      float diagMask = clamp(max(brace.x, brace.y), 0.0, 1.0) * (1.0 - smoothstep(0.18, 0.45, max(diagFw.x, diagFw.y)));
      glazing *= 1.0 - 0.85 * diagMask;
      glow *= 1.0 - 0.88 * diagMask;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.38, 0.47), diagMask * 0.8);
    }

    glazing *= wall;
    float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float fresnel = pow(grazing, 5.0);
    #ifdef TOKYO
      roughnessFactor = mix(0.54, 0.14 + 0.07 * seed, glazing);
      metalnessFactor = mix(0.32, 0.62, glazing);
      glow *= 1.0 - 0.07 * smoothstep(80.0, 220.0, vWallSize.w + vWallMeters.y);
    #else
      roughnessFactor = mix(0.54, 0.16 + 0.07 * seed, glazing);
      metalnessFactor = mix(0.32, 0.59, glazing);
    #endif
    diffuseColor.rgb *= mix(vec3(0.42), vec3(0.76 + 0.38 * seed), glazing);
    #ifdef LIMESTONE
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
    #ifdef TOKYO
      vec3 interiorGlow = glow * wall * (0.84 + 0.35 * lobby) * (1.0 - 0.87 * fresnel);
    #elif defined(GOLDEN_DUSK)
      vec3 interiorGlow = glow * wall * (0.96 + 0.40 * lobby) * (1.0 - 0.82 * fresnel);
    #elif defined(TIMBER)
      vec3 interiorGlow = glow * wall * (0.62 + 0.45 * lobby) * (1.0 - 0.87 * fresnel);
    #else
      // Align all night-city skylines (sub-zero, coaster, monaco-harbor) upward to Neo-Tokyo gem-window clarity
      vec3 interiorGlow = glow * wall * (0.82 + 0.36 * lobby) * (1.0 - 0.87 * fresnel);
    #endif
    totalEmissiveRadiance += limitLuminance(interiorGlow, uInteriorLimit.x, uInteriorLimit.y);
    #ifdef GOLDEN_DUSK
      // Dedicated sunset sky + solar Fresnel glaze reflection on dusk curtain walls.
      vec3 Vw = normalize(cameraPosition - vWorldPos);
      vec3 Nw = normalize(vWorldNorm);
      vec3 Rw = reflect(-Vw, Nw);
      float duskF = 0.045 + 0.955 * pow(1.0 - clamp(dot(Nw, Vw), 0.0, 1.0), 5.0);
      float duskSun = pow(max(dot(Rw, uSunDir), 0.0), 24.0);
      vec3 duskSky = mix(vec3(0.76, 0.36, 0.14), vec3(0.11, 0.17, 0.34), smoothstep(-0.12, 0.55, Rw.y));
      vec3 duskRefl = glazing * duskF * (duskSky * 0.24 + duskSun * vec3(1.15, 0.64, 0.24) * 0.42);
      totalEmissiveRadiance += limitLuminance(duskRefl, uGlassLimit.x, uGlassLimit.y);
    #elif !defined(TIMBER) && !defined(CITY_ENTRY)
      // Restrained cool night-sky grazing glaze reflection preserving deep obsidian facade contrast.
      vec3 VwN = normalize(cameraPosition - vWorldPos);
      vec3 NwN = normalize(vWorldNorm);
      vec3 RwN = reflect(-VwN, NwN);
      float nightF = 0.045 + 0.955 * pow(1.0 - clamp(dot(NwN, VwN), 0.0, 1.0), 5.0);
      vec3 nightSky = mix(vec3(0.09, 0.16, 0.32), vec3(0.025, 0.055, 0.14), smoothstep(-0.08, 0.55, RwN.y));
      totalEmissiveRadiance += limitLuminance(glazing * nightF * nightSky * 0.24, uGlassLimit.x, uGlassLimit.y);
    #endif
  }
`;

export class CurtainWallMaterial extends THREE.MeshStandardMaterial {
  constructor(
    aerial: AerialPerspectiveConfig,
    palette: WindowPalette,
    entryMobile: boolean,
    theme: TrackTheme = 'city'
  ) {
    super({ color: palette.glass, roughness: 0.55, metalness: 0.34, precision: 'highp' });
    const photometry = resolveTrackPhotometry(theme);
    const limit = photometry.interiorLimit;
    const glassCeil = photometry.budget.glassReflectionP99MaxY;
    const glassKnee = glassCeil * 0.68;
    const isDusk = photometry.regime === 'GOLDEN_DUSK';
    const sunDir = getTrackLighting(theme).sunDir;
    const atlas = entryMobile ? null : getInteriorAtlasTexture(false);
    if (entryMobile) this.defines.CITY_ENTRY = 1;
    if (isDusk) this.defines.GOLDEN_DUSK = 1;
    this.onBeforeCompile = shader => {
      shader.uniforms.uWarm = { value: new THREE.Color(palette.warm) };
      shader.uniforms.uCool = { value: new THREE.Color(palette.cool) };
      shader.uniforms.uInteriorLimit = { value: new THREE.Vector2(limit.knee, limit.ceiling) };
      shader.uniforms.uGlassLimit = { value: new THREE.Vector2(glassKnee, glassCeil) };
      shader.uniforms.uSunDir = { value: sunDir.clone() };
      if (atlas) shader.uniforms.uInteriorAtlas = { value: atlas };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute highp vec3 aFaceRight;
          attribute highp vec3 aWallCoord;
          attribute highp vec3 aBldgDim;
          attribute highp float aBldgBase;
          attribute highp vec4 aBldgSeed;
          ${varyings}`)
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + vertex);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + varyings + functions)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + facade);
    };
    const key = entryMobile
      ? (isDusk ? 'city_wall_entry_dusk_v4' : 'city_wall_entry_v4')
      : (isDusk ? 'city_wall_dusk_v4' : 'city_wall_v4');
    applyAerialPerspective(this, aerial, undefined, key);
  }
}

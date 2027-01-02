import * as THREE from 'three';
import type { TrackTheme } from '../types';
import type { LiveryPatternId, PaintFinish } from '../progression/VehicleVisualLoadout';
import {
  buildVehicleLightingFragmentChunk,
  VEHICLE_LIGHTING_DECLARATIONS_GLSL,
  type VehicleLightingUniforms,
} from '../render/lighting/VehicleLighting';

const patternIds: Record<LiveryPatternId, number> = {
  none: 0, 'dual-stripes': 1, 'offset-gt': 2, 'two-tone': 3, 'cyber-fade': 4,
  'apex-chevron': 5, 'digital-camo': 6, 'touge-slash': 7, 'carbon-hood': 8, 'circuit-number': 9,
};

// Surface effect, metalness, roughness, environment, coat weight, coat roughness.
const finishes: Record<PaintFinish, readonly [number, number, number, number, number, number]> = {
  stock: [0, .68, .20, 1.85, 1, .04],
  metallic: [0, .96, .13, 2.15, 1, .045],
  satin: [0, .62, .34, 1.25, .35, .28],
  matte: [0, .28, .64, .72, 0, .65],
  iridescent: [1, .9, .12, 2.25, 1, .03],
  chrome: [2, 1, .04, 2.8, 1, .02],
  'forged-carbon': [3, .46, .35, 1.35, .75, .12],
  'candy-flake': [4, .68, .16, 1.9, 1, .04],
  'brushed-titanium': [5, .95, .32, 1.65, .32, .24],
};

export type PaintIblGain = readonly [number, number];

// Daylight two-channel IBL reflection gains: [base specular radiance, clearcoat sky reflection].
// Calibrated against AAA daylight effective upper-sky target Y = 0.280 (PhotometrySpec DAYLIGHT [0.25, 0.60]).
export const DAYLIGHT_PAINT_IBL: Record<PaintFinish, PaintIblGain> = {
  stock: [0.84, 1.00],
  metallic: [0.82, 0.88],
  satin: [0.94, 0.82],
  matte: [1.00, 1.00],
  iridescent: [0.84, 0.85],
  chrome: [0.80, 0.70],
  'forged-carbon': [0.94, 0.75],
  'candy-flake': [0.86, 0.90],
  'brushed-titanium': [0.93, 0.85],
};

// Solid-angle-weighted spherical HDRI luminance normalization across the 5 daylight tracks
// targeting AAA effective upper-sky Y = 0.280; night, dusk, and showroom strictly stay [1, 1].
export const TRACK_PAINT_IBL: Partial<Record<TrackTheme, PaintIblGain>> = {
  manx: [0.79388875, 0.901922],
  canyon: [1.2871375, 1.972039],
  sakura: [1.2500000, 1.715621],
  nujiang: [1.75313625, 2.564221],
  dune: [2.75300625, 4.240572],
};

const declarations = /* glsl */ `
varying vec3 vChassisPos;
varying vec3 vChassisNormal;
varying vec3 vLongAxis;
uniform int apexPattern, apexFinish, apexNumber;
uniform vec3 apexSecondary, apexAccent, apexDoor;
uniform float apexLength;

float hashPaint(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float paintEdge(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }
float paintBand(float d, float w, float aa) { return paintEdge(abs(d) - w, aa); }

// Seven beveled segments, clockwise from the top, then the center bar.
float raceDigit(vec2 q, int digit, float aa) {
  const int bits[10] = int[10](63,6,91,79,102,109,125,7,127,111);
  int mask = bits[digit];
  q.x -= .11*q.y;
  vec2 a = abs(q);
  int horizontal = a.y < .5 ? 64 : (q.y > 0.0 ? 1 : 8);
  int vertical = q.x > 0.0 ? (q.y > 0.0 ? 2 : 4) : (q.y > 0.0 ? 32 : 16);
  float h = abs(a.y - step(.5,a.y)) + max(0.0, a.x-.36);
  float v = abs(a.x-.47) + max(0.0, abs(a.y-.5)-.37);
  return paintEdge(min((mask & horizontal)!=0 ? h : 4.0, (mask & vertical)!=0 ? v : 4.0)-.145,aa);
}

// The projection's maximum stretch is 1 / abs(n.axis). Fade grazing planes
// out by 4:1 and renormalize after pruning negligible contributions.
vec3 paintWeights(vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  float sum = dot(w, vec3(1.));
  w *= smoothstep(vec3(.03*sum), vec3(.055*sum), w);
  return w / max(dot(w, vec3(1.)), .0001);
}

// Four surrounding sites, with jitter and tint from a single hash per site.
float carbonChip(vec2 uv) {
  vec2 cell = floor(uv), local = fract(uv);
  float best = 9.0, tint = 0.0;
  for(int i=0;i<=1;i++) for(int j=0;j<=1;j++) {
    vec2 off = vec2(float(i),float(j));
    vec3 q = fract((cell.xyx+off.xyx) * vec3(.1031,.1030,.0973));
    q += dot(q, q.yzx + 33.33);
    vec3 h = fract((q.xxy + q.yzz) * q.zyx);
    vec2 d = off + (h.xy-.5)*.80 - local;
    float dist = dot(d,d);
    if(dist<best) { best=dist; tint=h.z; }
  }
  return tint;
}
vec2 carbonPlane(vec2 uv) {
  float chip = carbonChip(mat2(34.,14.,-14.,34.)*uv);
  float facet = mix(chip, carbonChip(mat2(49.,-31.,31.,49.)*uv), .4);
  // Blend reflectance, not raw tint, to retain contrast at panel transitions.
  return vec2(.32+1.6*facet*facet, .22+.31*chip);
}

// Short machining marks. Interpolate along the cut and fade unresolved
// transverse lines to the mean before they can shimmer in motion.
float brushedGrain(vec2 uv) {
  vec2 grid = uv * vec2(140., 14.);
  float footprint = fwidth(grid.x);
  float resolved = 1. - smoothstep(.35, 1.25, footprint);
  vec2 cell = floor(grid);
  float t = smoothstep(0., 1., fract(grid.y));
  float cut = mix(hashPaint(cell), hashPaint(cell+vec2(0.,1.)), t)-.5;
  float fine = hashPaint(floor(grid*vec2(4.,2.)))-.5;
  return .6*cut*resolved + fine*(1.-smoothstep(.35, 1., 4.*footprint));
}
`;

const surface = /* glsl */ `
vec3 p = vChassisPos;
p.z *= apexLength;
float x = abs(p.x), z = p.z, y = p.y;
float aa = max(.0008, .55*max(max(fwidth(p.x),fwidth(y)), fwidth(z)));
vec3 base = diffuseColor.rgb;
vec2 sheet = vec2(p.x + y*.89, z + y*.63);
vec3 viewDir = normalize(vViewPosition);
float grazing = 1.0 - abs(dot(normal,viewDir));
float lengthView = dot(reflect(-viewDir,normal), vLongAxis);
if (apexFinish == 1) {
  vec3 tint = mix(vec3(.02,.54,.82),vec3(.78,.04,.94),grazing);
  base = mix(base,tint,.87*grazing*grazing);
} else if (apexFinish == 2) {
  base = mix(base,vec3(.85,.9,.98),.72);
} else if (apexFinish == 3) {
  vec3 w = paintWeights(normalize(vChassisNormal));
  vec2 carbon = vec2(0.);
  if (w.x > 0.) carbon += w.x * carbonPlane(vChassisPos.yz);
  if (w.y > 0.) carbon += w.y * carbonPlane(vChassisPos.xz);
  if (w.z > 0.) carbon += w.z * carbonPlane(vChassisPos.xy);
  carbon = mix(carbon, vec2(.79,.375), smoothstep(.005,.016,aa));
  base = (vec3(.026,.029,.035)+base*.028) * carbon.x;
  roughnessFactor = carbon.y;
} else if (apexFinish == 4) {
  vec2 flake = sheet*340.;
  float seed = hashPaint(floor(flake));
  float sparkle = smoothstep(.78,1.,seed)*pow(max(0.,cos(seed*170.+lengthView*14.)),10.);
  sparkle *= 1.-smoothstep(.002,.008,aa);
  base *= .82 + .30*grazing;
  totalEmissiveRadiance += (base*1.55+vec3(.06))*sparkle*.62;
  roughnessFactor -= sparkle*.05;
} else if (apexFinish == 5) {
  vec3 w = paintWeights(normalize(vChassisNormal));
  // Keep derivatives outside any per-pixel branch. Cuts run along Z on
  // doors and roofs, and across X on the nose and tail.
  float grain = dot(w, vec3(brushedGrain(vChassisPos.yz),
                            brushedGrain(vChassisPos.xz),
                            brushedGrain(vChassisPos.yx)));
  float sheen = exp(-15.*lengthView*lengthView);
  base = mix(base,vec3(.46,.49,.54),.62)*(.855+.16*grain+.36*sheen);
  roughnessFactor = .37+.07*grain-.14*sheen;
}
float layer = 0., pin = 0.;
if (apexPattern == 1) {
  layer = paintBand(x-.16,.113,aa);
  pin = paintBand(x-.312,.012,aa);
} else if (apexPattern == 2) {
  layer = paintBand(p.x+.41,.146,aa);
  pin = paintBand(p.x+.60,.019,aa);
} else if (apexPattern == 3) {
  float belt = y-.49-.055*z;
  layer = max(paintEdge(belt,aa),paintEdge(1.08-y,aa));
  pin = paintBand(belt-.035,.012,aa);
} else if (apexPattern == 4) {
  layer = smoothstep(-2.25,1.95,z);
  pin = .36*exp(-z*z*2.8);
} else if (apexPattern == 5) {
  float chevron = fract((z-x*.94)*1.18+.15);
  layer = paintBand(chevron-.47,.16,aa);
  pin = paintBand(chevron-.21,.032,aa);
} else if (apexPattern == 6) {
  vec2 uv = mat2(4.,-2.,-1.6,3.)*sheet;
  float patchTint = hashPaint(floor(uv)+step(1.,dot(fract(uv),vec2(1.)))*9.);
  layer = floor(patchTint*4.)/3.;
  pin = step(.85,hashPaint(floor(uv*2.2)))*.72;
} else if (apexPattern == 7) {
  float slash = z - 1.15*y + .7*x;
  layer = max(paintBand(slash,.22,aa),paintBand(slash+.48,.1,aa));
  pin = max(paintBand(slash-.31,.035,aa),paintBand(y-.36-.09*z,.035,aa)*smoothstep(.38,.88,x));
} else if (apexPattern == 8) {
  float panel = max(x-.72+.045*abs(z),min(max(z+.69,.57-y),1.04-y));
  float coverage = paintEdge(panel,aa);
  vec2 weave = mat2(42.,42.,-42.,42.)*p.xz;
  vec2 tile = floor(weave);
  float strand = mix(weave.x,weave.y,mod(tile.x+tile.y,2.));
  float tow = cos(6.283*strand)*(1.-smoothstep(.003,.012,aa));
  base = mix(base,vec3(.034,.039,.047)*(1.+.47*tow),coverage);
  roughnessFactor = mix(roughnessFactor,.34+.06*tow,coverage);
  pin = paintBand(panel,.009,aa);
} else if (apexPattern == 9 && x>.68) {
  float belt = y-.41-z*.035;
  layer = paintBand(belt,.09,aa);
  pin = paintBand(belt-.125,.014,aa);
}
base = mix(mix(base,apexSecondary,layer),apexAccent,pin);
if (apexPattern == 9 && x>.68) {
  // Camera right is -Z on the +X door and +Z on the -X door.
  vec2 q = vec2(-sign(p.x)*(vChassisPos.z-apexDoor.x), y-apexDoor.y)/apexDoor.z;
  float edge = aa/apexDoor.z;
  float badge = paintEdge(length(q)-1.,edge);
  int digit = q.x<0. ? apexNumber/10 : apexNumber%10;
  vec2 glyph = vec2(q.x-sign(q.x)*.337,q.y)*2.14;
  float ink = max(raceDigit(glyph,digit,edge*2.14),paintBand(length(q)-.90,.022,edge));
  base = mix(base,mix(vec3(.97),vec3(.005,.008,.015),ink),badge);
  metalnessFactor = mix(metalnessFactor,.035,badge);
  roughnessFactor = mix(roughnessFactor,.48,badge);
  totalEmissiveRadiance *= 1.-badge;
}
diffuseColor.rgb = base;
`;

// r170 adds geometryRoughness and a PMREM floor to both lobes in
// lights_physical_fragment. Replace those results before light accumulation
// so paint gets one variance filter and flat panels keep their authored gloss.
const filteredPaint = /* glsl */ `
#include <lights_physical_fragment>
vec3 dndx = dFdx(nonPerturbedNormal);
vec3 dndy = dFdy(nonPerturbedNormal);
float variance = clamp(0.25 * (dot(dndx, dndx) + dot(dndy, dndy)), 0.0, 0.18);
material.roughness = min(1.0, sqrt(roughnessFactor * roughnessFactor + variance));
#ifdef USE_CLEARCOAT
  float clearcoatRoughnessFactor = clearcoatRoughness;
  #ifdef USE_CLEARCOAT_ROUGHNESSMAP
    clearcoatRoughnessFactor *= texture2D(clearcoatRoughnessMap, vClearcoatRoughnessMapUv).g;
  #endif
  material.clearcoatRoughness = min(1.0, sqrt(clearcoatRoughnessFactor * clearcoatRoughnessFactor + variance));
#endif
`;

function filterSpecular(fragment: string): string {
  return fragment
    .replace('#include <common>', '#include <common>\nuniform vec2 uPaintIBL;')
    .replace('#include <lights_physical_fragment>', filteredPaint)
    .replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>
      #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
        radiance *= uPaintIBL.x;
        #ifdef USE_CLEARCOAT
          clearcoatRadiance *= uPaintIBL.y;
          if (any(notEqual(uPaintIBL, vec2(1.0)))) {
            float cy = dot(clearcoatRadiance, vec3(0.2126, 0.7152, 0.0722));
            if (cy > 0.70) {
              float cd = cy - 0.70;
              clearcoatRadiance *= (0.70 + cd / (1.0 + 2.0 * cd)) / cy;
            }
          }
        #endif
      #endif`
    )
    // Hue-preserving highlight shoulder (>0.78 Y) prevents pearl-white & silver paint from clipping to
    // chalky flat white under midday sun or dusk rim while leaving dark/saturated paints 100% untouched.
    .replace(
      '#include <opaque_fragment>',
      `{
        float paintY = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
        if (paintY > 0.78) {
          float over = paintY - 0.78;
          float softY = 0.78 + over / (1.0 + over * 1.18);
          outgoingLight *= softY / paintY;
        }
        if (any(notEqual(uPaintIBL, vec2(1.0)))) {
          float y = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
          float p = max(max(outgoingLight.r, outgoingLight.g), outgoingLight.b) - y;
          if (p > 0.32) {
            float d = p - 0.32;
            outgoingLight = vec3(y) + (outgoingLight - vec3(y)) * ((0.32 + d / (1.0 + d / 0.16)) / p);
          }
        }
      }
      outgoingLight = min(outgoingLight, vec3(65000.0));
      #include <opaque_fragment>`
    );
}

export class ChassisPaint {
  private activeFinish: PaintFinish = 'stock';
  private trackGain?: PaintIblGain;
  private readonly paintIBL = { value: new THREE.Vector2(1, 1) };

  private refreshPaintIBL(): void {
    const u = this.paintIBL.value;
    const t = this.trackGain;
    if (!t) {
      u.set(1, 1);
      return;
    }
    const f = DAYLIGHT_PAINT_IBL[this.activeFinish] ?? DAYLIGHT_PAINT_IBL.stock;
    u.set(f[0] * t[0], f[1] * t[1]);
  }

  setTrackPaintProfile(theme: TrackTheme | null): void {
    this.trackGain = theme ? TRACK_PAINT_IBL[theme] : undefined;
    this.refreshPaintIBL();
  }

  getDaylightIBL(): readonly [number, number] {
    return [this.paintIBL.value.x, this.paintIBL.value.y];
  }

  installTrim(
    mat: THREE.MeshStandardMaterial,
    chassis: THREE.Group,
    lighting?: VehicleLightingUniforms,
    enableDynamicLighting = false
  ): void {
    this.installSurface(mat, chassis, true, lighting, enableDynamicLighting);
  }

  private readonly uniforms = {
    apexInverse: { value: new THREE.Matrix4() }, apexLength: { value: 1 },
    apexDoor: { value: new THREE.Vector3(-.13, .565, .235) },
    apexPattern: { value: 0 }, apexFinish: { value: 0 }, apexNumber: { value: 7 },
    apexSecondary: { value: new THREE.Color() }, apexAccent: { value: new THREE.Color() },
  };

  install(
    mat: THREE.MeshStandardMaterial,
    chassis: THREE.Group,
    carId: string,
    lighting?: VehicleLightingUniforms,
    enableDynamicLighting = false
  ): void {
    const u = this.uniforms;
    if (carId === 'phantom-x') u.apexDoor.value.set(-.16,.51,.195);
    if (carId === 'drift-k') u.apexDoor.value.set(-.23,.63,.245);
    if (carId === 'eclipse-evo') u.apexDoor.value.set(-.34,.62,.205);
    this.installSurface(mat, chassis, false, lighting, enableDynamicLighting);
  }

  private installSurface(
    mat: THREE.MeshStandardMaterial, chassis: THREE.Group, trim: boolean,
    lighting: VehicleLightingUniforms | undefined, enableDynamicLighting: boolean
  ): void {
    // One program per lighting path. Trim shares the finish but never the door graphics.
    const u = trim ? { ...this.uniforms, apexPattern: { value: 0 } } : this.uniforms;
    const useDyn = Boolean(enableDynamicLighting && lighting);
    // Batched body, preserved GLB nodes and wing parts have different local origins.
    mat.customProgramCacheKey = () => (useDyn ? 'neon-apex-chassis-paint-v5_vlight' : 'neon-apex-chassis-paint-v5');
    mat.onBeforeRender = () => { u.apexInverse.value.copy(chassis.matrixWorld).invert(); };
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, u);
      shader.uniforms.uPaintIBL = this.paintIBL;
      if (useDyn && lighting) Object.assign(shader.uniforms, lighting);
      shader.vertexShader = `uniform mat4 apexInverse;
        varying vec3 vChassisPos; varying vec3 vChassisNormal; varying vec3 vLongAxis;
        ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vChassisPos = ((apexInverse * modelMatrix) * vec4(transformed,1.)).xyz;
          vChassisNormal = mat3(apexInverse * modelMatrix) * normal;
          vLongAxis = mat3(viewMatrix) * vec3(apexInverse[0].z,apexInverse[1].z,apexInverse[2].z);`);
      let frag = declarations + (useDyn ? VEHICLE_LIGHTING_DECLARATIONS_GLSL : '') +
        filterSpecular(shader.fragmentShader).replace('#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\n' + surface);
      if (useDyn && lighting) {
        frag = frag.replace('#include <lights_fragment_end>', buildVehicleLightingFragmentChunk(false));
      }
      shader.fragmentShader = frag;
    };
  }

  normalizeLength(length: number): void {
    this.uniforms.apexLength.value = 4.8 / length;
  }

  setLivery(pattern: LiveryPatternId, secondary: number, accent: number, raceNumber: number): void {
    const u = this.uniforms;
    u.apexPattern.value = patternIds[pattern] ?? 0;
    u.apexNumber.value = Number.isInteger(raceNumber) && raceNumber >= 0 && raceNumber <= 99 ? raceNumber : 7;
    u.apexSecondary.value.setHex(secondary);
    u.apexAccent.value.setHex(accent);
  }

  setFinish(finish: PaintFinish, mat: THREE.MeshStandardMaterial, trim: boolean): void {
    const [effect, metalness, roughness, env, coat, coatRough] = finishes[finish] ?? finishes.stock;
    this.activeFinish = finish;
    this.uniforms.apexFinish.value = effect;
    mat.metalness = metalness - (trim && effect < 2 ? .06 : 0);
    mat.roughness = roughness + (trim && effect < 2 ? .04 : 0);
    mat.envMapIntensity = trim && finish === 'stock' ? 1.6 : env;
    if (mat instanceof THREE.MeshPhysicalMaterial) {
      // Crossing zero changes USE_CLEARCOAT in Three. Keep the feature compiled even on matte.
      mat.clearcoat = Math.max(.00001, trim && finish === 'stock' ? .9 : coat);
      mat.clearcoatRoughness = trim && finish === 'stock' ? .08 : coatRough;
    }
    this.refreshPaintIBL();
  }
}

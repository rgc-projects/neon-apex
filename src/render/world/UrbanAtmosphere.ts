import { PHOTOMETRY_GLSL, limitLuminanceRgb, rec709Luminance } from '../lighting/PhotometryShader';
import { PHOTOMETRY_REGIMES } from '../lighting/PhotometrySpec';

/**
 * Shared metropolitan night sky glow & horizon radiance GLSL module.
 * Consumed identically by:
 *   1. Urban sky dome (SceneryBuilder.ts)
 *   2. Marina / Bayshore water reflection & horizon convergence (WaterMaterial.ts)
 *
 * Ensures distant open-water horizon and sky dome converge smoothly (< 1.25:1)
 * while adding warm-neutral urban light pollution over dense city sectors and
 * a cooler, clearer sky above open bay water.
 */
export const URBAN_ATMOSPHERE_FUNCTIONS_GLSL = /* glsl */ `
vec3 urbanPollutionDome(vec3 dir) {
  float az = atan(dir.z, dir.x);
  // Warm light-pollution dome concentrates over western/northern metropolitan core;
  // eastern Tokyo Bay (+X) stays cooler and clearer over open water.
  float cityWeight = 0.50 + 0.34 * cos(az - 2.85) + 0.12 * cos(2.0 * az + 0.35);
  float elev = max(dir.y, 0.0);
  float dome = exp(-elev / 0.12) * smoothstep(-0.08, 0.015, dir.y);
  vec3 warmHaze = vec3(0.030, 0.020, 0.013) * cityWeight;
  vec3 bayHaze = vec3(0.006, 0.013, 0.026) * (1.0 - 0.35 * cityWeight);
  return limitLuminance((warmHaze + bayHaze) * dome, 0.022, 0.035);
}

vec3 urbanSkyWithAtmosphere(vec3 sky, vec3 dir, float v) {
  float altitude = smoothstep(0.50, 0.64, v);
  vec3 limit = vec3(0.034, 0.070, 0.165);
  vec3 graded = sky * mix(vec3(0.055, 0.095, 0.22), vec3(0.92), altitude);
  vec3 base = mix(graded * limit / (graded + limit), graded, smoothstep(0.61, 0.73, v))
    + vec3(0.008, 0.015, 0.038) * (1.0 - altitude);
  return base + urbanPollutionDome(dir);
}
`;

export const URBAN_ATMOSPHERE_GLSL = `${PHOTOMETRY_GLSL}\n${URBAN_ATMOSPHERE_FUNCTIONS_GLSL}`;

/** CPU mirror of urbanPollutionDome() for photometric & horizon-continuity unit verification. */
export function evaluateUrbanPollutionDomeRgb(dx: number, dy: number, dz: number): [number, number, number] {
  const len = Math.hypot(dx, dy, dz) || 1;
  const x = dx / len;
  const y = dy / len;
  const z = dz / len;
  const az = Math.atan2(z, x);
  const cityWeight = 0.5 + 0.34 * Math.cos(az - 2.85) + 0.12 * Math.cos(2 * az + 0.35);
  const elev = Math.max(y, 0);
  const t = Math.max(0, Math.min(1, (y - -0.08) / (0.015 - -0.08)));
  const smooth = t * t * (3 - 2 * t);
  const dome = Math.exp(-elev / 0.12) * smooth;
  const r = (0.03 * cityWeight + 0.006 * (1 - 0.35 * cityWeight)) * dome;
  const g = (0.02 * cityWeight + 0.013 * (1 - 0.35 * cityWeight)) * dome;
  const b = (0.013 * cityWeight + 0.026 * (1 - 0.35 * cityWeight)) * dome;
  return limitLuminanceRgb(r, g, b, 0.022, PHOTOMETRY_REGIMES.URBAN_NIGHT_AND_TUNNEL.pollutionDomeMaxY);
}

/** CPU mirror of urbanSkyWithAtmosphere() for verifying horizon-to-zenith & sky-to-water ratios. */
export function evaluateUrbanSkyAtmosphereY(
  skyRgb: readonly [number, number, number],
  dir: readonly [number, number, number],
  v: number
): number {
  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const alt = smoothstep(0.5, 0.64, v);
  const blend = smoothstep(0.61, 0.73, v);
  const limit = [0.034, 0.07, 0.165];
  const mult = [0.055 + (0.92 - 0.055) * alt, 0.095 + (0.92 - 0.095) * alt, 0.22 + (0.92 - 0.22) * alt];
  const floorAdd = [0.008, 0.015, 0.038];
  const dome = evaluateUrbanPollutionDomeRgb(dir[0], dir[1], dir[2]);
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const g = skyRgb[c] * mult[c];
    const comp = (g * limit[c]) / (g + limit[c] + 1e-6);
    out[c] = comp * (1 - blend) + g * blend + floorAdd[c] * (1 - alt) + dome[c];
  }
  return rec709Luminance(out[0], out[1], out[2]);
}

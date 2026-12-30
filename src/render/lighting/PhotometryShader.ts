import * as THREE from 'three';

/**
 * Shared Rec.709 relative luminance and hue-preserving soft luminance limiter.
 * GLSL ES 1.00 / WebGL 1 compatible (safe on Chrome 70 Android System WebView).
 */
export const PHOTOMETRY_GLSL = /* glsl */ `
float luma709(vec3 rgb) {
  return dot(rgb, vec3(0.2126, 0.7152, 0.0722));
}

vec3 limitLuminance(vec3 rgb, float knee, float ceiling) {
  float y = luma709(rgb);
  float x = max(y - knee, 0.0);
  float span = max(ceiling - knee, 0.0001);
  float target = min(y, knee) + span * x / (span + x);
  return rgb * (target / max(y, 0.00001));
}
`;

export function rec709Luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function colorLuminance(color: THREE.Color): number {
  return rec709Luminance(color.r, color.g, color.b);
}

/** CPU mirror of GLSL limitLuminance() for photometric verification & calibration. */
export function limitLuminanceRgb(
  r: number,
  g: number,
  b: number,
  knee: number,
  ceiling: number
): [number, number, number] {
  const y = rec709Luminance(r, g, b);
  const x = Math.max(y - knee, 0);
  const span = Math.max(ceiling - knee, 0.0001);
  const target = Math.min(y, knee) + (span * x) / (span + x);
  const scale = target / Math.max(y, 0.00001);
  return [r * scale, g * scale, b * scale];
}

/** Scale a linear Three.js Color so its Rec.709 relative luminance equals targetY. */
export function scaleColorToLuminance(hex: number, targetY: number): THREE.Color {
  const c = new THREE.Color(hex);
  const y = colorLuminance(c);
  if (y > 1e-6) {
    c.multiplyScalar(targetY / y);
  }
  return c;
}

/** C2-continuous quintic smoothstep S(t) = 6t^5 - 15t^4 + 10t^3. */
export function quinticSmoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Smooth interpolation in logarithmic luminance space using quintic smoothstep. */
export function logLuminanceMix(yA: number, yB: number, t: number): number {
  const s = quinticSmoothstep(0, 1, t);
  const a = Math.max(yA, 1e-5);
  const b = Math.max(yB, 1e-5);
  return Math.exp(Math.log(a) * (1 - s) + Math.log(b) * s);
}

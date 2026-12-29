import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const MIP_COUNT = 5;
const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Comparisons reject NaN and negative values without GLSL ES 3 builtins.
const sanitize = /* glsl */ `
float sanitize(float v, float ceiling) { return v > 0.0 ? min(v, ceiling) : 0.0; }
vec3 sanitize(vec3 c, float ceiling) {
  return vec3(sanitize(c.r, ceiling), sanitize(c.g, ceiling), sanitize(c.b, ceiling));
}
`;

const downsample = /* glsl */ `
varying vec2 vUv;
uniform sampler2D source;
uniform vec2 texel;
#ifdef PREFILTER
  uniform float threshold, knee;

  ${sanitize}

  // Accumulate both radiance and weight so broad bright regions retain their energy.
  vec4 karis(vec3 c) {
    return vec4(c, 1.0) / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)));
  }
#endif

vec3 tap(float x, float y) {
  vec3 c = texture2D(source, vUv + vec2(x, y) * texel).rgb;
  #ifdef PREFILTER
    return sanitize(c, 16.0);
  #else
    return c;
  #endif
}

void main() {
  // Jimenez 13-tap footprint. Four overlapping boxes share the outer 3x3
  // samples and the four inner samples form the half-weight center box.
  vec3 a = tap(-2., 2.), b = tap(0., 2.), c = tap(2., 2.);
  vec3 d = tap(-2., 0.), e = tap(0., 0.), f = tap(2., 0.);
  vec3 g = tap(-2.,-2.), h = tap(0.,-2.), i = tap(2.,-2.);
  vec3 innerBox = (tap(-1., 1.) + tap(1., 1.) + tap(-1.,-1.) + tap(1.,-1.)) * 0.25;

  #ifdef PREFILTER
    vec4 sum = karis(innerBox) * 4.0
      + karis((a + b + d + e) * 0.25) + karis((b + c + e + f) * 0.25)
      + karis((d + e + g + h) * 0.25) + karis((e + f + h + i) * 0.25);
    vec3 color = sum.rgb / sum.a;
    float peak = max(color.r, max(color.g, color.b));
    float soft = clamp(peak - threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / max(4.0 * knee, 0.00001);
    color *= max(soft, peak - threshold) / max(peak, 0.00001);
  #else
    vec3 color = innerBox * 0.5 + e * 0.125
      + (b + d + f + h) * 0.0625 + (a + c + g + i) * 0.03125;
  #endif
  gl_FragColor = vec4(color, 1.0);
}
`;

const upsample = /* glsl */ `
varying vec2 vUv;
uniform sampler2D source;
uniform vec2 texel;
#ifdef COMPOSITE
  uniform sampler2D sceneColor;
  uniform float gain;
  ${sanitize}
#endif

void main() {
  vec2 x = vec2(texel.x, 0.0), y = vec2(0.0, texel.y);
  vec3 glow = texture2D(source, vUv).rgb * 4.0
    + (texture2D(source, vUv + x).rgb + texture2D(source, vUv - x).rgb
     + texture2D(source, vUv + y).rgb + texture2D(source, vUv - y).rgb) * 2.0
    + texture2D(source, vUv + x + y).rgb + texture2D(source, vUv + x - y).rgb
    + texture2D(source, vUv - x + y).rgb + texture2D(source, vUv - x - y).rgb;
  glow *= 0.0625;
  #ifdef COMPOSITE
    vec4 scene = texture2D(sceneColor, vUv);
    // Keep the original HDR range independent of the bloom-only firefly cap.
    gl_FragColor = vec4(sanitize(scene.rgb + glow * gain, 65504.0), scene.a);
  #else
    gl_FragColor = vec4(glow, 0.0);
  #endif
}
`;

function filter(fragmentShader: string, defines: Record<string, number>, additive = false) {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, defines,
    uniforms: {
      source: { value: null }, texel: { value: new THREE.Vector2() },
      threshold: { value: 0 }, knee: { value: 0 }, gain: { value: 0 }, sceneColor: { value: null },
    },
    depthTest: false, depthWrite: false, toneMapped: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NoBlending,
    transparent: additive, premultipliedAlpha: additive,
  });
}

/** Linear HDR bloom. OutputPass applies exposure and tone mapping after composition. */
export class MipmapBloomPass extends Pass {
  resolutionScale = 1;
  threshold = 1;
  knee = 0.5;
  strength = 0;
  radius = 0.34;

  private readonly mips = Array.from({ length: MIP_COUNT }, (_, i) => {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false, generateMipmaps: false,
    });
    target.texture.name = 'Bloom.' + i;
    return target;
  });
  private readonly prefilter = filter(downsample, { PREFILTER: 1 });
  private readonly down = filter(downsample, {});
  private readonly up = filter(upsample, {}, true);
  private readonly composite = filter(upsample, { COMPOSITE: 1 });
  private readonly quad = new FullScreenQuad(this.prefilter);

  override setSize(width: number, height: number): void {
    width = Math.floor(width * this.resolutionScale);
    height = Math.floor(height * this.resolutionScale);
    for (const mip of this.mips) {
      width = Math.max(1, Math.ceil(width / 2));
      height = Math.max(1, Math.ceil(height / 2));
      mip.setSize(width, height);
    }
  }

  private draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial,
    source: THREE.WebGLRenderTarget, target: THREE.WebGLRenderTarget | null, spacing = 1): void {
    material.uniforms.source.value = source.texture;
    material.uniforms.texel.value.set(spacing / source.width, spacing / source.height);
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      this.prefilter.uniforms.threshold.value = this.threshold;
      this.prefilter.uniforms.knee.value = this.knee;
      this.draw(renderer, this.prefilter, read, this.mips[0], 1 / this.resolutionScale);
      for (let i = 1; i < MIP_COUNT; ++i) {
        this.draw(renderer, this.down, this.mips[i - 1], this.mips[i]);
      }

      // Sample spacing in source texels keeps the footprint isotropic at any aspect ratio.
      const spacing = 0.5 + 1.5 * this.radius;
      for (let i = MIP_COUNT - 1; i > 0; --i) {
        this.draw(renderer, this.up, this.mips[i], this.mips[i - 1], spacing);
      }
      this.composite.uniforms.sceneColor.value = read.texture;
      // Match the previous five bloom weights (1 + .8 + .6 + .4 + .2).
      this.composite.uniforms.gain.value = this.strength * 3 / MIP_COUNT;
      this.draw(renderer, this.composite, this.mips[0], this.renderToScreen ? null : write, spacing);
    } finally {
      renderer.autoClear = autoClear;
    }
  }

  override dispose(): void {
    for (const mip of this.mips) mip.dispose();
    this.prefilter.dispose();
    this.down.dispose();
    this.up.dispose();
    this.composite.dispose();
    this.quad.dispose();
  }
}

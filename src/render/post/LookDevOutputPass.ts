import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  CineonToneMapping,
  ColorManagement,
  LinearToneMapping,
  NeutralToneMapping,
  RawShaderMaterial,
  ReinhardToneMapping,
  SRGBTransfer,
  UniformsUtils,
  Vector2,
  Vector3,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { LookProfile } from '../lighting/PhotometryResolver';

const LookDevOutputShader = {
  name: 'LookDevOutputShader',
  uniforms: {
    tDiffuse: { value: null as Texture | null },
    toneMappingExposure: { value: 1 },
    // x = endpoint-locked S-curve contrast, y = highlight- & white-protected smart vibrance
    uLookParams: { value: new Vector2(0, 0) },
    // Subtle deep-shadow chroma purity tint (neutral vec3(1.0) in showroom/daylight)
    uLookShadowTint: { value: new Vector3(1, 1, 1) },
  },
  vertexShader: /* glsl */ `
    precision highp float;
    uniform mat4 modelViewMatrix;
    uniform mat4 projectionMatrix;
    attribute vec3 position;
    attribute vec2 uv;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform vec2 uLookParams;
    uniform vec3 uLookShadowTint;

    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>

    varying vec2 vUv;

    void main() {
      gl_FragColor = texture2D( tDiffuse, vUv );

      #ifdef LINEAR_TONE_MAPPING
        gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );
      #elif defined( REINHARD_TONE_MAPPING )
        gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );
      #elif defined( CINEON_TONE_MAPPING )
        gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );
      #elif defined( ACES_FILMIC_TONE_MAPPING )
        gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );
      #elif defined( AGX_TONE_MAPPING )
        gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );
      #elif defined( NEUTRAL_TONE_MAPPING )
        gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );
      #endif

      // Fused zero-RT filmic look-dev color grading (GLSL ES 1.00 / Chrome 70 safe)
      if ( uLookParams.x > 0.0001 || uLookParams.y > 0.0001 ) {
        vec3 ld = clamp( gl_FragColor.rgb, 0.0, 1.0 );
        float ldY = dot( ld, vec3( 0.2126, 0.7152, 0.0722 ) );
        // 1. Endpoint-locked luminance S-curve: deepens blacks & clarifies midtones without clipping whites
        float Y2 = clamp( ldY + uLookParams.x * ldY * ( 1.0 - ldY ) * ( 2.0 * ldY - 1.0 ), 0.0, 1.0 );
        ld *= Y2 / max( ldY, 1e-5 );
        // 2. Highlight- & white-protected smart Vibrance (boosts clean skies/foliage/paint, shields white cars & hot neons)
        float maxC = max( ld.r, max( ld.g, ld.b ) );
        float minC = min( ld.r, min( ld.g, ld.b ) );
        float sat = ( maxC - minC ) / max( maxC, 1e-4 );
        float midMask = smoothstep( 0.018, 0.16, Y2 ) * ( 1.0 - smoothstep( 0.66, 0.92, Y2 ) );
        float whiteGuard = smoothstep( 0.04, 0.16, sat );
        float vibGain = uLookParams.y * midMask * whiteGuard * ( 1.0 - sat * 0.80 );
        ld = clamp( mix( vec3( Y2 ), ld, 1.0 + vibGain ), 0.0, 1.0 );
        // 3. Subtle cool-shadow purity in deep darks
        float shadowMask = ( 1.0 - smoothstep( 0.02, 0.22, Y2 ) ) * smoothstep( 0.002, 0.015, Y2 );
        ld = clamp( ld * mix( vec3( 1.0 ), uLookShadowTint, shadowMask ), 0.0, 1.0 );
        gl_FragColor.rgb = ld;
      }

      #ifdef SRGB_TRANSFER
        gl_FragColor = sRGBTransferOETF( gl_FragColor );
      #endif
    }`,
};

/**
 * Drop-in replacement for Three.js `OutputPass` with fused filmic Look-Dev grading
 * (endpoint-locked S-curve contrast + highlight/white-protected Vibrance + shadow chroma purity).
 * Zero extra render targets, zero extra passes, zero extra texture fetches.
 */
export class LookDevOutputPass extends Pass {
  private readonly uniforms: typeof LookDevOutputShader.uniforms;
  private readonly material: RawShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private _outputColorSpace: string | null = null;
  private _toneMapping: number | null = null;

  constructor() {
    super();
    this.uniforms = UniformsUtils.clone(LookDevOutputShader.uniforms);
    this.material = new RawShaderMaterial({
      name: LookDevOutputShader.name,
      uniforms: this.uniforms,
      vertexShader: LookDevOutputShader.vertexShader,
      fragmentShader: LookDevOutputShader.fragmentShader,
    });
    this.fsQuad = new FullScreenQuad(this.material);
  }

  public setLookProfile(profile: LookProfile): void {
    this.uniforms.uLookParams.value.set(profile.contrast, profile.vibrance);
    this.uniforms.uLookShadowTint.value.set(profile.shadowTint[0], profile.shadowTint[1], profile.shadowTint[2]);
  }

  public override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget
  ): void {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.toneMappingExposure.value = renderer.toneMappingExposure;

    if (this._outputColorSpace !== renderer.outputColorSpace || this._toneMapping !== renderer.toneMapping) {
      this._outputColorSpace = renderer.outputColorSpace;
      this._toneMapping = renderer.toneMapping;

      this.material.defines = {};
      if (ColorManagement.getTransfer(this._outputColorSpace as never) === SRGBTransfer) {
        this.material.defines.SRGB_TRANSFER = '';
      }
      if (this._toneMapping === LinearToneMapping) this.material.defines.LINEAR_TONE_MAPPING = '';
      else if (this._toneMapping === ReinhardToneMapping) this.material.defines.REINHARD_TONE_MAPPING = '';
      else if (this._toneMapping === CineonToneMapping) this.material.defines.CINEON_TONE_MAPPING = '';
      else if (this._toneMapping === ACESFilmicToneMapping) this.material.defines.ACES_FILMIC_TONE_MAPPING = '';
      else if (this._toneMapping === AgXToneMapping) this.material.defines.AGX_TONE_MAPPING = '';
      else if (this._toneMapping === NeutralToneMapping) this.material.defines.NEUTRAL_TONE_MAPPING = '';

      this.material.needsUpdate = true;
    }

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.fsQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) {
        renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
      }
      this.fsQuad.render(renderer);
    }
  }

  public override dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}

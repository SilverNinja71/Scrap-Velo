import { HalfFloatType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { cappedPixelRatio } from './scene';

/**
 * Selective bloom by luminance: the scene renders to a half-float, 4× MSAA target in linear HDR,
 * the bloom pass picks out only pixels brighter than 1.0 (visors, thruster cores, reactor cores,
 * sparks: the colours materials.ts pushes past GLOW), and OutputPass applies ACES tone mapping and
 * sRGB once at the end. Lit hull paint stays under the threshold, so white and blue armour never
 * washes out (spec: "No Over-Bloomed Neon-on-Grey").
 */
export const BLOOM = { threshold: 1.0, strength: 0.55, radius: 0.35 };

export class PostFx {
  enabled = true;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;

  constructor(
    private readonly renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
  ) {
    const size = renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new Vector2(window.innerWidth, window.innerHeight), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  /** Matches the renderer's size and capped pixel ratio; call after fitRenderer. */
  resize(): void {
    this.composer.setPixelRatio(cappedPixelRatio());
    this.composer.setSize(window.innerWidth, window.innerHeight);
  }

  render(scene: Scene, camera: Camera, dt: number): void {
    if (this.enabled) this.composer.render(dt);
    else this.renderer.render(scene, camera);
  }
}

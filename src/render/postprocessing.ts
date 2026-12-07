import { HalfFloatType, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Selective bloom by luminance (visual-direction spec: threshold 1.0). The scene renders into a
 * half-float, 4× MSAA target in linear HDR (the renderer's own antialias does not reach an offscreen
 * target), the bloom pass picks out only pixels brighter than 1.0, and OutputPass applies ACES tone
 * mapping and sRGB once at the end. Lit armour is soft-capped just under 1.0 (materials.ts), so only
 * GLOW colours bloom: visors, thruster cores, reactor rings, sparks. Toggle with `setBloom(false)`
 * on low-end laptops. Zero per-frame allocations.
 */
export const BLOOM = { threshold: 1.0, strength: 0.55, radius: 0.35 };

export class PostPipeline {
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private enabled = true;
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: PerspectiveCamera,
  ) {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const size = renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloomPass = new UnrealBloomPass(new Vector2(w, h), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.syncSize();
  }

  get bloomEnabled(): boolean {
    return this.enabled;
  }

  setBloom(on: boolean): void {
    this.enabled = on;
  }

  /** Matches the renderer's size and (capped) pixel ratio; cheap when nothing changed. */
  syncSize(): void {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const dpr = this.renderer.getPixelRatio();
    if (w === this.lastW && h === this.lastH && dpr === this.lastDpr) return;
    this.lastW = w;
    this.lastH = h;
    this.lastDpr = dpr;
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
  }

  render(): void {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.syncSize();
    this.composer.render();
  }

  dispose(): void {
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}

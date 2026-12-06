import { Vector2, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Selective emissive bloom pipeline (three.js r187):
 * RenderPass -> UnrealBloomPass (high threshold so matte hulls never wash out) -> OutputPass (ACES + sRGB).
 * Zero per-frame allocations; toggleable for low-end laptops via `setBloom(false)`.
 */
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
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    // Threshold 1.35 keeps matte stark-white hull plates razor-crisp while glowing only HDR emissives (visors, nozzles, rails, cores, sparks).
    this.bloomPass = new UnrealBloomPass(new Vector2(w, h), 0.34, 0.28, 1.35);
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
    this.bloomPass.setSize(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)));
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

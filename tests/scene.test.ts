import { PerspectiveCamera } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScene, fitRenderer, MAX_PIXEL_RATIO, refitIfPixelRatioChanged } from '../src/render/scene';
import { FakeElement, installFakeDom } from './fakeDom';

/** WebGLRenderer's sizing as in three 0.187: buffer = floor(CSS size × ratio), and setPixelRatio re-runs setSize. */
const gl = vi.hoisted(() => {
  class FakeRenderer {
    domElement = document.createElement('canvas') as unknown as { width: number; height: number };
    shadowMap = { enabled: false, type: 0 };
    outputColorSpace = '';
    toneMapping = 0;
    toneMappingExposure = 1;
    /** Every setSize reassigns canvas.width/height, which reallocates and clears the drawing buffer. */
    bufferWrites = 0;
    private ratio = 1;
    private w = 0;
    private h = 0;
    getPixelRatio() {
      return this.ratio;
    }
    setPixelRatio(r: number) {
      this.ratio = r;
      this.setSize(this.w, this.h, false);
    }
    setSize(w: number, h: number, _updateStyle = true) {
      this.w = w;
      this.h = h;
      this.domElement.width = Math.floor(w * this.ratio);
      this.domElement.height = Math.floor(h * this.ratio);
      this.bufferWrites++;
    }
  }
  return { FakeRenderer };
});
vi.mock('three', async (importOriginal) => ({ ...(await importOriginal<typeof import('three')>()), WebGLRenderer: gl.FakeRenderer }));

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The client at startup, plus the two hooks main.ts runs: on 'resize' and once per frame. */
function start(dpr: number, w = 1280, h = 720) {
  const dom = installFakeDom(w, h);
  dom.window.devicePixelRatio = dpr;
  const app = dom.document.body.appendChild(new FakeElement('div'));
  const { renderer } = createScene(app as unknown as HTMLElement);
  const camera = new PerspectiveCamera(75, w / h);
  const fake = renderer as unknown as InstanceType<typeof gl.FakeRenderer>;
  const buffer = () => [fake.domElement.width, fake.domElement.height];
  const onResize = () => fitRenderer(renderer, camera);
  const onFrame = () => refitIfPixelRatioChanged(renderer, camera);
  /** Browser zoom: CSS size and DPR change together and 'resize' fires. */
  const zoom = (z: number) => {
    dom.window.devicePixelRatio = dpr * z;
    dom.window.innerWidth = Math.round(w / z);
    dom.window.innerHeight = Math.round(h / z);
    onResize();
  };
  return { dom, renderer, fake, camera, buffer, onResize, onFrame, zoom };
}

describe('render resolution (dpr-not-refreshed-on-resize)', () => {
  it('control: startup renders at the device pixel ratio, capped at 1.75', () => {
    expect(MAX_PIXEL_RATIO).toBe(1.75);
    expect(start(1).buffer()).toEqual([1280, 720]);
    expect(start(1.5).buffer()).toEqual([1920, 1080]);
    expect(start(3).buffer()).toEqual([2240, 1260]);
  });

  it('zooming out keeps the buffer at the physical pixels instead of growing it', () => {
    const c = start(1);
    c.zoom(0.5); // 50%: 2560×1440 CSS px on a 1280×720 window
    expect(c.renderer.getPixelRatio()).toBe(0.5); // no clamp to 1: the physical pixels are what count
    expect(c.buffer()).toEqual([1280, 720]);
    c.zoom(0.8);
    expect(c.buffer()).toEqual([1280, 720]);
    expect(c.camera.aspect).toBeCloseTo(1280 / 720, 2);
  });

  it('zooming in keeps the image sharp', () => {
    const c = start(1);
    c.zoom(1.25);
    expect(c.buffer()).toEqual([1280, 720]);
  });

  it('a move to a screen with another pixel density (no resize event) is picked up on the next frame', () => {
    const c = start(1);
    c.dom.window.devicePixelRatio = 2; // onto a Retina screen
    expect(c.onFrame()).toBe(true);
    expect(c.buffer()).toEqual([2240, 1260]);
    c.dom.window.devicePixelRatio = 1; // and back
    c.onFrame();
    expect(c.buffer()).toEqual([1280, 720]);
  });

  it('steady frames leave the drawing buffer alone (no per-frame reallocation)', () => {
    const c = start(3);
    const writes = c.fake.bufferWrites;
    for (let i = 0; i < 600; i++) expect(c.onFrame()).toBe(false);
    expect(c.fake.bufferWrites).toBe(writes);
    // Above the cap a DPR wobble changes nothing either.
    c.dom.window.devicePixelRatio = 2;
    expect(c.onFrame()).toBe(false);
    expect(c.fake.bufferWrites).toBe(writes);
  });
});

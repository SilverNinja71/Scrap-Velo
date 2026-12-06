import {
  ACESFilmicToneMapping,
  BackSide,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type PerspectiveCamera,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** Render resolution cap: past this many device pixels per CSS pixel the fill cost is not worth it. */
export const MAX_PIXEL_RATIO = 1.75;

/**
 * The pixel ratio to render at. No lower clamp: zoomed out to 50% on a DPR 1
 * screen it is 0.5, which keeps the buffer at the physical pixel count.
 */
export function cappedPixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
}

/**
 * Sizes the drawing buffer to the window at the capped pixel ratio, and the
 * camera to its aspect. Ratio first: setSize sizes the buffer with it.
 */
export function fitRenderer(renderer: WebGLRenderer, camera?: PerspectiveCamera): void {
  renderer.setPixelRatio(cappedPixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (camera) {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }
}

/**
 * Once per frame: moving the window to a screen with another pixel density
 * fires no 'resize'. A single compare; the buffer is only touched when the
 * ratio changed.
 */
export function refitIfPixelRatioChanged(renderer: WebGLRenderer, camera: PerspectiveCamera): boolean {
  if (renderer.getPixelRatio() === cappedPixelRatio()) return false;
  fitRenderer(renderer, camera);
  return true;
}

/**
 * Renderer, offline PMREM IBL environment, directional key/rim lights, and
 * stylized orbital horizon skybox (zero external texture downloads).
 */
export function createScene(canvasParent: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  fitRenderer(renderer);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  canvasParent.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.fog = new FogExp2(new Color(0x2d384b), 0.0028);

  // Offline image-based lighting (IBL) so metallic coils, steel decks, and matte armor catch clean rim highlights.
  // Guarded so headless unit tests with a mocked FakeRenderer skip GPU PMREM compilation cleanly.
  if (typeof (renderer as unknown as { getContext?: unknown }).getContext === 'function') {
    try {
      const pmrem = new PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      const envRT = pmrem.fromScene(room, 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.58;
      room.dispose();
      pmrem.dispose();
    } catch {
      // Fallback gracefully when running without a live WebGL context.
    }
  }

  const sunDir = new Vector3(60, 90, 40).normalize();
  const sky = new Mesh(
    new SphereGeometry(640, 40, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new Color(0x131d33) },
        mid: { value: new Color(0x283a58) },
        horizon: { value: new Color(0xdca06d) },
        abyss: { value: new Color(0x0b0f17) },
        sunDir: { value: sunDir },
        sunCol: { value: new Color(0xffe1b8) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 horizon;
        uniform vec3 abyss;
        uniform vec3 sunDir;
        uniform vec3 sunCol;
        varying vec3 vDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c;
          if (h > 0.0) {
            vec3 low = mix(horizon, mid, pow(h, 0.42));
            c = mix(low, top, smoothstep(0.18, 0.85, h));
          } else {
            c = mix(horizon * 0.72, abyss, pow(-h, 0.38));
          }

          // Atmospheric orbital horizon band & subtle planetary curvature rim.
          float band = exp(-abs(h - 0.015) * 18.0);
          c += vec3(0.18, 0.11, 0.07) * band;

          // Directional sun halo & crisp solar core.
          float sDot = max(dot(d, normalize(sunDir)), 0.0);
          c += sunCol * (pow(sDot, 10.0) * 0.28 + pow(sDot, 220.0) * 1.1);

          // Crisp pin-point starfield in upper orbital zenith (radial dot per cell, never blocky squares).
          if (h > 0.14) {
            vec2 g = (d.xz / (h + 0.38)) * 220.0;
            vec2 cell = floor(g);
            vec2 f = fract(g) - 0.5;
            float n = hash21(cell);
            float dotMask = smoothstep(0.26, 0.05, length(f));
            float star = step(0.992, n) * dotMask * smoothstep(0.14, 0.45, h) * (0.45 + 0.55 * fract(n * 73.1));
            c += vec3(0.82, 0.9, 1.0) * star;
          }

          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  scene.add(new HemisphereLight(0xcbe0ff, 0x433b35, 1.65));
  // Cool rim fill from the opposite side keeps silhouettes crisp against industrial steel at 100 mph.
  const fill = new DirectionalLight(0x88b4ff, 1.15);
  fill.position.set(-55, 42, -65);
  scene.add(fill);
  const sun = new DirectionalLight(0xffe0bc, 2.9);
  sun.position.set(60, 90, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -70;
  sc.right = 70;
  sc.top = 70;
  sc.bottom = -70;
  sc.near = 10;
  sc.far = 260;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  return { renderer, scene, sun, sky };
}

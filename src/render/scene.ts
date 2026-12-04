import {
  ACESFilmicToneMapping,
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
  type PerspectiveCamera,
} from 'three';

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

/** Renderer, lights and a cheap gradient sky (no textures to download). */
export function createScene(canvasParent: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  fitRenderer(renderer);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  canvasParent.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.fog = new Fog(new Color(0x9aa6b8), 90, 320);

  const sky = new Mesh(
    new SphereGeometry(600, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new Color(0x2c3a58) },
        horizon: { value: new Color(0xd9b48c) },
        abyss: { value: new Color(0x141821) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 horizon; uniform vec3 abyss;
        varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, abyss, pow(-h, 0.45));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  scene.add(new HemisphereLight(0xd4e0ff, 0x6b5a48, 2.2));
  // Cool fill from the opposite side keeps silhouettes readable in shadow.
  const fill = new DirectionalLight(0x9db8ff, 0.9);
  fill.position.set(-50, 40, -60);
  scene.add(fill);
  const sun = new DirectionalLight(0xffe0bc, 3.0);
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

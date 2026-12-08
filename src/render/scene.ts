import {
  ACESFilmicToneMapping,
  BackSide,
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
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

/** Spec sky: slate-navy zenith, cool haze at the horizon; the fog shares the horizon colour. */
export const SKY_ZENITH = 0x0f172a;
export const SKY_HORIZON = 0x2a3b4e;
export const FOG_COLOR = 0x1e293b;
/** FogExp2 density: about 96 % clear across the 50 m arena, about 15 % left of a 420 m megastructure. */
export const FOG_DENSITY = 0.0032;

/**
 * Renderer, lights and the orbital sky dome (no textures to download). The sky has no hard horizon:
 * above it the haze rises smoothly into the zenith, below it the same haze sinks into the fog colour,
 * so geometry fading into FogExp2 meets the sky without a seam.
 */
export function createScene(canvasParent: HTMLElement) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  fitRenderer(renderer);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  canvasParent.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.fog = new FogExp2(FOG_COLOR, FOG_DENSITY);
  scene.background = new Color(FOG_COLOR);

  const sky = new Mesh(
    new SphereGeometry(600, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new Color(SKY_ZENITH) },
        horizon: { value: new Color(SKY_HORIZON) },
        haze: { value: new Color(FOG_COLOR) },
        sunDir: { value: new Vector3(60, 90, 40).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 zenith; uniform vec3 horizon; uniform vec3 haze; uniform vec3 sunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          // Wide smoothstep bands: the haze peaks a little under the horizon and fades both ways.
          vec3 c = mix(horizon, zenith, smoothstep(-0.02, 0.55, h));
          c = mix(c, haze, smoothstep(0.02, -0.35, h));
          // Soft, wide sun glow (never a disc), so the key light has a source in the sky.
          float s = max(dot(d, sunDir), 0.0);
          c += vec3(0.20, 0.24, 0.30) * pow(s, 24.0) + vec3(0.05, 0.06, 0.08) * pow(s, 4.0);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // Cool sky / dark slate ground: ambient that keeps the shadow side blue-grey, not black.
  scene.add(new HemisphereLight(0xa9bfdc, 0x1e293b, 1.1));
  // Rim light: a cool back light from opposite the key, a cyan edge on every silhouette (studio rig: PMREM
  // environment for reflections, warm key sun with shadows, cool rim, hemisphere ambient).
  const rimLight = new DirectionalLight(0x7cc4ff, 1.6);
  rimLight.name = 'rimLight';
  rimLight.position.set(-60, 30, -50);
  scene.add(rimLight);
  const sun = new DirectionalLight(0xfff1de, 3.4);
  sun.name = 'keyLight';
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

  return { renderer, scene, sun, rimLight, sky };
}

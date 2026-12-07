import {
  BackSide,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';

/**
 * Studio/orbital environment map for metallic reflections (spec: "No Plastic PBR"). A small procedural
 * scene is prefiltered once with PMREMGenerator: a slate gradient dome plus a few HDR softboxes
 * (a warm key in the sun's direction, a cool cyan rim panel opposite, and thin horizon strips), so
 * metal armour catches crisp bright streaks along its chamfers instead of reading as matte clay.
 * Costs one PMREM bake at startup; nothing per frame.
 */
export function createEnvironment(renderer: WebGLRenderer): Texture {
  const env = new Scene();

  env.add(
    new Mesh(
      new SphereGeometry(50, 32, 16),
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new Color(0x5b6b82) },
          mid: { value: new Color(0x263446) },
          low: { value: new Color(0x0b111c) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 top; uniform vec3 mid; uniform vec3 low;
          varying vec3 vDir;
          void main() {
            float h = vDir.y;
            vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.8, h)) : mix(mid, low, smoothstep(0.0, -0.5, h));
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    ),
  );

  // Softboxes: unlit panels with HDR colours (above 1) facing the centre.
  const panel = (w: number, h: number, color: number, k: number, x: number, y: number, z: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k), side: DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  // Kept near 1.0: a mirror-like hull reflects these almost at full strength, and anything a reflection
  // pushes past the bloom threshold would halo the armour. The streaks stay crisp; only emissives glow.
  panel(22, 14, 0xfff1de, 1.5, 18, 28, 12); // key, along the sun direction
  panel(16, 26, 0x38bdf8, 1.1, -26, 10, -20); // cool rim panel opposite
  panel(60, 1.6, 0xffffff, 1.25, 0, 6, -36); // horizon strips: long thin streaks across curved metal
  panel(60, 1.2, 0xdfe8ff, 1.0, 0, 3, 38);
  panel(1.4, 40, 0xffffff, 1.15, 38, 8, -6); // a vertical strip for the upright plates

  const pmrem = new PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.02);
  pmrem.dispose();
  env.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).dispose();
    }
  });
  return rt.texture;
}

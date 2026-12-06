import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three';
import { chamferBox, GLOW } from './materials';

/**
 * Fraction of the scene's FogExp2 these far shapes see. The full haze would leave a 450 m ring at about
 * 15 % of its colour, invisible against the sky; at this fraction about 40 % survives, so the rings read
 * as pale, fog-softened silhouettes. Fog stays exponential-squared, so there is still no hard edge.
 */
const HAZE = 0.4;

/** A lit material whose fog uses HAZE × the scene density. */
function hazed(color: number, metalness: number, roughness: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color, metalness, roughness });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <fog_fragment>',
      /* glsl */ `
      #ifdef USE_FOG
        float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth * ${HAZE.toFixed(3)});
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
      #endif`,
    );
  };
  m.customProgramCacheKey = () => 'scrapvelo-haze';
  return m;
}

/**
 * Distant scale anchors (spec §4): an orbital ring arch, a low ring segment along the horizon and two
 * megastructure pylons rising out of the fog, all 250–480 m outside the arena. Low detail, no shadows,
 * and half-hazed (HAZE), so they read as pale silhouettes that sell altitude without competing with
 * the fighters. About 1.3k triangles in five draws.
 */
export function createBackdrop(): Group {
  const g = new Group();
  g.name = 'backdrop';
  // Pale, half-metal paint: the sun-facing side lifts off the sky, the shade side sinks into it.
  const hull = hazed(0x8a9ab0, 0.45, 0.55);
  const frame = hazed(0x5a6880, 0.55, 0.5);

  // Orbital ring arch: a near-vertical half ring behind the reactor, rising out of the fog below the
  // arena to about 30° above the horizon. Square cross-section (4 radial segments) reads as a hull band.
  const arch = new Group();
  arch.add(new Mesh(new TorusGeometry(440, 18, 4, 96, Math.PI), hull));
  arch.add(new Mesh(new TorusGeometry(405, 5, 4, 96, Math.PI), frame)); // inner service rail
  arch.position.set(40, -200, -400);
  arch.rotation.set(-0.18, 0.35, 0);
  g.add(arch);

  // Low ring segment: a long arc skimming the horizon on the opposite side.
  const low = new Mesh(new TorusGeometry(470, 12, 4, 64, 1.1), hull);
  low.rotation.set(Math.PI / 2 + 0.08, 0, 0);
  low.position.set(0, -30, 0);
  low.rotateZ(0.55);
  g.add(low);

  // Megastructure pylons: slender towers climbing out of the abyss past the arena's height, ringed by
  // collars, each with a red aviation light on top (the light is the only part that blooms).
  const lightMat = new MeshBasicMaterial({ color: new Color(0xff3b30).multiplyScalar(GLOW) });
  const pylon = (x: number, z: number, top: number, w: number) => {
    const p = new Group();
    const shaft = new Mesh(chamferBox(w, top + 400, w, w * 0.12), frame);
    shaft.position.y = (top - 400) / 2;
    p.add(shaft);
    for (let y = top - 30; y > -300; y -= 110) {
      const collar = new Mesh(chamferBox(w * 2.2, 7, w * 2.2, 1.2), hull);
      collar.position.y = y;
      p.add(collar);
    }
    const cap = new Mesh(chamferBox(w * 1.6, 16, w * 1.6, 2), hull);
    cap.position.y = top + 8;
    const light = new Mesh(new SphereGeometry(2.2, 8, 6), lightMat);
    light.position.y = top + 19;
    p.add(cap, light);
    p.position.set(x, 0, z);
    p.rotation.y = Math.atan2(x, z);
    g.add(p);
  };
  pylon(-230, -170, 150, 16);
  pylon(300, 150, 110, 13);

  g.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  return g;
}

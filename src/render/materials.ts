import { BufferAttribute, Color, MeshStandardMaterial, Vector3, type BufferGeometry, type ColorRepresentation } from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';

/**
 * Shared look for the visual-direction pass (docs/section1-core-systems.md, "Visual direction"):
 * metallic PBR armour that reflects the studio environment map, an anime-style Fresnel rim for
 * silhouette separation, and HDR glow colours for the few things allowed to bloom.
 */

/** Cool cyan rim (spec #38BDF8) and warm amber rim (spec #FF7A1A). */
export const RIM_CYAN = 0x38bdf8;
export const RIM_AMBER = 0xff7a1a;

/**
 * Colour multiplier for arena and effect glow (coolant rings, backdrop lights, sparks). The bloom threshold is
 * 1.0 in linear HDR, so only colours pushed above it glow; hull paint never does. A bot's own emissive finishes
 * are set by luminance instead (GLOW_LUM), so every hue of a role is equally bright.
 */
export const GLOW = 2.6;

export interface MetalOptions {
  metalness?: number;
  roughness?: number;
  /** Fresnel rim colour; omit for none. */
  rim?: ColorRepresentation;
  /** Rim strength. Kept under the bloom threshold so a rim never blooms on its own. */
  rimStrength?: number;
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
}

/**
 * Soft knee on lit armour (and its rim), applied before fog and tone mapping. Bloom keys on luminance
 * above 1.0, and a glossy hull catching the sun easily reflects 3–40× that, which haloed every white
 * plate and deck.
 * Above KNEE the luminance eases toward CAP (just under the threshold), so a glint still tops out at
 * about 225/255 on screen, but only emissive GLOW colours (visors, thruster cores, sparks) bloom.
 */
const KNEE = 0.7;
const CAP = 0.97;
const f2 = (x: number) => x.toFixed(2);
/**
 * Replaces the final colour write. The knee acts on lit light plus the rim only (`litRad`); the
 * material's own emissive (a charging mace, a forge grate) is added back afterwards, so it can still
 * glow when a material asks for it.
 */
const kneeGlsl = (rim: boolean) => /* glsl */ `
  vec3 litRad = outgoingLight - totalEmissiveRadiance${rim ? ' + rimRad' : ''};
  float litL = dot( litRad, vec3( 0.2126, 0.7152, 0.0722 ) );
  if ( litL > ${f2(KNEE)} ) {
    float litC = ${f2(KNEE)} + ${f2(CAP - KNEE)} * ( 1.0 - exp( -( litL - ${f2(KNEE)} ) / ${f2(CAP - KNEE)} ) );
    litRad *= litC / litL;
  }
  outgoingLight = litRad + totalEmissiveRadiance;
  #include <opaque_fragment>`;

/**
 * Gives an existing lit material the shared armour finish: the soft knee above and, with `rim`, an
 * anime Fresnel rim rim · (1 − n·v)^3 (spec: cyan #38BDF8 or amber #FF7A1A). Sets metalness and
 * roughness only when given. Works on MeshStandardMaterial and MeshPhysicalMaterial (GLB imports).
 * Two shader programs per material type in all (rim on/off), however many materials use it.
 */
export function applyMetalFinish<M extends MeshStandardMaterial>(mat: M, o: MetalOptions = {}): M {
  if (o.metalness !== undefined) mat.metalness = o.metalness;
  if (o.roughness !== undefined) mat.roughness = o.roughness;
  const rimColor = o.rim === undefined ? null : { value: new Color(o.rim).multiplyScalar(o.rimStrength ?? 0.55) };
  mat.onBeforeCompile = (shader) => {
    let fs = shader.fragmentShader.replace('#include <opaque_fragment>', kneeGlsl(rimColor !== null));
    if (rimColor) {
      shader.uniforms.rimColor = rimColor;
      fs = fs.replace('#include <common>', '#include <common>\nuniform vec3 rimColor;').replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float rimF = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );
        vec3 rimRad = rimColor * ( rimF * rimF * rimF );`,
      );
    }
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => (rimColor ? 'scrapvelo-metal-rim' : 'scrapvelo-metal');
  mat.needsUpdate = true;
  return mat;
}

/**
 * Metallic armour (spec: metalness 0.85–0.95, roughness 0.18–0.40) with the shared finish
 * (applyMetalFinish): soft knee and optional Fresnel rim.
 */
export function metal(color: ColorRepresentation, o: MetalOptions = {}): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    color,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
  });
  return applyMetalFinish(mat, { ...o, metalness: o.metalness ?? 0.9, roughness: o.roughness ?? 0.3 });
}

/**
 * Matte painted armour (Matte-vs-Metal: the paint is flat, the frame underneath is metal): low metalness and
 * high roughness, so the paint reads as colour under any light, with the same soft knee and optional rim as
 * metal(). Shares metal()'s two shader programs.
 */
export function matte(color: ColorRepresentation, o: MetalOptions = {}): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ color, emissive: o.emissive ?? 0x000000, emissiveIntensity: o.emissiveIntensity ?? 1 });
  return applyMetalFinish(mat, { ...o, metalness: o.metalness ?? 0.06, roughness: o.roughness ?? 0.78 });
}

/** Luminance of a linear colour as the bloom pass measures it (Rec. 709 weights, linear sRGB). */
export function glowLuminance(c: Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/**
 * Bloom roles for a bot's emissive finishes, as target luminance (Rec. 709, linear; the bloom threshold is
 * 1.0). Visual Direction: only visors, thruster nozzles and exposed reactor cores bloom.
 *   focal   visors, nozzles in every heat band, an exposed reactor: clearly over the threshold
 *   hit     the hit-stun visor: the brightest thing on the bot for the length of the stun
 *   plume   additive exhaust cones: glow, never bloom on their own
 *   accent  decorative paint-glow, coolant and plasma trim, and a covered reactor: glow, never bloom
 */
export const GLOW_LUM = { focal: 1.6, hit: 2.2, plume: 0.75, accent: 0.8 } as const;

/**
 * Scales the linear colour `c` so its luminance is `lum`, keeping its hue. The multiplier is capped at `kMax`,
 * so a near-black hue is never blown up into a white-hot one (black stays black).
 */
export function toLuminance(c: Color, lum: number, kMax = 10): Color {
  const l = glowLuminance(c);
  return c.multiplyScalar(l > 0 ? Math.min(kMax, lum / l) : 0);
}

/** Sets `c` to `hex` (linear) at luminance `lum`: the same brightness whatever the hue (see GLOW_LUM). */
export function glowLum(c: Color, hex: ColorRepresentation, lum: number, kMax = 10): Color {
  return toLuminance(c.set(hex), lum, kMax);
}

const corner = new Vector3();

/**
 * Box with a one-segment chamfer on all twelve edges and flat normals, so every bevel catches its
 * own specular streak (spec: "1-segment chamfers, no raw boxes"). Built as the convex hull of the
 * 24 chamfer points. `bevel` is clamped to 40 % of the smallest half-extent.
 */
export function chamferBox(w: number, h: number, d: number, bevel: number): BufferGeometry {
  const a = w / 2;
  const b = h / 2;
  const c = d / 2;
  const e = Math.min(bevel, 0.4 * Math.min(a, b, c));
  const pts: Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pts.push(corner.set(sx * a, sy * (b - e), sz * (c - e)).clone());
        pts.push(corner.set(sx * (a - e), sy * b, sz * (c - e)).clone());
        pts.push(corner.set(sx * (a - e), sy * (b - e), sz * c).clone());
      }
    }
  }
  const geo = new ConvexGeometry(pts);
  // Box-style UVs (0..1 across each face, as BoxGeometry has) so plate and stripe textures map the same
  // way: project each vertex along the dominant axis of its flat normal.
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) + a) / (2 * a);
    const y = (pos.getY(i) + b) / (2 * b);
    const z = (pos.getZ(i) + c) / (2 * c);
    const ax = Math.abs(nrm.getX(i));
    const ay = Math.abs(nrm.getY(i));
    const az = Math.abs(nrm.getZ(i));
    const [u, v] = ax >= ay && ax >= az ? [nrm.getX(i) > 0 ? 1 - z : z, y] : ay >= az ? [x, nrm.getY(i) > 0 ? 1 - z : z] : [nrm.getZ(i) > 0 ? x : 1 - x, y];
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  return geo;
}

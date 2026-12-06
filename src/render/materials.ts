import { Color, MeshStandardMaterial, Vector3, type BufferGeometry, type ColorRepresentation } from 'three';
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
 * Colour multiplier for emissive focal points (visors, thruster cores, reactor cores, sparks). The
 * bloom threshold is 1.0 in linear HDR, so only colours pushed above it glow; hull paint never does.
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
 * Soft knee on lit armour, applied before fog and tone mapping. Bloom keys on luminance above 1.0, and
 * a glossy hull catching the sun easily reflects 3–40× that, which haloed every white plate and deck.
 * Above KNEE the luminance eases toward CAP (just under the threshold), so a glint still tops out at
 * about 225/255 on screen, but only emissive GLOW colours (visors, thruster cores, sparks) bloom.
 */
const KNEE = 0.7;
const CAP = 0.97;
const KNEE_GLSL = /* glsl */ `
  float litL = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
  if ( litL > ${KNEE.toFixed(2)} ) {
    float litC = ${KNEE.toFixed(2)} + ${(CAP - KNEE).toFixed(2)} * ( 1.0 - exp( -( litL - ${KNEE.toFixed(2)} ) / ${(CAP - KNEE).toFixed(2)} ) );
    outgoingLight *= litC / litL;
  }
  #include <opaque_fragment>`;

/**
 * Metallic armour (spec: metalness 0.85–0.95, roughness 0.18–0.40) with an optional Fresnel rim
 * added to the emissive term: rim · (1 − n·v)^3, and the soft knee above. Two shader programs in all
 * (rim on/off), shared by every material made here.
 */
export function metal(color: ColorRepresentation, o: MetalOptions = {}): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    color,
    metalness: o.metalness ?? 0.9,
    roughness: o.roughness ?? 0.3,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
  });
  const rimColor = o.rim === undefined ? null : { value: new Color(o.rim).multiplyScalar(o.rimStrength ?? 0.55) };
  mat.onBeforeCompile = (shader) => {
    let fs = shader.fragmentShader.replace('#include <opaque_fragment>', KNEE_GLSL);
    if (rimColor) {
      shader.uniforms.rimColor = rimColor;
      fs = fs.replace('#include <common>', '#include <common>\nuniform vec3 rimColor;').replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float rimF = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );
        totalEmissiveRadiance += rimColor * ( rimF * rimF * rimF );`,
      );
    }
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => (rimColor ? 'scrapvelo-metal-rim' : 'scrapvelo-metal');
  return mat;
}

/** Sets `c` to an HDR glow colour (above the bloom threshold). */
export function glowColor(c: Color, hex: ColorRepresentation, k = GLOW): Color {
  return c.set(hex).multiplyScalar(k);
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
  return new ConvexGeometry(pts);
}

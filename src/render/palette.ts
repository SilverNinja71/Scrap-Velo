import type { ArchetypeId } from '../sim/archetypes';
import { RIM_AMBER, RIM_CYAN } from './materials';

/**
 * Canonical Scrap-Velo high-contrast identity (Overview §8, Build Prompt Matte-vs-Metal PBR): Safety Orange
 * #FF5E1A, Cobalt #1E6BFF, Stark White #F4F6F8 and Charcoal #1E2229 paint over a #3A414C metal frame, against
 * desaturated industrial steel, so bots separate at once from the cool slate arena and sky.
 */
export const PALETTE = {
  safetyOrange: 0xff5e1a,
  cobalt: 0x1e6bff,
  starkWhite: 0xf4f6f8,
  gunmetal: 0x3a414c,
  charcoal: 0x1e2229,
  steel: 0x5c6472,
  steelDark: 0x3a414c,
  visor: 0x00e5ff,
  heatCool: 0x00e5ff,
  heatWarm: 0xffb000,
  heatHot: 0xff2a2a,
  coolant: 0x00e5ff,
  forge: 0xff5e1a,
  rail: 0x1e6bff,
  barrier: 0xff5e1a,
};

/**
 * Aligned with the Section 3.1 Blender bot GLBs (`valkyrie.glb`, `strider.glb`, `anvil.glb`). `rim` is
 * the Fresnel rim colour (spec: cyan #38BDF8 or amber #FF7A1A), picked to contrast with the body.
 */
export const CHASSIS_COLORS: Record<ArchetypeId, { body: number; accent: number; visor: number; rim: number }> = {
  valkyrie: { body: PALETTE.safetyOrange, accent: PALETTE.starkWhite, visor: PALETTE.heatCool, rim: RIM_CYAN },
  strider: { body: PALETTE.cobalt, accent: PALETTE.starkWhite, visor: PALETTE.heatWarm, rim: RIM_AMBER },
  anvil: { body: PALETTE.charcoal, accent: PALETTE.safetyOrange, visor: PALETTE.heatHot, rim: RIM_AMBER },
};

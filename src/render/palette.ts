import type { ArchetypeId } from '../sim/archetypes';
import { RIM_AMBER, RIM_CYAN } from './materials';

/**
 * Canonical Scrap-Velo high-contrast identity (Overview §8, Section 3.1, visual-direction spec §4):
 * safety orange, cobalt and stark white over a gunmetal frame, against desaturated industrial steel,
 * so bots separate at once from the cool slate arena and sky.
 */
export const PALETTE = {
  safetyOrange: 0xff5a1f,
  cobalt: 0x1b6ef3,
  starkWhite: 0xf2f4f8,
  gunmetal: 0x2b313b,
  charcoal: 0x242830,
  steel: 0x5c6472,
  steelDark: 0x3a414c,
  visor: 0x00e5ff,
  heatCool: 0x00e5ff,
  heatWarm: 0xffb000,
  heatHot: 0xff2a2a,
  coolant: 0x00e5ff,
  forge: 0xff5a1f,
  rail: 0x1b6ef3,
  barrier: 0xff5a1f,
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

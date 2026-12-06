import type { ArchetypeId } from '../sim/archetypes';

/**
 * Canonical Scrap-Velo matte high-contrast visual identity (Overview §8 & Section 3.1):
 * safety orange, cobalt blue, stark white, and matte charcoal against desaturated industrial steel.
 */
export const PALETTE = {
  safetyOrange: 0xff5a1f,
  cobalt: 0x1b6ef3,
  starkWhite: 0xf2f4f8,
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

/** Aligned with the Section 3.1 Blender bot GLBs (`valkyrie.glb`, `strider.glb`, `anvil.glb`). */
export const CHASSIS_COLORS: Record<ArchetypeId, { body: number; accent: number; visor: number }> = {
  valkyrie: { body: PALETTE.safetyOrange, accent: PALETTE.starkWhite, visor: PALETTE.heatCool },
  strider: { body: PALETTE.cobalt, accent: PALETTE.starkWhite, visor: PALETTE.heatWarm },
  anvil: { body: PALETTE.charcoal, accent: PALETTE.safetyOrange, visor: PALETTE.heatHot },
};

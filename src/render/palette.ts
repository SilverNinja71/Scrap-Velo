import type { ArchetypeId } from '../sim/archetypes';

/** Matte high-contrast identity (Overview §8): safety orange, cobalt, stark white, charcoal. */
export const PALETTE = {
  safetyOrange: 0xff6a13,
  cobalt: 0x2457d6,
  starkWhite: 0xf2f1ec,
  charcoal: 0x2e3136,
  steel: 0x7d838b,
  steelDark: 0x52575e,
  visor: 0x6ff3ff,
  heatCool: 0x46e6ff,
  heatWarm: 0xffb020,
  heatHot: 0xff2a1a,
  coolant: 0x45d4ff,
  forge: 0xff5a1a,
  rail: 0x3d7bff,
  barrier: 0xe0a21c,
};

export const CHASSIS_COLORS: Record<ArchetypeId, { body: number; accent: number }> = {
  valkyrie: { body: PALETTE.starkWhite, accent: PALETTE.cobalt },
  strider: { body: PALETTE.safetyOrange, accent: PALETTE.charcoal },
  anvil: { body: PALETTE.charcoal, accent: PALETTE.safetyOrange },
};

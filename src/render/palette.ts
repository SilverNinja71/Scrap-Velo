import type { ArchetypeId } from '../sim/archetypes';
import { RIM_AMBER, RIM_CYAN } from './materials';

/**
 * High-contrast industrial identity (visual-direction spec §4): saturated orange, cobalt and stark
 * white over a gunmetal frame, so bots separate at once from the cool slate arena and sky.
 */
export const PALETTE = {
  safetyOrange: 0xff5e1a,
  cobalt: 0x1e6bff,
  starkWhite: 0xf4f6f8,
  gunmetal: 0x2b313b,
  charcoal: 0x1e2229,
  steel: 0x7d838b,
  steelDark: 0x52575e,
  visor: 0x00e5ff,
  heatCool: 0x00e5ff,
  heatWarm: 0xffb000,
  heatHot: 0xff2a2a,
  coolant: 0x45d4ff,
  forge: 0xff5a1a,
  rail: 0x1e6bff,
  barrier: 0xe0a21c,
};

/** Chassis colours follow the Section 3 bot art pipeline: Valkyrie orange, Strider cobalt, Anvil gunmetal. */
export const CHASSIS_COLORS: Record<ArchetypeId, { body: number; accent: number; rim: number }> = {
  valkyrie: { body: PALETTE.safetyOrange, accent: PALETTE.starkWhite, rim: RIM_CYAN },
  strider: { body: PALETTE.cobalt, accent: PALETTE.starkWhite, rim: RIM_AMBER },
  anvil: { body: PALETTE.gunmetal, accent: PALETTE.safetyOrange, rim: RIM_AMBER },
};

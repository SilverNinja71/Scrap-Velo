import { stockLoadout, type Loadout } from './loadout';

/**
 * Starter builds for the toybox and the sparring dummies, until the Phase 3 hangar lets players build their own.
 * Each is a stock loadout (Mk 0, no evolutions) plus a per-zone paint scheme (Master Design §6: Primary,
 * Secondary, Frame Metal, Emissive Glow). Colours are the visual-direction hexes: matte paint in Safety Orange
 * #FF5E1A, Cobalt #1E6BFF, Stark White #F4F6F8 or Charcoal #1E2229 over a #3A414C metal frame.
 */
export interface PaintScheme {
  /** Matte outer armour. */
  primary: number;
  /** Matte accent armour. */
  secondary: number;
  /** Brushed-metal inner frame and weapons. */
  frame: number;
  /** Emissive accent: visor slits and optics. */
  glow: number;
  /** Fresnel rim on the paint (cyan #38BDF8 or amber #FF7A1A, whichever contrasts the paint). */
  rim: number;
}

export interface LoadoutPreset {
  id: string;
  name: string;
  role: string;
  loadout: Loadout;
  paint: PaintScheme;
}

const ORANGE = 0xff5e1a;
const COBALT = 0x1e6bff;
const WHITE = 0xf4f6f8;
const CHARCOAL = 0x1e2229;
const FRAME = 0x3a414c;
const FRAME_LIGHT = 0x5c6472;
const CYAN = 0x00e5ff;
const AMBER = 0xffb000;
const RIM_CYAN = 0x38bdf8;
const RIM_AMBER = 0xff7a1a;

export const PRESETS: readonly LoadoutPreset[] = [
  {
    id: 'strider',
    name: 'Strider',
    role: 'Balanced all-rounder',
    loadout: stockLoadout({
      head: 'head_strider_visor',
      core: 'core_vanguard_chassis',
      arm_l: 'arml_pulse_repeater',
      arm_r: 'armr_blade_gauntlet',
      legs: 'legs_strider_biped',
      shoulder: 'shoulder_micro_missiles',
    }),
    paint: { primary: COBALT, secondary: WHITE, frame: FRAME, glow: CYAN, rim: RIM_AMBER },
  },
  {
    id: 'valkyrie',
    name: 'Valkyrie',
    role: 'Light hit-and-run interceptor',
    loadout: stockLoadout({
      head: 'head_vented_aero',
      core: 'core_valkyrie_feather',
      arm_l: 'arml_vernier_claw',
      arm_r: 'armr_rail_lance',
      legs: 'legs_reverse_joint',
      shoulder: 'shoulder_overboost_pack',
    }),
    paint: { primary: ORANGE, secondary: WHITE, frame: FRAME, glow: CYAN, rim: RIM_CYAN },
  },
  {
    id: 'anvil',
    name: 'Anvil',
    role: 'Heavy anchor that traps heat',
    loadout: stockLoadout({
      head: 'head_heavy_bunker',
      core: 'core_anvil_furnace',
      arm_l: 'arml_pile_bunker',
      arm_r: 'armr_kinetic_hammer',
      legs: 'legs_quad_fortress',
      shoulder: 'shoulder_spike_pauldron',
    }),
    paint: { primary: CHARCOAL, secondary: ORANGE, frame: FRAME_LIGHT, glow: AMBER, rim: RIM_AMBER },
  },
  {
    id: 'ripper',
    name: 'Ripper',
    role: 'Glass-cannon boost-rammer',
    loadout: stockLoadout({
      head: 'head_saw_crest',
      core: 'core_reactor_overdrive',
      arm_l: 'arml_arc_welder',
      arm_r: 'armr_clamp_claw',
      legs: 'legs_piston_stompers',
      shoulder: 'shoulder_overboost_pack',
    }),
    paint: { primary: WHITE, secondary: ORANGE, frame: FRAME, glow: AMBER, rim: RIM_AMBER },
  },
  {
    id: 'glacier',
    name: 'Glacier',
    role: 'Cool-running skimmer',
    loadout: stockLoadout({
      head: 'head_arc_sensor',
      core: 'core_cryo_manifold',
      arm_l: 'arml_repulsor_shield',
      arm_r: 'armr_ion_blaster',
      legs: 'legs_hover_turbines',
      shoulder: 'shoulder_coolant_radiator',
    }),
    paint: { primary: WHITE, secondary: COBALT, frame: FRAME, glow: CYAN, rim: RIM_CYAN },
  },
];

export function presetById(id: string): LoadoutPreset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** The preset every bot falls back to (and the calibration reference for loadoutProfile). */
export const DEFAULT_PRESET = PRESETS[0];

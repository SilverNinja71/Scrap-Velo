/**
 * Chassis archetypes (Overview §5). Each profile is a set of multipliers and
 * absolute values layered on top of the global tuning, so balancing one chassis
 * never moves the others.
 */
export type ArchetypeId = 'valkyrie' | 'strider' | 'anvil';

export interface ArchetypeProfile {
  id: ArchetypeId;
  displayName: string;
  role: string;
  /** Relative mass: tether yanks, body bumps and shockwaves are mass-weighted. */
  mass: number;
  radius: number;
  maxGroundSpeed: number;
  accelMult: number;
  airControlMult: number;
  jetMult: number;
  /** Heat gained per action is multiplied by this: low = high heat ceiling. */
  heatGainMult: number;
  /** Passive cooling, % per second. */
  coolRate: number;
  /** Multiplier on rail-grind heat (Strider is the efficient grinder). */
  railHeatMult: number;
  /** Multiplier on knockback received. */
  knockbackTaken: number;
  tetherRangeMult: number;
  reelSpeedMult: number;
  maceLength: number;
  maceRadius: number;
  /** Seconds the active swing arc lasts (shorter = whip-fast). */
  swingDuration: number;
  maceInstabilityMult: number;
  maceKnockbackMult: number;
  hitstopMult: number;
  /** Boost-ram Instability and knockback multiplier (a loadout's mean ramDamageMultiplier). */
  ramMult: number;
  /** Quick-boost speed multiplier (a loadout's dash impulse per unit mass). */
  boostMult: number;
}

export const ARCHETYPES: Record<ArchetypeId, ArchetypeProfile> = {
  valkyrie: {
    id: 'valkyrie',
    displayName: 'Valkyrie',
    role: 'Light: hit-and-run orbital harasser',
    mass: 0.8,
    radius: 0.95,
    maxGroundSpeed: 19,
    accelMult: 1.2,
    airControlMult: 1.3,
    jetMult: 1.1,
    heatGainMult: 1.3,
    coolRate: 24,
    railHeatMult: 1,
    knockbackTaken: 1.15,
    tetherRangeMult: 1.15,
    reelSpeedMult: 1.2,
    maceLength: 3.4,
    maceRadius: 0.45,
    swingDuration: 0.15,
    maceInstabilityMult: 0.85,
    maceKnockbackMult: 0.9,
    hitstopMult: 0.85,
    ramMult: 1.03,
    boostMult: 1.27,
  },
  strider: {
    id: 'strider',
    displayName: 'Strider',
    role: 'Balanced: all-rounder',
    mass: 1,
    radius: 1.05,
    maxGroundSpeed: 16,
    accelMult: 1,
    airControlMult: 1,
    jetMult: 1,
    heatGainMult: 1,
    coolRate: 16,
    railHeatMult: 0.65,
    knockbackTaken: 1,
    tetherRangeMult: 1,
    reelSpeedMult: 1,
    maceLength: 2.7,
    maceRadius: 0.55,
    swingDuration: 0.2,
    maceInstabilityMult: 1,
    maceKnockbackMult: 1,
    hitstopMult: 1,
    ramMult: 1,
    boostMult: 1,
  },
  anvil: {
    id: 'anvil',
    displayName: 'Anvil',
    role: 'Heavy: anchor defender',
    mass: 1.5,
    radius: 1.25,
    maxGroundSpeed: 13,
    accelMult: 0.75,
    airControlMult: 0.75,
    jetMult: 0.9,
    heatGainMult: 0.75,
    coolRate: 10,
    railHeatMult: 1,
    knockbackTaken: 0.72,
    tetherRangeMult: 0.8,
    reelSpeedMult: 0.85,
    maceLength: 2.1,
    maceRadius: 0.75,
    swingDuration: 0.24,
    maceInstabilityMult: 1.3,
    maceKnockbackMult: 1.35,
    hitstopMult: 1.4,
    ramMult: 1.28,
    boostMult: 0.78,
  },
};

export const ARCHETYPE_IDS: ArchetypeId[] = ['valkyrie', 'strider', 'anvil'];

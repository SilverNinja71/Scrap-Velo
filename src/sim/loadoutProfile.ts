import { loadoutStats, type Loadout, type LoadoutStats } from '../data/loadout';
import { ARCHETYPES, type ArchetypeId, type ArchetypeProfile } from './archetypes';

/**
 * Turns a parts loadout into the handling profile the simulation reads through `profileOf` (bot.ts), so every
 * part's stats reach the physics with no per-part code (Build Prompt §2.4).
 *
 * Calibrated on the Strider preset (data/presets.ts), whose totals are REFERENCE: it maps onto the strider
 * archetype's numbers, and the Valkyrie and Anvil presets land within 6 % of their archetypes on movement,
 * boost, heat gain, knockback and ram (cooling and hit-stop follow their parts; see tests/loadout.test.ts).
 * Ratios against the reference go through gentle powers so a build two times lighter feels clearly faster
 * without leaving the tuned envelope:
 *
 *   massRatio  = mass / 96                   → mass, radius (^0.4), knockbackTaken (^-0.75)
 *   twr        = (thrust / mass) / 0.5       → top run speed 16 · twr^0.25, accel ^0.3, air control ^0.4, jets ^0.15
 *   dashRatio  = (dash / mass) / (29 / 96)   → quick-boost speed ^0.3
 *   heatCap    = heatCapacity / 51           → heat gained ^-0.8 (a bigger ceiling fills slower)
 *   cooling    = coolingRate − 14            → passive cooling 16 · e^(0.027 · cooling) %/s (never negative)
 *   ramMult    = mean ramDamageMultiplier    → boost-ram Instability and knockback, hit-stop ^1.5
 *
 * Fields the unbound grapple and mace still read come from the weight-class archetype (Phase 2 removes them).
 * Every derived number is rounded to 1e-4 so peers on different engines build bit-identical profiles.
 */
export const REFERENCE = { mass: 96, thrustPower: 48, dashImpulse: 29, heatCapacity: 51, coolingRate: 14 } as const;

/** Light below 85 mass units, heavy above 120 (the Valkyrie and Anvil presets sit at 76 and 146). */
export function weightClass(mass: number): ArchetypeId {
  return mass < 85 ? 'valkyrie' : mass > 120 ? 'anvil' : 'strider';
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const clampRatio = (v: number) => Math.min(4, Math.max(0.25, v));

export function profileFromStats(stats: LoadoutStats, displayName: string): ArchetypeProfile {
  const t = stats.totals;
  const mass = Math.max(1, t.mass);
  const massRatio = clampRatio(mass / REFERENCE.mass);
  const twr = clampRatio(Math.max(0, t.thrustPower) / mass / (REFERENCE.thrustPower / REFERENCE.mass));
  const dashRatio = clampRatio(Math.max(0, t.dashImpulse) / mass / (REFERENCE.dashImpulse / REFERENCE.mass));
  const heatRatio = clampRatio(Math.max(1, t.heatCapacity) / REFERENCE.heatCapacity);
  const ram = Math.max(0.5, stats.ramMultiplier);
  const base = ARCHETYPES[weightClass(mass)];
  return {
    ...base,
    id: base.id,
    displayName,
    role: base.role,
    mass: r4(massRatio),
    radius: r4(1.05 * Math.pow(massRatio, 0.4)),
    maxGroundSpeed: r4(16 * Math.pow(twr, 0.25)),
    accelMult: r4(Math.pow(twr, 0.3)),
    airControlMult: r4(Math.pow(twr, 0.4)),
    jetMult: r4(Math.pow(twr, 0.15)),
    boostMult: r4(Math.pow(dashRatio, 0.3)),
    heatGainMult: r4(Math.pow(heatRatio, -0.8)),
    coolRate: r4(16 * Math.exp(0.027 * (t.coolingRate - REFERENCE.coolingRate))),
    knockbackTaken: r4(Math.pow(massRatio, -0.75)),
    ramMult: r4(ram),
    hitstopMult: r4(Math.pow(ram, 1.5)),
  };
}

export function profileFromLoadout(loadout: Loadout, displayName: string): ArchetypeProfile {
  return profileFromStats(loadoutStats(loadout), displayName);
}

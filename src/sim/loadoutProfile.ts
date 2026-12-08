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
 *   cooling    = coolingRate − 14            → passive cooling 16 · e^(0.027 · cooling) %/s, held to COOL_RATE
 *                                               (6–40 %/s: at 66 %/s a Mk III build would make boost-spam free)
 *   ramMult    = mean ramDamageMultiplier    → boost-ram Instability and knockback, hit-stop ^1.5
 *
 * Rail heat is the same for every build (railHeatMult 1), so a part swap across a weight-class line never
 * silently changes it. Fields the unbound grapple and mace still read come from the weight-class archetype
 * (Phase 2 removes them). The ratio clamps (0.25–4) bound the mass-, thrust-, dash- and heat-derived numbers;
 * ramMult (and hitstopMult from it) only has a floor of 0.5. PROFILE_BOUNDS is the envelope the loadout test
 * pins: cooling, top speed, boost and radius.
 * Every derived number is rounded to 1e-4 so peers on different engines build bit-identical profiles.
 */
export const REFERENCE = { mass: 96, thrustPower: 48, dashImpulse: 29, heatCapacity: 51, coolingRate: 14 } as const;

/** Passive cooling bounds (%/s). */
export const COOL_RATE = { min: 6, max: 40 } as const;

const RATIO = { min: 0.25, max: 4 } as const;

/** The envelope every parts build stays inside, whatever its parts and Mk levels (tests/loadout.test.ts). */
export const PROFILE_BOUNDS = {
  coolRate: [COOL_RATE.min, COOL_RATE.max],
  maxGroundSpeed: [16 * Math.pow(RATIO.min, 0.25), 16 * Math.pow(RATIO.max, 0.25)],
  boostMult: [Math.pow(RATIO.min, 0.3), Math.pow(RATIO.max, 0.3)],
  radius: [1.05 * Math.pow(RATIO.min, 0.4), 1.05 * Math.pow(RATIO.max, 0.4)],
} as const;

/** Light below 85 mass units, heavy above 120 (the Valkyrie and Anvil presets sit at 76 and 146). */
export function weightClass(mass: number): ArchetypeId {
  return mass < 85 ? 'valkyrie' : mass > 120 ? 'anvil' : 'strider';
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const clampRatio = (v: number) => Math.min(RATIO.max, Math.max(RATIO.min, v));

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
    coolRate: r4(Math.min(COOL_RATE.max, Math.max(COOL_RATE.min, 16 * Math.exp(0.027 * (t.coolingRate - REFERENCE.coolingRate))))),
    railHeatMult: 1,
    knockbackTaken: r4(Math.pow(massRatio, -0.75)),
    ramMult: r4(ram),
    hitstopMult: r4(Math.pow(ram, 1.5)),
  };
}

export function profileFromLoadout(loadout: Loadout, displayName: string): ArchetypeProfile {
  return profileFromStats(loadoutStats(loadout), displayName);
}

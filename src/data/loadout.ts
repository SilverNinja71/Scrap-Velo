import { MECH_PARTS, type MechPartDef, type PartEvolution, type SocketType, type StatDelta } from './parts';

/**
 * Loadouts: one part per socket, each at a Mk level with an optional evolution, and the stat totals the
 * simulation turns into handling (sim/loadoutProfile.ts). Plain data and pure functions, no three.js, so the
 * simulation, the assembler and the debug panel all read the same numbers.
 *
 * Stat rule (Parts Registry): `mkUpgrades.mkN` and an evolution's `bonusStats` are additive deltas on top of
 * `baseStats`. Each `mkN` is the whole delta at that level (Mk II's delta replaces Mk I's, it does not stack
 * with it): the registry's Mk rows grow 1x / 2x / 3x, so they read as totals.
 */

/** Assembly order: legs carry the core, the core carries the rest. */
export const SOCKETS: readonly SocketType[] = ['legs', 'core', 'head', 'arm_l', 'arm_r', 'shoulder'];

/** 0 = stock part, 1..3 = Mk I..III. */
export type MkLevel = 0 | 1 | 2 | 3;

export interface SocketPick {
  part: string;
  mk: MkLevel;
  /** Evolution id from the part's two branches, or null. */
  evolution: string | null;
}

export type Loadout = Record<SocketType, SocketPick>;

/** The fields of StatDelta, in registry order. */
export const STAT_KEYS: readonly (keyof StatDelta)[] = [
  'mass',
  'thrustPower',
  'dashImpulse',
  'ramDamageMultiplier',
  'heatCapacity',
  'coolingRate',
  'partIntegrity',
];

const BY_ID = new Map<string, MechPartDef>(MECH_PARTS.map((p) => [p.id, p]));

export function partById(id: string): MechPartDef | undefined {
  return BY_ID.get(id);
}

/** Parts that fit `socket`, in registry order. */
export function partsForSocket(socket: SocketType): MechPartDef[] {
  return MECH_PARTS.filter((p) => p.socket === socket);
}

export function evolutionOf(part: MechPartDef, id: string | null): PartEvolution | undefined {
  return id === null ? undefined : part.evolutions.find((e) => e.id === id);
}

export function zeroStats(): StatDelta {
  return { mass: 0, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 0, coolingRate: 0, partIntegrity: 0 };
}

function addInto(out: StatDelta, d: StatDelta): void {
  for (const k of STAT_KEYS) out[k] += d[k];
}

/** One socket's stats: base + its Mk delta + its evolution bonus. Unknown ids contribute nothing. */
export function effectiveStats(pick: SocketPick, out: StatDelta = zeroStats()): StatDelta {
  for (const k of STAT_KEYS) out[k] = 0;
  const part = partById(pick.part);
  if (!part) return out;
  addInto(out, part.baseStats);
  if (pick.mk === 1) addInto(out, part.mkUpgrades.mk1);
  else if (pick.mk === 2) addInto(out, part.mkUpgrades.mk2);
  else if (pick.mk === 3) addInto(out, part.mkUpgrades.mk3);
  const evo = evolutionOf(part, pick.evolution);
  if (evo) addInto(out, evo.bonusStats);
  return out;
}

export interface LoadoutStats {
  /** Sums over the six sockets. `ramDamageMultiplier` here is the sum; see `ramMultiplier` for the mean. */
  totals: StatDelta;
  /** Mean ram damage multiplier of the six parts (what a boost-ram scales by). */
  ramMultiplier: number;
  /** Each socket's own stats (Phase 2 locational damage reads `partIntegrity` per socket). */
  perSocket: Record<SocketType, StatDelta>;
}

export function loadoutStats(l: Loadout): LoadoutStats {
  const totals = zeroStats();
  const perSocket = {} as Record<SocketType, StatDelta>;
  for (const s of SOCKETS) {
    const st = effectiveStats(l[s]);
    perSocket[s] = st;
    addInto(totals, st);
  }
  return { totals, ramMultiplier: totals.ramDamageMultiplier / SOCKETS.length, perSocket };
}

/** Problems that make a loadout unusable (unknown part, wrong socket, bad Mk level, foreign evolution). */
export function validateLoadout(l: Loadout): string[] {
  const errors: string[] = [];
  for (const s of SOCKETS) {
    const pick = l[s];
    if (!pick) {
      errors.push(`${s}: empty socket`);
      continue;
    }
    const part = partById(pick.part);
    if (!part) errors.push(`${s}: unknown part "${pick.part}"`);
    else {
      if (part.socket !== s) errors.push(`${s}: "${pick.part}" belongs in ${part.socket}`);
      if (pick.evolution !== null && !evolutionOf(part, pick.evolution)) {
        errors.push(`${s}: "${pick.evolution}" is not an evolution of "${pick.part}"`);
      }
    }
    if (![0, 1, 2, 3].includes(pick.mk)) errors.push(`${s}: Mk level ${pick.mk} out of range`);
  }
  return errors;
}

/** Stock loadout from six part ids (Mk 0, no evolutions), in SOCKETS-independent socket order. */
export function stockLoadout(parts: Record<SocketType, string>): Loadout {
  const l = {} as Loadout;
  for (const s of SOCKETS) l[s] = { part: parts[s], mk: 0, evolution: null };
  return l;
}

export function cloneLoadout(l: Loadout): Loadout {
  const c = {} as Loadout;
  for (const s of SOCKETS) c[s] = { part: l[s].part, mk: l[s].mk, evolution: l[s].evolution };
  return c;
}

/** Stable text key (caches, equality). */
export function loadoutKey(l: Loadout): string {
  return SOCKETS.map((s) => `${l[s].part}:${l[s].mk}:${l[s].evolution ?? '-'}`).join('|');
}

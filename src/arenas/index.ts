import type { ArenaDef } from '../sim/arena';
import { gauntletArena } from './gauntletArena';
import { scrapyardGreybox } from './scrapyardGreybox';
import { thrusterToybox } from './thrusterToybox';
import { turbineTowersArena } from './turbineTowers';

export type ArenaId = 'thruster-toybox' | 'scrapyard-greybox' | 'turbine-towers' | 'gauntlet-time-trial';

export interface ArenaEntry {
  id: ArenaId;
  label: string;
  build: () => ArenaDef;
}

/** The first entry is the default arena (Phase 1: the clean Thruster Toybox). */
export const ARENAS: ArenaEntry[] = [
  { id: 'thruster-toybox', label: 'Thruster Toybox', build: thrusterToybox },
  { id: 'scrapyard-greybox', label: 'Orbital Scrapyard', build: scrapyardGreybox },
  { id: 'turbine-towers', label: 'Magnetic Turbine Towers', build: turbineTowersArena },
  { id: 'gauntlet-time-trial', label: 'Gauntlet Time Trial', build: gauntletArena },
];

export const ARENA_IDS: ArenaId[] = ARENAS.map((a) => a.id);

export function createArenaDef(id: ArenaId): ArenaDef {
  return (ARENAS.find((a) => a.id === id) ?? ARENAS[0]).build();
}

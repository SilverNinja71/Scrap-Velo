import { Vector3 } from 'three';
import { testFloor } from '../src/arenas/scrapyardGreybox';
import type { ArchetypeId } from '../src/sim/archetypes';
import { neutralIntent, type BotIntent } from '../src/sim/intent';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import type { SimEvent } from '../src/sim/events';

/**
 * Bodies bump without boost-ramming (combat.ramMinSpeed = Infinity). For tests of the unbound Section 1
 * mace: a dive's body reaching the target after its mace would otherwise also score a ram.
 */
export function noRams(t: Tuning): void {
  t.combat.ramMinSpeed = Infinity;
}

export function makeWorld(archetypes: ArchetypeId[] = ['strider', 'strider'], tweak?: (t: Tuning) => void): World {
  const t = defaultTuning();
  tweak?.(t);
  const w = new World(testFloor(), t);
  archetypes.forEach((a, i) => w.addBot(a, i));
  return w;
}

export type IntentFn = (tick: number, intents: BotIntent[]) => void;

/** Steps `n` ticks; `fn` fills intents each tick. Returns all events raised. */
export function run(w: World, n: number, fn?: IntentFn): SimEvent[] {
  const intents = w.bots.map(() => neutralIntent());
  const events: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    for (const it of intents) {
      it.jet = it.boost = it.dash = it.grapple = it.mace = it.defense = it.dodge = false;
      it.reel = 0;
      it.move.set(0, 0, 0);
    }
    fn?.(i, intents);
    w.step(intents);
    events.push(...w.events);
  }
  return events;
}

export function placeBot(w: World, id: number, pos: [number, number, number], vel: [number, number, number] = [0, 0, 0]) {
  const b = w.bots[id];
  b.pos.set(...pos);
  b.prevPos.copy(b.pos);
  b.vel.set(...vel);
  b.grounded = false;
  b.mace.pos.copy(b.pos);
  b.mace.prevPos.copy(b.pos);
}

export const aimAt = (from: Vector3, to: Vector3) => to.clone().sub(from).normalize();

export const ofType = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

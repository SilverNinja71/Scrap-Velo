import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneValue, createBot } from '../src/sim/bot';
import { TICK_RATE } from '../src/sim/constants';
import { resetMace } from '../src/sim/mace';
import type { World } from '../src/sim/world';
import { aimAt, makeWorld, ofType, placeBot, run } from './helpers';

type Obj = Record<string, unknown>;

/** Not reset by a respawn: who the bot is. */
const IDENTITY = new Set(['id', 'team', 'archetype']);

/** Gives every field (at any depth) a value a fresh bot never has, so a missed reset shows up. */
function scramble(o: Obj, top = true): void {
  for (const k of Object.keys(o)) {
    if (top && IDENTITY.has(k)) continue;
    const v = o[k];
    if (v instanceof Vector3) v.set(1.25, -2.5, 3.75);
    else if (Array.isArray(v)) v.push(7);
    else if (typeof v === 'number') o[k] = v + 7.5;
    else if (typeof v === 'boolean') o[k] = !v;
    else if (typeof v === 'string') o[k] = `${v}-stale`;
    else if (v && typeof v === 'object') scramble(v as Obj, false);
  }
}

/** Every object (vectors, arrays, nested state) reachable from `o`, keyed by path. */
function objectRefs(o: unknown, path = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (o && typeof o === 'object') {
    if (path) out.set(path, o);
    if (!(o instanceof Vector3)) for (const k of Object.keys(o)) objectRefs((o as Obj)[k], `${path}.${k}`, out);
  }
  return out;
}

/** What a respawned bot must look like: a fresh bot standing at the spawn, its mace hanging beside it. */
function freshAtSpawn(w: World, id: number, spawnIndex: number) {
  const b = w.bots[id];
  const spawn = w.arena.spawns[spawnIndex % w.arena.spawns.length];
  const fresh = createBot(b.id, b.archetype, b.team);
  fresh.pos.copy(spawn.pos);
  fresh.prevPos.copy(spawn.pos);
  fresh.yaw = spawn.yaw;
  resetMace(fresh);
  return fresh;
}

describe('respawn', () => {
  it('resets every transient field to a fresh bot\'s, and keeps vectors and arrays in place', () => {
    const w = makeWorld(['strider', 'anvil']);
    const bot = w.bots[1];
    bot.team = 5;
    scramble(bot as unknown as Obj);
    const refs = objectRefs(bot);
    w.respawnBot(1, 2);
    expect(bot.team).toBe(5);
    expect(bot.archetype).toBe('anvil');
    // Field by field, at every depth, so a field added later is covered without touching this test.
    expect(cloneValue(bot)).toEqual(cloneValue(freshAtSpawn(w, 1, 2)));
    const after = objectRefs(bot);
    for (const [path, ref] of refs) expect(after.get(path), path).toBe(ref);
  });

  it('keeps Instability when asked to, and nothing else', () => {
    const w = makeWorld(['valkyrie']);
    const bot = w.bots[0];
    scramble(bot as unknown as Obj);
    bot.instability = 140;
    w.respawnBot(0, 3, false);
    const expected = freshAtSpawn(w, 0, 3);
    expected.instability = 140;
    expect(cloneValue(bot)).toEqual(cloneValue(expected));
  });

  it('a ring-out clears the EMP cooldown: the fresh spawn can snap a waiting rival\'s cable', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -15]);
    const [rival, me] = w.bots;
    run(w, 20, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(rival.pos, me.pos));
    });
    expect(rival.grapple.phase).toBe('latched');
    const snap1 = run(w, 2, (t, i) => {
      i[0].grapple = true;
      i[1].defense = t === 1;
    });
    expect(ofType(snap1, 'cableSnap')).toHaveLength(1);
    expect(me.empCooldown).toBeGreaterThan(2.9);

    // Rung out straight away, and put back in play.
    placeBot(w, 1, [0, -50, 0]);
    expect(ofType(run(w, 1), 'ringOut')).toHaveLength(1);
    w.respawnBot(1);
    expect(me.empCooldown).toBe(0);

    // The rival waits out its winch stun, then tethers the fresh spawn again.
    run(w, Math.ceil(w.tuning.defense.empWinchStun * TICK_RATE) + 2);
    run(w, 20, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(rival.pos, me.pos));
    });
    expect(rival.grapple.phase).toBe('latched');
    const snap2 = run(w, 2, (t, i) => {
      i[0].grapple = true;
      i[1].defense = t === 1;
    });
    expect(ofType(snap2, 'cableSnap')).toHaveLength(1);
    expect(rival.grapple.phase).toBe('none');
  });
});

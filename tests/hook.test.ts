import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { scrapyardGreybox, testFloor } from '../src/arenas/scrapyardGreybox';
import type { ArchetypeId } from '../src/sim/archetypes';
import type { ArenaDef } from '../src/sim/arena';
import { profileOf } from '../src/sim/bot';
import { DT, HARD_SPEED_CAP, NO_BOT, TICK_RATE } from '../src/sim/constants';
import { applyReel, grappleRange, latch, muzzle } from '../src/sim/grapple';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { aimAt, makeWorld, ofType, placeBot, run } from './helpers';

function noGravityOrDrag(t: Tuning) {
  t.movement.gravity = 0;
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
}

/** A World on a custom arena, bots added at the given spawns. */
function worldOn(def: ArenaDef, archetypes: ArchetypeId[], tweak?: (t: Tuning) => void): World {
  const t = defaultTuning();
  tweak?.(t);
  const w = new World(def, t);
  archetypes.forEach((a, i) => w.addBot(a, i));
  return w;
}

/** Holds RT for `n` ticks, aiming bot `shooter` at bot `target` (from its muzzle) every tick. */
function hookAt(w: World, shooter: number, target: number, n = 40) {
  const m = new Vector3();
  return run(w, n, (_t, i) => {
    i[shooter].grapple = true;
    muzzle(w.bots[shooter], m);
    i[shooter].aim.copy(w.bots[target].pos).sub(m).normalize();
  });
}

describe('the hook is swept against the arena every tick', () => {
  /** Greybox: a Strider on the barge-0 spawn; a rival Strider grinding the reactor spiral from rail point `k`. */
  function reactorGrinder(k: number) {
    const w = new World(scrapyardGreybox(), defaultTuning());
    w.addBot('strider', 0);
    w.addBot('strider', 4);
    const rival = w.bots[1];
    const rail = w.arena.rails[0];
    rival.rail.id = rail.id;
    rival.rail.s = rail.cumulative[k + 2]; // points 0 and 1 are the feeder
    rival.rail.speed = w.tuning.heat.railTargetSpeed;
    rail.pointAt(rival.rail.s, rival.pos);
    rival.pos.y += profileOf(rival).radius + 0.2;
    rival.prevPos.copy(rival.pos);
    run(w, 1);
    return w;
  }

  it('a rival who grinds behind the reactor mid-flight is not latched through it: the hook sticks to the reactor', () => {
    for (const k of [8, 9, 10]) {
      const w = reactorGrinder(k);
      const [attacker, rival] = w.bots;
      const reactor = w.arena.colliders.findIndex((c) => c.tag === 'reactor');
      const events = hookAt(w, 0, 1);
      // In plain view when fired...
      expect(ofType(events, 'grappleFire').map((e) => e.targetBot), `k=${k}`).toEqual([rival.id]);
      const latches = ofType(events, 'grappleLatch');
      expect(latches.map((e) => e.targetBot), `k=${k}`).toEqual([NO_BOT]);
      // ...but the column got in the way, and it is metal.
      expect(attacker.grapple.collider).toBe(reactor);
      expect(Math.hypot(latches[0].point.x, latches[0].point.z)).toBeCloseTo(3.5, 6);
      expect(latches[0].length).toBeCloseTo(attacker.pos.distanceTo(latches[0].point), 0);
    }
  });

  it('a rival who drops behind a wall mid-flight is not latched through it: the hook sticks to the wall', () => {
    for (const z0 of [22, 23, 24]) {
      const w = makeWorld(['valkyrie', 'strider'], noGravityOrDrag);
      placeBot(w, 0, [15, 1, 10]);
      placeBot(w, 1, [64, 4, z0], [0, 0, -20]); // flies behind the x = 60 wall
      const events = hookAt(w, 0, 1);
      expect(ofType(events, 'grappleFire').map((e) => e.targetBot), `z0=${z0}`).toEqual([1]);
      const latches = ofType(events, 'grappleLatch');
      expect(latches.map((e) => e.targetBot), `z0=${z0}`).toEqual([NO_BOT]);
      expect(w.bots[0].grapple.collider).toBe(2);
      expect(latches[0].point.x).toBeCloseTo(59.5, 6);
    }
  });

  it('non-metal in the way makes the hook miss', () => {
    const def = testFloor();
    def.colliders[2].metallic = false; // the wall
    const w = worldOn(def, ['valkyrie', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [15, 1, 10]);
    placeBot(w, 1, [64, 4, 23], [0, 0, -20]);
    const events = hookAt(w, 0, 1);
    expect(ofType(events, 'grappleFire').map((e) => e.targetBot)).toEqual([1]);
    expect(ofType(events, 'grappleLatch')).toHaveLength(0);
    expect(ofType(events, 'grappleMiss')).toHaveLength(1);
    expect(w.bots[0].grapple.phase).toBe('none');
  });

  it('an empty shot stops at the first non-metal (a miss there) instead of flying through it', () => {
    const def = testFloor();
    def.colliders[2].metallic = false;
    const w = worldOn(def, ['strider'], noGravityOrDrag);
    placeBot(w, 0, [40, 5, 0]);
    const missAt: { tick: number; x: number }[] = [];
    w.onType('grappleMiss', () => missAt.push({ tick: w.tick, x: w.bots[0].grapple.hookPos.x }));
    const events = run(w, TICK_RATE / 2, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.set(1, 0, 0); // at the non-metal wall 19.5 m away
    });
    expect(ofType(events, 'grappleFire').map((e) => e.targetBot)).toEqual([NO_BOT]);
    expect(missAt).toHaveLength(1);
    expect(missAt[0].x).toBeCloseTo(59.5, 6);
    // 19.5 m at 220 m/s is 11 ticks; flying out to full range would take 26.
    expect(missAt[0].tick).toBeLessThanOrEqual(Math.ceil(19.5 / (w.tuning.grapple.hookSpeed * DT)) + 1);
  });

  it('an empty shot latches the first metal it meets (a barrier restored while it flies)', () => {
    const w = makeWorld(['strider'], noGravityOrDrag);
    placeBot(w, 0, [0, 5, -30]);
    w.broken[1] = true; // the barrier at z = -60 is down: nothing magnetic ahead
    const events = run(w, TICK_RATE / 2, (t, i) => {
      if (t === 5) w.broken[1] = false; // ...and back up (a sandbox reset) while the hook flies
      i[0].grapple = true;
      i[0].aim.set(0, 0, -1);
    });
    expect(ofType(events, 'grappleFire').map((e) => e.targetBot)).toEqual([NO_BOT]);
    const latches = ofType(events, 'grappleLatch');
    expect(latches).toHaveLength(1);
    expect(w.bots[0].grapple.collider).toBe(1);
    expect(latches[0].point.z).toBeCloseTo(-59.7, 6);
  });

  it('the sweep stops one body radius short of a rival: a rival at a wall, even one sunk into it, still latches', () => {
    const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [20, 8, 0]);
    placeBot(w, 1, [58.45, 1.05, 3]); // standing on the floor, its back to the wall
    const events = hookAt(w, 0, 1);
    expect(ofType(events, 'grappleLatch').map((e) => e.targetBot)).toEqual([1]);

    // Frozen mid-impact with its centre inside the 1 m wall: the hook reaches its body before the wall's
    // face, so the wall within one radius of the centre does not count (targeting stops one radius short too).
    const w2 = makeWorld(['strider', 'strider'], noGravityOrDrag);
    placeBot(w2, 0, [75, 5, 0]);
    placeBot(w2, 1, [60.3, 5, 0]);
    w2.bots[1].hitstop = 0.5;
    const events2 = hookAt(w2, 0, 1);
    expect(ofType(events2, 'grappleFire').map((e) => e.targetBot)).toEqual([1]);
    expect(ofType(events2, 'grappleLatch').map((e) => e.targetBot)).toEqual([1]);
  });
});

describe('direct-ray targeting needs a clear line to the rival', () => {
  it('a rival half behind a wall: the reticle names what the hook really does, never the hidden rival', () => {
    // The aim skims just over the x = 60 wall's top (y 10) and touches the rival's 1.2× sphere, but the line
    // from the muzzle to the rival's centre runs into the wall.
    for (const ry of [9.0, 9.4, 9.8]) {
      const w = makeWorld();
      placeBot(w, 0, [52, 10, 0]);
      placeBot(w, 1, [62, ry, 0]);
      w.bots[0].invuln = w.bots[1].invuln = 0;
      const aim = new Vector3(1, 0, 0);
      const t = w.grappleTarget(0, aim);
      expect(t?.bot ?? NO_BOT, `y ${ry}`).toBe(NO_BOT);
      const events = run(w, 30, (_t, i) => {
        i[0].aim.copy(aim);
        i[0].grapple = true;
      });
      const gs = w.bots[0].grapple;
      expect(ofType(events, 'grappleFire')[0].targetBot, `y ${ry}`).toBe(NO_BOT);
      expect(ofType(events, 'grappleLatch').filter((l) => l.targetBot === 1), `y ${ry}`).toEqual([]);
      if (!t) {
        // Nothing under the reticle: the shot flies out over the wall and comes back empty.
        expect(ofType(events, 'grappleMiss'), `y ${ry}`).toHaveLength(1);
      } else {
        expect(gs.phase, `y ${ry}`).toBe('latched');
        expect(gs.collider, `y ${ry}`).toBe(t.collider);
      }
    }
  });

  it('a rival fully exposed above the wall is still latched as a bot', () => {
    const w = makeWorld();
    placeBot(w, 0, [52, 10, 0]);
    placeBot(w, 1, [62, 12, 0]);
    w.bots[0].invuln = w.bots[1].invuln = 0;
    const aim = aimAt(muzzle(w.bots[0]), w.bots[1].pos);
    const t = w.grappleTarget(0, aim)!;
    expect(t.kind).toBe('bot');
    expect(t.bot).toBe(1);
    run(w, 20, (_t, i) => {
      i[0].aim.copy(aim);
      i[0].grapple = true;
    });
    expect(w.bots[0].grapple.phase).toBe('latched');
    expect(w.bots[0].grapple.targetBot).toBe(1);
  });
});

describe('a latch never reaches past the grapple range', () => {
  const STEP_CAP = HARD_SPEED_CAP * DT;

  it('firing at an anchor near max range while flying away misses or latches with no pop', () => {
    let latched = 0;
    let missed = 0;
    for (const d of [40, 41, 42, 43, 44, 45.5]) {
      for (const v of [10, 15, 20, 25]) {
        const w = makeWorld(['strider'], noGravityOrDrag);
        placeBot(w, 0, [d, 30, 0], [v, 0, 0]);
        const bot = w.bots[0];
        const anchor = w.arena.anchors[0];
        let maxStep = 0;
        const events = run(w, TICK_RATE / 2, (_t, i) => {
          i[0].grapple = true;
          i[0].aim.copy(aimAt(muzzle(bot), anchor));
          maxStep = Math.max(maxStep, bot.pos.distanceTo(bot.prevPos));
        });
        maxStep = Math.max(maxStep, bot.pos.distanceTo(bot.prevPos));
        expect(maxStep, `${d} m, ${v} m/s`).toBeLessThanOrEqual(STEP_CAP);
        for (const l of ofType(events, 'grappleLatch')) {
          expect(l.length).toBeLessThanOrEqual(grappleRange(w, bot) + profileOf(bot).radius * 0.4);
        }
        latched += ofType(events, 'grappleLatch').length;
        missed += ofType(events, 'grappleMiss').length;
      }
    }
    expect(latched).toBeGreaterThan(0);
    expect(missed).toBeGreaterThan(0);
  });

  it('hooking a fleeing rival near max range misses or latches with no pop for either bot', () => {
    // The miss / latch boundary sits between 8 and 10 m/s with the default tuning: both outcomes are covered.
    let latched = 0;
    let missed = 0;
    for (const v of [0, 5, 8, 10, 15, 20]) {
      const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -45.5], [0, 0, -v]);
      let maxStep = 0;
      // The cable takes the real gap as its length: one shorter than the gap would pop both bots together.
      w.onType('grappleLatch', (e) => {
        expect(e.length, `${v} m/s`).toBeGreaterThanOrEqual(w.bots[0].pos.distanceTo(w.bots[1].pos) - 1e-9);
      });
      const events = run(w, TICK_RATE / 2, (_t, i) => {
        i[0].grapple = true;
        i[0].aim.copy(aimAt(muzzle(w.bots[0]), w.bots[1].pos));
        for (const b of w.bots) maxStep = Math.max(maxStep, b.pos.distanceTo(b.prevPos));
      });
      for (const b of w.bots) maxStep = Math.max(maxStep, b.pos.distanceTo(b.prevPos));
      expect(maxStep, `${v} m/s`).toBeLessThanOrEqual(STEP_CAP);
      latched += ofType(events, 'grappleLatch').length;
      missed += ofType(events, 'grappleMiss').length;
    }
    expect(latched).toBeGreaterThan(0);
    expect(missed).toBeGreaterThan(0);
  });

  it('a target the reticle accepts at max range latches when nothing moves, even straight overhead', () => {
    // The range is measured from the muzzle (0.4 radii above the centre), as targeting measures it.
    const def = testFloor();
    def.anchors.push([0, 100, 0]);
    const w = worldOn(def, ['strider'], noGravityOrDrag);
    const bot = w.bots[0];
    const range = grappleRange(w, bot);
    placeBot(w, 0, [0, 100 - (range - 0.05) - profileOf(bot).radius * 0.4, 0]);
    const events = run(w, TICK_RATE / 2, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.set(0, 1, 0);
    });
    const latches = ofType(events, 'grappleLatch');
    expect(latches).toHaveLength(1);
    // The cable is as long as the bot really is from the anchor: a little past range, and no snap.
    expect(latches[0].length).toBeCloseTo(range - 0.05 + profileOf(bot).radius * 0.4, 9);
    expect(latches[0].length).toBeGreaterThan(range);
  });

  it('latch() takes the real distance as the cable length, with no clamp to range', () => {
    const w = makeWorld(['strider'], noGravityOrDrag);
    placeBot(w, 0, [48, 30, 0]);
    const bot = w.bots[0];
    bot.grapple.point.set(0, 30, 0);
    latch(w, bot);
    expect(bot.grapple.length).toBeCloseTo(48, 9);
    // Nothing moves on the next tick.
    run(w, 1, (_t, i) => (i[0].grapple = true));
    expect(bot.pos.x).toBeCloseTo(48, 9);
  });

  it('paying out a cable latched past range keeps its length; below range it still stops at range', () => {
    const w = makeWorld(['strider'], noGravityOrDrag);
    placeBot(w, 0, [47, 30, 0]);
    const bot = w.bots[0];
    bot.grapple.point.set(0, 30, 0);
    latch(w, bot);
    applyReel(w, bot, -1);
    expect(bot.grapple.length).toBeCloseTo(47, 9);

    placeBot(w, 0, [30, 30, 0]);
    latch(w, bot);
    for (let k = 0; k < TICK_RATE * 3; k++) applyReel(w, bot, -1);
    expect(bot.grapple.length).toBeCloseTo(grappleRange(w, bot), 9);
  });
});

describe('grapple targeting does not depend on bot ids', () => {
  /** Shooter aims straight ahead (-z); the rival starts 11.4° off the aim and leaves the 12° cone at 60 m/s. */
  function crossingShot(shooter: 0 | 1) {
    const target = 1 - shooter;
    const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
    placeBot(w, shooter, [0, 20, 0]);
    placeBot(w, target, [4, 20, -20], [60, 0, 0]);
    const events = run(w, 2, (_t, i) => {
      i[shooter].grapple = true;
      i[shooter].aim.set(0, 0, -1);
    });
    return { fired: ofType(events, 'grappleFire').map((e) => e.targetBot), target };
  }

  it('rivals are read where they stood when the tick began, so a lower id moving first changes nothing', () => {
    const a = crossingShot(0);
    const b = crossingShot(1);
    expect(a.fired).toEqual([a.target]);
    expect(b.fired).toEqual([b.target]);
  });

  it('the HUD query between ticks names what a press on the next tick fires at', () => {
    for (const shooter of [0, 1] as const) {
      const target = 1 - shooter;
      const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
      placeBot(w, shooter, [0, 20, 0]);
      // Outside the cone now, inside it after one tick: the reticle must follow the rival as it is.
      placeBot(w, target, [4.6, 20, -20], [-60, 0, 0]);
      const aim = new Vector3(0, 0, -1);
      expect(w.grappleTarget(shooter, aim)).toBeNull();
      run(w, 1, (_t, i) => i[shooter].aim.copy(aim));
      const shown = w.grappleTarget(shooter, aim);
      expect(shown?.bot, `shooter ${shooter}`).toBe(target);
      const events = run(w, 1, (_t, i) => {
        i[shooter].grapple = true;
        i[shooter].aim.copy(aim);
      });
      expect(ofType(events, 'grappleFire').map((e) => e.targetBot), `shooter ${shooter}`).toEqual([target]);
    }
  });
});

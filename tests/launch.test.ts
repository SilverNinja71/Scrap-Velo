import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { addLaunch } from '../src/sim/combat';
import { HARD_SPEED_CAP, mph, NO_BOT, TICK_RATE } from '../src/sim/constants';
import type { SimEventOf } from '../src/sim/events';
import { latch } from '../src/sim/grapple';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import type { World, WorldSnapshot } from '../src/sim/world';
import { makeWorld, noRams, ofType, placeBot, run } from './helpers';

type HitEvent = SimEventOf<'hit'>;

function noGravityOrDrag(t: Tuning) {
  t.movement.gravity = 0;
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
}

/**
 * The launch rule: cancel the part of `vel` that opposes the launch (for a hit or shockwave launch no
 * more than the launch's own strength; a clash-only launch cancels all of it), then add the launch.
 */
function afterLaunch(vel: Vector3, launch: Vector3, clashOnly = false): Vector3 {
  const d = launch.clone().normalize();
  const vd = vel.dot(d);
  const out = vel.clone();
  if (vd < 0) out.addScaledVector(d, clashOnly ? -vd : Math.min(-vd, launch.length()));
  return out.add(launch);
}

const launchOf = (h: HitEvent) => h.dir.clone().multiplyScalar(h.knockback);

function expectVec(actual: Vector3, expected: Vector3, digits = 6) {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
  expect(actual.z).toBeCloseTo(expected.z, digits);
}

/** Records a bot's velocity at the end of the tick its pending launch is applied. */
function releaseWatcher(w: World, id: number) {
  const r = { tick: -1, vel: new Vector3(), pending: false };
  return {
    r,
    /** Call at the top of every run() callback. */
    poll() {
      const b = w.bots[id];
      if (r.pending && !b.hasPendingLaunch && r.tick < 0) {
        r.tick = w.tick;
        r.vel.copy(b.vel);
      }
      r.pending = b.hasPendingLaunch;
    },
  };
}

/**
 * Bot 0 chases bot 1 (flying -z at `v0`) 2 m/s faster and taps it with one swing, a standing-speed hit.
 * `offset` moves the chaser sideways / up so the bodies never touch. No gravity or drag.
 */
function chaseTap(v0: number, offset: [number, number]) {
  const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
  placeBot(w, 0, [offset[0], 20 + offset[1], 0], [0, 0, -(v0 + 2)]);
  placeBot(w, 1, [0, 20, -2.8], [0, 0, -v0]);
  const target = w.bots[1];
  const before = target.vel.clone();
  const watch = releaseWatcher(w, 1);
  const events = run(w, 40, (t, i) => {
    watch.poll();
    i[0].aim.set(0, 0, -1);
    i[0].mace = t === 1;
  });
  return { w, target, hits: ofType(events, 'hit'), before, release: watch.r };
}

describe('a launch changes the target velocity instead of replacing it', () => {
  it('a standing-speed tap barely nudges a fast target: it keeps its own motion', () => {
    for (const v0 of [0, 15, 30]) {
      const { hits, before, release } = chaseTap(v0, [0, 2.5]);
      expect(hits).toHaveLength(1);
      expect(hits[0].speedMph).toBeLessThan(15);
      expect(release.tick).toBeGreaterThan(0);
      expectVec(release.vel, afterLaunch(before, launchOf(hits[0])));
      // A target at rest still leaves with exactly the launch.
      if (v0 === 0) expect(release.vel.length()).toBeCloseTo(hits[0].knockback, 6);
      else expect(release.vel.length()).toBeGreaterThan(v0);
    }
  });

  it('only motion against the launch is cancelled, and no more of it than the launch is strong', () => {
    const { hits, before, release } = chaseTap(30, [2.5, 0]);
    expect(hits).toHaveLength(1);
    const d = hits[0].dir;
    const kb = hits[0].knockback;
    // This swing launches partly against the target's own motion, faster than the launch is strong: the
    // launch cancels as much of that component as it is strong, then adds itself. The rest is untouched.
    expect(-before.dot(d)).toBeGreaterThan(kb);
    expectVec(release.vel, afterLaunch(before, launchOf(hits[0])));
    expect(release.vel.dot(d)).toBeCloseTo(before.dot(d) + 2 * kb, 6);
    expect(release.vel.distanceTo(before)).toBeCloseTo(2 * kb, 6);
    expect(release.vel.length()).toBeGreaterThan(25);
  });

  it('a clash push is a velocity change too: it stops the closing motion and pushes the bots apart', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0], [0, 0, -15]);
    placeBot(w, 1, [0, 20, -10], [0, 0, 15]);
    let swung = false;
    let pushes: Vector3[] = [];
    let before: Vector3[] = [];
    w.onType('clash', () => {
      pushes = w.bots.map((b) => b.pendingLaunch.clone());
      before = w.bots.map((b) => b.vel.clone());
    });
    const watch = [releaseWatcher(w, 0), releaseWatcher(w, 1)];
    run(w, TICK_RATE / 2, (_t, i) => {
      watch.forEach((x) => x.poll());
      i[0].aim.set(0, 0, -1);
      i[1].aim.set(0, 0, 1);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 7.5) i[0].mace = i[1].mace = swung = true;
    });
    expect(pushes).toHaveLength(2);
    for (const id of [0, 1]) {
      expect(watch[id].r.tick).toBeGreaterThan(0);
      // Drag is on, so allow for one tick of it.
      expectVec(watch[id].r.vel, afterLaunch(before[id], pushes[id], true), 1);
    }
    expect(watch[0].r.vel.z).toBeGreaterThan(10);
    expect(watch[1].r.vel.z).toBeLessThan(-10);
  });
});

describe('launches that land during a freeze add up', () => {
  /** Bot 0 dives at 75 mph into bot 1 (at rest); bot 2 stands beside it and taps it during the freeze. */
  function tapDuringFreeze() {
    const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [0, 20, 0], [0, 0, -mph(75)]);
    placeBot(w, 1, [0, 20, -12]);
    placeBot(w, 2, [2.5, 20, -14.5]);
    const victim = w.bots[1];
    const hits: { e: HitEvent; tick: number; pending: Vector3 }[] = [];
    w.onType('hit', (e) => hits.push({ e, tick: w.tick, pending: victim.pendingLaunch.clone() }));
    const watch = releaseWatcher(w, 1);
    let divePress = -1;
    run(w, 70, (t, i) => {
      watch.poll();
      i[0].aim.set(0, 0, -1);
      i[2].aim.set(0, 0, -1);
      if (divePress < 0 && w.bots[0].pos.distanceTo(victim.pos) < 5) {
        i[0].mace = true;
        divePress = t;
      }
      i[2].mace = divePress >= 0 && t === divePress + 3;
    });
    return { w, victim, hits, release: watch.r };
  }

  it('a tap during another hit\'s freeze adds to the stored launch; the stronger launch keeps the kill credit', () => {
    const { victim, hits, release } = tapDuringFreeze();
    expect(hits.map((h) => h.e.attacker)).toEqual([0, 2]);
    const [dive, tap] = hits;
    // The tap really landed inside the dive's freeze.
    expect(tap.tick).toBeGreaterThan(dive.tick);
    expect(release.tick).toBeGreaterThan(tap.tick);
    expect(tap.e.speedMph).toBeLessThan(15);
    expect(dive.e.knockback).toBeGreaterThan(20);
    const sum = launchOf(dive.e).add(launchOf(tap.e));
    expectVec(tap.pending, sum);
    // The victim was at rest, so it leaves with exactly the merged launch.
    expectVec(release.vel, sum);
    expect(release.vel.length()).toBeGreaterThan(dive.e.knockback - tap.e.knockback);
    expect(victim.lastHitBy).toBe(0);
    expect(victim.lastHitTick).toBe(dive.tick);
  });

  it('addLaunch merges, clamps to the speed cap and hands kill credit to the stronger launch', () => {
    const w = makeWorld(['strider', 'strider', 'strider', 'strider']);
    const v = w.bots[3];
    const credit = () => [v.lastHitBy, v.lastHitTick];
    w.tick = 10;
    addLaunch(w, v, new Vector3(0, 0, -20), 0, 'hit');
    expect(v.hasPendingLaunch).toBe(true);
    expect(v.pendingLaunchHit).toBe(true);
    expect(credit()).toEqual([0, 10]);
    w.tick = 11;
    addLaunch(w, v, new Vector3(5, 0, 0), 1, 'hit'); // weaker: adds, but no credit
    expectVec(v.pendingLaunch, new Vector3(5, 0, -20));
    expect(credit()).toEqual([0, 10]);
    addLaunch(w, v, new Vector3(0, 30, 0), 2, 'shockwave'); // at least as strong as what waits: takes credit
    expect(credit()).toEqual([2, 11]);
    addLaunch(w, v, new Vector3(0, 70, 0), NO_BOT, 'clash'); // clashes never take credit; the sum is clamped
    expect(credit()).toEqual([2, 11]);
    expect(v.pendingLaunch.length()).toBeCloseTo(HARD_SPEED_CAP, 9);

    // A clash push alone carries no credit, so any hit merging into it takes the credit.
    const u = w.bots[2];
    addLaunch(w, u, new Vector3(14, 4, 0), NO_BOT, 'clash');
    expect(u.pendingLaunchHit).toBe(false);
    expect(u.lastHitBy).toBe(NO_BOT);
    addLaunch(w, u, new Vector3(0, 0, 3), 1, 'hit');
    expect(u.pendingLaunchHit).toBe(true);
    expect(u.lastHitBy).toBe(1);
  });

  it('snapshot / restore in the middle of a merged freeze replays bit-identically', () => {
    const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [0, 20, 0], [0, 0, -mph(75)]);
    placeBot(w, 1, [0, 20, -12]);
    placeBot(w, 2, [2.5, 20, -14.5]);
    let divePress = -1;
    const held: { snap: WorldSnapshot | null } = { snap: null };
    let tapTick = -1;
    w.onType('hit', (e) => {
      if (e.attacker === 2) tapTick = w.tick;
    });
    run(w, 70, (t, i) => {
      i[0].aim.set(0, 0, -1);
      i[2].aim.set(0, 0, -1);
      if (divePress < 0 && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) {
        i[0].mace = true;
        divePress = t;
      }
      i[2].mace = divePress >= 0 && t === divePress + 3;
      if (tapTick > 0 && !held.snap) held.snap = w.snapshot();
    });
    expect(held.snap).not.toBeNull();
    const s = held.snap!;
    expect(s.bots[1].hasPendingLaunch).toBe(true);
    w.restore(s);
    run(w, 90);
    const end1 = JSON.stringify(w.snapshot());
    w.restore(s);
    run(w, 90);
    expect(JSON.stringify(w.snapshot())).toBe(end1);
  });
});

describe('a launch stored with zero hit-stop', () => {
  it('a clash with clashHitstop = 0 pushes both bots apart on the next tick and leaves nothing stale', () => {
    const w = makeWorld(['strider', 'strider'], (t) => {
      t.movement.gravity = 0;
      t.combat.clashHitstop = 0;
    });
    placeBot(w, 0, [0, 20, 0], [0, 0, -15]);
    placeBot(w, 1, [0, 20, -10], [0, 0, 15]);
    let swung = false;
    let clashTick = -1;
    w.onType('clash', () => (clashTick = w.tick));
    let checked = false;
    run(w, 40, (_t, i) => {
      i[0].aim.set(0, 0, -1);
      i[1].aim.set(0, 0, 1);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 7.5) i[0].mace = i[1].mace = swung = true;
      if (clashTick > 0 && w.tick === clashTick + 1) {
        checked = true;
        expect(w.bots[0].vel.z).toBeGreaterThan(10);
        expect(w.bots[1].vel.z).toBeLessThan(-10);
      }
    });
    expect(clashTick).toBeGreaterThan(0);
    expect(checked).toBe(true);
    expect(w.bots[0].hasPendingLaunch).toBe(false);
    expect(w.bots[1].hasPendingLaunch).toBe(false);

    // Later, the same bot lands a dive. After that freeze it keeps diving: no stale clash push resurfaces.
    placeBot(w, 0, [0, 20, 30], [0, 0, -mph(85)]);
    placeBot(w, 1, [0, 20, 18]);
    swung = false;
    let hitTick = -1;
    w.onType('hit', () => (hitTick = w.tick));
    run(w, 40, (_t, i) => {
      i[0].aim.set(0, 0, -1);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) i[0].mace = swung = true;
    });
    expect(hitTick).toBeGreaterThan(0);
    expect(w.bots[0].hitstop).toBe(0);
    expect(w.bots[0].hasPendingLaunch).toBe(false);
    expect(w.bots[0].vel.z).toBeLessThan(-20);
  });
});

describe('launches knock a grinder off its rail', () => {
  it('a light hit (no knock-off) still moves a grinder: it leaves the rail with rail speed plus the launch', () => {
    const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]); // grinds the test floor's straight rail along +x
    placeBot(w, 1, [0, 2.25, 36], [14, 0, 0]); // flies alongside, out of snap range
    const grinder = w.bots[0];
    let railVel = new Vector3();
    w.onType('hit', () => (railVel = grinder.vel.clone()));
    const watch = releaseWatcher(w, 0);
    const events = run(w, 30, (t, i) => {
      watch.poll();
      i[1].aim.set(1, 0, 0);
      i[1].mace = t === 10;
      if (watch.r.tick === w.tick) expect(grinder.rail.id).toBe(-1);
    });
    const hits = ofType(events, 'hit');
    expect(hits).toHaveLength(1);
    expect(railVel.x).toBeGreaterThan(15);
    expect(ofType(events, 'railEnd').filter((e) => e.bot === 0)).toHaveLength(1);
    expect(watch.r.tick).toBeGreaterThan(0);
    expectVec(watch.r.vel, afterLaunch(railVel, launchOf(hits[0])));
    // Too light to knock the grinder off on contact: the launch itself takes it off when it lands.
    expect(hits[0].knockback).toBeLessThan(w.tuning.combat.knockOffSpeed);
  });

  it('a clash pushes a grinder off its rail', () => {
    const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]); // grinder
    placeBot(w, 1, [12, 2.3, 40]); // rival hovering ahead on the rail line
    const events = run(w, 60, (t, i) => {
      i[0].aim.set(1, 0, 0);
      i[1].aim.set(-1, 0, 0);
      i[0].mace = i[1].mace = t === 15;
    });
    expect(ofType(events, 'clash')).toHaveLength(1);
    expect(ofType(events, 'railEnd').filter((e) => e.bot === 0)).toHaveLength(1);
    expect(w.bots[0].rail.id).toBe(-1);
    // Pushed back the way it came.
    expect(w.bots[0].vel.x).toBeLessThan(0);
  });

  it('a parry pushes a grinder off its rail: the recoil survives the freeze', () => {
    const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
    placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]); // grinder
    placeBot(w, 1, [16, 2.3, 40]); // defender hovering ahead on the rail line
    let swung = false;
    const events = run(w, 90, (_t, i) => {
      const gap = w.bots[1].pos.x - w.bots[0].pos.x;
      i[0].aim.set(1, 0, 0);
      i[1].aim.set(-1, 0, 0);
      i[1].defense = gap < 8;
      if (!swung && gap < 6) i[0].mace = swung = true;
    });
    expect(ofType(events, 'parry')).toHaveLength(1);
    expect(ofType(events, 'railEnd').filter((e) => e.bot === 0)).toHaveLength(1);
    expect(w.bots[0].rail.id).toBe(-1);
    expect(w.bots[0].vel.x).toBeLessThan(0); // still recoiling after the freeze
  });

  it('a shockwave pushes a grinding bystander off its rail', () => {
    const w = makeWorld(['strider', 'strider', 'strider'], (t) => {
      noGravityOrDrag(t);
      t.heat.railAccel = 0;
    });
    placeBot(w, 2, [2, 2.3, 40], [8, 0, 0]); // grinder at a steady 8 m/s
    placeBot(w, 1, [4, 2.3, 46]); // target hovering beside the rail
    placeBot(w, 0, [16, 2.3, 46], [-mph(90), 0, 0]); // diver flying parallel to the rail
    let swung = false;
    const events = run(w, 60, (_t, i) => {
      i[0].aim.set(-1, 0, 0);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) i[0].mace = swung = true;
    });
    const sw = ofType(events, 'shockwave');
    expect(sw).toHaveLength(1);
    expect(sw[0].affected).toContain(2);
    expect(ofType(events, 'railEnd').filter((e) => e.bot === 2)).toHaveLength(1);
    expect(w.bots[2].rail.id).toBe(-1);
    // Pushed away from the impact (toward -z), off the rail line.
    expect(w.bots[2].vel.z).toBeLessThan(-1);
  });
});

describe('shockwave', () => {
  /**
   * Bot 0 dives at 90 mph into bot 1; bot 2 hovers about 3 m from the impact. No gravity or drag.
   * `afterWave` is the bystander's velocity one tick after the wave (its push has landed by then).
   */
  function shockwaveScene(bystanderInstability: number, setup?: (w: World) => void, ticks = 40) {
    // Mace only: the diver's body following its strike would otherwise also score a boost-ram.
    const w = makeWorld(['strider', 'strider', 'strider'], (t) => {
      noGravityOrDrag(t);
      noRams(t);
    });
    placeBot(w, 0, [0, 20, 0], [0, 0, -mph(90)]);
    placeBot(w, 1, [0, 20, -12]);
    placeBot(w, 2, [2.5, 20, -13.5]);
    const by = w.bots[2];
    by.instability = bystanderInstability;
    setup?.(w);
    let swung = false;
    let waveTick = -1;
    let hitstunAtWave = -1;
    const afterWave = new Vector3();
    w.onType('shockwave', () => {
      waveTick = w.tick;
      hitstunAtWave = by.hitstun;
    });
    const events = run(w, ticks, (_t, i) => {
      if (waveTick > 0 && w.tick === waveTick + 1) afterWave.copy(by.vel);
      i[0].aim.set(0, 0, -1);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) i[0].mace = swung = true;
    });
    expect(ofType(events, 'hit').map((h) => h.target)).toEqual([1]);
    const sw = ofType(events, 'shockwave');
    expect(sw).toHaveLength(1);
    expect(sw[0].affected).toContain(2);
    return { w, by, events, gain: by.instability - bystanderInstability, hitstunAtWave, afterWave };
  }

  it('Instability amplifies the push exactly like a direct hit, and the push sets hit-stun', () => {
    const fresh = shockwaveScene(0);
    const cooked = shockwaveScene(150);
    expect(cooked.gain).toBeCloseTo(fresh.gain, 9);
    const g = fresh.w.tuning.combat.knockbackGrowth;
    const growth = (start: number) => 1 + ((start + fresh.gain) / 100) * g;
    // Both bystanders started at rest, so their velocity after the wave is the push.
    const push0 = fresh.afterWave.length();
    const push150 = cooked.afterWave.length();
    expect(push150 / push0).toBeCloseTo(growth(150) / growth(0), 6);
    expect(push150).toBeGreaterThan(2 * push0);
    expect(fresh.hitstunAtWave).toBeCloseTo(push0 * fresh.w.tuning.combat.hitstunPerMps, 6);
    expect(cooked.hitstunAtWave).toBeCloseTo(push150 * cooked.w.tuning.combat.hitstunPerMps, 6);
    // A shockwave push is a launch: a fast one counts toward barrier breaks.
    expect(cooked.by.launched).toBe(true);
  });

  it('a push above knockOffSpeed knocks the bystander off its grapple; a weaker one does not', () => {
    const latched = (w: World) => {
      const by = w.bots[2];
      by.grapple.point.set(0, 30, 0);
      by.grapple.targetBot = NO_BOT;
      latch(w, by);
    };
    // The push does not depend on the cable, so measure it without one.
    const ko = defaultTuning().combat.knockOffSpeed;
    expect(shockwaveScene(0).afterWave.length()).toBeLessThan(ko);
    expect(shockwaveScene(150).afterWave.length()).toBeGreaterThan(ko);
    expect(shockwaveScene(0, latched).by.grapple.phase).toBe('latched');
    expect(shockwaveScene(150, latched).by.grapple.phase).toBe('none');
  });

  it('a shockwave on a frozen bystander adds to the launch it is waiting for', () => {
    const push = shockwaveScene(0).afterWave;
    const stored = new Vector3(6, 0, 0);
    const frozen = shockwaveScene(
      0,
      (w) => {
        const by = w.bots[2];
        by.hitstop = 0.4; // still frozen when the wave hits (about 0.28 s in)
        by.pendingLaunch.copy(stored);
        by.hasPendingLaunch = true;
      },
      60,
    );
    expect(frozen.by.hitstop).toBe(0);
    expect(frozen.by.hasPendingLaunch).toBe(false);
    expectVec(frozen.by.vel, stored.clone().add(push));
  });

  it('hits use the knockOffSpeed tunable too', () => {
    const tapLatchedTarget = (knockOffSpeed: number) => {
      const w = makeWorld(['strider', 'strider'], (t) => {
        t.movement.gravity = 0;
        t.combat.knockOffSpeed = knockOffSpeed;
      });
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -2.8]);
      const target = w.bots[1];
      target.grapple.point.set(0, 30, 0);
      latch(w, target);
      const events = run(w, 40, (t, i) => {
        i[0].aim.set(0, 0, -1);
        i[0].mace = t === 1;
      });
      return { hit: ofType(events, 'hit')[0], phase: target.grapple.phase };
    };
    const normal = tapLatchedTarget(15);
    expect(normal.hit.knockback).toBeLessThan(15);
    expect(normal.phase).toBe('latched');
    const touchy = tapLatchedTarget(1);
    expect(touchy.hit.knockback).toBeGreaterThan(1);
    expect(touchy.phase).toBe('none');
  });
});

describe('the launched flag (barrier breaks and wall bounces)', () => {
  it('a hit past knockOffSpeed marks the target launched when its launch lands; a light tap and a clash push do not', () => {
    const ko = defaultTuning().combat.knockOffSpeed;
    // A dive at a bot at rest: a real launch.
    const dive = makeWorld(['strider', 'strider'], (t) => {
      noGravityOrDrag(t);
      noRams(t); // a mace dive: the diver's body would otherwise ram the target as well
    });
    placeBot(dive, 0, [0, 20, 0], [0, 0, -mph(85)]);
    placeBot(dive, 1, [0, 20, -12]);
    let dove = false;
    let launchedWhilePending = false;
    const diveHits = ofType(
      run(dive, TICK_RATE / 2, (_t, i) => {
        if (dive.bots[1].hasPendingLaunch && dive.bots[1].launched) launchedWhilePending = true;
        i[0].aim.set(0, 0, -1);
        if (!dove && dive.bots[0].pos.distanceTo(dive.bots[1].pos) < 5) i[0].mace = dove = true;
      }),
      'hit',
    );
    expect(diveHits.map((h) => h.target)).toEqual([1]);
    expect(diveHits[0].knockback).toBeGreaterThan(ko);
    expect(launchedWhilePending).toBe(false); // set when the launch lands, not when it is stored
    expect(dive.bots[1].launched).toBe(true);

    // A tap on a fast bot: a light launch, so the bot keeps flying on its own speed.
    const { target, release, hits } = chaseTap(30, [0, 2.5]);
    expect(release.tick).toBeGreaterThan(0);
    expect(hits[0].knockback).toBeLessThanOrEqual(ko);
    expect(target.launched).toBe(false);

    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0], [0, 0, -15]);
    placeBot(w, 1, [0, 20, -10], [0, 0, 15]);
    let swung = false;
    const events = run(w, TICK_RATE / 2, (_t, i) => {
      i[0].aim.set(0, 0, -1);
      i[1].aim.set(0, 0, 1);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 7.5) i[0].mace = i[1].mace = swung = true;
    });
    expect(ofType(events, 'clash')).toHaveLength(1);
    expect(w.bots[0].vel.length()).toBeGreaterThan(w.tuning.combat.wallBounceMinSpeed);
    expect(w.bots.map((b) => b.launched)).toEqual([false, false]);
  });

  it('survives hit-stun running out and ground contact; ends below wall-bounce speed', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    placeBot(w, 0, [0, 1.06, 0], [30, 0, 0]); // skidding along the floor
    bot.launched = true;
    run(w, 5);
    expect(bot.grounded).toBe(true);
    expect(bot.hitstun).toBe(0);
    expect(bot.launched).toBe(true);
    bot.vel.set(w.tuning.combat.wallBounceMinSpeed - 1, 0, 0);
    run(w, 1);
    expect(bot.launched).toBe(false);
  });

  it('jump, jet burst, dash and dodge clear it; holding the jets does not', () => {
    const fresh = (pos: [number, number, number]) => {
      const w = makeWorld(['strider'], (t) => (t.movement.gravity = 0));
      placeBot(w, 0, pos, [0, 0, -30]);
      w.bots[0].launched = true;
      return w;
    };
    const press = (k: 'jet' | 'dash' | 'dodge', pos: [number, number, number] = [0, 20, 0]) => {
      const w = fresh(pos);
      if (pos[1] < 2) w.bots[0].grounded = true;
      const events = run(w, 1, (_t, i) => {
        i[0][k] = true;
        i[0].aim.set(1, 0, 0);
        i[0].move.set(1, 0, 0);
      });
      expect(ofType(events, 'jet').length + ofType(events, 'dodge').length).toBe(1);
      return w.bots[0].launched;
    };
    expect(press('jet', [0, 1.06, 0])).toBe(false); // jump off the floor
    expect(press('jet')).toBe(false); // air burst
    expect(press('dash')).toBe(false);
    expect(press('dodge')).toBe(false);

    const hold = fresh([0, 20, 0]);
    hold.bots[0].prevIntent.jet = true; // already held: no new press
    run(hold, 30, (_t, i) => (i[0].jet = true));
    expect(hold.bots[0].jetHeld).toBeGreaterThan(hold.tuning.movement.jetHoldDelay);
    expect(hold.bots[0].launched).toBe(true);
  });

  it('a grapple latch, a rail and a respawn clear it', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [20, 30, 0], [0, 0, -30]);
    const swinger = w.bots[0];
    swinger.launched = true;
    swinger.grapple.point.set(0, 30, 0);
    latch(w, swinger);
    expect(swinger.launched).toBe(false);

    placeBot(w, 1, [2, 2.3, 40], [30, 0, 0]);
    const grinder = w.bots[1];
    grinder.launched = true;
    const events = run(w, 1);
    expect(ofType(events, 'railStart').map((e) => e.bot)).toEqual([1]);
    expect(grinder.launched).toBe(false);

    grinder.launched = true;
    w.respawnBot(1);
    expect(grinder.launched).toBe(false);
  });
});

describe('hit-stopped bots in body contact', () => {
  it('a frozen bot is an immovable wall: its stale velocity does not kick whoever touches it', () => {
    for (const approach of [0, 5]) {
      const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
      placeBot(w, 0, [0, 20, 0], [0, 0, -30]); // stale velocity, pointing at bot 1
      placeBot(w, 1, [0, 20, -2], [0, 0, approach]);
      w.bots[0].hitstop = 0.1;
      run(w, 1);
      const e = w.tuning.combat.bodyRestitution;
      expect(w.bots[0].vel.z).toBe(-30);
      expect(w.bots[0].pos.z).toBe(0);
      // Bot 1 only rebounds off its own approach speed, as off a wall.
      expect(w.bots[1].vel.z).toBeCloseTo(-approach * e, 9);
      expect(w.bots[0].pos.distanceTo(w.bots[1].pos)).toBeCloseTo(2.1, 9);
    }
  });
});

describe('a launch is bounded by its strength', () => {
  it('a standing tap on a fast fly-by changes its velocity by at most twice the knockback', () => {
    const w = makeWorld(['strider', 'strider']);
    placeBot(w, 0, [0, 20, 0]); // stander
    placeBot(w, 1, [2.5, 20, -8], [0, 0, 38]); // 85 mph fly-by
    const target = w.bots[1];
    const before = new Vector3();
    w.onType('hit', () => before.copy(target.vel));
    const watch = releaseWatcher(w, 1);
    const aim = new Vector3(0.25, 0, -1).normalize();
    const events = run(w, 40, (t, i) => {
      watch.poll();
      i[0].aim.copy(aim);
      i[0].mace = t === 10;
    });
    const hits = ofType(events, 'hit');
    expect(hits).toHaveLength(1);
    expect(hits[0].speedMph).toBeLessThan(30);
    expect(watch.r.tick).toBeGreaterThan(0);
    // One tick of gravity and drag on top of the launch.
    expect(watch.r.vel.distanceTo(before)).toBeLessThanOrEqual(2 * hits[0].knockback + 0.5);
    expect(watch.r.vel.z).toBeGreaterThan(0.5 * before.z);
  });

  it('a shockwave caught at the edge of its radius barely moves a bystander flying into it', () => {
    const w = makeWorld(['strider', 'strider', 'strider']);
    placeBot(w, 0, [0, 20, 5], [0, 0, -40]);
    placeBot(w, 1, [0, 20, 0]);
    placeBot(w, 2, [10, 20, 0], [-40, 0, 0]);
    const by = w.bots[2];
    const before = new Vector3();
    let push = -1;
    w.onType('shockwave', (e) => {
      if (!e.affected.includes(2)) return;
      before.copy(by.vel);
      push = by.pendingLaunch.length();
    });
    const watch = releaseWatcher(w, 2);
    run(w, 40, (t, i) => {
      watch.poll();
      i[0].aim.set(0, 0, -1);
      i[0].mace = t === 0;
    });
    expect(push).toBeGreaterThan(0);
    expect(watch.r.tick).toBeGreaterThan(0);
    expect(watch.r.vel.distanceTo(before)).toBeLessThanOrEqual(2 * push + 1);
  });
});

describe('launched and kill credit are decided per hit, not on the merged launch', () => {
  it('two light hits in one freeze leave a latched target on its cable and not launched', () => {
    const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
    placeBot(w, 1, [0, 20, -3]);
    const target = w.bots[1];
    target.grapple.point.set(0, 40, -3);
    latch(w, target);
    placeBot(w, 0, [-3, 21.5, 0], [0, 0, -14]);
    placeBot(w, 2, [1.5, 18, 0], [0, 0, -14]);
    let launchedEver = false;
    const events = run(w, TICK_RATE / 2, (t, i) => {
      for (const id of [0, 2]) {
        i[id].aim.copy(target.pos).sub(w.bots[id].pos).normalize();
        i[id].mace = t === 0;
      }
      i[1].grapple = true;
      if (target.launched) launchedEver = true;
    });
    const hits = ofType(events, 'hit').filter((h) => h.target === 1);
    expect(hits).toHaveLength(2);
    for (const h of hits) expect(h.knockback).toBeLessThan(w.tuning.combat.knockOffSpeed);
    expect(target.grapple.phase).toBe('latched');
    expect(launchedEver).toBe(false);
  });

  it('a clash push merged with a light hit does not mark the bot launched', () => {
    const w = makeWorld(['strider', 'strider']);
    const v = w.bots[1];
    addLaunch(w, v, new Vector3(14.5, 0, 0), NO_BOT, 'clash');
    addLaunch(w, v, new Vector3(1, 0, 0), 0, 'hit');
    expect(v.pendingLaunch.length()).toBeGreaterThan(w.tuning.combat.knockOffSpeed);
    run(w, 1);
    expect(v.hasPendingLaunch).toBe(false);
    expect(v.launched).toBe(false);
  });

  it('a clash push merged into a waiting hit does not let a weaker hit take the kill credit', () => {
    const w = makeWorld(['strider', 'strider', 'strider']);
    const v = w.bots[2];
    w.tick = 5;
    addLaunch(w, v, new Vector3(18, 0, 0), 0, 'hit');
    addLaunch(w, v, new Vector3(-14, 0, 0), NO_BOT, 'clash');
    w.tick = 8;
    addLaunch(w, v, new Vector3(0, 0, 6), 1, 'hit');
    expect([v.lastHitBy, v.lastHitTick]).toEqual([0, 5]);
  });
});

describe('a launch is spent once the bot runs on its own power', () => {
  it('a launched bot that lands and runs stops being launched: a later push does not break a barrier', () => {
    const w = makeWorld(['valkyrie', 'strider']);
    placeBot(w, 1, [100, 1.5, 100]);
    placeBot(w, 0, [0, 1.5, 60]);
    run(w, 30);
    addLaunch(w, w.bots[0], new Vector3(0, 4, -18), 1, 'hit');
    run(w, 2, (_t, i) => i[0].move.set(0, 0, -1));
    expect(w.bots[0].launched).toBe(true);
    let tapped = false;
    let launchedAtTap = true;
    const events = run(w, 1200, (_t, i) => {
      i[0].move.set(0, 0, -1);
      const b = w.bots[0];
      if (!tapped && b.pos.z < -56) {
        tapped = true;
        launchedAtTap = b.launched;
        addLaunch(w, b, new Vector3(0, 0, -w.tuning.combat.clashPush), 1, 'clash');
      }
    });
    expect(tapped).toBe(true);
    expect(launchedAtTap).toBe(false);
    expect(ofType(events, 'barrierBreak')).toHaveLength(0);
  });

  it('a launched bot that runs into a wall with the stick held stops instead of bouncing', () => {
    const w = makeWorld(['valkyrie', 'strider']);
    placeBot(w, 1, [100, 1.5, 100]);
    placeBot(w, 0, [30, 1.5, 0]);
    run(w, 30);
    addLaunch(w, w.bots[0], new Vector3(18, 4, 0), 1, 'hit');
    let minVx = Infinity;
    let wallTick = -1;
    run(w, 600, (_t, i) => {
      i[0].move.set(1, 0, 0);
      const b = w.bots[0];
      if (b.pos.x > 55 && wallTick < 0) wallTick = w.tick;
      if (wallTick > 0) minVx = Math.min(minVx, b.vel.x);
    });
    expect(wallTick).toBeGreaterThan(0);
    expect(minVx).toBeGreaterThan(-1);
  });
});

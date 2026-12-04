import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DT, HARD_SPEED_CAP, mph, NO_BOT, TICK_RATE, toMph } from '../src/sim/constants';
import { latch, muzzle, releaseGrapple, applyReel } from '../src/sim/grapple';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import type { World } from '../src/sim/world';
import { aimAt, makeWorld, ofType, placeBot, run } from './helpers';

const ANCHOR = new Vector3(0, 30, 0);

function noDrag(t: { movement: { airDragLinear: number; airDragQuadratic: number } }) {
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
}

describe('magnetic grapple', () => {
  it('snaps to an authored anchor inside the cone and latches after hook flight', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [20, 30, 0]);
    const bot = w.bots[0];
    // Aim 5 degrees off the anchor: the magnetic snap still finds it.
    const aim = aimAt(bot.pos, ANCHOR).applyAxisAngle(new Vector3(0, 1, 0), (5 * Math.PI) / 180);
    const events = run(w, 30, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aim);
    });
    expect(ofType(events, 'grappleFire')).toHaveLength(1);
    const latchEv = ofType(events, 'grappleLatch');
    expect(latchEv).toHaveLength(1);
    expect(latchEv[0].point.distanceTo(ANCHOR)).toBeLessThan(1e-6);
    expect(bot.grapple.phase).toBe('latched');
  });

  it('cable never stretches past its length while swinging, and the swing builds speed', () => {
    const w = makeWorld(['strider'], noDrag);
    placeBot(w, 0, [20, 30, 0]);
    const bot = w.bots[0];
    let maxStretch = 0;
    let maxSpeed = 0;
    run(w, TICK_RATE * 2, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(bot.pos, ANCHOR));
      if (bot.grapple.phase === 'latched') {
        maxStretch = Math.max(maxStretch, bot.pos.distanceTo(ANCHOR) - bot.grapple.length);
        maxSpeed = Math.max(maxSpeed, bot.vel.length());
      }
    });
    expect(maxStretch).toBeLessThan(0.05);
    // Pendulum from horizontal: v_bottom = sqrt(2 g L) ≈ 29.7 m/s.
    expect(maxSpeed).toBeGreaterThan(27);
  });

  it('latch conversion redirects radial speed into orbit without losing energy', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [20, 30, 0], [-20, 0, 0]); // flying straight at the anchor
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    bot.grapple.targetBot = -1;
    latch(w, bot);
    expect(bot.vel.length()).toBeCloseTo(20, 6);
    const n = bot.pos.clone().sub(ANCHOR).normalize();
    const vr = bot.vel.dot(n);
    const vt = Math.sqrt(bot.vel.lengthSq() - vr * vr);
    expect(vt).toBeCloseTo(Math.sqrt(0.6) * 20, 4);
    expect(vr).toBeCloseTo(-20 * Math.sqrt(0.4), 4);
  });

  it('reeling in conserves angular momentum: L·r stays constant, angular velocity spikes', () => {
    const w = makeWorld(['strider'], (t) => {
      noDrag(t);
      t.movement.gravity = 0;
    });
    placeBot(w, 0, [20, 30, 0], [0, 0, 10]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    const r0 = bot.grapple.length;
    const L0 = r0 * 10;
    run(w, TICK_RATE / 2, (_t, i) => {
      i[0].grapple = true;
      i[0].reel = 1;
    });
    const n = bot.pos.clone().sub(ANCHOR);
    const r1 = n.length();
    n.normalize();
    const vr = bot.vel.dot(n);
    const vt = Math.sqrt(bot.vel.lengthSq() - vr * vr);
    expect(r1).toBeLessThan(r0 - 5);
    expect((r1 * vt) / L0).toBeGreaterThan(0.97);
    expect((r1 * vt) / L0).toBeLessThan(1.03);
    expect(vt / r1).toBeGreaterThan((10 / r0) * 1.6);
  });

  it('paying out cable conserves angular momentum too (the orbit slows as it widens)', () => {
    const w = makeWorld(['strider'], (t) => {
      noDrag(t);
      t.movement.gravity = 0;
    });
    placeBot(w, 0, [10, 30, 0], [0, 0, 12]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    run(w, TICK_RATE / 2, (_t, i) => {
      i[0].grapple = true;
      i[0].reel = -1;
    });
    const r = bot.pos.clone().sub(ANCHOR);
    expect(r.length()).toBeGreaterThan(11.5);
    const L = r.clone().cross(bot.vel).length();
    expect(L / 120).toBeGreaterThan(0.97);
    expect(L / 120).toBeLessThan(1.03);
  });

  it('a short reel acts like a winch: the bot keeps inward momentum after letting go', () => {
    const w = makeWorld(['strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [20, 30, 0]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    applyReel(w, bot, 1);
    expect(bot.vel.x).toBeLessThan(-w.tuning.grapple.reelInSpeed * 0.99);
  });

  it('release keeps the full velocity and adds the slingshot boost', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [0, 22, 0], [30, 0, 0]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    // A real swing first: the boost needs the cable to have pulled (slingshotMinTaut) while the bot swung
    // slingshotMinSweep round it.
    run(w, TICK_RATE / 2, (_t, i) => (i[0].grapple = true));
    expect(bot.grapple.swept).toBeGreaterThan(w.tuning.grapple.slingshotMinSweep);
    expect(bot.grapple.phase).toBe('latched');
    const before = bot.vel.clone();
    releaseGrapple(w, bot);
    const ev = ofType(w.events, 'grappleRelease').pop()!;
    expect(ev.slingshot).toBe(true);
    expect(bot.vel.clone().normalize().dot(before.clone().normalize())).toBeCloseTo(1, 9);
    expect(bot.vel.length()).toBeCloseTo(before.length() + w.tuning.grapple.releaseBoost, 6);
    expect(bot.grapple.slingshot).toBeGreaterThan(0);
  });

  it('latching onto a rival is mass-weighted: a Valkyrie barely moves an Anvil', () => {
    const w = makeWorld(['valkyrie', 'anvil'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -20]);
    run(w, TICK_RATE, (_t, i) => {
      i[0].grapple = true;
      i[0].reel = 1;
      i[0].aim.copy(aimAt(w.bots[0].pos, w.bots[1].pos));
    });
    const valkMoved = Math.abs(w.bots[0].pos.z);
    const anvilMoved = Math.abs(w.bots[1].pos.z + 20);
    expect(valkMoved).toBeGreaterThan(anvilMoved * 1.5);
  });

  it('EMP Cable-Snap severs an enemy tether and stuns their winch for 1.5 s', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -15]);
    const a = w.bots[0];
    run(w, 20, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(a.pos, w.bots[1].pos));
    });
    expect(a.grapple.phase).toBe('latched');
    const events = run(w, 2, (t, i) => {
      i[0].grapple = true;
      i[1].defense = t === 1;
    });
    expect(ofType(events, 'cableSnap')).toHaveLength(1);
    expect(a.grapple.phase).toBe('none');
    expect(a.grapple.winchStun).toBeGreaterThan(1.4);
    // Re-firing during the stun does nothing.
    const refire = run(w, TICK_RATE, (t, i) => {
      i[0].grapple = t % 2 === 0;
      i[0].aim.copy(aimAt(a.pos, w.bots[1].pos));
    });
    expect(ofType(refire, 'grappleFire')).toHaveLength(0);
  });

  it('a hook homing on a dodging bot misses', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -40]);
    const events = run(w, 40, (t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(w.bots[0].pos, w.bots[1].pos));
      i[1].dodge = t === 15;
    });
    expect(ofType(events, 'grappleMiss').length).toBeGreaterThanOrEqual(1);
    expect(ofType(events, 'grappleLatch')).toHaveLength(0);
  });
});

/** Ticks (w.tick) of every event of `type` from now on. */
function ticksOf(w: World, type: 'grappleFire' | 'grappleLatch' | 'grappleMiss' | 'grappleRelease'): number[] {
  const out: number[] = [];
  w.onType(type, () => out.push(w.tick));
  return out;
}

describe('RT is a hold: a press while the grapple cools down is kept', () => {
  const cooldownTicks = (w: World) => w.tuning.grapple.cooldown * TICK_RATE;

  it('a re-press 100 ms after letting go fires the moment the cooldown ends, then latches', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [20, 30, 0]);
    const bot = w.bots[0];
    const fires = ticksOf(w, 'grappleFire');
    const latches = ticksOf(w, 'grappleLatch');
    const releases = ticksOf(w, 'grappleRelease');
    // Latch, let go on loop tick 30, press again 12 ticks (100 ms) later and keep holding.
    run(w, TICK_RATE * 2, (t, i) => {
      i[0].grapple = t < 30 || t >= 42;
      i[0].aim.copy(aimAt(muzzle(bot), ANCHOR));
    });
    expect(releases).toHaveLength(1);
    expect(fires).toHaveLength(2);
    // Not dropped: it waited out the 0.2 s cooldown (to the tick) and went.
    expect(fires[1] - releases[0]).toBeGreaterThanOrEqual(cooldownTicks(w));
    expect(fires[1] - releases[0]).toBeLessThanOrEqual(cooldownTicks(w) + 1);
    expect(latches).toHaveLength(2);
    expect(bot.grapple.phase).toBe('latched');
    expect(bot.grapple.queued).toBe(false);
  });

  it('the queued shot fires with the aim and the lock of the tick it goes off, not the press', () => {
    const w = makeWorld(['strider', 'strider'], (t) => {
      noDrag(t);
      t.movement.gravity = 0;
    });
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -20]);
    const [me, rival] = w.bots;
    const fires: { tick: number; targetBot: number }[] = [];
    w.onType('grappleFire', (e) => fires.push({ tick: w.tick, targetBot: e.targetBot }));
    // 20° off the rival: outside the 12° snap cone, inside the doubled cone of a soft lock.
    const offAim = () => aimAt(muzzle(me), rival.pos).applyAxisAngle(new Vector3(0, 1, 0), (20 * Math.PI) / 180);
    run(w, TICK_RATE, (t, i) => {
      // Fire at the anchor overhead, cancel while the hook flies (tap-cancel), press again 100 ms later
      // aimed at nothing, then swing the reticle near the rival and lock it just before the cooldown ends.
      i[0].grapple = t < 3 || t >= 15;
      if (t < 3) i[0].aim.set(0, 1, 0);
      else if (t < 26) i[0].aim.set(1, 0, 0);
      else {
        i[0].aim.copy(offAim());
        i[0].lockTarget = rival.id;
      }
    });
    expect(fires.map((f) => f.targetBot)).toEqual([NO_BOT, rival.id]);
    expect(fires[1].tick).toBeGreaterThan(26);
    expect(me.grapple.phase).toBe('latched');
    expect(me.grapple.targetBot).toBe(rival.id);
  });

  it('a hook that misses while RT stays held does not fire again on its own', () => {
    const w = makeWorld(['strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    const events = run(w, TICK_RATE, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.set(1, 0, 0); // nothing magnetic: an empty shot that comes back
    });
    expect(ofType(events, 'grappleFire')).toHaveLength(1);
    expect(ofType(events, 'grappleMiss')).toHaveLength(1);
  });

  it('letting go before the cooldown ends cancels the queued shot', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [20, 30, 0]);
    const bot = w.bots[0];
    const fires = ticksOf(w, 'grappleFire');
    // Latch, let go on tick 30, press on 42 and let go again on 48, before the cooldown ends (54).
    run(w, TICK_RATE, (t, i) => {
      i[0].grapple = t < 30 || (t >= 42 && t < 48);
      i[0].aim.copy(aimAt(muzzle(bot), ANCHOR));
    });
    expect(fires).toHaveLength(1);
    expect(bot.grapple.queued).toBe(false);
  });

  it('a press during an EMP winch stun is dropped, even when RT is held past the stun', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -15]);
    const a = w.bots[0];
    run(w, 20, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(a.pos, w.bots[1].pos));
    });
    expect(a.grapple.phase).toBe('latched');
    run(w, 2, (t, i) => {
      i[0].grapple = true;
      i[1].defense = t === 1;
    });
    expect(a.grapple.winchStun).toBeGreaterThan(1.4);
    // Let go, press again 0.1 s before the stun ends, and hold for a second after it.
    const stunTicks = Math.round(a.grapple.winchStun * TICK_RATE);
    const events = run(w, stunTicks + TICK_RATE, (t, i) => {
      i[0].grapple = t >= stunTicks - 12;
      i[0].aim.copy(aimAt(a.pos, w.bots[1].pos));
    });
    expect(ofType(events, 'grappleFire')).toHaveLength(0);
  });
});

describe('the slingshot boost needs a real swing', () => {
  /**
   * A Strider hanging 4 m under the anchor at 25 m/s, latched; RT held for `holdTicks`, then let go. The
   * short cable sweeps past slingshotMinSweep within 0.2 s, so the taut time is what decides.
   */
  function swingAndLetGo(holdTicks: number, tweak?: (t: Tuning) => void) {
    const w = makeWorld(['strider'], tweak);
    placeBot(w, 0, [0, 26, 0], [25, 0, 0]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    const events = run(w, holdTicks + 1, (t, i) => (i[0].grapple = t < holdTicks));
    const release = ofType(events, 'grappleRelease');
    expect(release).toHaveLength(1);
    return { w, bot, release: release[0] };
  }

  it('the boost and the low-drag window need 0.2 s of taut cable, counted once per tick', () => {
    const min = defaultTuning().grapple.slingshotMinTaut;
    expect(min).toBeCloseTo(0.2, 9);
    const minTicks = Math.round(min * TICK_RATE);
    // Latch and let go at once: fast enough, but the cable never pulled.
    for (const hold of [1, minTicks / 2, minTicks - 1]) {
      const r = swingAndLetGo(hold);
      expect(r.release.slingshot, `${hold} ticks`).toBe(false);
      expect(r.bot.grapple.slingshot).toBe(0);
      expect(r.release.speedMph).toBeGreaterThan(toMph(r.w.tuning.grapple.releaseBoostMinSpeed));
    }
    const swung = swingAndLetGo(minTicks);
    expect(swung.release.slingshot).toBe(true);
    expect(swung.bot.grapple.slingshot).toBeGreaterThan(0);
  });

  it('the boost also needs slingshotMinSweep radians swung round the cable, counted once per tick', () => {
    // Long enough taut, but the sweep requirement raised past what 0.2 s on a 4 m cable at 25 m/s covers.
    const minTicks = Math.round(defaultTuning().grapple.slingshotMinTaut * TICK_RATE);
    const short = swingAndLetGo(minTicks, (t) => (t.grapple.slingshotMinSweep = 2));
    expect(short.release.slingshot).toBe(false);
    expect(short.bot.grapple.slingshot).toBe(0);
    // Swept angle is tangential speed over radius: 25 / 4 rad/s with no gravity or drag.
    const w = makeWorld(['strider'], (t) => {
      noDrag(t);
      t.movement.gravity = 0;
    });
    placeBot(w, 0, [0, 26, 0], [25, 0, 0]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    run(w, 12, (_t, i) => (i[0].grapple = true));
    // (Within a few percent: each tick measures after the bot has moved, slightly off the circle.)
    expect(bot.grapple.swept / ((25 / 4) * 12 * DT)).toBeCloseTo(1, 1);
    bot.hitstop = 5 * DT + 1e-9; // frozen: the clock stops
    const before = bot.grapple.swept;
    run(w, 5, (_t, i) => (i[0].grapple = true));
    expect(bot.grapple.swept).toBe(before);
  });

  it('a slingshot released inside the last one\'s low-drag window gets only the run-down share of the boost', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [0, 22, 0], [30, 0, 0]);
    const bot = w.bots[0];
    const g = w.tuning.grapple;
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    run(w, TICK_RATE / 2, (_t, i) => (i[0].grapple = true));
    bot.grapple.slingshot = g.slingshotWindow * 0.75; // a quarter of the window has run down
    const before = bot.vel.length();
    releaseGrapple(w, bot);
    const ev = ofType(w.events, 'grappleRelease').pop()!;
    expect(ev.slingshot).toBe(true);
    expect(bot.vel.length()).toBeCloseTo(before + g.releaseBoost * 0.25, 6);
    expect(bot.grapple.slingshot).toBe(g.slingshotWindow);
  });

  it('taut time counts every swinging tick and stops while the bot is frozen', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [0, 20, 0], [20, 0, 0]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
    expect(bot.grapple.tautTime).toBe(0);
    run(w, 10, (_t, i) => (i[0].grapple = true));
    expect(bot.grapple.tautTime).toBeCloseTo(10 * DT, 9);
    bot.hitstop = 5 * DT + 1e-9; // frozen for the next 5 ticks
    run(w, 5, (_t, i) => (i[0].grapple = true));
    expect(bot.grapple.tautTime).toBeCloseTo(10 * DT, 9);
    run(w, 3, (_t, i) => (i[0].grapple = true));
    expect(bot.grapple.tautTime).toBeCloseTo(13 * DT, 9);
  });

  /** Stick forward on a long flat deck, RT tapped 6 ticks in every 30 at the deck 4 m ahead (4 Hz, 50 ms taps). */
  function tapFarm(tweak?: (t: Tuning) => void) {
    const w = makeWorld(['strider'], tweak);
    placeBot(w, 0, [-80, 1.1, 120]);
    const bot = w.bots[0];
    const m = new Vector3();
    const events = run(w, TICK_RATE * 4, (t, i) => {
      i[0].move.set(0, 0, -1);
      i[0].grapple = t % 30 < 6;
      muzzle(bot, m);
      i[0].aim.set(bot.pos.x, 0, bot.pos.z - 4).sub(m).normalize();
    });
    return { speed: bot.vel.length(), heat: bot.heat, latches: ofType(events, 'grappleLatch').length, releases: ofType(events, 'grappleRelease') };
  }

  it('tapping RT at the floor while running gives no free speed (no farming the boost)', () => {
    const farm = tapFarm();
    const baseline = tapFarm((t) => (t.grapple.releaseBoost = 0));
    expect(farm.latches).toBeGreaterThanOrEqual(7);
    expect(farm.releases.filter((r) => r.slingshot)).toHaveLength(0);
    // Before the fix: about 87 mph at 0 % heat after 4 s; without the boost about 41 mph.
    expect(farm.speed).toBeLessThan(baseline.speed + 0.5);
    expect(farm.speed).toBeLessThan(mph(45));
    expect(farm.heat).toBe(0);
  });

  it('a held pendulum swing released at the bottom still gets +4 m/s and the low-drag window', () => {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [20, 30, 0]);
    const bot = w.bots[0];
    let letGo = false;
    let before = 0;
    const events = run(w, TICK_RATE * 3, (_t, i) => {
      if (!letGo && bot.grapple.phase === 'latched' && bot.pos.x <= 0) {
        letGo = true;
        before = bot.vel.length();
      }
      i[0].grapple = !letGo;
      i[0].aim.copy(aimAt(muzzle(bot), ANCHOR));
    });
    const rel = ofType(events, 'grappleRelease');
    expect(rel).toHaveLength(1);
    expect(rel[0].slingshot).toBe(true);
    expect(before).toBeGreaterThan(25);
    expect(rel[0].speedMph).toBeCloseTo(toMph(before + w.tuning.grapple.releaseBoost), 6);
  });
});

describe('pumping one anchor does not stack the slingshot', () => {
  /** A Strider starting at rest 16 m out from the anchor; RT held, or pumped as soon as the boost is allowed. */
  function peak(pump: boolean) {
    const w = makeWorld(['strider']);
    placeBot(w, 0, [16, 30, 0]);
    const bot = w.bots[0];
    const g = w.tuning.grapple;
    let p = 0;
    let slingshots = 0;
    w.onType('grappleRelease', (e) => e.slingshot && slingshots++);
    run(w, TICK_RATE * 6, (_t, i) => {
      i[0].aim.copy(aimAt(muzzle(bot), ANCHOR));
      i[0].grapple = !(
        pump &&
        bot.grapple.phase === 'latched' &&
        bot.grapple.tautTime >= g.slingshotMinTaut &&
        bot.vel.length() >= g.releaseBoostMinSpeed
      );
      p = Math.max(p, bot.vel.length());
    });
    return { mph: toMph(p), slingshots, heat: bot.heat };
  }

  it('letting go the moment 0.2 s of taut cable allows it cannot beat a held swing by much', () => {
    const held = peak(false);
    const pumped = peak(true);
    expect(pumped.mph).toBeLessThan(held.mph * 1.2);
  });
});

describe('the hard speed cap holds at the end of every tick', () => {
  it('a latch onto a rival flying the other way never leaves a bot over HARD_SPEED_CAP', () => {
    const w = makeWorld(['strider', 'strider']);
    placeBot(w, 0, [-20, 15, 0], [65, 0, 0]);
    placeBot(w, 1, [20, 15, 0], [-65, 0, 0]);
    let latched = false;
    let maxSpeed = 0;
    run(w, 30, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.copy(aimAt(w.bots[0].pos, w.bots[1].pos));
      i[0].lockTarget = 1;
      for (const b of w.bots) maxSpeed = Math.max(maxSpeed, b.vel.length());
      if (ofType(w.events, 'grappleLatch').length) latched = true;
    });
    for (const b of w.bots) maxSpeed = Math.max(maxSpeed, b.vel.length());
    expect(latched).toBe(true);
    expect(maxSpeed).toBeLessThanOrEqual(HARD_SPEED_CAP + 1e-9);
  });
});

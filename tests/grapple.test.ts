import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/constants';
import { latch, releaseGrapple, applyReel } from '../src/sim/grapple';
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
    placeBot(w, 0, [0, 10, 0], [30, 0, 0]);
    const bot = w.bots[0];
    bot.grapple.point.copy(ANCHOR);
    latch(w, bot);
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

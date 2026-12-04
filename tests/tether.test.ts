import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../src/sim/constants';
import { anchorOf, applyReel, latch, solveTether } from '../src/sim/grapple';
import type { Tuning } from '../src/sim/tuning';
import type { World } from '../src/sim/world';
import { makeWorld, placeBot, run } from './helpers';

function noGravityOrDrag(t: Tuning) {
  t.movement.gravity = 0;
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
}

/** Bot 0 latched onto bot 1, 20 m apart along z; bot 0 then nudged 0.1 m out so the cable is taut. */
function tautPair(): World {
  const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
  placeBot(w, 0, [0, 20, 0]);
  placeBot(w, 1, [0, 20, -20]);
  w.bots[0].grapple.targetBot = 1;
  latch(w, w.bots[0]);
  w.bots[0].pos.z = 0.1;
  return w;
}

describe('a hit-stopped cable end is a fixed point: its stored velocity does not drive the cable', () => {
  it('A reels in on B and B is parried by C: during the freeze A closes on B at the reel rate, no faster', () => {
    const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
    placeBot(w, 2, [0, 20, 0]); // C parries
    placeBot(w, 1, [0, 20, 12]); // B dives at C
    placeBot(w, 0, [12, 20, -30]); // A, beyond C, is latched onto B and winds in
    const [A, B, C] = w.bots;
    A.grapple.targetBot = B.id;
    latch(w, A);
    B.vel.set(0, 0, -25);
    let parryTick = -1;
    w.onType('parry', (e) => {
      if (e.attacker === B.id) parryTick = w.tick;
    });
    const rate = w.tuning.grapple.reelInSpeed;
    const during: { approach: number; bMoved: number }[] = [];
    let bFrozenAt: Vector3 | null = null;
    let swung = false;
    run(w, TICK_RATE / 2, (_t, i) => {
      // State after the previous tick: from the first tick after the parry, while B is still frozen.
      if (parryTick > 0 && w.tick > parryTick && B.hitstop > 0) {
        bFrozenAt ??= B.pos.clone();
        const n = A.pos.clone().sub(B.pos).normalize();
        during.push({ approach: -A.vel.dot(n), bMoved: B.pos.distanceTo(bFrozenAt) });
      }
      i[0].grapple = true;
      i[0].reel = 1;
      i[1].aim.set(0, 0, -1);
      const d = B.pos.distanceTo(C.pos);
      if (!swung && d < 5) i[1].mace = swung = true;
      i[2].defense = d < 9;
    });
    expect(parryTick).toBeGreaterThan(0);
    expect(A.hitstop).toBe(0);
    expect(during.length).toBeGreaterThanOrEqual(4);
    for (const s of during) {
      // Before the fix B's stale recoil (12.5 m/s, mostly away from A) was added: about 27 m/s.
      expect(s.approach).toBeCloseTo(rate, 6);
      expect(s.bMoved).toBe(0);
    }
    // B keeps its recoil for when it unfreezes.
    expect(A.grapple.phase).toBe('latched');
  });

  it('solveTether: a frozen far end does not yank the free end with its stale velocity', () => {
    const w = tautPair();
    const [A, B] = w.bots;
    B.hitstop = 0.05;
    B.vel.set(0, 0, -12); // e.g. a parry recoil, away from A
    solveTether(w, A);
    expect(A.vel.length()).toBeCloseTo(0, 9);
    // The 0.1 m overshoot is still taken out (most of it in one compliant pass), all of it by A.
    expect(A.pos.distanceTo(B.pos) - 20).toBeLessThan(0.03);
    expect(B.pos.z).toBe(-20);
    expect(B.vel.z).toBe(-12); // kept for when it unfreezes
  });

  it('solveTether: a frozen owner does not yank the far end with its stale velocity either', () => {
    const w = tautPair();
    const [A, B] = w.bots;
    A.hitstop = 0.05;
    A.vel.set(0, 0, 12); // away from B
    solveTether(w, A);
    expect(B.vel.length()).toBeCloseTo(0, 9);
    expect(A.pos.z).toBe(0.1);
    expect(A.vel.z).toBe(12);
    expect(A.pos.distanceTo(B.pos) - 20).toBeLessThan(0.03); // taken out by B
  });

  it('the winch and latch conversion see a frozen rival as standing still', () => {
    const w = tautPair();
    const [A, B] = w.bots;
    A.pos.z = 0;
    B.hitstop = 0.05;
    B.vel.set(0, 0, -12);
    const v = new Vector3();
    anchorOf(w, A, new Vector3(), v);
    expect(v.length()).toBe(0);
    // One tick of winding in: A closes at exactly the reel rate on the standing B.
    applyReel(w, A, 1);
    expect(-A.vel.z).toBeCloseTo(w.tuning.grapple.reelInSpeed, 9);
    expect(B.vel.z).toBe(-12);

    // Hooking a frozen rival while diving straight at it: a plain whip around it, speed kept.
    A.vel.set(0, 0, -20);
    B.vel.set(0, 0, -30); // the speed it had before the hit froze it
    latch(w, A);
    expect(A.vel.length()).toBeCloseTo(20, 9);
  });

  it('a grinding end is kinematic and really moves: its rail velocity still tows the cable', () => {
    const w = tautPair();
    const [A, B] = w.bots;
    B.rail.id = 0;
    B.vel.set(0, 0, -30);
    solveTether(w, A);
    expect(A.vel.z).toBeCloseTo(-30, 9);
    expect(B.vel.z).toBe(-30);
  });
});

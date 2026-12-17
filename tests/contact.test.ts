import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { ArchetypeId } from '../src/sim/archetypes';
import { profileOf } from '../src/sim/bot';
import { sweptPointSphere } from '../src/sim/collision';
import { computeHit, impactSpeed } from '../src/sim/combat';
import { mph, NO_BOT, TICK_RATE, toMph } from '../src/sim/constants';
import type { SimEventOf } from '../src/sim/events';
import type { Tuning } from '../src/sim/tuning';
import type { World } from '../src/sim/world';
import { aimAt, makeWorld, noRams, ofType, placeBot, run } from './helpers';

type HitEvent = SimEventOf<'hit'>;

function noGravityOrDrag(t: Tuning) {
  t.movement.gravity = 0;
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Hangs every bot's mace straight below it, so mirrored setups really are mirror images. */
function hangMaces(w: World) {
  for (const b of w.bots) {
    b.mace.pos.copy(b.pos);
    b.mace.pos.y -= 2;
    b.mace.prevPos.copy(b.mace.pos);
  }
}

describe('impact speed credits the striker, not the target', () => {
  it('is min(|vA − vB|, |vA| + k·|vB|) with k = targetSpeedCredit, or the full |vA − vB| across a latched cable', () => {
    const w = makeWorld(['strider', 'strider']);
    const t = w.tuning;
    const [A, B] = w.bots;
    const k = t.combat.targetSpeedCredit;
    expect(k).toBeCloseTo(0.15, 9);
    const at = (vA: Vector3, vB: Vector3) => impactSpeed(t, A, B, vA, vB);
    // A standing swing only gets a share of the diver's speed.
    expect(at(v(0, 0, 0), v(0, 0, 38))).toBeCloseTo(k * 38, 9);
    // A dive into a target at rest is unchanged.
    expect(at(v(0, 0, -38), v(0, 0, 0))).toBeCloseTo(38, 9);
    // A chase at equal speeds is still a nudge; a slightly faster chaser closes at the difference.
    expect(at(v(0, 0, -30), v(0, 0, -30))).toBe(0);
    expect(at(v(0, 0, -32), v(0, 0, -30))).toBeCloseTo(2, 9);
    // Head-on or crossing: your own speed plus a share of theirs, not the full closing speed.
    expect(at(v(0, 0, -20), v(0, 0, 20))).toBeCloseTo(20 + k * 20, 9);
    expect(at(v(20, 0, 0), v(0, 0, 20))).toBeCloseTo(20 + k * 20, 9);
    // A standing swing at a diver slower than (15 − 4 mph tap bonus) / k ≈ 73 mph is a minimal hit.
    const standing = computeHit(t, A, B, at(v(0, 0, 0), v(0, 0, mph(73))), 0);
    expect(standing.speedMph).toBeLessThan(t.combat.minimalHitMph);

    // The velocities default to the bots' own.
    A.vel.set(0, 0, 0);
    B.vel.set(0, 0, 38);
    expect(impactSpeed(t, A, B)).toBeCloseTo(k * 38, 9);
    // A cable latched either way round makes the pair one system: the full closing speed counts.
    A.grapple.phase = 'latched';
    A.grapple.targetBot = B.id;
    expect(impactSpeed(t, A, B)).toBeCloseTo(38, 9);
    A.grapple.phase = 'none';
    A.grapple.targetBot = NO_BOT;
    B.grapple.phase = 'latched';
    B.grapple.targetBot = A.id;
    expect(impactSpeed(t, A, B)).toBeCloseTo(38, 9);
    // A hook still flying at the other bot, or a cable on the arena, does not.
    B.grapple.phase = 'flying';
    expect(impactSpeed(t, A, B)).toBeCloseTo(k * 38, 9);
    B.grapple.phase = 'latched';
    B.grapple.targetBot = NO_BOT;
    expect(impactSpeed(t, A, B)).toBeCloseTo(k * 38, 9);
  });

  it('a standing swing at an 85 mph diver scores under 15 mph of impact and the stander takes nothing', () => {
    // Mace only: the diver's body reaching the stander would otherwise score a boost-ram on it.
    const w = makeWorld(['strider', 'strider'], (t) => {
      noGravityOrDrag(t);
      noRams(t);
    });
    placeBot(w, 0, [0, 20, 0]); // stander
    placeBot(w, 1, [0, 20, -20], [0, 0, mph(85)]); // diver, never swings
    const preview: number[] = [];
    w.onType('hit', (e) => {
      const [A, B] = [w.bots[e.attacker], w.bots[e.target]];
      // Section 2's threat preview: computeHit fed impactSpeed() reports the speed the real hit scored.
      preview.push(computeHit(w.tuning, A, B, impactSpeed(w.tuning, A, B), A.mace.swingCharge).speedMph);
    });
    let pressed = false;
    const events = run(w, TICK_RATE / 2, (_t, i) => {
      i[0].aim.set(0, 0, -1);
      if (!pressed && w.bots[0].pos.distanceTo(w.bots[1].pos) < 6.5) i[0].mace = pressed = true;
    });
    const hits = ofType(events, 'hit');
    expect(hits.map((h) => [h.attacker, h.target])).toEqual([[0, 1]]);
    const hit = hits[0];
    const c = w.tuning.combat;
    // 15 % of 85 mph is 12.75 mph of impact, plus the 4 mph tap bonus: a light hit (it was ~89 mph).
    expect(hit.speedMph - c.tapSwingBonusMph).toBeLessThan(c.minimalHitMph);
    expect(hit.speedMph).toBeCloseTo(c.targetSpeedCredit * 85 + c.tapSwingBonusMph, 1);
    expect(preview[0]).toBeCloseTo(hit.speedMph, 9);
    expect(hit.instabilityGain).toBeLessThan(2.5);
    expect(hit.knockback).toBeLessThan(6.5);
    expect(hit.shockwave).toBe(false);
    expect(w.bots[0].instability).toBe(0);
  });

  it('a cable between the two still scores the full closing speed: yank-and-smash and sloppy grapples', () => {
    /** `reeler` latches onto the other bot and winches; the Anvil (bot 0) swings once the Valkyrie is within 5 m. */
    const winchIn = (reeler: 0 | 1) => {
      const w = makeWorld(['anvil', 'valkyrie'], noGravityOrDrag);
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -20]);
      const [anvil, valk] = w.bots;
      const scored: { full: number; credited: number }[] = [];
      w.onType('hit', (e) => {
        // Hits leave velocities alone (the launch waits out the freeze), so these are the ones scored.
        const [A, B] = [w.bots[e.attacker], w.bots[e.target]];
        const closing = A.vel.distanceTo(B.vel);
        const credited = Math.min(closing, A.vel.length() + w.tuning.combat.targetSpeedCredit * B.vel.length());
        scored.push({ full: toMph(closing), credited: toMph(credited) });
      });
      let cableAtSwing = '';
      const events = run(w, TICK_RATE * 2, (_t, i) => {
        const me = w.bots[reeler];
        i[reeler].grapple = true;
        i[reeler].reel = 1;
        i[reeler].aim.copy(aimAt(me.pos, w.bots[1 - reeler].pos));
        if (reeler === 1) i[0].aim.copy(aimAt(anvil.pos, valk.pos));
        if (!cableAtSwing && anvil.pos.distanceTo(valk.pos) < 5) {
          i[0].mace = true;
          cableAtSwing = `${me.grapple.phase}>${me.grapple.targetBot}`;
        }
      });
      return { hits: ofType(events, 'hit'), scored, cableAtSwing, other: 1 - reeler, tap: w.tuning.combat.tapSwingBonusMph };
    };
    for (const reeler of [0, 1] as const) {
      const r = winchIn(reeler);
      expect(r.cableAtSwing).toBe(`latched>${r.other}`);
      expect(r.hits.map((h) => [h.attacker, h.target])).toEqual([[0, 1]]);
      expect(r.hits[0].speedMph).toBeCloseTo(r.scored[0].full + r.tap, 6);
      // Without the cable rule the Anvil's own few m/s would cap it at about half.
      expect(r.scored[0].full).toBeGreaterThan(r.scored[0].credited + 12);
    }
  });
});

/** Bot `northId` starts at z = 0 flying −z, the other `gap` m south flying +z; each swings on its press tick. */
function faceOff(northId: 0 | 1, speed: number, gap: number, press: [number, number]) {
  const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
  const north = northId;
  const south = 1 - north;
  placeBot(w, north, [0, 20, 0], [0, 0, -speed]);
  placeBot(w, south, [0, 20, -gap], [0, 0, speed]);
  w.bots[north].yaw = 0;
  w.bots[south].yaw = Math.PI;
  hangMaces(w);
  const side = (id: number) => (id === north ? 'N' : 'S');
  const events = run(w, TICK_RATE / 2, (tick, i) => {
    i[north].aim.set(0, 0, -1);
    i[south].aim.set(0, 0, 1);
    i[north].mace = press[0] === tick;
    i[south].mace = press[1] === tick;
  });
  const hits = ofType(events, 'hit');
  const log = events.flatMap((e) =>
    e.type === 'hit' ? [`hit ${side(e.attacker)}>${side(e.target)}`] : e.type === 'clash' ? ['clash'] : [],
  );
  return { w, hits, log, north: w.bots[north], south: w.bots[south] };
}

describe('simultaneous contacts do not depend on bot ids', () => {
  it('head-on Striders at 20 m/s swinging together at a 6 m gap trade hits under either id order', () => {
    const PRESS = 20;
    const gap = 6 + (2 * 20 * PRESS) / TICK_RATE; // 6 m apart on the press tick
    const runs = ([0, 1] as const).map((northId) => faceOff(northId, 20, gap, [PRESS, PRESS]));
    for (const r of runs) {
      // Both swings connect on the same tick: both land (a trade), never just the lower id's.
      expect(r.log.slice().sort()).toEqual(['hit N>S', 'hit S>N']);
      const [a, b] = r.hits;
      expect(a.speedMph).toBeCloseTo(b.speedMph, 9);
      expect(a.knockback).toBeCloseTo(b.knockback, 9);
      expect(a.dir.z).toBeCloseTo(-b.dir.z, 9);
      expect(r.north.instability).toBeCloseTo(r.south.instability, 9);
      // Both are launched back the way they came.
      expect(r.north.vel.z).toBeGreaterThan(0);
      expect(r.south.vel.z).toBeLessThan(0);
    }
    expect(runs[0].hits[0].speedMph).toBeCloseTo(runs[1].hits[0].speedMph, 9);
    expect(runs[0].north.vel.z).toBeCloseTo(runs[1].north.vel.z, 9);
  });

  it('two attackers striking one target on the same tick are both scored from the state before either hit', () => {
    /** Attackers dive in from the left and right at the same speed; ids come from `order` = [left, right, target]. */
    const pincer = (order: [number, number, number]) => {
      const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
      const [left, right, target] = order;
      placeBot(w, target, [0, 20, 0]);
      placeBot(w, left, [-14, 20, 0], [mph(70), 0, 0]);
      placeBot(w, right, [14, 20, 0], [-mph(70), 0, 0]);
      w.bots[left].yaw = -Math.PI / 2;
      w.bots[right].yaw = Math.PI / 2;
      hangMaces(w);
      w.bots[target].instability = 80;
      let swung = false;
      const events = run(w, TICK_RATE / 2, (_t, i) => {
        i[left].aim.set(1, 0, 0);
        i[right].aim.set(-1, 0, 0);
        if (!swung && w.bots[left].pos.distanceTo(w.bots[target].pos) < 5) i[left].mace = i[right].mace = swung = true;
      });
      const hits = ofType(events, 'hit');
      const by = (id: number) => hits.find((h) => h.attacker === id) as HitEvent;
      return { hits, fromLeft: by(left), fromRight: by(right), target: w.bots[target] };
    };
    const a = pincer([0, 1, 2]);
    const b = pincer([1, 0, 2]);
    for (const r of [a, b]) {
      expect(r.hits).toHaveLength(2);
      // Same tick, same Instability before the hits: the same strength from both sides.
      expect(r.fromLeft.knockback).toBeCloseTo(r.fromRight.knockback, 9);
      expect(r.fromLeft.instabilityGain).toBeCloseTo(r.fromRight.instabilityGain, 9);
      expect(r.target.instability).toBeCloseTo(80 + 2 * r.fromLeft.instabilityGain, 9);
    }
    expect(a.fromLeft.knockback).toBeCloseTo(b.fromLeft.knockback, 9);
  });

  it('a parry window open when two strikes land on the same tick deflects both, whatever the ids', () => {
    /** The pincer above, with the target holding LB as they close; ids come from `order` = [left, right, target]. */
    const pincerParry = (order: [number, number, number]) => {
      const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
      const [left, right, target] = order;
      placeBot(w, target, [0, 20, 0]);
      placeBot(w, left, [-14, 20, 0], [mph(70), 0, 0]);
      placeBot(w, right, [14, 20, 0], [-mph(70), 0, 0]);
      w.bots[left].yaw = -Math.PI / 2;
      w.bots[right].yaw = Math.PI / 2;
      hangMaces(w);
      let swung = false;
      const events = run(w, TICK_RATE / 2, (_t, i) => {
        i[left].aim.set(1, 0, 0);
        i[right].aim.set(-1, 0, 0);
        const d = w.bots[left].pos.distanceTo(w.bots[target].pos);
        i[target].defense = d < 9;
        if (!swung && d < 5) i[left].mace = i[right].mace = swung = true;
      });
      return { events, L: w.bots[left], R: w.bots[right], T: w.bots[target] };
    };
    for (const order of [
      [0, 1, 2],
      [1, 0, 2],
      [0, 2, 1],
    ] as [number, number, number][]) {
      const r = pincerParry(order);
      // Before, the first parry closed the window and the other attacker's strike landed.
      expect(ofType(r.events, 'hit')).toHaveLength(0);
      expect(ofType(r.events, 'parry').map((p) => p.attacker).sort()).toEqual([r.L.id, r.R.id].sort());
      expect(r.T.instability).toBe(0);
      // Both attackers recoil back the way they came, equally hard.
      expect(r.L.vel.x).toBeLessThan(0);
      expect(r.L.vel.x).toBeCloseTo(-r.R.vel.x, 9);
    }
  });

  it('a three-way clash pushes every pair apart: each bot gets the sum of its pushes', () => {
    const w = makeWorld(['strider', 'strider', 'strider'], noGravityOrDrag);
    const R = 4;
    const speed = 10;
    for (let id = 0; id < 3; id++) {
      const ang = (id * 2 * Math.PI) / 3;
      const x = R * Math.sin(ang);
      const z = R * Math.cos(ang);
      placeBot(w, id, [x, 20, z], [(-x / R) * speed, 0, (-z / R) * speed]);
      w.bots[id].yaw = Math.atan2(x, z);
    }
    const pushes: Vector3[] = [];
    let clashTick = -1;
    w.onType('clash', () => {
      if (clashTick < 0) clashTick = w.tick;
    });
    const events = run(w, 30, (tick, i) => {
      if (clashTick > 0 && pushes.length === 0) for (const b of w.bots) pushes.push(b.pendingLaunch.clone());
      for (const b of w.bots) {
        i[b.id].aim.set(-b.pos.x, 0, -b.pos.z).normalize();
        i[b.id].mace = tick === 2;
      }
    });
    const clashes = ofType(events, 'clash');
    expect(clashes.map((e) => `${e.a}x${e.b}`).sort()).toEqual(['0x1', '0x2', '1x2']);
    expect(ofType(events, 'hit')).toHaveLength(0);
    // Every bot is in two clashes, so it gets both pushes: twice the lift, and horizontally straight out.
    for (const b of w.bots) {
      const p = pushes[b.id];
      expect(p.y).toBeCloseTo(8, 9);
      const outward = new Vector3(b.pos.x, 0, b.pos.z).normalize();
      const horiz = new Vector3(p.x, 0, p.z);
      expect(horiz.length()).toBeGreaterThan(w.tuning.combat.clashPush);
      expect(horiz.normalize().dot(outward)).toBeGreaterThan(0.95);
    }
  });

  it("a hit-stopped attacker's frozen mace does not clash with a live swing", () => {
    const w = makeWorld(['strider', 'strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 2, [0, 20, 0]);
    placeBot(w, 1, [2.6, 20, 0]);
    placeBot(w, 0, [-1, 20, 3]);
    const events: { e: SimEventOf<'clash'>; frozen: number[] }[] = [];
    let hitstops: number[] = [];
    w.onType('clash', (e) => events.push({ e, frozen: hitstops }));
    const all = run(w, 60, (t, i) => {
      hitstops = w.bots.map((b) => b.hitstop);
      i[2].aim.copy(aimAt(w.bots[2].pos, w.bots[1].pos));
      i[2].mace = t === 0;
      i[0].aim.copy(aimAt(w.bots[0].pos, w.bots[2].pos));
      i[0].mace = t === 3;
    });
    // A bot whose hit-stop outlasts this tick's decrement was frozen during the contact pass.
    for (const c of events) {
      expect(c.frozen[c.e.a]).toBeLessThanOrEqual(1 / TICK_RATE + 1e-9);
      expect(c.frozen[c.e.b]).toBeLessThanOrEqual(1 / TICK_RATE + 1e-9);
    }
    const hits = ofType(all, 'hit').map((h) => `${h.attacker}>${h.target}`);
    expect(hits).toContain('2>1');
    expect(hits).toContain('0>2');
  });

  it('the swing assist aims at where a rival was at the start of the tick, whichever bot moves first', () => {
    /** A rival flies past a bot that swings; `moverId` decides whether the rival steps before or after it. */
    const swingDirWith = (moverId: 0 | 1) => {
      const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
      const swinger = 1 - moverId;
      placeBot(w, swinger, [0, 20, 0]);
      placeBot(w, moverId, [-1.5, 20, -4], [60, 0, 0]);
      run(w, 1, (_t, i) => {
        i[swinger].aim.set(0, 0, -1);
        i[swinger].mace = true;
      });
      return w.bots[swinger].mace.swingDir.clone();
    };
    const a = swingDirWith(0);
    const b = swingDirWith(1);
    expect([a.x, a.y, a.z]).toEqual([b.x, b.y, b.z]);
    expect(a.x).toBeCloseTo(v(-1.5, 0, -4).normalize().x, 9);
  });
});

interface DiveOpts {
  arch?: [ArchetypeId, ArchetypeId];
  /** Speeds of bot 0 (diving −z) and bot 1 (flying +z toward it). */
  speeds?: [number, number];
  gap?: number;
  tweak?: (t: Tuning) => void;
  /** Bot 1 holds LB from 4 ticks before the press. */
  parry?: boolean;
}

/**
 * Bot 0 dives at bot 1 and presses RB on tick `press`. Defaults: a Valkyrie at 70 mph and a Strider flying
 * at it at 8 m/s, 14 m apart, gravity and drag on. Reports the strike (hit or parry) with the time within its
 * tick at which the mace reached the target, and when the bodies met during that tick (−1 if they did not).
 */
function contactTickDive(press: number, opts: DiveOpts = {}) {
  const [archA, archB] = opts.arch ?? ['valkyrie', 'strider'];
  const [vA, vB] = opts.speeds ?? [mph(70), 8];
  // Mace only: these dives end in a body collision, which would otherwise also score a boost-ram.
  const w = makeWorld([archA, archB], (t) => {
    noRams(t);
    opts.tweak?.(t);
  });
  placeBot(w, 0, [0, 20, 0], [0, 0, -vA]);
  placeBot(w, 1, [0, 20, -(opts.gap ?? 14)], [0, 0, vB]);

  // When did the bodies meet this tick? Measured just before World.collideBots pushes them apart.
  const bodyT = new Map<number, number>();
  const inner = w as unknown as { collideBots(): void };
  const collideBots = inner.collideBots.bind(w);
  inner.collideBots = () => {
    const [A, B] = w.bots;
    const minD = profileOf(A).radius + profileOf(B).radius;
    if (A.pos.distanceTo(B.pos) < minD && (A.hitstop <= 0 || B.hitstop <= 0)) {
      const f = sweptPointSphere(new Vector3().subVectors(A.prevPos, B.prevPos), new Vector3().subVectors(A.pos, B.pos), minD);
      bodyT.set(w.tick, Math.max(0, f));
    }
    collideBots();
  };

  let strike: { type: 'hit' | 'parry'; tick: number; maceT: number; attackerVel: Vector3 } | null = null;
  w.on((e) => {
    if ((e.type !== 'hit' && e.type !== 'parry') || strike) return;
    const [A, B] = w.bots;
    const maceT = sweptPointSphere(
      new Vector3().subVectors(A.mace.prevPos, B.prevPos),
      new Vector3().subVectors(A.mace.pos, B.pos),
      profileOf(A).maceRadius + profileOf(B).radius,
    );
    strike = { type: e.type, tick: w.tick, maceT, attackerVel: A.vel.clone() };
  });
  const events = run(w, TICK_RATE / 2, (tick, i) => {
    i[0].aim.set(0, 0, -1);
    i[0].mace = tick === press;
    i[1].aim.set(0, 0, 1);
    i[1].defense = !!opts.parry && tick >= press - 4;
  });
  const s = strike as { type: 'hit' | 'parry'; tick: number; maceT: number; attackerVel: Vector3 } | null;
  return { hits: ofType(events, 'hit'), parries: ofType(events, 'parry'), strike: s, bodyT: s ? bodyT.get(s.tick) ?? -1 : -1 };
}

describe('a mace strike on the tick the bodies collide', () => {
  it('scores the speed from before the bump when the mace got there first', () => {
    // One tick earlier, the strike lands before the bodies meet: the full-speed reference.
    const early = contactTickDive(30);
    expect(early.hits).toHaveLength(1);
    expect(early.bodyT).toBe(-1);
    const full = early.hits[0].speedMph;
    expect(full).toBeGreaterThan(70);

    const late = contactTickDive(31);
    expect(late.hits).toHaveLength(1);
    // The strike lands on the collision tick, with the mace ahead of the bodies within the tick.
    expect(late.bodyT).toBeGreaterThan(0);
    expect(late.strike!.maceT).toBeGreaterThanOrEqual(0);
    expect(late.strike!.maceT).toBeLessThan(late.bodyT);
    expect(late.hits[0].speedMph).toBeGreaterThan(full - 1);
    expect(late.hits[0].speedMph).toBeLessThan(full + 1);
  });

  it('still scores the post-bump speed when the bodies met first', () => {
    const r = contactTickDive(20, { arch: ['anvil', 'strider'], speeds: [mph(96), 0], gap: 12, tweak: noGravityOrDrag });
    expect(r.hits).toHaveLength(1);
    expect(r.bodyT).toBeGreaterThanOrEqual(0);
    expect(r.strike!.maceT).toBeGreaterThan(r.bodyT);
    // After the 0.2-restitution bump the bots close at 19.2 mph, plus the 4 mph tap bonus.
    expect(r.hits[0].speedMph).toBeCloseTo(23.2, 1);
  });

  it('a parry on that tick recoils the attacker from its pre-bump velocity', () => {
    const r = contactTickDive(31, { parry: true });
    expect(r.hits).toHaveLength(0);
    expect(r.parries).toHaveLength(1);
    expect(r.bodyT).toBeGreaterThan(0);
    expect(r.strike!.maceT).toBeLessThan(r.bodyT);
    // Before the bump the attacker flew −z at ~31 m/s and the defender +z at ~8 m/s: the 50 % recoil
    // sends the attacker back +z at ~8 + 0.5 · 39 ≈ 27 m/s. From post-bump speeds it would keep going −z.
    expect(r.strike!.attackerVel.z).toBeGreaterThan(20);
  });
});

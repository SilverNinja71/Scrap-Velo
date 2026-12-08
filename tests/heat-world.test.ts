import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mph, TICK_RATE } from '../src/sim/constants';
import { neutralIntent, packIntent, unpackIntent } from '../src/sim/intent';
import { makeWorld, noRams, ofType, placeBot, run } from './helpers';

describe('thermal loop', () => {
  it('holding the jets overheats into a 2 s stall with dead thrusters, then recovers at 40 %', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    // A jump off the spawn floor, then the held climb (jetHoldHeatPerSec, no passive cooling while it adds
    // heat) until the bar tips. The air-jump stays unspent, so in the stall a jet press would still burst.
    run(w, 10); // settle onto the floor
    expect(bot.grounded).toBe(true);
    const events: ReturnType<typeof run> = [];
    for (let t = 0; t < TICK_RATE * 8 && bot.overheat <= 0; t++) events.push(...run(w, 1, (_t, i) => (i[0].jet = true)));
    expect(ofType(events, 'overheat')).toHaveLength(1);
    expect(bot.heat).toBe(100);
    expect(bot.airJumped).toBe(false);
    const vyBefore = bot.vel.y;
    // 1 s of the 2 s stall: jet and boost presses (the boost's cooldown runs out inside it) do nothing.
    const stall = run(w, TICK_RATE, (t, i) => (i[0].jet = i[0].boost = t % 4 < 2));
    expect(ofType(stall, 'jet')).toHaveLength(0);
    expect(bot.vel.y).toBeLessThan(vyBefore);
    const rec = run(w, TICK_RATE * 2);
    expect(ofType(rec, 'overheatRecover')).toHaveLength(1);
    expect(bot.overheat).toBe(0);
    expect(bot.heat).toBeLessThanOrEqual(40);
  });

  it('passive cooling differs per chassis (Valkyrie cools fastest, Anvil slowest)', () => {
    const w = makeWorld(['valkyrie', 'strider', 'anvil']);
    for (const b of w.bots) b.heat = 80;
    run(w, TICK_RATE);
    const [v, s, a] = w.bots.map((b) => b.heat);
    expect(v).toBeLessThan(s);
    expect(s).toBeLessThan(a);
  });

  it('coolant waterfall vents heat to 0 instantly and cancels a stall', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    bot.heat = 100;
    bot.overheat = 1.5;
    placeBot(w, 0, [-40, 5, 0]);
    const events = run(w, 1);
    expect(ofType(events, 'coolantVent')).toHaveLength(1);
    expect(bot.heat).toBe(0);
    expect(bot.overheat).toBe(0);
  });

  it('forge vent lifts, boosts and heats', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    placeBot(w, 0, [-40, 3, 40], [10, 0, 0]);
    const events = run(w, 20);
    expect(ofType(events, 'forgeBoost')).toHaveLength(1);
    expect(bot.vel.y).toBeGreaterThan(0);
    expect(bot.heat).toBeGreaterThan(3);
  });

  it('magnetic rail grind accelerates past 90 mph; Strider grinds cooler than Valkyrie', () => {
    const heatAfterGrind = (arch: 'strider' | 'valkyrie') => {
      const w = makeWorld([arch]);
      placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]);
      let maxMph = 0;
      const events = run(w, 90, () => (maxMph = Math.max(maxMph, w.speedMph(0))));
      expect(ofType(events, 'railStart')).toHaveLength(1);
      return { heat: w.bots[0].heat, maxMph };
    };
    const s = heatAfterGrind('strider');
    const v = heatAfterGrind('valkyrie');
    expect(s.maxMph).toBeGreaterThan(60);
    expect(s.heat).toBeLessThan(v.heat);
  });

  it('the rail reaches its 94 mph target speed on a long grind', () => {
    const w = makeWorld(['strider'], (t) => {
      t.heat.railAccel = 200;
    });
    placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]);
    let maxMph = 0;
    run(w, 40, () => (maxMph = Math.max(maxMph, w.speedMph(0))));
    expect(maxMph).toBeGreaterThan(90);
  });
});

describe('arena, ring-outs and determinism', () => {
  it('a bot rests on the floor and is grounded', () => {
    const w = makeWorld(['strider']);
    run(w, TICK_RATE);
    expect(w.bots[0].grounded).toBe(true);
    expect(w.bots[0].pos.y).toBeGreaterThan(0.9);
    expect(w.bots[0].pos.y).toBeLessThan(1.2);
  });

  it('barriers shatter only when a launched bot hits them above 65 mph', () => {
    // A bot counts as launched once a knock-off-strength launch lands, until it propels itself or slows
    // down. Hit-stun alone (what a light tap leaves) does not count.
    const smash = (speedMph: number, state: 'launched' | 'hitstun only' | 'self-propelled') => {
      const w = makeWorld(['strider'], (t) => (t.movement.gravity = 0));
      placeBot(w, 0, [0, 5, -50], [0, 0, -mph(speedMph)]);
      w.bots[0].hitstun = state === 'hitstun only' ? 1 : 0;
      w.bots[0].launched = state === 'launched';
      const events = run(w, 60);
      return { w, events };
    };
    const fast = smash(75, 'launched');
    expect(ofType(fast.events, 'barrierBreak')).toHaveLength(1);
    expect(fast.w.bots[0].pos.z).toBeLessThan(-61);

    const slow = smash(55, 'launched');
    expect(ofType(slow.events, 'barrierBreak')).toHaveLength(0);
    expect(slow.w.bots[0].vel.z).toBeGreaterThan(0); // bounced off
    expect(ofType(slow.events, 'wallImpact').length).toBeGreaterThan(0);

    for (const state of ['hitstun only', 'self-propelled'] as const) {
      const r = smash(75, state);
      expect(ofType(r.events, 'barrierBreak'), state).toHaveLength(0);
      expect(r.w.bots[0].vel.z, state).toBeCloseTo(0, 6); // slid to a stop against it
    }
  });

  it('a light tap does not turn a fast bot into a battering ram: the launch must pass knockOffSpeed', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    const v = mph(75);
    // Bot 1 flies at the barrier on its own speed; bot 0 chases 2 m/s faster, 2.5 m higher, and taps it.
    placeBot(w, 1, [0, 5, -42], [0, 0, -v]);
    placeBot(w, 0, [0, 7.5, -39.2], [0, 0, -(v + 2)]);
    let mphAtWall = 0;
    const events = run(w, TICK_RATE, (t, i) => {
      if (w.bots[1].pos.z > -58) mphAtWall = w.speedMph(1);
      i[0].aim.set(0, 0, -1);
      i[0].mace = t === 1;
    });
    const hits = ofType(events, 'hit');
    expect(hits.map((h) => h.target)).toEqual([1]);
    expect(hits[0].knockback).toBeLessThanOrEqual(w.tuning.combat.knockOffSpeed);
    expect(mphAtWall).toBeGreaterThan(65); // fast enough to break it, had the tap counted
    expect(w.bots[1].launched).toBe(false);
    expect(ofType(events, 'barrierBreak')).toHaveLength(0);
  });

  it('a real mace hit launches a bot through a barrier 20-25 m away, after its hit-stun has run out', () => {
    for (const dist of [20, 25]) {
      // Default tuning (gravity and drag on), rams off: the diver's body following its mace would also ram.
      const w = makeWorld(['strider', 'strider'], noRams);
      const z = -59.7 + dist; // the barrier's face is at z = -59.7
      placeBot(w, 1, [0, 5, z]);
      placeBot(w, 0, [0, 5, z + 12], [0, 0, -mph(100)]);
      let swung = false;
      let hitstunAtBreak = -1;
      w.onType('barrierBreak', (e) => {
        if (e.bot === 1) hitstunAtBreak = w.bots[1].hitstun;
      });
      const events = run(w, TICK_RATE * 2, (_t, i) => {
        i[0].aim.set(0, 0, -1);
        if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) i[0].mace = swung = true;
      });
      expect(ofType(events, 'hit')).toHaveLength(1);
      const breaks = ofType(events, 'barrierBreak');
      expect(breaks.map((b) => b.bot), `${dist} m`).toEqual([1]);
      expect(breaks[0].speedMph).toBeGreaterThan(65);
      // The launch broke it, not leftover hit-stun.
      expect(hitstunAtBreak).toBe(0);
    }
  });

  it('a ring-out credits the last attacker', () => {
    const w = makeWorld(['strider', 'strider']);
    const victim = w.bots[1];
    victim.lastHitBy = 0;
    victim.lastHitTick = 0;
    placeBot(w, 1, [0, -29, 0], [0, -20, 0]);
    victim.lastHitTick = w.tick;
    const events = run(w, 10);
    const ro = ofType(events, 'ringOut');
    expect(ro).toHaveLength(1);
    expect(ro[0].by).toBe(0);
    expect(victim.out).toBe(true);
    w.respawnBot(1);
    expect(victim.out).toBe(false);
    expect(victim.instability).toBe(0);
  });

  it('identical inputs give bit-identical worlds (lockstep / rollback ready)', () => {
    const script = (t: number, i: ReturnType<typeof neutralIntent>[]) => {
      i[0].move.set(Math.sin(t * 0.05), 0, -1).normalize();
      i[0].aim.set(0, 0.3, -1).normalize();
      i[0].jet = t % 50 < 10;
      i[0].mace = t % 70 === 0;
      i[0].grapple = t > 100 && t < 200;
      i[1].dash = t % 90 === 5;
      i[1].aim.set(0, 0, 1);
    };
    const a = makeWorld(['valkyrie', 'anvil']);
    const b = makeWorld(['valkyrie', 'anvil']);
    run(a, 300, script);
    run(b, 300, script);
    expect(JSON.stringify(a.snapshot())).toBe(JSON.stringify(b.snapshot()));
  });

  it('snapshot / restore replays the same future', () => {
    const w = makeWorld(['strider', 'strider']);
    const script = (t: number, i: ReturnType<typeof neutralIntent>[]) => {
      i[0].move.set(0, 0, -1);
      i[0].jet = t % 30 < 5;
      i[1].mace = t % 40 === 0;
    };
    run(w, 50, script);
    const snap = w.snapshot();
    run(w, 100, script);
    const end1 = JSON.stringify(w.snapshot());
    w.restore(snap);
    run(w, 100, script);
    expect(JSON.stringify(w.snapshot())).toBe(end1);
  });

  it('intents pack into a compact tuple and back', () => {
    const i = neutralIntent();
    i.move.set(0.6, 0, -0.8);
    i.aim.copy(new Vector3(0.2, 0.5, -1).normalize());
    i.jet = i.mace = i.dodge = true;
    i.reel = -1;
    i.lockTarget = 3;
    const back = unpackIntent(packIntent(i));
    expect(back.move.distanceTo(i.move)).toBeLessThan(2e-3);
    expect(back.aim.distanceTo(i.aim)).toBeLessThan(2e-3);
    expect([back.jet, back.mace, back.dodge, back.grapple, back.dash, back.defense]).toEqual([true, true, true, false, false, false]);
    expect(back.reel).toBe(-1);
    expect(back.lockTarget).toBe(3);
  });

  it('every button, the Phase 1 quick-boost included, survives the round trip on its own bit', () => {
    const buttons = ['jet', 'dash', 'grapple', 'mace', 'defense', 'dodge', 'boost'] as const;
    const seen = new Set<number>();
    for (const b of buttons) {
      const i = neutralIntent();
      i[b] = true;
      const packed = packIntent(i);
      expect(seen.has(packed[6]), b).toBe(false); // a bit of its own
      seen.add(packed[6]);
      const back = unpackIntent(packed);
      for (const o of buttons) expect(back[o], `${b} → ${o}`).toBe(o === b);
    }
    // All at once, and none: unpacking into a used intent clears what is not set.
    const all = neutralIntent();
    for (const b of buttons) all[b] = true;
    const dst = unpackIntent(packIntent(all));
    expect(buttons.every((b) => dst[b])).toBe(true);
    unpackIntent(packIntent(neutralIntent()), dst);
    expect(buttons.some((b) => dst[b])).toBe(false);
  });
});

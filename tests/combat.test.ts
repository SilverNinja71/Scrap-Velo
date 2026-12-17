import { describe, expect, it } from 'vitest';
import { mph, TICK_RATE } from '../src/sim/constants';
import { computeHit } from '../src/sim/combat';
import { aimAt, makeWorld, noRams, ofType, placeBot, run } from './helpers';

describe('momentum damage formula', () => {
  const w = makeWorld(['strider', 'strider', 'valkyrie', 'anvil']);
  const [s1, s2, valk, anvil] = w.bots;

  it('a stationary swing (<15 mph) barely nudges', () => {
    const out = computeHit(w.tuning, s1, s2, 0, 0);
    expect(out.speedMph).toBeLessThan(15);
    expect(out.instabilityGain).toBeLessThanOrEqual(1);
    expect(out.knockback).toBeLessThanOrEqual(w.tuning.combat.minimalKnockbackMax);
    expect(out.shockwave).toBe(false);
  });

  it('an 80 mph strike: ~60 ms hit-stop, shockwave, big Instability gain', () => {
    const out = computeHit(w.tuning, s1, s2, mph(80) - mph(w.tuning.combat.tapSwingBonusMph), 0);
    expect(out.speedMph).toBeCloseTo(80, 6);
    expect(out.hitstop).toBeCloseTo(0.06, 6);
    expect(out.shockwave).toBe(true);
    expect(out.instabilityGain).toBeGreaterThan(20);
  });

  it('damage rises steeply with speed', () => {
    const slow = computeHit(w.tuning, s1, s2, mph(30), 0);
    const fast = computeHit(w.tuning, s1, s2, mph(90), 0);
    expect(fast.instabilityGain).toBeGreaterThan(slow.instabilityGain * 4);
    expect(fast.knockback).toBeGreaterThan(slow.knockback * 2);
  });

  it('Instability % amplifies knockback', () => {
    s2.instability = 0;
    const fresh = computeHit(w.tuning, s1, s2, mph(60), 0);
    s2.instability = 150;
    const cooked = computeHit(w.tuning, s1, s2, mph(60), 0);
    s2.instability = 0;
    expect(cooked.knockback).toBeGreaterThan(fresh.knockback * 2);
  });

  it('chassis matter: Anvil hits harder and takes less, Valkyrie the reverse', () => {
    const intoAnvil = computeHit(w.tuning, s1, anvil, mph(60), 0);
    const intoValk = computeHit(w.tuning, s1, valk, mph(60), 0);
    expect(intoAnvil.knockback).toBeLessThan(intoValk.knockback * 0.7);
    const byAnvil = computeHit(w.tuning, anvil, s2, mph(60), 0);
    const byValk = computeHit(w.tuning, valk, s2, mph(60), 0);
    expect(byAnvil.hitstop).toBeGreaterThan(byValk.hitstop * 1.5);
    expect(byAnvil.instabilityGain).toBeGreaterThan(byValk.instabilityGain);
  });

  it('a charged swing adds bonus speed, gain and knockback', () => {
    const tap = computeHit(w.tuning, s1, s2, mph(40), 0);
    const charged = computeHit(w.tuning, s1, s2, mph(40), 1);
    expect(charged.speedMph - tap.speedMph).toBeCloseTo(w.tuning.combat.chargeSwingBonusMph, 6);
    expect(charged.knockback).toBeGreaterThan(tap.knockback);
  });
});

/** Bot 0 flies at bot 1 at `speed` m/s and swings when in reach. */
function diveAt(speed: number, defenderParries = false, withBystander = false) {
  const w = makeWorld(withBystander ? ['strider', 'strider', 'strider'] : ['strider', 'strider'], (t) => {
    noRams(t); // a mace dive: the diver's body arriving after its mace would also score a ram
    t.movement.gravity = 0;
    t.movement.airDragLinear = 0;
    t.movement.airDragQuadratic = 0;
  });
  const atParry = { stagger: 0, counter: 0, attackerVz: 0 };
  w.onType('parry', () => {
    atParry.stagger = w.bots[0].mace.stagger;
    atParry.counter = w.bots[1].counterTimer;
    atParry.attackerVz = w.bots[0].vel.z;
  });
  placeBot(w, 0, [0, 20, 0], [0, 0, -speed]);
  placeBot(w, 1, [0, 20, -12]);
  if (withBystander) placeBot(w, 2, [2.5, 20, -13.5]);
  let swung = false;
  const events = run(w, TICK_RATE, (_t, i) => {
    i[0].aim.set(0, 0, -1);
    const d = w.bots[0].pos.distanceTo(w.bots[1].pos);
    if (!swung && d < 5) {
      i[0].mace = true;
      swung = true;
    }
    if (defenderParries && d < 9) i[1].defense = true;
  });
  return { w, events, atParry };
}

describe('mace hits in the world', () => {
  it('a slingshot-speed dive lands, freezes both bots, then launches the target', () => {
    const { w, events } = diveAt(mph(85));
    const hits = ofType(events, 'hit');
    expect(hits).toHaveLength(1);
    const hit = hits[0];
    expect(hit.speedMph).toBeGreaterThan(80);
    expect(hit.shockwave).toBe(true);
    expect(w.bots[1].instability).toBeCloseTo(hit.instabilityGain, 6);
    expect(w.bots[1].vel.length()).toBeGreaterThan(20);
    expect(w.bots[1].lastHitBy).toBe(0);
  });

  it('hit-stop holds both bots in place', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0], [0, 0, -mph(85)]);
    placeBot(w, 1, [0, 20, -12]);
    let frozenAt: [number, number] | null = null;
    let swung = false;
    run(w, TICK_RATE, (_t, i) => {
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) {
        i[0].mace = swung = true;
      }
      if (w.bots[1].hitstop > 0 && !frozenAt) frozenAt = [w.bots[0].pos.z, w.bots[1].pos.z];
      if (frozenAt && w.bots[1].hitstop > 0.02) {
        expect(w.bots[0].pos.z).toBe(frozenAt[0]);
        expect(w.bots[1].pos.z).toBe(frozenAt[1]);
      }
    });
    expect(frozenAt).not.toBeNull();
  });

  it('a slow swing does almost nothing', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -2.8]);
    const events = run(w, 40, (t, i) => {
      i[0].aim.set(0, 0, -1);
      i[0].mace = t === 1;
    });
    const hit = ofType(events, 'hit')[0];
    expect(hit).toBeDefined();
    expect(hit.speedMph).toBeLessThan(15);
    expect(w.bots[1].instability).toBeLessThan(1);
  });

  it('Magnetic Pulse Parry deflects the strike and recoils the attacker', () => {
    const { w, events, atParry } = diveAt(mph(85), true);
    expect(ofType(events, 'hit')).toHaveLength(0);
    expect(ofType(events, 'parry')).toHaveLength(1);
    expect(w.bots[1].instability).toBe(0);
    // Attacker was flying -z at 38 m/s; now bounced back +z at half that.
    expect(atParry.attackerVz).toBeCloseTo(mph(85) * 0.5, 1);
    expect(atParry.counter).toBeCloseTo(w.tuning.defense.counterWindow, 6);
    expect(atParry.stagger).toBeCloseTo(w.tuning.defense.attackerStagger, 6);
    expect(w.bots[1].parryCooldown).toBe(0);
  });

  it('LB parries while an enemy cable is on you and the EMP is cooling down', () => {
    const w = makeWorld(['strider', 'strider'], (t) => {
      t.movement.gravity = 0;
      t.movement.airDragLinear = 0;
      t.movement.airDragQuadratic = 0;
    });
    placeBot(w, 0, [0, 20, 0]);
    placeBot(w, 1, [0, 20, -15]);
    const [attacker, defender] = w.bots;
    const tether = (n: number) =>
      run(w, n, (_t, i) => {
        i[0].grapple = true;
        i[0].aim.copy(aimAt(attacker.pos, defender.pos));
      });
    tether(20);
    expect(attacker.grapple.phase).toBe('latched');
    // EMP: the cable snaps and the EMP goes on its 3 s cooldown.
    const snap = run(w, 2, (t, i) => {
      i[0].grapple = true;
      i[1].defense = t === 1;
    });
    expect(ofType(snap, 'cableSnap')).toHaveLength(1);
    // The attacker waits out its 1.5 s winch stun and latches again, well inside the EMP cooldown.
    run(w, Math.ceil(w.tuning.defense.empWinchStun * TICK_RATE) + 2);
    tether(20);
    expect(attacker.grapple.phase).toBe('latched');
    expect(defender.empCooldown).toBeGreaterThan(1);
    expect(defender.parryCooldown).toBe(0);

    // Now it whips in at 85 mph and swings; the defender holds LB as the attacker closes.
    attacker.vel.set(0, 0, -mph(85));
    let swung = false;
    const events = run(w, TICK_RATE / 2, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.set(0, 0, -1);
      const d = attacker.pos.distanceTo(defender.pos);
      if (!swung && d < 5) i[0].mace = swung = true;
      i[1].defense = d < 9;
    });
    expect(ofType(events, 'cableSnap')).toHaveLength(0);
    expect(ofType(events, 'hit')).toHaveLength(0);
    expect(ofType(events, 'parry').map((p) => [p.defender, p.attacker])).toEqual([[1, 0]]);
    expect(defender.instability).toBe(0);
  });

  it('a parry that catches nothing goes on a 4 s cooldown', () => {
    const w = makeWorld(['strider']);
    const events = run(w, 60, (t, i) => {
      i[0].defense = t < 50;
    });
    expect(ofType(events, 'parryWhiff')).toHaveLength(1);
    expect(w.bots[0].parryCooldown).toBeGreaterThan(3.5);
  });

  it('shockwave pushes a bystander', () => {
    const { w, events } = diveAt(mph(90), false, true);
    const sw = ofType(events, 'shockwave');
    expect(sw).toHaveLength(1);
    expect(sw[0].affected).toContain(2);
    expect(w.bots[2].instability).toBeGreaterThan(0);
  });

  it('Mace-to-Mace Clash: simultaneous swings lock, freeze 80 ms and push apart', () => {
    const w = makeWorld(['strider', 'strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0], [0, 0, -15]);
    placeBot(w, 1, [0, 20, -10], [0, 0, 15]);
    let swung = false;
    const events = run(w, TICK_RATE / 2, (_t, i) => {
      i[0].aim.set(0, 0, -1);
      i[1].aim.set(0, 0, 1);
      if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 7.5) {
        i[0].mace = i[1].mace = swung = true;
      }
    });
    const clash = ofType(events, 'clash');
    expect(clash).toHaveLength(1);
    expect(clash[0].hitstop).toBeCloseTo(0.08, 6);
    expect(ofType(events, 'hit')).toHaveLength(0);
    expect(w.bots[0].vel.z).toBeGreaterThan(0);
    expect(w.bots[1].vel.z).toBeLessThan(0);
  });

  it('Air-Brake Dodge costs 25 % heat and grants evade frames', () => {
    const w = makeWorld(['strider'], (t) => (t.movement.gravity = 0));
    placeBot(w, 0, [0, 20, 0], [0, 0, -30]);
    const events = run(w, 2, (t, i) => {
      i[0].dodge = t === 0;
      i[0].move.set(1, 0, 0);
    });
    expect(ofType(events, 'dodge')).toHaveLength(1);
    const bot = w.bots[0];
    expect(bot.heat).toBeGreaterThan(24);
    expect(bot.invuln).toBeGreaterThan(0);
    expect(bot.vel.x).toBeGreaterThan(10);
    expect(Math.abs(bot.vel.z)).toBeLessThan(12);
  });
});

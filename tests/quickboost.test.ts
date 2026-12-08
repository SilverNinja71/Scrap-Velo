import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { testFloor } from '../src/arenas/scrapyardGreybox';
import { presetById } from '../src/data/presets';
import { profileOf } from '../src/sim/bot';
import { computeRam } from '../src/sim/combat';
import { TICK_RATE, toMph } from '../src/sim/constants';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { makeWorld, ofType, placeBot, run } from './helpers';

/** A world of preset builds standing on the test floor, `gap` metres apart along -Z, settled. */
function presetWorld(ids: string[], gap = 20, tweak?: (t: Tuning) => void): World {
  const t = defaultTuning();
  tweak?.(t);
  const w = new World(testFloor(), t);
  ids.forEach((id, i) => {
    const p = presetById(id)!;
    w.addBot({ name: p.name, loadout: p.loadout }, 0);
    const b = w.bots[i];
    placeBot(w, i, [0, profileOf(b).radius + 0.01, -i * gap]);
  });
  run(w, 30);
  return w;
}

const boosts = (events: ReturnType<typeof run>) => ofType(events, 'jet').filter((e) => e.kind === 'boost');
const FORWARD = new Vector3(0, 0, -1);

describe('quick-boost (Shift)', () => {
  it('with no stick it bursts along the aim at boostSpeed × the build\'s boostMult, for a flat 25 % heat', () => {
    const w = presetWorld(['anvil']);
    const bot = w.bots[0];
    expect(bot.grounded).toBe(true);
    const events = run(w, 1, (_t, i) => {
      i[0].boost = true;
      i[0].aim.copy(FORWARD);
    });
    expect(boosts(events)).toHaveLength(1);
    const want = w.tuning.movement.boostSpeed * profileOf(bot).boostMult;
    expect(-bot.vel.z).toBeGreaterThan(want * 0.97);
    expect(-bot.vel.z).toBeLessThanOrEqual(want + 1e-6);
    expect(Math.abs(bot.vel.x)).toBeLessThan(1e-6);
    // Flat 25 %: the Anvil's low heat gain (×0.75) does not discount it.
    expect(profileOf(bot).heatGainMult).toBeLessThan(1);
    expect(bot.heat).toBeCloseTo(25, 6);
    expect(bot.boostTime).toBeGreaterThan(0);
  });

  it('a tap boosts once; holding Shift does not repeat, and a second tap inside the 0.3 s cooldown is ignored', () => {
    const w = presetWorld(['strider']);
    const held = run(w, 60, (_t, i) => (i[0].boost = true));
    expect(boosts(held)).toHaveLength(1);
    run(w, 60);
    const cd = Math.round(w.tuning.movement.boostCooldown * TICK_RATE);
    const taps = run(w, 2 * cd, (t, i) => (i[0].boost = t === 0 || t === cd - 6 || t === cd + 6));
    expect(boosts(taps)).toHaveLength(2);
  });

  it('the stick picks the direction over the aim, and holding Space tilts it up off the ground', () => {
    const w = presetWorld(['strider']);
    const bot = w.bots[0];
    run(w, 1, (_t, i) => {
      i[0].boost = true;
      i[0].aim.copy(FORWARD);
      i[0].move.set(1, 0, 0);
    });
    expect(bot.vel.x).toBeGreaterThan(25);
    expect(Math.abs(bot.vel.z)).toBeLessThan(2);

    const w2 = presetWorld(['strider']);
    const b2 = w2.bots[0];
    run(w2, 1, (_t, i) => {
      i[0].boost = true;
      i[0].jet = true;
      i[0].move.set(1, 0, 0);
    });
    expect(b2.vel.y).toBeGreaterThan(5);
    expect(b2.grounded).toBe(false);
  });

  it('never slows a faster bot: the speed along the burst is raised to the boost speed, not capped at it', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    placeBot(w, 0, [0, 20, 0], [0, 0, -50]);
    run(w, 1, (_t, i) => {
      i[0].boost = true;
      i[0].aim.copy(FORWARD);
    });
    expect(-bot.vel.z).toBeGreaterThan(48);
  });

  it('lighter builds boost harder (boostMult comes from the parts\' dash impulse per mass)', () => {
    const w = presetWorld(['valkyrie', 'anvil']);
    run(w, 1, (_t, i) => {
      for (const it of i) {
        it.boost = true;
        it.aim.set(1, 0, 0);
      }
    });
    const [v, a] = w.bots;
    expect(v.vel.x / a.vel.x).toBeCloseTo(profileOf(v).boostMult / profileOf(a).boostMult, 1);
    expect(v.vel.x).toBeGreaterThan(a.vel.x * 1.4);
  });

  it('four boosts from cold, back to back, overheat the thrusters (the fourth still fires); a stalled bot cannot boost', () => {
    const w = presetWorld(['strider']);
    const bot = w.bots[0];
    // As fast as the cooldown allows: passive cooling waits coolDelay (0.35 s) after each boost.
    const gap = Math.round(w.tuning.movement.boostCooldown * TICK_RATE) + 2;
    expect(gap / TICK_RATE).toBeLessThan(w.tuning.heat.coolDelay);
    const events = run(w, gap * 6, (t, i) => (i[0].boost = t % gap === 0));
    expect(boosts(events)).toHaveLength(4);
    expect(ofType(events, 'overheat')).toHaveLength(1);
    expect(bot.overheat).toBeGreaterThan(0);
  });

  it('does not fire in hit-stun', () => {
    const w = presetWorld(['strider']);
    w.bots[0].hitstun = 0.5;
    const events = run(w, 1, (_t, i) => (i[0].boost = true));
    expect(boosts(events)).toHaveLength(0);
  });

  it('the boost window cuts drag and gravity: the same burst carries further with it than without it', () => {
    const carry = (window: number) => {
      const w = makeWorld(['strider'], (t) => (t.movement.boostWindow = window));
      placeBot(w, 0, [10, 20, 10]);
      run(w, 1, (_t, i) => {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      });
      run(w, Math.round(0.6 * TICK_RATE));
      return -w.bots[0].pos.z;
    };
    expect(carry(0.35)).toBeGreaterThan(carry(0) + 0.3);
  });

  it('on the ground the window cuts the skid too, so a burst at a rival 8 m away keeps most of its speed', () => {
    const speedAt = (window: number) => {
      const w = presetWorld(['strider'], 0, (t) => (t.movement.boostWindow = window));
      run(w, 1, (_t, i) => {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      });
      run(w, Math.round(0.2 * TICK_RATE));
      return { grounded: w.bots[0].grounded, speed: -w.bots[0].vel.z, boost: w.tuning.movement.boostSpeed };
    };
    const open = speedAt(0.35);
    const shut = speedAt(0);
    expect(open.grounded).toBe(true);
    expect(open.speed).toBeGreaterThan(0.9 * open.boost);
    expect(open.speed).toBeGreaterThan(shut.speed + 3);
  });
});

describe('boost-ram (momentum is damage)', () => {
  /** Bot 0 quick-boosts at bot 1 standing `gap` m ahead; returns the events of the next second. */
  function ram(ids: string[], gap = 8, tweak?: (t: Tuning) => void) {
    const w = presetWorld(ids, gap, tweak);
    const events = run(w, TICK_RATE, (t, i) => {
      if (t === 0) {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      }
    });
    return { w, events };
  }

  it('a boost into a standing bot lands a ram: Instability, a launch away, ram cooldown and the boost bonus', () => {
    const { w, events } = ram(['strider', 'strider']);
    const hits = ofType(events, 'hit');
    expect(hits).toHaveLength(1);
    const [hit] = hits;
    expect(hit.source).toBe('ram');
    expect([hit.attacker, hit.target]).toEqual([0, 1]);
    // Boost speed (30 m/s ≈ 67 mph, less a little skid) plus the 10 mph window bonus.
    expect(hit.speedMph).toBeGreaterThan(toMph(0.9 * w.tuning.movement.boostSpeed) + w.tuning.combat.ramBoostBonusMph);
    expect(w.bots[1].instability).toBeGreaterThan(0);
    expect(w.bots[0].instability).toBe(0);
    expect(w.bots[1].pos.z).toBeLessThan(-8 - 4);
  });

  it('a push below ramMinSpeed is only a bump', () => {
    const w = presetWorld(['strider', 'strider'], 4);
    w.bots[0].vel.set(0, 0, -(w.tuning.combat.ramMinSpeed - 3));
    const events = run(w, TICK_RATE);
    expect(ofType(events, 'hit')).toHaveLength(0);
    expect(w.bots[1].instability).toBe(0);
  });

  it('head-on boosts at similar speeds Boost-Clash: both bounce apart and neither takes Instability', () => {
    const w = presetWorld(['strider', 'strider'], 12);
    const events = run(w, TICK_RATE, (t, i) => {
      if (t !== 0) return;
      i[0].boost = i[1].boost = true;
      i[0].aim.set(0, 0, -1);
      i[1].aim.set(0, 0, 1);
    });
    const clashes = ofType(events, 'clash');
    expect(clashes).toHaveLength(1);
    expect(clashes[0].ram).toBe(true);
    expect(ofType(events, 'hit')).toHaveLength(0);
    expect(w.bots[0].instability + w.bots[1].instability).toBe(0);
    expect(w.bots[0].vel.z).toBeGreaterThanOrEqual(0); // pushed back the way it came
    expect(w.bots[1].vel.z).toBeLessThanOrEqual(0);
  });

  it('a bot on ram cooldown cannot ram (it only bumps)', () => {
    const w = presetWorld(['strider', 'strider'], 8);
    w.bots[0].ramCooldown = 5;
    const events = run(w, TICK_RATE / 2, (t, i) => {
      if (t === 0) {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      }
    });
    expect(ofType(events, 'hit')).toHaveLength(0);
  });

  it('harder rams from heavier, punchier builds and from more speed', () => {
    const w = presetWorld(['valkyrie', 'anvil', 'strider'], 30);
    const [valk, anvil, target] = w.bots;
    const t = w.tuning;
    const gain = (rammer: typeof valk, speed: number) => computeRam(t, rammer, target, speed, 0).instabilityGain;
    expect(gain(anvil, 25)).toBeGreaterThan(gain(valk, 25) * 1.2);
    expect(gain(valk, 30)).toBeGreaterThan(gain(valk, 20));
    expect(computeRam(t, valk, target, 30, 0).knockback).toBeGreaterThan(computeRam(t, valk, target, 20, 0).knockback);
    // A heavy target flies less far from the same ram.
    expect(computeRam(t, valk, anvil, 25, 0).knockback).toBeLessThan(computeRam(t, valk, target, 25, 0).knockback);
  });

  it('the outcome does not depend on bot ids', () => {
    const outcome = (rammerFirst: boolean) => {
      const w = presetWorld(rammerFirst ? ['ripper', 'anvil'] : ['anvil', 'ripper'], 8);
      const [r, a] = rammerFirst ? [0, 1] : [1, 0];
      placeBot(w, r, [0, profileOf(w.bots[r]).radius + 0.01, 0]);
      placeBot(w, a, [0, profileOf(w.bots[a]).radius + 0.01, -8]);
      run(w, 30);
      const events = run(w, TICK_RATE, (t, i) => {
        if (t === 0) {
          i[r].boost = true;
          i[r].aim.copy(FORWARD);
        }
      });
      const [hit] = ofType(events, 'hit');
      return { mph: hit.speedMph, gain: w.bots[a].instability, z: w.bots[a].pos.z, attacker: hit.attacker === r };
    };
    const one = outcome(true);
    const two = outcome(false);
    expect(one.attacker && two.attacker).toBe(true);
    expect(two.mph).toBeCloseTo(one.mph, 9);
    expect(two.gain).toBeCloseTo(one.gain, 9);
    expect(two.z).toBeCloseTo(one.z, 6);
  });
});

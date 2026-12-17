import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { testFloor } from '../src/arenas/scrapyardGreybox';
import { cloneLoadout, SOCKETS } from '../src/data/loadout';
import { PRESETS, presetById } from '../src/data/presets';
import { profileOf } from '../src/sim/bot';
import { computeRam } from '../src/sim/combat';
import { mph, NO_BOT, TICK_RATE, toMph } from '../src/sim/constants';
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

  it('a tap boosts once and holding Shift does not repeat; a tap early in the cooldown is dropped, one in its last boostBuffer fires as it ends', () => {
    const w = presetWorld(['strider']);
    const held = run(w, 60, (_t, i) => (i[0].boost = true));
    expect(boosts(held)).toHaveLength(1);
    const m = w.tuning.movement;
    const cd = Math.round(m.boostCooldown * TICK_RATE);
    const buf = Math.round(m.boostBuffer * TICK_RATE);
    const ticks: number[] = [];
    w.onType('jet', (e) => {
      if (e.kind === 'boost') ticks.push(w.tick);
    });
    run(w, 60);
    run(w, 2 * cd, (t, i) => (i[0].boost = t === 0 || t === cd - buf - 6));
    expect(ticks).toHaveLength(1);
    run(w, 60);
    ticks.length = 0;
    run(w, 2 * cd, (t, i) => (i[0].boost = t === 0 || t === cd - 6));
    expect(ticks).toHaveLength(2);
    expect(ticks[1] - ticks[0]).toBeGreaterThanOrEqual(cd);
    expect(ticks[1] - ticks[0]).toBeLessThanOrEqual(cd + 1);
  });

  it('the stick picks the direction over the aim, and Space pressed with Shift tilts it up off the ground', () => {
    const w = presetWorld(['strider']);
    const bot = w.bots[0];
    run(w, 1, (_t, i) => {
      i[0].boost = true;
      i[0].aim.copy(FORWARD);
      i[0].move.set(1, 0, 0);
    });
    expect(bot.vel.x).toBeGreaterThan(25);
    expect(Math.abs(bot.vel.z)).toBeLessThan(2);

    // The same tick's ground jump alone leaves about 6.5 m/s up after the boost (it keeps 60 % of it).
    const tilted = (climb: number) => {
      const w2 = presetWorld(['strider'], 20, (t) => (t.movement.boostClimb = climb));
      const b2 = w2.bots[0];
      run(w2, 1, (_t, i) => {
        i[0].boost = true;
        i[0].jet = true;
        i[0].move.set(1, 0, 0);
      });
      expect(b2.grounded).toBe(false);
      return b2.vel.y;
    };
    expect(tilted(0.6)).toBeGreaterThan(tilted(0) + 8);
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

  it('the boost window cuts gravity: a level air boost drops less over the window with it than without it', () => {
    const drop = (scale: number) => {
      const w = makeWorld(['strider'], (t) => (t.movement.boostGravityScale = scale));
      placeBot(w, 0, [10, 20, 10]);
      run(w, 1, (_t, i) => {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      });
      run(w, Math.round(w.tuning.movement.boostWindow * TICK_RATE) - 1);
      expect(w.bots[0].boostTime).toBeGreaterThan(0);
      return 20 - w.bots[0].pos.y;
    };
    expect(drop(1)).toBeGreaterThan(drop(defaultTuning().movement.boostGravityScale) + 0.8);
  });

  it('the boost window cuts drag: the same burst carries further with it than without it', () => {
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

  /**
   * Two Striders 4 m apart in still air (no gravity or drag); bot 0 drifts into bot 1 at `speed` (inside a
   * quick-boost's window if `boosting`) while bot 1 drifts away from it at `fleeing`.
   */
  function drift(speed: number, boosting = false, fleeing = 0) {
    const w = presetWorld(['strider', 'strider'], 4, (t) => {
      t.movement.gravity = 0;
      t.movement.airDragLinear = t.movement.airDragQuadratic = 0;
    });
    placeBot(w, 0, [0, 10, 0], [0, 0, -speed]);
    placeBot(w, 1, [0, 10, -4], [0, 0, -fleeing]);
    if (boosting) w.bots[0].boostTime = w.tuning.movement.boostWindow;
    const z1 = w.bots[1].pos.z;
    const events = run(w, TICK_RATE / 2);
    // The bodies met: bot 1 was pushed on faster than it drifted.
    const met = w.bots[1].pos.z < z1 - fleeing * 0.5 - 0.1;
    return { w, met, hits: ofType(events, 'hit') };
  }

  it('running into a bot only bumps it: unboosted it takes ramSpeedOverRun × the run speed, boosting ramMinSpeed', () => {
    const c = defaultTuning().combat;
    const runSpeed = profileOf(presetWorld(['strider']).bots[0]).maxGroundSpeed;
    expect(c.ramSpeedOverRun * runSpeed).toBeGreaterThan(c.ramMinSpeed);
    const atRun = drift(runSpeed);
    expect(atRun.met).toBe(true);
    expect(atRun.hits).toHaveLength(0);
    expect(atRun.w.bots[1].instability).toBe(0);
    const overRun = drift(1.3 * runSpeed);
    expect(overRun.hits.map((h) => [h.attacker, h.target])).toEqual([[0, 1]]);
    const boosted = drift(c.ramMinSpeed + 1, true);
    expect(boosted.hits.map((h) => [h.attacker, h.target])).toEqual([[0, 1]]);
    expect(boosted.w.bots[1].instability).toBeGreaterThan(0);
    const slowBoost = drift(c.ramMinSpeed - 3, true);
    expect(slowBoost.met).toBe(true);
    expect(slowBoost.hits).toHaveLength(0);
  });

  it('catching a bot that flees almost as fast is only a bump: the impact must reach ramMinImpact', () => {
    const c = defaultTuning().combat;
    const graze = drift(20, true, 20 - (c.ramMinImpact - 2));
    expect(graze.met).toBe(true);
    expect(graze.hits).toHaveLength(0);
    const caught = drift(20, true, 20 - (c.ramMinImpact + 2));
    expect(caught.hits).toHaveLength(1);
  });

  it('running into a standing bot and pushing on for 2 s scores nothing', () => {
    const w = presetWorld(['strider', 'strider'], 8);
    const z1 = w.bots[1].pos.z;
    const events = run(w, 2 * TICK_RATE, (_t, i) => i[0].move.set(0, 0, -1));
    expect(w.bots[1].pos.z).toBeLessThan(z1 - 0.5); // pushed along
    expect(ofType(events, 'hit')).toHaveLength(0);
    expect(ofType(events, 'clash')).toHaveLength(0);
    expect(w.bots[1].instability).toBe(0);
  });

  it('a boost into a Valkyrie running at you is one ram: no Boost-Clash, no counter-ram, no micro-hits', () => {
    const w = presetWorld(['strider', 'valkyrie'], 30);
    const events = run(w, 2 * TICK_RATE, (t, i) => {
      i[1].move.set(0, 0, 1); // runs at bot 0 the whole time
      if (t === Math.round(0.5 * TICK_RATE)) {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      }
    });
    expect(ofType(events, 'clash')).toHaveLength(0);
    expect(ofType(events, 'hit').map((h) => [h.attacker, h.target])).toEqual([[0, 1]]);
  });

  it('a ram freezes 20–60 ms for every preset at Mk 0 and Mk III, light to heavy; 80 mph freezes the full 60', () => {
    const c = defaultTuning().combat;
    const w = presetWorld(PRESETS.map((p) => p.id), 30);
    const target = w.bots[0];
    for (const p of PRESETS) {
      for (const mk of [0, 3] as const) {
        const loadout = cloneLoadout(p.loadout);
        for (const s of SOCKETS) loadout[s].mk = mk;
        const rammer = w.bots[PRESETS.indexOf(p)];
        w.setChassis(rammer.id, { name: p.name, loadout });
        for (const boost of [0, 0.35]) {
          rammer.boostTime = boost;
          for (const own of [12, 16, 24, 32, 45, 60]) {
            const hs = computeRam(w.tuning, rammer, target, own, 0).hitstop;
            expect(hs, `${p.id} Mk ${mk} at ${own} m/s`).toBeGreaterThanOrEqual(c.hitstopMin - 1e-9);
            expect(hs, `${p.id} Mk ${mk} at ${own} m/s`).toBeLessThanOrEqual(c.ramHitstopMax + 1e-9);
          }
        }
        rammer.boostTime = 0;
      }
    }
    const strider = w.bots[PRESETS.findIndex((p) => p.id === 'strider')];
    w.setChassis(strider.id, { name: 'Strider', loadout: presetById('strider')!.loadout });
    expect(computeRam(w.tuning, strider, target, mph(80), 0).hitstop).toBeCloseTo(c.ramHitstopMax, 3);
  });

  it('a Boost-Clash pushes both bots apart at clashPush / √mass, freezes both 80 ms and ends both boosts', () => {
    const w = presetWorld(['strider', 'strider'], 12);
    const c = w.tuning.combat;
    let clashTick = -1;
    for (let k = 0; k < TICK_RATE && clashTick < 0; k++) {
      const ev = run(w, 1, (_t, i) => {
        if (k > 0) return;
        i[0].boost = i[1].boost = true;
        i[0].aim.set(0, 0, -1);
        i[1].aim.set(0, 0, 1);
      });
      if (ofType(ev, 'clash').length) clashTick = k;
    }
    expect(clashTick).toBeGreaterThan(0);
    const [a, b] = w.bots;
    for (const bot of [a, b]) {
      expect(bot.hitstop).toBeCloseTo(c.clashHitstop, 9);
      expect(bot.boostTime).toBe(0);
      expect(bot.boostSettling).toBe(false);
    }
    // Frozen 80 ms (to the tick), then the push lands.
    const frozen = Math.round(c.clashHitstop * TICK_RATE);
    run(w, frozen - 1);
    expect(a.hasPendingLaunch && b.hasPendingLaunch).toBe(true);
    run(w, 1);
    expect(a.hasPendingLaunch || b.hasPendingLaunch).toBe(false);
    const push = c.clashPush / Math.sqrt(profileOf(a).mass);
    expect(a.vel.z).toBeGreaterThan(push - 0.5);
    expect(a.vel.z).toBeLessThan(push + 0.5);
    expect(-b.vel.z).toBeGreaterThan(push - 0.5);
    expect(-b.vel.z).toBeLessThan(push + 0.5);
  });

  it('a ram puts the rammer on ram cooldown, and a Boost-Clash puts both bots on it', () => {
    const cd = defaultTuning().combat.ramCooldown;
    /** Steps tick by tick from the boost until the first `type` event; the bots as they are on that tick. */
    const until = (w: World, type: 'hit' | 'clash', boosters: [number, number][]) => {
      for (let k = 0; k < TICK_RATE; k++) {
        const ev = run(w, 1, (_t, i) => {
          if (k > 0) return;
          for (const [id, dz] of boosters) {
            i[id].boost = true;
            i[id].aim.set(0, 0, dz);
          }
        });
        if (ofType(ev, type).length > 0) return w.bots;
      }
      throw new Error(`no ${type}`);
    };
    const [rammer, target] = until(presetWorld(['strider', 'strider'], 8), 'hit', [[0, -1]]);
    expect(rammer.ramCooldown).toBe(cd); // set as the ram lands (and frozen in hit-stop, it does not count down)
    expect(target.ramCooldown).toBe(0);
    const [a, b] = until(presetWorld(['strider', 'strider'], 12), 'clash', [[0, -1], [1, 1]]);
    expect([a.ramCooldown, b.ramCooldown]).toEqual([cd, cd]);
  });

  it('a bot thrown into a bystander only bumps it: no ram, no Instability and no kill credit for the thrown bot', () => {
    // Strider rams a Valkyrie (71 mph) into a Strider standing 6 m behind it; the Valkyrie arrives still in
    // hit-stun at about 18 m/s, well over ramMinSpeed.
    const w = presetWorld(['strider', 'valkyrie', 'strider'], 8);
    placeBot(w, 2, [0, profileOf(w.bots[2]).radius + 0.01, -14]);
    run(w, 30);
    const z2 = w.bots[2].pos.z;
    const events = run(w, TICK_RATE, (t, i) => {
      if (t === 0) {
        i[0].boost = true;
        i[0].aim.copy(FORWARD);
      }
    });
    expect(ofType(events, 'hit').map((h) => [h.attacker, h.target])).toEqual([[0, 1]]);
    expect(w.bots[2].pos.z).toBeLessThan(z2 - 0.5); // it was hit by the thrown body
    expect(w.bots[2].instability).toBe(0);
    expect(w.bots[2].lastHitBy).toBe(NO_BOT);
  });

  it('the ram point, and so a shockwave on a bystander, does not depend on bot ids', () => {
    // A Valkyrie boost-rams a Strider (over shockwaveMph) with a Strider bystander 6 m to the side of it.
    const outcome = (rammerFirst: boolean) => {
      const w = presetWorld(['strider', 'strider', 'strider'], 30);
      const [r, tg] = rammerFirst ? [0, 1] : [1, 0];
      const valk = presetById('valkyrie')!;
      w.setChassis(r, { name: valk.name, loadout: valk.loadout });
      placeBot(w, r, [0, profileOf(w.bots[r]).radius + 0.01, 0]);
      placeBot(w, tg, [0, profileOf(w.bots[tg]).radius + 0.01, -8]);
      placeBot(w, 2, [6, profileOf(w.bots[2]).radius + 0.01, -8]);
      run(w, 30);
      const events = run(w, TICK_RATE / 2, (t, i) => {
        if (t === 0) {
          i[r].boost = true;
          i[r].aim.copy(FORWARD);
        }
      });
      const [hit] = ofType(events, 'hit').filter((h) => h.attacker === r);
      return { hit, waves: ofType(events, 'shockwave').length, gain: w.bots[2].instability, by: w.bots[2].lastHitBy === r };
    };
    const one = outcome(true);
    const two = outcome(false);
    expect(one.hit.speedMph).toBeGreaterThanOrEqual(defaultTuning().combat.shockwaveMph);
    expect(one.waves).toBe(1);
    expect(one.gain).toBeGreaterThan(0);
    expect(one.by && two.by).toBe(true);
    expect(two.hit.point.x).toBeCloseTo(one.hit.point.x, 9);
    expect(two.hit.point.z).toBeCloseTo(one.hit.point.z, 9);
    expect(two.gain).toBeCloseTo(one.gain, 9);
  });

  it('whether a rammed bot\'s bump is undone does not depend on which ram lands first', () => {
    // A rear-ends T while T drives into D, all three touching when the tick starts (contact time 0, so ids
    // break the tie). T is rammed (its bump undone: it keeps its own -15 m/s for the launch to add to) and
    // rams D itself, in either landing order.
    const tVel = (order: ('A' | 'T' | 'D')[]) => {
      const w = presetWorld(['strider', 'strider', 'strider'], 30, (t) => {
        t.movement.gravity = 0;
        t.movement.airDragLinear = t.movement.airDragQuadratic = 0;
      });
      const at = { A: [0, -30], T: [-2.05, -15], D: [-4.1, 0] } as const;
      order.forEach((k, id) => placeBot(w, id, [0, 10, at[k][0]], [0, 0, at[k][1]]));
      // T is mid-boost (15 m/s would otherwise only bump D); A rams over its run speed.
      w.bots[order.indexOf('T')].boostTime = w.tuning.movement.boostWindow;
      const events = run(w, 1);
      const id = (k: 'A' | 'T' | 'D') => order.indexOf(k);
      const pairs = ofType(events, 'hit').map((h) => [order[h.attacker], order[h.target]].join('')).sort();
      return { pairs, vel: w.bots[id('T')].vel.toArray() };
    };
    const one = tVel(['A', 'T', 'D']);
    const two = tVel(['T', 'A', 'D']);
    expect(one.pairs).toEqual(['AT', 'TD']);
    expect(two.pairs).toEqual(one.pairs);
    expect(one.vel).toEqual([0, 0, -15]);
    expect(two.vel).toEqual(one.vel);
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

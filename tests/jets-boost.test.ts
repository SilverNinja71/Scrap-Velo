import { describe, expect, it } from 'vitest';
import { testFloor } from '../src/arenas/scrapyardGreybox';
import { PRESETS, presetById } from '../src/data/presets';
import type { ArenaDef } from '../src/sim/arena';
import { profileOf } from '../src/sim/bot';
import { TICK_RATE } from '../src/sim/constants';
import { thinAir } from '../src/sim/movement';
import { defaultTuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { ofType, placeBot, run } from './helpers';

/** Preset builds standing on the test floor (its ceiling at `ceilingY`), 20 m apart along -Z, settled. */
function presetWorld(ids: string[], ceilingY?: number): World {
  const def = testFloor();
  if (ceilingY !== undefined) def.ceilingY = ceilingY;
  const w = new World(def, defaultTuning());
  ids.forEach((id, i) => {
    const p = presetById(id)!;
    w.addBot({ name: p.name, loadout: p.loadout }, 0);
    placeBot(w, i, [0, profileOf(w.bots[i]).radius + 0.01, -i * 20]);
  });
  run(w, 30);
  return w;
}

const kinds = (events: ReturnType<typeof run>) => ofType(events, 'jet').map((e) => e.kind);

describe('jump-jets: hold to climb, tap for one air-jump', () => {
  it('a held climb levels off at jetClimbSpeed × jetMult: a Strider reaches 26 m in under 2.3 s', () => {
    const w = presetWorld(['strider']);
    const bot = w.bots[0];
    const y0 = bot.pos.y;
    const climb = w.tuning.movement.jetClimbSpeed * profileOf(bot).jetMult;
    let maxVy = 0;
    let reached = -1;
    run(w, 3 * TICK_RATE, (t, i) => {
      i[0].jet = true;
      maxVy = Math.max(maxVy, bot.vel.y);
      if (reached < 0 && bot.pos.y - y0 >= 26) reached = t;
    });
    expect(reached).toBeGreaterThan(0);
    expect(reached / TICK_RATE).toBeLessThan(2.3);
    expect(maxVy).toBeLessThanOrEqual(climb + 0.5);
    expect(maxVy).toBeGreaterThan(climb - 0.5);
  });

  it('one air-jump per airtime: a later press adds no burst but starts the climb at once; landing gives it back', () => {
    const vyAfter = (third: boolean) => {
      const w = presetWorld(['strider']);
      const bot = w.bots[0];
      // Jump (t 0), air-jump (t 30), then (or not) press and hold Space from t 60.
      const events = run(w, 70, (t, i) => (i[0].jet = t === 0 || t === 30 || (third && t >= 60)));
      return { w, bot, events, vy: bot.vel.y };
    };
    const pressed = vyAfter(true);
    const none = vyAfter(false);
    expect(kinds(pressed.events)).toEqual(['jump', 'burst']);
    // Ten ticks of climbing, not the jetHoldDelay wait (0.18 s) a held press normally has.
    expect(pressed.vy).toBeGreaterThan(none.vy + 2);

    const { w, bot } = pressed;
    run(w, 3 * TICK_RATE);
    expect(bot.grounded).toBe(true);
    const again = run(w, 40, (t, i) => (i[0].jet = t === 0 || t === 30));
    expect(kinds(again)).toEqual(['jump', 'burst']);
  });
});

describe('thin air below the ceiling', () => {
  it('thruster lift is full up to thinAirStart below the ceiling and none from thinAirEnd', () => {
    const w = presetWorld(['strider'], 90);
    const bot = w.bots[0];
    const { thinAirStart, thinAirEnd } = w.tuning.movement;
    const at = (y: number) => {
      bot.pos.y = y;
      return thinAir(w, bot);
    };
    expect(at(90 - thinAirStart - 5)).toBe(1);
    expect(at(90 - (thinAirStart + thinAirEnd) / 2)).toBeCloseTo(0.5, 6);
    expect(at(90 - thinAirEnd)).toBe(0);
    expect(at(89)).toBe(0);
  });

  it('no preset flies itself out of the top: Space held, straight-up boosts and heat vented every tick', () => {
    for (const p of PRESETS) {
      const w = presetWorld([p.id], 90);
      const bot = w.bots[0];
      const gap = Math.round(0.4 * TICK_RATE);
      let maxY = -Infinity;
      run(w, 12 * TICK_RATE, (t, i) => {
        bot.heat = 0; // a cool build, or a coolant shaft every tick
        i[0].jet = true;
        i[0].aim.set(0, 1, 0);
        i[0].boost = t % gap === 0;
        maxY = Math.max(maxY, bot.pos.y);
      });
      expect(bot.out, p.id).toBe(false);
      expect(maxY, p.id).toBeLessThanOrEqual(90 - w.tuning.movement.thinAirEnd + 0.05);
    }
  });

  it('near the top the air-jump and an upward boost lose their lift', () => {
    const w = presetWorld(['valkyrie'], 90);
    const bot = w.bots[0];
    const top = 90 - w.tuning.movement.thinAirEnd;
    placeBot(w, 0, [0, top - 0.5, 0]);
    const burst = run(w, 1, (_t, i) => (i[0].jet = true));
    expect(kinds(burst)).toEqual(['burst']);
    expect(bot.vel.y).toBeLessThan(1);
    placeBot(w, 0, [0, top - 0.5, 0]);
    const boost = run(w, 1, (_t, i) => {
      i[0].boost = true;
      i[0].aim.set(0, 1, 0);
    });
    expect(kinds(boost)).toEqual(['boost']);
    expect(bot.vel.y).toBeLessThan(4);
  });
});

describe('quick-boost aim and settle', () => {
  it('W+Shift with Space held from before stays level: only a Space press on the Shift tick tilts it', () => {
    const w = presetWorld(['strider']);
    const bot = w.bots[0];
    placeBot(w, 0, [0, 20, 0]);
    bot.airJumped = true; // hovering: the air-jump spent, Space held, vy about 0
    run(w, 2, (_t, i) => (i[0].jet = true));
    const y0 = bot.pos.y;
    const z0 = bot.pos.z;
    let dy = NaN;
    run(w, TICK_RATE, (t, i) => {
      i[0].jet = true;
      i[0].move.set(0, 0, -1);
      i[0].boost = t === 0;
      if (Number.isNaN(dy) && z0 - bot.pos.z >= 10) dy = bot.pos.y - y0;
    });
    expect(Math.abs(dy)).toBeLessThan(1);
  });

  /**
   * Attacker 0 and rival 1 (both `preset`, Striders by default) in the air at y 30 (the rival `below` m lower),
   * `d` m apart along -Z, the rival feathering Space to hover (and drifting sideways along +X at `strafe` m/s).
   * Bot 0, moving at `own`, boosts on tick 0, soft-locked on bot 1, with the stick on W or neutral, its camera
   * looking level along -Z.
   */
  const lockBoost = (
    d: number,
    below: number,
    stick: boolean,
    strafe = 0,
    own: [number, number, number] = [0, 0, 0],
    preset = 'strider',
  ) => {
    const w = presetWorld([preset, preset]);
    const [a, b] = w.bots;
    placeBot(w, 0, [0, 30, 0], own);
    placeBot(w, 1, [0, 30 - below, -d], [strafe, 0, 0]);
    a.airJumped = b.airJumped = true;
    const events = run(w, TICK_RATE, (t, i) => {
      i[1].jet = b.vel.y < 0;
      i[0].lockTarget = 1;
      i[0].aim.set(0, 0, -1);
      if (stick) i[0].move.set(0, 0, -1);
      i[0].boost = t === 0;
    });
    return ofType(events, 'hit').filter((h) => h.source === 'ram' && h.attacker === 0 && h.target === 1);
  };

  it('a locked boost leads the rival: with the stick neutral or on W it rams a hovering rival at 8–20 m', () => {
    for (const d of [8, 12, 16, 20]) {
      expect(lockBoost(d, 0, false), `no stick, ${d} m`).toHaveLength(1);
      expect(lockBoost(d, 0, true), `W, ${d} m`).toHaveLength(1);
    }
  });

  it('a locked boost reaches a rival 8 m below, and one strafing at 12.8 m/s at 8 and 12 m', () => {
    for (const d of [8, 12, 16, 20]) {
      expect(lockBoost(d, 8, false), `below, no stick, ${d} m`).toHaveLength(1);
      expect(lockBoost(d, 8, true), `below, W, ${d} m`).toHaveLength(1);
    }
    for (const d of [8, 12]) expect(lockBoost(d, 0, false, 12.8), `strafing, ${d} m`).toHaveLength(1);
  });

  it('a locked boost rams a hovering rival at 8–20 m while strafing at up to 17.6 m/s or rising or falling at up to 12 m/s: the lead allows for the drift it keeps', () => {
    // Air-strafing at about air speed, rising off a jump, falling, and both at once; the stick neutral or on W.
    const MOVING: [number, number, number][] = [[16, 0, 0], [-17.6, 0, 0], [0, 12, 0], [0, 6, 0], [0, -12, 0], [11, 8, -4]];
    for (const d of [8, 12, 16, 20]) {
      for (const own of MOVING) {
        expect(lockBoost(d, 0, false, 0, own), `no stick, moving ${own}, ${d} m`).toHaveLength(1);
        expect(lockBoost(d, 0, true, 0, own), `W, moving ${own}, ${d} m`).toHaveLength(1);
      }
    }
  });

  it('for every preset, strafing at 16 or 17.6 m/s or rising at 12 m/s, a locked boost reaches a hovering rival as far as standing; falling at 12 m/s, to within 0.5 m', () => {
    // Reach: the furthest 0.5 m step out to which every step from 8 m connects, with the stick neutral and on W.
    const connects = (preset: string, d: number, own: [number, number, number]) =>
      lockBoost(d, 0, false, 0, own, preset).length === 1 && lockBoost(d, 0, true, 0, own, preset).length === 1;
    for (const p of PRESETS) {
      let reach = 8;
      expect(connects(p.id, reach, [0, 0, 0]), `${p.id} standing, 8 m`).toBe(true);
      while (connects(p.id, reach + 0.5, [0, 0, 0])) reach += 0.5;
      for (const own of [[16, 0, 0], [-17.6, 0, 0], [0, 12, 0]] as [number, number, number][]) {
        for (let d = 8; d <= reach; d += 0.5) {
          expect(connects(p.id, d, own), `${p.id} moving ${own}, ${d} m (standing reach ${reach} m)`).toBe(true);
        }
      }
      for (let d = 8; d <= reach - 0.5; d += 0.5) {
        expect(connects(p.id, d, [0, -12, 0]), `${p.id} falling, ${d} m (standing reach ${reach} m)`).toBe(true);
      }
    }
  });

  /**
   * Bot 0 (`preset`), placed at its top run speed on a 12 m pad (its edge at x = 10), runs with the stick held
   * along `dir` and presses Shift soft-locked on bot 1 (the same preset), which stands on the floor below, `d` m
   * further along +X than where bot 0 boosts. Returns whether it boosted from the ground, the boost's direction
   * and the bot's velocity after it, and how far (in degrees) each points off the bearing to bot 1, seen from above.
   */
  const padBoost = (preset: string, d: number, dir: [number, number]) => {
    const arena: ArenaDef = {
      id: 'pad',
      name: 'pad',
      anchors: [],
      hazards: [],
      rails: [],
      center: [0, 0, 0],
      killY: -40,
      ceilingY: 200,
      blastRadius: 300,
      spawns: [{ pos: [0, 2, 0], yaw: 0 }],
      colliders: [
        { shape: 'box', center: [0, -1, 0], half: [60, 1, 60] }, // the floor, top y = 0
        { shape: 'box', center: [0, 6, 0], half: [10, 6, 10] }, // the pad, top y = 12
      ],
    };
    const w = new World(arena, defaultTuning());
    const p = presetById(preset)!;
    for (let i = 0; i < 2; i++) w.addBot({ name: p.name, loadout: p.loadout }, 0);
    const [a, b] = w.bots;
    const speed = profileOf(a).maxGroundSpeed;
    const [dx, dz] = [dir[0] / Math.hypot(...dir), dir[1] / Math.hypot(...dir)];
    // Eight ticks of running bring it to x = 9.5, z = 0 (to the millimetre), still on the pad, as it boosts.
    const ticks = 8;
    const back = (speed * ticks) / TICK_RATE;
    placeBot(w, 0, [9.5 - dx * back, 12 + profileOf(a).radius + 0.001, -dz * back], [dx * speed, 0, dz * speed]);
    placeBot(w, 1, [9.5 + d, profileOf(b).radius + 0.001, 0]);
    let fromGround = false;
    let bx = 0;
    let bz = 0;
    const events = run(w, ticks + 1, (t, i) => {
      i[0].lockTarget = 1;
      i[0].move.set(dx, 0, dz);
      i[0].boost = t === ticks;
      if (t === ticks) {
        fromGround = a.grounded;
        bx = b.pos.x - a.pos.x;
        bz = b.pos.z - a.pos.z;
      }
    });
    const off = (x: number, z: number) =>
      (Math.acos(Math.min(1, (x * bx + z * bz) / (Math.hypot(x, z) * Math.hypot(bx, bz)))) * 180) / Math.PI;
    expect(kinds(events), `${preset}, ${d} m`).toEqual(['boost']);
    const dirOff = off(a.boostDir.x, a.boostDir.z);
    return { fromGround, dir: a.boostDir, vel: a.vel, dirOff, velOff: off(a.vel.x, a.vel.z) };
  };

  it('a locked boost from a pad at a rival on the floor below fires level along the bearing, or from a diagonal run with its velocity on it', () => {
    // The lead is level before the drift is worked out (a grounded boost cannot dive), so the drift is the one
    // across the heading the boost flies. Worked out across the steep heading down to the rival instead, nearly
    // all the run counted as drift, and a straight run 2–3 m out fired the boost back across the pad.
    for (const p of PRESETS) {
      for (const d of [2, 3, 4, 6, 8]) {
        const straight = padBoost(p.id, d, [1, 0]);
        expect(straight.fromGround, `${p.id}, ${d} m`).toBe(true);
        expect(straight.dir.y, `${p.id}, straight run, ${d} m`).toBe(0);
        expect(straight.dirOff, `${p.id}, straight run, ${d} m`).toBeLessThan(0.1);
        // Stick 31° off the bearing: the boost keeps 60 % of the run across its heading, and the lead allows for it.
        const diagonal = padBoost(p.id, d, [1, 0.6]);
        expect(diagonal.fromGround, `${p.id}, ${d} m`).toBe(true);
        expect(diagonal.dir.y, `${p.id}, diagonal run, ${d} m`).toBe(0);
        expect(diagonal.velOff, `${p.id}, diagonal run, ${d} m`).toBeLessThan(1);
      }
    }
  });

  it('a locked boost rams a standing rival 8–20 m off from a ground strafe, and from just after a jump', () => {
    /** Both on the floor, the rival `d` m off along -Z. The attacker runs a strafe (stick +X) or jumps, then W+Shift soft-locked. */
    const groundLock = (d: number, how: 'strafe' | 'jump') => {
      const w = presetWorld(['strider', 'strider']);
      const [a, b] = w.bots;
      const y = a.pos.y;
      placeBot(w, 0, how === 'strafe' ? [-10, y, 0] : [0, y, 0], how === 'strafe' ? [profileOf(a).maxGroundSpeed, 0, 0] : [0, 0, 0]);
      placeBot(w, 1, [0, b.pos.y, -d]);
      const fire = how === 'strafe' ? TICK_RATE / 2 : 3;
      const events = run(w, 2 * TICK_RATE, (t, i) => {
        i[0].lockTarget = 1;
        i[0].aim.set(0, 0, -1);
        if (how === 'strafe' && t < fire) i[0].move.set(1, 0, 0);
        if (how === 'jump') i[0].jet = t === 0;
        if (t === fire) {
          i[0].move.set(0, 0, -1);
          i[0].boost = true;
        }
      });
      return ofType(events, 'hit').filter((h) => h.source === 'ram' && h.attacker === 0 && h.target === 1);
    };
    for (const d of [8, 12, 16, 20]) {
      expect(groundLock(d, 'strafe'), `strafe, ${d} m`).toHaveLength(1);
      expect(groundLock(d, 'jump'), `jump, ${d} m`).toHaveLength(1);
    }
  });

  it('the lock does not steer a boost with the stick far off the bearing, or at a rival beyond boostLockRange', () => {
    const w = presetWorld(['strider', 'strider']);
    const [a] = w.bots;
    placeBot(w, 0, [0, 30, 0]);
    placeBot(w, 1, [0, 30, -12]);
    run(w, 1, (_t, i) => {
      i[0].lockTarget = 1;
      i[0].move.set(1, 0, 0);
      i[0].boost = true;
    });
    expect(a.vel.x).toBeGreaterThan(25);
    expect(Math.abs(a.vel.z)).toBeLessThan(2);

    const far = presetWorld(['strider', 'strider']);
    const [f] = far.bots;
    const range = far.tuning.movement.boostLockRange;
    placeBot(far, 0, [0, 30, 0]);
    placeBot(far, 1, [0, 45, -(range + 5)]);
    run(far, 1, (_t, i) => {
      i[0].lockTarget = 1;
      i[0].aim.set(0, 0, -1);
      i[0].boost = true;
    });
    expect(-f.vel.z).toBeGreaterThan(25);
    expect(f.vel.y).toBeLessThan(0.5);
  });

  it('after the window a boost settles to cruise speed within 25 m, the same on the ground as in the air', () => {
    const carry = (air: boolean) => {
      const w = presetWorld(['strider']);
      const bot = w.bots[0];
      if (air) placeBot(w, 0, [0, 30, 0]);
      const z0 = bot.pos.z;
      const cruise = w.tuning.movement.boostCruiseOverRun * profileOf(bot).maxGroundSpeed;
      let dist = NaN;
      run(w, 2 * TICK_RATE, (t, i) => {
        i[0].move.set(0, 0, -1);
        i[0].boost = t === 0;
        if (t > 0 && Number.isNaN(dist) && -bot.vel.z <= cruise + 0.05) dist = z0 - bot.pos.z;
      });
      expect(bot.boostSettling).toBe(false);
      return dist;
    };
    const air = carry(true);
    const ground = carry(false);
    expect(air).toBeGreaterThan(10);
    expect(air).toBeLessThan(25);
    expect(Math.abs(air - ground)).toBeLessThan(1);
  });
});


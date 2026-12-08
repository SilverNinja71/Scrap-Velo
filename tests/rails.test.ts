import { describe, expect, it } from 'vitest';
import { testFloor } from '../src/arenas/scrapyardGreybox';
import { ARCHETYPE_IDS, ARCHETYPES, type ArchetypeId } from '../src/sim/archetypes';
import { TICK_RATE } from '../src/sim/constants';
import { World } from '../src/sim/world';
import { makeWorld, ofType, placeBot, run } from './helpers';

/** Mounts bot 0 on the testFloor straight rail ((0,1,40) → (40,1,40)), riding +x, then grinds `ticks` more. */
function mountRail(w: World, ticks = 10): void {
  placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]);
  const events = run(w, 1 + ticks);
  expect(ofType(events, 'railStart')).toHaveLength(1);
  expect(w.bots[0].rail.id).toBe(0);
}

/** The test floor with its floor removed: one straight rail 20 m up over a void. */
function voidRailWorld(arch: ArchetypeId): World {
  const def = testFloor();
  def.colliders = [];
  def.rails = [{ points: [[-60, 20, 0], [60, 20, 0]] }];
  def.killY = -200;
  const w = new World(def);
  w.addBot(arch);
  return w;
}

describe('rail dodge (rail-dodge-discarded)', () => {
  it('an Air-Brake Dodge while grinding leaves the rail and really sidesteps', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    const heat0 = bot.heat;
    const z0 = bot.pos.z;
    const events = run(w, 18, (t, i) => {
      i[0].dodge = t === 0;
      if (t === 0) i[0].move.set(0, 0, 1);
    });
    expect(ofType(events, 'dodge')).toHaveLength(1);
    expect(ofType(events, 'railEnd')).toHaveLength(1);
    expect(bot.rail.id).toBe(-1);
    expect(bot.pos.z - z0).toBeGreaterThan(2); // 17 m/s burst for 0.15 s, minus drag
    expect(bot.heat).toBeCloseTo(heat0 + 25, 6); // exactly the dodge's 25 %, no rail heat after it
  });

  it('a pure-brake dodge (no stick) on a rail really brakes', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    const speed0 = bot.vel.length();
    run(w, 1, (_t, i) => (i[0].dodge = true));
    expect(bot.rail.id).toBe(-1);
    expect(bot.vel.length()).toBeLessThan(speed0 * 0.4);
  });

  it('a dodge pressed during its cooldown does not drop the bot off the rail', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    bot.dodgeCooldown = 0.3;
    const events = run(w, 5, (t, i) => {
      i[0].dodge = t === 0;
      i[0].move.set(0, 0, 1);
    });
    expect(ofType(events, 'dodge')).toHaveLength(0);
    expect(ofType(events, 'railEnd')).toHaveLength(0);
    expect(bot.rail.id).toBe(0);
    expect(bot.pos.z).toBeCloseTo(40, 6);
  });
});

describe('quick-boost off a rail (rail-boost-buffer)', () => {
  const boostTicks = (events: ReturnType<typeof run>) => events.filter((e) => e.type === 'jet' && e.kind === 'boost');

  it('a press in the last boostBuffer of the cooldown is buffered on the rail: the bot leaves it as the cooldown ends', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    const m = w.tuning.movement;
    bot.boostCooldown = m.boostBuffer - 0.05; // a press made 0.05 s inside the buffer
    const left = Math.ceil(bot.boostCooldown * TICK_RATE);
    const first = run(w, 1, (_t, i) => (i[0].boost = true));
    expect(boostTicks(first)).toHaveLength(0);
    expect(bot.rail.id).toBe(0); // still grinding while the cooldown runs
    expect(bot.boostQueue).toBeGreaterThan(0);
    const after = run(w, left + 2);
    expect(boostTicks(after)).toHaveLength(1);
    expect(ofType(after, 'railEnd')).toHaveLength(1);
    expect(bot.rail.id).toBe(-1);
  });

  it('a press earlier in the cooldown is dropped, as off a rail: the bot keeps grinding', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    bot.boostCooldown = w.tuning.movement.boostBuffer + 0.1;
    const events = run(w, Math.ceil(bot.boostCooldown * TICK_RATE) + 20, (t, i) => (i[0].boost = t === 0));
    expect(boostTicks(events)).toHaveLength(0);
    expect(bot.rail.id).toBe(0);
  });
});

describe('rail jump and dodge on the same tick', () => {
  const jumpDodge = (heat: number) => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    bot.heat = heat;
    const vel0 = bot.vel.clone();
    const events = run(w, 1, (_t, i) => {
      i[0].jet = true;
      i[0].dodge = true;
      i[0].move.set(0, 0, 1);
    });
    return { w, bot, events, vel0 };
  };

  it('is a free jump-off plus the dodge, with no jet burst, even at high heat', () => {
    const { w, bot, events } = jumpDodge(87);
    expect(ofType(events, 'jet')).toHaveLength(0);
    expect(ofType(events, 'dodge')).toHaveLength(1);
    expect(bot.invuln).toBeGreaterThan(0);
    expect(bot.rail.id).toBe(-1);
    expect(bot.overheat).toBeGreaterThan(0); // 87 + the dodge's 25 %: the dodge itself overheats, after firing
    expect(w.bots[0].dodgeCooldown).toBeGreaterThan(0);
  });

  it('costs the dodge heat only; the jump-off lifts the bot and the dodge brake scales it', () => {
    const { w, bot, vel0 } = jumpDodge(40);
    const t = w.tuning;
    expect(bot.heat).toBeCloseTo(40 + t.defense.dodgeHeat + t.heat.railHeatPerSec / TICK_RATE, 0);
    expect(bot.overheat).toBe(0);
    // The jump-off (+railJumpOff up) happens before the dodge brake, as off a rail with no dodge.
    expect(bot.vel.y).toBeGreaterThan(t.heat.railJumpOff * t.defense.dodgeBrake * 0.8);
    expect(bot.vel.x).toBeLessThan(vel0.x);
  });
});

describe('overheat vs rails (overheated-rail-reattach)', () => {
  it('a bot that overheats while grinding drops through its stall instead of being re-caught', () => {
    for (const arch of ARCHETYPE_IDS) {
      const w = voidRailWorld(arch);
      const bot = w.bots[0];
      let stalledCatches = 0;
      let yAtRecover = NaN;
      w.onType('railStart', () => (stalledCatches += bot.overheat > 0 ? 1 : 0));
      w.onType('overheatRecover', () => (yAtRecover = bot.pos.y));
      bot.heat = 99.95;
      bot.coolDelay = 1;
      placeBot(w, 0, [-50, 20 + ARCHETYPES[arch].radius + 0.2, 0], [30, 0, 0]);
      const events = run(w, TICK_RATE * 3);
      expect(ofType(events, 'railStart').length, arch).toBeGreaterThanOrEqual(1); // the first, cool mount
      expect(ofType(events, 'overheat'), arch).toHaveLength(1);
      expect(stalledCatches, arch).toBe(0);
      expect(yAtRecover, arch).toBeLessThan(10); // fell freely for the whole 2 s stall
    }
  });

  it('a stalled bot flying along a rail is not caught until its stall ends', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    bot.heat = 100;
    bot.overheat = 0.045; // ends on the 6th tick
    let overheatAtCatch = -1;
    w.onType('railStart', () => (overheatAtCatch = bot.overheat));
    placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]);
    const events = run(w, 12);
    expect(ofType(events, 'overheatRecover')).toHaveLength(1);
    expect(ofType(events, 'railStart')).toHaveLength(1);
    expect(overheatAtCatch).toBe(0);
    expect(bot.rail.id).toBe(0);
  });
});

describe('rail dismount (rail-jump-resnap)', () => {
  it('a 1-tick jump with no stick input dismounts for good: no second railStart', () => {
    for (const arch of ARCHETYPE_IDS) {
      const w = makeWorld([arch]);
      const bot = w.bots[0];
      mountRail(w);
      const events = run(w, 180, (t, i) => (i[0].jet = t === 0));
      expect(ofType(events, 'railEnd'), arch).toHaveLength(1);
      expect(ofType(events, 'railStart'), arch).toHaveLength(0);
      expect(bot.grounded, arch).toBe(true);
      expect(bot.rail.lastId, arch).toBe(-1); // landing lifts the lock
    }
  });

  it('the jump pushes off to the side along the stick, and the lock lifts once clear of the rail', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    run(w, 1, (_t, i) => {
      i[0].jet = true;
      i[0].move.set(0, 0, 1);
    });
    expect(bot.rail.id).toBe(-1);
    expect(bot.rail.lastId).toBe(0);
    expect(bot.vel.y).toBeCloseTo(w.tuning.heat.railJumpOff, 6);
    expect(bot.vel.z).toBeCloseTo(w.tuning.heat.railJumpSide, 6);
    run(w, 60, (_t, i) => i[0].move.set(0, 0, 1));
    expect(bot.grounded).toBe(false);
    expect(bot.rail.lastId).toBe(-1);
  });

  it('landing lifts the lock: the same rail can be ridden again', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    run(w, 1, (_t, i) => (i[0].jet = true));
    expect(bot.rail.lastId).toBe(0);
    run(w, 180);
    expect(bot.grounded).toBe(true);
    expect(bot.rail.lastId).toBe(-1);
    placeBot(w, 0, [2, 2.3, 40], [12, 0, 0]);
    expect(ofType(run(w, 1), 'railStart')).toHaveLength(1);
  });

  it('a grapple latch lifts the lock', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    mountRail(w);
    run(w, 1, (_t, i) => (i[0].jet = true));
    expect(bot.rail.lastId).toBe(0);
    run(w, 4, (_t, i) => {
      i[0].grapple = true;
      i[0].aim.set(0, -1, 0); // hook the floor right below
    });
    expect(bot.grapple.phase).toBe('latched');
    expect(bot.rail.lastId).toBe(-1);
  });

  it('the lock covers only the rail just left: another rail in reach still snaps', () => {
    const def = testFloor();
    def.rails.push({ points: [[0, 1, 43], [40, 1, 43]] });
    const w = new World(def);
    w.addBot('strider');
    w.bots[0].rail.lastId = 0; // just left rail 0
    placeBot(w, 0, [2, 2.3, 41.5], [12, 0, 0]); // in snap reach of both rails
    const starts = ofType(run(w, 1), 'railStart');
    expect(starts).toHaveLength(1);
    expect(starts[0].rail).toBe(1);
  });

  it('every way off a rail locks it: jump, dodge, rail end and overheat', () => {
    type Exit = 'jump' | 'dodge' | 'end' | 'overheat';
    const lockAfter = (exit: Exit) => {
      const w = makeWorld(['strider']);
      const bot = w.bots[0];
      mountRail(w);
      if (exit === 'overheat') {
        bot.heat = 99.99;
        bot.coolDelay = 1;
      }
      for (let n = 0; n < 400; n++) {
        const events = run(w, 1, (_t, i) => {
          i[0].jet = exit === 'jump';
          i[0].dodge = exit === 'dodge';
        });
        if (ofType(events, 'railEnd').length) return bot.rail.lastId;
      }
      return NaN;
    };
    for (const exit of ['jump', 'dodge', 'end', 'overheat'] as const) expect(lockAfter(exit), exit).toBe(0);
  });

  it('the rail lock is part of the snapshot: restore replays bit-exact', () => {
    const w = makeWorld(['strider']);
    mountRail(w);
    run(w, 1, (_t, i) => (i[0].jet = true));
    const snap = w.snapshot();
    expect(snap.bots[0].rail.lastId).toBe(0);
    run(w, 150);
    const end1 = JSON.stringify(w.snapshot());
    w.restore(snap);
    run(w, 150);
    expect(JSON.stringify(w.snapshot())).toBe(end1);
  });
});

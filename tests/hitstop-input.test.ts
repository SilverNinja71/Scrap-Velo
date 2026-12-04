import { describe, expect, it } from 'vitest';
import { mph, TICK_RATE } from '../src/sim/constants';
import { neutralIntent, type BotIntent } from '../src/sim/intent';
import type { Tuning } from '../src/sim/tuning';
import type { World, WorldSnapshot } from '../src/sim/world';
import { makeWorld, ofType, placeBot, run } from './helpers';

function noGravityOrDrag(t: Tuning) {
  t.movement.gravity = 0;
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
}

/**
 * One bot, frozen for `freeze` seconds once tick `freezeAt` starts, driven by `input(tick, intent)` for `n`
 * ticks. Reports the ticks of its events and `resume`, its first tick back in control after the freeze.
 */
function frozenBot(freeze: number, n: number, input: (tick: number, i: BotIntent) => void, freezeAt = 0) {
  const w = makeWorld(['strider'], noGravityOrDrag);
  placeBot(w, 0, [0, 20, 0], [0, 0, -20]);
  const bot = w.bots[0];
  const at = (type: 'dodge' | 'jet' | 'grappleFire' | 'maceSwing') => {
    const ticks: number[] = [];
    w.onType(type, () => ticks.push(w.tick));
    return ticks;
  };
  const ev = { dodge: at('dodge'), jet: at('jet'), grapple: at('grappleFire'), swing: at('maceSwing') };
  const intents = [neutralIntent()];
  let resume = -1;
  for (let t = 0; t < n; t++) {
    if (t === freezeAt) bot.hitstop = freeze;
    const it = intents[0];
    it.jet = it.dash = it.grapple = it.mace = it.defense = it.dodge = false;
    input(t, it);
    const frozen = bot.hitstop > 0;
    w.step(intents);
    if (frozen && bot.hitstop === 0 && resume < 0) resume = w.tick;
  }
  return { w, bot, resume, ...ev };
}

describe('presses made during hit-stop are buffered', () => {
  it('a tap pressed and released inside the freeze fires on the first tick after it', () => {
    const r = frozenBot(0.1, 30, (t, i) => (i.dodge = t >= 2 && t < 5));
    expect(r.resume).toBeGreaterThan(6);
    expect(r.dodge).toEqual([r.resume]);
    // Every tap button buffers: jets, dash and mace too.
    const jet = frozenBot(0.1, 30, (t, i) => (i.jet = t === 3));
    expect(jet.jet).toEqual([jet.resume]);
    const dash = frozenBot(0.1, 30, (t, i) => {
      i.dash = t === 3;
      i.aim.set(1, 0, 0);
    });
    expect(dash.jet).toEqual([dash.resume]);
    const mace = frozenBot(0.1, 30, (t, i) => (i.mace = t === 3));
    expect(mace.swing).toEqual([mace.resume]);
  });

  it('a press still held when the freeze ends fires once', () => {
    const r = frozenBot(0.1, 30, (t, i) => (i.dodge = t >= 3));
    expect(r.dodge).toEqual([r.resume]);
  });

  // The jets have no cooldown, so a spurious or missing press shows up directly as a burst.
  it('a button held since before the freeze does not fire again when it ends', () => {
    // Pressed on tick 0 (a burst on tick 1) and held throughout; frozen from tick 5.
    const r = frozenBot(0.1, 40, (_t, i) => (i.jet = true), 5);
    expect(r.resume).toBeGreaterThan(10);
    expect(r.jet).toEqual([1]);
  });

  it('let go and pressed again inside the freeze is a new press', () => {
    // Held from tick 0 (a burst then), released on tick 4 inside the freeze, pressed again on tick 6 and held.
    const r = frozenBot(0.1, 40, (t, i) => (i.jet = t < 4 || t >= 6), 2);
    expect(r.resume).toBeGreaterThan(7);
    expect(r.jet).toEqual([1, r.resume]);
  });

  it('the grapple is a hold: a trigger tap inside the freeze is dropped, a trigger still held fires', () => {
    const tap = frozenBot(0.1, 30, (t, i) => (i.grapple = t >= 2 && t < 5));
    expect(tap.grapple).toEqual([]);
    const hold = frozenBot(0.1, 30, (t, i) => (i.grapple = t >= 2));
    expect(hold.grapple).toEqual([hold.resume]);
  });
});

/**
 * Bot 0 dives at 85 mph into bot 1 and swings at 5 m. `during(k, intents)` drives both bots on the k-th tick
 * after the hit (k = 1 is the tick right after it); `onTick` runs before every tick.
 */
function hitAndTap(during: (k: number, i: BotIntent[]) => void, onTick?: (w: World) => void) {
  const w = makeWorld(['strider', 'strider'], noGravityOrDrag);
  placeBot(w, 0, [0, 20, 0], [0, 0, -mph(85)]);
  placeBot(w, 1, [0, 20, -12]);
  let hitTick = -1;
  w.onType('hit', () => (hitTick = w.tick));
  const swings: number[] = [];
  w.onType('maceSwing', (e) => e.bot === 0 && swings.push(w.tick));
  let swung = false;
  const events = run(w, TICK_RATE, (_t, i) => {
    onTick?.(w);
    i[0].aim.set(0, 0, -1);
    if (!swung && w.bots[0].pos.distanceTo(w.bots[1].pos) < 5) i[0].mace = swung = true;
    if (hitTick > 0) during(w.tick + 1 - hitTick, i);
  });
  return { w, events, hitTick, swings };
}

describe('a tap inside a real hit-stop', () => {
  it("the victim's dodge and the attacker's follow-up press both survive the freeze", () => {
    let victimResume = -1;
    let dodgeTick = -1;
    let wasFrozen = false;
    const r = hitAndTap(
      (k, i) => {
        i[1].dodge = k >= 2 && k <= 4; // a 25 ms tap, well inside the ~67 ms freeze
        i[0].mace = k === 3; // queue the next swing
      },
      (w) => {
        const victim = w.bots[1];
        if (wasFrozen && victim.hitstop === 0 && victimResume < 0) victimResume = w.tick;
        wasFrozen = victim.hitstop > 0;
        if (dodgeTick < 0 && victim.dodgeCooldown > 0) dodgeTick = w.tick;
      },
    );
    const hit = ofType(r.events, 'hit')[0];
    expect(hit.hitstop).toBeGreaterThan(5 / TICK_RATE);
    expect(ofType(r.events, 'dodge').map((d) => d.bot)).toEqual([1]);
    expect(victimResume).toBeGreaterThan(r.hitTick + 4);
    // The dodge fired on the victim's first tick out of the freeze.
    expect(dodgeTick).toBe(victimResume);
    // The press during the freeze queued a second swing.
    expect(r.swings).toHaveLength(2);
  });

  it('a buffered press is part of the snapshot: restore replays it bit-identically', () => {
    let snap: WorldSnapshot | null = null;
    const r = hitAndTap(
      (k, i) => {
        i[1].dodge = k >= 2 && k <= 3;
      },
      (w) => {
        if (!snap && w.bots[1].hitstop > 0 && w.bots[1].frozenPresses !== 0) snap = w.snapshot();
      },
    );
    expect(snap).not.toBeNull();
    const s = snap as unknown as WorldSnapshot;
    const w = r.w;
    w.restore(s);
    // No input after the restore: the dodge still fires, from the buffer carried in the snapshot.
    const replay1 = run(w, 60);
    const end1 = JSON.stringify(w.snapshot());
    expect(ofType(replay1, 'dodge').map((d) => d.bot)).toEqual([1]);
    w.restore(s);
    run(w, 60);
    expect(JSON.stringify(w.snapshot())).toBe(end1);
  });
});

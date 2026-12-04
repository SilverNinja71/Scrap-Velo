import { describe, expect, it } from 'vitest';
import { scrapyardGreybox } from '../src/arenas/scrapyardGreybox';
import { TICK_RATE } from '../src/sim/constants';
import { World } from '../src/sim/world';
import { makeWorld, ofType, placeBot, run } from './helpers';

describe('coolant events (coolant-vent-every-tick)', () => {
  it('hovering on jets inside the greybox waterfall keeps heat at 0 without an event every tick', () => {
    const def = scrapyardGreybox();
    const fall = def.hazards.find((h) => h.kind === 'coolant')!.volume;
    const w = new World(def);
    const bot = w.addBot('strider');
    placeBot(w, 0, [fall.center[0], 1.3, fall.center[2]]);
    let maxHeat = 0;
    let ticksOutside = 0;
    const events = run(w, TICK_RATE * 3, (t, i) => {
      i[0].jet = true;
      if (t > 0) {
        maxHeat = Math.max(maxHeat, bot.heat);
        if (!bot.inCoolant) ticksOutside++;
      }
    });
    expect(ticksOutside).toBe(0); // climbs the waterfall and stays pinned under the spout
    expect(maxHeat).toBe(0);
    const vents = ofType(events, 'coolantVent');
    expect(vents.length).toBeGreaterThanOrEqual(2);
    expect(vents.length).toBeLessThanOrEqual(6);
    // After the entry puff, each event reports at least the 25 % step it waited for.
    for (const v of vents.slice(1)) expect(v.heatVented).toBeGreaterThanOrEqual(w.tuning.heat.coolantVentStep);
  });

  it('inside coolant, heat made is reported once per 25 % vented, and leaving resets the count', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    const vents: number[] = [];
    w.onType('coolantVent', (e) => vents.push(e.heatVented));
    // 10 % of heat made every tick (coolDelay holds off passive cooling, so exactly 10 is vented).
    const heatUp = () => {
      bot.heat = 10;
      bot.coolDelay = 1;
    };
    placeBot(w, 0, [-40, 1.05, 0]); // standing in the testFloor coolant box
    run(w, 7, heatUp);
    expect(vents).toEqual([10, 30, 30]); // the entry, then every third tick
    expect(bot.heat).toBe(0);
    run(w, 2, heatUp); // 20 % vented but not reported yet
    expect(vents).toHaveLength(3);
    placeBot(w, 0, [-30, 1.05, 0]); // step out...
    run(w, 1);
    expect(bot.inCoolant).toBe(false);
    placeBot(w, 0, [-40, 1.05, 0]); // ...and back in
    run(w, 1, heatUp);
    expect(vents).toEqual([10, 30, 30, 10]); // re-entry reports only what it vents now
  });

  it('a cancelled stall is always reported; standing in coolant with nothing to vent is silent', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    placeBot(w, 0, [-40, 1.05, 0]);
    const quiet = run(w, 10);
    expect(bot.inCoolant).toBe(true);
    expect(ofType(quiet, 'coolantVent')).toHaveLength(0);
    bot.overheat = 1; // a stall that starts inside the waterfall (reachable with hotter tuning)
    const vents = ofType(run(w, 1), 'coolantVent');
    expect(vents).toHaveLength(1);
    expect(bot.overheat).toBe(0);
  });
});

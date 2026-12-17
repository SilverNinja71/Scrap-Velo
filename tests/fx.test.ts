import { Color, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotView } from '../src/render/botView';
import { Fx } from '../src/render/fx';
import { HEAT_BAND_COLOR } from '../src/render/heatBands';
import { installFakeDom } from './fakeDom';
import { makeWorld } from './helpers';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  vi.useFakeTimers();
  installFakeDom();
  const w = makeWorld(['strider']);
  const fx = new Fx(w);
  const pool = fx as unknown as { sparkLife: Float32Array; sparkCol: Float32Array; debrisLife: Float32Array };
  const live = (a: Float32Array) => a.filter((l) => l > 0).length;
  return { w, fx, sparks: () => live(pool.sparkLife), debris: () => live(pool.debrisLife), pool };
}

describe('damage-stage bursts (render/fx.ts)', () => {
  it('plates fly as they shear at 50 and 100 %; 150 % sheds nothing, so it bursts hot sparks only', () => {
    const { fx, sparks, debris } = setup();
    const at = new Vector3(0, 2, 0);
    const dir = new Vector3(0, 0, -1);
    fx.armorDebrisBurst(at, dir, 0xff5e1a, 1);
    expect([debris(), sparks()]).toEqual([3, 34]);
    fx.armorDebrisBurst(at, dir, 0xff5e1a, 2);
    expect([debris(), sparks()]).toEqual([6, 34 + 46]);
    fx.armorDebrisBurst(at, dir, 0xff5e1a, 3);
    expect([debris(), sparks()]).toEqual([6, 34 + 46 + 58]);
  });

  it('one hit from 0 to 150 % Instability sheds the plates of both stages it crossed (BotView → Fx)', () => {
    const { w, fx, sparks, debris } = setup();
    const bot = w.bots[0];
    const view = new BotView(bot, w.arena, (pos, dir, hull, stage) => fx.armorDebrisBurst(pos, dir, hull, stage));
    view.update(bot, 1, 1 / 60, () => bot.pos);
    bot.instability = 150;
    view.update(bot, 1, 1 / 60, () => bot.pos);
    expect([debris(), sparks()]).toEqual([6, 34 + 46 + 58]);
  });
});

describe('quick-boost exhaust burst (render/fx.ts)', () => {
  it('takes the nozzles’ heat band colour, the boost’s own heat included; a boost into a stall kicks out alarm red', () => {
    const { w, fx, pool } = setup();
    const bot = w.bots[0];
    bot.vel.set(0, 0, -30);
    /** The hue of the last burst's sparks (each spark is the colour times a 0.72–1 brightness). */
    const lastHue = () => {
      const k = ((fx as unknown as { sparkHead: number }).sparkHead + pool.sparkLife.length - 1) % pool.sparkLife.length;
      const c = pool.sparkCol.slice(k * 3, k * 3 + 3);
      const m = Math.max(c[0], c[1], c[2]);
      return [c[0] / m, c[1] / m, c[2] / m];
    };
    const hue = (hex: number) => {
      const c = new Color(hex);
      const m = Math.max(c.r, c.g, c.b);
      return [c.r / m, c.g / m, c.b / m];
    };
    const boost = () => fx.handle({ type: 'jet', bot: 0, kind: 'boost' });
    for (const [heat, overheat, hex] of [
      [25, 0, HEAT_BAND_COLOR.cool],
      [75, 0, HEAT_BAND_COLOR.warm],
      [90, 0, HEAT_BAND_COLOR.hot],
      [100, 2, HEAT_BAND_COLOR.hot], // the boost that tipped the bar: stalled, but the burst is red, not dark
    ] as const) {
      bot.heat = heat;
      bot.overheat = overheat;
      boost();
      lastHue().forEach((v, i) => expect(v, `${heat}%`).toBeCloseTo(hue(hex)[i], 5));
    }
  });
});

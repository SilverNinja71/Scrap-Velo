import { describe, expect, it } from 'vitest';
import { thrusterToybox } from '../src/arenas/thrusterToybox';
import { presetById } from '../src/data/presets';
import type { ArenaDef } from '../src/sim/arena';
import { profileOf } from '../src/sim/bot';
import { TICK_RATE } from '../src/sim/constants';
import { defaultTuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { placeBot, run } from './helpers';

/** A world with one preset bot (index 0) in `arena`. */
function oneBot(arena: ArenaDef, preset = 'strider'): World {
  const w = new World(arena, defaultTuning());
  const p = presetById(preset)!;
  w.addBot({ name: p.name, loadout: p.loadout }, 0);
  return w;
}

describe('arena contacts (World.collideArena)', () => {
  it('runs across a 6 cm plate seam without a hop: it rises the step, not a bounce, at any speed', () => {
    // Toybox plates 1 (top -0.06) and 0 (top 0) meet near 25° at r = 34 m; run tangentially from plate 1 onto 0.
    for (const preset of ['valkyrie', 'strider', 'anvil']) {
      for (const speed of [10, 20, 30, 45]) {
        const w = oneBot(thrusterToybox(), preset);
        const r = profileOf(w.bots[0]).radius;
        const a0 = Math.PI / 6 + 0.12;
        const dir = [Math.sin(a0), 0, -Math.cos(a0)] as const;
        placeBot(w, 0, [34 * Math.cos(a0), r - 0.055, 34 * Math.sin(a0)], [dir[0] * speed, 0, dir[2] * speed]);
        run(w, 3);
        const y0 = w.bots[0].pos.y;
        let top = y0;
        let air = 0;
        run(w, TICK_RATE / 2, (_t, i) => {
          i[0].move.set(dir[0], 0, dir[2]);
          top = Math.max(top, w.bots[0].pos.y);
          if (!w.bots[0].grounded) air++;
        });
        expect(top - y0, `${preset} at ${speed} m/s`).toBeLessThan(0.08); // the 6 cm step (old: up to 1.1 m)
        expect(air, `${preset} at ${speed} m/s`).toBeLessThanOrEqual(6); // a 6 cm step down at the next seam
      }
    }
  });

  /**
   * A Strider runs, stick held, from 12 m/s at a ledge `h` high whose face is 4 m ahead (z = -8) on a flat floor
   * (top y = 0). Returns its radius, the tick it touched the ledge's edge or face, the first tick it stood on top
   * (centre a radius above the top, past the face), its largest one-tick rise, and its speed just before the
   * touch and two ticks after.
   */
  function ledgeRun(h: number, ticks: number) {
    const arena: ArenaDef = {
      id: 'ledge', name: 'ledge', anchors: [], hazards: [], rails: [], center: [0, 0, 0], killY: -40, ceilingY: 200, blastRadius: 300,
      spawns: [{ pos: [0, 2, 0], yaw: 0 }],
      colliders: [
        { shape: 'box', center: [0, -1, 0], half: [40, 1, 40] },
        { shape: 'box', center: [0, (h - 0.4) / 2, -12], half: [40, (h + 0.4) / 2, 4] }, // top y = h, face z = -8
      ],
    };
    const w = oneBot(arena);
    const b = w.bots[0];
    const r = profileOf(b).radius;
    placeBot(w, 0, [0, r + 0.001, -4], [0, 0, -12]);
    // The edge (or, above the centre, the face) is touched this far in front of the centre.
    const reach = h < r ? Math.sqrt(r * r - (r - h) * (r - h)) : r;
    let touch = -1;
    let onTop = -1;
    let rise = 0;
    let before = 0;
    let after = 0;
    for (let k = 0; k < ticks; k++) {
      const y0 = b.pos.y;
      const v0 = -b.vel.z;
      run(w, 1, (_t, i) => i[0].move.set(0, 0, -1));
      rise = Math.max(rise, b.pos.y - y0);
      if (touch < 0 && b.pos.z <= -8 + reach + 0.01) {
        touch = k;
        before = v0;
      }
      if (touch >= 0 && k === touch + 2) after = Math.hypot(b.vel.x, b.vel.z);
      if (onTop < 0 && b.pos.z < -8 && b.pos.y > h + r - 0.02) onTop = k;
    }
    return { r, touch, onTop, rise, before, after };
  }

  it('a step up is only a step: a ledge up to STEP_UP (25 cm) is stepped onto at once, at full speed', () => {
    const s = ledgeRun(0.2, TICK_RATE);
    expect(s.touch).toBeGreaterThanOrEqual(0);
    expect(s.onTop - s.touch).toBeLessThanOrEqual(TICK_RATE / 20); // rides over the edge in 0.6 m (4 ticks)
    expect(s.after).toBeGreaterThan(0.95 * s.before);
  });

  it('a ledge higher than STEP_UP is no step; one above the bot\'s middle is a wall, a lower one is scrambled up', () => {
    // Pushing into the edge of a ledge below its middle rides the bot up it, as a ball rolls up a kerb lower than
    // its radius, losing most of its speed: a Strider (radius 1.05 m) drops from 16 m/s to about 1 and takes a
    // quarter of a second on a 0.8 m ledge. The Toybox has no such ledges, only 6 cm plate seams and tiers 12 m up.
    const low = ledgeRun(0.8, 2 * TICK_RATE);
    expect(low.r).toBeGreaterThan(0.8);
    expect(low.touch).toBeGreaterThanOrEqual(0);
    expect(low.after, 'stopped by the edge').toBeLessThan(0.25 * low.before);
    expect(low.onTop - low.touch, 'not lifted on at once').toBeGreaterThan(TICK_RATE / 8);
    expect(low.onTop, 'scrambled up').toBeGreaterThan(0);
    expect(low.rise).toBeLessThan(0.1);
    const high = ledgeRun(1.25 * low.r, 2 * TICK_RATE);
    expect(high.touch).toBeGreaterThanOrEqual(0);
    expect(high.onTop, 'a wall').toBe(-1);
  });

  it('two overlapping coplanar plates push a landing bot out once: grounded on every tick after touchdown', () => {
    const arena: ArenaDef = {
      id: 'overlap', name: 'overlap', anchors: [], hazards: [], rails: [], center: [0, 0, 0], killY: -40, ceilingY: 200, blastRadius: 300,
      spawns: [{ pos: [0, 2, 0], yaw: 0 }],
      colliders: [
        { shape: 'box', center: [0, -1, 0], half: [10, 1, 10], yaw: 0 },
        { shape: 'box', center: [2, -1, 1], half: [10, 1, 10], yaw: 0.5 },
      ],
    };
    for (const vy of [-3, -8, -15]) {
      const w = oneBot(arena);
      const r = profileOf(w.bots[0]).radius;
      placeBot(w, 0, [0, r + 0.3, 0], [0, vy, 0]);
      let landed = -1;
      let air = 0;
      for (let k = 0; k < TICK_RATE / 2; k++) {
        run(w, 1);
        if (landed < 0 && w.bots[0].grounded) landed = k;
        else if (landed >= 0 && !w.bots[0].grounded) air++;
      }
      expect(landed, `vy ${vy}`).toBeGreaterThanOrEqual(0);
      expect(air, `vy ${vy}`).toBe(0);
      expect(w.bots[0].pos.y).toBeCloseTo(r, 2);
    }
  });
});

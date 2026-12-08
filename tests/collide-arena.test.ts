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

  it('a step up is only a step: a ledge higher than STEP_UP is still a wall', () => {
    const arena: ArenaDef = {
      id: 'ledge', name: 'ledge', anchors: [], hazards: [], rails: [], center: [0, 0, 0], killY: -40, ceilingY: 200, blastRadius: 300,
      spawns: [{ pos: [0, 2, 0], yaw: 0 }],
      colliders: [
        { shape: 'box', center: [0, -1, 0], half: [40, 1, 40] },
        { shape: 'box', center: [0, 0.2, -12], half: [40, 0.6, 4] }, // a 0.8 m ledge across the way
      ],
    };
    const w = oneBot(arena);
    const r = profileOf(w.bots[0]).radius;
    placeBot(w, 0, [0, r + 0.001, 0], [0, 0, -12]);
    run(w, TICK_RATE / 2, (_t, i) => i[0].move.set(0, 0, -1));
    expect(w.bots[0].pos.z).toBeGreaterThan(-8 + 0.1); // stopped at the ledge face (z = -8), not on top of it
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

import { describe, expect, it } from 'vitest';
import { thrusterToybox } from '../src/arenas/thrusterToybox';
import { PRESETS, presetById, type LoadoutPreset } from '../src/data/presets';
import type { ArenaDef, ColliderDef } from '../src/sim/arena';
import { createBot, profileOf } from '../src/sim/bot';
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

/** An arena of just `colliders`, with one spawn. */
function arenaOf(colliders: ColliderDef[]): ArenaDef {
  return {
    id: 'staged', name: 'staged', anchors: [], hazards: [], rails: [], center: [0, 0, 0], killY: -40, ceilingY: 200, blastRadius: 300,
    spawns: [{ pos: [0, 2, 0], yaw: 0 }],
    colliders,
  };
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
   * A `preset` bot pushes, stick held, into a ledge `h` high whose face is at z = -8 on a flat floor (top y = 0):
   * running straight at it (from 12 m/s at z = `startZ`, 4 m out unless given, so at its top speed when it gets there)
   * or, if `standing`, from a standstill touching the edge. The ledge's collider comes after the floor's unless
   * `ledgeFirst`, and gravity is the default 22 m/s² unless `gravity` is given. Returns its radius, how far in front
   * of its centre it touches the ledge's edge or face (`reach`), the tick it came within 1 cm of that, the first tick
   * its centre was past the face and a radius above the top (less 2 cm), its largest one-tick rise, its highest
   * centre, and its horizontal speed just before that touch, two ticks after, and at its lowest from the touch until
   * that first tick over the top.
   * In the Toybox a bot on the ground runs into no ledge but the 6 cm plate seams: its tiers are 12–14 m apart.
   */
  function ledgeRun(
    h: number,
    ticks: number,
    preset = 'strider',
    o: { standing?: boolean; ledgeFirst?: boolean; gravity?: number; startZ?: number } = {},
  ) {
    const floor: ColliderDef = { shape: 'box', center: [0, -1, 0], half: [40, 1, 40] };
    const ledge: ColliderDef = { shape: 'box', center: [0, (h - 0.4) / 2, -12], half: [40, (h + 0.4) / 2, 4] }; // top y = h, face z = -8
    const arena: ArenaDef = {
      id: 'ledge', name: 'ledge', anchors: [], hazards: [], rails: [], center: [0, 0, 0], killY: -40, ceilingY: 200, blastRadius: 300,
      spawns: [{ pos: [0, 2, 0], yaw: 0 }],
      colliders: o.ledgeFirst ? [ledge, floor] : [floor, ledge],
    };
    const w = oneBot(arena, preset);
    if (o.gravity !== undefined) w.tuning.movement.gravity = o.gravity;
    const b = w.bots[0];
    const r = profileOf(b).radius;
    // The edge (or, above the centre, the face) is touched this far in front of the centre.
    const reach = h < r ? Math.sqrt(r * r - (r - h) * (r - h)) : r;
    if (o.standing) {
      placeBot(w, 0, [0, r + 0.001, -8 + reach]);
      run(w, TICK_RATE / 4); // settles, stick neutral
    } else {
      placeBot(w, 0, [0, r + 0.001, o.startZ ?? -4], [0, 0, -12]);
    }
    let touch = -1;
    let onTop = -1;
    let rise = 0;
    let top = b.pos.y;
    let before = 0;
    let after = 0;
    let least = Infinity;
    for (let k = 0; k < ticks; k++) {
      const y0 = b.pos.y;
      const v0 = Math.hypot(b.vel.x, b.vel.z);
      run(w, 1, (_t, i) => i[0].move.set(0, 0, -1));
      const v = Math.hypot(b.vel.x, b.vel.z);
      rise = Math.max(rise, b.pos.y - y0);
      top = Math.max(top, b.pos.y);
      if (touch < 0 && b.pos.z <= -8 + reach + 0.01) {
        touch = k;
        before = v0;
      }
      if (touch >= 0 && k === touch + 2) after = v;
      if (touch >= 0 && onTop < 0) least = Math.min(least, v);
      if (onTop < 0 && b.pos.z < -8 && b.pos.y > h + r - 0.02) onTop = k;
    }
    return { r, reach, touch, onTop, rise, top, before, after, least };
  }

  /** A preset's collision radius (m). */
  const radiusOf = (p: LoadoutPreset) => profileOf(createBot(0, { name: p.name, loadout: p.loadout })).radius;

  it('every preset running straight at a 20 or 25 cm ledge steps onto it at once at full speed, whichever collider is listed first, at gravity 22 or 40 m/s²', () => {
    // A bot on the floor sinks into it by a tick's fall, 2.8 mm at 40 m/s². The step is measured from the floor's top
    // (World.stepBase), so that does not count, even when the ledge's edge is checked before the floor. 25 cm and a
    // nanometre is within the float slack (STEP_TOL in sim/world.ts).
    for (const p of PRESETS) {
      for (const h of [0.2, 0.25, 0.25 + 1e-9]) {
        for (const ledgeFirst of [false, true]) {
          for (const gravity of [22, 40]) {
            // Four run-up phases: where within a tick the bot reaches the edge.
            for (const startZ of [-4, -3.96, -3.92, -3.88]) {
              const at = `${p.id}, ${h} m${ledgeFirst ? ', ledge listed first' : ''}, gravity ${gravity}, from z ${startZ}`;
              const s = ledgeRun(h, TICK_RATE, p.id, { ledgeFirst, gravity, startZ });
              expect(s.touch, at).toBeGreaterThanOrEqual(0);
              expect(s.onTop, at).toBeGreaterThan(s.touch);
              // Riding straight over, it runs reach + 1 cm from the touch to past the face, give or take a tick's run;
              // 2 cm spare.
              expect(((s.onTop - s.touch) / TICK_RATE) * s.before, at).toBeLessThan(s.reach + 0.01 + s.before / TICK_RATE + 0.02);
              expect(s.least, at).toBeGreaterThan(0.99 * s.before);
              expect(s.top, at).toBeLessThan(h + s.r + 0.01); // not thrown (see the next test)
            }
          }
        }
      }
    }
  });

  it('a ledge 1, 5 or 10 mm over the step throws every preset running straight at it, whichever collider is listed first, at gravity 22 or 40 m/s²', () => {
    for (const p of PRESETS) {
      for (const h of [0.251, 0.255, 0.26]) {
        for (const ledgeFirst of [false, true]) {
          for (const gravity of [22, 40]) {
            const at = `${p.id}, ${h} m${ledgeFirst ? ', ledge listed first' : ''}, gravity ${gravity}`;
            const s = ledgeRun(h, TICK_RATE, p.id, { ledgeFirst, gravity });
            expect(s.touch, at).toBeGreaterThanOrEqual(0);
            // Its centre goes 0.19 m (Anvil at 40 m/s²) to 1.59 m (Valkyrie at 22 m/s²) over standing on the ledge.
            expect(s.top - (h + s.r), at).toBeGreaterThan(0.1);
            expect(s.least, at).toBeLessThan(0.8 * s.before); // 58–68 %
          }
        }
      }
    }
  });

  it('a step is measured from the highest top face the bot rests on: a Strider sunk through a 2 cm plate into the floor meets a ledge 25 cm above the plate in its first tick and steps onto it at full speed, in every collider order, the plate breakable or not', () => {
    // The floor's top is at y = 0, the plate's at 0.02 and the ledge's at 0.27, its face at z = -8. Placed 3 cm deep in
    // the plate, 0.8 m from the face and running at it at 16 m/s, the bot meets the edge in its first tick, in a pass
    // with both top faces in it: the edge is 25 cm above the plate's top, 27 cm above the floor's and 28 cm above the
    // bot's lowest point. All six orders: with the floor listed first, its contact lifts the bot before the edge is
    // checked, and only with the ledge first does the choice between the two top faces decide the step. A breakable
    // plate the bot does not break (it is not launched) is stood on like any other.
    const h = 0.02 + 0.25;
    const floor: ColliderDef = { shape: 'box', center: [0, -1, 0], half: [40, 1, 40] };
    const solid: ColliderDef = { shape: 'box', center: [0, 0.01, 16], half: [40, 0.01, 24] };
    const ledge: ColliderDef = { shape: 'box', center: [0, (h - 0.4) / 2, -12], half: [40, (h + 0.4) / 2, 4] };
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (const plate of [solid, { ...solid, breakable: { thresholdMph: 5 } }]) {
      for (const order of orders) {
        const colliders = order.map((k) => [floor, plate, ledge][k]);
        const at = `${order.map((k) => ['floor', 'plate', 'ledge'][k]).join(', ')}${plate.breakable ? ', the plate breakable' : ''}`;
        const w = oneBot(arenaOf(colliders));
        const b = w.bots[0];
        const r = profileOf(b).radius;
        placeBot(w, 0, [0, r - 0.01, -7.2], [0, 0, -16]);
        let onTop = -1;
        let top = b.pos.y;
        let least = Infinity;
        let first = NaN;
        for (let k = 0; k < TICK_RATE / 4; k++) {
          run(w, 1, (_t, i) => i[0].move.set(0, 0, -1));
          if (k === 0) first = b.pos.y;
          top = Math.max(top, b.pos.y);
          if (onTop < 0) least = Math.min(least, Math.hypot(b.vel.x, b.vel.z));
          if (onTop < 0 && b.pos.z < -8 && b.pos.y > h + r - 0.02) onTop = k;
        }
        expect(w.broken.some(Boolean), at).toBe(false);
        // Met in the first tick, the edge lifts the bot's lowest point to 3.25 cm, past the plate's top; met later (from
        // 10 cm further back), the first tick leaves it on the plate, at 2 cm, and only the plate's top is in the pass.
        expect(first - r, `${at}: its lowest point after the first tick`).toBeGreaterThan(0.025);
        expect(onTop, at).toBeGreaterThanOrEqual(0);
        expect(top, at).toBeLessThan(h + r + 0.01); // not thrown
        expect(least, at).toBeGreaterThan(0.98 * 16); // 99 %
      }
    }
  });

  it('a barrier broken earlier in the same pass is not stood on: a Strider falling through a breakable plate does not step onto an edge 24 cm above it', () => {
    // The plate's top is at y = 0 and the ledge's at 0.24, its face at z = -8. The plate is listed first, so it breaks
    // before the edge is checked. Placed 1 cm above the plate, 0.8 m from the face, falling at 6 m/s and running at the
    // face at 16 m/s, the bot breaks the plate and meets the edge in its first tick, its lowest point then 4 cm under
    // the plate's top: the edge is 28 cm above that, too high to step, so it pushes the bot out along its normal.
    const plate: ColliderDef = { shape: 'box', center: [0, -0.01, 16], half: [40, 0.01, 24], breakable: { thresholdMph: 5 } };
    const ledge: ColliderDef = { shape: 'box', center: [0, -0.88, -12], half: [40, 1.12, 4] }; // top y = 0.24
    const w = oneBot(arenaOf([plate, ledge]));
    w.tuning.arena.barrierRequiresLaunch = false;
    const b = w.bots[0];
    placeBot(w, 0, [0, profileOf(b).radius + 0.01, -7.2], [0, -6, -16]);
    run(w, 1);
    expect(w.broken[0]).toBe(true);
    expect(Math.hypot(b.vel.x, b.vel.z)).toBeLessThan(0.6 * 16); // 32 %; breaking the plate alone keeps 85 %
    expect(b.vel.y).toBeGreaterThan(0); // 4.5 m/s
  });

  it('a 30 cm ledge throws a bot running straight at it up, and every preset keeps over 40 % of its speed', () => {
    for (const p of PRESETS) {
      const s = ledgeRun(0.3, TICK_RATE, p.id);
      expect(s.touch, p.id).toBeGreaterThanOrEqual(0);
      expect(s.top - s.r, p.id).toBeGreaterThan(0.8); // its centre rises 0.89 m (Anvil) to 1.94 m (Valkyrie)
      expect(s.least, p.id).toBeGreaterThan(0.4 * s.before); // 48 % (Valkyrie) to 59 % (Anvil)
      expect(s.onTop, p.id).toBeGreaterThan(s.touch);
    }
  });

  it('running straight at it, every preset climbs a ledge of 0.7 of its radius, losing most of its speed, and is stopped dead by one of 0.9', () => {
    // Run in like this, a bot gets up ledges of up to 0.76 (Anvil) to 0.87 (Valkyrie) of its radius, give or take
    // 0.03 with the run-up and the collider order; higher ones stop it at the face, even below its middle. Run in at
    // 60° off straight from the same start, it gets up only 0.59 (Anvil) to 0.73 (Valkyrie).
    for (const p of PRESETS) {
      const r = radiusOf(p);
      const climb = ledgeRun(0.7 * r, 2 * TICK_RATE, p.id);
      expect(climb.touch, p.id).toBeGreaterThanOrEqual(0);
      expect(climb.after, p.id).toBeLessThan(0.2 * climb.before); // 11–14 %
      expect(climb.onTop, p.id).toBeGreaterThan(climb.touch);
      for (const q of [0.9, 1.25]) {
        const wall = ledgeRun(q * r, 2 * TICK_RATE, p.id);
        expect(wall.touch, `${p.id} ${q} r`).toBeGreaterThanOrEqual(0);
        expect(wall.after, `${p.id} ${q} r`).toBeLessThan(0.05 * wall.before); // at most 1.5 %
        expect(wall.onTop, `${p.id} ${q} r`).toBe(-1);
      }
    }
  });

  it('from a standstill against the edge every preset climbs a ledge of 0.35 of its radius and is stopped by one of 0.65, whichever collider is listed first', () => {
    // Touching the edge, a bot gets up ledges of up to 0.41 (Anvil) to 0.51 (Valkyrie) of its radius, or 0.43 to 0.53
    // with the ledge listed first; standing 2 cm back with the floor listed first, up to 0.44 to 0.58.
    for (const p of PRESETS) {
      const r = radiusOf(p);
      for (const ledgeFirst of [false, true]) {
        const at = `${p.id}${ledgeFirst ? ', ledge listed first' : ''}`;
        expect(ledgeRun(0.35 * r, 2 * TICK_RATE, p.id, { standing: true, ledgeFirst }).onTop, at).toBeGreaterThanOrEqual(0);
        expect(ledgeRun(0.65 * r, 2 * TICK_RATE, p.id, { standing: true, ledgeFirst }).onTop, at).toBe(-1);
      }
    }
  });

  it('a Strider running straight at a 0.8 m ledge scrambles up it in about a quarter of a second, losing over 90 % of its 16 m/s at the edge', () => {
    const s = ledgeRun(0.8, 2 * TICK_RATE);
    expect(s.r).toBeGreaterThan(0.8);
    expect(s.touch).toBeGreaterThanOrEqual(0);
    expect(s.before).toBeGreaterThan(15.9);
    expect(s.after, 'stopped by the edge').toBeLessThan(0.1 * s.before); // 1.3 m/s
    expect((s.onTop - s.touch) / TICK_RATE).toBeGreaterThan(0.2); // 0.267 s
    expect((s.onTop - s.touch) / TICK_RATE).toBeLessThan(0.32);
    expect(s.rise, 'no one-tick jump').toBeLessThan(0.1);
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

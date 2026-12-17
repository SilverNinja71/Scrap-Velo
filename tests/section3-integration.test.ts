import { BufferGeometry, Material, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ARENA_IDS, createArenaDef } from '../src/arenas';
import { gauntletArena } from '../src/arenas/gauntletArena';
import { turbineTowersArena } from '../src/arenas/turbineTowers';
import { Sandbox } from '../src/game/sandbox';
import { ArenaView } from '../src/render/arenaView';
import { BotView } from '../src/render/botView';
import { Arena } from '../src/sim/arena';
import { ARCHETYPE_IDS, ARCHETYPES } from '../src/sim/archetypes';
import { sphereOverlaps } from '../src/sim/collision';
import { TICK_RATE } from '../src/sim/constants';
import { World } from '../src/sim/world';
import { makeWorld, run } from './helpers';

const radii = ARCHETYPE_IDS.map((id) => ARCHETYPES[id].radius);

describe('Section 3 arenas (Magnetic Turbine Towers & Gauntlet Time Trial)', () => {
  for (const [label, build] of [
    ['Magnetic Turbine Towers', turbineTowersArena],
    ['Gauntlet Time Trial', gauntletArena],
  ] as const) {
    describe(label, () => {
      const def = build();
      const arena = new Arena(def);

      it('every spawn is clear of all colliders and hazards for every chassis', () => {
        const broken = arena.colliders.map(() => false);
        const contacts: Parameters<Arena['contacts']>[3] = [];
        arena.spawns.forEach((s, i) => {
          for (const r of radii) {
            expect(arena.hazardsTouching(s.pos, r, []).map((h) => h.kind), `spawn ${i}, r=${r}`).toEqual([]);
            arena.contacts(s.pos, r, broken, contacts);
            expect(contacts.map((c) => c.collider.tag), `spawn ${i}, r=${r}`).toEqual([]);
          }
        });
      });

      it('a bot left alone on any spawn settles grounded and cool without drifting', () => {
        for (const arch of ARCHETYPE_IDS) {
          for (let i = 0; i < arena.spawns.length; i++) {
            const w = new World(build());
            const bot = w.addBot(arch, i);
            const start = bot.pos.clone();
            run(w, TICK_RATE);
            const where = `${arch} on spawn ${i}`;
            expect(bot.grounded, where).toBe(true);
            expect(bot.heat, where).toBe(0);
            expect(bot.inForge || bot.inCoolant, where).toBe(false);
            expect(Math.hypot(bot.pos.x - start.x, bot.pos.z - start.z), where).toBeLessThan(0.08);
          }
        }
      });

      it('every collider is at least 0.25 m thick so wrapped cables never tunnel', () => {
        for (const c of def.colliders) {
          if (c.shape === 'box') {
            expect(Math.min(...c.half) * 2, `box ${c.tag}`).toBeGreaterThanOrEqual(0.25);
          } else {
            expect(c.radius * 2, `cyl ${c.tag}`).toBeGreaterThanOrEqual(0.25);
            expect(c.halfHeight * 2, `cyl ${c.tag}`).toBeGreaterThanOrEqual(0.25);
          }
        }
      });

      it('every magnetic grind rail stays clear of solid colliders', () => {
        const p = new Vector3();
        for (const rail of arena.rails) {
          for (let s = 0; s <= rail.length; s += 0.25) {
            rail.pointAt(s, p);
            for (const c of arena.colliders) {
              expect(sphereOverlaps(c.shape, p, 0.24), `rail ${rail.id} at s=${s.toFixed(1)} hit ${c.tag}`).toBe(false);
            }
          }
        }
      });
    });
  }
});

describe('Section 3 arena switcher, disposal & modular plate shear', () => {
  it('Sandbox.setArena swaps worlds cleanly across all 3 arenas while keeping tuning & archetypes', () => {
    const sb = new Sandbox('valkyrie', ['anvil', 'strider']);
    const tuningRef = sb.world.tuning;
    tuningRef.grapple.range = 62;
    for (const id of ARENA_IDS) {
      sb.setArena(id);
      expect(sb.arenaId).toBe(id);
      expect(sb.world.arena.def.id).toBe(id);
      expect(sb.world.tuning).toBe(tuningRef);
      expect(sb.world.tuning.grapple.range).toBe(62);
      expect(sb.world.bots.map((b) => b.archetype)).toEqual(['valkyrie', 'anvil', 'strider']);
    }
  });

  it('ArenaView.dispose removes the arena group and frees all geometries and materials', () => {
    const scene = new Scene();
    const view = new ArenaView(new World(createArenaDef('turbine-towers')));
    scene.add(view.group);
    expect(scene.children).toHaveLength(1);
    const geoDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const matDispose = vi.spyOn(Material.prototype, 'dispose');
    view.dispose(scene);
    expect(scene.children).toHaveLength(0);
    expect(geoDispose.mock.calls.length).toBeGreaterThan(10);
    expect(matDispose.mock.calls.length).toBeGreaterThan(3);
    vi.restoreAllMocks();
  });

  it('BotView triggers onPlateShear exactly once per Instability stage (50/100/150) and resets on respawn', () => {
    const w = makeWorld(['valkyrie']);
    const bot = w.bots[0];
    const stages: number[] = [];
    const view = new BotView(bot, w.arena, (_pos, _dir, _col, stage) => stages.push(stage));
    const renderPosOf = () => bot.pos;

    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([]);

    bot.instability = 55;
    view.update(bot, 1, 1 / 60, renderPosOf);
    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([1]);

    bot.instability = 105;
    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([1, 2]);

    bot.instability = 160;
    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([1, 2, 3]);

    // Respawn resets instability to 0; crossing 50% again shears cleanly.
    bot.instability = 0;
    view.update(bot, 1, 1 / 60, renderPosOf);
    bot.instability = 60;
    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([1, 2, 3, 1]);

    // One heavy hit can cross several stages at once: the hook fires for each stage crossed, in order.
    bot.instability = 170;
    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([1, 2, 3, 1, 2, 3]);
    bot.instability = 0;
    view.update(bot, 1, 1 / 60, renderPosOf);
    bot.instability = 120;
    view.update(bot, 1, 1 / 60, renderPosOf);
    expect(stages).toEqual([1, 2, 3, 1, 2, 3, 1, 2]);
  });
});

import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { scrapyardGreybox } from '../src/arenas/scrapyardGreybox';
import { Arena, type VolumeDef } from '../src/sim/arena';
import { ARCHETYPE_IDS, ARCHETYPES } from '../src/sim/archetypes';
import { sphereOverlaps, type Shape } from '../src/sim/collision';
import { TICK_RATE } from '../src/sim/constants';
import { World } from '../src/sim/world';
import { run } from './helpers';

/** Props that sit on barges: the forge vent and coolant waterfall (with their colliders) and the containers. */
const PROP_TAGS = ['forge-grate', 'coolant-spout', 'container'];

const def = scrapyardGreybox();
const arena = new Arena(def);
const radii = ARCHETYPE_IDS.map((id) => ARCHETYPES[id].radius);
const label = (v: VolumeDef) => `${v.shape} at [${v.center.map((c) => c.toFixed(2)).join(', ')}]`;

/** Horizontal footprint of `v`, as corner points (boxes) or centre + radius (cylinders), lies inside `barge`. */
function onBarge(v: VolumeDef, barge: Extract<VolumeDef, { shape: 'box' }>): boolean {
  const by = barge.yaw ?? 0;
  const [bx, , bz] = barge.center;
  // World → barge-local, as in collision.ts toLocal.
  const local = (x: number, z: number) => {
    const dx = x - bx;
    const dz = z - bz;
    return [dx * Math.cos(by) - dz * Math.sin(by), dx * Math.sin(by) + dz * Math.cos(by)];
  };
  const eps = 1e-9;
  if (v.shape === 'cylinder') {
    const [lx, lz] = local(v.center[0], v.center[2]);
    return Math.abs(lx) + v.radius <= barge.half[0] + eps && Math.abs(lz) + v.radius <= barge.half[2] + eps;
  }
  const y = v.yaw ?? 0;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Box-local corner → world, as in collision.ts dirToWorld.
      const cx = sx * v.half[0];
      const cz = sz * v.half[2];
      const [lx, lz] = local(v.center[0] + cx * Math.cos(y) + cz * Math.sin(y), v.center[2] - cx * Math.sin(y) + cz * Math.cos(y));
      if (Math.abs(lx) > barge.half[0] + eps || Math.abs(lz) > barge.half[2] + eps) return false;
    }
  }
  return true;
}

describe('greybox arena data (greybox-spawns-in-hazards)', () => {
  it('no spawn touches a hazard or a collider, for every chassis', () => {
    const broken = arena.colliders.map(() => false);
    const contacts: Parameters<Arena['contacts']>[3] = [];
    arena.spawns.forEach((s, i) => {
      for (const r of radii) {
        expect(arena.hazardsTouching(s.pos, r, []).map((h) => h.kind), `spawn ${i}, radius ${r}`).toEqual([]);
        arena.contacts(s.pos, r, broken, contacts);
        expect(contacts.map((c) => c.collider.tag), `spawn ${i}, radius ${r}`).toEqual([]);
      }
    });
  });

  it('a bot left alone on any spawn settles grounded and cool, without being pushed aside', () => {
    for (const arch of ARCHETYPE_IDS) {
      for (let i = 0; i < arena.spawns.length; i++) {
        const w = new World(scrapyardGreybox());
        const bot = w.addBot(arch, i);
        const start = bot.pos.clone();
        run(w, TICK_RATE);
        const where = `${arch} on spawn ${i}`;
        expect(bot.grounded, where).toBe(true);
        expect(bot.heat, where).toBe(0);
        expect(bot.inForge || bot.inCoolant, where).toBe(false);
        expect(Math.hypot(bot.pos.x - start.x, bot.pos.z - start.z), where).toBeLessThan(0.05);
      }
    }
  });

  it('the forge vent, the coolant waterfall and the containers each sit inside one barge', () => {
    const barges = def.colliders.filter((c) => c.tag === 'barge') as Extract<VolumeDef, { shape: 'box' }>[];
    const props: VolumeDef[] = [...def.colliders.filter((c) => PROP_TAGS.includes(c.tag ?? '')), ...def.hazards.map((h) => h.volume)];
    expect(props).toHaveLength(2 + 4 + 2); // grate, spout, 4 containers, forge and coolant volumes
    for (const v of props) expect(barges.filter((b) => onBarge(v, b)).length, label(v)).toBe(1);
  });

  it('the rail (and a bot riding it) and the grapple anchors stay clear of those props', () => {
    const shapes: Shape[] = [
      ...arena.colliders.filter((c) => PROP_TAGS.includes(c.tag)).map((c) => c.shape),
      ...arena.hazards.map((h) => h.shape),
    ];
    const p = new Vector3();
    const ride = new Vector3();
    for (const rail of arena.rails) {
      for (let s = 0; s <= rail.length; s += 0.1) {
        rail.pointAt(s, p);
        for (const shape of shapes) {
          expect(sphereOverlaps(shape, p, 0.22), `rail at s=${s.toFixed(1)}`).toBe(false);
          for (const r of radii) {
            ride.copy(p).setY(p.y + r + 0.2);
            expect(sphereOverlaps(shape, ride, r), `rider r=${r} at s=${s.toFixed(1)}`).toBe(false);
          }
        }
      }
    }
    for (const a of arena.anchors) {
      for (const shape of shapes) expect(sphereOverlaps(shape, a, 0.3), `anchor ${a.toArray()}`).toBe(false);
    }
  });
});

describe('the rail feeder approach', () => {
  it('a straight run-up along the rail feeder mounts the rail, for every chassis', () => {
    const start = new Vector3(22, 1.3, -14);
    const dir = new Vector3(9 - 22, 0, -6 + 14).normalize();
    for (const arch of ARCHETYPE_IDS) {
      const w = new World(scrapyardGreybox());
      const bot = w.addBot(arch, 7);
      const from = start.clone().addScaledVector(dir, -9);
      bot.pos.set(from.x, bot.pos.y, from.z);
      bot.prevPos.copy(bot.pos);
      bot.vel.set(0, 0, 0);
      run(w, 60);
      const events = run(w, 360, (_t, i) => {
        i[0].move.copy(dir);
        i[0].aim.copy(dir);
        const along = bot.pos.clone().sub(start).dot(dir);
        i[0].jet = along > -1.5 && along < 0.5 && bot.grounded;
      });
      expect(events.some((e) => e.type === 'railStart' && e.bot === 0), arch).toBe(true);
    }
  });
});

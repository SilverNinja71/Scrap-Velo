import { Box3, type Group } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneLoadout, partsForSocket, SOCKETS } from '../src/data/loadout';
import type { SocketType } from '../src/data/parts';
import { PART_SHAPES, SOCKET_ANCHOR } from '../src/data/partShapes';
import { DEFAULT_PRESET } from '../src/data/presets';
import { assembleBot } from '../src/render/assembly/assembler';
import { bake, placement, shapeGeometry } from '../src/render/assembly/shapeKit';

/*
 * Nothing on a bot floats. Every part recipe (data/partShapes.ts) must stay in one piece at rest and at
 * each Instability stage, with its shear groups hidden the way BotView hides them (a shape with `sh: n`
 * is gone from stage n on: 1 = 50 %, 2 = 100 %, 3 = 150 %), and every socket a part carries must still
 * have something to hang from. Shapes are compared by their bounding boxes in bot radii, placed and
 * mirrored by the assembler's own helpers; boxes less than EPS apart count as touching.
 */
const EPS = 0.01 + 1e-6; // 0.01 bot radii, plus float32 rounding
const STAGES = [0, 1, 2, 3] as const;

interface Piece {
  box: Box3;
  /** Shear stage (0 = never sheds). */
  sh: number;
  label: string;
}

const cache = new Map<string, Piece[]>();
/** One box per placed shape of a recipe, mirror copies included. */
function pieces(id: string): Piece[] {
  let out = cache.get(id);
  if (out) return out;
  out = [];
  for (const [i, s] of PART_SHAPES[id].shapes.entries()) {
    for (const mirror of s.mx ? [false, true] : [false]) {
      const g = bake(shapeGeometry(s), placement(s.p, s.r), mirror);
      g.computeBoundingBox();
      out.push({ box: g.boundingBox!, sh: s.sh ?? 0, label: `${s.k} #${i}${mirror ? ' (mirror)' : ''}` });
    }
  }
  cache.set(id, out);
  return out;
}

/** What is left of a part at Instability `stage`. */
const remaining = (ps: Piece[], stage: number) => ps.filter((p) => !p.sh || p.sh > stage);

const touches = (a: Box3, b: Box3) =>
  a.min.x <= b.max.x + EPS &&
  b.min.x <= a.max.x + EPS &&
  a.min.y <= b.max.y + EPS &&
  b.min.y <= a.max.y + EPS &&
  a.min.z <= b.max.z + EPS &&
  b.min.z <= a.max.z + EPS;

/** Groups of mutually touching pieces, largest first. */
function components(ps: Piece[]): Piece[][] {
  const root = ps.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) if (touches(ps[i].box, ps[j].box)) root[find(i)] = find(j);
  }
  const groups = new Map<number, Piece[]>();
  ps.forEach((p, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), p]);
  });
  return [...groups.values()].sort((a, b) => b.length - a.length);
}
/** The piece a part keeps at `stage` (its largest one, when it has fallen apart). */
const body = (id: string, stage: number) => components(remaining(pieces(id), stage))[0] ?? [];

const ALL = SOCKETS.flatMap((socket) => partsForSocket(socket).map((p) => ({ socket, id: p.id })));
/** Parts that carry other sockets: legs (the core) and cores (head, arms, shoulder add-on). */
const CARRIERS = ALL.filter(({ socket }) => socket === 'legs' || socket === 'core');

/** The sockets `id` carries, as the assembler hangs them (position and mirror, in `id`'s space). */
function carried(socket: SocketType, id: string): { child: SocketType; group: Group }[] {
  const loadout = cloneLoadout(DEFAULT_PRESET.loadout);
  loadout[socket] = { part: id, mk: 0, evolution: null };
  const a = assembleBot(loadout, DEFAULT_PRESET.paint);
  return SOCKETS.filter((s) => a.sockets[s].parent === a.sockets[socket]).map((child) => {
    const group = a.sockets[child];
    group.updateMatrix();
    return { child, group };
  });
}

describe('part connectivity (no floating shapes at rest or at any damage stage)', () => {
  it('covers every part recipe, and only the repair drone hovers free of its mount', () => {
    expect(ALL.map(({ id }) => id).sort()).toEqual(Object.keys(PART_SHAPES).sort());
    expect(ALL.filter(({ id }) => PART_SHAPES[id]?.free).map(({ id }) => id)).toEqual(['shoulder_repair_drone']);
  });

  it.each(ALL.filter(({ id }) => !PART_SHAPES[id]?.free))('$id stays in one piece at rest and at every stage', ({ id }) => {
    for (const stage of STAGES) {
      const strays = components(remaining(pieces(id), stage)).slice(1).flat();
      expect(strays.map((p) => p.label), `${id} at stage ${stage}: shapes floating free`).toEqual([]);
    }
  });

  it.each(CARRIERS)('$id: every socket it carries hangs from it, at every stage, whatever part fills it', ({ socket, id }) => {
    const sockets = carried(socket, id);
    expect(sockets.length).toBeGreaterThan(0);
    for (const { child, group } of sockets) {
      for (const stage of STAGES) {
        const left = body(id, stage);
        const anchor = `${id} ${SOCKET_ANCHOR[child]} anchor at stage ${stage}`;
        expect(Math.min(...left.map((p) => p.box.distanceToPoint(group.position))), anchor).toBeLessThanOrEqual(EPS);
        for (const part of partsForSocket(child)) {
          if (PART_SHAPES[part.id]?.free) continue;
          const hung = body(part.id, stage).map((p) => p.box.clone().applyMatrix4(group.matrix));
          const held = hung.some((b) => left.some((p) => touches(b, p.box)));
          expect(held, `${part.id} on ${id} at stage ${stage}: not touching`).toBe(true);
        }
      }
    }
  });

  it('150 % sheds no geometry (arcs and smoke only): no part loses a shape there, heads and add-ons none at all', () => {
    for (const { socket, id } of ALL) {
      const ps = pieces(id);
      expect(remaining(ps, 3).length, `${id} at stage 3`).toBe(remaining(ps, 2).length);
      if (socket === 'head' || socket === 'shoulder') expect(remaining(ps, 3).length, `${id} at stage 3`).toBe(ps.length);
    }
  });
});

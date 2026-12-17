import { Box3, Matrix4, Vector3, type BufferGeometry, type Group } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneLoadout, partsForSocket, SOCKETS } from '../src/data/loadout';
import type { SocketType } from '../src/data/parts';
import { PART_SHAPES, SOCKET_ANCHOR, type ShapeSpec } from '../src/data/partShapes';
import { DEFAULT_PRESET } from '../src/data/presets';
import { assembleBot } from '../src/render/assembly/assembler';
import { bake, placement, shapeGeometry } from '../src/render/assembly/shapeKit';
import { hullDistance, type Points } from './convexDistance';

/*
 * Nothing on a bot floats. Every part recipe (data/partShapes.ts) must stay in one piece at rest and at
 * each Instability stage, with its shear groups hidden the way BotView hides them (a shape with `sh: n`
 * is gone from stage n on: 1 = 50 %, 2 = 100 %, 3 = 150 %), and every socket a part carries must still
 * have something to hang from. Contact is measured exactly: every shape is split into convex pieces (a
 * ring into its segments, slats into vanes, barrels into barrels), placed and mirrored by the assembler's
 * own helpers, and pieces whose convex hulls are no more than TOL apart (GJK) touch. Bounding boxes would
 * not do: a rotated block's box reaches well past the block, and a ring's box covers its hole.
 */
const TOL = 0.002; // bot radii: 2 mm on a 1 m bot
const STAGES = [0, 1, 2, 3] as const;

interface Piece {
  pts: Points;
  box: Box3;
  /** Shear stage (0 = never sheds). */
  sh: number;
  label: string;
}

/** Triangles of a shape's local geometry, grouped into convex pieces. */
function convexGroups(s: ShapeSpec, g: BufferGeometry): number[][] {
  const pos = g.getAttribute('position');
  const tris = pos.count / 3;
  if (s.k === 'ring') {
    // TorusGeometry: n segments round local Z, starting at angle 0.
    const n = s.n ?? 12;
    const out: number[][] = Array.from({ length: n }, () => []);
    for (let t = 0; t < tris; t++) {
      let x = 0;
      let y = 0;
      for (let k = 0; k < 3; k++) {
        x += pos.getX(3 * t + k);
        y += pos.getY(3 * t + k);
      }
      const a = (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI);
      out[Math.min(n - 1, Math.floor((a / (2 * Math.PI)) * n))].push(t);
    }
    return out.filter((o) => o.length);
  }
  if (s.k === 'slats' || s.k === 'barrels') {
    // Separate solids: group triangles that share a vertex.
    const key = (i: number) => `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    const root = Array.from({ length: tris }, (_, i) => i);
    const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
    const owner = new Map<string, number>();
    for (let t = 0; t < tris; t++) {
      for (let k = 0; k < 3; k++) {
        const o = owner.get(key(3 * t + k));
        if (o === undefined) owner.set(key(3 * t + k), t);
        else root[find(t)] = find(o);
      }
    }
    const m = new Map<number, number[]>();
    for (let t = 0; t < tris; t++) m.set(find(t), [...(m.get(find(t)) ?? []), t]);
    return [...m.values()];
  }
  return [Array.from({ length: tris }, (_, i) => i)];
}

/** The convex pieces of one shape baked with `m` (and mirrored). */
function shapePieces(s: ShapeSpec, m: Matrix4, mirror: boolean, label: string): Piece[] {
  const groups = convexGroups(s, shapeGeometry(s));
  const pos = bake(shapeGeometry(s), m, mirror).getAttribute('position');
  const v = new Vector3();
  return groups.map((tris, gi) => {
    const seen = new Set<string>();
    const pts: number[] = [];
    const box = new Box3();
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(pos, 3 * t + k);
        const key = `${v.x.toFixed(6)},${v.y.toFixed(6)},${v.z.toFixed(6)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pts.push(v.x, v.y, v.z);
        box.expandByPoint(v);
      }
    }
    return { pts: new Float64Array(pts), box, sh: s.sh ?? 0, label: `${label}${groups.length > 1 ? `.${gi}` : ''}` };
  });
}

const cache = new Map<string, Piece[]>();
/** Every convex piece of a recipe at rest, mirror copies included. */
function pieces(id: string): Piece[] {
  let out = cache.get(id);
  if (out) return out;
  out = [];
  for (const [i, s] of PART_SHAPES[id].shapes.entries()) {
    for (const mirror of s.mx ? [false, true] : [false]) {
      out.push(...shapePieces(s, placement(s.p, s.r), mirror, `${s.k} #${i}${mirror ? ' (mirror)' : ''}`));
    }
  }
  cache.set(id, out);
  return out;
}

/** Exact gap between two pieces; Infinity when their boxes are already more than 0.1 apart. */
function gap(a: Piece, b: Piece): number {
  const e = 0.1;
  if (a.box.min.x > b.box.max.x + e || b.box.min.x > a.box.max.x + e) return Infinity;
  if (a.box.min.y > b.box.max.y + e || b.box.min.y > a.box.max.y + e) return Infinity;
  if (a.box.min.z > b.box.max.z + e || b.box.min.z > a.box.max.z + e) return Infinity;
  return hullDistance(a.pts, b.pts);
}

/** A piece moved by `m` (a socket's placement). */
function moved(p: Piece, m: Matrix4): Piece {
  const pts = p.pts.slice();
  const v = new Vector3();
  const box = new Box3();
  for (let k = 0; k < pts.length; k += 3) {
    v.set(pts[k], pts[k + 1], pts[k + 2]).applyMatrix4(m);
    pts[k] = v.x;
    pts[k + 1] = v.y;
    pts[k + 2] = v.z;
    box.expandByPoint(v);
  }
  return { ...p, pts, box };
}

/** What is left of a part at Instability `stage`. */
const remaining = (ps: Piece[], stage: number) => ps.filter((p) => !p.sh || p.sh > stage);

/** Groups of touching pieces, largest first. */
function components(ps: Piece[]): Piece[][] {
  const root = ps.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) if (find(i) !== find(j) && gap(ps[i], ps[j]) <= TOL) root[find(i)] = find(j);
  }
  const groups = new Map<number, Piece[]>();
  ps.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]));
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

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

const cube = (x: number, y: number, z: number, h = 0.5): Points => {
  const a: number[] = [];
  for (const dx of [-h, h]) for (const dy of [-h, h]) for (const dz of [-h, h]) a.push(x + dx, y + dy, z + dz);
  return new Float64Array(a);
};
/** A unit cube turned 45° about z, centred at (x, y, 0). */
const turnedCube = (x: number, y: number): Points => {
  const raw = cube(0, 0, 0);
  const out = new Float64Array(raw.length);
  const c = Math.SQRT1_2;
  for (let k = 0; k < raw.length; k += 3) {
    out[k] = c * raw[k] - c * raw[k + 1] + x;
    out[k + 1] = c * raw[k] + c * raw[k + 1] + y;
    out[k + 2] = raw[k + 2];
  }
  return out;
};

describe('part connectivity (no floating shapes at rest or at any damage stage)', () => {
  it('measures gaps exactly (GJK on convex hulls) and splits rings, slats and barrels into their solids', () => {
    expect(hullDistance(cube(0, 0, 0), cube(1.25, 0, 0))).toBeCloseTo(0.25, 9);
    expect(hullDistance(cube(0, 0, 0), cube(1.5, 1.5, 0))).toBeCloseTo(Math.SQRT2 / 2, 9);
    expect(hullDistance(cube(0, 0, 0), cube(1.1, 1.2, 1.3))).toBeCloseTo(Math.hypot(0.1, 0.2, 0.3), 9);
    expect(hullDistance(cube(0, 0, 0), cube(0.3, 0.2, 0.1))).toBe(0);
    expect(hullDistance(cube(0, 0, 0), new Float64Array([0.1, 0.2, 0.3]))).toBe(0);
    expect(hullDistance(cube(0, 0, 0), new Float64Array([0.5, 0.5, 2]))).toBeCloseTo(1.5, 9);
    // A 45°-turned cube with an edge towards the other cube's face: 1.05 - √½ away, as far as its box is.
    expect(hullDistance(cube(0, 0, 0), turnedCube(1.55, 0))).toBeCloseTo(1.05 - Math.SQRT1_2, 9);
    // Turned and centred at (1, 1, 0), its box overlaps the other cube's (box distance 0), but its hull is
    // √½ - ½ away: its face x + y = 2 - √½ against the other cube's edge at x = y = ½.
    const diagonal = turnedCube(1, 1);
    expect(new Box3().setFromArray(diagonal).intersectsBox(new Box3().setFromArray(cube(0, 0, 0)))).toBe(true);
    expect(hullDistance(cube(0, 0, 0), diagonal)).toBeCloseTo(Math.SQRT1_2 - 0.5, 9);
    const at = (s: ShapeSpec) => shapePieces(s, placement(s.p, s.r), false, s.k).length;
    expect(at({ k: 'ring', s: [0.3, 0.05, 0], p: [0, 0, 0], f: 'frame', n: 10 })).toBe(10);
    expect(at({ k: 'slats', s: [0.3, 0.2, 0.1], p: [0, 0, 0], f: 'dark', n: 4 })).toBe(4);
    expect(at({ k: 'barrels', s: [0.02, 0.3, 0.06], p: [0, 0, 0], f: 'frame', n: 6 })).toBe(6);
    expect(at({ k: 'tube', s: [0.1, 0.3, 0], p: [0, 0, 0], f: 'frame' })).toBe(1);
  });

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
        const left = remaining(pieces(id), stage);
        const anchor = new Float64Array([group.position.x, group.position.y, group.position.z]);
        const label = `${id} ${SOCKET_ANCHOR[child]} anchor at stage ${stage}`;
        expect(Math.min(...left.map((p) => hullDistance(p.pts, anchor))), label).toBeLessThanOrEqual(TOL);
        for (const part of partsForSocket(child)) {
          if (PART_SHAPES[part.id]?.free) continue;
          const hung = remaining(pieces(part.id), stage).map((p) => moved(p, group.matrix));
          const g = Math.min(...hung.flatMap((h) => left.map((p) => gap(h, p))));
          expect(g, `${part.id} on ${id} at stage ${stage}: gap`).toBeLessThanOrEqual(TOL);
        }
      }
    }
  });

  it('a spinning shape never sweeps through the rest of its part: whatever it cuts at one angle it cuts at every angle', () => {
    const axisOf = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) };
    const spun = new Matrix4();
    const turn = new Matrix4();
    let spinners = 0;
    for (const { id } of ALL) {
      const shapes = PART_SHAPES[id].shapes;
      for (const [i, s] of shapes.entries()) {
        if (!s.spin) continue;
        spinners++;
        const others = shapes.flatMap((o, j) =>
          j === i ? [] : (o.mx ? [false, true] : [false]).flatMap((mirror) => shapePieces(o, placement(o.p, o.r), mirror, `${o.k} #${j}`)),
        );
        const lo = others.map(() => Infinity);
        const hi = others.map(() => 0);
        for (let step = 0; step < 24; step++) {
          turn.makeRotationAxis(axisOf[s.spin[0]], (step / 24) * 2 * Math.PI);
          spun.copy(placement(s.p, s.r)).multiply(turn);
          const mine = shapePieces(s, spun, false, `${s.k} #${i}`);
          others.forEach((o, k) => {
            const d = Math.min(...mine.map((p) => gap(p, o)));
            lo[k] = Math.min(lo[k], d);
            hi[k] = Math.max(hi[k], d);
          });
        }
        others.forEach((o, k) => {
          if (lo[k] === 0) expect(hi[k], `${id}: spinner #${i} cuts ${o.label} only part of each turn`).toBeLessThanOrEqual(0.01);
        });
      }
    }
    expect(spinners).toBeGreaterThan(5);
  });

  it('150 % sheds no geometry (arcs and smoke only): no part loses a shape there, heads and add-ons none at all', () => {
    for (const { socket, id } of ALL) {
      const ps = pieces(id);
      expect(remaining(ps, 3).length, `${id} at stage 3`).toBe(remaining(ps, 2).length);
      if (socket === 'head' || socket === 'shoulder') expect(remaining(ps, 3).length, `${id} at stage 3`).toBe(ps.length);
    }
  });
});

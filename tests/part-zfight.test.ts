import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Material, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneLoadout, partsForSocket, SOCKETS, type Loadout } from '../src/data/loadout';
import type { SocketType } from '../src/data/parts';
import { DEFAULT_PRESET, PRESETS } from '../src/data/presets';
import { assembleBot } from '../src/render/assembly/assembler';

/*
 * No z-fighting on a bot. Two faces in one plane that face the same way get the same depth, so where they
 * overlap the depth test shows one or the other, pixel by pixel, as the camera moves: a flickering patch.
 * Faces a hair apart fight too, from far enough: with the chase camera's 0.1 m near plane and a 24-bit depth
 * buffer, one depth step at z m is about z²/1.68e6 m, so a 2 mm gap holds head-on only out to about 58 m.
 * Faces back to back (where two blocks touch) never show together, as bots draw front faces only, and
 * faces of one material show one finish whichever wins, so only same-facing faces of different materials
 * count.
 *
 * Checked: the assembler's own output, the triangles of every mesh at rest in bot space (spinners at their
 * rest angle, the hidden plumes included), for every preset, every legs × core pair, and every head, arm
 * and shoulder add-on on every core (the rest of the default preset around them). Not checked: spinners
 * turned from rest; faces more than PLANE_TOL apart, which still fight from further away (the closest pair
 * here, the repair drone's ring at rest 0.0023 off the Strider visor's chamfer, beyond about 62 m on a 1 m
 * bot); and other builds, so two parts off the default preset meet only as legs and core, as a core and a
 * part it carries, or in a preset.
 */
const PLANE_TOL = 0.002; // bot radii: faces this close to one plane share it (2 mm on a 1 m bot)
const AREA_MIN = 1e-6; // bot radii²: a shared patch, summed, must be bigger than this to count (1 mm² on a 1 m bot)

interface Face {
  /** Its place in the list, so each pair is looked at once. */
  i: number;
  mesh: Mesh;
  /** Unit normal of the side that renders (flipped for a mirrored mesh, as the renderer flips it). */
  n: Vector3;
  /** Plane offset: n · p for every point p of the face. */
  d: number;
  v: [Vector3, Vector3, Vector3];
}

/** Every triangle under `root` (which has no parent or transform of its own), in root space. */
function faces(root: Object3D): Face[] {
  root.updateMatrixWorld(true);
  const out: Face[] = [];
  const e1 = new Vector3();
  const e2 = new Vector3();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const pos = o.geometry.getAttribute('position');
    const index = o.geometry.index;
    const count = index ? index.count : pos.count;
    // three.js draws a mesh whose world matrix mirrors (negative determinant) with the other winding as front.
    const side = o.matrixWorld.determinant() < 0 ? -1 : 1;
    for (let i = 0; i < count; i += 3) {
      const v = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
      // The renderer's front side: counter-clockwise, (c - b) x (a - b) as computeVertexNormals has it.
      const n = new Vector3().crossVectors(e1.subVectors(v[2], v[1]), e2.subVectors(v[0], v[1]));
      const len = n.length();
      if (len < 1e-12) continue;
      n.multiplyScalar(side / len);
      out.push({ i: out.length, mesh: o, n, d: n.dot(v[0]), v: v as Face['v'] });
    }
  });
  return out;
}

/** Twice the signed area of a 2D polygon (counter-clockwise positive). */
function area2(p: number[][]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1];
  return s;
}

/** Area shared by two faces in (nearly) one plane: `a` clipped by `b`, both projected onto `a`'s plane. */
function sharedArea(a: Face, b: Face): number {
  const u = new Vector3(Math.abs(a.n.x) < 0.9 ? 1 : 0, Math.abs(a.n.x) < 0.9 ? 0 : 1, 0);
  u.addScaledVector(a.n, -u.dot(a.n)).normalize();
  const w = new Vector3().crossVectors(a.n, u);
  const flat = (f: Face) => {
    const p = f.v.map((q) => [q.dot(u), q.dot(w)]);
    return area2(p) < 0 ? p.reverse() : p;
  };
  const clipper = flat(b);
  let poly = flat(a);
  for (let e = 0; e < 3 && poly.length; e++) {
    const [p0, p1] = [clipper[e], clipper[(e + 1) % 3]];
    const inside = (q: number[]) => (p1[0] - p0[0]) * (q[1] - p0[1]) - (p1[1] - p0[1]) * (q[0] - p0[0]);
    const next: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const [q, r] = [poly[i], poly[(i + 1) % poly.length]];
      const [sq, sr] = [inside(q), inside(r)];
      if (sq >= 0) next.push(q);
      if (sq >= 0 !== sr >= 0) next.push([q[0] + (sq / (sq - sr)) * (r[0] - q[0]), q[1] + (sq / (sq - sr)) * (r[1] - q[1])]);
    }
    poly = next;
  }
  return poly.length < 3 ? 0 : Math.abs(area2(poly)) / 2;
}

const nameOf = (m: Mesh) => m.name || `${m.parent?.name ?? ''} ${m.geometry.type}`;
/** `x` to `digits` decimals, rounded first so noise either side of 0 prints 0, not -0. */
const fixed = (x: number, digits: number) => (Math.round(x * 10 ** digits) / 10 ** digits).toFixed(digits);

/**
 * Patches where faces of different materials lie within PLANE_TOL of one plane and face the same way: the
 * overlaps summed per pair of mesh names and plane (rounded as printed), kept if the sum passes AREA_MIN.
 * "meshA / meshB: plane n · p = d, n = (x,y,z): area radii²".
 */
function zFights(root: Object3D): string[] {
  const all = faces(root);
  // Bucket by the normal, cells 1/7 wide per axis. Partners are at least 0.99 aligned, so their normals differ
  // by at most 0.1415 per axis (|a - b|² = 2 - 2 a · b): a face's partners sit in its own cell or a neighbour.
  const cells = new Map<string, Face[]>();
  for (const f of all) {
    const key = [f.n.x, f.n.y, f.n.z].map((x) => Math.round(x * 7)).join();
    const cell = cells.get(key);
    if (cell) cell.push(f);
    else cells.set(key, [f]);
  }
  const patches = new Map<string, number>();
  for (const [key, cell] of cells) {
    // The faces of this cell and its neighbours, by material (faces of one material never fight).
    const [x, y, z] = key.split(',').map(Number);
    const near = new Map<Material, Face[]>();
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        for (const dz of [-1, 0, 1]) {
          for (const f of cells.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
            const list = near.get(f.mesh.material as Material);
            if (list) list.push(f);
            else near.set(f.mesh.material as Material, [f]);
          }
        }
      }
    }
    for (const a of cell) {
      for (const [material, list] of near) {
        if (material === (a.mesh.material as Material)) continue;
        for (const b of list) {
          if (b.i <= a.i || a.n.dot(b.n) < 0.99) continue;
          if (b.v.some((p) => Math.abs(a.n.dot(p) - a.d) > PLANE_TOL) || a.v.some((p) => Math.abs(b.n.dot(p) - b.d) > PLANE_TOL)) continue;
          const patch = `${[nameOf(a.mesh), nameOf(b.mesh)].sort().join(' / ')}: plane n · p = ${fixed(a.d, 4)}, n = (${a.n.toArray().map((c) => fixed(c, 3))})`;
          patches.set(patch, (patches.get(patch) ?? 0) + sharedArea(a, b));
        }
      }
    }
  }
  return [...patches].filter(([, area]) => area > AREA_MIN).map(([patch, area]) => `${patch}: ${area.toFixed(5)} radii²`);
}

/** The default preset with `swaps` put in. */
const swapped = (swaps: [SocketType, string][]): Loadout => {
  const l = cloneLoadout(DEFAULT_PRESET.loadout);
  for (const [socket, part] of swaps) l[socket] = { part, mk: 0, evolution: null };
  return l;
};
const ids = (socket: SocketType) => partsForSocket(socket).map((p) => p.id);
const CARRIED = SOCKETS.filter((s) => s !== 'legs' && s !== 'core');

/** Every build the sweep assembles, each once. */
function builds(): { label: string; loadout: Loadout }[] {
  const out = new Map<string, { label: string; loadout: Loadout }>();
  const add = (label: string, loadout: Loadout) => {
    const key = SOCKETS.map((s) => loadout[s].part).join();
    if (!out.has(key)) out.set(key, { label, loadout });
  };
  for (const p of PRESETS) add(`preset ${p.id}`, p.loadout);
  for (const legs of ids('legs')) for (const core of ids('core')) add(`${legs} + ${core}`, swapped([['legs', legs], ['core', core]]));
  for (const core of ids('core')) {
    for (const socket of CARRIED) for (const part of ids(socket)) add(`${core} + ${part}`, swapped([['core', core], [socket, part]]));
  }
  return [...out.values()];
}

describe('no z-fighting: same-facing faces of different materials never lie within 0.002 bot radii of one plane where they overlap', () => {
  const red = new MeshBasicMaterial();
  const blue = new MeshBasicMaterial();
  /** Two triangles: the square in the plane z = `z`, x and y from `x0`/`y0` to `x0 + s`/`y0 + s`, facing +z (or -z). */
  const squareTris = (x0: number, y0: number, z: number, s = 1, back = false) => {
    const [a, b, c, d] = [
      [x0, y0, z],
      [x0 + s, y0, z],
      [x0 + s, y0 + s, z],
      [x0, y0 + s, z],
    ];
    return (back ? [a, c, b, a, d, c] : [a, b, c, a, c, d]).flat();
  };
  const mesh = (mat: Material, tris: number[]) => new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(tris), 3)), mat);
  const square = (mat: Material, x0: number, y0: number, z: number, s = 1, back = false) => mesh(mat, squareTris(x0, y0, z, s, back));
  const scene = (...parts: Object3D[]) => {
    const g = new Group();
    for (const m of parts) g.add(m);
    return g;
  };

  it('the check sees same-side faces of different materials within 0.002 of one plane, mirrored meshes included, and nothing else', () => {
    // Overlapping by half: a 0.5 patch.
    const fight = zFights(scene(square(red, 0, 0, 0), square(blue, 0.5, 0, 0)));
    expect(fight).toHaveLength(1);
    expect(fight[0]).toMatch(/: 0\.50000 radii²$/);
    // 0.001 apart, a 1 mm gap on a 1 m bot that holds head-on only out to about 41 m: seen.
    expect(zFights(scene(square(red, 0, 0, 0), square(blue, 0.5, 0, 0.001)))).toHaveLength(1);
    // One material; back to back; 0.005 apart; side by side; a sliver under AREA_MIN: no fight.
    expect(zFights(scene(square(red, 0, 0, 0), square(red, 0.5, 0, 0)))).toEqual([]);
    expect(zFights(scene(square(red, 0, 0, 0), square(blue, 0.5, 0, 0, 1, true)))).toEqual([]);
    expect(zFights(scene(square(red, 0, 0, 0), square(blue, 0.5, 0, 0.005)))).toEqual([]);
    expect(zFights(scene(square(red, 0, 0, 0), square(blue, 1, 0, 0)))).toEqual([]);
    expect(zFights(scene(square(red, 0, 0, 0), square(blue, 1 - 5e-7, 0, 0)))).toEqual([]);
    // One plane to 3e-5, the normals either side of a bucket's edge (n.x = 0.0713 and 0.0715, the edge 0.5 / 7): seen.
    const tilted = (mat: Material, nx: number, s = 0.3) => {
      const m = square(mat, -s / 2, -s / 2, 0, s);
      m.rotation.y = Math.asin(nx);
      return m;
    };
    expect(zFights(scene(tilted(red, 0.0713), tilted(blue, 0.0715)))).toHaveLength(1);
    // 2 cm squares crossing at 8°, 0.99 aligned and within 0.0014 of each other's planes: seen. At 9°, 0.988
    // aligned (within 0.0016): not facing the same way, so not counted.
    expect(zFights(scene(tilted(red, 0, 0.02), tilted(blue, Math.sin((8 * Math.PI) / 180), 0.02)))).toHaveLength(1);
    expect(zFights(scene(tilted(red, 0, 0.02), tilted(blue, Math.sin((9 * Math.PI) / 180), 0.02)))).toEqual([]);
    // Mirrored across x = 0 (as the left arm is): it is drawn facing the way its geometry faced, +z.
    const mirrored = square(blue, 0.5, 0, 0);
    mirrored.scale.x = -1;
    expect(zFights(scene(square(red, -1, 0, 0), mirrored))).toHaveLength(1);
    const mirroredBack = square(blue, 0.5, 0, 0, 1, true);
    mirroredBack.scale.x = -1;
    expect(zFights(scene(square(red, -1, 0, 0), mirroredBack))).toEqual([]);
  });

  it('a patch counts by its summed overlap: a 0.1 square on the same square cut into 100 × 100 is one 0.01 patch, turned or not', () => {
    /** The 0.1 square at the origin cut into an n × n grid: 2n² triangles of 0.005 / n² (5e-7 at n = 100). */
    const grid = (mat: Material, n: number) =>
      mesh(mat, Array.from({ length: n * n }, (_, k) => squareTris((Math.floor(k / n) * 0.1) / n, ((k % n) * 0.1) / n, 0, 0.1 / n)).flat());
    const fight = zFights(scene(square(red, 0, 0, 0, 0.1), grid(blue, 100)));
    expect(fight).toHaveLength(1);
    expect(fight[0]).toMatch(/: 0\.01000 radii²$/);
    // Turned 15° about x with the grid first, so the patch's plane comes from 20,000 triangles' noisy offsets.
    const turned = scene(grid(blue, 100), square(red, 0, 0, 0, 0.1));
    turned.rotation.x = (15 * Math.PI) / 180;
    const fightTurned = zFights(scene(turned));
    expect(fightTurned).toHaveLength(1);
    expect(fightTurned[0]).toMatch(/: 0\.01000 radii²$/);
  });

  it('covers every preset, every legs × core pair and every head, arm and add-on on every core', () => {
    const all = builds();
    const has = (want: [SocketType, string][]) => all.some(({ loadout }) => want.every(([s, part]) => loadout[s].part === part));
    for (const p of PRESETS) expect(has(SOCKETS.map((s) => [s, p.loadout[s].part])), p.id).toBe(true);
    for (const legs of ids('legs')) for (const core of ids('core')) expect(has([['legs', legs], ['core', core]]), `${legs} + ${core}`).toBe(true);
    for (const core of ids('core')) {
      for (const s of CARRIED) for (const part of ids(s)) expect(has([['core', core], [s, part]]), `${core} + ${part}`).toBe(true);
    }
  });

  // All 160 builds run in one test, which can outlast vitest's 5 s default on a busy machine (8.1 s in a full
  // run with 8 busy loops added on a 4-core 2.1 GHz Xeon).
  it('no build has a z-fighting patch', { timeout: 30_000 }, () => {
    const found = builds().flatMap(({ label, loadout }) => zFights(assembleBot(loadout, DEFAULT_PRESET.paint).root).map((z) => `${label}: ${z}`));
    expect(found).toEqual([]);
  });
});

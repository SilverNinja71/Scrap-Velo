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
 * Faces back to back (where two blocks touch) never show together, as bots draw front faces only, and two
 * flat-shaded faces of one material in one plane show one shade whichever wins, so flat-shaded pairs of one
 * material are let off. Faces of one material count where either is smooth-shaded (its vertex normals bend off
 * its face), as their shades can differ.
 *
 * A pair counts when all of its overlap lies within PLANE_TOL of the other face's plane, each way. That is
 * measured at the corners of the overlap itself, not of the two triangles, so a small plate set a little proud
 * of a big face counts however far the big face's own corners lie from the plate's plane.
 *
 * Checked: the assembler's own output, the triangles of every mesh at rest in bot space (spinners at their
 * rest angle, the hidden plumes included), for every preset, every legs × core pair, and every head, arm
 * and shoulder add-on on every core (the rest of the default preset around them). Not checked: spinners
 * turned from rest; pairs only partly within PLANE_TOL, such as faces that cross or meet at a shallow angle θ,
 * of which only a strip along the line where they meet, PLANE_TOL / sin θ to either side (0.014 at 8°), lies
 * within the tolerance; faces further apart, which still fight from further away (raised from PLANE_TOL, the
 * check first reports patches between 0.00342 and 0.00343, each the blade gauntlet's wedge turned 2.54° off
 * its shoulder strut's side); flat-shaded faces of one material tilted apart, which shade a little differently
 * (in the builds checked, the flat pairs of one material within PLANE_TOL of each other where they overlap are
 * all parallel to 0.0001°); and other builds, so two parts off the default preset meet only as legs and core,
 * as a core and a part it carries, or in a preset.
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
  /**
   * Smooth-shaded: a vertex normal is more than about 0.08° off the face's own (dot under 0.999999), so it
   * shades unlike a flat face.
   */
  smooth: boolean;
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
    const normal = o.geometry.getAttribute('normal');
    const index = o.geometry.index;
    const count = index ? index.count : pos.count;
    // three.js draws a mesh whose world matrix mirrors (negative determinant) with the other winding as front.
    const side = o.matrixWorld.determinant() < 0 ? -1 : 1;
    for (let i = 0; i < count; i += 3) {
      const at = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
      const v = at.map((j) => new Vector3().fromBufferAttribute(pos, j));
      // The renderer's front side: counter-clockwise, (c - b) x (a - b) as computeVertexNormals has it.
      const own = new Vector3().crossVectors(e1.subVectors(v[2], v[1]), e2.subVectors(v[0], v[1])).normalize();
      const smooth = !!normal && at.some((j) => e1.fromBufferAttribute(normal, j).normalize().dot(own) < 0.999999);
      for (const p of v) p.applyMatrix4(o.matrixWorld);
      const n = new Vector3().crossVectors(e1.subVectors(v[2], v[1]), e2.subVectors(v[0], v[1]));
      const len = n.length();
      if (len < 1e-12) continue;
      n.multiplyScalar(side / len);
      out.push({ i: out.length, mesh: o, n, d: n.dot(v[0]), v: v as Face['v'], smooth });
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

/**
 * Where two faces in (nearly) one plane overlap: `a` clipped by `b`, both projected onto `a`'s plane. Gives
 * the overlap's area and its gap, the furthest any of it lies from the other face's plane, either way. Both
 * distances are linear over the overlap, a convex polygon, so each is furthest at a corner.
 */
function overlap(a: Face, b: Face): { area: number; gap: number } | null {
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
  if (poly.length < 3) return null;
  // Over a corner p of the overlap on `a`, `b` lies t = (b.d - b.n · p) / (a.n · b.n) along `a`'s normal: that
  // point of `b` is |t| from `a`'s plane, and p is |t| (a.n · b.n) from `b`'s, so |t| is the larger.
  const p = new Vector3();
  const t = poly.map(([x, y]) => (b.d - b.n.dot(p.copy(u).multiplyScalar(x).addScaledVector(w, y).addScaledVector(a.n, a.d))) / a.n.dot(b.n));
  return { area: Math.abs(area2(poly)) / 2, gap: Math.max(...t.map(Math.abs)) };
}

/** Whether all of `f` lies more than PLANE_TOL to one side of `g`'s plane, so none of it is within PLANE_TOL of it. */
function beyond(f: Face, g: Face): boolean {
  const s = f.v.map((p) => g.n.dot(p) - g.d);
  return Math.min(...s) > PLANE_TOL || Math.max(...s) < -PLANE_TOL;
}

const nameOf = (m: Mesh) => m.name || `${m.parent?.name ?? ''} ${m.geometry.type}`;
/** `x` to `digits` decimals, rounded first so noise either side of 0 prints 0, not -0. */
const fixed = (x: number, digits: number) => (Math.round(x * 10 ** digits) / 10 ** digits).toFixed(digits);

/**
 * Patches where faces that face the same way overlap, all of the overlap within PLANE_TOL of the other face's
 * plane, and they differ in material or one is smooth-shaded: the overlaps summed per pair of mesh names and
 * plane (rounded as printed), kept if the sum passes AREA_MIN. "meshA / meshB: plane n · p = d, n = (x,y,z): area
 * radii²".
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
    // The faces of this cell and its neighbours, by material, flat-shaded and smooth-shaded apart.
    const [x, y, z] = key.split(',').map(Number);
    const near = new Map<Material, { flat: Face[]; smooth: Face[] }>();
    for (const dx of [-1, 0, 1]) {
      for (const dy of [-1, 0, 1]) {
        for (const dz of [-1, 0, 1]) {
          for (const f of cells.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
            const material = f.mesh.material as Material;
            const group = near.get(material) ?? { flat: [], smooth: [] };
            (f.smooth ? group.smooth : group.flat).push(f);
            near.set(material, group);
          }
        }
      }
    }
    for (const a of cell) {
      for (const [material, { flat, smooth }] of near) {
        // Two flat-shaded faces of one material are let off.
        for (const list of material === (a.mesh.material as Material) && !a.smooth ? [smooth] : [flat, smooth]) {
          for (const b of list) {
            if (b.i <= a.i || a.n.dot(b.n) < 0.99 || beyond(a, b) || beyond(b, a)) continue;
            const shared = overlap(a, b);
            if (!shared || shared.gap > PLANE_TOL) continue;
            const patch = `${[nameOf(a.mesh), nameOf(b.mesh)].sort().join(' / ')}: plane n · p = ${fixed(a.d, 4)}, n = (${a.n.toArray().map((c) => fixed(c, 3))})`;
            patches.set(patch, (patches.get(patch) ?? 0) + shared.area);
          }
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

describe('no z-fighting: no patch over 1e-6 bot radii² where same-facing faces of different materials, or of one with a smooth-shaded face, overlap wholly within 0.002 bot radii of each other', () => {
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
  /** Two triangles: the rectangle x0..x1 × y0..y1 in the plane z = z0 + slope · y, facing +z. */
  const plate = (mat: Material, x0: number, x1: number, y0: number, y1: number, z0: number, slope: number) => {
    const z = (y: number) => z0 + slope * y;
    const [a, b, c, d] = [
      [x0, y0, z(y0)],
      [x1, y0, z(y0)],
      [x1, y1, z(y1)],
      [x0, y1, z(y1)],
    ];
    return mesh(mat, [a, b, c, a, c, d].flat());
  };
  /** An s × s square centred on the origin, turned about y so its normal's x is `nx`. */
  const tilted = (mat: Material, nx: number, s = 0.3) => {
    const m = square(mat, -s / 2, -s / 2, 0, s);
    m.rotation.y = Math.asin(nx);
    return m;
  };
  const scene = (...parts: Object3D[]) => {
    const g = new Group();
    for (const m of parts) g.add(m);
    return g;
  };

  it('the check sees same-side faces of different materials within 0.002 of each other where they overlap, mirrored meshes included, and lets off flat faces of one material, back-to-back faces and near misses', () => {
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
    expect(zFights(scene(tilted(red, 0.0713), tilted(blue, 0.0715)))).toHaveLength(1);
    // 2 cm squares crossing at 8°, 0.99 aligned and within 0.0014 of each other's planes: seen. At 9°, 0.988
    // aligned (within 0.0016): not facing the same way, so not counted.
    expect(zFights(scene(tilted(red, 0, 0.02), tilted(blue, Math.sin((8 * Math.PI) / 180), 0.02)))).toHaveLength(1);
    expect(zFights(scene(tilted(red, 0, 0.02), tilted(blue, Math.sin((9 * Math.PI) / 180), 0.02)))).toEqual([]);
    // The same 8° turned ±4° (n.x ±0.0698): one 1/7 cell, where cells 1/8 wide would put them two apart.
    expect(zFights(scene(tilted(red, Math.sin((-4 * Math.PI) / 180), 0.02), tilted(blue, Math.sin((4 * Math.PI) / 180), 0.02)))).toHaveLength(1);
    // Mirrored across x = 0 (as the left arm is): it is drawn facing the way its geometry faced, +z.
    const mirrored = square(blue, 0.5, 0, 0);
    mirrored.scale.x = -1;
    expect(zFights(scene(square(red, -1, 0, 0), mirrored))).toHaveLength(1);
    const mirroredBack = square(blue, 0.5, 0, 0, 1, true);
    mirroredBack.scale.x = -1;
    expect(zFights(scene(square(red, -1, 0, 0), mirroredBack))).toEqual([]);
  });

  it('a plate a little tilted over a bigger face is seen by its overlap: 0.04 plates 1 mm proud at 0.76°, 1° and 2°, and a 0.3 plate at 0.2°', () => {
    // A 0.04 plate 1 mm proud at its centre, over the far end of a 0.16 × 0.36 face, tilted about x by 0.76° (as
    // the vernier claw's fingers were over its wedge), 1° and 2°: it lies 0.3–1.7 mm off the face, though the
    // face's corners at its other end lie 3.5 mm or more off the plate's plane.
    for (const deg of [0.76, 1, 2]) {
      const s = Math.tan((deg * Math.PI) / 180);
      const fight = zFights(scene(plate(red, 0, 0.16, 0, 0.36, 0, 0), plate(blue, 0.06, 0.1, 0.32, 0.36, 0.001 - 0.34 * s, s)));
      expect(fight, `${deg}°`).toHaveLength(1);
      expect(fight[0]).toMatch(/: 0\.00160 radii²$/);
    }
    // A 0.3 plate 1 mm proud at its centre of a 0.6 face, tilted 0.2°: 0.476–1.524 mm off it.
    const s = Math.tan((0.2 * Math.PI) / 180);
    const big = zFights(scene(plate(red, 0, 0.6, 0, 0.6, 0, 0), plate(blue, 0.15, 0.45, 0.15, 0.45, 0.001 - 0.3 * s, s)));
    expect(big).toHaveLength(1);
    expect(big[0]).toMatch(/: 0\.09000 radii²$/);
  });

  it('faces of one material are seen where one is smooth-shaded, listed first or second, bent 30° or 1° but not 0.05°', () => {
    // In one plane, overlapping by half, one square's vertex normals bent off its face (towards -y along its lower
    // edge, +y along its upper), as on the flats of a smooth-shaded hexagonal tube (30°): the gyro core's shoulder
    // axle, whose top and bottom flats lay 1.96 mm off the spike pauldron's frame block's top and bottom. There the
    // smooth face came first, as the core's meshes are traversed before the shoulder's. A face counts as smooth
    // where a vertex normal is more than about 0.08° off it.
    const smooth = (deg: number) => {
      const m = square(red, 0.5, 0, 0);
      const [sin, cos] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
      const bent = [0, 0, 1, 0, 1, 1].flatMap((up) => [0, up ? sin : -sin, cos]);
      m.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(bent), 3));
      return m;
    };
    for (const deg of [30, 1]) {
      expect(zFights(scene(square(red, 0, 0, 0), smooth(deg))), `${deg}°, flat first`).toHaveLength(1);
      expect(zFights(scene(smooth(deg), square(red, 0, 0, 0))), `${deg}°, smooth first`).toHaveLength(1);
    }
    expect(zFights(scene(square(red, 0, 0, 0), smooth(0.05))), '0.05°: flat').toEqual([]);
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

  // All 160 builds run in one test: 2.3–2.6 s alone on a 4-core 2.3 GHz Xeon, and up to 7.3 s with 8 busy loops
  // added. 30 s leaves a slow CI runner more room than the project's 20 s default (vite.config.ts).
  it('no build has a z-fighting patch', { timeout: 30_000 }, () => {
    const found = builds().flatMap(({ label, loadout }) => zFights(assembleBot(loadout, DEFAULT_PRESET.paint).root).map((z) => `${label}: ${z}`));
    expect(found).toEqual([]);
  });
});

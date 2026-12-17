import { Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { PART_SHAPES, type ShapeSpec } from '../src/data/partShapes';
import { PRESETS } from '../src/data/presets';
import { assembleBot } from '../src/render/assembly/assembler';
import { shapeGeometry } from '../src/render/assembly/shapeKit';

/*
 * Round shapes shade round (shapeKit's creased, angle-weighted normals), measured on shapeKit's own output
 * for every round shape in the recipes, in the shape's own frame: a tube's or barrel's side normals point
 * straight out from its axis, with no lean round it; a ring's lie in the plane through its axis; a ball's
 * point out from its centre. Faces too far apart to smooth (3- and 4-sided tubes, caps, ring diamonds)
 * keep their flat face normals.
 */
const MAX_DEG = 1;
const DEG = Math.PI / 180;

const ROUND = Object.entries(PART_SHAPES).flatMap(([id, part]) =>
  part.shapes.map((s, i) => ({ label: `${id} #${i} ${s.k}`, s })).filter(({ s }) => s.k === 'tube' || s.k === 'barrels' || s.k === 'ring' || s.k === 'ball'),
);

interface Corner {
  p: Vector3;
  n: Vector3;
  /** Its triangle's face normal. */
  face: Vector3;
}

function corners(g: BufferGeometry): Corner[] {
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const out: Corner[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const v = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, i + k));
    const face = new Vector3().crossVectors(new Vector3().subVectors(v[2], v[1]), new Vector3().subVectors(v[0], v[1])).normalize();
    for (let k = 0; k < 3; k++) out.push({ p: v[k], n: new Vector3().fromBufferAttribute(nrm, i + k), face });
  }
  return out;
}

/** Degrees between two directions in the xz-plane (null when either is too short to have one). */
function xzAngle(a: Vector3, b: Vector3): number | null {
  const la = Math.hypot(a.x, a.z);
  const lb = Math.hypot(b.x, b.z);
  if (la < 1e-4 || lb < 1e-4) return null;
  return Math.acos(Math.min(1, (a.x * b.x + a.z * b.z) / (la * lb))) / DEG;
}

/** A side's corners: the faces of an n-sided tube are 360/n° apart, and only those under 75° are smoothed. */
const smoothSides = (s: ShapeSpec) => 360 / (s.k === 'barrels' ? 6 : (s.n ?? 8)) < 75;

describe('round shapes shade round', () => {
  it('covers the round shapes, among them 5- to 12-sided tubes that used to lean', () => {
    expect(ROUND.length).toBeGreaterThan(60);
    expect(ROUND.filter(({ s }) => s.k === 'tube' && smoothSides(s)).length).toBeGreaterThan(40);
  });

  it.each(ROUND)('$label', ({ s }) => {
    const cs = corners(shapeGeometry(s));
    let worst = 0;
    for (const c of cs) {
      expect(Math.abs(c.n.length() - 1), 'unit normal').toBeLessThan(1e-5);
      // Smoothing only ever bends a normal within the crease angle of its own face.
      expect(c.n.dot(c.face), 'within the crease').toBeGreaterThan(Math.cos(75 * DEG) - 1e-6);
      if (s.k === 'tube' || s.k === 'barrels') {
        // Barrels: each barrel's own axis, at the nearest of the circle's centres.
        const n = s.k === 'barrels' ? (s.n ?? 6) : 1;
        let axis = new Vector3();
        if (s.k === 'barrels') {
          let best = Infinity;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const ax = new Vector3(Math.cos(a) * s.s[2], 0, Math.sin(a) * s.s[2]);
            const d = Math.hypot(c.p.x - ax.x, c.p.z - ax.z);
            if (d < best) [best, axis] = [d, ax];
          }
        }
        const out = new Vector3(c.p.x - axis.x, 0, c.p.z - axis.z);
        const cap = Math.hypot(c.face.x, c.face.z) < 1e-6;
        if (cap) continue; // A cap corner: checked flat below unless it is smoothed into a steep side.
        if (!smoothSides(s)) {
          expect(c.n.angleTo(c.face) / DEG, 'a flat side keeps its face normal').toBeLessThan(1e-3);
          continue;
        }
        const a = xzAngle(c.n, out);
        if (a !== null) worst = Math.max(worst, a);
      } else if (s.k === 'ring') {
        // The plane through the ring's axis (local Z) and the corner: the normal has no part along the ring.
        const along = new Vector3(-c.p.y, c.p.x, 0).normalize();
        worst = Math.max(worst, Math.abs(Math.asin(Math.min(1, Math.abs(c.n.dot(along))))) / DEG);
      } else {
        worst = Math.max(worst, c.n.angleTo(c.p) / DEG);
      }
    }
    expect(worst).toBeLessThan(MAX_DEG);
  });

  it("keeps a straight tube's caps flat and its rims creased", () => {
    const cs = corners(shapeGeometry({ k: 'tube', s: [0.1, 0.3, 0], p: [0, 0, 0], f: 'frame', n: 8 }));
    for (const c of cs) {
      if (Math.hypot(c.face.x, c.face.z) < 1e-6) expect(c.n.angleTo(c.face), 'cap corner').toBeLessThan(1e-4);
      else expect(Math.abs(c.n.y), 'side corner').toBeLessThan(1e-4);
    }
  });

  it('gives every bot unit, finite normals', () => {
    for (const p of PRESETS) {
      assembleBot(p.loadout, p.paint).root.traverse((o) => {
        const g = (o as { geometry?: BufferGeometry }).geometry;
        const n = g?.getAttribute('normal');
        if (!n) return;
        for (let i = 0; i < n.count; i++) {
          const l = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
          if (!(Math.abs(l - 1) < 1e-3)) expect.fail(`${p.id} ${o.name}: normal ${i} has length ${l}`);
        }
      });
    }
  });
});

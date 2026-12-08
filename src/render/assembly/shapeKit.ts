import { BufferGeometry, CylinderGeometry, Euler, IcosahedronGeometry, Matrix4, Quaternion, TorusGeometry, Vector3 } from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShapeSpec, V3 } from '../../data/partShapes';
import { chamferBox } from '../materials';

/**
 * Low-poly builders for the part recipes (data/partShapes.ts). Every shape comes out non-indexed with
 * only `position` and `normal` (bots use no textures), so any set of shapes merges into one geometry per
 * finish. Blocks, wedges and slats keep flat normals, so every facet has its own specular streak like
 * the chamfered blocks: the stylized, machined look of the visual direction. Round shapes (tubes, rings,
 * balls, barrels) get creased normals instead: their sides shade smooth while caps and the rings'
 * diamond edges stay crisp, so they read as round at the same triangle count.
 *
 * Intermediate pieces are never rendered, so they hold no GPU buffers: they are left to the garbage
 * collector rather than dispose()d (only what a BotView shows is its to free).
 */
const DEG = Math.PI / 180;
/**
 * Faces meeting at less than this share a smoothed normal: the sides of a 5-sided or finer tube (72° or
 * less apart) and an icosahedron's facets (about 42°), but not the 90° edges of caps and ring diamonds.
 */
const CREASE = 75 * DEG;

/**
 * Keeps only position and normal, non-indexed (a copy when `g` is indexed): flat-shaded, or with `smooth`
 * creased normals (see CREASE).
 */
function normalize(g: BufferGeometry, smooth = false): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) if (name !== 'position') out.deleteAttribute(name);
  if (smooth) return toCreasedNormals(out, CREASE);
  out.computeVertexNormals();
  return out;
}

/** Convex hull of `pts` (a wedge or a slat). */
function hull(pts: Vector3[]): BufferGeometry {
  return new ConvexGeometry(pts);
}

/** Box [w, h, d] whose front (-Z) face is scaled by [tx, ty]: noses, fins, blades, jaws. */
function wedgeHull(w: number, h: number, d: number, tx: number, ty: number): BufferGeometry {
  const pts: Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      pts.push(new Vector3((sx * w) / 2, (sy * h) / 2, d / 2));
      // A zero-width tip would collapse the hull: keep a sliver.
      pts.push(new Vector3((sx * w * Math.max(tx, 0.02)) / 2, (sy * h * Math.max(ty, 0.02)) / 2, -d / 2));
    }
  }
  return hull(pts);
}

/** A thruster's glowing throat: a short flared disc just inside a port, axis +Y (the exhaust direction). */
export function throatGeometry(radius: number): BufferGeometry {
  const g = normalize(new CylinderGeometry(radius, radius * 0.8, 0.04, 8, 1, false));
  return g.translate(0, -0.02, 0);
}

/** Merges already-normalized pieces into one geometry. */
function mergeOwned(parts: BufferGeometry[]): BufferGeometry {
  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('shapeKit: pieces do not merge');
  return merged;
}

/** The geometry of one recipe shape, centred on its own origin (position and rotation not applied). */
export function shapeGeometry(s: ShapeSpec): BufferGeometry {
  const [a, b, c] = s.s;
  const tScalar = typeof s.t === 'number' ? s.t : 1;
  switch (s.k) {
    case 'block':
      return normalize(chamferBox(a, b, c, Math.min(0.06, 0.16 * Math.min(a, b, c))));
    case 'wedge': {
      const [tx, ty] = Array.isArray(s.t) ? s.t : [tScalar, tScalar];
      return normalize(wedgeHull(a, b, c, tx, ty));
    }
    case 'tube':
      return normalize(new CylinderGeometry(a * tScalar, a, b, s.n ?? 8, 1, false), true);
    case 'ring':
      return normalize(new TorusGeometry(a, b, 4, s.n ?? 12), true);
    case 'ball':
      return normalize(new IcosahedronGeometry(a, s.n ?? 0), true);
    case 'barrels': {
      const n = s.n ?? 6;
      const parts: BufferGeometry[] = [];
      for (let i = 0; i < n; i++) {
        const g = normalize(new CylinderGeometry(a, a, b, 6, 1, false), true);
        const ang = (i / n) * Math.PI * 2;
        g.translate(Math.cos(ang) * c, 0, Math.sin(ang) * c);
        parts.push(g);
      }
      return mergeOwned(parts);
    }
    case 'slats': {
      // n tilted vanes stacked over the height: vents, gills, louvres.
      const n = s.n ?? 3;
      const pitch = b / n;
      const t = pitch * 0.45;
      const parts: BufferGeometry[] = [];
      for (let i = 0; i < n; i++) {
        const y = -b / 2 + pitch * (i + 0.5);
        const pts: Vector3[] = [];
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            // Front edge lower than the back: rain-guard louvres.
            const dy = sz * pitch * 0.18;
            pts.push(new Vector3((sx * a) / 2, y + dy - t / 2, (sz * c) / 2), new Vector3((sx * a) / 2, y + dy + t / 2, (sz * c) / 2));
          }
        }
        parts.push(normalize(hull(pts)));
      }
      return mergeOwned(parts);
    }
  }
}

const euler = new Euler();
const quat = new Quaternion();
const pos = new Vector3();
const ONE = new Vector3(1, 1, 1);

/** The placement of a shape in its part: translate to `p`, rotate by `r` (Euler XYZ, degrees). */
export function placement(p: V3, r: V3 | undefined, out = new Matrix4()): Matrix4 {
  euler.set((r?.[0] ?? 0) * DEG, (r?.[1] ?? 0) * DEG, (r?.[2] ?? 0) * DEG, 'XYZ');
  return out.compose(pos.set(p[0], p[1], p[2]), quat.setFromEuler(euler), ONE);
}

const MIRROR_X = new Matrix4().makeScale(-1, 1, 1);

/**
 * Bakes a placement into `g` (in place). With `mirror`, the result is also reflected across x = 0 and its
 * triangle winding reversed, so the mirrored copy still faces outward.
 */
export function bake(g: BufferGeometry, m: Matrix4, mirror = false): BufferGeometry {
  g.applyMatrix4(m);
  if (!mirror) return g;
  g.applyMatrix4(MIRROR_X);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i += 3) {
    for (const attr of [p, n]) {
      const x = attr.getX(i + 1);
      const y = attr.getY(i + 1);
      const z = attr.getZ(i + 1);
      attr.setXYZ(i + 1, attr.getX(i + 2), attr.getY(i + 2), attr.getZ(i + 2));
      attr.setXYZ(i + 2, x, y, z);
    }
  }
  p.needsUpdate = true;
  n.needsUpdate = true;
  return g;
}

/** Merges baked shapes into one geometry. */
export function mergeShapes(parts: BufferGeometry[]): BufferGeometry {
  return mergeOwned(parts);
}

/** Triangle count of a non-indexed geometry. */
export function triangles(g: BufferGeometry): number {
  return g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
}

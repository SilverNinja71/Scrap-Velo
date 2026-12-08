/**
 * Exact distance between the convex hulls of two point sets (GJK). Points are packed xyz triples. The
 * simplex step tries every subset of the current simplex (at most 15) and keeps the closest point whose
 * barycentric weights are all non-negative, which is slow but cannot pick a wrong face.
 */
export type Points = Float64Array;

type V = [number, number, number];

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function support(p: Points, d: V): V {
  let best = -Infinity;
  let at = 0;
  for (let i = 0; i < p.length; i += 3) {
    const s = p[i] * d[0] + p[i + 1] * d[1] + p[i + 2] * d[2];
    if (s > best) {
      best = s;
      at = i;
    }
  }
  return [p[at], p[at + 1], p[at + 2]];
}

/** Solves the k×k system `g x = r` (k ≤ 3) by Gaussian elimination; null when singular. */
function solve(g: number[][], r: number[]): number[] | null {
  const k = r.length;
  const m = g.map((row, i) => [...row, r[i]]);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let i = c + 1; i < k; i++) if (Math.abs(m[i][c]) > Math.abs(m[piv][c])) piv = i;
    if (Math.abs(m[piv][c]) < 1e-14) return null;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let i = 0; i < k; i++) {
      if (i === c) continue;
      const f = m[i][c] / m[c][c];
      for (let j = c; j <= k; j++) m[i][j] -= f * m[c][j];
    }
  }
  return m.map((row, i) => row[k] / row[i]);
}

/** The point of the hull of `w` closest to the origin, and the smallest subset of `w` that spans it. */
function closest(w: V[]): { v: V; keep: V[] } {
  let best: { v: V; keep: V[]; d: number } | null = null;
  for (let mask = 1; mask < 1 << w.length; mask++) {
    const s = w.filter((_, i) => mask & (1 << i));
    const s0 = s[0];
    const e = s.slice(1).map((p): V => [p[0] - s0[0], p[1] - s0[1], p[2] - s0[2]]);
    let v: V = [s0[0], s0[1], s0[2]];
    if (e.length) {
      const mu = solve(
        e.map((a) => e.map((b) => dot(a, b))),
        e.map((a) => -dot(a, s0)),
      );
      if (!mu) continue;
      const l0 = 1 - mu.reduce((x, y) => x + y, 0);
      if (l0 < -1e-12 || mu.some((x) => x < -1e-12)) continue;
      for (let j = 0; j < e.length; j++) for (let c = 0; c < 3; c++) v[c] += mu[j] * e[j][c];
    }
    const d = dot(v, v);
    if (!best || d < best.d - 1e-18 || (Math.abs(d - best.d) <= 1e-18 && s.length < best.keep.length)) best = { v, keep: s, d };
  }
  return best!;
}

/** Distance between the convex hulls of `a` and `b` (0 when they overlap). */
export function hullDistance(a: Points, b: Points): number {
  let v: V = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  let w: V[] = [];
  for (let iter = 0; iter < 64; iter++) {
    const vv = dot(v, v);
    if (vv < 1e-20) return 0;
    const pa = support(a, [-v[0], -v[1], -v[2]]);
    const pb = support(b, v);
    const p: V = [pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]];
    // No point of the difference is closer along v than v itself: v is the closest point.
    if (vv - dot(v, p) <= 1e-12 * Math.max(vv, 1e-6)) return Math.sqrt(vv);
    if (w.some((q) => q[0] === p[0] && q[1] === p[1] && q[2] === p[2])) return Math.sqrt(vv);
    w.push(p);
    ({ v, keep: w } = closest(w));
    if (w.length === 4) return 0; // the origin is inside the tetrahedron
  }
  return Math.sqrt(dot(v, v));
}

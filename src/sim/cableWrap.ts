import { Vector3 } from 'three';
import type { Arena } from './arena';
import { cableEndVel, profileOf, type Bot, type CablePivot, type CablePivotKind, type GrappleState } from './bot';
import { rayEnterShape, surfaceNormal, type Shape } from './collision';
import { DT, NO_BOT } from './constants';
import type { World } from './world';

/**
 * Grapple cable wrapping (Work split 1.1): a latched cable bends round arena geometry instead of passing
 * through it, and the rope length is conserved over the bent path.
 *
 * The cable is an ordered stack of pivots, anchor end first (GrappleState.pivots):
 *  - POINT on a box edge (it slides along the edge) or, rarely, on a face or a cylinder cap;
 *  - ARC on a vertical cylinder side: an analytic winding with continuous angles and helix heights;
 *  - RIM on a cylinder cap edge (it slides round the rim).
 * With no pivots the straight-cable code in grapple.ts runs untouched; with pivots grapple.ts hands the
 * constraint and the winch to solveWrapped / reelWrapped here: an XPBD "pulley",
 * C = dA + dB + fixedLength - length, mass-weighted at the free end(s).
 *
 * Every tick (World.step, after the hook flights, before any projection), updateCableWrap:
 *  1. re-solves the pivots from their neighbours, anchor end first (arcs re-tangent, edges and rims
 *     slide), keeping a move only if both neighbouring stretches stay clear;
 *  2. unwraps pivots the cable has lifted off (with hysteresis), owner end first; when the neighbours
 *     cannot see each other the pivot is replaced by whatever the straightening cable meets (resweep);
 *  3. wraps the free stretch(es): a sub-stepped bisection sweep from where the stretch was last verified
 *     clear (clearA / clearB) to where it is now, then the closest hit;
 *  4. re-solves the end arcs against the current ends and caches fixedLength;
 *  5. wound out (the free cable next to the bot too short): a fast static cable round a pillar or square
 *     post flings (tangential exit, speed kept, a normal slingshot release); anything else clutches
 *     (pays out to hold the free length). Bot-to-bot cables never fling.
 *
 * Deterministic and allocation-free per tick: module scratch only, fixed iteration orders (bots and
 * colliders by index, refresh from the anchor end, unwrap and drops from the owner end). Pivots are
 * created only on wrap events, by one factory (newPivot). Not handled: ropes round bots or round other
 * ropes, moving geometry, the rope while the hook flies (swept once at latch), friction, more than
 * MAX_PIVOTS bends (a plain release), geometry thinner than about 0.25 m hit at more than about 45 m/s.
 */

// ------------------------------------------------------------------------------------------- constants

/** Distance pivots sit off the surface (m). */
export const WRAP_EPS = 0.04;
/** A surface latch is lifted this far off its face for the wrap queries (anchorQ, m). */
const ANCHOR_LIFT = 0.03;
/** POINT / RIM unwrap hysteresis on (u + v)·n, about 1.1° of reverse bend. */
const LIFT_TOL = 0.02;
/** ARC unwrap hysteresis on the wound angle (rad). */
const ARC_LIFT = 0.01;
/** Sweep bisection steps. */
const BISECT_ITERS = 14;
/** Largest end travel per sub-sweep (m): anything a fast cable can touch must be at least this thick. */
const MAX_SWEEP_STEP = 0.25;
const MAX_SUBSTEPS = 4;
const MAX_WRAPS_PER_TICK = 4;
/** More bends than this is a plain release (WRAP_DROP). */
export const MAX_PIVOTS = 16;
/** A box contact this close to two faces counts as an edge (m). */
const EDGE_SNAP = 0.05;
/** A cylinder contact this close to a cap counts as a rim (m). */
const RIM_TOL = 0.05;
/** Largest rim slide per tick (rad). */
const RIM_STEP = 0.35;
/** Golden-section iterations of the rim slide. */
const RIM_ITERS = 14;
/** Straight-exit clearance a fling needs past the pillar (m). */
const FLING_CLEAR = 0.05;
/** A box is a post (it flings like a cylinder) when max(hx, hz) <= POST_ASPECT · min(hx, hz). */
const POST_ASPECT = 1.5;
/** Same taut tolerance as the straight cable (grapple.ts solveTether). */
const TAUT_TOLERANCE = 1e-3;
const INV_SQRT2 = Math.SQRT1_2;
const GOLD = (Math.sqrt(5) - 1) / 2;
const TWO_PI = 2 * Math.PI;

/** What updateCableWrap / wrapOnLatch ask World.step to do with the cable. */
export const WRAP_OK = 0;
/** Wound out at speed round a pillar or post: release with the slingshot (grappleRelease.fling). */
export const WRAP_FLING = 1;
/** Too many bends, or a clutch past the winch's reach: plain release (no slingshot). */
export const WRAP_DROP = 2;
export type WrapOutcome = typeof WRAP_OK | typeof WRAP_FLING | typeof WRAP_DROP;

/**
 * Debug counters (the tuning panel, tests). Never read by the simulation, so they cannot affect
 * determinism. `queries` counts straight-segment tests against the arena.
 */
export const cableWrapStats = {
  queries: 0,
  wraps: 0,
  unwraps: 0,
  resweeps: 0,
  stuckLift: 0,
  slideReverts: 0,
  clutch: 0,
  flings: 0,
  flingBlocked: 0,
  overflows: 0,
};

export function resetCableWrapStats(): void {
  for (const k of Object.keys(cableWrapStats) as (keyof typeof cableWrapStats)[]) cableWrapStats[k] = 0;
}

// --------------------------------------------------------------------------------------------- helpers

/** Same formula as grapple.ts grappleRange (this module does not import grapple.ts). */
function rangeOf(w: World, bot: Bot): number {
  return w.tuning.grapple.range * profileOf(bot).tetherRangeMult;
}

function shapeOf(w: World, p: CablePivot): Shape {
  return w.arena.colliders[p.collider].shape;
}

function rivalOf(w: World, gs: GrappleState): Bot | null {
  return gs.targetBot !== NO_BOT ? w.bots[gs.targetBot] : null;
}

const wrapPi = (a: number) => a - TWO_PI * Math.round(a / TWO_PI);
const pick = (i: number, a: number, b: number, c: number) => (i === 0 ? a : i === 1 ? b : c);

// -------------------------------------------------------------------------------------- pivot storage

/** The pivot factory: every field set, in the fixed key order of CablePivot. */
function newPivot(kind: CablePivotKind, collider: number): CablePivot {
  return {
    kind,
    collider,
    a: new Vector3(),
    b: new Vector3(),
    normal: new Vector3(),
    axis: new Vector3(),
    lo: 0,
    hi: 0,
    sigma: 1,
    phiIn: 0,
    phiOut: 0,
  };
}

function insertPivot(pv: CablePivot[], i: number, p: CablePivot): void {
  pv.push(p);
  for (let j = pv.length - 1; j > i; j--) pv[j] = pv[j - 1];
  pv[i] = p;
}

function removePivot(pv: CablePivot[], i: number): void {
  for (let j = i; j < pv.length - 1; j++) pv[j] = pv[j + 1];
  pv.length--;
}

/** Straightens the cable's bookkeeping (no pivots). Called wherever a cable ends or is re-fired. */
export function clearWrap(gs: GrappleState): void {
  gs.pivots.length = 0;
  gs.fixedLength = 0;
}

function emitWrap(w: World, bot: Bot, p: CablePivot, wrapped: boolean): void {
  w.emit({ type: 'cableWrap', bot: bot.id, collider: p.collider, point: p.a.clone(), wrapped });
  if (wrapped) cableWrapStats.wraps++;
  else cableWrapStats.unwraps++;
}

/** Collider the stretch next to pivot i on its anchor side may graze without counting (an arc's own pillar). */
function ignX(pv: CablePivot[], i: number): number {
  return i > 0 && pv[i - 1].kind === 1 ? pv[i - 1].collider : -1;
}

// ------------------------------------------------------------------------------------ segment queries

let dirX = 0;
let dirY = 0;
let dirZ = 0;

/** Length of p->q; when it is not degenerate, its unit direction goes to dirX/dirY/dirZ. */
function segDir(p: Vector3, q: Vector3): number {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const dz = q.z - p.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len >= 1e-6) {
    dirX = dx / len;
    dirY = dy / len;
    dirZ = dz / len;
  }
  return len;
}

/** Does the straight stretch p->q enter any unbroken collider other than `ignore`? */
function segmentBlocked(w: World, p: Vector3, q: Vector3, ignore: number): boolean {
  const len = segDir(p, q);
  if (len < 1e-6) return false;
  cableWrapStats.queries++;
  const cs = w.arena.colliders;
  const broken = w.broken;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (broken[c.id] || c.id === ignore) continue;
    if (rayEnterShape(c.shape, p.x, p.y, p.z, dirX, dirY, dirZ, len) >= 0) return true;
  }
  return false;
}

/** First collider (not `ignore`) entered on p->q, its entry point in outPoint; -1 when clear. Ties as castRay. */
function closestHit(w: World, p: Vector3, q: Vector3, ignore: number, outPoint: Vector3): number {
  const len = segDir(p, q);
  if (len < 1e-6) return -1;
  cableWrapStats.queries++;
  const cs = w.arena.colliders;
  const broken = w.broken;
  let best = len;
  let id = -1;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (broken[c.id] || c.id === ignore) continue;
    const t = rayEnterShape(c.shape, p.x, p.y, p.z, dirX, dirY, dirZ, best);
    if (t >= 0 && t <= best) {
      best = t;
      id = c.id;
    }
  }
  if (id >= 0) outPoint.set(p.x + dirX * best, p.y + dirY * best, p.z + dirZ * best);
  return id;
}

/** Sweep result (module scratch: valid until the next sweep). */
interface Contact {
  /** Last clear and first blocked sweep parameter. */
  lo: number;
  hi: number;
  collider: number;
  /** Where the stretch first touches the collider. */
  point: Vector3;
  /** The stretch's ends at `hi`. */
  P: Vector3;
  Q: Vector3;
}
const contact: Contact = { lo: 0, hi: 0, collider: -1, point: new Vector3(), P: new Vector3(), Q: new Vector3() };
const sP = new Vector3();
const sQ = new Vector3();

/**
 * First contact of the stretch family P(s)->Q(s), P and Q moving linearly from P0/Q0 to P1/Q1 over
 * s in [0, 1]; the stretch at s = 0 must be clear. Sub-stepped so no end travels more than
 * MAX_SWEEP_STEP per test, then bisected. Null when the whole family is clear.
 */
function sweep(w: World, P0: Vector3, P1: Vector3, Q0: Vector3, Q1: Vector3, ignore: number): Contact | null {
  const travel = Math.max(P0.distanceTo(P1), Q0.distanceTo(Q1));
  const n = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(travel / MAX_SWEEP_STEP)));
  let sPrev = 0;
  for (let i = 1; i <= n; i++) {
    const s = i / n;
    sP.lerpVectors(P0, P1, s);
    sQ.lerpVectors(Q0, Q1, s);
    if (!segmentBlocked(w, sP, sQ, ignore)) {
      sPrev = s;
      continue;
    }
    let lo = sPrev;
    let hi = s;
    for (let k = 0; k < BISECT_ITERS; k++) {
      const mid = 0.5 * (lo + hi);
      sP.lerpVectors(P0, P1, mid);
      sQ.lerpVectors(Q0, Q1, mid);
      if (segmentBlocked(w, sP, sQ, ignore)) hi = mid;
      else lo = mid;
    }
    sP.lerpVectors(P0, P1, hi);
    sQ.lerpVectors(Q0, Q1, hi);
    const id = closestHit(w, sP, sQ, ignore, contact.point);
    if (id < 0) return null;
    contact.lo = lo;
    contact.hi = hi;
    contact.collider = id;
    contact.P.copy(sP);
    contact.Q.copy(sQ);
    return contact;
  }
  return null;
}

// ----------------------------------------------------------------------------------- pivot geometry

const tmpL = new Vector3();
const tmpN = new Vector3();
const towTmp = new Vector3();

/** Box-local direction to world (the inverse of collision.ts toLocal's rotation). */
function boxDirToWorld(s: Shape, lx: number, ly: number, lz: number, out: Vector3): Vector3 {
  return out.set(lx * s.cos + lz * s.sin, ly, -lx * s.sin + lz * s.cos);
}

/** True when axis a sorts after axis b by margin (ties by axis index): a stable 3-way argsort. */
function sortsAfter(a: number, b: number, m0: number, m1: number, m2: number): boolean {
  const ma = pick(a, m0, m1, m2);
  const mb = pick(b, m0, m1, m2);
  return ma > mb || (ma === mb && a > b);
}

/**
 * Builds the pivot for a sweep contact (called only on wrap events). `tow` is the cable's direction at
 * the contact, from the anchor side towards the owner.
 */
function makePivot(w: World, c: Contact, tow: Vector3): CablePivot {
  const col = w.arena.colliders[c.collider];
  const s = col.shape;
  const H = c.point;
  const p = newPivot(0, col.id);
  if (s.kind === 'box') {
    const px = H.x - s.center.x;
    const py = H.y - s.center.y;
    const pz = H.z - s.center.z;
    const l0 = px * s.cos - pz * s.sin;
    const l1 = py;
    const l2 = px * s.sin + pz * s.cos;
    const h0 = s.half.x;
    const h1 = s.half.y;
    const h2 = s.half.z;
    const m0 = h0 - Math.abs(l0);
    const m1 = h1 - Math.abs(l1);
    const m2 = h2 - Math.abs(l2);
    // i0: the face the contact is closest to; i1: the next one; i2: the edge's axis.
    let i0 = 0;
    let i1 = 1;
    let i2 = 2;
    let t: number;
    if (sortsAfter(i0, i1, m0, m1, m2)) {
      t = i0;
      i0 = i1;
      i1 = t;
    }
    if (sortsAfter(i1, i2, m0, m1, m2)) {
      t = i1;
      i1 = i2;
      i2 = t;
    }
    if (sortsAfter(i0, i1, m0, m1, m2)) {
      t = i0;
      i0 = i1;
      i1 = t;
    }
    const sg0 = pick(i0, l0, l1, l2) < 0 ? -1 : 1;
    if (pick(i1, m0, m1, m2) > EDGE_SNAP) {
      // On a face: a fixed point just off it.
      tmpN.set(0, 0, 0).setComponent(i0, sg0);
      boxDirToWorld(s, tmpN.x, tmpN.y, tmpN.z, p.normal);
      p.a.copy(H).addScaledVector(p.normal, WRAP_EPS);
    } else {
      // On an edge: offset along the 45° normal, sliding along the edge between its corners.
      const sg1 = pick(i1, l0, l1, l2) < 0 ? -1 : 1;
      const hE = pick(i2, h0, h1, h2);
      tmpL.set(0, 0, 0);
      tmpL.setComponent(i0, sg0 * pick(i0, h0, h1, h2) + sg0 * INV_SQRT2 * WRAP_EPS);
      tmpL.setComponent(i1, sg1 * pick(i1, h0, h1, h2) + sg1 * INV_SQRT2 * WRAP_EPS);
      tmpL.setComponent(i2, Math.max(-hE, Math.min(hE, pick(i2, l0, l1, l2))));
      boxDirToWorld(s, tmpL.x, tmpL.y, tmpL.z, p.a).add(s.center);
      tmpN.set(0, 0, 0).setComponent(i0, sg0 * INV_SQRT2).setComponent(i1, sg1 * INV_SQRT2);
      boxDirToWorld(s, tmpN.x, tmpN.y, tmpN.z, p.normal);
      tmpN.set(0, 0, 0).setComponent(i2, 1);
      boxDirToWorld(s, tmpN.x, tmpN.y, tmpN.z, p.axis);
      const c0 = s.center.dot(p.axis);
      p.lo = c0 - hE;
      p.hi = c0 + hE;
    }
    p.b.copy(p.a);
    return p;
  }
  // Vertical cylinder.
  const rx = H.x - s.center.x;
  const ry = H.y - s.center.y;
  const rz = H.z - s.center.z;
  const rho = Math.sqrt(rx * rx + rz * rz);
  const ux = rho > 1e-9 ? rx / rho : 1;
  const uz = rho > 1e-9 ? rz / rho : 0;
  if (Math.abs(ry) < s.halfHeight - RIM_TOL) {
    p.kind = 1;
    // The CCW tangent at the contact is (-uz, ux) in (x, z).
    p.sigma = -uz * tow.x + ux * tow.z >= 0 ? 1 : -1;
    p.phiIn = p.phiOut = Math.atan2(uz, ux);
    const Rw = s.radius + WRAP_EPS;
    p.a.set(s.center.x + ux * Rw, H.y, s.center.z + uz * Rw);
    p.b.copy(p.a);
    return p;
  }
  if (rho > s.radius - RIM_TOL) {
    p.kind = 2;
    p.sigma = ry < 0 ? -1 : 1;
    p.phiIn = p.phiOut = Math.atan2(uz, ux);
    setRim(s, p);
    return p;
  }
  // On a cap, away from its edge (rare): a fixed point just off it.
  p.normal.set(0, ry < 0 ? -1 : 1, 0);
  p.a.copy(H).addScaledVector(p.normal, WRAP_EPS);
  p.b.copy(p.a);
  return p;
}

/** Set by refreshArc: the geodesic left the cylinder's side (the cable wants to climb over a cap). */
let arcSlip = false;

/**
 * ARC: re-solves the entry / exit tangent points from the neighbours X (anchor side) and Y (owner side),
 * with geodesic helix heights. Returns the wound angle (negative: the cable has unwound past the pillar).
 */
function refreshArc(w: World, p: CablePivot, X: Vector3, Y: Vector3): number {
  const s = shapeOf(w, p);
  const Rw = s.radius + WRAP_EPS;
  const ox = s.center.x;
  const oz = s.center.z;
  const xx = X.x - ox;
  const xz = X.z - oz;
  const yx = Y.x - ox;
  const yz = Y.z - oz;
  const rX = Math.max(Rw + 1e-6, Math.sqrt(xx * xx + xz * xz));
  const rY = Math.max(Rw + 1e-6, Math.sqrt(yx * yx + yz * yz));
  const inRaw = Math.atan2(xz, xx) + p.sigma * Math.acos(Rw / rX);
  const outRaw = Math.atan2(yz, yx) - p.sigma * Math.acos(Rw / rY);
  p.phiIn += wrapPi(inRaw - p.phiIn);
  p.phiOut += wrapPi(outRaw - p.phiOut);
  const theta = p.sigma * (p.phiOut - p.phiIn);
  const ta = Math.sqrt(rX * rX - Rw * Rw);
  const tb = Rw * Math.max(0, theta);
  const tc = Math.sqrt(rY * rY - Rw * Rw);
  const len = ta + tb + tc;
  const dy = Y.y - X.y;
  let yIn = X.y + (len > 1e-9 ? (dy * ta) / len : 0);
  let yOut = X.y + (len > 1e-9 ? (dy * (ta + tb)) / len : 0);
  const top = s.center.y + s.halfHeight;
  const bottom = s.center.y - s.halfHeight;
  arcSlip = yIn > top + RIM_TOL || yOut > top + RIM_TOL || yIn < bottom - RIM_TOL || yOut < bottom - RIM_TOL;
  yIn = Math.max(bottom, Math.min(top, yIn));
  yOut = Math.max(bottom, Math.min(top, yOut));
  p.a.set(ox + Math.cos(p.phiIn) * Rw, yIn, oz + Math.sin(p.phiIn) * Rw);
  p.b.set(ox + Math.cos(p.phiOut) * Rw, yOut, oz + Math.sin(p.phiOut) * Rw);
  return theta;
}

/** Cable length wound on an ARC (0 for the other kinds). */
function arcLength(w: World, p: CablePivot): number {
  if (p.kind !== 1) return 0;
  const horiz = (shapeOf(w, p).radius + WRAP_EPS) * Math.max(0, p.sigma * (p.phiOut - p.phiIn));
  const dy = p.b.y - p.a.y;
  return Math.sqrt(horiz * horiz + dy * dy);
}

/** RIM geometry from its angle: WRAP_EPS off the cap edge along the 45° normal. */
function setRim(s: Shape, p: CablePivot): void {
  const e = WRAP_EPS * INV_SQRT2;
  const c = Math.cos(p.phiIn);
  const sn = Math.sin(p.phiIn);
  p.a.set(s.center.x + c * (s.radius + e), s.center.y + p.sigma * (s.halfHeight + e), s.center.z + sn * (s.radius + e));
  p.b.copy(p.a);
  p.normal.set(c * INV_SQRT2, p.sigma * INV_SQRT2, sn * INV_SQRT2);
}

/** |X - P| + |P - Y| for the rim point P at angle phi (placed as setRim places it). */
function rimCost(s: Shape, sigma: number, phi: number, X: Vector3, Y: Vector3): number {
  const e = WRAP_EPS * INV_SQRT2;
  const px = s.center.x + Math.cos(phi) * (s.radius + e);
  const py = s.center.y + sigma * (s.halfHeight + e);
  const pz = s.center.z + Math.sin(phi) * (s.radius + e);
  const ax = X.x - px;
  const ay = X.y - py;
  const az = X.z - pz;
  const bx = Y.x - px;
  const by = Y.y - py;
  const bz = Y.z - pz;
  return Math.sqrt(ax * ax + ay * ay + az * az) + Math.sqrt(bx * bx + by * by + bz * bz);
}

/** RIM: slides round the cap edge to the angle that shortens the cable most (bounded golden section). */
function slideRim(w: World, p: CablePivot, X: Vector3, Y: Vector3): void {
  const s = shapeOf(w, p);
  let lo = p.phiIn - RIM_STEP;
  let hi = p.phiIn + RIM_STEP;
  let x1 = hi - GOLD * (hi - lo);
  let x2 = lo + GOLD * (hi - lo);
  let f1 = rimCost(s, p.sigma, x1, X, Y);
  let f2 = rimCost(s, p.sigma, x2, X, Y);
  for (let k = 0; k < RIM_ITERS; k++) {
    if (f1 <= f2) {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - GOLD * (hi - lo);
      f1 = rimCost(s, p.sigma, x1, X, Y);
    } else {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + GOLD * (hi - lo);
      f2 = rimCost(s, p.sigma, x2, X, Y);
    }
  }
  const phi = 0.5 * (lo + hi);
  if (rimCost(s, p.sigma, phi, X, Y) < rimCost(s, p.sigma, p.phiIn, X, Y)) {
    p.phiIn = p.phiOut = phi;
    setRim(s, p);
  }
}

/** POINT / RIM: has the cable lifted off (bent the other way, or slid off an end of its edge)? */
function pointLiftsOff(p: CablePivot, X: Vector3, Y: Vector3): boolean {
  const ux = X.x - p.a.x;
  const uy = X.y - p.a.y;
  const uz = X.z - p.a.z;
  const vx = Y.x - p.a.x;
  const vy = Y.y - p.a.y;
  const vz = Y.z - p.a.z;
  const a = Math.sqrt(ux * ux + uy * uy + uz * uz);
  const b = Math.sqrt(vx * vx + vy * vy + vz * vz);
  if (a < 1e-4 || b < 1e-4) return true;
  const sx = ux / a + vx / b;
  const sy = uy / a + vy / b;
  const sz = uz / a + vz / b;
  if (sx * p.normal.x + sy * p.normal.y + sz * p.normal.z > LIFT_TOL) return true;
  if (p.hi > p.lo) {
    const t = p.a.dot(p.axis);
    const sa = sx * p.axis.x + sy * p.axis.y + sz * p.axis.z;
    if (t >= p.hi - 1e-6 && sa > LIFT_TOL) return true;
    if (t <= p.lo + 1e-6 && sa < -LIFT_TOL) return true;
  }
  return false;
}

/** POINT on an edge: slides to where the shortest X -> edge -> Y path crosses it (unfolding). */
function slideEdge(p: CablePivot, X: Vector3, Y: Vector3): void {
  if (!(p.hi > p.lo)) return;
  const ax = p.axis;
  let dx = X.x - p.a.x;
  let dy = X.y - p.a.y;
  let dz = X.z - p.a.z;
  const tx = dx * ax.x + dy * ax.y + dz * ax.z;
  const rx = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - tx * tx));
  dx = Y.x - p.a.x;
  dy = Y.y - p.a.y;
  dz = Y.z - p.a.z;
  const ty = dx * ax.x + dy * ax.y + dz * ax.z;
  const ry = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - ty * ty));
  const den = rx + ry;
  const t = den > 1e-9 ? tx + ((ty - tx) * rx) / den : 0.5 * (tx + ty);
  const cur = p.a.dot(ax);
  const target = Math.max(p.lo, Math.min(p.hi, cur + t));
  p.a.addScaledVector(ax, target - cur);
  p.b.copy(p.a);
}

// ---------------------------------------------------------------------------------- length bookkeeping

/** Cable tied up from the anchor end (staticB: a static anchor; null for a rival) to the owner-side pivot. */
function computeFixed(w: World, gs: GrappleState, staticB: Vector3 | null): number {
  const pv = gs.pivots;
  const k = pv.length;
  let F = 0;
  for (let i = 0; i < k; i++) {
    F += arcLength(w, pv[i]);
    if (i + 1 < k) F += pv[i].b.distanceTo(pv[i + 1].a);
  }
  if (staticB && k) F += staticB.distanceTo(pv[0].a);
  return F;
}

interface WoundInfo {
  /** Least free cable next to the owner. */
  minFree: number;
  /** Wound round a cylinder or a square post: may fling. */
  eligible: boolean;
  R: number;
  cx: number;
  cz: number;
}
const wound: WoundInfo = { minFree: 0, eligible: false, R: 0, cx: 0, cz: 0 };

/**
 * Owner-side free-cable floor and fling eligibility (module scratch, valid until the next call).
 * - An ARC last: eligible. A bot released with its velocity at right angles to the free cable flies a
 *   line whose closest approach to the axis is the free length, so R + bot radius + wrapFlingMargin
 *   leaves the fling room to clear the pillar.
 * - A vertical edge of a square post last, with the cable coming round the same post (the previous
 *   pivot, or with none the anchor, is on it; R is its half-diagonal): a corner wrap takes a whole side
 *   of free cable at once, and the free cable then leaves the corner up to half a side short of the
 *   tangent a cylinder would give, so the post keeps one side more: R + side + bot radius + margin.
 *   That holds from the first corner, so the corner that winds the cable round the post (the second,
 *   which makes it eligible) leaves at least R + bot radius + margin. Without the side a 30 m/s swing
 *   reeled in round the 2.4 m post wrapped a corner with 1.5 m of free cable left, the fling exit was
 *   blocked and the bot ground into the post. A single corner reached from elsewhere (a cable from the
 *   reactor caught on a platform edge) keeps wrapMinFree, as any edge does.
 */
function woundInfo(w: World, gs: GrappleState, bot: Bot): WoundInfo {
  const gt = w.tuning.grapple;
  const pv = gs.pivots;
  const k = pv.length;
  const last = pv[k - 1];
  const s = shapeOf(w, last);
  wound.eligible = false;
  wound.minFree = gt.wrapMinFree;
  if (last.kind === 1) {
    wound.eligible = true;
    wound.R = s.radius;
    wound.cx = s.center.x;
    wound.cz = s.center.z;
    wound.minFree = Math.max(gt.wrapMinFree, wound.R + profileOf(bot).radius + gt.wrapFlingMargin);
  } else if (
    last.kind === 0 &&
    last.hi > last.lo &&
    Math.abs(last.axis.y) > 0.9 &&
    s.kind === 'box' &&
    Math.max(s.half.x, s.half.z) <= POST_ASPECT * Math.min(s.half.x, s.half.z)
  ) {
    const prev = k >= 2 ? pv[k - 2] : null;
    if (prev ? prev.collider === last.collider : gs.targetBot === NO_BOT && gs.collider === last.collider) {
      wound.R = Math.sqrt(s.half.x * s.half.x + s.half.z * s.half.z);
      wound.cx = s.center.x;
      wound.cz = s.center.z;
      const side = 2 * (Math.max(s.half.x, s.half.z) + WRAP_EPS * Math.SQRT1_2);
      wound.minFree = Math.max(gt.wrapMinFree, wound.R + side + profileOf(bot).radius + gt.wrapFlingMargin);
      // Wound round the post: the last two pivots on its vertical edges.
      wound.eligible = prev !== null && prev.kind === 0 && prev.hi > prev.lo && Math.abs(prev.axis.y) > 0.9;
    }
  }
  return wound;
}

/** Rival-side free cable when the rival is pressed against the obstacle (the winch floor). */
function targetContact(w: World, first: CablePivot, rival: Bot): number {
  const r = profileOf(rival).radius;
  if (first.kind !== 1) return r;
  const s = shapeOf(w, first);
  const Rw = s.radius + WRAP_EPS;
  const c = s.radius + r;
  return Math.sqrt(Math.max(0, c * c - Rw * Rw));
}

// ---------------------------------------------------------------------------------------------- fling

/**
 * Free cable the next tick's winding takes up round an owner-end ARC: R·ω·DT, with ω the free
 * stretch's turn rate about its tangent point (0 for a POINT or a frozen bot). The fling goes when that
 * would take the free cable below the floor, so the exit keeps the whole wrapFlingMargin: at the 75 m/s
 * speed cap on a 5 m free cable the arc takes 0.5 m a tick, enough to block a fling that waited.
 */
function arcTakeUp(w: World, bot: Bot, last: CablePivot): number {
  if (last.kind !== 1 || bot.hitstop > 0) return 0;
  const fx = bot.pos.x - last.b.x;
  const fy = bot.pos.y - last.b.y;
  const fz = bot.pos.z - last.b.z;
  const f2 = fx * fx + fy * fy + fz * fz;
  if (f2 < 1e-12) return 0;
  const k = (bot.vel.x * fx + bot.vel.y * fy + bot.vel.z * fz) / f2;
  const px = bot.vel.x - fx * k;
  const py = bot.vel.y - fy * k;
  const pz = bot.vel.z - fz * k;
  return (shapeOf(w, last).radius * Math.sqrt(px * px + py * py + pz * pz) * DT) / Math.sqrt(f2);
}

/**
 * Tetherball fling: turn the velocity tangential to the free cable (speed kept) and check the straight
 * exit clears the pillar. On success the velocity is set and the caller releases with the slingshot.
 * A frozen bot never flings (its velocity is stored, not moving it): it clutches instead.
 */
function tryFling(w: World, bot: Bot, last: CablePivot, wi: WoundInfo): boolean {
  if (bot.hitstop > 0) return false;
  const speed = bot.vel.length();
  if (speed < w.tuning.grapple.releaseBoostMinSpeed) return false;
  let fx = bot.pos.x - last.b.x;
  let fy = bot.pos.y - last.b.y;
  let fz = bot.pos.z - last.b.z;
  const d = Math.sqrt(fx * fx + fy * fy + fz * fz);
  if (d < 1e-6) return false;
  fx /= d;
  fy /= d;
  fz /= d;
  let vx = bot.vel.x;
  let vy = bot.vel.y;
  let vz = bot.vel.z;
  const vr = vx * fx + vy * fy + vz * fz;
  if (vr < 0) {
    vx -= fx * vr;
    vy -= fy * vr;
    vz -= fz * vr;
    const m = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (m < 1e-6) return false;
    const sc = speed / m;
    vx *= sc;
    vy *= sc;
    vz *= sc;
  }
  const dx = bot.pos.x - wi.cx;
  const dz = bot.pos.z - wi.cz;
  const hh = vx * vx + vz * vz;
  if (hh < 1e-6) return false;
  const sStar = Math.max(0, -(dx * vx + dz * vz) / hh);
  const ex = dx + vx * sStar;
  const ez = dz + vz * sStar;
  const clear = Math.sqrt(ex * ex + ez * ez) - wi.R - profileOf(bot).radius;
  if (clear < FLING_CLEAR) {
    cableWrapStats.flingBlocked++;
    return false;
  }
  bot.vel.set(vx, vy, vz);
  cableWrapStats.flings++;
  return true;
}

// ------------------------------------------------------------------------------------------- wrapping

/**
 * Wraps the owner's free stretch: sweeps it from where it was last clear (clearA) to the owner end A,
 * adding a pivot at each contact (anchor-side end: the last pivot, or staticB with no pivots).
 */
function wrapOwner(w: World, bot: Bot, gs: GrappleState, A: Vector3, staticB: Vector3 | null): WrapOutcome {
  const pv = gs.pivots;
  for (let iter = 0; iter < MAX_WRAPS_PER_TICK; iter++) {
    const last = pv.length ? pv[pv.length - 1] : null;
    const fixed = last ? last.b : staticB;
    if (!fixed) return WRAP_OK;
    const ign = last && last.kind === 1 ? last.collider : -1;
    if (segmentBlocked(w, fixed, gs.clearA, ign)) {
      // Cannot sweep from a blocked stretch: resync once the straight stretch is clear again.
      if (!segmentBlocked(w, fixed, A, ign)) gs.clearA.copy(A);
      return WRAP_OK;
    }
    const c = sweep(w, fixed, fixed, gs.clearA, A, ign);
    if (!c) {
      gs.clearA.copy(A);
      return WRAP_OK;
    }
    if (pv.length >= MAX_PIVOTS) return WRAP_DROP;
    const p = makePivot(w, c, towTmp.subVectors(c.Q, c.P));
    insertPivot(pv, pv.length, p);
    emitWrap(w, bot, p, true);
    gs.clearA.lerpVectors(gs.clearA, A, c.lo);
    if (p.kind === 1) refreshArc(w, p, fixed, gs.clearA);
  }
  return WRAP_OK;
}

/** Wraps the rival's free stretch of a bot-to-bot cable (the mirror of wrapOwner, from the first pivot). */
function wrapTarget(w: World, bot: Bot, gs: GrappleState, B: Vector3): WrapOutcome {
  const pv = gs.pivots;
  for (let iter = 0; iter < MAX_WRAPS_PER_TICK; iter++) {
    const first = pv[0];
    const fixed = first.a;
    const ign = first.kind === 1 ? first.collider : -1;
    if (segmentBlocked(w, fixed, gs.clearB, ign)) {
      if (!segmentBlocked(w, fixed, B, ign)) gs.clearB.copy(B);
      return WRAP_OK;
    }
    const c = sweep(w, fixed, fixed, gs.clearB, B, ign);
    if (!c) {
      gs.clearB.copy(B);
      return WRAP_OK;
    }
    if (pv.length >= MAX_PIVOTS) return WRAP_DROP;
    const p = makePivot(w, c, towTmp.subVectors(c.P, c.Q));
    insertPivot(pv, 0, p);
    emitWrap(w, bot, p, true);
    gs.clearB.lerpVectors(gs.clearB, B, c.lo);
    if (p.kind === 1) refreshArc(w, p, gs.clearB, fixed);
  }
  return WRAP_OK;
}

/** A straight bot-to-bot cable with both ends moving: one bilinear sweep, then each free stretch. */
function wrapBoth(w: World, bot: Bot, gs: GrappleState, A: Vector3, B: Vector3): WrapOutcome {
  if (segmentBlocked(w, gs.clearB, gs.clearA, -1)) {
    if (!segmentBlocked(w, B, A, -1)) {
      gs.clearA.copy(A);
      gs.clearB.copy(B);
    }
    return WRAP_OK;
  }
  const c = sweep(w, gs.clearB, B, gs.clearA, A, -1);
  if (!c) {
    gs.clearA.copy(A);
    gs.clearB.copy(B);
    return WRAP_OK;
  }
  const p = makePivot(w, c, towTmp.subVectors(c.Q, c.P));
  insertPivot(gs.pivots, 0, p);
  emitWrap(w, bot, p, true);
  gs.clearB.lerpVectors(gs.clearB, B, c.lo);
  gs.clearA.lerpVectors(gs.clearA, A, c.lo);
  if (p.kind === 1) refreshArc(w, p, gs.clearB, gs.clearA);
  const r = wrapOwner(w, bot, gs, A, null);
  return r !== WRAP_OK ? r : wrapTarget(w, bot, gs, B);
}

const rsNew: CablePivot[] = [];
const rsClear = new Vector3();
const rsP0 = new Vector3();

/**
 * Replaces pivot i (X -> p -> Y) by the contacts met as the cable straightens from X -> p towards
 * X -> Y, sweeping like wrapOwner. Commits only when the cable's end is verified clear; otherwise the
 * stack is left untouched and the pivot stays this tick. Handles a lifted pivot whose neighbours cannot
 * see each other, and the merged stretches left by a barrier break.
 */
function resweep(w: World, bot: Bot, gs: GrappleState, i: number, X: Vector3, Y: Vector3, ignXi: number): boolean {
  const pv = gs.pivots;
  const p = pv[i];
  rsP0.copy(p.a);
  if (segmentBlocked(w, X, rsP0, ignXi) || segmentBlocked(w, rsP0, Y, p.kind === 1 ? p.collider : -1)) return false;
  rsNew.length = 0;
  let fixed = X;
  let ign = ignXi;
  rsClear.copy(rsP0);
  for (let iter = 0; iter < MAX_WRAPS_PER_TICK; iter++) {
    if (iter > 0 && segmentBlocked(w, fixed, rsClear, ign)) break;
    const c = sweep(w, fixed, fixed, rsClear, Y, ign);
    if (!c) {
      if (pv.length - 1 + rsNew.length > MAX_PIVOTS) break;
      emitWrap(w, bot, p, false);
      removePivot(pv, i);
      for (let j = 0; j < rsNew.length; j++) {
        insertPivot(pv, i + j, rsNew[j]);
        emitWrap(w, bot, rsNew[j], true);
      }
      rsNew.length = 0;
      cableWrapStats.resweeps++;
      return true;
    }
    const q = makePivot(w, c, towTmp.subVectors(c.Q, c.P));
    rsNew.push(q);
    rsClear.lerpVectors(rsClear, Y, c.lo);
    if (q.kind === 1) refreshArc(w, q, fixed, rsClear);
    fixed = q.b;
    ign = q.kind === 1 ? q.collider : -1;
  }
  rsNew.length = 0;
  return false;
}

/** Re-solves the end-adjacent arcs against the current ends, so the free stretches leave them tangent. */
function resolveEndArcs(w: World, gs: GrappleState, A: Vector3, B: Vector3, hasRival: boolean): void {
  const pv = gs.pivots;
  const n = pv.length;
  if (n && pv[n - 1].kind === 1) refreshArc(w, pv[n - 1], n === 1 ? B : pv[n - 2].b, A);
  if (hasRival && n > 1 && pv[0].kind === 1) refreshArc(w, pv[0], B, pv[1].a);
}

// ------------------------------------------------------------------------------------- per-tick update

const oldA = Array.from({ length: MAX_PIVOTS }, () => new Vector3());
const oldB = Array.from({ length: MAX_PIVOTS }, () => new Vector3());
const oldN = Array.from({ length: MAX_PIVOTS }, () => new Vector3());
const oldPhiIn = new Float64Array(MAX_PIVOTS);
const oldPhiOut = new Float64Array(MAX_PIVOTS);

function savePivot(p: CablePivot, i: number): void {
  oldA[i].copy(p.a);
  oldB[i].copy(p.b);
  oldN[i].copy(p.normal);
  oldPhiIn[i] = p.phiIn;
  oldPhiOut[i] = p.phiOut;
}

function restorePivot(p: CablePivot, i: number): void {
  p.a.copy(oldA[i]);
  p.b.copy(oldB[i]);
  p.normal.copy(oldN[i]);
  p.phiIn = oldPhiIn[i];
  p.phiOut = oldPhiOut[i];
}

/**
 * One tick of cable wrapping for `bot`'s latched cable (World.step, after the hook flights and before
 * the first cable projection, for every bot in play). Returns what World.step must do with the cable.
 */
export function updateCableWrap(w: World, bot: Bot): WrapOutcome {
  const gs = bot.grapple;
  if (gs.phase !== 'latched') return WRAP_OK;
  const gt = w.tuning.grapple;
  if (!gt.wrap) {
    // Switched off mid-wrap (tuning panel): the cable goes straight, with the slack it had.
    if (gs.pivots.length) clearWrap(gs);
    return WRAP_OK;
  }
  const target = rivalOf(w, gs);
  const A = bot.pos;
  const B = target ? target.pos : gs.anchorQ;
  const pv = gs.pivots;

  // 1. Re-solve, anchor end first: arcs re-tangent, edges and rims slide. A move is kept only if the
  //    stretches on both sides of the pivot stay clear (the owner side as last verified, clearA).
  const k = pv.length;
  if (k) {
    for (let i = 0; i < k; i++) {
      const p = pv[i];
      savePivot(p, i);
      const X = i === 0 ? B : pv[i - 1].b;
      const Y = i === k - 1 ? A : pv[i + 1].a;
      if (p.kind === 1) refreshArc(w, p, X, Y);
      else if (p.kind === 2) slideRim(w, p, X, Y);
      else slideEdge(p, X, Y);
    }
    const endB = target ? gs.clearB : B;
    for (let s = 0; s <= k; s++) {
      const movedP = s > 0 && !pv[s - 1].b.equals(oldB[s - 1]);
      const movedQ = s < k && !pv[s].a.equals(oldA[s]);
      if (!movedP && !movedQ) continue;
      const P = s === 0 ? endB : pv[s - 1].b;
      const Q = s === k ? gs.clearA : pv[s].a;
      const ign = s > 0 && pv[s - 1].kind === 1 ? pv[s - 1].collider : s < k && pv[s].kind === 1 ? pv[s].collider : -1;
      if (!segmentBlocked(w, P, Q, ign)) continue;
      if (s > 0) restorePivot(pv[s - 1], s - 1);
      if (s < k) restorePivot(pv[s], s);
      cableWrapStats.slideReverts++;
    }
  }

  // 2. Unwrap what the cable has lifted off, owner end first.
  for (let i = pv.length - 1; i >= 0; i--) {
    const p = pv[i];
    const lastI = pv.length - 1;
    const X = i === 0 ? B : pv[i - 1].b;
    const Y = i === lastI ? A : pv[i + 1].a;
    const lift = p.kind === 1 ? refreshArc(w, p, X, Y) < -ARC_LIFT || arcSlip : pointLiftsOff(p, X, Y);
    if (!lift) continue;
    const wasLast = i === lastI;
    const wasFirst = i === 0;
    if (!segmentBlocked(w, X, Y, -1)) {
      emitWrap(w, bot, p, false);
      removePivot(pv, i);
    } else if (!resweep(w, bot, gs, i, X, Y, ignX(pv, i))) {
      cableWrapStats.stuckLift++;
      continue;
    }
    if (wasLast) gs.clearA.copy(A);
    if (wasFirst && target) gs.clearB.copy(B);
  }

  // 3. Wrap the free stretch(es).
  let r: WrapOutcome;
  if (target && pv.length === 0) r = wrapBoth(w, bot, gs, A, B);
  else {
    r = wrapOwner(w, bot, gs, A, target ? null : B);
    if (r === WRAP_OK && target) r = wrapTarget(w, bot, gs, B);
  }
  if (r !== WRAP_OK) {
    cableWrapStats.overflows++;
    return r;
  }

  // 4. End arcs against the current ends, then the cached tied-up length.
  resolveEndArcs(w, gs, A, B, !!target);
  gs.fixedLength = computeFixed(w, gs, target ? null : B);

  // 5. Wound out: the owner's free cable is protected (a rival may be wound onto the pillar).
  const n = pv.length;
  if (!n) return WRAP_OK;
  const dB = target ? target.pos.distanceTo(pv[0].a) : 0;
  const wi = woundInfo(w, gs, bot);
  const minTotal = gs.fixedLength + dB + wi.minFree;
  // The fling looks one tick ahead (see arcTakeUp); the clutch only pays out once the cable is short.
  const flings = gt.wrapAutoFling && wi.eligible && !target;
  if (gs.length >= minTotal + (flings ? arcTakeUp(w, bot, pv[n - 1]) : 0)) return WRAP_OK;
  if (flings && tryFling(w, bot, pv[n - 1], wi)) return WRAP_FLING;
  if (gs.length >= minTotal) return WRAP_OK;
  cableWrapStats.clutch++;
  // The clutch pays out cable. Like the pay-out (grapple.ts applyReel) it cannot take the cable past
  // the range, or past the length it already has when that is longer: then the cable lets go.
  const cap = Math.max(rangeOf(w, bot), gs.length);
  gs.length = minTotal;
  return minTotal > cap ? WRAP_DROP : WRAP_OK;
}

// --------------------------------------------------------------------------------------- latch support

/**
 * Called inside grapple.ts latch() before the cable length and the latch conversion. The hook flew
 * with the cable straight; this sweeps the cable as fired (clearA / clearB, set by fireGrapple) to the
 * cable as it is now, so a cable that crossed geometry while the hook was flying starts wrapped.
 */
export function wrapOnLatch(w: World, bot: Bot): WrapOutcome {
  const gs = bot.grapple;
  clearWrap(gs);
  if (!w.tuning.grapple.wrap) return WRAP_OK;
  const target = rivalOf(w, gs);
  if (!target) {
    gs.anchorQ.copy(gs.point);
    if (gs.collider >= 0) {
      gs.anchorQ.addScaledVector(surfaceNormal(w.arena.colliders[gs.collider].shape, gs.point, tmpN), ANCHOR_LIFT);
    }
  }
  const B = target ? target.pos : gs.anchorQ;
  const r = target ? wrapBoth(w, bot, gs, bot.pos, B) : wrapOwner(w, bot, gs, bot.pos, B);
  if (r !== WRAP_OK) return r;
  resolveEndArcs(w, gs, bot.pos, B, !!target);
  gs.fixedLength = computeFixed(w, gs, target ? null : B);
  return WRAP_OK;
}

/**
 * Cable length of a latch that starts wrapped: the real path, as for a straight latch (no clamp to
 * range: the hook only latches within latchReach), and never less than the wound-out floor.
 * `dA` is the owner's free stretch, |pos - last pivot|.
 */
export function latchLengthWrapped(w: World, bot: Bot, dA: number): number {
  const gs = bot.grapple;
  const pv = gs.pivots;
  const rival = rivalOf(w, gs);
  const dB = rival ? rival.pos.distanceTo(pv[0].a) : 0;
  const path = dA + gs.fixedLength + dB;
  const floor = gs.fixedLength + woundInfo(w, gs, bot).minFree + (rival ? targetContact(w, pv[0], rival) : 0);
  return Math.max(floor, w.tuning.grapple.minLength, path);
}

// ----------------------------------------------------------------------------- constraint and winch

/**
 * The orbit-speed keep (wrapKeepOrbitSpeed): after the taut projection removed `vr` of separating speed
 * from a tangential speed `vtl` on a free stretch of length `ell`, the speed given back is the share one
 * tick of rotation explains, never more than was removed: sqrt(vtl² + min(vr, vtl²·DT/ell)²).
 */
export function keptOrbitSpeed(vtl: number, vr: number, ell: number): number {
  const m = Math.min(vr, (vtl * vtl * DT) / ell);
  return Math.sqrt(vtl * vtl + m * m);
}

const nA = new Vector3();
const nB = new Vector3();
const endVel = new Vector3();

/**
 * One XPBD pass of the wrapped cable (grapple.ts solveTether hands over when there are pivots): the
 * pulley C = dA + dB + fixedLength - length on the free end(s), with solveTether's weights (an end in
 * hit-stop or on a rail does not move) and its frozen-end velocity rule (cableEndVel). `measureTaut`
 * (World.step's first pass) counts the slingshot's taut time once per tick, over the whole path, and its
 * swept angle round the owner-side pivot.
 */
export function solveWrapped(w: World, bot: Bot, measureTaut = false): void {
  const gs = bot.grapple;
  const pv = gs.pivots;
  const k = pv.length;
  if (gs.phase !== 'latched' || k === 0) return;
  const gt = w.tuning.grapple;
  const other = rivalOf(w, gs);
  nA.subVectors(bot.pos, pv[k - 1].b);
  const dA = nA.length();
  let dB = 0;
  if (other) {
    nB.subVectors(other.pos, pv[0].a);
    dB = nB.length();
  }
  const path = dA + dB + gs.fixedLength;
  if (measureTaut && bot.hitstop <= 0 && path >= gs.length - TAUT_TOLERANCE) {
    gs.tautTime += DT;
    // Swept angle round the owner-side pivot (which stands still), as solveTether counts it round its anchor.
    if (dA > 1e-6) {
      cableEndVel(bot, endVel);
      const vr = endVel.dot(nA) / dA;
      gs.swept += (Math.sqrt(Math.max(0, endVel.lengthSq() - vr * vr)) / dA) * DT;
    }
  }
  const C = path - gs.length;
  if (C <= 0) return;
  if (dA > 1e-6) nA.multiplyScalar(1 / dA);
  else nA.set(0, 0, 0);
  if (other) {
    if (dB > 1e-6) nB.multiplyScalar(1 / dB);
    else nB.set(0, 0, 0);
  }
  const wA = bot.hitstop > 0 || bot.rail.id >= 0 ? 0 : 1 / profileOf(bot).mass;
  const wB = !other || other.hitstop > 0 || other.rail.id >= 0 ? 0 : 1 / profileOf(other).mass;
  const wSum = wA * nA.lengthSq() + (other ? wB * nB.lengthSq() : 0);
  if (wSum <= 0) return;
  const dLambda = -C / (wSum + gt.compliance / (DT * DT));
  bot.pos.addScaledVector(nA, wA * dLambda);
  if (other) other.pos.addScaledVector(nB, wB * dLambda);

  // Inelastic cable: remove the separating speed along the path. A frozen end counts as standing still.
  cableEndVel(bot, endVel);
  const vrA = nA.dot(endVel);
  const vtl2 = endVel.lengthSq() - vrA * vrA;
  const vr = vrA + (other ? nB.dot(cableEndVel(other, endVel)) : 0);
  if (vr <= 0) return;
  const j = vr / wSum;
  bot.vel.addScaledVector(nA, -j * wA);
  if (other) other.vel.addScaledVector(nB, -j * wB);
  if (other || !gt.wrapKeepOrbitSpeed || wA === 0) return;
  // Static cable: the projection left the velocity tangential; give back what rotation explains.
  const vtl = Math.sqrt(Math.max(0, vtl2));
  if (vtl < 1e-6) return;
  const ell = Math.max(0.5, dA - C);
  bot.vel.multiplyScalar(keptOrbitSpeed(vtl, vr, ell) / vtl);
}

/**
 * The winch on a wrapped cable (grapple.ts applyReel hands over when there are pivots; called before
 * integration, after applyReel's gate). Winding in cannot take the owner's free cable below the
 * wound-out floor (the rival side may be wound onto the obstacle); paying out stops at the range, or at
 * the current length when that is longer. Weights and the rival's velocity mirror applyReel.
 */
export function reelWrapped(w: World, bot: Bot, reel: number): void {
  const gs = bot.grapple;
  const pv = gs.pivots;
  const k = pv.length;
  const gt = w.tuning.grapple;
  const p = profileOf(bot);
  const other = rivalOf(w, gs);
  nA.subVectors(bot.pos, pv[k - 1].b);
  const dA = nA.length();
  if (dA < 1e-3) return;
  nA.multiplyScalar(1 / dA);
  let dB = 0;
  if (other) {
    nB.subVectors(other.pos, pv[0].a);
    dB = nB.length();
    if (dB > 1e-6) nB.multiplyScalar(1 / dB);
    else nB.set(0, 0, 0);
  }
  const minL = gs.fixedLength + woundInfo(w, gs, bot).minFree + (other ? Math.max(dB, targetContact(w, pv[0], other)) : 0);
  if (reel < 0) {
    const maxLength = Math.max(rangeOf(w, bot), gs.length);
    gs.length = Math.min(maxLength, gs.length - gt.reelOutSpeed * p.reelSpeedMult * reel * DT);
    return;
  }
  // The winch takes up slack instantly.
  const D = dA + dB + gs.fixedLength;
  if (D < gs.length) gs.length = Math.max(minL, D);
  if (gs.length <= minL + 1e-3) return;
  const rate = gt.reelInSpeed * p.reelSpeedMult * reel;
  gs.length = Math.max(minL, gs.length - rate * DT);
  const vr = nA.dot(bot.vel) + (other ? nB.dot(cableEndVel(other, endVel)) : 0);
  if (vr <= -rate) return;
  const wA = bot.hitstop > 0 ? 0 : 1 / p.mass;
  const wB = !other || other.hitstop > 0 || other.rail.id >= 0 ? 0 : 1 / profileOf(other).mass;
  const wSum = wA + (other ? wB * nB.lengthSq() : 0);
  if (wSum <= 0) return;
  const dv = -rate - vr;
  bot.vel.addScaledVector(nA, (dv * wA) / wSum);
  if (other) other.vel.addScaledVector(nB, (dv * wB) / wSum);
}

// ------------------------------------------------------------------------------------- barrier support

/**
 * A barrier broke (World.collideArena, after releaseCablesOnCollider has let go of cables anchored on
 * it): cables only wrapped on it stay latched and lose those pivots. Each is replaced by what the
 * merged stretch meets (resweep); failing that it is dropped and the cable resyncs next tick. The
 * length is kept, so the cable simply goes slack.
 */
export function dropPivotsOnCollider(w: World, id: number): void {
  if (!w.tuning.grapple.wrap) return;
  for (const bot of w.bots) {
    const gs = bot.grapple;
    if (bot.out || gs.phase !== 'latched' || !gs.pivots.length) continue;
    const pv = gs.pivots;
    const target = rivalOf(w, gs);
    const B = target ? target.pos : gs.anchorQ;
    let changed = false;
    for (let i = pv.length - 1; i >= 0; i--) {
      if (pv[i].collider !== id) continue;
      const X = i === 0 ? B : pv[i - 1].b;
      const Y = i === pv.length - 1 ? bot.pos : pv[i + 1].a;
      changed = true;
      if (segmentBlocked(w, X, Y, -1) && resweep(w, bot, gs, i, X, Y, ignX(pv, i))) continue;
      emitWrap(w, bot, pv[i], false);
      removePivot(pv, i);
    }
    if (changed) {
      gs.clearA.copy(bot.pos);
      if (target) gs.clearB.copy(target.pos);
      gs.fixedLength = computeFixed(w, gs, target ? null : B);
    }
  }
}

// --------------------------------------------------------------------------------- exports for AI / render

/**
 * The point the bot is swinging round right now: the owner-side pivot of a wrapped cable, otherwise the
 * rival or the anchor. Null when not latched. AI should orbit this, not GrappleState.point.
 */
export function cableSwingCenter(w: World, bot: Bot, out: Vector3): Vector3 | null {
  const gs = bot.grapple;
  if (gs.phase !== 'latched') return null;
  const k = gs.pivots.length;
  if (k) return out.copy(gs.pivots[k - 1].b);
  const rival = rivalOf(w, gs);
  return out.copy(rival ? rival.pos : gs.point);
}

/** Rest length of the owner's free stretch (the swing radius it allows): the whole length when straight. */
export function cableFreeLength(w: World, bot: Bot): number {
  const gs = bot.grapple;
  const k = gs.pivots.length;
  if (!k) return gs.length;
  const rival = rivalOf(w, gs);
  return gs.length - gs.fixedLength - (rival ? rival.pos.distanceTo(gs.pivots[0].a) : 0);
}

/** Points per radian of an arc in cablePolyline (one every 0.25 rad, at most 12 segments per arc). */
const ARC_POLY_STEP = 0.25;
const ARC_POLY_MAX = 12;

/**
 * The cable as a polyline for rendering, owner end first: ownerEnd, the pivots (arcs as several points
 * round the pillar), anchorEnd. Writes into `out` (at least `maxPts` preallocated vectors; nothing is
 * allocated) and returns the point count. Arcs get fewer points when `maxPts` would be exceeded; every
 * pivot always gets its points (two per arc, one otherwise), which fits any cable when maxPts >= 34.
 */
export function cablePolyline(
  arena: Arena,
  bot: Bot,
  ownerEnd: Vector3,
  anchorEnd: Vector3,
  out: Vector3[],
  maxPts: number,
): number {
  const pv = bot.grapple.pivots;
  let reserve = 1; // anchorEnd
  for (let i = 0; i < pv.length; i++) reserve += pv[i].kind === 1 ? 2 : 1;
  let n = 0;
  out[n++].copy(ownerEnd);
  for (let i = pv.length - 1; i >= 0; i--) {
    const p = pv[i];
    reserve -= p.kind === 1 ? 2 : 1;
    if (p.kind !== 1) {
      if (n < maxPts - 1) out[n++].copy(p.a);
      continue;
    }
    const s = arena.colliders[p.collider].shape;
    const Rw = s.radius + WRAP_EPS;
    const theta = Math.max(0, p.sigma * (p.phiOut - p.phiIn));
    const room = maxPts - n - reserve - 1; // points this arc may use, keeping the rest of the cable
    const steps = Math.max(1, Math.min(ARC_POLY_MAX, Math.ceil(theta / ARC_POLY_STEP), room - 1));
    for (let j = 0; j <= steps && n < maxPts - 1; j++) {
      const t = j / steps;
      const phi = p.phiOut + (p.phiIn - p.phiOut) * t;
      out[n++].set(s.center.x + Math.cos(phi) * Rw, p.b.y + (p.a.y - p.b.y) * t, s.center.z + Math.sin(phi) * Rw);
    }
  }
  out[n++].copy(anchorEnd);
  return n;
}

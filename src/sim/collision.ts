import { Vector3 } from 'three';

/**
 * Static collision shapes. Bots are spheres; the arena is built from boxes that
 * may be rotated about Y and from vertical cylinders (turbine rotors, pillars).
 * That covers the greybox kit and keeps every test cheap and exact.
 */
export type ShapeKind = 'box' | 'cylinder';

export interface Shape {
  kind: ShapeKind;
  center: Vector3;
  /** Box half extents (local space). Unused for cylinders. */
  half: Vector3;
  /** Box rotation about +Y in radians (three.js convention). */
  yaw: number;
  cos: number;
  sin: number;
  /** Cylinder radius / half height. */
  radius: number;
  halfHeight: number;
}

export function makeBox(center: Vector3, half: Vector3, yaw = 0): Shape {
  return { kind: 'box', center, half, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw), radius: 0, halfHeight: 0 };
}

export function makeCylinder(center: Vector3, radius: number, halfHeight: number): Shape {
  return { kind: 'cylinder', center, half: new Vector3(), yaw: 0, cos: 1, sin: 0, radius, halfHeight };
}

export interface Contact {
  /** Unit normal pointing from the shape toward the sphere. */
  normal: Vector3;
  depth: number;
  point: Vector3;
}

const tmpL = new Vector3();
const tmpQ = new Vector3();
const tmpD = new Vector3();

function toLocal(s: Shape, p: Vector3, out: Vector3): Vector3 {
  const x = p.x - s.center.x;
  const y = p.y - s.center.y;
  const z = p.z - s.center.z;
  return out.set(x * s.cos - z * s.sin, y, x * s.sin + z * s.cos);
}

function dirToWorld(s: Shape, v: Vector3, out: Vector3): Vector3 {
  return out.set(v.x * s.cos + v.z * s.sin, v.y, -v.x * s.sin + v.z * s.cos);
}

function dirToLocal(s: Shape, v: Vector3, out: Vector3): Vector3 {
  return out.set(v.x * s.cos - v.z * s.sin, v.y, v.x * s.sin + v.z * s.cos);
}

function pointToWorld(s: Shape, v: Vector3, out: Vector3): Vector3 {
  dirToWorld(s, v, out);
  return out.add(s.center);
}

/** Sphere vs shape. Returns null when not touching. */
export function sphereContact(s: Shape, p: Vector3, r: number): Contact | null {
  return s.kind === 'box' ? sphereBox(s, p, r) : sphereCylinder(s, p, r);
}

function sphereBox(s: Shape, p: Vector3, r: number): Contact | null {
  const l = toLocal(s, p, tmpL);
  const h = s.half;
  if (Math.abs(l.x) > h.x + r || Math.abs(l.y) > h.y + r || Math.abs(l.z) > h.z + r) return null;
  tmpQ.set(Math.max(-h.x, Math.min(h.x, l.x)), Math.max(-h.y, Math.min(h.y, l.y)), Math.max(-h.z, Math.min(h.z, l.z)));
  tmpD.subVectors(l, tmpQ);
  const d2 = tmpD.lengthSq();
  if (d2 > 1e-12) {
    if (d2 >= r * r) return null;
    const dist = Math.sqrt(d2);
    const nLocal = tmpD.multiplyScalar(1 / dist);
    return {
      normal: dirToWorld(s, nLocal, new Vector3()),
      depth: r - dist,
      point: pointToWorld(s, tmpQ, new Vector3()),
    };
  }
  // Centre is inside the box: push out through the nearest face.
  const px = h.x - Math.abs(l.x);
  const py = h.y - Math.abs(l.y);
  const pz = h.z - Math.abs(l.z);
  const nLocal = new Vector3();
  let pen: number;
  if (py <= px && py <= pz) {
    nLocal.set(0, Math.sign(l.y) || 1, 0);
    pen = py;
  } else if (px <= pz) {
    nLocal.set(Math.sign(l.x) || 1, 0, 0);
    pen = px;
  } else {
    nLocal.set(0, 0, Math.sign(l.z) || 1);
    pen = pz;
  }
  const normal = dirToWorld(s, nLocal, new Vector3());
  return { normal, depth: r + pen, point: p.clone().addScaledVector(normal, pen) };
}

function sphereCylinder(s: Shape, p: Vector3, r: number): Contact | null {
  const rx = p.x - s.center.x;
  const ry = p.y - s.center.y;
  const rz = p.z - s.center.z;
  const hh = s.halfHeight;
  if (Math.abs(ry) > hh + r) return null;
  const rd = Math.hypot(rx, rz);
  if (rd > s.radius + r) return null;
  const ux = rd > 1e-9 ? rx / rd : 1;
  const uz = rd > 1e-9 ? rz / rd : 0;
  if (rd < s.radius && Math.abs(ry) < hh) {
    const penSide = s.radius - rd;
    const penCap = hh - Math.abs(ry);
    if (penCap < penSide) {
      const ny = Math.sign(ry) || 1;
      return {
        normal: new Vector3(0, ny, 0),
        depth: r + penCap,
        point: new Vector3(p.x, s.center.y + ny * hh, p.z),
      };
    }
    return {
      normal: new Vector3(ux, 0, uz),
      depth: r + penSide,
      point: new Vector3(s.center.x + ux * s.radius, p.y, s.center.z + uz * s.radius),
    };
  }
  const cr = Math.min(rd, s.radius);
  const qx = ux * cr;
  const qy = Math.max(-hh, Math.min(hh, ry));
  const qz = uz * cr;
  const dx = rx - qx;
  const dy = ry - qy;
  const dz = rz - qz;
  const dist = Math.hypot(dx, dy, dz);
  if (dist >= r || dist < 1e-12) return null;
  return {
    normal: new Vector3(dx / dist, dy / dist, dz / dist),
    depth: r - dist,
    point: new Vector3(s.center.x + qx, s.center.y + qy, s.center.z + qz),
  };
}

/** True when a sphere overlaps the shape (used for trigger volumes). */
export function sphereOverlaps(s: Shape, p: Vector3, r: number): boolean {
  if (s.kind === 'box') {
    const l = toLocal(s, p, tmpL);
    const h = s.half;
    const dx = Math.max(Math.abs(l.x) - h.x, 0);
    const dy = Math.max(Math.abs(l.y) - h.y, 0);
    const dz = Math.max(Math.abs(l.z) - h.z, 0);
    return dx * dx + dy * dy + dz * dz <= r * r;
  }
  const ry = Math.abs(p.y - s.center.y) - s.halfHeight;
  const rd = Math.hypot(p.x - s.center.x, p.z - s.center.z) - s.radius;
  const dy = Math.max(ry, 0);
  const dr = Math.max(rd, 0);
  return dy * dy + dr * dr <= r * r;
}

export interface RayResult {
  t: number;
  normal: Vector3;
}

const rO = new Vector3();
const rD = new Vector3();

/** Ray vs shape. `dir` must be unit length. Rays starting inside a shape ignore it. */
export function raycastShape(s: Shape, origin: Vector3, dir: Vector3, maxDist: number): RayResult | null {
  return s.kind === 'box' ? rayBox(s, origin, dir, maxDist) : rayCylinder(s, origin, dir, maxDist);
}

function rayBox(s: Shape, origin: Vector3, dir: Vector3, maxDist: number): RayResult | null {
  const o = toLocal(s, origin, rO);
  const d = dirToLocal(s, dir, rD);
  const h = s.half;
  let tMin = -Infinity;
  let tMax = Infinity;
  let axis = -1;
  let sign = 0;
  const os = [o.x, o.y, o.z];
  const ds = [d.x, d.y, d.z];
  const hs = [h.x, h.y, h.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]) < 1e-12) {
      if (os[i] < -hs[i] || os[i] > hs[i]) return null;
      continue;
    }
    const inv = 1 / ds[i];
    let t1 = (-hs[i] - os[i]) * inv;
    let t2 = (hs[i] - os[i]) * inv;
    let s1 = -1;
    if (t1 > t2) {
      const tt = t1;
      t1 = t2;
      t2 = tt;
      s1 = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      axis = i;
      sign = s1;
    }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return null;
  }
  if (tMin < 0 || tMin > maxDist || axis < 0) return null;
  const nLocal = new Vector3(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
  return { t: tMin, normal: dirToWorld(s, nLocal, new Vector3()) };
}

function rayCylinder(s: Shape, origin: Vector3, dir: Vector3, maxDist: number): RayResult | null {
  const ox = origin.x - s.center.x;
  const oy = origin.y - s.center.y;
  const oz = origin.z - s.center.z;
  const R = s.radius;
  const hh = s.halfHeight;
  if (ox * ox + oz * oz < R * R && Math.abs(oy) < hh) return null;
  let best = Infinity;
  const normal = new Vector3();
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a > 1e-12) {
    const b = 2 * (ox * dir.x + oz * dir.z);
    const c = ox * ox + oz * oz - R * R;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t >= 0) {
        const y = oy + dir.y * t;
        if (Math.abs(y) <= hh) {
          best = t;
          normal.set((ox + dir.x * t) / R, 0, (oz + dir.z * t) / R);
        }
      }
    }
  }
  if (Math.abs(dir.y) > 1e-12) {
    for (const capY of [hh, -hh]) {
      const t = (capY - oy) / dir.y;
      if (t < 0 || t >= best) continue;
      const x = ox + dir.x * t;
      const z = oz + dir.z * t;
      if (x * x + z * z <= R * R) {
        best = t;
        normal.set(0, Math.sign(capY), 0);
      }
    }
  }
  if (best > maxDist || !Number.isFinite(best)) return null;
  return { t: best, normal };
}

/**
 * Allocation-free ray entry test for hot loops (cable wrapping sweeps a rope dozens of times a tick).
 * Returns the distance at which the unit ray (ox,oy,oz)+(dx,dy,dz)·t enters `s` within `maxDist`, or -1.
 * Same arithmetic, in the same order, as raycastShape (box slabs; cylinder side, then the +hh cap, then
 * the -hh cap), so it agrees with it bit for bit on hit, miss and distance; a start inside the shape
 * ignores it, as there. tests/cableWrap.test.ts (W01) checks the parity on 100k rays.
 */
export function rayEnterShape(
  s: Shape,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
): number {
  if (s.kind === 'box') {
    const px = ox - s.center.x;
    const py = oy - s.center.y;
    const pz = oz - s.center.z;
    const lx = px * s.cos - pz * s.sin;
    const ly = py;
    const lz = px * s.sin + pz * s.cos;
    const ux = dx * s.cos - dz * s.sin;
    const uy = dy;
    const uz = dx * s.sin + dz * s.cos;
    const h = s.half;
    let tMin = -Infinity;
    let tMax = Infinity;
    let any = false;
    if (Math.abs(ux) < 1e-12) {
      if (lx < -h.x || lx > h.x) return -1;
    } else {
      const inv = 1 / ux;
      let t1 = (-h.x - lx) * inv;
      let t2 = (h.x - lx) * inv;
      if (t1 > t2) {
        const tt = t1;
        t1 = t2;
        t2 = tt;
      }
      if (t1 > tMin) {
        tMin = t1;
        any = true;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return -1;
    }
    if (Math.abs(uy) < 1e-12) {
      if (ly < -h.y || ly > h.y) return -1;
    } else {
      const inv = 1 / uy;
      let t1 = (-h.y - ly) * inv;
      let t2 = (h.y - ly) * inv;
      if (t1 > t2) {
        const tt = t1;
        t1 = t2;
        t2 = tt;
      }
      if (t1 > tMin) {
        tMin = t1;
        any = true;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return -1;
    }
    if (Math.abs(uz) < 1e-12) {
      if (lz < -h.z || lz > h.z) return -1;
    } else {
      const inv = 1 / uz;
      let t1 = (-h.z - lz) * inv;
      let t2 = (h.z - lz) * inv;
      if (t1 > t2) {
        const tt = t1;
        t1 = t2;
        t2 = tt;
      }
      if (t1 > tMin) {
        tMin = t1;
        any = true;
      }
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return -1;
    }
    if (!any || tMin < 0 || tMin > maxDist) return -1;
    return tMin;
  }
  const rx = ox - s.center.x;
  const ry = oy - s.center.y;
  const rz = oz - s.center.z;
  const R = s.radius;
  const hh = s.halfHeight;
  if (rx * rx + rz * rz < R * R && Math.abs(ry) < hh) return -1;
  let best = Infinity;
  const a = dx * dx + dz * dz;
  if (a > 1e-12) {
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - R * R;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      if (t >= 0) {
        const y = ry + dy * t;
        if (Math.abs(y) <= hh) best = t;
      }
    }
  }
  if (Math.abs(dy) > 1e-12) {
    let t = (hh - ry) / dy;
    if (t >= 0 && t < best) {
      const x = rx + dx * t;
      const z = rz + dz * t;
      if (x * x + z * z <= R * R) best = t;
    }
    t = (-hh - ry) / dy;
    if (t >= 0 && t < best) {
      const x = rx + dx * t;
      const z = rz + dz * t;
      if (x * x + z * z <= R * R) best = t;
    }
  }
  if (best > maxDist || !Number.isFinite(best)) return -1;
  return best;
}

/**
 * Outward unit normal of `s` at a point on (or just off) its surface, written into `out`. Box: the face
 * whose plane the point is farthest beyond (ties go to the lower local axis, x before y before z).
 * Cylinder: the cap when the point is farther past the cap plane than past the side, otherwise the
 * radial direction ((1,0,0) on the axis). Used to lift a surface latch off its face for cable queries.
 */
export function surfaceNormal(s: Shape, p: Vector3, out: Vector3): Vector3 {
  if (s.kind === 'box') {
    const l = toLocal(s, p, tmpL);
    const h = s.half;
    const ex = Math.abs(l.x) - h.x;
    const ey = Math.abs(l.y) - h.y;
    const ez = Math.abs(l.z) - h.z;
    if (ex >= ey && ex >= ez) tmpQ.set(l.x < 0 ? -1 : 1, 0, 0);
    else if (ey >= ez) tmpQ.set(0, l.y < 0 ? -1 : 1, 0);
    else tmpQ.set(0, 0, l.z < 0 ? -1 : 1);
    return dirToWorld(s, tmpQ, out);
  }
  const rx = p.x - s.center.x;
  const ry = p.y - s.center.y;
  const rz = p.z - s.center.z;
  const rho = Math.hypot(rx, rz);
  const dCap = Math.abs(ry) - s.halfHeight;
  const dSide = rho - s.radius;
  if (dCap > dSide) return out.set(0, ry < 0 ? -1 : 1, 0);
  return rho < 1e-9 ? out.set(1, 0, 0) : out.set(rx / rho, 0, rz / rho);
}

/**
 * Earliest time in [0,1] at which a point moving from `a` to `b` comes within
 * `r` of the origin, or -1. Used for swept mace-vs-bot tests in relative space.
 */
export function sweptPointSphere(a: Vector3, b: Vector3, r: number): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const A = dx * dx + dy * dy + dz * dz;
  const B = 2 * (a.x * dx + a.y * dy + a.z * dz);
  const C = a.x * a.x + a.y * a.y + a.z * a.z - r * r;
  if (C <= 0) return 0;
  if (A < 1e-12) return -1;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return -1;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  return t >= 0 && t <= 1 ? t : -1;
}

/** Ray vs sphere; returns distance or -1. `dir` must be unit length. */
export function raySphere(origin: Vector3, dir: Vector3, center: Vector3, r: number, maxDist: number): number {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = Math.max(0, -b - Math.sqrt(disc));
  return t <= maxDist ? t : -1;
}

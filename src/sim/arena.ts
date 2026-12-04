import { Vector3 } from 'three';
import {
  makeBox,
  makeCylinder,
  rayEnterShape,
  raycastShape,
  sphereContact,
  sphereOverlaps,
  type Contact,
  type Shape,
} from './collision';

/**
 * Arena data format. Layouts (Section 3.2) are authored as plain JSON-friendly
 * objects in this shape; the simulation builds runtime colliders from them.
 * Render meshes can be swapped for final art as long as the colliders keep
 * matching the silhouettes.
 */
export type V3 = [number, number, number];

export type VolumeDef =
  | { shape: 'box'; center: V3; half: V3; yaw?: number }
  | { shape: 'cylinder'; center: V3; radius: number; halfHeight: number };

export type ColliderDef = VolumeDef & {
  /** Grapple cables stick to metallic surfaces only. Default true. */
  metallic?: boolean;
  /** Destructible perimeter barrier. Breaks at `thresholdMph` (default from tuning). */
  breakable?: boolean | { thresholdMph?: number };
  /** Free-form label for art / mode scripts ("barge", "boom", "guardrail"...). */
  tag?: string;
};

export interface HazardDef {
  kind: 'forge' | 'coolant';
  volume: VolumeDef;
  tag?: string;
}

export interface RailDef {
  points: V3[];
  /** Optional per-rail override of the grind target speed. */
  targetSpeedMph?: number;
  tag?: string;
}

export interface SpawnDef {
  pos: V3;
  /** Facing in radians about +Y; 0 faces -Z. */
  yaw: number;
}

export interface ArenaDef {
  id: string;
  name: string;
  colliders: ColliderDef[];
  /** Extra magnetic snap points (crane hooks, pylons) for assisted grapple aim. */
  anchors: V3[];
  hazards: HazardDef[];
  rails: RailDef[];
  spawns: SpawnDef[];
  center: V3;
  /** Falling below this height is a ring-out. */
  killY: number;
  /** Flying above this height is a ring-out. */
  ceilingY: number;
  /** Horizontal distance from `center` beyond which a bot is rung out. */
  blastRadius: number;
}

const v3 = (a: V3) => new Vector3(a[0], a[1], a[2]);

function buildShape(def: VolumeDef): Shape {
  return def.shape === 'box'
    ? makeBox(v3(def.center), v3(def.half), def.yaw ?? 0)
    : makeCylinder(v3(def.center), def.radius, def.halfHeight);
}

export interface Collider {
  id: number;
  shape: Shape;
  metallic: boolean;
  breakable: boolean;
  /** NaN = use tuning default. */
  breakMph: number;
  tag: string;
}

export interface Hazard {
  id: number;
  kind: 'forge' | 'coolant';
  shape: Shape;
}

export interface RailPoint {
  point: Vector3;
  tangent: Vector3;
  s: number;
  dist: number;
}

const segTmp = new Vector3();
const qTmp = new Vector3();

export class Rail {
  readonly points: Vector3[];
  readonly cumulative: number[];
  readonly length: number;
  readonly targetSpeedMph: number;

  constructor(
    readonly id: number,
    def: RailDef,
  ) {
    this.points = def.points.map(v3);
    this.cumulative = [0];
    for (let i = 1; i < this.points.length; i++) {
      this.cumulative.push(this.cumulative[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    }
    this.length = this.cumulative[this.cumulative.length - 1];
    this.targetSpeedMph = def.targetSpeedMph ?? NaN;
  }

  private segmentAt(s: number): number {
    const c = this.cumulative;
    let i = 0;
    while (i < c.length - 2 && c[i + 1] < s) i++;
    return i;
  }

  pointAt(s: number, out: Vector3): Vector3 {
    const cs = Math.max(0, Math.min(this.length, s));
    const i = this.segmentAt(cs);
    const segLen = this.cumulative[i + 1] - this.cumulative[i];
    const t = segLen > 0 ? (cs - this.cumulative[i]) / segLen : 0;
    return out.lerpVectors(this.points[i], this.points[i + 1], t);
  }

  tangentAt(s: number, out: Vector3): Vector3 {
    const i = this.segmentAt(Math.max(0, Math.min(this.length, s)));
    return out.subVectors(this.points[i + 1], this.points[i]).normalize();
  }

  /** Closest point on the polyline. Pass `out` to reuse a result object (the sim calls this every tick). */
  closest(p: Vector3, out: RailPoint = { point: new Vector3(), tangent: new Vector3(), s: 0, dist: Infinity }): RailPoint {
    out.dist = Infinity;
    for (let i = 0; i < this.points.length - 1; i++) {
      const a = this.points[i];
      segTmp.subVectors(this.points[i + 1], a);
      const len2 = segTmp.lengthSq();
      const t = len2 > 0 ? Math.max(0, Math.min(1, qTmp.subVectors(p, a).dot(segTmp) / len2)) : 0;
      qTmp.copy(a).addScaledVector(segTmp, t);
      const dist = qTmp.distanceTo(p);
      if (dist < out.dist) {
        out.point.copy(qTmp);
        out.tangent.copy(segTmp).normalize();
        out.s = this.cumulative[i] + Math.sqrt(len2) * t;
        out.dist = dist;
      }
    }
    return out;
  }
}

export interface RayHit {
  t: number;
  point: Vector3;
  normal: Vector3;
  collider: Collider;
}

/** Result slot for castRay: entry distance and collider id (-1 and maxDist when nothing is hit). */
export interface CastHit {
  t: number;
  collider: number;
}

/**
 * Allocation-free Arena.raycast for hot loops: the closest collider the unit ray enters within maxDist,
 * broken barriers skipped. Writes the distance and collider id into `out` and returns whether anything
 * was hit. Same shapes, arithmetic and tie rule as Arena.raycast (on equal distances the later collider
 * wins), so the two agree bit for bit (tests/cableWrap.test.ts W01).
 */
export function castRay(
  arena: Arena,
  o: Vector3,
  d: Vector3,
  maxDist: number,
  broken: readonly boolean[],
  out: CastHit,
): boolean {
  let best = maxDist;
  let id = -1;
  const cs = arena.colliders;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i];
    if (broken[c.id]) continue;
    const t = rayEnterShape(c.shape, o.x, o.y, o.z, d.x, d.y, d.z, best);
    if (t >= 0 && t <= best) {
      best = t;
      id = c.id;
    }
  }
  out.t = best;
  out.collider = id;
  return id >= 0;
}

/** Runtime arena. Broken-barrier flags live in World state so they snapshot with it. */
export class Arena {
  readonly colliders: Collider[];
  readonly anchors: Vector3[];
  readonly hazards: Hazard[];
  readonly rails: Rail[];
  readonly spawns: { pos: Vector3; yaw: number }[];
  readonly center: Vector3;
  readonly killY: number;
  readonly ceilingY: number;
  readonly blastRadius: number;

  constructor(readonly def: ArenaDef) {
    this.colliders = def.colliders.map((c, id) => ({
      id,
      shape: buildShape(c),
      metallic: c.metallic ?? true,
      breakable: !!c.breakable,
      breakMph: typeof c.breakable === 'object' && c.breakable.thresholdMph !== undefined ? c.breakable.thresholdMph : NaN,
      tag: c.tag ?? '',
    }));
    this.anchors = def.anchors.map(v3);
    this.hazards = def.hazards.map((h, id) => ({ id, kind: h.kind, shape: buildShape(h.volume) }));
    this.rails = def.rails.map((r, id) => new Rail(id, r));
    this.spawns = def.spawns.map((s) => ({ pos: v3(s.pos), yaw: s.yaw }));
    this.center = v3(def.center);
    this.killY = def.killY;
    this.ceilingY = def.ceilingY;
    this.blastRadius = def.blastRadius;
  }

  /** Closest hit along a ray, skipping broken barriers. `dir` must be unit length. */
  raycast(origin: Vector3, dir: Vector3, maxDist: number, broken: readonly boolean[]): RayHit | null {
    let best: RayHit | null = null;
    let bestT = maxDist;
    for (const c of this.colliders) {
      if (broken[c.id]) continue;
      const r = raycastShape(c.shape, origin, dir, bestT);
      if (r && r.t <= bestT) {
        bestT = r.t;
        best = { t: r.t, normal: r.normal, point: origin.clone().addScaledVector(dir, r.t), collider: c };
      }
    }
    return best;
  }

  /** All solid contacts for a sphere. */
  contacts(p: Vector3, r: number, broken: readonly boolean[], out: { collider: Collider; contact: Contact }[]): number {
    out.length = 0;
    for (const c of this.colliders) {
      if (broken[c.id]) continue;
      const ct = sphereContact(c.shape, p, r);
      if (ct) out.push({ collider: c, contact: ct });
    }
    return out.length;
  }

  hazardsTouching(p: Vector3, r: number, out: Hazard[]): Hazard[] {
    out.length = 0;
    for (const h of this.hazards) if (sphereOverlaps(h.shape, p, r)) out.push(h);
    return out;
  }

  isOutOfBounds(p: Vector3): boolean {
    if (p.y < this.killY || p.y > this.ceilingY) return true;
    return Math.hypot(p.x - this.center.x, p.z - this.center.z) > this.blastRadius;
  }
}

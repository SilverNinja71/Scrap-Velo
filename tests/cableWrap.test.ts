import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { scrapyardGreybox, testFloor } from '../src/arenas/scrapyardGreybox';
import { Arena, castRay, type ArenaDef, type CastHit } from '../src/sim/arena';
import type { ArchetypeId } from '../src/sim/archetypes';
import { profileOf, type Bot } from '../src/sim/bot';
import {
  cableFreeLength,
  cablePolyline,
  cableSwingCenter,
  cableWrapStats,
  dropPivotsOnCollider,
  keptOrbitSpeed,
  MAX_PIVOTS,
  resetCableWrapStats,
  WRAP_EPS,
} from '../src/sim/cableWrap';
import { rayEnterShape, raycastShape } from '../src/sim/collision';
import { DT, NO_BOT, TICK_RATE } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import { latch, releaseGrapple, solveTether } from '../src/sim/grapple';
import { neutralIntent, type BotIntent } from '../src/sim/intent';
import { defaultTuning, type Tuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { placeBot } from './helpers';

/** Seeded PRNG (mulberry32): the tests never touch Math.random. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------------------------- arenas, helpers

type ColliderList = ArenaDef['colliders'];
const FLOOR: ColliderList[number] = { shape: 'box', center: [0, -300, 0], half: [400, 1, 400], tag: 'floor' };

function arenaDef(id: string, colliders: ColliderList, anchors: ArenaDef['anchors'] = []): ArenaDef {
  return {
    id,
    name: id,
    colliders,
    anchors,
    hazards: [],
    rails: [],
    spawns: [
      { pos: [20, 10, 0], yaw: 0 },
      { pos: [-20, 10, 0], yaw: 0 },
      { pos: [0, 10, 20], yaw: 0 },
      { pos: [0, 10, -20], yaw: 0 },
    ],
    center: [0, 0, 0],
    killY: -500,
    ceilingY: 500,
    blastRadius: 400,
  };
}

/** The reactor's size: a cylinder R 3.5, half-height 25 at (0, 5, 0) over a far floor. */
const pillarArena = (R = 3.5) =>
  arenaDef('pillar', [{ shape: 'cylinder', center: [0, 5, 0], radius: R, halfHeight: 25, tag: 'reactor' }, FLOOR]);

/** A barge (box 10 x 2 x 16), a 0.2 m pole and a breakable guard wall (collider 3). */
const bargeArena = () =>
  arenaDef('barge', [
    { shape: 'box', center: [0, 0, 0], half: [5, 1, 8], tag: 'barge' },
    FLOOR,
    { shape: 'box', center: [30, 10, 0], half: [0.1, 6, 0.1], tag: 'pole' },
    { shape: 'box', center: [60, 10, 0], half: [0.3, 6, 6], breakable: true, tag: 'guard' },
  ]);

function makeW(def: ArenaDef, archs: ArchetypeId[], tweak?: (t: Tuning) => void): World {
  const t = defaultTuning();
  tweak?.(t);
  const w = new World(def, t);
  archs.forEach((a, i) => w.addBot(a, i));
  return w;
}

const noDrag = (t: Tuning) => {
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
};
const zeroG = (t: Tuning) => {
  noDrag(t);
  t.movement.gravity = 0;
};

type IntentFn = (tick: number, intents: BotIntent[]) => void;

/** Steps `n` ticks (`fn` fills the intents, buttons and stick cleared each tick); `each` runs after every step. */
function runE(w: World, n: number, fn?: IntentFn, each?: () => void): SimEvent[] {
  const intents = w.bots.map(() => neutralIntent());
  const events: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    for (const it of intents) {
      it.jet = it.dash = it.grapple = it.mace = it.defense = it.dodge = false;
      it.reel = 0;
      it.move.set(0, 0, 0);
    }
    fn?.(i, intents);
    w.step(intents);
    events.push(...w.events);
    each?.();
  }
  return events;
}

const holdRT: IntentFn = (_t, i) => (i[0].grapple = true);

/** A static latch as if the hook had just arrived: the cable as fired is the cable now (nothing to sweep). */
function latchStatic(w: World, bot: Bot, point: Vector3, collider: number) {
  const g = bot.grapple;
  g.phase = 'flying';
  g.targetBot = NO_BOT;
  g.collider = collider;
  g.point.copy(point);
  g.clearA.copy(bot.pos);
  g.clearB.copy(point);
  latch(w, bot);
}

function latchBot(w: World, bot: Bot, target: Bot) {
  const g = bot.grapple;
  g.phase = 'flying';
  g.targetBot = target.id;
  g.collider = -1;
  g.point.copy(target.pos);
  g.clearA.copy(bot.pos);
  g.clearB.copy(target.pos);
  latch(w, bot);
}

/** The cable's length as the constraint sees it. */
function pathLength(w: World, bot: Bot): number {
  const g = bot.grapple;
  const other = g.targetBot !== NO_BOT ? w.bots[g.targetBot] : null;
  const pv = g.pivots;
  if (!pv.length) return bot.pos.distanceTo(other ? other.pos : g.point);
  return bot.pos.distanceTo(pv[pv.length - 1].b) + g.fixedLength + (other ? other.pos.distanceTo(pv[0].a) : 0);
}

/**
 * True when every straight stretch of the cable is clear of the arena (Arena.raycast, ends trimmed by 1 mm).
 * A static cable starts at anchorQ, the anchor lifted 3 cm off the face it latched, as the wrap sees it.
 */
function ropeClear(w: World, bot: Bot): boolean {
  const g = bot.grapple;
  const other = g.targetBot !== NO_BOT ? w.bots[g.targetBot] : null;
  const pts: Vector3[] = [other ? other.pos : g.anchorQ];
  for (const p of g.pivots) pts.push(p.a, p.b);
  pts.push(bot.pos);
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const d = new Vector3().subVectors(pts[i + 1], pts[i]);
    const len = d.length();
    if (len < 2e-3) continue;
    d.multiplyScalar(1 / len);
    if (w.arena.raycast(pts[i].clone().addScaledVector(d, 1e-3), d, Math.max(0, len - 2e-3), w.broken)) return false;
  }
  return true;
}

/** Horizontal clearance between the bot's body and a vertical pillar of radius R. */
const hClear = (b: Bot, R: number, cx = 0, cz = 0) => Math.hypot(b.pos.x - cx, b.pos.z - cz) - R - profileOf(b).radius;

/** Angular speed of the owner's free stretch about the pivot (or anchor) it swings round, |v x u| / d. */
function pivotOmega(w: World, bot: Bot): number {
  const P = cableSwingCenter(w, bot, new Vector3())!;
  const u = new Vector3().subVectors(bot.pos, P);
  const d = u.length();
  return new Vector3().crossVectors(bot.vel, u.multiplyScalar(1 / d)).length() / d;
}

const ofType = <T extends SimEvent['type']>(events: SimEvent[], type: T) =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

// ------------------------------------------------------------------------------------------------ W01

describe('W01 query layer: castRay / rayEnterShape agree with Arena.raycast bit for bit', () => {
  function parity(def: ArenaDef, brokenIds: number[], seed: number) {
    const arena = new Arena(def);
    const broken = arena.colliders.map((c) => brokenIds.includes(c.id));
    const rnd = mulberry32(seed);
    const o = new Vector3();
    const d = new Vector3();
    const out: CastHit = { t: 0, collider: -1 };
    const r = { rays: 0, hits: 0, mismatches: 0, shapeChecks: 0, shapeMismatches: 0 };
    for (let k = 0; k < 50_000; k++) {
      o.set(rnd() * 120 - 60, rnd() * 60 - 15, rnd() * 120 - 60);
      if (k % 2 === 0) {
        // Aim near a collider so plenty of rays hit, including grazing ones.
        const c = arena.colliders[Math.floor(rnd() * arena.colliders.length)];
        d.copy(c.shape.center).add(new Vector3(rnd() * 8 - 4, rnd() * 8 - 4, rnd() * 8 - 4)).sub(o);
      } else d.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
      // Exact zeros exercise the parallel-slab and no-quadratic branches.
      if (k % 7 === 0) d.y = 0;
      if (k % 11 === 0) d.x = 0;
      if (k % 13 === 0) d.z = 0;
      if (d.lengthSq() < 1e-12) d.set(0, 1, 0);
      d.normalize();
      const maxDist = rnd() * 90;
      r.rays++;
      const ref = arena.raycast(o, d, maxDist, broken);
      const got = castRay(arena, o, d, maxDist, broken, out);
      if (ref) r.hits++;
      if (got !== !!ref || (ref && (out.collider !== ref.collider.id || out.t !== ref.t))) r.mismatches++;
      for (const c of arena.colliders) {
        const a = raycastShape(c.shape, o, d, maxDist);
        const b = rayEnterShape(c.shape, o.x, o.y, o.z, d.x, d.y, d.z, maxDist);
        r.shapeChecks++;
        if (a ? b !== a.t : b !== -1) r.shapeMismatches++;
      }
    }
    return r;
  }

  it('50k seeded rays on the scrapyard (one guardrail broken) and on the test floor: 0 mismatches', () => {
    const yard = scrapyardGreybox();
    const guard = yard.colliders.findIndex((c) => c.tag === 'guardrail');
    const a = parity(yard, [guard], 0xc0ffee);
    const b = parity(testFloor(), [], 0xbadf00d);
    for (const r of [a, b]) {
      expect(r.mismatches).toBe(0);
      expect(r.shapeMismatches).toBe(0);
      expect(r.hits).toBeGreaterThan(2000);
    }
  });
});

// ------------------------------------------------------------------------------------------------ W02

/** Every bot field except the wrap's own, every event, the broken flags: what the game was before wrapping. */
const WRAP_FIELDS = new Set(['pivots', 'fixedLength', 'clearA', 'clearB', 'anchorQ']);
const legacyJSON = (w: World) =>
  JSON.stringify({ tick: w.tick, broken: w.broken, bots: w.bots, events: w.events }, (k, v) => (WRAP_FIELDS.has(k) ? undefined : v));

interface Scenario {
  name: string;
  yard?: boolean;
  archs: ArchetypeId[];
  tweak?: (t: Tuning) => void;
  setup?: (w: World) => void;
  ticks: number;
  script?: (t: number, i: BotIntent[], w: World) => void;
  /** Events the scenario must raise (so it really exercises the cable). */
  expects: Partial<Record<SimEvent['type'], number>>;
}

const ANCHOR = new Vector3(0, 30, 0);
const aimFrom = (b: Bot, to: Vector3) => to.clone().sub(new Vector3(b.pos.x, b.pos.y + profileOf(b).radius * 0.4, b.pos.z)).normalize();

const SCENARIOS: Scenario[] = [
  {
    name: 'pendulum fired at the anchor',
    archs: ['strider'],
    tweak: noDrag,
    setup: (w) => placeBot(w, 0, [20, 30, 0]),
    ticks: 240,
    script: (_t, i, w) => {
      i[0].grapple = true;
      i[0].aim.copy(aimFrom(w.bots[0], ANCHOR));
    },
    expects: { grappleLatch: 1 },
  },
  {
    name: 'latch conversion, diving at the anchor',
    archs: ['strider'],
    setup: (w) => placeBot(w, 0, [20, 30, 0], [-20, 0, 0]),
    ticks: 120,
    script: (_t, i, w) => {
      i[0].grapple = true;
      i[0].aim.copy(aimFrom(w.bots[0], ANCHOR));
    },
    expects: { grappleLatch: 1 },
  },
  {
    name: 'reel in (L·r)',
    archs: ['strider'],
    tweak: zeroG,
    setup: (w) => {
      placeBot(w, 0, [20, 30, 0], [0, 0, 10]);
      latchStatic(w, w.bots[0], ANCHOR, -1);
    },
    ticks: 90,
    script: (_t, i) => {
      i[0].grapple = true;
      i[0].reel = 1;
    },
    expects: {},
  },
  {
    name: 'pay out',
    archs: ['strider'],
    tweak: zeroG,
    setup: (w) => {
      placeBot(w, 0, [10, 30, 0], [0, 0, 12]);
      latchStatic(w, w.bots[0], ANCHOR, -1);
    },
    ticks: 90,
    script: (_t, i) => {
      i[0].grapple = true;
      i[0].reel = -1;
    },
    expects: {},
  },
  {
    name: 'short reel, then let go',
    archs: ['strider'],
    tweak: (t) => (t.movement.gravity = 0),
    setup: (w) => {
      placeBot(w, 0, [20, 30, 0]);
      latchStatic(w, w.bots[0], ANCHOR, -1);
    },
    ticks: 60,
    script: (t, i) => {
      i[0].grapple = t < 10;
      i[0].reel = t < 6 ? 1 : 0;
    },
    expects: { grappleRelease: 1 },
  },
  {
    name: 'slingshot release',
    archs: ['strider'],
    setup: (w) => {
      placeBot(w, 0, [0, 20, 0], [20, 0, 0]);
      latchStatic(w, w.bots[0], ANCHOR, -1);
    },
    ticks: 120,
    script: (t, i) => (i[0].grapple = t < 50),
    expects: { grappleRelease: 1 },
  },
  {
    name: 'a Valkyrie reels an Anvil in',
    archs: ['valkyrie', 'anvil'],
    tweak: (t) => (t.movement.gravity = 0),
    setup: (w) => {
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -20]);
    },
    ticks: 120,
    script: (_t, i, w) => {
      i[0].grapple = true;
      i[0].reel = 1;
      i[0].aim.copy(aimFrom(w.bots[0], w.bots[1].pos));
    },
    expects: { grappleLatch: 1 },
  },
  {
    name: 'EMP Cable-Snap',
    archs: ['strider', 'strider'],
    tweak: (t) => (t.movement.gravity = 0),
    setup: (w) => {
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -15]);
    },
    ticks: 60,
    script: (t, i, w) => {
      i[0].grapple = true;
      i[0].aim.copy(aimFrom(w.bots[0], w.bots[1].pos));
      i[1].defense = t === 21;
    },
    expects: { grappleLatch: 1, cableSnap: 1 },
  },
  {
    name: 'a hook homing on a dodging bot misses',
    archs: ['strider', 'strider'],
    tweak: (t) => (t.movement.gravity = 0),
    setup: (w) => {
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -40]);
    },
    ticks: 40,
    script: (t, i, w) => {
      i[0].grapple = true;
      i[0].aim.copy(aimFrom(w.bots[0], w.bots[1].pos));
      i[1].dodge = t === 15;
    },
    expects: { grappleMiss: 1 },
  },
  {
    name: 'RT tapped at the floor while running (surface latches)',
    archs: ['strider'],
    setup: (w) => placeBot(w, 0, [-80, 1.1, 120]),
    ticks: 480,
    script: (t, i, w) => {
      const b = w.bots[0];
      i[0].move.set(0, 0, -1);
      i[0].grapple = t % 30 < 6;
      i[0].aim.copy(aimFrom(b, new Vector3(b.pos.x, 0, b.pos.z - 4)));
    },
    expects: { grappleLatch: 16, grappleRelease: 16 },
  },
  {
    name: 'a 300-tick two-bot script (fire, reel, mace, jets, defence, release)',
    archs: ['strider', 'anvil'],
    setup: (w) => {
      placeBot(w, 0, [10, 1.1, 0]);
      placeBot(w, 1, [-10, 1.1, 0]);
    },
    ticks: 300,
    script: (t, i, w) => {
      const [a, b] = w.bots;
      i[0].move.set(Math.sin(t * 0.05), 0, Math.cos(t * 0.04));
      i[1].move.set(-Math.cos(t * 0.03), 0, Math.sin(t * 0.06));
      i[0].jet = t % 50 === 3;
      i[1].jet = t % 70 === 9;
      i[0].grapple = (t > 10 && t < 120) || (t > 160 && t < 260);
      i[0].aim.copy(t < 140 ? aimFrom(a, b.pos) : aimFrom(a, ANCHOR));
      i[0].reel = t % 60 < 30 ? 1 : -0.5;
      i[1].grapple = t > 40 && t < 200;
      i[1].aim.copy(aimFrom(b, ANCHOR));
      i[1].reel = t > 100 ? 1 : 0;
      i[0].mace = t % 40 > 30;
      i[1].mace = t % 55 > 45;
      i[1].defense = t === 150;
    },
    expects: { grappleLatch: 3, maceSwing: 10 },
  },
  {
    name: 'a launched bot breaks the barrier a cable is anchored on',
    archs: ['strider', 'strider'],
    setup: (w) => {
      placeBot(w, 1, [8, 12, -40]);
      latchStatic(w, w.bots[1], new Vector3(8, 5, -59.7), 1);
      placeBot(w, 0, [-4, 5, -45], [0, 0, -34]);
      w.bots[0].launched = true;
      w.bots[0].hitstun = 0.5;
    },
    ticks: 60,
    script: (_t, i) => (i[1].grapple = true),
    expects: { barrierBreak: 1, grappleRelease: 1 },
  },
  {
    name: 'a ring-out cuts the cable to the bot that falls',
    archs: ['strider', 'strider'],
    tweak: (t) => (t.movement.gravity = 0),
    setup: (w) => {
      placeBot(w, 0, [0, 20, 0]);
      placeBot(w, 1, [0, 20, -15]);
      latchBot(w, w.bots[0], w.bots[1]);
    },
    ticks: 40,
    script: (t, i, w) => {
      i[0].grapple = true;
      if (t === 20) {
        // Both moved to the edge, 15 m apart (the cable stays straight): bot 1 is past the blast radius.
        placeBot(w, 0, [0, 20, -140]);
        placeBot(w, 1, [0, 20, -155]);
      }
    },
    expects: { ringOut: 1, grappleRelease: 1 },
  },
  {
    name: 'a crane-anchor swing in the scrapyard',
    yard: true,
    archs: ['strider'],
    setup: (w) => placeBot(w, 0, [30, 12, 30]),
    ticks: 200,
    script: (_t, i, w) => {
      i[0].grapple = true;
      const a = (3 * Math.PI) / 8;
      i[0].aim.copy(aimFrom(w.bots[0], new Vector3(28.6 * Math.cos(a), 31.8, 28.6 * Math.sin(a))));
    },
    expects: { grappleLatch: 1 },
  },
];

function runScenario(s: Scenario, wrap: boolean) {
  const w = makeW(s.yard ? scrapyardGreybox() : testFloor(), s.archs, (t) => {
    s.tweak?.(t);
    t.grapple.wrap = wrap;
  });
  s.setup?.(w);
  const intents = w.bots.map(() => neutralIntent());
  const frames: string[] = [legacyJSON(w)];
  const counts: Record<string, number> = {};
  for (let n = 0; n < s.ticks; n++) {
    for (const it of intents) {
      it.jet = it.dash = it.grapple = it.mace = it.defense = it.dodge = false;
      it.reel = 0;
      it.move.set(0, 0, 0);
    }
    s.script?.(n, intents, w);
    w.step(intents);
    for (const e of w.events) counts[e.type] = (counts[e.type] ?? 0) + 1;
    frames.push(legacyJSON(w));
  }
  return { frames, counts };
}

describe('W02 compat probe: cables that never touch geometry are bit-identical with wrapping on or off', () => {
  for (const s of SCENARIOS) {
    it(s.name, () => {
      const off = runScenario(s, false);
      const on = runScenario(s, true);
      expect(on.counts.cableWrap ?? 0).toBe(0);
      for (const [type, n] of Object.entries(s.expects)) expect(on.counts[type] ?? 0, type).toBeGreaterThanOrEqual(n);
      let firstDiff = -1;
      for (let i = 0; i < off.frames.length && firstDiff < 0; i++) if (off.frames[i] !== on.frames[i]) firstDiff = i;
      expect(firstDiff).toBe(-1);
    });
  }
});

// ------------------------------------------------------------------------------------------------ W03

/** A Strider at 30 m/s past the pillar, latched 3 cm off its side, RT held. */
function tetherball(tweak?: (t: Tuning) => void, reel = 0, ticks = TICK_RATE * 3) {
  resetCableWrapStats();
  const w = makeW(pillarArena(), ['strider'], (t) => {
    zeroG(t);
    tweak?.(t);
  });
  const bot = w.bots[0];
  placeBot(w, 0, [3.53, 10, 16], [-30, 0, 0]);
  latchStatic(w, bot, new Vector3(3.53, 10, 0), 0);
  const r = {
    w,
    bot,
    latchedTicks: 0,
    maxViolation: 0,
    minClear: Infinity,
    blocked: 0,
    maxPivots: 0,
    nonArc: 0,
    minSpeed: Infinity,
    wp0: pivotOmega(w, bot),
    maxPivotOmega: 0,
    releasedAt: -1,
    releaseSpeed: 0,
    minClearAfter: Infinity,
    events: [] as SimEvent[],
  };
  r.events = runE(
    w,
    ticks,
    (_t, i) => {
      i[0].grapple = true;
      i[0].reel = reel;
    },
    () => {
      const g = bot.grapple;
      if (g.phase !== 'latched') {
        if (r.releasedAt < 0) {
          r.releasedAt = w.tick;
          r.releaseSpeed = bot.vel.length();
        }
        if (w.tick - r.releasedAt <= 120) r.minClearAfter = Math.min(r.minClearAfter, hClear(bot, 3.5));
        return;
      }
      r.latchedTicks++;
      r.maxViolation = Math.max(r.maxViolation, pathLength(w, bot) - g.length);
      r.minClear = Math.min(r.minClear, hClear(bot, 3.5));
      if (!ropeClear(w, bot)) r.blocked++;
      r.maxPivots = Math.max(r.maxPivots, g.pivots.length);
      r.nonArc += g.pivots.filter((p) => p.kind !== 1).length;
      r.minSpeed = Math.min(r.minSpeed, bot.vel.length());
      r.maxPivotOmega = Math.max(r.maxPivotOmega, pivotOmega(w, bot));
    },
  );
  return r;
}

describe('W03 tetherball: a cable wound round a pillar spins the bot up and flings it', () => {
  it('winds as one arc, keeps its speed, spins up about 3x and flings tangentially with the slingshot', () => {
    const r = tetherball();
    const rel = ofType(r.events, 'grappleRelease');
    expect(r.maxPivots).toBe(1);
    expect(r.nonArc).toBe(0);
    expect(r.blocked).toBe(0);
    expect(r.maxViolation).toBeLessThan(0.05);
    expect(r.minSpeed).toBeGreaterThanOrEqual(29.5);
    expect(rel).toHaveLength(1);
    expect(rel[0]).toMatchObject({ slingshot: true, fling: true });
    expect(r.releasedAt).toBeGreaterThanOrEqual(115);
    expect(r.releasedAt).toBeLessThanOrEqual(150);
    expect(r.releaseSpeed).toBeGreaterThanOrEqual(32.5);
    expect(r.releaseSpeed).toBeLessThanOrEqual(35.5);
    expect(r.maxPivotOmega).toBeGreaterThanOrEqual(2.5 * r.wp0);
    expect(r.minClearAfter).toBeGreaterThanOrEqual(0.3);
  });

  it('with wrapAutoFling off it clutches instead: no release, and the bot stays clear of the pillar', () => {
    const r = tetherball((t) => (t.grapple.wrapAutoFling = false));
    expect(ofType(r.events, 'grappleRelease')).toHaveLength(0);
    expect(r.bot.grapple.phase).toBe('latched');
    expect(r.blocked).toBe(0);
    expect(cableWrapStats.clutch).toBeGreaterThan(0);
    // The clutch holds the free cable at R + bot radius + wrapFlingMargin: a bot flying at right angles to it
    // passes the axis at that distance, so the margin is the closest it gets.
    expect(r.minClear).toBeGreaterThanOrEqual(r.w.tuning.grapple.wrapFlingMargin - 0.05);
  });
});

// ------------------------------------------------------------------------------------------------ W04

/** Runs a Strider round a pillar of radius R with RT held (until `holdUntil`) and `reel`; times the fling. */
function flingRun(w: World, R: number, reel: number, ticks: number, aim?: Vector3, holdUntil = 1e9) {
  const bot = w.bots[0];
  const r = { latched: -1, relTick: -1, relSpeed: 0, fling: false, minLatched: Infinity, minSpeedLatched: Infinity, minAfter: Infinity, impacts: 0, blocked: 0, fires: 0 };
  const events = runE(
    w,
    ticks,
    (t, i) => {
      i[0].grapple = t < holdUntil;
      i[0].reel = reel;
      if (aim) i[0].aim.copy(aim);
    },
    () => {
      for (const e of w.events) if (e.type === 'grappleRelease' && r.relTick < 0) r.fling = e.fling;
      if (bot.grapple.phase === 'latched') {
        if (r.latched < 0) r.latched = w.tick;
        r.minLatched = Math.min(r.minLatched, hClear(bot, R));
        r.minSpeedLatched = Math.min(r.minSpeedLatched, bot.vel.length());
        if (!ropeClear(w, bot)) r.blocked++;
        return;
      }
      if (r.latched > 0 && r.relTick < 0) {
        r.relTick = w.tick;
        r.relSpeed = bot.vel.length();
      }
      if (r.relTick > 0 && w.tick - r.relTick <= 120) r.minAfter = Math.min(r.minAfter, hClear(bot, R));
    },
  );
  r.impacts = ofType(events, 'wallImpact').length;
  r.fires = ofType(events, 'grappleFire').length;
  return r;
}

describe('W04 fling under reel: winding in round a pillar flings clear of it', () => {
  for (const reel of [0.5, 1]) {
    it(`pillar (zero g) and scrapyard reactor (gravity, a real shot), reel ${reel}`, () => {
      const pillar = makeW(pillarArena(), ['strider'], zeroG);
      placeBot(pillar, 0, [3.53, 10, 16], [-30, 0, 0]);
      latchStatic(pillar, pillar.bots[0], new Vector3(3.53, 10, 0), 0);
      const a = flingRun(pillar, 3.5, reel, TICK_RATE * 4);
      const yard = makeW(scrapyardGreybox(), ['strider']);
      placeBot(yard, 0, [0, 12, 14], [-34, 0, 0]);
      const b = flingRun(yard, 3.5, reel, TICK_RATE * 4, new Vector3(0, 0, -1), 230);
      for (const r of [a, b]) {
        expect(r.latched).toBeGreaterThan(-1);
        expect(r.fling).toBe(true);
        expect(r.relTick - r.latched).toBeGreaterThanOrEqual(30);
        expect(r.relTick - r.latched).toBeLessThanOrEqual(70);
        expect(r.impacts).toBe(0);
        expect(r.blocked).toBe(0);
        expect(r.minLatched).toBeGreaterThanOrEqual(1.0);
        expect(r.minAfter).toBeGreaterThanOrEqual(0.25);
        expect(r.relSpeed).toBeGreaterThanOrEqual(44);
        expect(r.relSpeed).toBeLessThanOrEqual(66);
      }
      // RT stays held after the fling: it does not fire again on its own (fire is edge-triggered).
      expect(b.fires).toBe(1);
    });
  }

  it('at the speed cap the fling goes a tick early instead of being blocked (45 m/s from 24 m, reel 1)', () => {
    resetCableWrapStats();
    const w = makeW(pillarArena(), ['strider'], zeroG);
    placeBot(w, 0, [3.53, 10, 24], [-45, 0, 0]);
    latchStatic(w, w.bots[0], new Vector3(3.53, 10, 0), 0);
    const r = flingRun(w, 3.5, 1, TICK_RATE * 4);
    // Waiting for the free cable to drop below the floor lost 0.56 m in one tick at 75 m/s: the exit was
    // blocked for 6 ticks and the bot hit the pillar before it got away.
    expect(r.fling).toBe(true);
    expect(cableWrapStats.flingBlocked).toBe(0);
    expect(r.impacts).toBe(0);
    expect(r.minLatched).toBeGreaterThanOrEqual(1.0);
    expect(r.minAfter).toBeGreaterThanOrEqual(0.25);
  });
});

// ------------------------------------------------------------------------------------------------ W05

describe('W05 unwind: reversing the orbit unwinds the arc and lets go of the pillar, with no flicker', () => {
  it('wound past 90 degrees, then unwound to a straight cable within 200 ticks; one wrap, one unwrap', () => {
    const w = makeW(pillarArena(), ['strider'], (t) => {
      zeroG(t);
      t.grapple.wrapAutoFling = false;
    });
    const bot = w.bots[0];
    placeBot(w, 0, [3.53, 10, 16], [-30, 0, 0]);
    latchStatic(w, bot, new Vector3(3.53, 10, 0), 0);
    const ev1 = runE(w, 100, holdRT);
    const p0 = bot.grapple.pivots[0];
    const wound = p0 ? p0.sigma * (p0.phiOut - p0.phiIn) : 0;
    bot.vel.multiplyScalar(-1);
    let rises = 0;
    let popped = -1;
    let prev = bot.grapple.pivots.length;
    const ev2 = runE(w, 200, holdRT, () => {
      const n = bot.grapple.pivots.length;
      if (n > prev) rises++;
      if (n === 0 && popped < 0) popped = w.tick - 100;
      prev = n;
    });
    const wraps = ofType([...ev1, ...ev2], 'cableWrap').map((e) => e.wrapped);
    expect(wound).toBeGreaterThan(Math.PI / 2);
    expect(rises).toBe(0);
    expect(popped).toBeGreaterThan(0);
    expect(popped).toBeLessThanOrEqual(200);
    expect(wraps).toEqual([true, false]);
  });
});

// ------------------------------------------------------------------------------------------------ W06

describe('W06 barge edge: a bot swinging off the side of a barge bends the cable over the edge, which slides', () => {
  it('one or more edge pivots, never through the barge, the pivot slides along the edge', () => {
    const w = makeW(bargeArena(), ['strider']);
    const bot = w.bots[0];
    placeBot(w, 0, [8, 2.5, 0], [0, 0, 6]);
    latchStatic(w, bot, new Vector3(-3, 1.03, 0), 0);
    let blocked = 0;
    let maxViol = 0;
    let maxPiv = 0;
    let zMin = Infinity;
    let zMax = -Infinity;
    runE(w, TICK_RATE * 4, holdRT, () => {
      const g = bot.grapple;
      if (g.phase !== 'latched') return;
      if (!ropeClear(w, bot)) blocked++;
      maxViol = Math.max(maxViol, pathLength(w, bot) - g.length);
      maxPiv = Math.max(maxPiv, g.pivots.length);
      if (g.pivots.length) {
        zMin = Math.min(zMin, g.pivots[0].a.z);
        zMax = Math.max(zMax, g.pivots[0].a.z);
      }
    });
    expect(maxPiv).toBeGreaterThanOrEqual(1);
    expect(blocked).toBe(0);
    expect(maxViol).toBeLessThan(0.05);
    expect(zMax - zMin).toBeGreaterThan(0.5);
  });
});

// ------------------------------------------------------------------------------------------------ W07

describe('W07 thin pole: a 45 m/s swing past a 0.2 m pole wraps instead of tunnelling', () => {
  it('a pivot on the pole within 12 ticks, never through it', () => {
    resetCableWrapStats();
    const w = makeW(bargeArena(), ['strider'], zeroG);
    const bot = w.bots[0];
    placeBot(w, 0, [31.1, 10, 10], [-45, 0, 0]);
    latchStatic(w, bot, new Vector3(30.5, 10, -30), -1);
    let blocked = 0;
    let onPole = -1;
    runE(w, 12, holdRT, () => {
      if (bot.grapple.phase === 'latched' && !ropeClear(w, bot)) blocked++;
      if (onPole < 0 && bot.grapple.pivots.some((p) => p.collider === 2)) onPole = w.tick;
    });
    expect(onPole).toBeGreaterThan(0);
    expect(blocked).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ W08 - W10

/** Bot 0 latched onto bot 1 across the pillar. */
function pulley(archs: ArchetypeId[], aPos: [number, number, number], bPos: [number, number, number], aVel: [number, number, number], bVel: [number, number, number]) {
  resetCableWrapStats();
  const w = makeW(pillarArena(), archs, (t) => (t.movement.gravity = 0));
  placeBot(w, 0, aPos, aVel);
  placeBot(w, 1, bPos, bVel);
  latchBot(w, w.bots[0], w.bots[1]);
  return w;
}

function watchCable(w: World, owner: Bot, rival: Bot) {
  const r = { firstWrap: -1, maxViol: 0, blocked: 0, maxPiv: 0, minGapB: Infinity, latchedTicks: 0 };
  const each = () => {
    const g = owner.grapple;
    if (g.phase !== 'latched') return;
    r.latchedTicks++;
    r.maxViol = Math.max(r.maxViol, pathLength(w, owner) - g.length);
    if (!ropeClear(w, owner)) r.blocked++;
    r.maxPiv = Math.max(r.maxPiv, g.pivots.length);
    if (r.firstWrap < 0 && g.pivots.length) r.firstWrap = w.tick;
    r.minGapB = Math.min(r.minGapB, hClear(rival, 3.5));
  };
  return { r, each };
}

describe('W08-W10 bot-to-bot cables round a pillar', () => {
  it('W08 pulley: the cable wraps, the pulley holds, and reeling in drags the rival onto the pillar', () => {
    const w = pulley(['anvil', 'valkyrie'], [8, 10, 6], [-8, 10, 6], [0, 0, 0], [0, 0, -12]);
    const [A, B] = w.bots;
    const { r, each } = watchCable(w, A, B);
    runE(
      w,
      TICK_RATE * 2,
      (t, i) => {
        i[0].grapple = true;
        i[0].reel = t > 40 ? 1 : 0;
      },
      each,
    );
    expect(r.firstWrap).toBeGreaterThanOrEqual(30);
    expect(r.firstWrap).toBeLessThanOrEqual(70);
    expect(A.grapple.phase).toBe('latched');
    expect(r.blocked).toBe(0);
    expect(r.maxViol).toBeLessThan(0.08);
    expect(r.minGapB).toBeGreaterThan(-0.1);
    expect(r.minGapB).toBeLessThan(0.1);
  });

  it('W09 crossing: both ends pass opposite sides of the pillar (one bilinear sweep)', () => {
    const w = pulley(['valkyrie', 'anvil'], [7, 10, 8], [-7, 10, 8], [0, 0, -14], [0, 0, -10]);
    const [A, B] = w.bots;
    const { r, each } = watchCable(w, A, B);
    runE(w, TICK_RATE, holdRT, each);
    expect(r.maxPiv).toBe(1);
    expect(r.blocked).toBe(0);
    expect(r.maxViol).toBeLessThan(0.08);
  });

  it('W10 bot cables never fling: 4 s of winding in at 30 m/s keeps the cable latched', () => {
    const w = pulley(['strider', 'anvil'], [8, 10, 6], [-8, 10, 6], [0, 0, -30], [0, 0, 0]);
    const [A, B] = w.bots;
    const { r, each } = watchCable(w, A, B);
    const events = runE(
      w,
      TICK_RATE * 4,
      (_t, i) => {
        i[0].grapple = true;
        i[0].reel = 1;
      },
      each,
    );
    expect(ofType(events, 'grappleRelease')).toHaveLength(0);
    expect(A.grapple.phase).toBe('latched');
    expect(r.maxViol).toBeLessThan(0.05);
    expect(r.blocked).toBe(0);
    expect(cableWrapStats.flings).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ W11

describe('W11 posts: a square post flings like a pillar; a long wall does not', () => {
  const postArena = () => arenaDef('post', [{ shape: 'box', center: [0, 5, 0], half: [1.2, 25, 1.2], tag: 'tower' }, FLOOR]);
  const R = Math.hypot(1.2, 1.2);
  function postRun(reel: number) {
    const w = makeW(postArena(), ['strider'], zeroG);
    placeBot(w, 0, [1.23, 10, 16], [-30, 0, 0]);
    latchStatic(w, w.bots[0], new Vector3(1.23, 10, 0), 0);
    return flingRun(w, R, reel, TICK_RATE * 4);
  }

  it('reel 0: the cable winds round the post and flings at about 2.3 s, keeping its speed', () => {
    const r = postRun(0);
    expect(r.fling).toBe(true);
    // A post keeps one side more free cable than a pillar, so the fling comes one corner sooner (tick 280).
    expect(r.relTick).toBeGreaterThanOrEqual(250);
    expect(r.relTick).toBeLessThanOrEqual(310);
    expect(r.relSpeed).toBeGreaterThanOrEqual(31);
    expect(r.relSpeed).toBeLessThanOrEqual(36);
    expect(r.minSpeedLatched).toBeGreaterThan(27);
    expect(r.minLatched).toBeGreaterThanOrEqual(1.0);
    expect(r.minAfter).toBeGreaterThanOrEqual(0.5);
    expect(r.impacts).toBe(0);
    expect(r.blocked).toBe(0);
  });

  it('reel 1: it flings within about half a second, well clear of the post', () => {
    const r = postRun(1);
    expect(r.fling).toBe(true);
    expect(r.relTick).toBeGreaterThanOrEqual(40);
    expect(r.relTick).toBeLessThanOrEqual(66);
    // Without the post's extra side the third corner left 1.5 m of free cable at 72 m/s: the fling was
    // blocked, the clutch let the cable go slack and the bot ground into the post.
    expect(r.minLatched).toBeGreaterThanOrEqual(1.0);
    expect(r.minAfter).toBeGreaterThanOrEqual(0.5);
    expect(r.impacts).toBe(0);
    expect(r.blocked).toBe(0);
  });

  it('a grid of swings round the post (two weights, reel 0 to 1, 6 to 24 m, 15 to 45 m/s) never grinds into it', () => {
    const agg = { runs: 0, flings: 0, impacts: 0, flingBlocked: 0, blocked: 0, minAfter: Infinity };
    for (const arch of ['strider', 'anvil'] as ArchetypeId[]) {
      for (const reel of [0, 0.5, 1]) {
        for (const dist of [6, 10, 16, 24]) {
          for (const speed of [15, 30, 45]) {
            resetCableWrapStats();
            const w = makeW(postArena(), [arch], zeroG);
            placeBot(w, 0, [1.23, 10, dist], [-speed, 0, 0]);
            latchStatic(w, w.bots[0], new Vector3(1.23, 10, 0), 0);
            const r = flingRun(w, R, reel, TICK_RATE * 4);
            agg.runs++;
            if (r.fling) {
              agg.flings++;
              agg.minAfter = Math.min(agg.minAfter, r.minAfter);
            }
            agg.impacts += r.impacts;
            agg.flingBlocked += cableWrapStats.flingBlocked;
            agg.blocked += r.blocked;
          }
        }
      }
    }
    expect(agg.flings).toBeGreaterThan(40);
    expect(agg.impacts).toBe(0);
    expect(agg.flingBlocked).toBe(0);
    expect(agg.blocked).toBe(0);
    expect(agg.minAfter).toBeGreaterThanOrEqual(0.5);
  });

  it('the end of a long wall bends the cable without paying any out (no clutch, no fling)', () => {
    resetCableWrapStats();
    const w = makeW(bargeArena(), ['strider'], zeroG);
    const bot = w.bots[0];
    placeBot(w, 0, [64, 10, 9], [0, 0, -20]);
    latchStatic(w, bot, new Vector3(50, 10, 0), -1);
    const L0 = bot.grapple.length;
    runE(w, 24, holdRT);
    expect(L0).toBeCloseTo(Math.sqrt(277), 9);
    expect(bot.grapple.pivots.length).toBeGreaterThan(0);
    expect(bot.grapple.length).toBe(L0);
    expect(cableWrapStats.clutch).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ W12

describe('W12 rim: a cable over the top of a short post slides round its rim and comes off', () => {
  it('a RIM pivot forms and lifts off; the bot swings through to the far side', () => {
    const w = makeW(arenaDef('rim', [{ shape: 'cylinder', center: [0, 10, 0], radius: 1.5, halfHeight: 4, tag: 'post' }, FLOOR]), ['strider'], noDrag);
    const bot = w.bots[0];
    placeBot(w, 0, [8, 16, 0.2], [0, 0, 2.5]);
    latchStatic(w, bot, new Vector3(-8, 16, 0), -1);
    let blocked = 0;
    let maxViol = 0;
    let rimTicks = 0;
    let rimOff = -1;
    runE(w, TICK_RATE * 3, holdRT, () => {
      const g = bot.grapple;
      if (g.phase !== 'latched') return;
      if (!ropeClear(w, bot)) blocked++;
      maxViol = Math.max(maxViol, pathLength(w, bot) - g.length);
      const hasRim = g.pivots.some((p) => p.kind === 2);
      if (hasRim) rimTicks++;
      else if (rimTicks > 0 && rimOff < 0) rimOff = w.tick;
    });
    expect(rimTicks).toBeGreaterThan(0);
    expect(rimOff).toBeGreaterThan(0);
    expect(bot.pos.x).toBeLessThan(-15);
    expect(blocked).toBe(0);
    expect(maxViol).toBeLessThan(0.01);
  });
});

// ------------------------------------------------------------------------------------------------ W13 - W14

describe('W13-W14 static exactness: a slack cable dragged over a box', () => {
  const boxArena = () => arenaDef('box', [{ shape: 'box', center: [0, 0, 0], half: [2, 1, 3], tag: 'box' }, FLOOR]);

  /** Moves the bot kinematically to `to`, at most 0.1 m a tick, RT held; `each` sees every tick. */
  function dragTo(w: World, to: Vector3, each?: () => void) {
    const bot = w.bots[0];
    const from = bot.pos.clone();
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / 0.1));
    const at = new Vector3();
    for (let k = 1; k <= n; k++) {
      at.lerpVectors(from, to, k / n);
      bot.pos.copy(at);
      bot.vel.set(0, 0, 0);
      runE(w, 1, holdRT);
      bot.pos.copy(at); // nothing else moves it: the cable is slack
      each?.();
    }
  }

  function setup() {
    resetCableWrapStats();
    const w = makeW(boxArena(), ['strider'], zeroG);
    const bot = w.bots[0];
    placeBot(w, 0, [-2.5, 6, 0]);
    latchStatic(w, bot, new Vector3(-2, 0, 0), 0);
    bot.grapple.length = 40;
    return { w, bot };
  }

  it('W13 two edge pivots, the exact path over them, unwrapped in reverse order, and no pops', () => {
    const { w, bot } = setup();
    const events: SimEvent[] = [];
    w.on((e) => events.push(e));
    let prevPath = pathLength(w, bot);
    let prevPos = bot.pos.clone();
    let worstPop = -Infinity;
    const track = () => {
      const p = pathLength(w, bot);
      worstPop = Math.max(worstPop, Math.abs(p - prevPath) - bot.pos.distanceTo(prevPos));
      prevPath = p;
      prevPos = bot.pos.clone();
    };
    dragTo(w, new Vector3(4, 6, 0), track);
    dragTo(w, new Vector3(4, -5, 0), track);
    const pv = bot.grapple.pivots;
    const e = WRAP_EPS * Math.SQRT1_2;
    const q = bot.grapple.anchorQ;
    const e1 = new Vector3(-2 - e, 1 + e, 0);
    const e2 = new Vector3(2 + e, 1 + e, 0);
    const expected = q.distanceTo(e1) + e1.distanceTo(e2) + e2.distanceTo(bot.pos);
    expect(pv.map((p) => p.kind)).toEqual([0, 0]);
    expect(pv[0].a.distanceTo(e1)).toBeLessThan(1e-6);
    expect(pv[1].a.distanceTo(e2)).toBeLessThan(1e-6);
    expect(Math.abs(pathLength(w, bot) - expected)).toBeLessThan(1e-3);
    expect(expected).toBeCloseTo(11.43, 2);
    // Back the way it came: e2 comes off first, then e1.
    dragTo(w, new Vector3(4, 6, 0), track);
    dragTo(w, new Vector3(-2.5, 6, 0), track);
    const offs = ofType(events, 'cableWrap')
      .filter((x) => !x.wrapped)
      .map((x) => x.point.x > 0);
    expect(bot.grapple.pivots).toHaveLength(0);
    expect(offs).toEqual([true, false]);
    expect(worstPop).toBeLessThanOrEqual(1e-3);
  });

  it('W14 no jitter: a bot shaking 4 mm a tick right where the cable first wrapped raises at most one more event', () => {
    const { w, bot } = setup();
    let firstAt: Vector3 | null = null;
    let wraps = 0;
    w.onType('cableWrap', () => {
      wraps++;
      firstAt ??= bot.pos.clone();
    });
    const target = new Vector3(4, 6, 0);
    while (!firstAt && bot.pos.x < 4) dragTo(w, bot.pos.clone().add(target.clone().sub(bot.pos).setLength(0.1)));
    expect(firstAt).not.toBeNull();
    const base = (firstAt as unknown as Vector3).clone();
    const before = wraps;
    for (let k = 0; k < 120; k++) {
      const s = k % 2 ? 0.004 : -0.004;
      const p = base.clone().add(new Vector3(s, -s, 0));
      bot.pos.copy(p);
      bot.vel.set(0, 0, 0);
      runE(w, 1, holdRT);
      bot.pos.copy(p);
    }
    expect(wraps - before).toBeLessThanOrEqual(1);
  });
});

// ------------------------------------------------------------------------------------------------ W15

describe('W15 hook flight: a cable that crossed the pillar while the hook flew starts wrapped', () => {
  it('latches with one pivot at the path length (no yank), never through the pillar', () => {
    const def = pillarArena();
    def.anchors = [[6, 10, -30]];
    const w = makeW(def, ['strider'], zeroG);
    const bot = w.bots[0];
    placeBot(w, 0, [-8, 10, 10], [40, 0, 0]);
    const aim = new Vector3(14, 0, -40).normalize();
    let latchTick = -1;
    let pivAtLatch = -1;
    let latchLength = 0;
    let pathAtLatch = 0;
    let vrBefore = 0;
    let vrAfter = 0;
    const vPre = new Vector3();
    w.onType('grappleLatch', (e) => {
      latchTick = w.tick;
      pivAtLatch = bot.grapple.pivots.length;
      latchLength = e.length;
      pathAtLatch = pathLength(w, bot);
      const pv = bot.grapple.pivots;
      const u = bot.pos.clone().sub(pv.length ? pv[pv.length - 1].b : bot.grapple.point).normalize();
      vrBefore = vPre.dot(u);
      vrAfter = bot.vel.dot(u);
    });
    let blocked = 0;
    let maxViol = 0;
    runE(
      w,
      60,
      (t, i) => {
        vPre.copy(bot.vel);
        i[0].grapple = true;
        if (t === 0) i[0].aim.copy(aim);
      },
      () => {
        if (bot.grapple.phase !== 'latched') return;
        if (!ropeClear(w, bot)) blocked++;
        maxViol = Math.max(maxViol, pathLength(w, bot) - bot.grapple.length);
      },
    );
    expect(latchTick).toBeGreaterThanOrEqual(20);
    expect(latchTick).toBeLessThanOrEqual(28);
    expect(pivAtLatch).toBe(1);
    expect(Math.abs(latchLength - pathAtLatch)).toBeLessThan(1e-6);
    expect(blocked).toBe(0);
    expect(maxViol).toBeLessThan(0.05);
    expect(Math.abs(vrAfter)).toBeLessThanOrEqual(Math.sqrt(0.4) * Math.abs(vrBefore) + 0.01);
  });
});

// ------------------------------------------------------------------------------------------------ W16

describe('W16 barriers: a broken barrier lets go of the cables anchored on it and drops the bends round it', () => {
  /** The barge arena plus a second pole just past the guard's end (collider 4); bot 0 swings round the guard. */
  function guardSetup(extraBots: ArchetypeId[] = []) {
    resetCableWrapStats();
    const def = bargeArena();
    def.colliders.push({ shape: 'box', center: [62.5, 10, 4.28], half: [0.15, 6, 0.15], tag: 'pole2' });
    const w = makeW(def, ['strider', ...extraBots], zeroG);
    const bot = w.bots[0];
    placeBot(w, 0, [64, 10, 9], [0, 0, -20]);
    latchStatic(w, bot, new Vector3(50, 10, 0), -1);
    return { w, bot };
  }

  it('(a) the bends round the broken guard are swept again: the cable re-wraps on the pole behind it', () => {
    const { w, bot } = guardSetup();
    runE(w, 24, holdRT);
    const before = bot.grapple.pivots.map((p) => p.collider);
    w.broken[3] = true;
    dropPivotsOnCollider(w, 3);
    const after = bot.grapple.pivots.map((p) => p.collider);
    let blocked = 0;
    let latched = 0;
    const events = runE(w, 30, holdRT, () => {
      if (bot.grapple.phase !== 'latched') return;
      latched++;
      if (!ropeClear(w, bot)) blocked++;
    });
    const rel = ofType(events, 'grappleRelease');
    expect(before).toEqual([3, 3]);
    expect(after).toEqual([4]);
    expect(latched).toBeGreaterThan(0);
    expect(blocked).toBe(0);
    // The pole is a 0.3 m post 2 m from the bot: the cable winds round it and flings the bot (no drop).
    expect(rel.every((e) => e.fling)).toBe(true);
  });

  it('(b) a launched bot breaks the guard: the cable anchored on it is let go, the one bent round it stays', () => {
    const { w, bot } = guardSetup(['strider', 'strider']);
    const [, anchored, breaker] = w.bots;
    placeBot(w, 1, [66, 10, -5.5]);
    latchStatic(w, anchored, new Vector3(60.3, 10, -5.5), 3);
    placeBot(w, 2, [20, 10, -40]);
    runE(w, 24, (_t, i) => (i[0].grapple = i[1].grapple = true));
    expect(bot.grapple.pivots.map((p) => p.collider)).toContain(3);
    placeBot(w, 2, [55, 10, -2], [34, 0, 0]);
    breaker.launched = true;
    breaker.hitstun = 0.5;
    const events = runE(w, 30, (_t, i) => (i[0].grapple = i[1].grapple = true));
    const breaks = ofType(events, 'barrierBreak');
    const rel = ofType(events, 'grappleRelease');
    expect(breaks).toHaveLength(1);
    expect(rel.filter((e) => e.bot === anchored.id)).toEqual([expect.objectContaining({ slingshot: false, fling: false })]);
    expect(anchored.grapple.phase).toBe('none');
    expect(bot.grapple.phase).toBe('latched');
    expect(bot.grapple.pivots.map((p) => p.collider)).not.toContain(3);
  });
});

// ------------------------------------------------------------------------------------------------ W17

describe('W17 cleanup: every way a cable ends leaves no pivots behind', () => {
  function wrappedPulley() {
    const w = pulley(['anvil', 'valkyrie'], [8, 10, 6], [-8, 10, 6], [0, 0, 0], [0, 0, -12]);
    runE(w, 80, (t, i) => {
      i[0].grapple = true;
      i[0].reel = t > 40 ? 1 : 0;
    });
    expect(w.bots[0].grapple.pivots.length).toBeGreaterThan(0);
    return w;
  }

  it("the rival's EMP Cable-Snap, a manual release and a respawn all clear the pivots", () => {
    const a = wrappedPulley();
    runE(a, 1, (_t, i) => {
      i[0].grapple = true;
      i[1].defense = true;
    });
    expect(a.bots[0].grapple.phase).toBe('none');
    expect(a.bots[0].grapple.pivots).toEqual([]);
    expect(a.bots[0].grapple.fixedLength).toBe(0);

    const b = wrappedPulley();
    runE(b, 1); // RT let go
    expect(b.bots[0].grapple.phase).toBe('none');
    expect(b.bots[0].grapple.pivots).toEqual([]);
    expect(b.bots[0].grapple.fixedLength).toBe(0);

    const c = wrappedPulley();
    const pivots = c.bots[0].grapple.pivots;
    c.respawnBot(0);
    expect(c.bots[0].grapple.phase).toBe('none');
    expect(c.bots[0].grapple.pivots).toEqual([]);
    expect(c.bots[0].grapple.pivots).toBe(pivots); // cleared in place, like every other array
    expect(c.bots[0].grapple.fixedLength).toBe(0);
  });
});

// ------------------------------------------------------------------------------------------------ W18

describe('W18 energy: keeping the orbit speed never adds energy', () => {
  it('(a) the restored speed never exceeds the speed before the projection; equality where the formula says', () => {
    const rnd = mulberry32(0x5eed);
    let worst = -Infinity;
    for (let k = 0; k < 10_000; k++) {
      const vtl = rnd() * 60;
      const vr = rnd() * 30;
      const ell = 0.5 + rnd() * 40;
      const kept = keptOrbitSpeed(vtl, vr, ell);
      worst = Math.max(worst, kept * kept - (vtl * vtl + vr * vr));
      expect(kept).toBeGreaterThanOrEqual(vtl);
      const rot = (vtl * vtl * DT) / ell;
      if (vr >= rot) expect(kept).toBeCloseTo(Math.sqrt(vtl * vtl + rot * rot), 12);
    }
    expect(worst).toBeLessThanOrEqual(1e-9);
  });

  it('(b) a pendulum wrapped over the barge edge never gains energy (zero drag, 5 s)', () => {
    for (const vz of [20, 8]) {
      const w = makeW(bargeArena(), ['strider'], noDrag);
      const bot = w.bots[0];
      placeBot(w, 0, [9, 1.5, 0], [0, 0, vz]);
      latchStatic(w, bot, new Vector3(3, 1.03, 0), -1);
      const g = w.tuning.movement.gravity;
      const E = () => 0.5 * bot.vel.lengthSq() + g * bot.pos.y;
      const E0 = E();
      let maxGain = -Infinity;
      let wrapped = 0;
      runE(w, TICK_RATE * 5, holdRT, () => {
        if (bot.grapple.phase !== 'latched' || !bot.grapple.pivots.length) return;
        wrapped++;
        maxGain = Math.max(maxGain, E() - E0);
      });
      expect(wrapped).toBeGreaterThan(60);
      expect(maxGain).toBeLessThanOrEqual(0.01);
    }
  });
});

// ------------------------------------------------------------------------------------------------ W19

describe('W19 determinism: identical inputs give identical worlds; a snapshot mid-wrap replays bit for bit', () => {
  const script: IntentFn = (t, i) => {
    i[0].grapple = true;
    i[0].reel = t > 60 && t < 120 ? 1 : t > 200 ? -1 : 0;
    i[0].move.set(Math.sin(t * 0.05), 0, Math.cos(t * 0.03));
  };
  function build() {
    const w = makeW(pillarArena(), ['strider', 'anvil']);
    placeBot(w, 0, [3.53, 12, 16], [-25, 2, 0]);
    latchStatic(w, w.bots[0], new Vector3(3.53, 12, 0), 0);
    return w;
  }

  it('two runs match; a restore at tick 40 (wrapped) replays the next 150 ticks exactly', () => {
    const a = build();
    const b = build();
    runE(a, 300, script);
    runE(b, 300, script);
    expect(JSON.stringify(a.snapshot())).toBe(JSON.stringify(b.snapshot()));

    const c = build();
    runE(c, 40, script);
    const snap = c.snapshot();
    expect(snap.bots[0].grapple.pivots.length).toBeGreaterThan(0);
    expect(Object.keys(snap.bots[0].grapple.pivots[0])).toEqual(['kind', 'collider', 'a', 'b', 'normal', 'axis', 'lo', 'hi', 'sigma', 'phiIn', 'phiOut']);
    const tail: IntentFn = (t, i) => script(t + 40, i);
    runE(c, 150, tail);
    const end1 = JSON.stringify(c.snapshot());
    c.restore(snap);
    runE(c, 150, tail);
    expect(JSON.stringify(c.snapshot())).toBe(end1);
  });
});

// ------------------------------------------------------------------------------------------------ W20

describe('W20 fuzz: random swings round boxes, posts and poles (seeded)', () => {
  it(
    '200 runs: no NaN, never through geometry, the pulley holds, gs.point never moves',
    () => {
      const rnd = mulberry32(0x9e3779b9);
      const def = arenaDef('fuzz', [
        { shape: 'box', center: [0, 10, 0], half: [2, 3, 1.5], yaw: 0.6, tag: 'crate' },
        { shape: 'cylinder', center: [9, 10, 4], radius: 1.5, halfHeight: 6, tag: 'post' },
        { shape: 'box', center: [-7, 10, 5], half: [0.15, 7, 0.15], tag: 'pole' },
        { shape: 'box', center: [3, 4, -8], half: [4, 0.6, 1], yaw: -0.3, tag: 'beam' },
        FLOOR,
        { shape: 'cylinder', center: [-4, 16, -6], radius: 0.6, halfHeight: 4, tag: 'post2' },
        { shape: 'box', center: [6, 18, 2], half: [1, 1, 1], yaw: Math.PI / 4, tag: 'cube45' },
        { shape: 'box', center: [-1, 8, 8], half: [2.5, 2, 0.3], breakable: true, tag: 'panel' },
      ]);
      const PANEL = 7;
      const probe = new Arena(def);
      const none = probe.colliders.map(() => false);
      const agg = { runs: 0, botRuns: 0, fired: 0, firedLatched: 0, latchedTicks: 0, wrappedTicks: 0, blocked: 0, maxViolWrapped: 0, nan: 0, maxPiv: 0, pointMoved: 0, breaks: 0, hitstops: 0, wraps: 0, unwraps: 0, resweeps: 0, flings: 0, clutch: 0, overflows: 0, stuckLift: 0 };
      for (let run = 0; run < 200; run++) {
        resetCableWrapStats();
        const vs = () => new Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
        const toBot = rnd() < 0.3;
        const fire = !toBot && rnd() < 0.2;
        const breakAt = rnd() < 0.25 ? Math.floor(rnd() * TICK_RATE * 3) : -1;
        let w: World | null = null;
        let anchor = new Vector3();
        for (let tries = 0; tries < 50 && !w; tries++) {
          anchor = vs().setLength(6 + rnd() * 12).add(new Vector3(0, 12, 0));
          const start = vs().setLength(6 + rnd() * 14).add(anchor);
          const vel = vs().setLength(10 + rnd() * 35);
          const far = new Vector3(rnd() * 80 - 40, -200, rnd() * 80 - 40);
          if (probe.contacts(anchor, 1.3, none, []) || probe.contacts(start, 1.3, none, [])) continue;
          const d = anchor.clone().sub(start);
          if (probe.raycast(start, d.clone().normalize(), d.length(), none)) continue;
          const cand = makeW({ ...def, anchors: fire ? [[anchor.x, anchor.y, anchor.z]] : [] }, ['strider', 'anvil']);
          placeBot(cand, 0, [start.x, start.y, start.z], [vel.x, vel.y, vel.z]);
          if (toBot) {
            const v2 = vs().setLength(rnd() * 20);
            placeBot(cand, 1, [anchor.x, anchor.y, anchor.z], [v2.x, v2.y, v2.z]);
            latchBot(cand, cand.bots[0], cand.bots[1]);
          } else {
            placeBot(cand, 1, [far.x, far.y, far.z]);
            if (!fire) latchStatic(cand, cand.bots[0], anchor, -1);
          }
          w = cand;
        }
        if (!w) continue;
        const world = w;
        agg.runs++;
        if (toBot) agg.botRuns++;
        if (fire) agg.fired++;
        const [bot, other] = world.bots;
        let reel = 0;
        let latchedPoint: Vector3 | null = null;
        let everLatched = false;
        runE(
          world,
          TICK_RATE * 3,
          (t, i) => {
            i[0].grapple = true;
            if (fire) i[0].aim.copy(aimFrom(bot, anchor));
            if (t % 30 === 0) reel = Math.floor(rnd() * 3) - 1;
            i[0].reel = reel;
            i[0].mace = rnd() < 0.03;
            i[1].mace = rnd() < 0.03;
            for (const b of world.bots) {
              if (b.hitstop <= 0 && rnd() < 1 / 240) {
                b.hitstop = 0.05 + rnd() * 0.07;
                agg.hitstops++;
              }
            }
            if (t === breakAt && !world.broken[PANEL]) {
              // What World.collideArena does when a launched bot breaks a barrier.
              world.broken[PANEL] = true;
              for (const b of world.bots) if (b.grapple.phase !== 'none' && b.grapple.collider === PANEL) releaseGrapple(world, b, false);
              dropPivotsOnCollider(world, PANEL);
              agg.breaks++;
            }
          },
          () => {
            if (!Number.isFinite(bot.pos.x + bot.pos.y + bot.pos.z + other.pos.x + other.pos.y + other.pos.z + bot.vel.x + bot.grapple.length)) agg.nan++;
            const g = bot.grapple;
            if (g.phase !== 'latched') {
              latchedPoint = null;
              return;
            }
            everLatched = true;
            if (!latchedPoint) latchedPoint = g.point.clone();
            else if (!latchedPoint.equals(g.point)) agg.pointMoved++;
            agg.latchedTicks++;
            if (!ropeClear(world, bot)) agg.blocked++;
            agg.maxPiv = Math.max(agg.maxPiv, g.pivots.length);
            if (g.pivots.length) {
              agg.wrappedTicks++;
              agg.maxViolWrapped = Math.max(agg.maxViolWrapped, pathLength(world, bot) - g.length);
            }
          },
        );
        if (fire && everLatched) agg.firedLatched++;
        for (const k of ['wraps', 'unwraps', 'resweeps', 'flings', 'clutch', 'overflows', 'stuckLift'] as const) agg[k] += cableWrapStats[k];
      }
      expect(agg.runs).toBeGreaterThan(190);
      expect(agg.nan).toBe(0);
      expect(agg.wraps).toBeGreaterThan(50);
      expect(agg.blocked / agg.latchedTicks).toBeLessThan(1e-3);
      expect(agg.maxViolWrapped).toBeLessThan(0.05);
      expect(agg.maxPiv).toBeLessThanOrEqual(MAX_PIVOTS);
      expect(agg.pointMoved).toBe(0);
    },
    120_000,
  );
});

// ------------------------------------------------------------------------------------------------ W21

/** Four bots wound round the scrapyard reactor (zero g), RT held. */
function woundRoundReactor(wrap: boolean) {
  const w = makeW(scrapyardGreybox(), ['strider', 'valkyrie', 'anvil', 'strider'], (t) => {
    t.movement.gravity = 0;
    t.grapple.wrap = wrap;
  });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const p = new Vector3(Math.cos(a) * 3.53, 6 + i * 4, Math.sin(a) * 3.53);
    const start = p.clone().addScaledVector(new Vector3(-Math.sin(a), 0, Math.cos(a)), 30);
    const vel = new Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(-30);
    placeBot(w, i, [start.x, start.y, start.z], [vel.x, vel.y, vel.z]);
    latchStatic(w, w.bots[i], p, 0);
  }
  return w;
}

describe('W21 query budget: four bots wound round the reactor', () => {
  it('stay within 40 segment queries a tick on average (wall-clock is not asserted)', () => {
    const w = woundRoundReactor(true);
    resetCableWrapStats();
    let wrappedBotTicks = 0;
    runE(
      w,
      TICK_RATE,
      (_t, i) => {
        for (const it of i) it.grapple = true;
      },
      () => (wrappedBotTicks += w.bots.filter((b) => b.grapple.pivots.length > 0).length),
    );
    const queries = cableWrapStats.queries / TICK_RATE;
    expect(wrappedBotTicks).toBeGreaterThan(200);
    expect(queries).toBeLessThanOrEqual(40);
  });
});

// ------------------------------------------------------------------------------------------- adaptations
describe('wrapped cables keep the audit rules', () => {
  it('a wrapped swing counts taut time once a tick and earns the slingshot only after 0.2 s', () => {
    const minTicks = Math.round(defaultTuning().grapple.slingshotMinTaut * TICK_RATE);
    for (const hold of [minTicks - 4, minTicks]) {
      // The taut-time gate alone (the swept-angle gate has its own test below).
      const { w, bot } = tetherball((t) => (t.grapple.slingshotMinSweep = 0), 0, 0);
      runE(w, hold, holdRT);
      expect(bot.grapple.pivots.length).toBe(1);
      expect(bot.grapple.tautTime).toBeCloseTo(hold * DT, 9);
      const events = runE(w, 1);
      const rel = ofType(events, 'grappleRelease');
      expect(rel).toHaveLength(1);
      expect(rel[0].slingshot, `${hold} ticks`).toBe(hold >= minTicks);
      expect(rel[0].fling).toBe(false);
    }
  });

  it('a wrapped swing counts its swept angle round the pivot and earns the slingshot only past slingshotMinSweep', () => {
    const minSweep = defaultTuning().grapple.slingshotMinSweep;
    let last = 0;
    for (const hold of [24, 48, 60, 90]) {
      const { w, bot } = tetherball(undefined, 0, 0);
      runE(w, hold, holdRT);
      expect(bot.grapple.pivots.length).toBeGreaterThan(0);
      const swept = bot.grapple.swept;
      expect(swept).toBeGreaterThan(last);
      last = swept;
      const rel = ofType(runE(w, 1), 'grappleRelease');
      expect(rel).toHaveLength(1);
      expect(rel[0].slingshot, `${hold} ticks, ${swept.toFixed(2)} rad`).toBe(swept >= minSweep);
    }
    expect(last).toBeGreaterThan(minSweep);
  });

  it('a frozen rival at the end of a wrapped cable does not yank the owner with its stale velocity', () => {
    const w = pulley(['anvil', 'valkyrie'], [8, 10, 6], [-8, 10, 6], [0, 0, 0], [0, 0, -12]);
    runE(w, 60, holdRT);
    expect(w.bots[0].grapple.pivots.length).toBeGreaterThan(0);
    const snap = w.snapshot();
    const solveWith = (rivalVel: Vector3) => {
      w.restore(snap);
      const [a, b] = w.bots;
      a.vel.set(0, 0, 0);
      b.hitstop = 0.05;
      b.vel.copy(rivalVel);
      a.grapple.length = pathLength(w, a) - 0.05; // taut by 5 cm
      solveTether(w, a);
      return { vel: a.vel.clone(), pos: a.pos.clone(), bPos: b.pos.clone(), bVel: b.vel.clone() };
    };
    const still = solveWith(new Vector3(0, 0, 0));
    const away = solveWith(new Vector3(0, 0, 40)); // e.g. a parry recoil, away from the pillar
    expect(away.vel.toArray()).toEqual(still.vel.toArray());
    expect(away.vel.length()).toBeCloseTo(0, 9);
    expect(away.pos.toArray()).toEqual(still.pos.toArray());
    expect(away.bPos.toArray()).toEqual(still.bPos.toArray()); // a frozen end does not move
    expect(away.bVel.z).toBe(40); // kept for when it unfreezes
  });

  it('a latch that starts wrapped past the range keeps its path length (no pop); paying out stops there', () => {
    const w = makeW(pillarArena(), ['strider'], zeroG);
    const bot = w.bots[0];
    const range = w.tuning.grapple.range;
    // The cable as fired passed right of the pillar; the bot is now just left of it.
    placeBot(w, 0, [-0.3, 10, 25.8]);
    const anchor = new Vector3(0, 10, -20);
    const g = bot.grapple;
    g.phase = 'flying';
    g.targetBot = NO_BOT;
    g.collider = -1;
    g.point.copy(anchor);
    g.clearA.set(12, 10, 25.8);
    g.clearB.copy(anchor);
    latch(w, bot);
    const path = pathLength(w, bot);
    expect(g.pivots.length).toBe(1);
    expect(bot.pos.distanceTo(anchor)).toBeLessThan(range);
    expect(path).toBeGreaterThan(range);
    expect(g.length).toBeCloseTo(path, 9);
    runE(w, 30, holdRT);
    expect(bot.vel.length()).toBeLessThan(1e-9); // nothing yanked it
    const L = g.length;
    runE(w, 30, (_t, i) => {
      i[0].grapple = true;
      i[0].reel = -1;
    });
    expect(g.length).toBe(L);
    runE(w, 60, (_t, i) => {
      i[0].grapple = true;
      i[0].reel = 1;
    });
    expect(g.length).toBeLessThan(range - 1);
    runE(w, 120, (_t, i) => {
      i[0].grapple = true;
      i[0].reel = -1;
    });
    expect(g.length).toBe(range);
  });

  it('a fling with RT still held does not fire again; a fresh press after the cooldown does', () => {
    const { w } = tetherball(undefined, 0, 0);
    const events = runE(w, TICK_RATE * 2, holdRT);
    expect(ofType(events, 'grappleRelease').map((e) => e.fling)).toEqual([true]);
    expect(ofType(events, 'grappleFire')).toHaveLength(0);
    const again = runE(w, 30, (t, i) => {
      i[0].grapple = t > 0;
      i[0].aim.set(-1, 0, 0);
    });
    expect(ofType(again, 'grappleFire')).toHaveLength(1);
  });

  it('respawning a bot with a wrapped cable clears its pivots', () => {
    const { w, bot } = tetherball(undefined, 0, 60);
    expect(bot.grapple.pivots.length).toBe(1);
    w.respawnBot(0);
    expect(bot.grapple.pivots).toEqual([]);
    expect(bot.grapple.fixedLength).toBe(0);
    expect(bot.grapple.phase).toBe('none');
  });
});

// --------------------------------------------------------------------------------------- AI / render API

describe('cable queries for AI and rendering', () => {
  it('swing centre, free length and polyline follow the wound cable', () => {
    const { w, bot } = tetherball(undefined, 0, 90);
    const g = bot.grapple;
    const centre = cableSwingCenter(w, bot, new Vector3())!;
    expect(centre.distanceTo(g.pivots[0].b)).toBe(0);
    const free = cableFreeLength(w, bot);
    expect(free).toBeCloseTo(g.length - g.fixedLength, 12);
    expect(free).toBeGreaterThanOrEqual(bot.pos.distanceTo(centre) - 1e-3);
    const pts = Array.from({ length: 64 }, () => new Vector3());
    const n = cablePolyline(w.arena, bot, bot.pos, g.point, pts, 64);
    expect(n).toBeGreaterThan(3);
    expect(pts[0].equals(bot.pos)).toBe(true);
    expect(pts[n - 1].equals(g.point)).toBe(true);
    let len = 0;
    for (let i = 0; i + 1 < n; i++) len += pts[i].distanceTo(pts[i + 1]);
    // The arc is drawn as chords: a little shorter than the cable, never longer.
    expect(len).toBeLessThanOrEqual(pathLength(w, bot) + g.anchorQ.distanceTo(g.point) + 1e-6);
    expect(len).toBeGreaterThan(pathLength(w, bot) - 0.1);
    // A tight budget still gives every pivot its end points.
    expect(cablePolyline(w.arena, bot, bot.pos, g.point, pts, 4)).toBe(4);
    releaseGrapple(w, bot);
    expect(cableSwingCenter(w, bot, new Vector3())).toBeNull();
  });
});

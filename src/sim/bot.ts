import { Vector3 } from 'three';
import { cloneLoadout, loadoutStats, type Loadout } from '../data/loadout';
import { ARCHETYPES, type ArchetypeId, type ArchetypeProfile } from './archetypes';
import { NO_BOT } from './constants';
import { neutralIntent, type BotIntent } from './intent';
import { profileFromStats, weightClass } from './loadoutProfile';

export type GrapplePhase = 'none' | 'flying' | 'latched';

/** 0 = POINT (box edge or face, cylinder cap), 1 = ARC (vertical cylinder side), 2 = RIM (cylinder cap edge). */
export type CablePivotKind = 0 | 1 | 2;

/**
 * One place where a latched cable bends round arena geometry (see cableWrap.ts). Plain data, created
 * only by cableWrap's pivot factory, which sets every field in this order: the key order is fixed so
 * snapshots serialise identically everywhere.
 */
export interface CablePivot {
  kind: CablePivotKind;
  /** Collider the cable bends round. */
  collider: number;
  /** Anchor-side contact (ARC: where the cable meets the cylinder). */
  a: Vector3;
  /** Owner-side contact (ARC: where it leaves the cylinder). Equal to `a` for POINT and RIM. */
  b: Vector3;
  /** POINT / RIM: outward unit normal, for the lift-off test. */
  normal: Vector3;
  /** POINT on a box edge: unit slide axis; `lo`..`hi` bound a·axis (lo === hi: the pivot cannot slide). */
  axis: Vector3;
  lo: number;
  hi: number;
  /** ARC: winding sense about +Y (+1 = increasing atan2(z, x)). RIM: +1 top cap, -1 bottom cap. */
  sigma: number;
  /** ARC: continuous (unwrapped) entry angle. RIM: its angle round the cap edge. */
  phiIn: number;
  /** ARC: continuous exit angle. RIM: same as phiIn. */
  phiOut: number;
}

export interface GrappleState {
  phase: GrapplePhase;
  /** Bot the hook is homing on / latched to, or NO_BOT for world anchors. */
  targetBot: number;
  /** Collider the hook is stuck in (-1 for snap anchors and bots). */
  collider: number;
  /** World anchor point (static anchors) or the hook's current point. */
  point: Vector3;
  hookPos: Vector3;
  /** Rope rest length: the cable may go slack but never longer than this. */
  length: number;
  cooldown: number;
  /** EMP Cable-Snap stun: winch disabled. */
  winchStun: number;
  /** Time left in the post-release slingshot window (reduced drag). */
  slingshot: number;
  /**
   * RT was pressed while the grapple could not fire yet (its cooldown after a release or miss). Fires the
   * moment it can, with that tick's aim and lock, as long as RT stays held; cleared by letting go or by
   * firing. Never set during an EMP winch stun (see world.ts controlBot).
   */
  queued: boolean;
  /**
   * Seconds the cable has been taut since the latch, counted once per tick the bot is not frozen. The
   * slingshot boost needs `grapple.slingshotMinTaut` of it: a real swing, not a latch-and-let-go tap.
   */
  tautTime: number;
  /**
   * Radians the bot has swung round its cable's swing point since the latch (tangential speed over cable
   * radius, summed on the same ticks as tautTime). The slingshot also needs `grapple.slingshotMinSweep` of
   * it: pumping RT on one anchor the moment the cable has pulled for 0.2 s is not a swing.
   */
  swept: number;
  /**
   * Where a latched cable bends round arena geometry, anchor end first (cableWrap.ts). Empty for a
   * straight cable, which runs the original straight-cable code untouched.
   */
  pivots: CablePivot[];
  /** Cable tied up between the anchor end and the owner-side pivot (arcs included), cached each tick. */
  fixedLength: number;
  /** Owner-end position at which the owner's free stretch of cable was last verified clear of geometry. */
  clearA: Vector3;
  /** The same for the rival end of a bot-to-bot cable. */
  clearB: Vector3;
  /** Static anchor as the wrap queries see it: `point` lifted a few cm off the face it latched. */
  anchorQ: Vector3;
}

export type MacePhase = 'idle' | 'swing' | 'recovery' | 'charging';

export interface MaceState {
  phase: MacePhase;
  timer: number;
  pos: Vector3;
  prevPos: Vector3;
  vel: Vector3;
  swingDir: Vector3;
  /** Alternates +1 / -1 so consecutive swings go left-right-left. */
  swingSide: number;
  /** Charge (0..1) the current swing was released with. */
  swingCharge: number;
  /** Charge accumulated while holding. */
  charge: number;
  /** Bots already hit by the current swing. */
  hitList: number[];
  /** Parried attacker: mace locked out. */
  stagger: number;
  /** A press during recovery queues the next swing (input buffer). */
  queued: boolean;
  /** Spin angle while charging (radians). */
  spin: number;
}

export interface RailState {
  id: number;
  s: number;
  speed: number;
  reattach: number;
  /**
   * The rail last left, or -1. Leaving is final: that rail cannot catch the bot
   * again until it lands, latches its grapple or gets clear of the rail.
   */
  lastId: number;
}

/**
 * What a bot is built from: a legacy archetype id (tests, Section 1 tools) or a parts loadout
 * (data/loadout.ts), named for the HUD. Loadout bots handle by their parts (sim/loadoutProfile.ts).
 */
export interface LoadoutChassis {
  name: string;
  loadout: Loadout;
}
export type Chassis = ArchetypeId | LoadoutChassis;

export interface Bot {
  id: number;
  team: number;
  /** Archetype id; for a loadout bot, its weight class (the source of the unbound grapple/mace numbers). */
  archetype: ArchetypeId;
  /** The parts this bot is assembled from, or null for an archetype bot. */
  loadout: Loadout | null;
  /** Handling derived from `loadout` (what profileOf returns), or null for an archetype bot. */
  loadoutProfile: ArchetypeProfile | null;
  pos: Vector3;
  vel: Vector3;
  /** Position at the start of the last tick, for render interpolation. */
  prevPos: Vector3;
  /** Facing about +Y (radians, 0 faces -Z). */
  yaw: number;
  grounded: boolean;
  groundNormal: Vector3;

  /** Thermal heat, 0..100 %. */
  heat: number;
  /** Seconds of overheat stall left; > 0 means thrusters are dead. */
  overheat: number;
  /** Passive cooling waits this long after the last heat gain. */
  coolDelay: number;
  /** Chassis Instability %, 0..300+. Replaces HP. */
  instability: number;

  /** Frozen for hit-stop. */
  hitstop: number;
  /**
   * Launch (velocity change) waiting for the bot's first tick out of hit-stop; see combat.ts
   * addLaunch / applyLaunch. Launches that land during a freeze add up here.
   */
  pendingLaunch: Vector3;
  hasPendingLaunch: boolean;
  /** Part of the pending launch came from a hit or shockwave, not only clash pushes. */
  pendingLaunchHit: boolean;
  /**
   * One hit or shockwave part of the pending launch was stronger than `combat.knockOffSpeed` on its own
   * (it knocked the bot off on contact), so the bot is `launched` when the launch lands.
   */
  pendingLaunchKnock: boolean;
  /** Strength (m/s) of the hit or shockwave part that holds the kill credit; clash parts never count. */
  pendingLaunchCredit: number;
  /**
   * Set when a launch holding a hit or shockwave stronger than `combat.knockOffSpeed` lands (judged per
   * hit, like the knock-off): barriers break and walls bounce it, even after hit-stun ends. Ends when the
   * bot propels itself (jump, jet burst, dash, dodge), latches a grapple, catches a rail, respawns, slows
   * below `combat.wallBounceMinSpeed`, or is on the ground out of hit-stun and no faster than
   * `combat.launchSpentRunFactor` × its top run speed. Hit-stun alone does not set it.
   */
  launched: boolean;
  /**
   * Hit-stun after a hit, shockwave or clash launch: reduced air control, no ground control, no jump, jet
   * burst or dash, a gentler dodge brake, no rail catches. Does not count as launched for barriers or
   * wall bounces.
   */
  hitstun: number;
  /** Dodge evade frames: mace hits and hooks miss. */
  invuln: number;

  jetHeld: number;
  /** The airtime's one air-jump is spent (reset on landing): later Space presses just start the climb. */
  airJumped: boolean;
  dashCooldown: number;
  /** Quick-boost (Shift) cooldown. */
  boostCooldown: number;
  /** A Shift press refused only by the cooldown waits this long (s) to fire as the cooldown ends. */
  boostQueue: number;
  /** Seconds left in the quick-boost window: less drag and gravity, no skid, and a ram bonus. */
  boostTime: number;
  /** Unit direction of the last quick-boost, for the settle back to cruise speed after its window. */
  boostDir: Vector3;
  /** Still faster than cruise along boostDir after the window: slowing down (movement.ts integrate). */
  boostSettling: boolean;
  /** After landing a boost-ram (or a boost-clash) the bot cannot ram again until this runs out. */
  ramCooldown: number;
  dodgeCooldown: number;
  parryTimer: number;
  parryCooldown: number;
  /** Set when the current parry window deflected something. */
  parrySucceeded: boolean;
  empCooldown: number;
  /** After a successful parry: grapple auto-snaps to `counterTarget`. */
  counterTimer: number;
  counterTarget: number;

  grapple: GrappleState;
  mace: MaceState;
  rail: RailState;

  inForge: boolean;
  inCoolant: boolean;
  /** Heat (%) vented in coolant since the last `coolantVent` event (events are rate-limited). */
  coolantVented: number;

  /** Rung out: removed from play until a game mode respawns it. */
  out: boolean;
  lastHitBy: number;
  lastHitTick: number;

  prevIntent: BotIntent;
  /**
   * Hit-stop input buffer, one bit per tap button (jet, dash, mace, defense, dodge; see world.ts
   * controlBot). `frozenHeld` is what the last control tick held; `frozenPresses` collects presses made
   * while frozen, which fire on the first tick out of the freeze even if already released. The grapple
   * is a hold, so a trigger tap is never buffered; only letting go of an RT held since before the freeze
   * is recorded (bit 64), so a let-go-and-re-grab inside the freeze still releases and fires again.
   */
  frozenHeld: number;
  frozenPresses: number;
}

export function profileOf(bot: Bot): ArchetypeProfile {
  return bot.loadoutProfile ?? ARCHETYPES[bot.archetype];
}

/** The chassis a bot was built from, for respawns and arena switches. */
export function chassisOf(bot: Bot): Chassis {
  return bot.loadout ? { name: profileOf(bot).displayName, loadout: bot.loadout } : bot.archetype;
}

/**
 * The frozen-end velocity rule: how fast a bot at the end of a cable really moves. A bot in hit-stop is
 * frozen in place, so 0, whatever velocity it stores for when the freeze ends (a parry recoil, its speed
 * before the hit). A grinding bot is kinematic and really moves at its stored rail velocity, so that counts.
 * Shared by the straight cable (grapple.ts, which re-exports it) and the wrapped one (cableWrap.ts).
 */
export function cableEndVel(b: Bot, out: Vector3): Vector3 {
  return b.hitstop > 0 ? out.set(0, 0, 0) : out.copy(b.vel);
}

export function createBot(id: number, chassis: Chassis, team = id): Bot {
  let archetype: ArchetypeId;
  let loadout: Loadout | null = null;
  let loadoutProfile: ArchetypeProfile | null = null;
  if (typeof chassis === 'string') archetype = chassis;
  else {
    loadout = cloneLoadout(chassis.loadout);
    const stats = loadoutStats(loadout);
    archetype = weightClass(stats.totals.mass);
    loadoutProfile = profileFromStats(stats, chassis.name);
  }
  return {
    id,
    team,
    archetype,
    loadout,
    loadoutProfile,
    pos: new Vector3(),
    vel: new Vector3(),
    prevPos: new Vector3(),
    yaw: 0,
    grounded: false,
    groundNormal: new Vector3(0, 1, 0),
    heat: 0,
    overheat: 0,
    coolDelay: 0,
    instability: 0,
    hitstop: 0,
    pendingLaunch: new Vector3(),
    hasPendingLaunch: false,
    pendingLaunchHit: false,
    pendingLaunchKnock: false,
    pendingLaunchCredit: 0,
    launched: false,
    hitstun: 0,
    invuln: 0,
    jetHeld: 0,
    airJumped: false,
    boostDir: new Vector3(),
    boostSettling: false,
    dashCooldown: 0,
    boostCooldown: 0,
    boostQueue: 0,
    boostTime: 0,
    ramCooldown: 0,
    dodgeCooldown: 0,
    parryTimer: 0,
    parryCooldown: 0,
    parrySucceeded: false,
    empCooldown: 0,
    counterTimer: 0,
    counterTarget: NO_BOT,
    grapple: {
      phase: 'none',
      targetBot: NO_BOT,
      collider: -1,
      point: new Vector3(),
      hookPos: new Vector3(),
      length: 0,
      cooldown: 0,
      winchStun: 0,
      slingshot: 0,
      queued: false,
      tautTime: 0,
      swept: 0,
      pivots: [],
      fixedLength: 0,
      clearA: new Vector3(),
      clearB: new Vector3(),
      anchorQ: new Vector3(),
    },
    mace: {
      phase: 'idle',
      timer: 0,
      pos: new Vector3(),
      prevPos: new Vector3(),
      vel: new Vector3(),
      swingDir: new Vector3(0, 0, -1),
      swingSide: 1,
      swingCharge: 0,
      charge: 0,
      hitList: [],
      stagger: 0,
      queued: false,
      spin: 0,
    },
    rail: { id: -1, s: 0, speed: 0, reattach: 0, lastId: -1 },
    inForge: false,
    inCoolant: false,
    coolantVented: 0,
    out: false,
    lastHitBy: NO_BOT,
    lastHitTick: -1,
    prevIntent: neutralIntent(),
    frozenHeld: 0,
    frozenPresses: 0,
  };
}

/** World-space point where the mace chain attaches (right hand). */
export function handPoint(bot: Bot, out: Vector3): Vector3 {
  const r = profileOf(bot).radius;
  // Right of facing: facing is (-sin yaw, 0, -cos yaw); right is (cos yaw, 0, -sin yaw).
  return out.set(bot.pos.x + Math.cos(bot.yaw) * r * 0.8, bot.pos.y + r * 0.1, bot.pos.z - Math.sin(bot.yaw) * r * 0.8);
}

export function facingDir(yaw: number, out: Vector3): Vector3 {
  return out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}

export function yawOf(dir: Vector3): number {
  return Math.atan2(-dir.x, -dir.z);
}

/** Deep copy for snapshots (rollback / reconciliation / replays). */
export function cloneValue<T>(v: T): T {
  if (v instanceof Vector3) return v.clone() as T;
  if (Array.isArray(v)) return v.map(cloneValue) as T;
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) o[k] = cloneValue((v as Record<string, unknown>)[k]);
    return o as T;
  }
  return v;
}

/**
 * Deep-copies `src` into `dst` in place. Vectors, arrays and nested state objects keep their identity
 * (only their contents change), so references other code holds into `dst` stay valid.
 */
export function assignInPlace<T extends object>(dst: T, src: T): void {
  const d = dst as Record<string, unknown>;
  for (const [k, sv] of Object.entries(src)) {
    const dv = d[k];
    if (sv instanceof Vector3 && dv instanceof Vector3) dv.copy(sv);
    else if (Array.isArray(sv) && Array.isArray(dv)) {
      dv.length = 0;
      for (const x of sv) dv.push(cloneValue(x));
    } else if (isRecord(sv) && isRecord(dv)) assignInPlace(dv, sv);
    else d[k] = cloneValue(sv);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Vector3);
}

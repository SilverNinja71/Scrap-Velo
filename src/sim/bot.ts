import { Vector3 } from 'three';
import { ARCHETYPES, type ArchetypeId, type ArchetypeProfile } from './archetypes';
import { NO_BOT } from './constants';
import { neutralIntent, type BotIntent } from './intent';

export type GrapplePhase = 'none' | 'flying' | 'latched';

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
}

export interface Bot {
  id: number;
  team: number;
  archetype: ArchetypeId;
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
  /** Knockback stored during hit-stop, applied when it ends. */
  pendingLaunch: Vector3;
  hasPendingLaunch: boolean;
  /** Launched: reduced control. */
  hitstun: number;
  /** Dodge evade frames: mace hits and hooks miss. */
  invuln: number;

  jetHeld: number;
  dashCooldown: number;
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

  /** Rung out: removed from play until a game mode respawns it. */
  out: boolean;
  lastHitBy: number;
  lastHitTick: number;

  prevIntent: BotIntent;
}

export function profileOf(bot: Bot): ArchetypeProfile {
  return ARCHETYPES[bot.archetype];
}

export function createBot(id: number, archetype: ArchetypeId, team = id): Bot {
  return {
    id,
    team,
    archetype,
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
    hitstun: 0,
    invuln: 0,
    jetHeld: 0,
    dashCooldown: 0,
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
    rail: { id: -1, s: 0, speed: 0, reattach: 0 },
    inForge: false,
    inCoolant: false,
    out: false,
    lastHitBy: NO_BOT,
    lastHitTick: -1,
    prevIntent: neutralIntent(),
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

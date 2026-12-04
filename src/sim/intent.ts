import { Vector3 } from 'three';
import { NO_BOT } from './constants';

/**
 * One tick of control for one bot. Players, AI sparring bots and remote peers
 * all drive bots through this same structure, so the simulation never knows
 * (or cares) who is in control.
 *
 * Buttons are *held* states. The simulation derives press/release edges itself
 * by comparing with the previous tick, so a dropped or duplicated packet can
 * never leave a button stuck in a "pressed" edge.
 */
export interface BotIntent {
  /** Desired horizontal thrust direction in world space, length 0..1. */
  move: Vector3;
  /** Unit aim direction in world space (from the camera reticle or AI). */
  aim: Vector3;
  /** Jump-jets (A / Space): press = burst, hold = sustained thrust. */
  jet: boolean;
  /** Thruster dash along aim (X / C). */
  dash: boolean;
  /** Magnetic grapple (RT / right mouse): press fires, release lets go. */
  grapple: boolean;
  /** Winch: +1 reel in (LT / Q), -1 extend (D-pad down / E). */
  reel: number;
  /** Kinetic mace (RB / left mouse): press swings, keep holding to charge. */
  mace: boolean;
  /** Defence (LB / F): EMP Cable-Snap when tethered, otherwise Magnetic Pulse Parry. */
  defense: boolean;
  /** Air-Brake Dodge (B / Shift). */
  dodge: boolean;
  /** Soft target lock (R3 / middle mouse). Bot id or NO_BOT; biases grapple snap. */
  lockTarget: number;
}

export function neutralIntent(): BotIntent {
  return {
    move: new Vector3(),
    aim: new Vector3(0, 0, -1),
    jet: false,
    dash: false,
    grapple: false,
    reel: 0,
    mace: false,
    defense: false,
    dodge: false,
    lockTarget: NO_BOT,
  };
}

export function copyIntent(src: BotIntent, dst: BotIntent = neutralIntent()): BotIntent {
  dst.move.copy(src.move);
  dst.aim.copy(src.aim);
  dst.jet = src.jet;
  dst.dash = src.dash;
  dst.grapple = src.grapple;
  dst.reel = src.reel;
  dst.mace = src.mace;
  dst.defense = src.defense;
  dst.dodge = src.dodge;
  dst.lockTarget = src.lockTarget;
  return dst;
}

/** Compact wire form for netcode / replays (Section 2.3, Gauntlet ghosts). */
export type PackedIntent = [number, number, number, number, number, number, number, number];

const BIT_JET = 1;
const BIT_DASH = 2;
const BIT_GRAPPLE = 4;
const BIT_MACE = 8;
const BIT_DEFENSE = 16;
const BIT_DODGE = 32;

/** Packs an intent: move xz and aim xyz are quantised to 1/1000. */
export function packIntent(i: BotIntent): PackedIntent {
  const q = (v: number) => Math.round(v * 1000);
  const bits =
    (i.jet ? BIT_JET : 0) |
    (i.dash ? BIT_DASH : 0) |
    (i.grapple ? BIT_GRAPPLE : 0) |
    (i.mace ? BIT_MACE : 0) |
    (i.defense ? BIT_DEFENSE : 0) |
    (i.dodge ? BIT_DODGE : 0);
  return [q(i.move.x), q(i.move.z), q(i.aim.x), q(i.aim.y), q(i.aim.z), q(i.reel), bits, i.lockTarget];
}

export function unpackIntent(p: PackedIntent, dst: BotIntent = neutralIntent()): BotIntent {
  const u = (v: number) => v / 1000;
  dst.move.set(u(p[0]), 0, u(p[1]));
  dst.aim.set(u(p[2]), u(p[3]), u(p[4]));
  if (dst.aim.lengthSq() > 1e-6) dst.aim.normalize();
  else dst.aim.set(0, 0, -1);
  dst.reel = u(p[5]);
  const bits = p[6];
  dst.jet = (bits & BIT_JET) !== 0;
  dst.dash = (bits & BIT_DASH) !== 0;
  dst.grapple = (bits & BIT_GRAPPLE) !== 0;
  dst.mace = (bits & BIT_MACE) !== 0;
  dst.defense = (bits & BIT_DEFENSE) !== 0;
  dst.dodge = (bits & BIT_DODGE) !== 0;
  dst.lockTarget = p[7];
  return dst;
}

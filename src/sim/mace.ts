import { Vector3 } from 'three';
import { facingDir, handPoint, profileOf, type Bot } from './bot';
import { DT } from './constants';
import type { BotIntent } from './intent';
import type { World } from './world';

/**
 * Tethered kinetic mace. Idle and recovering, the head is a physical weight on
 * a chain hanging from the bot's hand (it trails behind at speed). A swing
 * drives the head through a fast arc in front of the bot so hits are reliable
 * and readable. Damage comes from the bot's velocity, not from the arc (see
 * combat.ts): a stationary swing barely nudges, an 80 mph dive launches.
 *
 * Input: press = immediate swing. Keep holding through the swing and recovery
 * to spin up a charge; release fires a charged swing.
 */

const UP = new Vector3(0, 1, 0);
const hand = new Vector3();
const fwd = new Vector3();
const side = new Vector3();
const tmp = new Vector3();

export function canSwing(bot: Bot): boolean {
  return bot.mace.stagger <= 0 && bot.hitstop <= 0;
}

/**
 * Swing direction: assist toward a rival in reach, else along velocity, else aim. Rivals are measured
 * from start-of-tick positions (prevPos, set for every bot before any moves), so the result does not
 * depend on which bots have already moved this tick.
 */
export function chooseSwingDir(w: World, bot: Bot, aim: Vector3, out: Vector3): Vector3 {
  const p = profileOf(bot);
  const reach = p.maceLength + w.tuning.combat.meleeAssistRange;
  let bestD = Infinity;
  for (const o of w.bots) {
    if (o.id === bot.id || o.out) continue;
    tmp.subVectors(o.prevPos, bot.prevPos);
    const d = tmp.length() - profileOf(o).radius;
    if (d > reach || d >= bestD) continue;
    bestD = d;
    out.copy(tmp);
  }
  if (bestD < Infinity && out.lengthSq() > 1e-6) return out.normalize();
  if (bot.vel.lengthSq() > 16) return out.copy(bot.vel).normalize();
  return out.copy(aim).normalize();
}

export function startSwing(w: World, bot: Bot, aim: Vector3, charge: number): void {
  const m = bot.mace;
  chooseSwingDir(w, bot, aim, m.swingDir);
  m.phase = 'swing';
  m.timer = profileOf(bot).swingDuration;
  m.swingCharge = charge;
  m.charge = 0;
  m.swingSide = -m.swingSide;
  m.hitList.length = 0;
  m.queued = false;
  w.emit({ type: 'maceSwing', bot: bot.id, charge });
}

export function updateMaceInput(w: World, bot: Bot, intent: BotIntent, pressed: boolean, released: boolean): void {
  const m = bot.mace;
  const c = w.tuning.combat;
  if (m.stagger > 0) {
    m.stagger -= DT;
    if (m.phase === 'charging') m.phase = 'idle';
    m.queued = false;
    return;
  }
  switch (m.phase) {
    case 'idle':
      if (pressed) startSwing(w, bot, intent.aim, 0);
      break;
    case 'swing':
      if (pressed) m.queued = true;
      break;
    case 'recovery':
      if (pressed) m.queued = true;
      break;
    case 'charging':
      m.charge = Math.min(c.maxCharge, m.charge + DT);
      if (released || !intent.mace) startSwing(w, bot, intent.aim, m.charge / c.maxCharge);
      break;
  }
}

/** Advances swing timers and moves the head. Call after the bot has moved. */
export function updateMaceHead(w: World, bot: Bot, maceHeld: boolean): void {
  const m = bot.mace;
  const p = profileOf(bot);
  const L = p.maceLength;
  m.prevPos.copy(m.pos);
  handPoint(bot, hand);

  if (m.phase === 'swing') {
    const dur = p.swingDuration;
    m.timer -= DT;
    const u = Math.min(1, 1 - m.timer / dur);
    const e = 1 - (1 - u) * (1 - u);
    const theta = (-100 + 180 * e) * (Math.PI / 180);
    fwd.copy(m.swingDir);
    side.crossVectors(fwd, UP);
    if (side.lengthSq() < 1e-4) {
      // Vertical swing (dive): sweep in the plane of the bot's facing.
      facingDir(bot.yaw, side).cross(UP);
    }
    side.normalize().multiplyScalar(m.swingSide);
    m.pos.copy(hand).addScaledVector(fwd, Math.cos(theta) * L).addScaledVector(side, Math.sin(theta) * L);
    m.vel.subVectors(m.pos, m.prevPos).multiplyScalar(1 / DT);
    if (m.timer <= 0) {
      m.phase = 'recovery';
      m.timer = w.tuning.combat.swingRecovery;
    }
    return;
  }

  if (m.phase === 'charging') {
    m.spin += (8 + 10 * m.charge) * DT;
    facingDir(bot.yaw, fwd);
    side.crossVectors(fwd, UP).normalize();
    m.pos
      .copy(hand)
      .addScaledVector(fwd, Math.cos(m.spin) * L)
      .addScaledVector(side, Math.sin(m.spin) * L);
    m.pos.y += 0.3;
    m.vel.subVectors(m.pos, m.prevPos).multiplyScalar(1 / DT);
    return;
  }

  if (m.phase === 'recovery') {
    m.timer -= DT;
    if (m.timer <= 0) {
      if (m.queued) startSwing(w, bot, bot.prevIntent.aim, 0);
      else if (maceHeld) {
        m.phase = 'charging';
        m.charge = 0;
        facingDir(bot.yaw, fwd);
        m.spin = Math.atan2(tmp.subVectors(m.pos, hand).dot(side.crossVectors(fwd, UP).normalize()), tmp.dot(fwd));
      } else m.phase = 'idle';
    }
  }

  // Free weight on a chain.
  m.vel.y -= w.tuning.movement.gravity * DT;
  m.vel.multiplyScalar(Math.max(0, 1 - 2.5 * DT));
  m.pos.addScaledVector(m.vel, DT);
  tmp.subVectors(m.pos, hand);
  const d = tmp.length();
  if (d > L && d > 1e-6) {
    tmp.multiplyScalar(1 / d);
    m.pos.copy(hand).addScaledVector(tmp, L);
    const vr = tmp.dot(m.vel) - tmp.dot(bot.vel);
    if (vr > 0) m.vel.addScaledVector(tmp, -vr);
  }
}

/** Puts the head at rest beside the bot (spawn / respawn). */
export function resetMace(bot: Bot): void {
  const m = bot.mace;
  handPoint(bot, m.pos);
  m.pos.y -= profileOf(bot).maceLength * 0.8;
  m.prevPos.copy(m.pos);
  m.vel.set(0, 0, 0);
  m.phase = 'idle';
  m.timer = 0;
  m.charge = 0;
  m.queued = false;
  m.stagger = 0;
  m.hitList.length = 0;
}

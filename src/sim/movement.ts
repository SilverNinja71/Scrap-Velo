import { Vector3 } from 'three';
import { profileOf, yawOf, type Bot } from './bot';
import { DT, HARD_SPEED_CAP } from './constants';
import { addHeat, thrustersOnline } from './heat';
import type { BotIntent } from './intent';
import type { World } from './world';

/**
 * Thruster steering, jump-jets, dash, Air-Brake Dodge, gravity and drag.
 * Momentum is sacred: nothing here bleeds speed quickly unless the player asks
 * for it (dodge brake) or stands on the ground with no input.
 */

const hv = new Vector3();
const move = new Vector3();
const desired = new Vector3();
const tmp = new Vector3();

export interface Edges {
  jet: boolean;
  dash: boolean;
  dodge: boolean;
}

export function applyControl(w: World, bot: Bot, intent: BotIntent, pressed: Edges): void {
  const m = w.tuning.movement;
  const p = profileOf(bot);
  const thr = thrustersOnline(bot);
  const control = bot.hitstun > 0 ? m.hitstunControl : 1;

  move.copy(intent.move);
  move.y = 0;
  const ml = move.length();
  if (ml > 1) move.multiplyScalar(1 / ml);
  const moveAmt = Math.min(1, ml);

  hv.set(bot.vel.x, 0, bot.vel.z);
  const hs = hv.length();

  if (bot.grounded && bot.hitstun <= 0) {
    const maxS = p.maxGroundSpeed;
    if (moveAmt < 0.05) {
      // Crisp stop at walking speed; above top speed the bot skids so landing
      // from a slingshot keeps its momentum.
      hv.multiplyScalar(Math.exp(-(hs > maxS ? m.groundSkid : m.groundFriction) * DT));
    } else {
      // Above top speed, steer without bleeding momentum (landing from a slingshot).
      const targetSpeed = hs > maxS ? hs : maxS * moveAmt;
      desired.copy(move).normalize().multiplyScalar(targetSpeed);
      tmp.subVectors(desired, hv);
      const maxDv = m.groundAccel * p.accelMult * DT;
      const dl = tmp.length();
      if (dl > maxDv) tmp.multiplyScalar(maxDv / dl);
      hv.add(tmp);
      if (hs > maxS) hv.multiplyScalar(Math.exp(-m.groundSkid * DT));
    }
    bot.vel.x = hv.x;
    bot.vel.z = hv.z;
  } else if (moveAmt > 0.05) {
    // Air thrusters: full authority sideways, capped when adding speed forward.
    const accel = m.airAccel * p.airControlMult * control * (thr ? 1 : 0.3);
    const airMax = p.maxGroundSpeed * 1.1;
    const along = hv.dot(move) / moveAmt;
    if (along < airMax) {
      const add = Math.min(accel * DT * moveAmt, airMax - along);
      bot.vel.addScaledVector(move, add / moveAmt);
    }
  }

  // Jump-jets.
  if (pressed.jet && thr && bot.hitstun <= 0) {
    if (bot.grounded) {
      bot.vel.y = Math.max(bot.vel.y, m.jumpSpeed * p.jetMult);
      addHeat(w, bot, m.jumpHeat);
      w.emit({ type: 'jet', bot: bot.id, kind: 'jump' });
    } else {
      bot.vel.y = Math.max(bot.vel.y, 0) + m.jetBurstUp * p.jetMult;
      if (moveAmt > 0.05) bot.vel.addScaledVector(move, m.jetBurstSide * p.jetMult);
      addHeat(w, bot, m.jetBurstHeat);
      w.emit({ type: 'jet', bot: bot.id, kind: 'burst' });
    }
    bot.jetHeld = 0;
    bot.grounded = false;
    bot.launched = false; // Self-propulsion ends a launch (sustained hover below does not).
  }
  if (intent.jet && thrustersOnline(bot) && !bot.grounded) {
    bot.jetHeld += DT;
    if (bot.jetHeld > m.jetHoldDelay) {
      bot.vel.y += m.jetHoldAccel * p.jetMult * control * DT;
      addHeat(w, bot, m.jetHoldHeatPerSec * DT);
    }
  } else if (!intent.jet) bot.jetHeld = 0;

  // Thruster dash along aim (dives).
  if (pressed.dash && thrustersOnline(bot) && bot.dashCooldown <= 0 && bot.hitstun <= 0) {
    bot.vel.addScaledVector(intent.aim, m.dashSpeed * p.jetMult);
    const along = bot.vel.dot(intent.aim);
    if (along < m.dashMinSpeedAlongAim) bot.vel.addScaledVector(intent.aim, m.dashMinSpeedAlongAim - along);
    addHeat(w, bot, m.dashHeat);
    bot.dashCooldown = m.dashCooldown;
    bot.grounded = false;
    bot.launched = false;
    w.emit({ type: 'jet', bot: bot.id, kind: 'dash' });
  }

  // Air-Brake Dodge: works in hit-stun too (it is the recovery tool).
  if (pressed.dodge) airBrakeDodge(w, bot, move, moveAmt);

  // Face travel direction when moving fast, otherwise the aim.
  tmp.set(bot.vel.x, 0, bot.vel.z);
  const face = tmp.lengthSq() > 16 ? tmp : desired.set(intent.aim.x, 0, intent.aim.z);
  if (face.lengthSq() > 1e-4) {
    const target = yawOf(face);
    let dy = target - bot.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const maxTurn = 12 * DT;
    bot.yaw += Math.max(-maxTurn, Math.min(maxTurn, dy));
  }
}

export function airBrakeDodge(w: World, bot: Bot, move: Vector3, moveAmt: number): boolean {
  const d = w.tuning.defense;
  if (bot.dodgeCooldown > 0 || !thrustersOnline(bot)) return false;
  bot.vel.multiplyScalar(bot.hitstun > 0 ? d.dodgeBrakeInHitstun : d.dodgeBrake);
  const dir = new Vector3();
  if (moveAmt > 0.2) {
    dir.copy(move).normalize();
    bot.vel.addScaledVector(dir, d.dodgeSpeed);
  }
  bot.invuln = d.dodgeInvuln;
  bot.dodgeCooldown = d.dodgeCooldown;
  bot.launched = false;
  addHeat(w, bot, d.dodgeHeat, false);
  w.emit({ type: 'dodge', bot: bot.id, dir });
  return true;
}

/** Gravity, drag, speed cap and position integration. */
export function integrate(w: World, bot: Bot): void {
  const m = w.tuning.movement;
  bot.vel.y -= m.gravity * DT;
  const speed = bot.vel.length();
  if (speed > 1e-6) {
    let drag = m.airDragLinear * speed + m.airDragQuadratic * speed * speed;
    if (bot.grapple.slingshot > 0) drag *= w.tuning.grapple.slingshotDragScale;
    const k = Math.max(0, 1 - (drag * DT) / speed);
    bot.vel.multiplyScalar(k);
  }
  clampSpeed(bot);
  bot.pos.addScaledVector(bot.vel, DT);
}

/**
 * Enforces HARD_SPEED_CAP on the bot's velocity. integrate() applies it before moving the bot (so nothing
 * tunnels); World.step applies it again after the phases that write velocity later in the tick (latch
 * conversion, the far end of a reel, the tether and body bumps), so no bot ends a tick over the cap.
 */
export function clampSpeed(bot: Bot): void {
  const s2 = bot.vel.lengthSq();
  if (s2 > HARD_SPEED_CAP * HARD_SPEED_CAP) bot.vel.multiplyScalar(HARD_SPEED_CAP / Math.sqrt(s2));
}

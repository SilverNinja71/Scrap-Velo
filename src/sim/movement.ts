import { Vector3 } from 'three';
import { facingDir, profileOf, yawOf, type Bot } from './bot';
import { DT, HARD_SPEED_CAP } from './constants';
import { addHeat, thrustersOnline } from './heat';
import type { BotIntent } from './intent';
import type { Tuning } from './tuning';
import type { World } from './world';

/**
 * Thruster steering, jump-jets, the Shift quick-boost, gravity and drag (plus the unbound Phase 1 leftovers:
 * the dash along aim and the Air-Brake Dodge, kept for their tests until Phase 2).
 * Momentum is sacred: nothing here bleeds speed quickly unless the player asks
 * for it (a quick-boost snapping to a new heading) or stands on the ground with no input.
 */

const hv = new Vector3();
const move = new Vector3();
const desired = new Vector3();
const tmp = new Vector3();
const boostDir = new Vector3();
const toLock = new Vector3();
const lead = new Vector3();
const drift = new Vector3();
const heading = new Vector3();
const lastTurn = new Vector3();

/**
 * Thruster lift left at the bot's height: full up to thinAirStart below the arena's ceiling, fading to none
 * at thinAirEnd below it. It scales the climb, the air-jump and the upward part of a boost; integrate() also
 * caps a bot's upward speed so its own thrust cannot carry it past thinAirEnd below the ceiling. So no bot
 * flies itself out of the top (holding Space as a cool-running build, after venting heat mid-air, or with a
 * boost straight up); only a launch can.
 */
export function thinAir(w: World, bot: Bot): number {
  const m = w.tuning.movement;
  const band = Math.max(1e-6, m.thinAirStart - m.thinAirEnd);
  return Math.max(0, Math.min(1, (w.arena.ceilingY - bot.pos.y - m.thinAirEnd) / band));
}

export interface Edges {
  jet: boolean;
  boost: boolean;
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
  if (bot.grounded) bot.airJumped = false;

  if (bot.grounded && bot.hitstun <= 0) {
    const maxS = p.maxGroundSpeed;
    // No skid through a quick-boost's window and settle: the settle (integrate) slows the burst to cruise
    // the same way on the ground as in the air.
    const skid = bot.boostTime > 0 || bot.boostSettling ? 0 : m.groundSkid;
    if (moveAmt < 0.05) {
      // Crisp stop at walking speed; above top speed the bot skids so landing
      // from a slingshot keeps its momentum.
      hv.multiplyScalar(Math.exp(-(hs > maxS ? skid : m.groundFriction) * DT));
    } else {
      // Above top speed, steer without bleeding momentum (landing from a slingshot).
      const targetSpeed = hs > maxS ? hs : maxS * moveAmt;
      desired.copy(move).normalize().multiplyScalar(targetSpeed);
      tmp.subVectors(desired, hv);
      const maxDv = m.groundAccel * p.accelMult * DT;
      const dl = tmp.length();
      if (dl > maxDv) tmp.multiplyScalar(maxDv / dl);
      hv.add(tmp);
      if (hs > maxS) hv.multiplyScalar(Math.exp(-skid * DT));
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

  // Jump-jets: a jump off the ground, then one air-jump per airtime (Master Design: "hold to ascend; tap
  // for air-jump"). A later press in the same airtime starts the climb at once instead of bursting again.
  // A quick-boost on the tick of a jump still counts as from the ground (quickBoost).
  const fromGround = bot.grounded;
  if (pressed.jet && thr && bot.hitstun <= 0) {
    if (bot.grounded) {
      bot.vel.y = Math.max(bot.vel.y, m.jumpSpeed * p.jetMult);
      addHeat(w, bot, m.jumpHeat);
      w.emit({ type: 'jet', bot: bot.id, kind: 'jump' });
      bot.jetHeld = 0;
      bot.launched = false; // Self-propulsion ends a launch (sustained hover below does not).
    } else if (!bot.airJumped) {
      bot.vel.y = Math.max(bot.vel.y, 0) + m.jetBurstUp * p.jetMult * thinAir(w, bot);
      if (moveAmt > 0.05) bot.vel.addScaledVector(move, m.jetBurstSide * p.jetMult);
      addHeat(w, bot, m.jetBurstHeat);
      w.emit({ type: 'jet', bot: bot.id, kind: 'burst' });
      bot.airJumped = true;
      bot.jetHeld = 0;
      bot.launched = false;
    } else bot.jetHeld = m.jetHoldDelay;
    bot.grounded = false;
  }
  // Holding Space in the air climbs at a capped speed (thinning near the ceiling) and brakes a fall; it
  // costs heat while it pushes. The quick-boost window owns the bot's motion: no climb inside it.
  if (intent.jet && thrustersOnline(bot) && !bot.grounded) {
    bot.jetHeld += DT;
    if (bot.jetHeld > m.jetHoldDelay && bot.boostTime <= 0) {
      const climb = m.jetClimbSpeed * p.jetMult * thinAir(w, bot);
      // integrate() takes gravity off after this, leaving vy on `climb` once it is reached.
      if (bot.vel.y < climb) bot.vel.y = Math.min(climb + m.gravity * DT, bot.vel.y + m.jetClimbAccel * p.jetMult * control * DT);
      addHeat(w, bot, m.jetHoldHeatPerSec * DT);
    }
  } else if (!intent.jet) bot.jetHeld = 0;

  // Quick-boost (Shift). A press refused only by the cooldown waits boostBuffer to fire as the cooldown ends
  // (a fast double-tap; a press made during a hit-stop, replayed on its first free tick, while the frozen
  // cooldown still runs).
  if (pressed.boost) {
    if (!quickBoost(w, bot, intent, move, moveAmt, pressed.jet, fromGround)) bufferBoost(w, bot);
  } else if (bot.boostQueue > 0 && bot.boostCooldown <= 0) {
    bot.boostQueue = 0;
    quickBoost(w, bot, intent, move, moveAmt, pressed.jet, fromGround);
  }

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

/**
 * Whether a quick-boost would fire now: off its cooldown, not in hit-stun and thrusters online (not stalled).
 * The one readiness rule: quickBoost, World.controlBot (leaving a rail) and the HUD's BOOST chip all read it.
 */
export function canQuickBoost(bot: Bot): boolean {
  return bot.boostCooldown <= 0 && bot.hitstun <= 0 && thrustersOnline(bot);
}

/**
 * A quick-boost press refused only by the cooldown waits boostBuffer, then fires as the cooldown ends (applyControl,
 * or World.controlBot for a bot on a rail, which leaves the rail to fire it).
 */
export function bufferBoost(w: World, bot: Bot): void {
  if (bot.boostCooldown > 0 && bot.hitstun <= 0 && thrustersOnline(bot)) bot.boostQueue = w.tuning.movement.boostBuffer;
}

/**
 * Quick-boost dash (Master Design controls: "Shift: sharp burst in movement direction; costs 25% Heat"). The direction:
 * - Soft-locked on a rival in play within boostLockRange, with the stick neutral or within boostLockConeDeg of
 *   the bearing to it: the heading lockLead gives for a boost-ram on the rival, if it gives one.
 * - Otherwise the stick, level (Space pressed on the same tick as Shift tilts it up by boostClimb; a Space
 *   held from earlier does not, so W+Shift while hovering stays level); with no stick, the aim.
 * From the ground (`fromGround`: grounded as the tick began, so also on the tick Space jumps the bot off it), an aim
 * below the horizon is levelled and lockLead's lead point is never below the bot.
 * Near the ceiling its upward part fades with thinAir. Velocity along it is raised to boostSpeed × boostMult
 * (never lowered: a faster bot keeps its speed), and the motion across it keeps boostKeepPerp, so the burst
 * snaps to the new heading. Opens the boost window (less drag and gravity, boost-ram bonus), then the settle
 * back to cruise speed (integrate). Works on the ground and in the air; not in hit-stun, not while stalled, not
 * during its cooldown. Returns whether it fired.
 */
export function quickBoost(
  w: World,
  bot: Bot,
  intent: BotIntent,
  move: Vector3,
  moveAmt: number,
  jetPressed = false,
  fromGround = bot.grounded,
): boolean {
  const m = w.tuning.movement;
  if (!canQuickBoost(bot)) return false;
  const boostSpeed = m.boostSpeed * profileOf(bot).boostMult;
  if (!lockLead(w, bot, intent.lockTarget, move, moveAmt, boostSpeed, fromGround, boostDir)) {
    if (moveAmt > 0.2) {
      boostDir.set(move.x, 0, move.z).normalize();
      if (jetPressed) boostDir.setY(m.boostClimb).normalize();
    } else {
      boostDir.copy(intent.aim);
      if (boostDir.lengthSq() < 1e-6) facingDir(bot.yaw, boostDir);
      // From the ground an aim below the horizon is levelled (on the tick Space jumps the bot off, too): standing,
      // it would only drive the bot into the floor.
      if (fromGround && boostDir.y < 0) boostDir.y = 0;
    }
  }
  if (boostDir.lengthSq() < 1e-6) facingDir(bot.yaw, boostDir);
  boostDir.normalize();
  const along = bot.vel.dot(boostDir);
  const speed = Math.max(along, boostSpeed);
  bot.vel.addScaledVector(boostDir, -along).multiplyScalar(m.boostKeepPerp);
  // Thin air near the ceiling takes the lift out of the burst: its upward part fades (to none at thinAirEnd).
  if (boostDir.y > 0) boostDir.y *= thinAir(w, bot);
  bot.vel.addScaledVector(boostDir, speed);
  // (Straight up at the very top the burst is nothing; a zero boostDir ends the settle on its first tick.)
  bot.boostDir.copy(boostDir).normalize();
  bot.boostCooldown = m.boostCooldown;
  bot.boostQueue = 0;
  bot.boostTime = m.boostWindow;
  bot.boostSettling = true;
  if (boostDir.y > 0.05) bot.grounded = false;
  bot.launched = false; // Self-propulsion ends a launch.
  w.emit({ type: 'jet', bot: bot.id, kind: 'boost' });
  // Heat last: a boost that tips the bar to 100 % still fires, then the stall begins.
  addHeat(w, bot, m.boostHeat, false);
  return true;
}

/**
 * The heading for a lock-aimed quick-boost, written to `out`; false when it does not apply (no lock, the rival is
 * out, closer than 1 mm or beyond boostLockRange, or the stick points more than boostLockConeDeg off the
 * horizontal bearing to it) or there is no heading to fly, as for a rival standing straight below a grounded bot.
 * It aims at the lead point, where the rival will be after dist / `boostSpeed` (at most 0.5 s), raised by
 * boostLockGravComp of the fall over that time. The boost keeps boostKeepPerp of the bot's motion across its
 * heading, which carries the bot off the heading as it flies, so the heading is aimed off the other way by
 * boostKeepPerp × that motion × the time boostFlightTime gives for the flight along the heading to the lead point
 * (no cap), from the speed quickBoost gives the bot along the heading. From the ground (`fromGround`, as quickBoost)
 * the lead never points down, so the boost does not dive at a rival below. Standing on the ground the heading never
 * points down either, so the drift is worked out across a heading the boost can fly; on the tick Space jumps the
 * bot off, the heading may tilt down, against the share of the jump's lift the boost keeps.
 */
function lockLead(
  w: World,
  bot: Bot,
  lockTarget: number,
  move: Vector3,
  moveAmt: number,
  boostSpeed: number,
  fromGround: boolean,
  out: Vector3,
): boolean {
  const m = w.tuning.movement;
  const tgt = lockTarget >= 0 && lockTarget !== bot.id ? w.bots[lockTarget] : undefined;
  if (!tgt || tgt.out) return false;
  toLock.subVectors(tgt.pos, bot.pos);
  const dist = toLock.length();
  if (dist < 1e-3 || dist > m.boostLockRange) return false;
  const hl = Math.hypot(toLock.x, toLock.z);
  // A rival straight above or below has no bearing: any stick direction counts.
  if (moveAmt > 0.2 && hl > 1e-3) {
    const cos = (toLock.x * move.x + toLock.z * move.z) / (hl * Math.hypot(move.x, move.z));
    if (cos < Math.cos((m.boostLockConeDeg * Math.PI) / 180)) return false;
  }
  const tl = Math.min(0.5, dist / Math.max(1e-3, boostSpeed));
  lead.copy(toLock).addScaledVector(tgt.vel, tl);
  lead.y += 0.5 * m.gravity * m.boostLockGravComp * tl * tl;
  if (fromGround && lead.y < 0) lead.y = 0;
  if (lead.lengthSq() <= 1e-6) return false;
  // Over the flight the kept motion across the heading carries the bot boostKeepPerp × v⊥ × t off it (drag and
  // gravity aside), t being the boost's flight time along the heading to the lead point, from boostSpeed or the
  // bot's own speed along the heading if faster (quickBoost never slows it): aim that far the other way. v⊥ and t
  // both depend on the heading, so each pass turns the heading towards the one its drift calls for, until that turn
  // is under 1e-4 rad (at most 128 passes). Taken whole, a turn can overshoot and the next swing back, so from each
  // pass that turns against the last, passes take a quarter less of their turn: all of it, then three quarters, a
  // half, a quarter, and never less than a tenth.
  const cruise = m.boostCruiseOverRun * profileOf(bot).maxGroundSpeed;
  heading.copy(lead).normalize();
  lastTurn.set(0, 0, 0);
  let share = 1;
  for (let pass = 0; pass < 128; pass++) {
    const t = boostFlightTime(m, Math.max(boostSpeed, bot.vel.dot(heading)), cruise, Math.max(0, lead.dot(heading)));
    drift.copy(bot.vel).addScaledVector(heading, -bot.vel.dot(heading)).multiplyScalar(m.boostKeepPerp * t);
    out.copy(lead).sub(drift);
    if (bot.grounded && out.y < 0) out.y = 0;
    if (out.lengthSq() <= 1e-6) return false;
    const turn = out.normalize().sub(heading);
    if (turn.dot(lastTurn) < 0) share = Math.max(0.1, share - 0.25);
    lastTurn.copy(turn);
    heading.addScaledVector(turn, share).normalize();
    if (turn.lengthSq() < 1e-8) break;
  }
  out.copy(heading);
  return true;
}

/**
 * Seconds a quick-boost takes to carry the bot `d` m along its heading: at `speed` through boostWindow, then
 * slowing at boostSettle to `cruise` (integrate's settle), then at cruise. With no settle, or a cruise no slower
 * than `speed`, it stays at `speed`. Drag and gravity are left out.
 */
function boostFlightTime(m: Tuning['movement'], speed: number, cruise: number, d: number): number {
  const v = Math.max(1e-3, speed);
  const inWindow = v * m.boostWindow;
  const rate = m.boostSettle;
  if (d <= inWindow || rate <= 0 || cruise >= v) return d / v;
  const settle = (v * v - cruise * cruise) / (2 * rate);
  const rest = d - inWindow;
  if (rest <= settle) return m.boostWindow + (v - Math.sqrt(v * v - 2 * rate * rest)) / rate;
  return m.boostWindow + (v - cruise) / rate + (rest - settle) / Math.max(1e-3, cruise);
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

/**
 * Gravity, drag, the boost settle, speed cap and position integration. After a quick-boost's window the bot
 * slows along the boost's direction at boostSettle until it is down to boostCruiseOverRun × its run speed
 * (Game Feel: "snappy without endless empty flight"); the same on the ground (no skid then) and in the air.
 */
export function integrate(w: World, bot: Bot): void {
  const m = w.tuning.movement;
  const boosting = bot.boostTime > 0;
  bot.vel.y -= m.gravity * (boosting ? m.boostGravityScale : 1) * DT;
  const speed = bot.vel.length();
  if (speed > 1e-6) {
    let drag = m.airDragLinear * speed + m.airDragQuadratic * speed * speed;
    if (bot.grapple.slingshot > 0) drag *= w.tuning.grapple.slingshotDragScale;
    if (boosting) drag *= m.boostDragScale;
    const k = Math.max(0, 1 - (drag * DT) / speed);
    bot.vel.multiplyScalar(k);
  }
  if (bot.boostSettling && !boosting) {
    const cruise = m.boostCruiseOverRun * profileOf(bot).maxGroundSpeed;
    const along = bot.vel.dot(bot.boostDir);
    if (along > cruise) bot.vel.addScaledVector(bot.boostDir, -Math.min(along - cruise, m.boostSettle * DT));
    else bot.boostSettling = false;
  }
  // Thin air (see thinAir): unless launched, a bot rises no faster than gravity can stop by thinAirEnd below
  // the ceiling (with gravity tuned off, it only stops there).
  if (bot.vel.y > 0 && !bot.launched) {
    const room = w.arena.ceilingY - m.thinAirEnd - bot.pos.y;
    const cap = room <= 0 ? 0 : m.gravity > 0 ? Math.sqrt(2 * m.gravity * room) : Infinity;
    if (bot.vel.y > cap) bot.vel.y = cap;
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

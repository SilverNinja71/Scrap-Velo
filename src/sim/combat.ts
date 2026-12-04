import { Vector3 } from 'three';
import { profileOf, type Bot } from './bot';
import { HARD_SPEED_CAP, NO_BOT, toMph } from './constants';
import { sweptPointSphere } from './collision';
import { releaseGrapple, snapCablesOn, isTetheredByEnemy } from './grapple';
import { detachRail } from './heat';
import type { Tuning } from './tuning';
import type { World } from './world';

/**
 * Momentum-damage & Instability (Work split 1.2) and the counterplay states
 * that interact with hits (1.3): Magnetic Pulse Parry, EMP Cable-Snap and
 * Mace-to-Mace Clash.
 *
 * Impact speed = |attacker velocity − target velocity| + a small swing bonus.
 * Speed in mph drives everything:
 *
 *   gain%     = scale · (mph / 10)^exponent            (mph ≥ 15)
 *             = minimal · mph / 15                      (mph < 15)
 *   knockback = (base + perMph · mph) · (1 + instability/100 · growth)
 *               · attacker mace mult · target knockbackTaken
 *   hit-stop  = 60 ms · mph / 80, clamped, · attacker hit-stop mult
 *   ≥ 80 mph  → radial shockwave: push = shockwaveKnockback · falloff · knockbackTaken
 *               · (1 + instability/100 · growth), Instability counted after its own gain
 *
 * Knockback is a launch: a velocity change queued with addLaunch and landed by applyLaunch on the
 * target's first tick out of hit-stop.
 */

export interface HitOutcome {
  speedMph: number;
  instabilityGain: number;
  knockback: number;
  hitstop: number;
  hitstun: number;
  shockwave: boolean;
}

/** Pure formula, exposed for tests, AI threat estimates and HUD previews. */
export function computeHit(
  t: Tuning,
  attacker: Bot,
  target: Bot,
  relativeSpeed: number,
  charge: number,
): HitOutcome {
  const c = t.combat;
  const pa = profileOf(attacker);
  const pb = profileOf(target);
  const speedMph = toMph(relativeSpeed) + c.tapSwingBonusMph + c.chargeSwingBonusMph * charge;
  const minimal = speedMph < c.minimalHitMph;
  let gain = minimal
    ? (c.minimalHitInstability * speedMph) / c.minimalHitMph
    : c.instabilityScale * Math.pow(speedMph / 10, c.instabilityExponent);
  gain *= pa.maceInstabilityMult * (1 + c.chargeInstabilityBonus * charge);
  const after = target.instability + gain;
  const growth = 1 + (after / 100) * c.knockbackGrowth;
  let kb =
    (c.knockbackBase + c.knockbackPerMph * speedMph) *
    growth *
    pa.maceKnockbackMult *
    (1 + c.chargeKnockbackBonus * charge) *
    pb.knockbackTaken;
  if (minimal) kb = Math.min(kb, c.minimalKnockbackMax * growth);
  kb = Math.min(kb, HARD_SPEED_CAP);
  const hitstop =
    Math.min(c.hitstopMax, Math.max(c.hitstopMin, (c.hitstopAt80Mph * speedMph) / 80)) * pa.hitstopMult;
  return {
    speedMph,
    instabilityGain: gain,
    knockback: kb,
    hitstop,
    hitstun: Math.min(c.hitstunMax, kb * c.hitstunPerMps),
    shockwave: speedMph >= c.shockwaveMph,
  };
}

const relV = new Vector3();
const toT = new Vector3();
const dir = new Vector3();
const a = new Vector3();
const b = new Vector3();

/** Launch direction: mostly along the strike, lifted unless it is a downward spike. */
export function launchDirection(t: Tuning, attacker: Bot, target: Bot, out: Vector3): Vector3 {
  relV.subVectors(attacker.mace.vel, target.vel);
  toT.subVectors(target.pos, attacker.pos);
  if (toT.lengthSq() < 1e-6) toT.set(0, 0, -1);
  toT.normalize();
  if (relV.lengthSq() > 1e-6) relV.normalize();
  else relV.copy(toT);
  out.copy(relV).multiplyScalar(0.7).addScaledVector(toT, 0.3);
  if (out.lengthSq() < 1e-6) out.copy(toT);
  out.normalize();
  if (out.y > t.combat.spikeThresholdY) {
    out.y += t.combat.launchLift;
    out.normalize();
  }
  return out;
}

function knockOff(w: World, bot: Bot): void {
  if (bot.grapple.phase !== 'none') releaseGrapple(w, bot, false);
  if (bot.rail.id >= 0) detachRail(w, bot);
  if (bot.mace.phase === 'swing' || bot.mace.phase === 'charging') {
    bot.mace.phase = 'recovery';
    bot.mace.timer = w.tuning.combat.swingRecovery;
  }
}

/** Where a launch came from. Hits and shockwaves carry kill credit and mark the bot `launched`; clash pushes do neither. */
export type LaunchKind = 'hit' | 'shockwave' | 'clash';

/**
 * Queues a launch on `target`; applyLaunch lands it on the target's first tick out of hit-stop (the
 * next tick if it is not frozen). Every hit, shockwave and clash push goes through here, so launches
 * that arrive while one is waiting (a tap during another hit's freeze, a shockwave on a frozen
 * bystander, two clashes at once) add up instead of overwriting each other, clamped to HARD_SPEED_CAP.
 * Kill credit moves to `by` unless the credited launch already waiting is stronger, so a tap cannot
 * steal a ring-out from the hit that caused it.
 */
export function addLaunch(w: World, target: Bot, launch: Vector3, by: number, kind: LaunchKind): void {
  const credited = kind !== 'clash';
  const creditedWaiting = target.hasPendingLaunch && target.pendingLaunchHit;
  const takesCredit = credited && (!creditedWaiting || launch.length() >= target.pendingLaunch.length());
  if (target.hasPendingLaunch) target.pendingLaunch.add(launch);
  else {
    target.pendingLaunch.copy(launch);
    target.hasPendingLaunch = true;
    target.pendingLaunchHit = false;
  }
  const len = target.pendingLaunch.length();
  if (len > HARD_SPEED_CAP) target.pendingLaunch.multiplyScalar(HARD_SPEED_CAP / len);
  if (credited) target.pendingLaunchHit = true;
  if (takesCredit) {
    target.lastHitBy = by;
    target.lastHitTick = w.tick;
  }
}

const launchDir = new Vector3();

/**
 * Lands a bot's pending launch. A launch changes velocity rather than replacing it: only the part of
 * the bot's own motion that opposes the launch is cancelled, then the launch is added. A target at
 * rest leaves at exactly the launch; a fast one keeps its speed plus the nudge, so a standing tap
 * cannot stop a slingshotting bot dead. integrate() still applies HARD_SPEED_CAP this tick.
 */
export function applyLaunch(w: World, bot: Bot): void {
  if (!bot.hasPendingLaunch) return;
  // The rail would overwrite the launch on its next update; vel still holds the rail velocity.
  if (bot.rail.id >= 0) detachRail(w, bot);
  const launch = bot.pendingLaunch;
  const len = launch.length();
  if (len > 1e-9) {
    launchDir.copy(launch).multiplyScalar(1 / len);
    const along = bot.vel.dot(launchDir);
    if (along < 0) bot.vel.addScaledVector(launchDir, -along);
    bot.vel.add(launch);
  }
  if (bot.pendingLaunchHit) bot.launched = true;
  launch.set(0, 0, 0);
  bot.hasPendingLaunch = false;
  bot.pendingLaunchHit = false;
  bot.grounded = false;
}

const launchVec = new Vector3();

export function resolveHit(w: World, attacker: Bot, target: Bot, point: Vector3): void {
  const t = w.tuning;
  const relSpeed = relV.subVectors(attacker.vel, target.vel).length();
  const charge = attacker.mace.swingCharge;
  const out = computeHit(t, attacker, target, relSpeed, charge);
  launchDirection(t, attacker, target, dir);

  target.instability += out.instabilityGain;
  attacker.hitstop = Math.max(attacker.hitstop, out.hitstop);
  target.hitstop = Math.max(target.hitstop, out.hitstop);
  addLaunch(w, target, launchVec.copy(dir).multiplyScalar(out.knockback), attacker.id, 'hit');
  target.hitstun = Math.max(target.hitstun, out.hitstun);
  if (out.knockback > t.combat.knockOffSpeed) knockOff(w, target);
  else if (target.mace.phase === 'swing') {
    target.mace.phase = 'recovery';
    target.mace.timer = t.combat.swingRecovery;
  }
  attacker.mace.hitList.push(target.id);

  w.emit({
    type: 'hit',
    attacker: attacker.id,
    target: target.id,
    point: point.clone(),
    dir: dir.clone(),
    speedMph: out.speedMph,
    instabilityGain: out.instabilityGain,
    instability: target.instability,
    knockback: out.knockback,
    hitstop: out.hitstop,
    shockwave: out.shockwave,
    charge,
  });

  if (out.shockwave) shockwave(w, attacker, target, point);
}

function shockwave(w: World, attacker: Bot, target: Bot, point: Vector3): void {
  const c = w.tuning.combat;
  const affected: number[] = [];
  for (const o of w.bots) {
    if (o.out || o.id === attacker.id || o.id === target.id) continue;
    a.subVectors(o.pos, point);
    const d = a.length();
    if (d > c.shockwaveRadius) continue;
    const f = 1 - d / c.shockwaveRadius;
    if (d > 1e-4) a.multiplyScalar(1 / d);
    else a.set(0, 1, 0);
    a.y += 0.3;
    a.normalize();
    // Instability amplifies the push the same way it amplifies a direct hit (counted after this gain).
    const gain = c.shockwaveInstability * f;
    const growth = 1 + ((o.instability + gain) / 100) * c.knockbackGrowth;
    const kb = Math.min(c.shockwaveKnockback * f * profileOf(o).knockbackTaken * growth, HARD_SPEED_CAP);
    o.instability += gain;
    addLaunch(w, o, a.multiplyScalar(kb), attacker.id, 'shockwave');
    o.hitstun = Math.max(o.hitstun, Math.min(c.hitstunMax, kb * c.hitstunPerMps));
    if (kb > c.knockOffSpeed) knockOff(w, o);
    affected.push(o.id);
  }
  w.emit({ type: 'shockwave', source: attacker.id, point: point.clone(), radius: c.shockwaveRadius, affected });
}

/** Magnetic Pulse Parry: the strike is deflected back into the attacker. */
export function resolveParry(w: World, attacker: Bot, defender: Bot, point: Vector3): void {
  const d = w.tuning.defense;
  // Reverse the attacker's velocity relative to the defender at 50 %.
  relV.subVectors(attacker.vel, defender.vel);
  attacker.vel.copy(defender.vel).addScaledVector(relV, -d.parryRecoil);
  attacker.mace.phase = 'recovery';
  attacker.mace.timer = w.tuning.combat.swingRecovery;
  attacker.mace.stagger = d.attackerStagger;
  attacker.mace.hitList.push(defender.id);
  attacker.hitstop = Math.max(attacker.hitstop, 0.05);
  defender.hitstop = Math.max(defender.hitstop, 0.05);
  defender.parrySucceeded = true;
  defender.parryTimer = 0;
  defender.parryCooldown = d.parrySuccessCooldown;
  defender.counterTimer = d.counterWindow;
  defender.counterTarget = attacker.id;
  w.emit({ type: 'parry', defender: defender.id, attacker: attacker.id, point: point.clone() });
}

/** LB press: EMP Cable-Snap if an enemy cable is on you, otherwise open a parry window. */
export function pressDefense(w: World, bot: Bot): void {
  const d = w.tuning.defense;
  if (isTetheredByEnemy(w, bot)) {
    if (bot.empCooldown > 0) return;
    const cut = snapCablesOn(w, bot);
    bot.empCooldown = d.empCooldown;
    for (const id of cut) w.emit({ type: 'cableSnap', defender: bot.id, attacker: id, point: bot.pos.clone() });
    return;
  }
  if (bot.parryCooldown > 0 || bot.parryTimer > 0) return;
  bot.parryTimer = d.parryWindow;
  bot.parrySucceeded = false;
}

/** Parry window upkeep: ends on release or after 0.3 s; a whiff costs 4 s. */
export function updateParry(w: World, bot: Bot, held: boolean, dt: number): void {
  if (bot.parryTimer <= 0) return;
  bot.parryTimer -= dt;
  if (bot.parryTimer <= 0 || !held) {
    bot.parryTimer = 0;
    if (!bot.parrySucceeded) {
      bot.parryCooldown = w.tuning.defense.parryMissCooldown;
      w.emit({ type: 'parryWhiff', bot: bot.id });
    }
  }
}

const mid = new Vector3();
const clashVec = new Vector3();

/** Mace-to-Mace Clash: two live swings meet → both freeze 80 ms and bounce apart. */
function checkClashes(w: World): void {
  const c = w.tuning.combat;
  const bots = w.bots;
  for (let i = 0; i < bots.length; i++) {
    const A = bots[i];
    if (A.out || A.mace.phase !== 'swing') continue;
    for (let j = i + 1; j < bots.length; j++) {
      const B = bots[j];
      if (B.out || B.mace.phase !== 'swing') continue;
      a.subVectors(A.mace.prevPos, B.mace.prevPos);
      b.subVectors(A.mace.pos, B.mace.pos);
      const r = profileOf(A).maceRadius + profileOf(B).maceRadius;
      if (sweptPointSphere(a, b, r) < 0) continue;
      if (relV.subVectors(A.mace.vel, B.mace.vel).length() < c.clashMinClosingSpeed) continue;
      mid.addVectors(A.mace.pos, B.mace.pos).multiplyScalar(0.5);
      dir.subVectors(A.pos, B.pos);
      if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
      dir.normalize();
      for (const [bot, sign] of [
        [A, 1],
        [B, -1],
      ] as const) {
        bot.mace.phase = 'recovery';
        bot.mace.timer = c.swingRecovery;
        bot.hitstop = Math.max(bot.hitstop, c.clashHitstop);
        clashVec.copy(dir).multiplyScalar((sign * c.clashPush) / Math.sqrt(profileOf(bot).mass));
        clashVec.y += 4;
        addLaunch(w, bot, clashVec, NO_BOT, 'clash');
      }
      w.emit({ type: 'clash', a: A.id, b: B.id, point: mid.clone(), hitstop: c.clashHitstop });
    }
  }
}

const hitPoint = new Vector3();

/** Clashes first, then swept mace-vs-body hits. */
export function resolveMaceContacts(w: World): void {
  checkClashes(w);
  for (const A of w.bots) {
    if (A.out || A.hitstop > 0 || A.mace.phase !== 'swing') continue;
    const rm = profileOf(A).maceRadius;
    for (const B of w.bots) {
      if (B.id === A.id || B.out || A.mace.hitList.includes(B.id)) continue;
      a.subVectors(A.mace.prevPos, B.prevPos);
      b.subVectors(A.mace.pos, B.pos);
      const tHit = sweptPointSphere(a, b, rm + profileOf(B).radius);
      if (tHit < 0) continue;
      hitPoint.lerpVectors(A.mace.prevPos, A.mace.pos, tHit);
      if (B.invuln > 0) {
        A.mace.hitList.push(B.id);
        continue;
      }
      if (B.parryTimer > 0) resolveParry(w, A, B, hitPoint);
      else resolveHit(w, A, B, hitPoint);
      if (A.mace.phase !== 'swing') break;
    }
  }
}

/** Who gets credit for a ring-out right now. */
export function ringOutCredit(w: World, bot: Bot): number {
  if (bot.lastHitBy === NO_BOT) return NO_BOT;
  const window = w.tuning.combat.killCreditWindow * w.tickRate;
  return w.tick - bot.lastHitTick <= window ? bot.lastHitBy : NO_BOT;
}

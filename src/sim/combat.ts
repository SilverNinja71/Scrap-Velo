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
 * Impact speed = min(|vA − vB|, |vA| + targetSpeedCredit · |vB|) + a small swing bonus (see
 * impactSpeed: the striker's own speed is the weapon; a cable between the two counts the full |vA − vB|).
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

/**
 * Impact speed of a strike in m/s: the closing speed, but never more than the striker's own speed plus a
 * share (`combat.targetSpeedCredit`) of the target's. Velocity is the weapon of the bot that swings: a
 * standing swing at a diver gets only a sliver of the diver's speed, a chase at equal speeds still barely
 * nudges, and a dive into a target at rest scores its full speed.
 * Exception: when either bot's grapple is latched onto the other, the cable makes them one system and the
 * full closing speed counts, so reeling a rival into your mace (winch yank-and-smash) still hits hard.
 * `vA` / `vB` default to the bots' velocities; the contact pass passes the ones from before a same-tick
 * body bump when the mace got there first.
 */
export function impactSpeed(
  t: Tuning,
  attacker: Bot,
  target: Bot,
  vA: Vector3 = attacker.vel,
  vB: Vector3 = target.vel,
): number {
  const dx = vA.x - vB.x;
  const dy = vA.y - vB.y;
  const dz = vA.z - vB.z;
  const closing = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (latchedOnto(attacker, target) || latchedOnto(target, attacker)) return closing;
  return Math.min(closing, vA.length() + t.combat.targetSpeedCredit * vB.length());
}

function latchedOnto(bot: Bot, other: Bot): boolean {
  return bot.grapple.phase === 'latched' && bot.grapple.targetBot === other.id;
}

/**
 * Pure formula, exposed for tests, AI threat estimates and HUD previews. `impactSpeed` is in m/s: pass
 * `impactSpeed(t, attacker, target)` (above) to preview what a strike landing now would score.
 */
export function computeHit(
  t: Tuning,
  attacker: Bot,
  target: Bot,
  impactSpeed: number,
  charge: number,
): HitOutcome {
  const c = t.combat;
  const pa = profileOf(attacker);
  const pb = profileOf(target);
  const speedMph = toMph(impactSpeed) + c.tapSwingBonusMph + c.chargeSwingBonusMph * charge;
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

/**
 * Launch direction: mostly along the strike (the mace head's velocity relative to the target), lifted
 * unless it is a downward spike. `targetVel` is the target's velocity by default; the contact pass passes
 * the one from before a same-tick body bump when the mace got there first.
 */
export function launchDirection(
  t: Tuning,
  attacker: Bot,
  target: Bot,
  out: Vector3,
  targetVel: Vector3 = target.vel,
): Vector3 {
  relV.subVectors(attacker.mace.vel, targetVel);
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

/**
 * Where a launch came from. Hits and shockwaves carry kill credit, and mark the bot `launched` when that
 * one hit or shockwave is stronger than knockOffSpeed; clash pushes do neither.
 */
export type LaunchKind = 'hit' | 'shockwave' | 'clash';

/**
 * Queues a launch on `target`; applyLaunch lands it on the target's first tick out of hit-stop (the
 * next tick if it is not frozen). Every hit, shockwave and clash push goes through here, so launches
 * that arrive while one is waiting (a tap during another hit's freeze, a shockwave on a frozen
 * bystander, two clashes at once) add up instead of overwriting each other, clamped to HARD_SPEED_CAP.
 * Kill credit moves to `by` unless the credited launch already waiting (that one hit or shockwave, not
 * the merged sum, so clash pushes never count) is stronger: a tap cannot steal a ring-out from the hit
 * that caused it. Whether the bot ends up `launched` is decided per part too (pendingLaunchKnock), exactly
 * as knock-off is.
 */
export function addLaunch(w: World, target: Bot, launch: Vector3, by: number, kind: LaunchKind): void {
  const credited = kind !== 'clash';
  const l = launch.length();
  if (!target.hasPendingLaunch) {
    target.pendingLaunch.set(0, 0, 0);
    target.hasPendingLaunch = true;
    target.pendingLaunchHit = false;
    target.pendingLaunchKnock = false;
    target.pendingLaunchCredit = 0;
  }
  const takesCredit = credited && (!target.pendingLaunchHit || l >= target.pendingLaunchCredit);
  target.pendingLaunch.add(launch);
  const len = target.pendingLaunch.length();
  if (len > HARD_SPEED_CAP) target.pendingLaunch.multiplyScalar(HARD_SPEED_CAP / len);
  if (credited) {
    target.pendingLaunchHit = true;
    if (l > w.tuning.combat.knockOffSpeed) target.pendingLaunchKnock = true;
  }
  if (takesCredit) {
    target.pendingLaunchCredit = l;
    target.lastHitBy = by;
    target.lastHitTick = w.tick;
  }
}

const launchDir = new Vector3();

/**
 * Lands a bot's pending launch. A launch changes velocity rather than replacing it: the part of the
 * bot's own motion that opposes the launch is cancelled, but never more of it than the launch's own
 * strength, then the launch is added. So a hit or shockwave changes velocity by at most twice its
 * strength: a target at rest leaves at exactly the launch, and a fast one flying against it only loses
 * as much speed as the hit had, so a standing tap cannot stop a slingshotting bot dead. A launch made
 * only of clash pushes cancels the whole closing motion (a clash resets neutral spacing).
 * integrate() still applies HARD_SPEED_CAP this tick.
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
    if (along < 0) bot.vel.addScaledVector(launchDir, bot.pendingLaunchHit ? Math.min(-along, len) : -along);
    bot.vel.add(launch);
  }
  // Only a hit or shockwave past knockOffSpeed (one that also knocked the bot off its cable, rail and
  // swing) makes it a projectile that breaks barriers and bounces. Light taps and clash pushes do not,
  // however many of them add up in one freeze: a fast bot they nudge keeps flying on its own speed.
  if (bot.pendingLaunchKnock) bot.launched = true;
  endBoost(bot);
  launch.set(0, 0, 0);
  bot.hasPendingLaunch = false;
  bot.pendingLaunchHit = false;
  bot.pendingLaunchKnock = false;
  bot.pendingLaunchCredit = 0;
  bot.grounded = false;
}

const launchVec = new Vector3();

/** Lands a scored strike: Instability, hit-stop on both bots, the launch, knock-off and the hit event. */
function applyHit(
  w: World,
  attacker: Bot,
  target: Bot,
  point: Vector3,
  out: HitOutcome,
  launchDir: Vector3,
  source: 'mace' | 'ram',
): void {
  const t = w.tuning;
  target.instability += out.instabilityGain;
  attacker.hitstop = Math.max(attacker.hitstop, out.hitstop);
  target.hitstop = Math.max(target.hitstop, out.hitstop);
  addLaunch(w, target, launchVec.copy(launchDir).multiplyScalar(out.knockback), attacker.id, 'hit');
  target.hitstun = Math.max(target.hitstun, out.hitstun);
  if (out.knockback > t.combat.knockOffSpeed) knockOff(w, target);
  else if (target.mace.phase === 'swing') {
    target.mace.phase = 'recovery';
    target.mace.timer = t.combat.swingRecovery;
  }
  if (source === 'mace') attacker.mace.hitList.push(target.id);

  w.emit({
    type: 'hit',
    source,
    attacker: attacker.id,
    target: target.id,
    point: point.clone(),
    dir: launchDir.clone(),
    speedMph: out.speedMph,
    instabilityGain: out.instabilityGain,
    instability: target.instability,
    knockback: out.knockback,
    hitstop: out.hitstop,
    shockwave: out.shockwave,
    charge: source === 'mace' ? attacker.mace.swingCharge : 0,
  });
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

/**
 * Magnetic Pulse Parry: the strike is deflected back into the attacker, who leaves at `recoil` (its
 * velocity relative to the defender reversed at parryRecoil, worked out by the contact pass).
 */
function applyParry(w: World, attacker: Bot, defender: Bot, point: Vector3, recoil: Vector3): void {
  const d = w.tuning.defense;
  // Rails do not protect: the rail would rebuild the grinder's velocity after the freeze, erasing the recoil.
  if (attacker.rail.id >= 0) detachRail(w, attacker);
  attacker.vel.copy(recoil);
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

/**
 * What LB does right now: an EMP Cable-Snap while an enemy cable is on the bot and the EMP is ready,
 * otherwise a parry. The HUD reads this so its LB chip cannot drift from pressDefense.
 */
export function defenseAction(w: World, bot: Bot): 'emp' | 'parry' {
  return bot.empCooldown <= 0 && isTetheredByEnemy(w, bot) ? 'emp' : 'parry';
}

/**
 * LB press: EMP Cable-Snap if an enemy cable is on you and the EMP is ready, otherwise open a parry
 * window. While the EMP cools down, LB parries even with a cable on you.
 */
export function pressDefense(w: World, bot: Bot): void {
  const d = w.tuning.defense;
  if (defenseAction(w, bot) === 'emp') {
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

/** Clashing pairs found this pass (scratch, rewritten every pass). */
const clashPairs: { a: Bot; b: Bot }[] = [];

function clashPush(w: World, bot: Bot, away: Vector3, sign: number): void {
  const c = w.tuning.combat;
  // A mace clash ends both swings; a boost-clash leaves an idle mace alone.
  if (bot.mace.phase === 'swing' || bot.mace.phase === 'charging') {
    bot.mace.phase = 'recovery';
    bot.mace.timer = c.swingRecovery;
  }
  bot.hitstop = Math.max(bot.hitstop, c.clashHitstop);
  clashVec.copy(away).multiplyScalar((sign * c.clashPush) / Math.sqrt(profileOf(bot).mass));
  clashVec.y += 4;
  addLaunch(w, bot, clashVec, NO_BOT, 'clash');
}

/**
 * Mace-to-Mace Clash: two live swings meet → both freeze 80 ms and bounce apart. A swing frozen in
 * hit-stop is not live: its mace has not moved since the freeze began, so it cannot clash (as it cannot hit). Every pair is judged on
 * the swings as they stood when the pass began, then all clashes apply, so a bot in several clashes gets
 * every push (added up by addLaunch) and no pair is skipped because another clash came first.
 */
function checkClashes(w: World): void {
  const c = w.tuning.combat;
  const bots = w.bots;
  let count = 0;
  for (let i = 0; i < bots.length; i++) {
    const A = bots[i];
    if (A.out || A.hitstop > 0 || A.mace.phase !== 'swing') continue;
    for (let j = i + 1; j < bots.length; j++) {
      const B = bots[j];
      if (B.out || B.hitstop > 0 || B.mace.phase !== 'swing') continue;
      a.subVectors(A.mace.prevPos, B.mace.prevPos);
      b.subVectors(A.mace.pos, B.mace.pos);
      const r = profileOf(A).maceRadius + profileOf(B).maceRadius;
      if (sweptPointSphere(a, b, r) < 0) continue;
      if (relV.subVectors(A.mace.vel, B.mace.vel).length() < c.clashMinClosingSpeed) continue;
      const pair = clashPairs[count] ?? (clashPairs[count] = { a: A, b: B });
      pair.a = A;
      pair.b = B;
      count++;
    }
  }
  for (let k = 0; k < count; k++) {
    const A = clashPairs[k].a;
    const B = clashPairs[k].b;
    mid.addVectors(A.mace.pos, B.mace.pos).multiplyScalar(0.5);
    dir.subVectors(A.pos, B.pos);
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    dir.normalize();
    clashPush(w, A, dir, 1);
    clashPush(w, B, dir, -1);
    w.emit({ type: 'clash', a: A.id, b: B.id, point: mid.clone(), hitstop: c.clashHitstop, ram: false });
  }
}

/**
 * What World.collideBots saw this tick, so a strike landing on the tick two bodies bump is scored from
 * before the bump when the mace got there first. Per-tick scratch owned by the World: rewritten every
 * step before the contact pass reads it, never part of a snapshot.
 */
export interface BodyContacts {
  /** Bot count the arrays were filled for; both are indexed by bot id. */
  n: number;
  /** Each bot's velocity before this tick's body collisions. */
  velBefore: Vector3[];
  /** For two bots whose bodies collided this tick, when within it they met (0..1), else −1. Index a·n + b. */
  time: number[];
}

/** One mace reaching a body this tick. */
interface MaceContact {
  attacker: Bot;
  target: Bot;
  /** When within the tick (0..1) the mace reached the target. */
  tHit: number;
  point: Vector3;
  kind: 'invulnerable' | 'parry' | 'hit';
  /** Hit: outcome and launch direction, scored before any contact of the pass is applied. */
  out: HitOutcome | null;
  dir: Vector3;
  /** Parry: the attacker's velocity after the recoil. */
  recoil: Vector3;
  /** Its attacker was parried earlier in the pass, so this swing is over. */
  dropped: boolean;
}

/** Contacts found this pass, [0, count) live (scratch, rewritten every pass; records are reused). */
const contacts: MaceContact[] = [];

function addContact(count: number, attacker: Bot, target: Bot, tHit: number): void {
  let c = contacts[count];
  if (!c) {
    c = {
      attacker,
      target,
      tHit,
      point: new Vector3(),
      kind: 'hit',
      out: null,
      dir: new Vector3(),
      recoil: new Vector3(),
      dropped: false,
    };
    contacts[count] = c;
  }
  c.attacker = attacker;
  c.target = target;
  c.tHit = tHit;
  c.point.lerpVectors(attacker.mace.prevPos, attacker.mace.pos, tHit);
  c.out = null;
  c.dropped = false;
}

/** Order within the tick: when the mace arrived, then attacker id, then target id. */
function contactBefore(x: MaceContact, y: MaceContact): boolean {
  if (x.tHit !== y.tHit) return x.tHit < y.tHit;
  if (x.attacker.id !== y.attacker.id) return x.attacker.id < y.attacker.id;
  return x.target.id < y.target.id;
}

/**
 * The mace contact pass, once per tick after every bot has moved: clashes, then swept mace-vs-body
 * contacts. Both are found against the state at the start of the pass and only then applied, so no
 * outcome depends on bot ids:
 *  - every hit is scored (impactSpeed, Instability, launch direction) before any hit of the pass lands;
 *  - contacts land in the order they happened within the tick, ties broken by attacker then target id;
 *  - being hit does not cancel your own contact this tick, so two swings that connect on the same tick
 *    both land (a trade); only a parry earlier in the pass ends the parried attacker's later contacts;
 *  - a target whose parry window was open when the pass began parries, an invulnerable one is skipped;
 *  - shockwaves go off after all hits, in contact order.
 * `body` is this tick's body-collision record from World.collideBots: a strike whose mace reached the
 * target before their bodies bumped this tick is scored, and parried, with the velocities from before.
 * The contact and clash lists are module scratch, so event listeners must not step a World.
 */
export function resolveMaceContacts(w: World, body?: BodyContacts): void {
  checkClashes(w);
  const t = w.tuning;
  let count = 0;
  for (const A of w.bots) {
    if (A.out || A.hitstop > 0 || A.mace.phase !== 'swing') continue;
    const rm = profileOf(A).maceRadius;
    for (const B of w.bots) {
      if (B.id === A.id || B.out || A.mace.hitList.includes(B.id)) continue;
      a.subVectors(A.mace.prevPos, B.prevPos);
      b.subVectors(A.mace.pos, B.pos);
      const tHit = sweptPointSphere(a, b, rm + profileOf(B).radius);
      if (tHit >= 0) addContact(count++, A, B, tHit);
    }
  }
  if (count === 0) return;

  // Insertion sort: a handful of contacts at most, and no allocation.
  for (let i = 1; i < count; i++) {
    const c = contacts[i];
    let j = i - 1;
    for (; j >= 0 && contactBefore(c, contacts[j]); j--) contacts[j + 1] = contacts[j];
    contacts[j + 1] = c;
  }

  // Score everything from the state before any contact lands.
  for (let k = 0; k < count; k++) {
    const c = contacts[k];
    const A = c.attacker;
    const B = c.target;
    if (B.invuln > 0) {
      c.kind = 'invulnerable';
      continue;
    }
    const f = body && A.id < body.n && B.id < body.n ? body.time[A.id * body.n + B.id] : -1;
    const beforeBump = f >= 0 && c.tHit < f;
    const vA = beforeBump ? body!.velBefore[A.id] : A.vel;
    const vB = beforeBump ? body!.velBefore[B.id] : B.vel;
    if (B.parryTimer > 0) {
      c.kind = 'parry';
      // Reverse the attacker's velocity relative to the defender at parryRecoil (50 %).
      c.recoil.copy(vB).addScaledVector(relV.subVectors(vA, vB), -t.defense.parryRecoil);
      continue;
    }
    c.kind = 'hit';
    c.out = computeHit(t, A, B, impactSpeed(t, A, B, vA, vB), A.mace.swingCharge);
    launchDirection(t, A, B, c.dir, vB);
  }

  for (let k = 0; k < count; k++) {
    const c = contacts[k];
    if (c.dropped) continue;
    const A = c.attacker;
    const B = c.target;
    if (c.kind === 'invulnerable') A.mace.hitList.push(B.id);
    else if (c.kind === 'hit') applyHit(w, A, B, c.point, c.out!, c.dir, 'mace');
    else {
      applyParry(w, A, B, c.point, c.recoil);
      // The parry ended this swing: its later contacts this tick never happen.
      for (let m = k + 1; m < count; m++) if (contacts[m].attacker === A) contacts[m].dropped = true;
    }
  }

  for (let k = 0; k < count; k++) {
    const c = contacts[k];
    if (!c.dropped && c.kind === 'hit' && c.out!.shockwave) shockwave(w, c.attacker, c.target, c.point);
  }
}

// ---------------------------------------------------------------- boost-ram

/**
 * One pair of bodies that touched this tick, recorded by World.collideBots before it pushes them apart.
 * Per-tick scratch owned by the World (records are reused), never part of a snapshot.
 */
export interface BodyPair {
  a: Bot;
  b: Bot;
  /** Unit contact normal, from a to b. */
  n: Vector3;
  /** Contact point (on a's surface, toward b). */
  point: Vector3;
  /** When within the tick the bodies met (0..1; 0 if they already overlapped). */
  met: number;
}

export interface BodyPairs {
  count: number;
  list: BodyPair[];
}

/** A ram found by the pass, scored from the state before any of the pass lands. */
interface RamContact {
  kind: 'hit' | 'clash';
  attacker: Bot;
  target: Bot;
  met: number;
  point: Vector3;
  /** Clash: unit direction from target to attacker. Hit: launch direction. */
  dir: Vector3;
  out: HitOutcome;
  /** Hit: the target was not frozen when the pass began, so its bump is undone (read before any ram lands). */
  resetVel: boolean;
}

const rams: RamContact[] = [];
const vRelRam = new Vector3();

/** A zeroed outcome to pass to computeRam (callers that run every tick keep one). */
export function blankOutcome(): HitOutcome {
  return { speedMph: 0, instabilityGain: 0, knockback: 0, hitstop: 0, hitstun: 0, shockwave: false };
}

/**
 * A boost-ram's outcome (pure; exported for tests, AI and HUD previews). `own` is the rammer's speed into
 * the target along the contact normal (m/s) and `theirs` the target's speed toward the rammer (negative
 * when fleeing). As with the mace, the rammer's own speed is the weapon: an oncoming target adds only
 * `targetSpeedCredit` of its speed, a fleeing one takes its full speed off. The open quick-boost window adds
 * `ramBoostBonusMph`. Then the mace formulas (computeHit) for Instability, knockback and hit-stun, with the
 * rammer's ramMult in place of the mace multipliers and no charge. Hit-stop has its own 20–60 ms ramp (capped
 * at ramHitstopMax), which a punchier build (hitstopMult) only steepens: it reaches the cap at
 * 80 / sqrt(hitstopMult) mph.
 */
export function computeRam(t: Tuning, rammer: Bot, target: Bot, own: number, theirs: number, out: HitOutcome = blankOutcome()): HitOutcome {
  const c = t.combat;
  const pa = profileOf(rammer);
  const pb = profileOf(target);
  const impact = ramImpact(c, own, theirs);
  const speedMph = toMph(impact) + (rammer.boostTime > 0 ? c.ramBoostBonusMph : 0);
  const minimal = speedMph < c.minimalHitMph;
  let gain = minimal
    ? (c.minimalHitInstability * speedMph) / c.minimalHitMph
    : c.instabilityScale * Math.pow(speedMph / 10, c.instabilityExponent);
  gain *= pa.ramMult;
  const growth = 1 + ((target.instability + gain) / 100) * c.knockbackGrowth;
  let kb = (c.knockbackBase + c.knockbackPerMph * speedMph) * growth * pa.ramMult * pb.knockbackTaken;
  if (minimal) kb = Math.min(kb, c.minimalKnockbackMax * growth);
  kb = Math.min(kb, HARD_SPEED_CAP);
  out.speedMph = speedMph;
  out.instabilityGain = gain;
  out.knockback = kb;
  // 20–60 ms (Game Feel: light hits 20 ms, heavy 80+ mph boost-rams 60 ms; a clash's 80 ms stays longer). A
  // punchier build only steepens the ramp.
  out.hitstop = Math.min(
    c.ramHitstopMax,
    Math.max(c.hitstopMin, ((c.hitstopAt80Mph * speedMph) / 80) * Math.sqrt(pa.hitstopMult)),
  );
  out.hitstun = Math.min(c.hitstunMax, kb * c.hitstunPerMps);
  out.shockwave = speedMph >= c.shockwaveMph;
  return out;
}

/** Launch direction of a ram: mostly along the rammer's velocity relative to the target, lifted unless a spike. */
function ramLaunchDirection(t: Tuning, n: Vector3, vA: Vector3, vB: Vector3, out: Vector3): Vector3 {
  vRelRam.subVectors(vA, vB);
  if (vRelRam.lengthSq() > 1e-6) vRelRam.normalize();
  else vRelRam.copy(n);
  out.copy(vRelRam).multiplyScalar(0.7).addScaledVector(n, 0.3);
  if (out.lengthSq() < 1e-6) out.copy(n);
  out.normalize();
  if (out.y > t.combat.spikeThresholdY) {
    out.y += t.combat.launchLift;
    out.normalize();
  }
  return out;
}

function addRam(count: number, kind: 'hit' | 'clash', attacker: Bot, target: Bot, pair: BodyPair): RamContact {
  let r = rams[count];
  if (!r) {
    r = { kind, attacker, target, met: 0, point: new Vector3(), dir: new Vector3(), out: blankOutcome(), resetVel: false };
    rams[count] = r;
  }
  r.kind = kind;
  r.attacker = attacker;
  r.target = target;
  r.met = pair.met;
  r.point.copy(pair.point);
  return r;
}

/** Order within the tick: when the bodies met, then attacker id, then target id. */
function ramBefore(x: RamContact, y: RamContact): boolean {
  if (x.met !== y.met) return x.met < y.met;
  if (x.attacker.id !== y.attacker.id) return x.attacker.id < y.attacker.id;
  return x.target.id < y.target.id;
}

/**
 * The closing speed a ram scores (m/s): the rammer's own speed along the contact normal, plus
 * targetSpeedCredit of a target driving into it, or less the speed of a target moving away.
 */
export function ramImpact(c: Tuning['combat'], own: number, theirs: number): number {
  return Math.max(0, theirs >= 0 ? own + c.targetSpeedCredit * theirs : own + theirs);
}

/**
 * Whether a bot driving in at `s` m/s along the contact normal can ram: off its ram cooldown, not in hit-stun
 * and not launched (a thrown bot only bumps), at least ramMinSpeed, and either boosting (the window or the
 * settle after it) or over-running: at least ramSpeedOverRun × its own top run speed. Running into a bot is
 * only a bump.
 */
export function canRam(c: Tuning['combat'], bot: Bot, s: number): boolean {
  if (bot.ramCooldown > 0 || bot.hitstun > 0 || bot.launched || s < c.ramMinSpeed) return false;
  return bot.boostTime > 0 || bot.boostSettling || s >= c.ramSpeedOverRun * profileOf(bot).maxGroundSpeed;
}

/** A landed ram, a Boost-Clash or a launch ends a quick-boost: its window and the settle after it. */
export function endBoost(bot: Bot): void {
  bot.boostTime = 0;
  bot.boostSettling = false;
}

/**
 * Undoes a bot's bump in a Boost-Clash, as a launch does for a rammed bot: back to its pre-contact motion less
 * the part along the contact normal `n`, so the clash push alone sends it away. Skipped for a bot an earlier
 * clash of this tick already froze and reset (its pushes add up).
 */
function unbump(bot: Bot, n: Vector3, body: BodyContacts): void {
  if (bot.hitstop > 0) return;
  bot.vel.copy(body.velBefore[bot.id]);
  bot.vel.addScaledVector(n, -bot.vel.dot(n));
}

/**
 * The boost-ram pass (momentum is damage), right after World.collideBots. For every pair that touched, each
 * bot's speed into the other along the normal is read from before the bump (`body.velBefore`; a bot in
 * hit-stop counts as still), and canRam decides which of the two can ram: boosting (the window or the settle
 * after it) or over-running, at `ramMinSpeed` or more, and not on `ramCooldown`, in hit-stun or still flying
 * from a launch (`launched`: until it slows below wallBounceMinSpeed or is back on the ground no faster than
 * launchSpentRunFactor × its run speed, self-propels, catches a rail or respawns). A pair where neither can
 * ram only bumps. When both can and the slower is at least `ramClashRatio` of the faster, it is a head-on
 * Boost-Clash: both freeze 80 ms and bounce apart, like two maces meeting. Otherwise the bot that can ram (the
 * faster, if both can) rams the other, unless ramImpact is under `ramMinImpact`: computeRam's Instability,
 * hit-stop on both, a launch along the impact and kill credit; the target's velocity goes back to what it was
 * before the bump, so the launch alone decides how it flies (as for a mace hit). A bot that cannot ram can
 * still be rammed: a bot thrown into a bystander only bumps it, so a ram's Instability and kill credit always
 * go to the bot that drove in. An invulnerable target is skipped.
 * Like the mace pass, every ram is scored before any lands, then they land in the order the bodies met
 * (ties by attacker then target id), then shockwaves go off: no outcome depends on bot ids. Whether a target's
 * bump is undone is also decided when scoring, so it does not depend on which ram lands first.
 */
export function resolveRamContacts(w: World, pairs: BodyPairs, body: BodyContacts): void {
  const t = w.tuning;
  const c = t.combat;
  let count = 0;
  for (let k = 0; k < pairs.count; k++) {
    const p = pairs.list[k];
    const A = p.a;
    const B = p.b;
    const vA = body.velBefore[A.id];
    const vB = body.velBefore[B.id];
    const sA = A.hitstop > 0 ? 0 : vA.dot(p.n);
    const sB = B.hitstop > 0 ? 0 : -vB.dot(p.n);
    const canA = canRam(c, A, sA);
    const canB = canRam(c, B, sB);
    if (!canA && !canB) continue;
    if (canA && canB && Math.min(sA, sB) >= c.ramClashRatio * Math.max(sA, sB)) {
      const r = addRam(count++, 'clash', A, B, p);
      r.dir.copy(p.n).negate(); // from B toward A
      continue;
    }
    const aRams = canA && (!canB || sA >= sB);
    const attacker = aRams ? A : B;
    const target = aRams ? B : A;
    if (target.invuln > 0) continue;
    const own = aRams ? sA : sB;
    const theirs = aRams ? sB : sA;
    // A near-zero closing speed (catching up with a bot fleeing almost as fast) is only a bump.
    if (ramImpact(c, own, theirs) < c.ramMinImpact) continue;
    const r = addRam(count++, 'hit', attacker, target, p);
    r.resetVel = target.hitstop <= 0;
    computeRam(t, attacker, target, own, theirs, r.out);
    // Normal from the rammer toward the target.
    a.copy(p.n);
    if (!aRams) a.negate();
    const vAtt = attacker.hitstop > 0 ? b.set(0, 0, 0) : b.copy(body.velBefore[attacker.id]);
    const vTar = target.hitstop > 0 ? toT.set(0, 0, 0) : toT.copy(body.velBefore[target.id]);
    ramLaunchDirection(t, a, vAtt, vTar, r.dir);
  }
  if (count === 0) return;

  for (let i = 1; i < count; i++) {
    const r = rams[i];
    let j = i - 1;
    for (; j >= 0 && ramBefore(r, rams[j]); j--) rams[j + 1] = rams[j];
    rams[j + 1] = r;
  }

  for (let k = 0; k < count; k++) {
    const r = rams[k];
    if (r.kind === 'clash') {
      unbump(r.attacker, r.dir, body);
      unbump(r.target, r.dir, body);
      clashPush(w, r.attacker, r.dir, 1);
      clashPush(w, r.target, r.dir, -1);
      r.attacker.ramCooldown = r.target.ramCooldown = c.ramCooldown;
      endBoost(r.attacker);
      endBoost(r.target);
      mid.addVectors(r.attacker.pos, r.target.pos).multiplyScalar(0.5);
      w.emit({ type: 'clash', a: r.attacker.id, b: r.target.id, point: mid.clone(), hitstop: c.clashHitstop, ram: true });
      continue;
    }
    // The launch replaces the bump: the target flies from its pre-contact motion plus the launch.
    if (r.resetVel) r.target.vel.copy(body.velBefore[r.target.id]);
    applyHit(w, r.attacker, r.target, r.point, r.out, r.dir, 'ram');
    r.attacker.ramCooldown = c.ramCooldown;
    endBoost(r.attacker);
    endBoost(r.target);
  }

  for (let k = 0; k < count; k++) {
    const r = rams[k];
    if (r.kind === 'hit' && r.out.shockwave) shockwave(w, r.attacker, r.target, r.point);
  }
}

/** Who gets credit for a ring-out right now. */
export function ringOutCredit(w: World, bot: Bot): number {
  if (bot.lastHitBy === NO_BOT) return NO_BOT;
  const window = w.tuning.combat.killCreditWindow * w.tickRate;
  return w.tick - bot.lastHitTick <= window ? bot.lastHitBy : NO_BOT;
}

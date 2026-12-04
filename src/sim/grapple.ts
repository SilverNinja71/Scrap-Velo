import { Vector3 } from 'three';
import { profileOf, type Bot } from './bot';
import { DT, NO_BOT, toMph } from './constants';
import { raySphere } from './collision';
import { detachRail } from './heat';
import type { World } from './world';

/**
 * Magnetic grapple & tether physics (Work split 1.1).
 *
 *  - Targeting: direct raycast onto metal, plus a magnetic snap cone that
 *    prefers rival bots, then authored anchors.
 *  - Hook flight at a finite speed so latches can be dodged.
 *  - Cable: a unilateral XPBD distance constraint solved at 120 Hz. It goes
 *    slack but never stretches past its rest length; bot-to-bot cables are
 *    mass-weighted.
 *  - Latch conversion: on latch, part of the radial (toward / away) velocity is
 *    redirected into the orbit, keeping kinetic energy.
 *  - Reel: shortening the cable conserves angular momentum (L·r constant), so
 *    winding in spikes the orbit's angular velocity.
 *  - Release: velocity is kept exactly, plus a small slingshot boost and a
 *    window of reduced drag.
 */

export type GrappleTargetKind = 'bot' | 'anchor' | 'surface';

export interface GrappleTarget {
  kind: GrappleTargetKind;
  point: Vector3;
  bot: number;
  collider: number;
  /** Angle from the aim ray, radians. */
  angle: number;
}

const muzzleTmp = new Vector3();
const toCand = new Vector3();

export function muzzle(bot: Bot, out: Vector3 = muzzleTmp): Vector3 {
  return out.set(bot.pos.x, bot.pos.y + profileOf(bot).radius * 0.4, bot.pos.z);
}

export function grappleRange(w: World, bot: Bot): number {
  return w.tuning.grapple.range * profileOf(bot).tetherRangeMult;
}

/**
 * What a grapple fired now would latch onto. Also drives the HUD reticle.
 * `coneDeg` overrides the snap cone (counter-grapple window after a parry).
 */
export function findGrappleTarget(
  w: World,
  bot: Bot,
  aim: Vector3,
  lockTarget = NO_BOT,
  coneDeg = w.tuning.grapple.snapConeDeg,
): GrappleTarget | null {
  const g = w.tuning.grapple;
  const origin = muzzle(bot, new Vector3());
  const range = grappleRange(w, bot);
  const surface = w.arena.raycast(origin, aim, range, w.broken);
  const wallT = surface ? surface.t : range;

  // 1. Ray passes straight through a rival before any wall.
  let direct: GrappleTarget | null = null;
  let directT = wallT;
  for (const o of w.bots) {
    if (o.id === bot.id || o.out) continue;
    const t = raySphere(origin, aim, o.pos, profileOf(o).radius * 1.2, directT);
    if (t >= 0 && t < directT) {
      directT = t;
      direct = { kind: 'bot', point: o.pos.clone(), bot: o.id, collider: -1, angle: 0 };
    }
  }
  if (direct) return direct;

  // 2. Magnetic snap: rivals in the cone (a locked target gets a doubled cone).
  const cosCone = Math.cos((coneDeg * Math.PI) / 180);
  const cosLock = Math.cos((Math.min(coneDeg * 2, 60) * Math.PI) / 180);
  let best: GrappleTarget | null = null;
  for (const o of w.bots) {
    if (o.id === bot.id || o.out) continue;
    toCand.subVectors(o.pos, origin);
    const dist = toCand.length();
    if (dist > range || dist < 1e-3) continue;
    const cosA = toCand.dot(aim) / dist;
    const locked = o.id === lockTarget;
    if (cosA < (locked ? cosLock : cosCone)) continue;
    toCand.multiplyScalar(1 / dist);
    if (w.arena.raycast(origin, toCand, dist - profileOf(o).radius, w.broken)) continue;
    const angle = locked ? 0 : Math.acos(Math.min(1, cosA));
    if (!best || angle < best.angle) best = { kind: 'bot', point: o.pos.clone(), bot: o.id, collider: -1, angle };
  }
  if (best) return best;

  // 3. Authored anchors in the cone.
  for (const a of w.arena.anchors) {
    toCand.subVectors(a, origin);
    const dist = toCand.length();
    if (dist > range || dist < 1e-3) continue;
    const cosA = toCand.dot(aim) / dist;
    if (cosA < cosCone) continue;
    toCand.multiplyScalar(1 / dist);
    if (w.arena.raycast(origin, toCand, dist - 0.3, w.broken)) continue;
    const angle = Math.acos(Math.min(1, cosA));
    if (!best || angle < best.angle) best = { kind: 'anchor', point: a.clone(), bot: NO_BOT, collider: -1, angle };
  }
  const priority = (g.snapPriorityDeg * Math.PI) / 180;
  if (best && (best.angle <= priority || !surface || !surface.collider.metallic)) return best;

  // 4. Plain metal under the reticle.
  if (surface && surface.collider.metallic) {
    return { kind: 'surface', point: surface.point, bot: NO_BOT, collider: surface.collider.id, angle: 0 };
  }
  return best;
}

/** Fires the hook. Returns false when the winch is stunned or cooling down. */
export function fireGrapple(w: World, bot: Bot, aim: Vector3, lockTarget: number): boolean {
  const gs = bot.grapple;
  if (gs.winchStun > 0 || gs.cooldown > 0) return false;
  const counter = bot.counterTimer > 0;
  const target = counter
    ? findGrappleTarget(w, bot, aim, bot.counterTarget, w.tuning.defense.counterSnapConeDeg)
    : findGrappleTarget(w, bot, aim, lockTarget);
  gs.phase = 'flying';
  muzzle(bot, gs.hookPos);
  if (target) {
    gs.targetBot = target.bot;
    gs.collider = target.collider;
    gs.point.copy(target.point);
  } else {
    // Nothing magnetic: the hook flies out to full range and comes back empty.
    gs.targetBot = NO_BOT;
    gs.collider = -2;
    gs.point.copy(gs.hookPos).addScaledVector(aim, grappleRange(w, bot));
  }
  if (counter) bot.counterTimer = 0;
  w.emit({ type: 'grappleFire', bot: bot.id, targetBot: gs.targetBot, point: gs.point.clone() });
  return true;
}

const step = new Vector3();

export function updateHookFlight(w: World, bot: Bot): void {
  const gs = bot.grapple;
  if (gs.phase !== 'flying') return;
  const target = gs.targetBot !== NO_BOT ? w.bots[gs.targetBot] : null;
  if (target) {
    if (target.out) return missGrapple(w, bot);
    gs.point.copy(target.pos);
  }
  step.subVectors(gs.point, gs.hookPos);
  const remaining = step.length();
  const travel = w.tuning.grapple.hookSpeed * DT;
  if (remaining > travel) {
    gs.hookPos.addScaledVector(step, travel / remaining);
    if (gs.hookPos.distanceTo(bot.pos) > grappleRange(w, bot) * 1.1) missGrapple(w, bot);
    return;
  }
  gs.hookPos.copy(gs.point);
  if (gs.collider === -2) return missGrapple(w, bot);
  if (target && target.invuln > 0) return missGrapple(w, bot);
  latch(w, bot);
}

export function missGrapple(w: World, bot: Bot): void {
  const gs = bot.grapple;
  gs.phase = 'none';
  gs.targetBot = NO_BOT;
  gs.collider = -1;
  gs.cooldown = w.tuning.grapple.cooldown;
  w.emit({ type: 'grappleMiss', bot: bot.id });
}

const n = new Vector3();
const vRel = new Vector3();
const vt = new Vector3();
const side = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Anchor position and velocity of the cable's far end. */
export function anchorOf(w: World, bot: Bot, outPos: Vector3, outVel?: Vector3): Bot | null {
  const gs = bot.grapple;
  if (gs.targetBot !== NO_BOT) {
    const t = w.bots[gs.targetBot];
    outPos.copy(t.pos);
    outVel?.copy(t.vel);
    return t;
  }
  outPos.copy(gs.point);
  outVel?.set(0, 0, 0);
  return null;
}

const anchorPos = new Vector3();
const anchorVel = new Vector3();

export function latch(w: World, bot: Bot): void {
  const g = w.tuning.grapple;
  const gs = bot.grapple;
  gs.phase = 'latched';
  bot.launched = false; // Swinging on a cable is control taken back: it ends a launch.
  anchorOf(w, bot, anchorPos, anchorVel);
  n.subVectors(bot.pos, anchorPos);
  const dist = n.length();
  gs.length = Math.max(g.minLength, Math.min(dist, grappleRange(w, bot)));
  if (bot.rail.id >= 0) detachRail(w, bot);

  if (dist > 1e-3) {
    n.multiplyScalar(1 / dist);
    vRel.subVectors(bot.vel, anchorVel);
    const vr = vRel.dot(n);
    if (Math.abs(vr) > 2) {
      vt.copy(vRel).addScaledVector(n, -vr);
      let vtLen = vt.length();
      if (vtLen < 0.5) {
        // Diving straight at the anchor: whip around its right-hand side.
        side.crossVectors(n, UP);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        vt.copy(side.normalize());
        vtLen = 0;
      } else {
        vt.multiplyScalar(1 / vtLen);
      }
      const k = g.latchConversion;
      const newVt = Math.sqrt(vtLen * vtLen + k * vr * vr);
      const newVr = vr * Math.sqrt(1 - k);
      bot.vel.copy(anchorVel).addScaledVector(vt, newVt).addScaledVector(n, newVr);
    }
  }
  w.emit({ type: 'grappleLatch', bot: bot.id, targetBot: gs.targetBot, point: anchorPos.clone(), length: gs.length });
}

export function releaseGrapple(w: World, bot: Bot, allowSlingshot = true): void {
  const g = w.tuning.grapple;
  const gs = bot.grapple;
  if (gs.phase === 'none') return;
  if (gs.phase === 'flying') {
    gs.phase = 'none';
    gs.targetBot = NO_BOT;
    gs.cooldown = g.cooldown;
    w.emit({ type: 'grappleMiss', bot: bot.id });
    return;
  }
  const speed = bot.vel.length();
  const slingshot = allowSlingshot && speed >= g.releaseBoostMinSpeed;
  if (slingshot) {
    bot.vel.multiplyScalar((speed + g.releaseBoost) / speed);
    gs.slingshot = g.slingshotWindow;
  }
  gs.phase = 'none';
  gs.targetBot = NO_BOT;
  gs.collider = -1;
  gs.cooldown = g.cooldown;
  w.emit({ type: 'grappleRelease', bot: bot.id, speedMph: toMph(bot.vel.length()), slingshot });
}

/**
 * Winch control. reel > 0 winds in, < 0 pays out.
 *
 * Winding in gives the cable a real inward pull: the relative radial velocity
 * is raised to at least the reel rate, mass-weighted between the two ends (so
 * reeling on a rival yanks them toward you). Because the cable force is
 * central, the orbit keeps its angular momentum (r · v_t constant) on its own,
 * so a shorter radius means a faster orbit; nothing is rescaled by hand.
 */
export function applyReel(w: World, bot: Bot, reel: number): void {
  const gs = bot.grapple;
  if (gs.phase !== 'latched' || reel === 0 || gs.winchStun > 0) return;
  const g = w.tuning.grapple;
  const p = profileOf(bot);
  const other = anchorOf(w, bot, anchorPos, anchorVel);
  n.subVectors(bot.pos, anchorPos);
  const dist = n.length();
  if (dist < 1e-3) return;
  n.multiplyScalar(1 / dist);
  if (reel < 0) {
    gs.length = Math.min(grappleRange(w, bot), gs.length - g.reelOutSpeed * p.reelSpeedMult * reel * DT);
    return;
  }
  // Winch takes up slack instantly.
  if (dist < gs.length) gs.length = Math.max(g.minLength, dist);
  if (gs.length <= g.minLength + 1e-3) return;
  const rate = g.reelInSpeed * p.reelSpeedMult * reel;
  gs.length = Math.max(g.minLength, gs.length - rate * DT);
  const vr = vRel.subVectors(bot.vel, anchorVel).dot(n);
  if (vr <= -rate) return;
  const wA = bot.hitstop > 0 ? 0 : 1 / p.mass;
  const wB = !other || other.hitstop > 0 || other.rail.id >= 0 ? 0 : 1 / profileOf(other).mass;
  const wSum = wA + wB;
  if (wSum <= 0) return;
  const dv = -rate - vr;
  bot.vel.addScaledVector(n, (dv * wA) / wSum);
  if (other) other.vel.addScaledVector(n, (-dv * wB) / wSum);
}

const otherPos = new Vector3();

/** One XPBD pass over this bot's cable. Call after integration. */
export function solveTether(w: World, bot: Bot): void {
  const gs = bot.grapple;
  if (gs.phase !== 'latched') return;
  const other = gs.targetBot !== NO_BOT ? w.bots[gs.targetBot] : null;
  if (other) otherPos.copy(other.pos);
  else otherPos.copy(gs.point);
  n.subVectors(bot.pos, otherPos);
  const dist = n.length();
  const C = dist - gs.length;
  if (C <= 0 || dist < 1e-6) return;
  n.multiplyScalar(1 / dist);
  const wA = bot.hitstop > 0 || bot.rail.id >= 0 ? 0 : 1 / profileOf(bot).mass;
  const wB = !other || other.hitstop > 0 || other.rail.id >= 0 ? 0 : 1 / profileOf(other).mass;
  const wSum = wA + wB;
  if (wSum <= 0) return;
  const alphaTilde = w.tuning.grapple.compliance / (DT * DT);
  const dLambda = -C / (wSum + alphaTilde);
  bot.pos.addScaledVector(n, wA * dLambda);
  if (other) other.pos.addScaledVector(n, -wB * dLambda);

  // Inelastic cable: remove separating radial velocity.
  vRel.copy(bot.vel);
  if (other) vRel.sub(other.vel);
  const vr = vRel.dot(n);
  if (vr > 0) {
    const j = vr / wSum;
    bot.vel.addScaledVector(n, -j * wA);
    if (other) other.vel.addScaledVector(n, j * wB);
  }
}

/** EMP Cable-Snap: cuts every enemy cable on `defender` and stuns those winches. */
export function snapCablesOn(w: World, defender: Bot): number[] {
  const cut: number[] = [];
  for (const o of w.bots) {
    if (o.id === defender.id) continue;
    const gs = o.grapple;
    if (gs.phase !== 'none' && gs.targetBot === defender.id) {
      gs.phase = 'none';
      gs.targetBot = NO_BOT;
      gs.collider = -1;
      gs.winchStun = w.tuning.defense.empWinchStun;
      cut.push(o.id);
    }
  }
  return cut;
}

export function isTetheredByEnemy(w: World, bot: Bot): boolean {
  for (const o of w.bots) {
    if (o.id !== bot.id && o.grapple.phase === 'latched' && o.grapple.targetBot === bot.id) return true;
  }
  return false;
}

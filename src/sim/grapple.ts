import { Vector3 } from 'three';
import type { RayHit } from './arena';
import { cableEndVel, profileOf, type Bot } from './bot';
import { clearWrap, latchLengthWrapped, reelWrapped, solveWrapped, wrapOnLatch, WRAP_DROP } from './cableWrap';
import { DT, NO_BOT, toMph } from './constants';
import { raySphere } from './collision';
import { detachRail } from './heat';
import type { World } from './world';

/**
 * Magnetic grapple & tether physics (Work split 1.1).
 *
 *  - Targeting: direct raycast onto metal, plus a magnetic snap cone that
 *    prefers rival bots, then authored anchors.
 *  - Hook flight at a finite speed so latches can be dodged. Each tick's stretch
 *    of flight is swept against the arena (sweepHook): metal in the way catches
 *    the hook, anything else is a miss, so a homing hook never passes through
 *    geometry. It latches only within latchReach of the muzzle, at the real
 *    distance, so a latch never pulls the bot in.
 *  - Cable: a unilateral XPBD distance constraint solved at 120 Hz. It goes
 *    slack but never stretches past its rest length; bot-to-bot cables are
 *    mass-weighted. An end frozen in hit-stop stands still (cableEndVel).
 *  - Latch conversion: on latch, part of the radial (toward / away) velocity is
 *    redirected into the orbit, keeping kinetic energy.
 *  - Reel: shortening the cable conserves angular momentum (L·r constant), so
 *    winding in spikes the orbit's angular velocity.
 *  - Release: velocity is kept exactly. After a real swing (fast enough, the
 *    cable taut for slingshotMinTaut and swung slingshotMinSweep round) it adds
 *    a small slingshot boost and a window of reduced drag.
 *
 * Cable wrapping (cableWrap.ts) bends a latched cable round arena geometry.
 * Everything here treats the cable as one straight segment; with pivots on the
 * cable, latch, applyReel and solveTether hand over to cableWrap (dispatch
 * only: a straight cable runs exactly this code).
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
const aimOrigin = new Vector3();
const toCand = new Vector3();

/** Direct-ray targeting hits a rival's sphere inflated by this factor (and the hook may latch that far out). */
const BOT_SNAP_INFLATE = 1.2;
/** Authored anchors hang this far off their pillar or boom: occlusion tests and the hook sweep stop short by it. */
const ANCHOR_CLEARANCE = 0.3;
/** A cable this close to its full length counts as taut (it is pulling, or about to). */
const TAUT_TOLERANCE = 1e-3;
/** Taut time is a sum of DT steps; this absorbs its rounding when it is compared with a threshold. */
const TAUT_TIME_EPS = 1e-9;

export function muzzle(bot: Bot, out: Vector3 = muzzleTmp): Vector3 {
  return out.set(bot.pos.x, bot.pos.y + profileOf(bot).radius * 0.4, bot.pos.z);
}

export function grappleRange(w: World, bot: Bot): number {
  return w.tuning.grapple.range * profileOf(bot).tetherRangeMult;
}

/**
 * What a grapple fired now would latch onto. Also drives the HUD reticle.
 * `coneDeg` overrides the snap cone (counter-grapple window after a parry).
 *
 * `inStep`: true only when firing inside World.step's control loop. Rivals are then read at prevPos, where
 * they stood when the tick began, so the result does not depend on which ids have already moved this tick
 * (as chooseSwingDir). Between ticks (HUD reticle, AI) rivals are read at pos, which is exactly where the
 * next tick starts them, so the reticle names what a press on the next tick fires at. The bot's own muzzle
 * is its pos either way: the grapple fires before the bot moves in its tick.
 */
export function findGrappleTarget(
  w: World,
  bot: Bot,
  aim: Vector3,
  lockTarget = NO_BOT,
  coneDeg = w.tuning.grapple.snapConeDeg,
  inStep = false,
): GrappleTarget | null {
  const g = w.tuning.grapple;
  const origin = muzzle(bot, aimOrigin);
  const range = grappleRange(w, bot);
  const surface = w.arena.raycast(origin, aim, range, w.broken);
  const wallT = surface ? surface.t : range;

  // 1. Ray passes straight through a rival before any wall, and the hook's own path to the rival is clear:
  // it homes on the centre and is swept up to one radius short of it (updateHookFlight), so a rival whose
  // centre is behind cover would really be a latch on the cover. Such a rival falls through to the snap
  // cone, which applies the same test, and the reticle then names the cover.
  let direct: GrappleTarget | null = null;
  let directT = wallT;
  for (const o of w.bots) {
    if (o.id === bot.id || o.out) continue;
    const at = inStep ? o.prevPos : o.pos;
    const r = profileOf(o).radius;
    const t = raySphere(origin, aim, at, r * BOT_SNAP_INFLATE, directT);
    if (t < 0 || t >= directT) continue;
    toCand.subVectors(at, origin);
    const dist = toCand.length();
    if (dist > 1e-3 && sweepHook(w, origin, toCand.multiplyScalar(1 / dist), dist - r)) continue;
    directT = t;
    direct = { kind: 'bot', point: at.clone(), bot: o.id, collider: -1, angle: 0 };
  }
  if (direct) return direct;

  // 2. Magnetic snap: rivals in the cone (a locked target gets a doubled cone).
  const cosCone = Math.cos((coneDeg * Math.PI) / 180);
  const cosLock = Math.cos((Math.min(coneDeg * 2, 60) * Math.PI) / 180);
  let best: GrappleTarget | null = null;
  for (const o of w.bots) {
    if (o.id === bot.id || o.out) continue;
    const at = inStep ? o.prevPos : o.pos;
    toCand.subVectors(at, origin);
    const dist = toCand.length();
    if (dist > range || dist < 1e-3) continue;
    const cosA = toCand.dot(aim) / dist;
    const locked = o.id === lockTarget;
    if (cosA < (locked ? cosLock : cosCone)) continue;
    toCand.multiplyScalar(1 / dist);
    if (w.arena.raycast(origin, toCand, dist - profileOf(o).radius, w.broken)) continue;
    const angle = locked ? 0 : Math.acos(Math.min(1, cosA));
    if (!best || angle < best.angle) best = { kind: 'bot', point: at.clone(), bot: o.id, collider: -1, angle };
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
    if (w.arena.raycast(origin, toCand, dist - ANCHOR_CLEARANCE, w.broken)) continue;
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

/**
 * Fires the hook. Returns false when the winch is stunned or cooling down. Called from World.step's control
 * loop only: targeting reads rivals at their start-of-tick prevPos (see findGrappleTarget's `inStep`).
 */
export function fireGrapple(w: World, bot: Bot, aim: Vector3, lockTarget: number): boolean {
  const gs = bot.grapple;
  if (gs.winchStun > 0 || gs.cooldown > 0) return false;
  const counter = bot.counterTimer > 0;
  // Fired from World.step's control loop: rivals are read where the tick began them (inStep).
  const target = counter
    ? findGrappleTarget(w, bot, aim, bot.counterTarget, w.tuning.defense.counterSnapConeDeg, true)
    : findGrappleTarget(w, bot, aim, lockTarget, w.tuning.grapple.snapConeDeg, true);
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
  // The cable as fired, verified clear by targeting and the hook sweep: the latch sweeps it from here.
  clearWrap(gs);
  muzzle(bot, gs.clearA);
  gs.clearB.copy(gs.point);
  gs.anchorQ.copy(gs.point);
  gs.tautTime = 0;
  gs.swept = 0;
  if (counter) bot.counterTimer = 0;
  w.emit({ type: 'grappleFire', bot: bot.id, targetBot: gs.targetBot, point: gs.point.clone() });
  return true;
}

/**
 * The hook sweep: the first solid a hook (or any straight stretch of cable) meets travelling `dist` metres
 * from `from` along the unit vector `dir`, or null when the way is clear. Broken barriers let it through.
 * A hit on `ignoreCollider` (the surface the hook is flying to) is arrival, not a block, so it counts as
 * clear. One arena raycast; nothing is allocated here beyond the hit it returns.
 */
export function sweepHook(w: World, from: Vector3, dir: Vector3, dist: number, ignoreCollider = -1): RayHit | null {
  if (!(dist > 1e-9)) return null;
  const hit = w.arena.raycast(from, dir, dist, w.broken);
  return hit && hit.collider.id !== ignoreCollider ? hit : null;
}

/**
 * The latch-distance rule: the farthest the hook may be from the bot's muzzle and still latch. That is
 * the grapple range, measured from the muzzle as targeting measures it, plus 1.2 radii for a rival (the
 * direct-ray targeting accepts any rival whose 1.2× sphere the aim touches within range, as long as the
 * line from the muzzle to its centre is clear up to one radius short). Checked every
 * tick of the flight and again on arrival; latch() then takes the real distance as the cable length, so
 * a latch never pulls the bot in.
 */
export function latchReach(w: World, bot: Bot): number {
  const t = bot.grapple.targetBot;
  return grappleRange(w, bot) + (t !== NO_BOT ? BOT_SNAP_INFLATE * profileOf(w.bots[t]).radius : 0);
}

const step = new Vector3();
const hookMuzzle = new Vector3();

/**
 * Moves a flying hook one tick (homing on a rival's current position) and sweeps that stretch against the
 * arena. Metal in the way catches the hook there (a surface latch); anything else in the way is a miss.
 * The sweep stops short of the target itself: a rival's body (the hook reaches its surface before anything
 * inside it), the 0.3 m an anchor hangs off its pillar; the target surface's own collider is arrival.
 */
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
  const travel = Math.min(w.tuning.grapple.hookSpeed * DT, remaining);
  if (remaining > 1e-9) step.multiplyScalar(1 / remaining);
  const short = target ? profileOf(target).radius : gs.collider === -1 ? ANCHOR_CLEARANCE : 0;
  const hit = sweepHook(w, gs.hookPos, step, Math.min(travel, remaining - short), gs.collider);
  if (hit) return hookStruck(w, bot, hit);
  if (travel < remaining) {
    gs.hookPos.addScaledVector(step, travel);
    if (muzzle(bot, hookMuzzle).distanceTo(gs.hookPos) > latchReach(w, bot)) missGrapple(w, bot);
    return;
  }
  gs.hookPos.copy(gs.point);
  if (gs.collider === -2) return missGrapple(w, bot);
  if (target && target.invuln > 0) return missGrapple(w, bot);
  if (muzzle(bot, hookMuzzle).distanceTo(gs.point) > latchReach(w, bot)) return missGrapple(w, bot);
  latch(w, bot);
}

/** The hook met solid geometry on its way: metal catches it there (a surface latch), anything else is a miss. */
function hookStruck(w: World, bot: Bot, hit: RayHit): void {
  const gs = bot.grapple;
  gs.hookPos.copy(hit.point);
  if (!hit.collider.metallic) return missGrapple(w, bot);
  gs.targetBot = NO_BOT;
  gs.collider = hit.collider.id;
  gs.point.copy(hit.point);
  if (muzzle(bot, hookMuzzle).distanceTo(gs.point) > latchReach(w, bot)) return missGrapple(w, bot);
  latch(w, bot);
}

export function missGrapple(w: World, bot: Bot): void {
  const gs = bot.grapple;
  gs.phase = 'none';
  gs.targetBot = NO_BOT;
  gs.collider = -1;
  gs.cooldown = w.tuning.grapple.cooldown;
  clearWrap(gs);
  w.emit({ type: 'grappleMiss', bot: bot.id });
}

const n = new Vector3();
const vRel = new Vector3();
const vt = new Vector3();
const side = new Vector3();
const UP = new Vector3(0, 1, 0);

/** The frozen-end velocity rule now lives in bot.ts, shared with the wrapped cable (cableWrap.ts). */
export { cableEndVel };

/** Anchor position and velocity of the cable's far end (a frozen rival stands still: cableEndVel). */
export function anchorOf(w: World, bot: Bot, outPos: Vector3, outVel?: Vector3): Bot | null {
  const gs = bot.grapple;
  if (gs.targetBot !== NO_BOT) {
    const t = w.bots[gs.targetBot];
    outPos.copy(t.pos);
    if (outVel) cableEndVel(t, outVel);
    return t;
  }
  outPos.copy(gs.point);
  outVel?.set(0, 0, 0);
  return null;
}

const anchorPos = new Vector3();
const anchorVel = new Vector3();
const swingPos = new Vector3();

export function latch(w: World, bot: Bot): void {
  const g = w.tuning.grapple;
  const gs = bot.grapple;
  // The cable may have crossed geometry while the hook flew: it starts wrapped round it (cableWrap.ts).
  if (wrapOnLatch(w, bot) === WRAP_DROP) return missGrapple(w, bot);
  gs.phase = 'latched';
  gs.tautTime = 0;
  gs.swept = 0;
  bot.launched = false; // Swinging on a cable is control taken back: it ends a launch.
  anchorOf(w, bot, anchorPos, anchorVel);
  // A wrapped cable swings the bot round its owner-side pivot, which stands still.
  const k = gs.pivots.length;
  if (k > 0) {
    swingPos.copy(gs.pivots[k - 1].b);
    anchorVel.set(0, 0, 0);
  } else swingPos.copy(anchorPos);
  n.subVectors(bot.pos, swingPos);
  const dist = n.length();
  // The real distance (wrapped: the real path), not clamped to range: the hook only gets here within
  // latchReach, and a cable shorter than the gap would yank the bot (or both bots) in by the difference
  // in one tick.
  gs.length = k === 0 ? Math.max(g.minLength, dist) : latchLengthWrapped(w, bot, dist);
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

/**
 * Ends the cable. A latched one keeps the bot's velocity; `allowSlingshot` false (forced releases)
 * never boosts. `fling` marks a tetherball release made by the cable wrap (grappleRelease.fling); it
 * goes through the same slingshot gate as RT.
 */
export function releaseGrapple(w: World, bot: Bot, allowSlingshot = true, fling = false): void {
  const g = w.tuning.grapple;
  const gs = bot.grapple;
  if (gs.phase === 'none') return;
  clearWrap(gs);
  if (gs.phase === 'flying') {
    gs.phase = 'none';
    gs.targetBot = NO_BOT;
    gs.cooldown = g.cooldown;
    w.emit({ type: 'grappleMiss', bot: bot.id });
    return;
  }
  const speed = bot.vel.length();
  // A slingshot needs a real swing: fast enough, the cable must have pulled for slingshotMinTaut, and the
  // bot must have swung slingshotMinSweep round it. Otherwise tapping or pumping RT would be free,
  // heat-free propulsion.
  const slingshot =
    allowSlingshot &&
    speed >= g.releaseBoostMinSpeed &&
    gs.tautTime >= g.slingshotMinTaut - TAUT_TIME_EPS &&
    gs.swept >= g.slingshotMinSweep - TAUT_TIME_EPS;
  if (slingshot) {
    // A release inside the last slingshot's window gets only the share of the boost the window has run
    // down, so chained releases cannot stack it.
    const fresh = g.slingshotWindow > 0 ? Math.max(0, 1 - gs.slingshot / g.slingshotWindow) : 1;
    bot.vel.multiplyScalar((speed + g.releaseBoost * fresh) / speed);
    gs.slingshot = g.slingshotWindow;
  }
  gs.phase = 'none';
  gs.targetBot = NO_BOT;
  gs.collider = -1;
  gs.cooldown = g.cooldown;
  w.emit({ type: 'grappleRelease', bot: bot.id, speedMph: toMph(bot.vel.length()), slingshot, fling });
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
  if (gs.pivots.length) return reelWrapped(w, bot, reel);
  const g = w.tuning.grapple;
  const p = profileOf(bot);
  const other = anchorOf(w, bot, anchorPos, anchorVel);
  n.subVectors(bot.pos, anchorPos);
  const dist = n.length();
  if (dist < 1e-3) return;
  n.multiplyScalar(1 / dist);
  if (reel < 0) {
    // Pay out up to the range, or up to the length it latched at if that was a little past it (no snap back).
    const maxLength = Math.max(grappleRange(w, bot), gs.length);
    gs.length = Math.min(maxLength, gs.length - g.reelOutSpeed * p.reelSpeedMult * reel * DT);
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
const otherVel = new Vector3();

/**
 * One XPBD pass over this bot's cable. Call after integration. World.step runs two passes a tick; the
 * first passes `measureTaut`, so the cable's taut time and swept angle (the slingshot gate) are counted
 * exactly once per tick: when the cable is at full length and the bot is not frozen in hit-stop (its
 * clock is stopped).
 */
export function solveTether(w: World, bot: Bot, measureTaut = false): void {
  const gs = bot.grapple;
  if (gs.phase !== 'latched') return;
  if (gs.pivots.length) return solveWrapped(w, bot, measureTaut);
  const other = gs.targetBot !== NO_BOT ? w.bots[gs.targetBot] : null;
  if (other) otherPos.copy(other.pos);
  else otherPos.copy(gs.point);
  n.subVectors(bot.pos, otherPos);
  const dist = n.length();
  if (measureTaut && bot.hitstop <= 0 && dist >= gs.length - TAUT_TOLERANCE) {
    gs.tautTime += DT;
    // Swept angle: tangential speed (relative to the far end) over the cable radius.
    if (dist > 1e-6) {
      cableEndVel(bot, vRel);
      if (other) vRel.sub(cableEndVel(other, otherVel));
      const vr = vRel.dot(n) / dist;
      gs.swept += (Math.sqrt(Math.max(0, vRel.lengthSq() - vr * vr)) / dist) * DT;
    }
  }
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

  // Inelastic cable: remove separating radial velocity. Either end may be frozen in hit-stop, which
  // counts as standing still (cableEndVel): its stored velocity must not yank the other end.
  cableEndVel(bot, vRel);
  if (other) vRel.sub(cableEndVel(other, otherVel));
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
      clearWrap(gs);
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

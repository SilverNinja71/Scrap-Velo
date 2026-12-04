import { Vector3 } from 'three';
import { profileOf, type Bot } from './bot';
import { DT, mph, toMph } from './constants';
import type { Hazard, RailPoint } from './arena';
import type { World } from './world';

/**
 * Thermal loop (Overview §3, Work split 1.4). Thrusters build heat; at 100 %
 * the bot stalls for 2 s. Forge vents trade heat for speed, magnetic rails
 * trade heat for a 90+ mph grind, coolant waterfalls vent to 0 instantly.
 */

/** Adds heat scaled by the chassis heat ceiling. Returns true if it overheated. */
export function addHeat(w: World, bot: Bot, amount: number, scaled = true): boolean {
  if (bot.overheat > 0) return false;
  bot.heat += scaled ? amount * profileOf(bot).heatGainMult : amount;
  bot.coolDelay = w.tuning.heat.coolDelay;
  if (bot.heat >= 100) {
    bot.heat = 100;
    bot.overheat = w.tuning.heat.overheatStall;
    w.emit({ type: 'overheat', bot: bot.id });
    return true;
  }
  return false;
}

export function thrustersOnline(bot: Bot): boolean {
  return bot.overheat <= 0;
}

/** Passive cooling and stall countdown. */
export function updateHeat(w: World, bot: Bot): void {
  if (bot.overheat > 0) {
    bot.overheat -= DT;
    if (bot.overheat <= 0) {
      bot.overheat = 0;
      bot.heat = w.tuning.heat.heatAfterStall;
      w.emit({ type: 'overheatRecover', bot: bot.id });
    }
    return;
  }
  if (bot.coolDelay > 0) {
    bot.coolDelay -= DT;
    return;
  }
  bot.heat = Math.max(0, bot.heat - profileOf(bot).coolRate * DT);
}

/**
 * Coolant, every tick the bot touches it: vents all heat and cancels any stall.
 * Each `coolantVent` event is a VFX burst and a hiss, so it is raised only on
 * entry (if there was anything to vent), when a stall is cancelled, and inside
 * once `coolantVentStep` % has been vented since the last one. Jetting in a
 * waterfall would otherwise raise one per tick. Call before `inCoolant` updates.
 */
export function ventHeat(w: World, bot: Bot): void {
  const stalled = bot.overheat > 0;
  bot.coolantVented += bot.heat;
  bot.heat = 0;
  bot.overheat = 0;
  const entering = !bot.inCoolant;
  if (stalled || (entering ? bot.coolantVented > 0 : bot.coolantVented >= w.tuning.heat.coolantVentStep)) {
    w.emit({ type: 'coolantVent', bot: bot.id, heatVented: bot.coolantVented });
    bot.coolantVented = 0;
  }
}

const touching: Hazard[] = [];
const horiz = new Vector3();

/** Forge vents and coolant waterfalls. Called once per tick after integration. */
export function applyHazards(w: World, bot: Bot): void {
  const t = w.tuning.heat;
  const r = profileOf(bot).radius;
  w.arena.hazardsTouching(bot.pos, r, touching);
  let forge = false;
  let coolant = false;
  for (const h of touching) {
    if (h.kind === 'forge') forge = true;
    else coolant = true;
  }

  if (coolant) ventHeat(w, bot);
  else bot.coolantVented = 0;
  bot.inCoolant = coolant;

  if (forge) {
    if (!bot.inForge) w.emit({ type: 'forgeBoost', bot: bot.id });
    bot.vel.y += t.forgeLift * DT;
    horiz.set(bot.vel.x, 0, bot.vel.z);
    const hs = horiz.length();
    if (hs > 0.5 && hs < t.forgeSpeedCap) {
      bot.vel.addScaledVector(horiz, (Math.min(t.forgeBoost * DT, t.forgeSpeedCap - hs) / hs));
    }
    if (!coolant) addHeat(w, bot, t.forgeHeatPerSec * DT);
  }
  bot.inForge = forge;
}

const railPoint = new Vector3();
const railTan = new Vector3();
const jumpSide = new Vector3();
const near: RailPoint = { point: new Vector3(), tangent: new Vector3(), s: 0, dist: 0 };

/** How far past its snap reach a bot must get from the rail it left before the lock lifts (hysteresis). */
const RAIL_LOCK_MARGIN = 0.5;

/**
 * Called once per tick, after collisions, for every bot in play. Snaps an
 * airborne bot onto a nearby magnetic rail. Leaving a rail is final: the rail
 * just left (`rail.lastId`) cannot catch the bot again until it lands,
 * latches its grapple or gets clear of that rail. Other rails only wait out
 * `railReattachDelay`.
 */
export function tryAttachRail(w: World, bot: Bot): void {
  const t = w.tuning.heat;
  const r = profileOf(bot).radius;
  const rs = bot.rail;
  if (
    rs.lastId >= 0 &&
    (bot.grounded ||
      bot.grapple.phase === 'latched' ||
      w.arena.rails[rs.lastId].closest(bot.pos, near).dist > t.railSnapRadius + r + RAIL_LOCK_MARGIN)
  ) {
    rs.lastId = -1;
  }
  // A stalled bot is never caught: the stall is meant to leave it open to an easy ring-out.
  if (bot.grounded || rs.id >= 0 || rs.reattach > 0 || bot.overheat > 0 || bot.grapple.phase === 'latched' || bot.hitstun > 0) return;
  for (const rail of w.arena.rails) {
    if (rail.id === rs.lastId) continue;
    const c = rail.closest(bot.pos, near);
    if (c.dist > t.railSnapRadius + r) continue;
    const along = bot.vel.dot(c.tangent);
    if (Math.abs(along) < t.railMinEntrySpeed) continue;
    // Do not snap onto a rail end you are flying away from.
    if ((c.s <= 0.01 && along < 0) || (c.s >= rail.length - 0.01 && along > 0)) continue;
    bot.rail.id = rail.id;
    bot.rail.s = c.s;
    bot.rail.speed = along;
    w.emit({ type: 'railStart', bot: bot.id, rail: rail.id });
    return;
  }
}

/** Grinding: replaces integration while attached. The stick (`move`) only steers a jump-off. */
export function updateRail(w: World, bot: Bot, jumpPressed: boolean, move: Vector3): void {
  const rail = w.arena.rails[bot.rail.id];
  const t = w.tuning.heat;
  const p = profileOf(bot);
  const target = Number.isNaN(rail.targetSpeedMph) ? t.railTargetSpeed : mph(rail.targetSpeedMph);
  const dir = Math.sign(bot.rail.speed) || 1;
  const speed = Math.abs(bot.rail.speed);
  const next = speed < target ? Math.min(target, speed + t.railAccel * DT) : speed;
  bot.rail.speed = dir * next;
  bot.rail.s += bot.rail.speed * DT;
  addHeat(w, bot, t.railHeatPerSec * p.railHeatMult * DT);

  rail.tangentAt(bot.rail.s, railTan);
  const ended = bot.rail.s <= 0 || bot.rail.s >= rail.length;
  rail.pointAt(bot.rail.s, railPoint);
  bot.pos.copy(railPoint);
  bot.pos.y += p.radius + 0.2;
  bot.vel.copy(railTan).multiplyScalar(bot.rail.speed);
  if (ended || jumpPressed || bot.overheat > 0) {
    if (jumpPressed) railJumpOff(w, bot, move);
    detachRail(w, bot);
  }
}

/**
 * The rail jump-off, free of heat: +railJumpOff up, and since a jump is a dismount the stick pushes it off
 * to the side (scaled like a jet burst). Also used when jump and dodge are pressed on the same grinding
 * tick (world.ts controlBot): the jump is still this jump-off, not an air jet burst.
 */
export function railJumpOff(w: World, bot: Bot, move: Vector3): void {
  const t = w.tuning.heat;
  bot.vel.y += t.railJumpOff;
  jumpSide.set(move.x, 0, move.z);
  const amt = jumpSide.length();
  if (amt > 0.05) bot.vel.addScaledVector(jumpSide, t.railJumpSide / Math.max(1, amt));
}

/** Every way off a rail (jump, dodge, rail end, overheat, knock-off) comes here and locks that rail. */
export function detachRail(w: World, bot: Bot): void {
  if (bot.rail.id < 0) return;
  w.emit({ type: 'railEnd', bot: bot.id, rail: bot.rail.id, speedMph: toMph(bot.vel.length()) });
  bot.rail.lastId = bot.rail.id;
  bot.rail.id = -1;
  bot.rail.reattach = w.tuning.heat.railReattachDelay;
}

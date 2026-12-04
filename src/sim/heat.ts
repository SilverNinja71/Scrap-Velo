import { Vector3 } from 'three';
import { profileOf, type Bot } from './bot';
import { DT, mph, toMph } from './constants';
import type { Hazard } from './arena';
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

export function ventHeat(w: World, bot: Bot): void {
  const vented = bot.heat;
  const wasStalled = bot.overheat > 0;
  bot.heat = 0;
  bot.overheat = 0;
  if (vented > 0 || wasStalled) w.emit({ type: 'coolantVent', bot: bot.id, heatVented: vented });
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

  if (coolant) {
    if (!bot.inCoolant || bot.heat > 0 || bot.overheat > 0) ventHeat(w, bot);
  }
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

/** Tries to snap an airborne bot onto a nearby magnetic rail. */
export function tryAttachRail(w: World, bot: Bot): void {
  if (bot.rail.id >= 0 || bot.rail.reattach > 0 || bot.grapple.phase === 'latched' || bot.hitstun > 0) return;
  const t = w.tuning.heat;
  const r = profileOf(bot).radius;
  for (const rail of w.arena.rails) {
    const c = rail.closest(bot.pos);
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

/** Grinding: replaces integration while attached. */
export function updateRail(w: World, bot: Bot, jumpPressed: boolean): void {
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
    if (jumpPressed) bot.vel.y += t.railJumpOff;
    detachRail(w, bot);
  }
}

export function detachRail(w: World, bot: Bot): void {
  if (bot.rail.id < 0) return;
  w.emit({ type: 'railEnd', bot: bot.id, rail: bot.rail.id, speedMph: toMph(bot.vel.length()) });
  bot.rail.id = -1;
  bot.rail.reattach = w.tuning.heat.railReattachDelay;
}

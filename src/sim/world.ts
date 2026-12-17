import { Vector3 } from 'three';
import { Arena, type ArenaDef, type Collider } from './arena';
import type { ArchetypeId } from './archetypes';
import { assignInPlace, chassisOf, cloneValue, createBot, profileOf, type Bot, type Chassis } from './bot';
import { dropPivotsOnCollider, updateCableWrap, WRAP_DROP, WRAP_FLING } from './cableWrap';
import { DT, NO_BOT, TICK_RATE, toMph } from './constants';
import { sweptPointSphere, type Contact } from './collision';
import {
  applyLaunch,
  pressDefense,
  resolveMaceContacts,
  resolveRamContacts,
  ringOutCredit,
  updateParry,
  type BodyContacts,
  type BodyPairs,
} from './combat';
import type { SimEvent, SimEventOf, SimEventType } from './events';
import {
  applyReel,
  findGrappleTarget,
  fireGrapple,
  releaseGrapple,
  solveTether,
  updateHookFlight,
  type GrappleTarget,
} from './grapple';
import {
  applyHazards,
  detachRail,
  railJumpOff,
  thrustersOnline,
  tryAttachRail,
  updateHeat,
  updateRail,
} from './heat';
import { copyIntent, neutralIntent, type BotIntent } from './intent';
import { resetMace, updateMaceHead, updateMaceInput } from './mace';
import { applyControl, bufferBoost, canQuickBoost, clampSpeed, integrate, type Edges } from './movement';
import { defaultTuning, type Tuning } from './tuning';

/** Everything needed to rewind the simulation (rollback, reconciliation, replays). */
export interface WorldSnapshot {
  tick: number;
  bots: Bot[];
  broken: boolean[];
}

type Listener = (e: SimEvent) => void;

const NEUTRAL = neutralIntent();
const bodyNormal = new Vector3();
const relStart = new Vector3();
const relEnd = new Vector3();
/**
 * Step height (m; collideArena): an edge at most this high, plus STEP_TOL, above where the bot stands (stepBase) can
 * be stepped up onto rather than pushing the bot out along its normal.
 */
const STEP_UP = 0.25;
/**
 * Float slack on STEP_UP (m): a micrometre, far above the rounding in arena heights, so an edge authored exactly
 * STEP_UP above a floor still steps.
 */
const STEP_TOL = 1e-6;

/**
 * Bit per tap button for the hit-stop input buffer (Bot.frozenHeld / frozenPresses) and for the tap
 * edges controlBot works out each tick. The grapple is a hold (press fires, release lets go), so it has no
 * tap bit: a trigger tap inside a freeze is not replayed.
 */
const TAP_BIT = { jet: 1, dash: 2, boost: 4, mace: 8, defense: 16, dodge: 32 } as const;
const TAP_MASK = TAP_BIT.jet | TAP_BIT.dash | TAP_BIT.boost | TAP_BIT.mace | TAP_BIT.defense | TAP_BIT.dodge;
/**
 * frozenPresses only: RT, held before the freeze, was let go on a frozen tick. If it is held again when the
 * freeze ends, that let-go-and-re-grab is replayed as a release and then a press (see controlBot).
 */
const GRAPPLE_UP = 64;

/** Counts a timer down by one tick, never below 0. */
function dec(v: number): number {
  return v > 0 ? Math.max(0, v - DT) : 0;
}

function tapsHeld(i: BotIntent): number {
  return (
    (i.jet ? TAP_BIT.jet : 0) |
    (i.dash ? TAP_BIT.dash : 0) |
    (i.boost ? TAP_BIT.boost : 0) |
    (i.mace ? TAP_BIT.mace : 0) |
    (i.defense ? TAP_BIT.defense : 0) |
    (i.dodge ? TAP_BIT.dodge : 0)
  );
}

/**
 * The deterministic, render-free simulation. Call `step(intents)` exactly
 * TICK_RATE times per second; intents are indexed by bot id. Nothing here
 * touches the DOM, so it runs headless in tests, in AI rollouts and on a
 * server.
 */
export class World {
  readonly arena: Arena;
  readonly tickRate = TICK_RATE;
  tuning: Tuning;
  bots: Bot[] = [];
  /** Per-collider destroyed flag for destructible barriers. */
  broken: boolean[];
  tick = 0;
  /** Events raised during the most recent step. */
  readonly events: SimEvent[] = [];
  private listeners: Listener[] = [];
  /**
   * Per-tick scratch: what collideBots saw this tick, read by the mace contact pass right after it.
   * Rewritten every step before it is read, so snapshots never need it.
   */
  private readonly bodyContacts: BodyContacts = { n: 0, velBefore: [], time: [] };
  /** Per-tick scratch: the pairs of bodies collideBots pushed apart this tick, for the boost-ram pass. */
  private readonly bodyPairs: BodyPairs = { count: 0, list: [] };
  /** Per-call scratch for applyControl's press edges, overwritten before every call (never kept by it). */
  private readonly edgesTmp: Edges = { jet: false, boost: false, dash: false, dodge: false };

  constructor(arenaDef: ArenaDef, tuning: Tuning = defaultTuning()) {
    this.arena = new Arena(arenaDef);
    this.tuning = tuning;
    this.broken = this.arena.colliders.map(() => false);
  }

  // ---------------------------------------------------------------- setup

  /** Adds a bot built from an archetype id or a parts loadout (bot.ts Chassis) and puts it at a spawn. */
  addBot(chassis: Chassis, spawnIndex = this.bots.length, team?: number): Bot {
    const bot = createBot(this.bots.length, chassis, team);
    this.bots.push(bot);
    this.respawnBot(bot.id, spawnIndex);
    return bot;
  }

  /**
   * Puts a bot back in play. Game modes decide when; the sandbox does it on ring-out.
   * Every transient field returns to its createBot default, so fields added later reset too, and
   * timers frozen while the bot was out (EMP, dodge, dash, boost, rail re-attach) cannot carry over. Only
   * who the bot is (id, team, chassis: archetype or loadout) survives, plus Instability when
   * `resetInstability` is false.
   * Cables on the bot are cut; it stands at the spawn with neutral input and its mace hanging.
   */
  respawnBot(id: number, spawnIndex = id, resetInstability = true): void {
    const bot = this.bots[id];
    const spawn = this.arena.spawns[spawnIndex % this.arena.spawns.length];
    this.cutCablesTo(bot);
    const instability = bot.instability;
    assignInPlace(bot, createBot(bot.id, chassisOf(bot), bot.team));
    if (!resetInstability) bot.instability = instability;
    bot.pos.copy(spawn.pos);
    bot.prevPos.copy(spawn.pos);
    bot.yaw = spawn.yaw;
    resetMace(bot);
  }

  setArchetype(id: number, archetype: ArchetypeId): void {
    this.setChassis(id, archetype);
  }

  /**
   * Rebuilds a bot from another archetype or loadout in place (same id, team, position and motion). Game
   * modes respawn it afterwards if they want it at a spawn.
   */
  setChassis(id: number, chassis: Chassis): void {
    const bot = this.bots[id];
    const fresh = createBot(bot.id, chassis, bot.team);
    bot.archetype = fresh.archetype;
    bot.loadout = fresh.loadout;
    bot.loadoutProfile = fresh.loadoutProfile;
    resetMace(bot);
  }

  // ---------------------------------------------------------------- events

  on(listener: Listener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  onType<T extends SimEventType>(type: T, fn: (e: SimEventOf<T>) => void): () => void {
    return this.on((e) => {
      if (e.type === type) fn(e as SimEventOf<T>);
    });
  }

  emit(e: SimEvent): void {
    this.events.push(e);
    for (const l of this.listeners) l(e);
  }

  // ---------------------------------------------------------------- queries

  raycast(origin: Vector3, dir: Vector3, maxDist: number) {
    return this.arena.raycast(origin, dir, maxDist, this.broken);
  }

  /** What the grapple would latch onto (HUD reticle, AI). */
  grappleTarget(botId: number, aim: Vector3, lockTarget = NO_BOT): GrappleTarget | null {
    const bot = this.bots[botId];
    if (bot.out) return null;
    if (bot.counterTimer > 0) {
      return findGrappleTarget(this, bot, aim, bot.counterTarget, this.tuning.defense.counterSnapConeDeg);
    }
    return findGrappleTarget(this, bot, aim, lockTarget);
  }

  speedMph(botId: number): number {
    return toMph(this.bots[botId].vel.length());
  }

  // ---------------------------------------------------------------- snapshot

  snapshot(): WorldSnapshot {
    return { tick: this.tick, bots: cloneValue(this.bots), broken: [...this.broken] };
  }

  restore(s: WorldSnapshot): void {
    this.tick = s.tick;
    this.bots = cloneValue(s.bots);
    this.broken = [...s.broken];
  }

  // ---------------------------------------------------------------- step

  step(intents: readonly (BotIntent | undefined)[]): void {
    this.tick++;
    this.events.length = 0;
    const bots = this.bots;

    // Every start-of-tick position first, so control code reads rivals where they stood when the tick
    // began (swing assist), not where the lower ids have already moved them.
    for (const bot of bots) if (!bot.out) bot.prevPos.copy(bot.pos);
    for (const bot of bots) if (!bot.out) this.controlBot(bot, intents[bot.id] ?? NEUTRAL);

    for (const bot of bots) if (!bot.out) updateHookFlight(this, bot);
    // Cable wrapping: every bot's pivots are settled before any cable is projected.
    for (const bot of bots) if (!bot.out) this.stepCableWrap(bot);
    for (const bot of bots) if (!bot.out) solveTether(this, bot, true); // also counts taut time, once a tick
    // Latch conversion, the far end of a reel and the tether write velocity after integrate()'s speed cap:
    // cap it again before collisions read it, and once more after the bumps and the second tether pass.
    for (const bot of bots) if (!bot.out) clampSpeed(bot);
    for (const bot of bots) if (!bot.out && bot.hitstop <= 0) this.collideArena(bot);
    this.collideBots();
    resolveRamContacts(this, this.bodyPairs, this.bodyContacts);
    for (const bot of bots) if (!bot.out) solveTether(this, bot);
    for (const bot of bots) if (!bot.out) clampSpeed(bot);

    for (const bot of bots) {
      if (bot.out || bot.hitstop > 0) continue;
      applyHazards(this, bot);
      tryAttachRail(this, bot); // grounded bots too: landing lifts the lock on the rail last left
      if (bot.rail.id >= 0) {
        // Catching a rail ends a launch and the boost settle (the rail owns the motion) and gives back the
        // air-jump.
        bot.launched = false;
        bot.boostSettling = false;
        bot.airJumped = false;
      }
      updateMaceHead(this, bot, bot.prevIntent.mace);
    }
    resolveMaceContacts(this, this.bodyContacts);
    for (const bot of bots) if (!bot.out) this.checkRingOut(bot);
  }

  private controlBot(bot: Bot, intent: BotIntent): void {
    const wasFrozen = bot.hitstop > 0;
    if (wasFrozen) {
      bot.hitstop -= DT;
      if (bot.hitstop > 0) {
        // Frozen. prevIntent keeps the pre-freeze buttons; a tap made now is kept for the first free tick,
        // even if it is let go before then. So is letting go of RT (a let-go-and-re-grab).
        const held = tapsHeld(intent);
        bot.frozenPresses |= held & ~bot.frozenHeld;
        if (!intent.grapple && bot.prevIntent.grapple) bot.frozenPresses |= GRAPPLE_UP;
        bot.frozenHeld = held;
        return;
      }
      bot.hitstop = 0;
    }
    // A stored launch lands on the first free tick: as the freeze ends, or next tick if there was none.
    applyLaunch(this, bot);
    const prev = bot.prevIntent;
    const buffered = bot.frozenPresses;
    bot.frozenPresses = 0;
    // Tap edges as a bitmask (no per-tick closures). On the tick a freeze ends, the edge is taken against
    // what the last frozen tick held, not prevIntent (which still holds the pre-freeze buttons), so a
    // re-press landing exactly on this tick counts; presses made during the freeze come from the buffer.
    const heldBefore = wasFrozen ? bot.frozenHeld : tapsHeld(prev);
    const edges = (tapsHeld(intent) & ~heldBefore) | (buffered & TAP_MASK);

    this.tickTimers(bot);
    updateHeat(this, bot);

    // Defence: EMP Cable-Snap / Magnetic Pulse Parry. A buffered LB tap (pressed and let go inside the
    // freeze) holds its window open for this one tick, like a one-tick tap outside a freeze: it deflects a
    // strike that lands this tick, and whiffs on the next one if nothing came.
    if (edges & TAP_BIT.defense) pressDefense(this, bot);
    updateParry(this, bot, intent.defense || (buffered & TAP_BIT.defense) !== 0, DT);

    // Grapple. RT is a hold: a press the grapple cannot act on yet (its cooldown after a release or miss)
    // is kept and fires the moment it can, with that tick's aim and lock, for as long as RT stays held.
    // A press during an EMP winch stun is dropped: the stun is the punishment. RT held before a freeze,
    // let go during it and held again as it ends is a release and then a press.
    const gs = bot.grapple;
    const regrab = (buffered & GRAPPLE_UP) !== 0 && prev.grapple && intent.grapple;
    if (regrab) releaseGrapple(this, bot);
    const grapplePressed = (intent.grapple && !prev.grapple) || regrab;
    if (grapplePressed && gs.phase === 'none' && gs.winchStun <= 0) gs.queued = true;
    if (!intent.grapple) gs.queued = false;
    if (!intent.grapple && prev.grapple) releaseGrapple(this, bot);
    else if (gs.queued && gs.phase === 'none' && fireGrapple(this, bot, intent.aim, intent.lockTarget)) {
      gs.queued = false; // one shot per press: a miss while RT stays held does not fire again
    }
    applyReel(this, bot, Math.max(-1, Math.min(1, intent.reel)));

    // Mace.
    updateMaceInput(this, bot, intent, (edges & TAP_BIT.mace) !== 0, !intent.mace && prev.mace);

    // Movement. A dodge that will really fire leaves the rail first (vel still holds the
    // grind velocity), so its brake and sidestep are integrated like anywhere else. A jump pressed on
    // that same tick is still the rail's free jump-off (before the dodge brake), not an air jet burst.
    let jet = (edges & TAP_BIT.jet) !== 0;
    const dodge = (edges & TAP_BIT.dodge) !== 0;
    const boost = (edges & TAP_BIT.boost) !== 0;
    // A quick-boost that will really fire (pressed now, or a press waiting out the cooldown) leaves the rail the
    // same way (a dodge, below, is unbound).
    const boostOff = (boost || bot.boostQueue > 0) && canQuickBoost(bot);
    // On a rail applyControl is skipped, so a press during the cooldown is buffered here.
    if (boost && !boostOff && bot.rail.id >= 0) bufferBoost(this, bot);
    if (bot.rail.id >= 0 && ((dodge && bot.dodgeCooldown <= 0 && thrustersOnline(bot)) || boostOff)) {
      if (jet) {
        railJumpOff(this, bot, intent.move);
        bot.jetHeld = 0;
        jet = false;
      }
      detachRail(this, bot);
    }
    if (bot.rail.id >= 0) {
      updateRail(this, bot, jet, intent.move);
    } else {
      const e = this.edgesTmp;
      e.jet = jet;
      e.boost = boost;
      e.dash = (edges & TAP_BIT.dash) !== 0;
      e.dodge = dodge;
      applyControl(this, bot, intent, e);
      integrate(this, bot);
    }
    // A launch is spent once the bot slows below wall-bounce speed, or once it is back on the ground out of
    // hit-stun and no faster than it can run on its own (checked once per tick, after movement; `grounded`
    // is from last tick's collideArena).
    if (bot.launched) {
      const c = this.tuning.combat;
      const speed = bot.vel.length();
      if (
        speed < c.wallBounceMinSpeed ||
        (bot.grounded && bot.hitstun <= 0 && speed <= profileOf(bot).maxGroundSpeed * c.launchSpentRunFactor)
      ) {
        bot.launched = false;
      }
    }
    copyIntent(intent, prev);
    bot.frozenHeld = tapsHeld(intent);
  }

  private tickTimers(bot: Bot): void {
    bot.hitstun = dec(bot.hitstun);
    bot.invuln = dec(bot.invuln);
    bot.dashCooldown = dec(bot.dashCooldown);
    bot.boostCooldown = dec(bot.boostCooldown);
    bot.boostQueue = dec(bot.boostQueue);
    bot.boostTime = dec(bot.boostTime);
    bot.ramCooldown = dec(bot.ramCooldown);
    bot.dodgeCooldown = dec(bot.dodgeCooldown);
    bot.parryCooldown = dec(bot.parryCooldown);
    bot.empCooldown = dec(bot.empCooldown);
    bot.counterTimer = dec(bot.counterTimer);
    bot.grapple.cooldown = dec(bot.grapple.cooldown);
    bot.grapple.winchStun = dec(bot.grapple.winchStun);
    bot.grapple.slingshot = dec(bot.grapple.slingshot);
    bot.rail.reattach = dec(bot.rail.reattach);
  }

  private contactsTmp: { collider: Collider; contact: Contact }[] = [];
  private readonly pushedTmp = new Vector3();

  /**
   * Pushes the bot out of the arena and sets `grounded`. Colliders are yaw-rotated boxes and upright cylinders,
   * so every face is flat or vertical, and a contact normal between the two is always an edge or a corner. A
   * walkable one (normal.y > 0.6) at most STEP_UP + STEP_TOL above where the bot stands (stepBase) that the bot is
   * moving into is a step: the bot is lifted straight up onto it and keeps its speed. (Pushed out along the edge
   * normal instead, a 6 cm plate seam would turn about 30 % of the run speed into a hop.) Contacts found together
   * push only the depth that earlier pushes have not already cleared, so two overlapping coplanar plates do not push
   * twice.
   */
  private collideArena(bot: Bot): void {
    const a = this.tuning.arena;
    const c = this.tuning.combat;
    const r = profileOf(bot).radius;
    // Set when a knock-off-strength launch lands; lasts until the bot takes control back or slows down.
    // Hit-stun alone (a light tap) does not count.
    const launched = bot.launched;
    let grounded = false;
    let impactReported = false;
    const pushed = this.pushedTmp;
    for (let iter = 0; iter < 3; iter++) {
      if (this.arena.contacts(bot.pos, r, this.broken, this.contactsTmp) === 0) break;
      pushed.set(0, 0, 0);
      for (const { collider, contact } of this.contactsTmp) {
        if (this.broken[collider.id]) continue;
        const nrm = contact.normal;
        const vn = bot.vel.dot(nrm);
        const intoMph = toMph(-vn);
        const threshold = Number.isNaN(collider.breakMph) ? a.barrierBreakMph : collider.breakMph;
        if (collider.breakable && intoMph >= threshold && (!a.barrierRequiresLaunch || launched)) {
          this.broken[collider.id] = true;
          bot.vel.multiplyScalar(a.barrierSpeedKept);
          this.emit({
            type: 'barrierBreak',
            barrier: collider.id,
            bot: bot.id,
            point: contact.point.clone(),
            normal: nrm.clone(),
            speedMph: intoMph,
          });
          this.releaseCablesOnCollider(collider.id);
          // Cables only bent round the barrier stay latched: they lose those pivots (cableWrap.ts).
          dropPivotsOnCollider(this, collider.id);
          continue;
        }
        if (nrm.y > 0.6 && nrm.y < 0.999 && bot.vel.x * nrm.x + bot.vel.z * nrm.z < 0 && contact.point.y - this.stepBase(bot, r) <= STEP_UP + STEP_TOL) {
          const dx = bot.pos.x - contact.point.x;
          const dz = bot.pos.z - contact.point.z;
          const lift = contact.point.y + Math.sqrt(Math.max(0, r * r - dx * dx - dz * dz)) - bot.pos.y;
          if (lift > 0) {
            bot.pos.y += lift;
            pushed.y += lift;
          }
          if (bot.vel.y < 0) bot.vel.y = 0;
          grounded = true;
          bot.groundNormal.set(0, 1, 0);
          continue;
        }
        const depth = contact.depth - pushed.dot(nrm);
        if (depth > 0) {
          bot.pos.addScaledVector(nrm, depth);
          pushed.addScaledVector(nrm, depth);
        }
        if (vn < 0) {
          const bounce = launched && -vn > c.wallBounceMinSpeed;
          bot.vel.addScaledVector(nrm, -vn * (bounce ? 1 + c.wallBounceRestitution : 1));
          if (!impactReported && (bounce || intoMph > 25)) {
            impactReported = true;
            this.emit({ type: 'wallImpact', bot: bot.id, point: contact.point.clone(), normal: nrm.clone(), speedMph: intoMph });
          }
        }
        if (nrm.y > 0.6) {
          grounded = true;
          bot.groundNormal.copy(nrm);
        }
      }
    }
    bot.grounded = grounded;
  }

  /**
   * Height a step is measured from (collideArena): the bot's lowest point, or, if higher, the highest contact of this
   * pass that it rests on (normal.y at least 0.999: a top face, or an edge or corner right under its centre), not
   * counting a barrier it broke earlier in the pass. So how far the bot has sunk into the floor this tick (on the
   * ground, up to g·DT²: 2.8 mm at the panel's top gravity of 40 m/s²) does not make a step higher, whichever collider
   * is listed first.
   */
  private stepBase(bot: Bot, r: number): number {
    let y = bot.pos.y - r;
    for (const { collider, contact } of this.contactsTmp) {
      if (contact.normal.y >= 0.999 && !this.broken[collider.id] && contact.point.y > y) y = contact.point.y;
    }
    return y;
  }

  /**
   * One tick of cable wrapping for the bot's latched cable (cableWrap.ts). A cable wound out round a
   * pillar or post at speed is flung (a slingshot release that sets the cooldown like RT); one with too
   * many bends, or a clutch past the winch's reach, is let go without the slingshot.
   */
  private stepCableWrap(bot: Bot): void {
    const r = updateCableWrap(this, bot);
    if (r === WRAP_FLING) releaseGrapple(this, bot, true, true);
    else if (r === WRAP_DROP) releaseGrapple(this, bot, false);
  }

  private releaseCablesOnCollider(colliderId: number): void {
    for (const b of this.bots) {
      if (b.grapple.phase !== 'none' && b.grapple.collider === colliderId) releaseGrapple(this, b, false);
    }
  }

  private collideBots(): void {
    const bots = this.bots;
    const e = this.tuning.combat.bodyRestitution;
    const n = bodyNormal;
    // Record for the mace contact pass (bot ids are indices): velocities before any bump, and when
    // within the tick each bumping pair met.
    const rec = this.bodyContacts;
    const nb = bots.length;
    rec.n = nb;
    while (rec.velBefore.length < nb) rec.velBefore.push(new Vector3());
    while (rec.time.length < nb * nb) rec.time.push(-1);
    for (let i = 0; i < nb; i++) rec.velBefore[i].copy(bots[i].vel);
    for (let k = 0; k < nb * nb; k++) rec.time[k] = -1;
    const pairs = this.bodyPairs;
    pairs.count = 0;
    for (let i = 0; i < bots.length; i++) {
      const A = bots[i];
      if (A.out) continue;
      for (let j = i + 1; j < bots.length; j++) {
        const B = bots[j];
        if (B.out) continue;
        n.subVectors(B.pos, A.pos);
        const minD = profileOf(A).radius + profileOf(B).radius;
        const d2 = n.lengthSq();
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-6) n.multiplyScalar(1 / d);
        else n.set(1, 0, 0);
        const wA = A.hitstop > 0 ? 0 : 1 / profileOf(A).mass;
        const wB = B.hitstop > 0 ? 0 : 1 / profileOf(B).mass;
        const wS = wA + wB;
        if (wS <= 0) continue;
        // Swept start-of-tick to now; 0 if the bodies already overlapped when the tick began.
        relStart.subVectors(A.prevPos, B.prevPos);
        relEnd.subVectors(A.pos, B.pos);
        const met = Math.max(0, sweptPointSphere(relStart, relEnd, minD));
        rec.time[i * nb + j] = met;
        rec.time[j * nb + i] = met;
        const pair =
          pairs.list[pairs.count] ??
          (pairs.list[pairs.count] = { a: A, b: B, n: new Vector3(), point: new Vector3(), met: 0 });
        pairs.count++;
        pair.a = A;
        pair.b = B;
        pair.n.copy(n);
        // Halfway through the overlap: the same point whichever bot has the lower id.
        pair.point.copy(A.pos).addScaledVector(n, profileOf(A).radius - (minD - d) / 2);
        pair.met = met;
        const push = (minD - d) / wS;
        A.pos.addScaledVector(n, -push * wA);
        B.pos.addScaledVector(n, push * wB);
        // A hit-stopped bot is not moving (and has no weight): its stored velocity, e.g. a parry
        // recoil or the speed it had before the hit, must not kick whoever touches it.
        const vA = A.hitstop > 0 ? 0 : A.vel.dot(n);
        const vB = B.hitstop > 0 ? 0 : B.vel.dot(n);
        const vRel = vB - vA;
        if (vRel < 0) {
          const j = (-(1 + e) * vRel) / wS;
          A.vel.addScaledVector(n, -j * wA);
          B.vel.addScaledVector(n, j * wB);
        }
      }
    }
  }

  private cutCablesTo(bot: Bot): void {
    for (const o of this.bots) {
      if (o.id !== bot.id && o.grapple.phase !== 'none' && o.grapple.targetBot === bot.id) {
        releaseGrapple(this, o, false);
      }
    }
  }

  private checkRingOut(bot: Bot): void {
    if (!this.arena.isOutOfBounds(bot.pos)) return;
    const by = ringOutCredit(this, bot);
    bot.out = true;
    if (bot.grapple.phase !== 'none') releaseGrapple(this, bot, false);
    if (bot.rail.id >= 0) bot.rail.id = -1;
    this.cutCablesTo(bot);
    this.emit({ type: 'ringOut', bot: bot.id, by, point: bot.pos.clone(), speedMph: toMph(bot.vel.length()) });
  }
}

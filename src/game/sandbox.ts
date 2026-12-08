import { Vector3 } from 'three';
import { createArenaDef, type ArenaId } from '../arenas';
import { cloneLoadout, type Loadout } from '../data/loadout';
import { DEFAULT_PRESET, presetById, type PaintScheme } from '../data/presets';
import { castRay, type CastHit } from '../sim/arena';
import { profileOf, type Bot } from '../sim/bot';
import { blankOutcome, computeRam } from '../sim/combat';
import { DT, mph, NO_BOT, TICK_RATE } from '../sim/constants';
import { neutralIntent, type BotIntent } from '../sim/intent';
import { World } from '../sim/world';

/**
 * Phase 1 test harness: one player bot and scripted sparring dummies in the Thruster Toybox. Every bot is a
 * six-socket build (data/presets.ts); the dummies only use what Phase 1 binds (thrusters, jump-jets,
 * quick-boost), so the only damage in the toybox is the boost-ram. Dummies are deliberately simple; the real
 * utility AI drives bots through the same BotIntent interface.
 */
export type DummyBehavior = 'idle' | 'hover' | 'strafe' | 'spar';

export const DUMMY_BEHAVIORS: DummyBehavior[] = ['idle', 'hover', 'strafe', 'spar'];

/** A bot as the sandbox fields it: a name, a six-socket loadout and a paint scheme. */
export interface Build {
  name: string;
  loadout: Loadout;
  paint: PaintScheme;
  /** The preset this build is, or null once a socket has been changed. */
  preset: string | null;
}

/** A preset id, or a build. */
export type BuildSpec = string | Build;

/** A fresh, unshared copy of a preset (the default preset for an unknown id) or of a build. */
export function toBuild(spec: BuildSpec): Build {
  if (typeof spec !== 'string') return { ...spec, loadout: cloneLoadout(spec.loadout), paint: { ...spec.paint } };
  const p = presetById(spec) ?? DEFAULT_PRESET;
  return { name: p.name, loadout: cloneLoadout(p.loadout), paint: { ...p.paint }, preset: p.id };
}

/** Heat above which a dummy stops spending boosts (four boosts from cold stall a bot). */
const DUMMY_BOOST_HEAT = 70;
/** Seconds the 'spar' dummies keep ramming back after the player's last boost-ram on one of them. */
const SPAR_PROVOKED = 8;
/** Spacing of the deck probes along a 'spar' ram's carry (m): finer than any notch a bot could fall through. */
const SPAR_PROBE_STEP = 2;
/**
 * The deck a 'spar' ram needs past the player: its modelled carry (ramCarry, within a few % of real carries on a
 * level deck) × this, plus SPAR_CARRY_EXTRA metres.
 */
const SPAR_CARRY_MARGIN = 1.05;
const SPAR_CARRY_EXTRA = 2;
/** ramCarry treats a landing this close under wallBounceMinSpeed (m/s) as a bounce. */
const SPAR_BOUNCE_BAND = 2;
/**
 * A 'spar' dummy only rams a player standing still: on the ground, slower than SPAR_STILL_SPEED (m/s), for
 * SPAR_STILL_TIME (s). A player on the move or hopping could be met in the air or off-centre, and carried
 * further than any model of the ram can promise.
 */
const SPAR_STILL_SPEED = 1;
const SPAR_STILL_TIME = 0.5;
/** Where a 'spar' dummy lines up for its ram: this far behind the player on the lane (m). */
const SPAR_SETUP = 9;
/** A 'spar' dummy lining up never steers toward a player closer than this (m): walking into a bot shoves it. */
const SPAR_CLEAR = 4.5;
/** Within this angle (rad) of the setup side, seen from the player, a 'spar' dummy heads straight to its setup point. */
const SPAR_LINEUP_ARC = 0.6;
const DOWN = new Vector3(0, -1, 0);
const ZERO = new Vector3();
/** The sixteen flat directions a 'spar' dummy weighs as lanes. */
const LANES = Array.from({ length: 16 }, (_, k) => new Vector3(Math.sin((k * Math.PI) / 8), 0, Math.cos((k * Math.PI) / 8)));

export class Sandbox {
  world: World;
  arenaId: ArenaId;
  readonly playerId = 0;
  readonly intents: BotIntent[] = [];
  behavior: DummyBehavior = 'spar';
  respawnDelay = 1.5;
  /** One build per bot id: what respawns and arena switches rebuild, and what the render paints. */
  private builds: Build[] = [];
  /** Per-dummy orbit direction for 'strafe' (+1 or -1), flipped where the deck runs out. */
  private orbit: number[] = [];
  /** Per-dummy tick of its last 'spar' boost-ram, which it drives through for a second. */
  private rammedAt: number[] = [];
  /** Per-dummy flat direction it means to ram the player along this turn (pickLane), and whether it found one. */
  private lane: Vector3[] = [];
  private laneOk: boolean[] = [];
  /** Per-dummy turn (tick / turn length) its lane was picked for. */
  private laneTurn: number[] = [];
  /** Tick since which the player has stood still (SPAR_STILL_SPEED), or -1 while it is moving. */
  private stillSince = -1;
  private outcome = blankOutcome();
  /** 'spar' dummies ram back until this tick: set whenever the player boost-rams one of them. */
  private provokedUntil = -Infinity;
  private respawnAt = new Map<number, number>();
  private spawnOf = new Map<number, number>();
  private tmp = new Vector3();
  private probe = new Vector3();
  private carryDir = new Vector3();
  private side = new Vector3();
  private hit: CastHit = { t: 0, collider: -1 };

  constructor(player: BuildSpec = DEFAULT_PRESET.id, dummies: BuildSpec[] = ['valkyrie', 'anvil', 'ripper'], arenaId: ArenaId = 'thruster-toybox') {
    this.arenaId = arenaId;
    this.world = new World(createArenaDef(arenaId));
    this.populate([player, ...dummies].map(toBuild));
  }

  private populate(builds: Build[]): void {
    this.intents.length = 0;
    this.builds = [];
    this.respawnAt.clear();
    this.spawnOf.clear();
    const nSpawns = this.world.arena.spawns.length;
    builds.forEach((b, i) => this.add(b, i === 0 ? 0 : Math.min(nSpawns - 1, (2 + (i - 1) * 2) % nSpawns)));
    this.provokedUntil = -Infinity;
    this.stillSince = -1;
    this.world.onType('ringOut', (e) => this.respawnAt.set(e.bot, this.world.tick + Math.round(this.respawnDelay * TICK_RATE)));
    this.world.onType('hit', (e) => {
      if (e.attacker === this.playerId && e.target !== this.playerId) this.provokedUntil = this.world.tick + SPAR_PROVOKED * TICK_RATE;
    });
  }

  /** Switches arena while keeping the live Tuning object and every bot's build intact. */
  setArena(arenaId: ArenaId): World {
    const tuning = this.world.tuning;
    this.arenaId = arenaId;
    this.world = new World(createArenaDef(arenaId), tuning);
    this.populate(this.builds);
    return this.world;
  }

  private add(build: Build, spawn: number): void {
    const b = this.world.addBot({ name: build.name, loadout: build.loadout }, spawn);
    this.builds[b.id] = build;
    this.orbit[b.id] = b.id % 2 === 0 ? 1 : -1;
    this.rammedAt[b.id] = -Infinity;
    this.lane[b.id] = new Vector3(0, 0, -1);
    this.laneOk[b.id] = false;
    this.laneTurn[b.id] = -1;
    this.spawnOf.set(b.id, spawn);
    this.intents.push(neutralIntent());
  }

  /** The build bot `id` runs (its paint is what BotViews draws). */
  buildOf(id: number): Build {
    return this.builds[id] ?? toBuild(DEFAULT_PRESET.id);
  }

  /** The paint BotViews draws bot `id` in; undefined for a bot the sandbox did not build (its preset's paint). */
  paintOf(id: number): PaintScheme | undefined {
    return this.builds[id]?.paint;
  }

  /** Rebuilds the player from a preset id or a build and puts it back on its spawn. */
  setPlayerBuild(spec: BuildSpec): void {
    this.setBuild(this.playerId, spec);
  }

  /** Rebuilds dummy `index` (0 = the first dummy) from a preset id or a build. */
  setDummyBuild(index: number, spec: BuildSpec): void {
    this.setBuild(index + 1, spec);
  }

  private setBuild(id: number, spec: BuildSpec): void {
    if (!this.world.bots[id]) return;
    const build = toBuild(spec);
    this.builds[id] = build;
    this.world.setChassis(id, { name: build.name, loadout: build.loadout });
    this.world.respawnBot(id, this.spawnOf.get(id));
    this.respawnAt.delete(id);
  }

  /** R: every bot back on its spawn, barriers mended, and the 'spar' dummies calmed down. */
  resetAll(): void {
    for (const b of this.world.bots) this.world.respawnBot(b.id, this.spawnOf.get(b.id));
    this.world.broken.fill(false);
    this.respawnAt.clear();
    this.provokedUntil = -Infinity;
    this.stillSince = -1;
    this.rammedAt.fill(-Infinity);
    this.laneTurn.fill(-1);
  }

  /** Whether the 'spar' dummies are ramming back right now (the player boost-rammed one of them lately). */
  get provoked(): boolean {
    return this.world.tick < this.provokedUntil;
  }

  setDummyInstability(v: number): void {
    for (const b of this.world.bots) if (b.id !== this.playerId) b.instability = v;
  }

  /** Call once per simulation tick before world.step. */
  beforeStep(): void {
    for (const [id, at] of this.respawnAt) {
      if (this.world.tick < at) continue;
      // Only if still out: a build switch, a reset or a mode may already
      // have brought it back, and a second respawn would snap it to spawn.
      if (this.world.bots[id].out) this.world.respawnBot(id, this.spawnOf.get(id));
      this.respawnAt.delete(id);
    }
    const p = this.world.bots[this.playerId];
    const still = !!p && !p.out && p.grounded && Math.hypot(p.vel.x, p.vel.z) < SPAR_STILL_SPEED;
    if (!still) this.stillSince = -1;
    else if (this.stillSince < 0) this.stillSince = this.world.tick;
    for (let id = 1; id < this.world.bots.length; id++) this.driveDummy(id, this.intents[id]);
  }

  private driveDummy(id: number, it: BotIntent): void {
    const w = this.world;
    const me = w.bots[id];
    const player = w.bots[this.playerId];
    it.move.set(0, 0, 0);
    it.jet = it.boost = it.dash = it.grapple = it.mace = it.defense = it.dodge = false;
    it.reel = 0;
    it.lockTarget = NO_BOT;
    if (me.out) return;
    const home = w.arena.spawns[(this.spawnOf.get(id) ?? 0) % w.arena.spawns.length].pos;
    const toP = this.tmp.subVectors(player.pos, me.pos);
    const dist = toP.length();
    const flat = Math.hypot(toP.x, toP.z) || 1;
    it.aim.copy(toP).normalize();
    const t = w.tick + id * 97;
    const canBoost = me.boostCooldown <= 0 && me.heat < DUMMY_BOOST_HEAT && me.overheat <= 0;

    switch (this.behavior) {
      case 'idle':
        return;
      case 'hover': {
        // Hop and hold the thrusters up to ~5 m over home, landing to cool off when hot: an aerial target
        // that stays put.
        this.steerHome(me, it, home, 1);
        it.jet = me.overheat <= 0 && me.heat < 80 && me.pos.y < home.y + 5 && t % (TICK_RATE * 6) < TICK_RATE * 3.5;
        break;
      }
      case 'strafe': {
        if (player.out || !me.grounded) break;
        // Circle the player at ~12 m on the deck, turning back where the deck runs out, and side-step
        // with a quick-boost every few seconds.
        const dir = this.orbit[id];
        const pull = Math.max(-1, Math.min(1, (dist - 12) / 6));
        it.move.set((-toP.z / flat) * dir + (toP.x / flat) * pull, 0, (toP.x / flat) * dir + (toP.z / flat) * pull).normalize().multiplyScalar(0.8);
        if (!this.groundAhead(me, it.move, 3)) {
          this.orbit[id] = -dir;
          it.move.set(0, 0, 0);
        } else if (this.leashed(me, home, 16)) this.steerHome(me, it, home, 0.8);
        // The side-step boost carries ~10 m: only take it with deck to land on.
        it.boost = canBoost && t % (TICK_RATE * 3) === 0 && this.groundAhead(me, it.move, 10);
        break;
      }
      case 'spar': {
        if (player.out) break;
        // Hold an 8–14 m spacing on the deck until the player boost-rams one of the dummies; then, for a few
        // seconds, take turns ramming back, one ram per 3 s turn. As its turn begins a dummy picks a lane past
        // the player with deck for the whole carry (pickLane) and lines up SPAR_SETUP metres behind the
        // player on it (lineUp: round the player, never through them); from the 1 s mark it boost-rams once (no
        // stick, so the boost goes along the aim, straight at the player), then drives through for a second.
        // Sparring etiquette: it only rams a player standing still on the deck (SPAR_STILL_TIME), and only with
        // deck under the player's whole carry (safeRam), so a turn may pass without a ram.
        const turnLen = TICK_RATE * 3;
        const active = w.tick < this.provokedUntil && Math.floor(w.tick / turnLen) % Math.max(1, w.bots.length - 1) === id - 1;
        const phase = w.tick % turnLen;
        const lane = this.lane[id];
        // Picked as the turn starts, or as the player provokes the dummies mid-turn.
        const turn = Math.floor(w.tick / turnLen);
        if (active && this.laneTurn[id] !== turn) {
          this.laneTurn[id] = turn;
          this.laneOk[id] = this.pickLane(me, player, this.ramCarry(me, player) * SPAR_CARRY_MARGIN + SPAR_CARRY_EXTRA, lane);
        }
        const standing = this.stillSince >= 0 && w.tick - this.stillSince >= SPAR_STILL_TIME * TICK_RATE;
        const lined = (toP.x * lane.x + toP.z * lane.z) / flat > 0.9;
        if (active && this.laneOk[id] && phase >= TICK_RATE && phase < 2 * TICK_RATE && w.tick - this.rammedAt[id] >= turnLen && dist > 4 && dist < 14 && lined && canBoost && standing && this.safeRam(me, player, toP)) {
          it.boost = true;
          this.rammedAt[id] = w.tick;
          break;
        }
        if (!me.grounded) break;
        const driving = w.tick - this.rammedAt[id] < TICK_RATE;
        if (active && this.laneOk[id] && !driving) {
          this.lineUp(me, player, lane, it);
          break;
        }
        // Driving through: after the player, unless the ram missed and the player is right there.
        const way = driving ? (player.launched || dist > SPAR_CLEAR ? 1 : 0) : dist > 14 ? 1 : dist < 8 ? -1 : 0;
        it.move.set((toP.x / flat) * way, 0, (toP.z / flat) * way).multiplyScalar(driving ? 1 : 0.6);
        if (way !== 0 && !this.groundAhead(me, it.move, 3)) it.move.set(0, 0, 0);
        else if (!active && this.leashed(me, home, 18)) this.steerHome(me, it, home, 0.6);
        break;
      }
    }
    this.recover(me, it, home);
  }

  /** Whether `me` has strayed more than `r` metres (flat) from its home spawn. */
  private leashed(me: Bot, home: Vector3, r: number): boolean {
    return Math.hypot(home.x - me.pos.x, home.z - me.pos.z) > r;
  }

  /** Stick toward `home`, damped by the current velocity so it settles there instead of orbiting. */
  private steerHome(me: Bot, it: BotIntent, home: Vector3, max: number): void {
    this.steerTo(me, it, home, max);
  }

  /**
   * Stick for a 'spar' dummy lining up SPAR_SETUP metres behind `player` on `lane`. Within SPAR_LINEUP_ARC of
   * that side (seen from the player) it heads straight for the setup point; elsewhere it circles the player at
   * about SPAR_SETUP, the short way round, instead of cutting across: walking into a bot shoves it, and a shove
   * toward the rim is a ring-out with no hit. It never steers toward a player within SPAR_CLEAR, and stops
   * where the deck runs out (round the other way if that is open).
   */
  private lineUp(me: Bot, player: Bot, lane: Vector3, it: BotIntent): void {
    const rd = Math.hypot(me.pos.x - player.pos.x, me.pos.z - player.pos.z) || 1e-6;
    const rx = (me.pos.x - player.pos.x) / rd;
    const rz = (me.pos.z - player.pos.z) / rd;
    // Signed angle (x-z plane) from the setup side, -lane, round to the dummy.
    const off = Math.atan2(-lane.x * rz + lane.z * rx, -lane.x * rx - lane.z * rz);
    if (Math.abs(off) < SPAR_LINEUP_ARC && rd > SPAR_CLEAR) {
      this.probe.copy(player.pos).addScaledVector(lane, -SPAR_SETUP);
      this.steerTo(me, it, this.probe, 0.8);
    } else {
      // Round toward the setup side (shrinking |off|), easing in or out to SPAR_SETUP.
      const out = Math.max(-1, Math.min(1, (SPAR_SETUP - rd) / 3));
      for (const s of off > 0 ? [1, -1] : [-1, 1]) {
        it.move.set(s * rz + rx * out, 0, -s * rx + rz * out).normalize().multiplyScalar(0.8);
        if (this.groundAhead(me, it.move, 3)) break;
      }
    }
    const into = -(it.move.x * rx + it.move.z * rz);
    if (rd < SPAR_CLEAR && into > 0) it.move.addScaledVector(this.side.set(rx, 0, rz), into);
    if (!this.groundAhead(me, it.move, 3)) it.move.set(0, 0, 0);
  }

  /**
   * Sparring etiquette: whether `me` boost-ramming `target` along `toward` now would leave it on the deck, with
   * SPAR_CARRY_MARGIN on its modelled carry, and meet nobody else on the way (a boost through another bot rams
   * that one instead, and throws it about).
   */
  private safeRam(me: Bot, target: Bot, toward: Vector3): boolean {
    const len2 = toward.lengthSq();
    for (const b of this.world.bots) {
      if (b === me || b === target || b.out) continue;
      const s = Math.max(0, Math.min(1, this.side.subVectors(b.pos, me.pos).dot(toward) / Math.max(1e-6, len2)));
      const gap = this.side.addScaledVector(toward, -s).length();
      if (gap < profileOf(me).radius + profileOf(b).radius + 1) return false;
    }
    const carry = this.ramCarry(me, target, toward, this.carryDir);
    return this.landsOnDeck(target, this.carryDir, carry * SPAR_CARRY_MARGIN + SPAR_CARRY_EXTRA);
  }

  /** Stick toward `to`, damped by the current velocity so it settles there instead of orbiting. */
  private steerTo(me: Bot, it: BotIntent, to: Vector3, max: number): void {
    const x = (to.x - me.pos.x) * 0.35 - me.vel.x * 0.3;
    const z = (to.z - me.pos.z) * 0.35 - me.vel.z * 0.3;
    const len = Math.hypot(x, z);
    it.move.set(x, 0, z).multiplyScalar(len > max ? max / len : 1);
  }

  /**
   * How far (flat, m) `me`'s full boost-ram would carry `target` on a level deck before it comes to rest with no
   * input. The launch is the knockback the ram would deal now, lifted by launchLift; rammed along flat `toward`,
   * the target's own motion counts too (applyLaunch keeps motion away from the rammer and across the ram, and
   * cancels motion toward it), and the flat direction of the carry is written to `dir`; without `toward` the
   * target stands. The launch is flown tick by tick as the sim flies it (integrate: gravity and air drag;
   * collideArena: a bounce off the deck while launched and landing faster than wallBounceMinSpeed), then the
   * slide through hit-stun (no grip), the skid (groundSkid) down to run speed, and the stop (groundFriction).
   * On a level floor this is within a few % of real carries for every pair of presets.
   */
  private ramCarry(me: Bot, target: Bot, toward?: Vector3, dir?: Vector3): number {
    const t = this.world.tuning;
    const m = t.movement;
    const c = t.combat;
    const own = m.boostSpeed * profileOf(me).boostMult + mph(c.ramBoostBonusMph);
    const len = toward ? Math.hypot(toward.x, toward.z) : 0;
    const aimed = toward !== undefined && len > 1e-6;
    // Unaimed: a standing target on the same level, on any bearing.
    const ux = aimed ? toward.x / len : 0;
    const uz = aimed ? toward.z / len : 1;
    const bv = aimed ? target.vel : ZERO;
    // The target's speed away from the rammer (negative: driving into it).
    const away = bv.x * ux + bv.z * uz;
    const hit = computeRam(t, me, target, own, -away, this.outcome);
    const run = profileOf(target).maxGroundSpeed;
    // The launch direction as ramLaunchDirection makes it: 0.7 of the boost's motion relative to the target
    // and 0.3 of the contact normal, lifted by launchLift. The boost goes at the target's centre, never below
    // the horizon on the ground (quickBoost); a taller target is met a little from below (the normal tilts up).
    const rSum = profileOf(me).radius + profileOf(target).radius;
    const dy = aimed ? Math.max(-rSum, Math.min(rSum, target.pos.y - me.pos.y)) : 0;
    const nFlat = Math.sqrt(rSum * rSum - dy * dy) / rSum;
    const tilt = Math.max(0, Math.atan2(dy, Math.max(len, rSum)));
    const boost = m.boostSpeed * profileOf(me).boostMult;
    let fx = boost * Math.cos(tilt) * ux - bv.x;
    let fy = boost * Math.sin(tilt) - bv.y;
    let fz = boost * Math.cos(tilt) * uz - bv.z;
    const rl = Math.hypot(fx, fy, fz) || 1;
    fx = (0.7 * fx) / rl + 0.3 * nFlat * ux;
    fy = (0.7 * fy) / rl + (0.3 * dy) / rSum;
    fz = (0.7 * fz) / rl + 0.3 * nFlat * uz;
    let fl = Math.hypot(fx, fy, fz) || 1;
    if (fy / fl > c.spikeThresholdY) {
      fy += c.launchLift * fl;
      fl = Math.hypot(fx, fy, fz);
    }
    fx /= fl;
    fy /= fl;
    fz /= fl;
    // applyLaunch keeps the target's motion, first cancelling (up to the knockback) any against the launch,
    // along the launch direction (so cancelling lifts it too).
    const against = Math.max(0, -(bv.x * fx + bv.y * fy + bv.z * fz));
    const push = hit.knockback + Math.min(against, hit.knockback);
    const hx = bv.x + fx * push;
    const hz = bv.z + fz * push;
    let vx = Math.hypot(hx, hz);
    let vy = bv.y + fy * push;
    if (dir && vx > 1e-6) dir.set(hx / vx, 0, hz / vx);
    let x = 0;
    let y = 0;
    let stun = hit.hitstun;
    let launched = hit.knockback > c.knockOffSpeed;
    let grounded = false;
    for (let i = 0; i < 30 * TICK_RATE; i++) {
      if (grounded && stun <= 0) {
        if (vx <= run) return x + vx / m.groundFriction;
        vx *= Math.exp(-m.groundSkid * DT);
      }
      vy -= m.gravity * DT;
      const k = Math.max(0, 1 - (m.airDragLinear + m.airDragQuadratic * Math.hypot(vx, vy)) * DT);
      vx *= k;
      vy *= k;
      x += vx * DT;
      y += vy * DT;
      grounded = y <= 0;
      if (grounded) {
        y = 0;
        // A landing just under the bounce speed counts as bouncing: the long side of a close call.
        vy = launched && -vy > c.wallBounceMinSpeed - SPAR_BOUNCE_BAND ? -vy * c.wallBounceRestitution : 0;
      }
      stun -= DT;
      const speed = Math.hypot(vx, vy);
      if (speed < c.wallBounceMinSpeed || (grounded && stun <= 0 && speed <= run * c.launchSpentRunFactor)) launched = false;
    }
    return x;
  }

  /**
   * At the start of a 'spar' turn: writes to `out` the lane for `me` to ram `target` along, or returns false when
   * none will do. A lane will do when the deck runs on past the target for `reach` metres and its setup point
   * (SPAR_SETUP behind the target) is over the deck; of those, the one `me` is already nearest to lining up on.
   */
  private pickLane(me: Bot, target: Bot, reach: number, out: Vector3): boolean {
    const rd = Math.hypot(me.pos.x - target.pos.x, me.pos.z - target.pos.z) || 1;
    let best = -Infinity;
    for (const dir of LANES) {
      // How nearly the dummy is on the setup side (-dir) already: the cosine of the angle between.
      const score = -((me.pos.x - target.pos.x) * dir.x + (me.pos.z - target.pos.z) * dir.z) / rd;
      if (score <= best) continue;
      if (!this.groundAhead(target, this.side.copy(dir).negate(), SPAR_SETUP) || !this.landsOnDeck(target, dir, reach)) continue;
      best = score;
      out.copy(dir);
    }
    return best > -Infinity;
  }

  /** Whether there is floor within 4 m below the point `dist` metres from `me` along flat direction `dir`. */
  private groundAhead(me: Bot, dir: Vector3, dist: number): boolean {
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-6) return false;
    this.probe.set(me.pos.x + (dir.x / len) * dist, me.pos.y + 1, me.pos.z + (dir.z / len) * dist);
    return castRay(this.world.arena, this.probe, DOWN, 5, this.world.broken, this.hit);
  }

  /** Whether there is floor under `target` all the way out to `carry` metres along flat direction `dir`. */
  private landsOnDeck(target: Bot, dir: Vector3, carry: number): boolean {
    for (let d = SPAR_PROBE_STEP; d < carry + SPAR_PROBE_STEP; d += SPAR_PROBE_STEP) {
      if (!this.groundAhead(target, dir, Math.min(d, carry))) return false;
    }
    return true;
  }

  /** Airborne over nothing (knocked off the deck): hold the thrusters and fly home while they are online. */
  private recover(me: Bot, it: BotIntent, home: Vector3): void {
    if (me.grounded || me.overheat > 0) return;
    this.probe.copy(me.pos);
    if (castRay(this.world.arena, this.probe, DOWN, 60, this.world.broken, this.hit) && me.pos.y > home.y - 3) return;
    it.boost = false;
    it.jet = me.pos.y < home.y + 3;
    this.steerHome(me, it, home, 1);
  }
}

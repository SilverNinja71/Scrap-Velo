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
/** Spacing of the deck probes along a 'spar' ram's carry and along the rammer's way in (m; deckAlong). */
const SPAR_PROBE_STEP = 0.5;
/**
 * The deck a 'spar' ram needs past the player: its modelled carry (ramCarry) × this, plus SPAR_CARRY_EXTRA metres. On
 * the Toybox deck, whose plates step 6 cm, no real carry ran 3.8 % or 0.55 m past ramCarry in 1019 sampled rams.
 */
const SPAR_CARRY_MARGIN = 1.05;
const SPAR_CARRY_EXTRA = 2;
/**
 * ramCarry treats a landing this close under wallBounceMinSpeed (m/s) as a bounce. In the rams measured on a level
 * floor (ramCarry) the sim's first landing was at most 0.09 m/s faster than ramCarry's, and a 6 cm drop onto a lower
 * deck plate adds 0.11 m/s at the bounce speed.
 */
const SPAR_BOUNCE_BAND = 0.25;
/**
 * A 'spar' ram needs nobody within this (m), plus its and the player's radii, of the player's carry (carryClear): in
 * 1019 sampled rams the flying player strayed at most 1.3 m off the carry's line.
 */
const SPAR_CARRY_CLEAR = 2;
/**
 * A 'spar' dummy only rams a player standing still: on the ground, slower than SPAR_STILL_SPEED (m/s), for
 * SPAR_STILL_TIME (s). A player on the move or hopping could be met in the air or off-centre, and carried
 * further than any model of the ram can promise.
 */
const SPAR_STILL_SPEED = 1;
const SPAR_STILL_TIME = 0.5;
/** Where a 'spar' dummy lines up for its ram: this far behind the player on the lane (m). */
const SPAR_SETUP = 9;
/**
 * No 'spar' walk steers toward a player closer than this (m; keepClear), nor heads straight past one standing within
 * this of its way (walkTo): walking into a bot shoves it.
 */
const SPAR_CLEAR = 4.5;
/** Within this angle (rad) of the setup side, seen from the player, a 'spar' dummy heads straight to its setup point. */
const SPAR_LINEUP_ARC = 0.6;
const DOWN = new Vector3(0, -1, 0);
const ZERO = new Vector3();
/** The sixteen flat directions a 'spar' dummy weighs as lanes. */
const LANES = Array.from({ length: 16 }, (_, k) => new Vector3(Math.sin((k * Math.PI) / 8), 0, Math.cos((k * Math.PI) / 8)));

/** Flat (x-z) distance from `p` to the segment from `a` to `b`. */
function flatToSegment(p: Vector3, a: Vector3, b: Vector3): number {
  const ex = b.x - a.x;
  const ez = b.z - a.z;
  const l2 = ex * ex + ez * ez;
  const s = l2 > 1e-12 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / l2)) : 0;
  return Math.hypot(p.x - a.x - ex * s, p.z - a.z - ez * s);
}

/** Which side of the flat line from `o` through `p` the point `q` is on (the sign; 0 on it). */
function turn(o: Vector3, p: Vector3, q: Vector3): number {
  return (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
}

/**
 * Flat (x-z) distance between the segments a–b and c–d: 0 where they cross, else the least distance from an end of
 * one to the other.
 */
function flatGap(a: Vector3, b: Vector3, c: Vector3, d: Vector3): number {
  if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return 0;
  return Math.min(flatToSegment(a, c, d), flatToSegment(b, c, d), flatToSegment(c, a, b), flatToSegment(d, a, b));
}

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
  /** Per-dummy: whether it has been airborne over nothing since it last stood on the ground (recover). */
  private recovering: boolean[] = [];
  /**
   * Per-dummy, until it lands: the side of the player recover makes for, as seen from the dummy (1 left, -1 right;
   * doubled once it has switched sides; 0 before it has chosen).
   */
  private landSide: number[] = [];
  /** Per-dummy tick of its last 'spar' boost-ram, which it drives through for a second. */
  private rammedAt: number[] = [];
  /** Per-dummy flat direction it means to ram the player along this turn (pickLane), and whether it found one. */
  private lane: Vector3[] = [];
  private laneOk: boolean[] = [];
  /** Per-dummy turn (tick / turn length) its lane was picked for. */
  private laneTurn: number[] = [];
  /** Tick since which the player has stood still (SPAR_STILL_SPEED), or -1 while it is moving. */
  private stillSince = -1;
  /** The 'spar' dummy whose boost-ram on the player is playing out (beforeStep), or -1. */
  private rammer = -1;
  private outcome = blankOutcome();
  /** 'spar' dummies ram back until this tick: set whenever the player boost-rams one of them. */
  private provokedUntil = -Infinity;
  private respawnAt = new Map<number, number>();
  private spawnOf = new Map<number, number>();
  private tmp = new Vector3();
  private probe = new Vector3();
  private carryDir = new Vector3();
  private side = new Vector3();
  /** recover's landing point beside the player. */
  private aim = new Vector3();
  /** safeRam's and carryClear's scratch: the far end of a way, and where a bystander comes to rest (restOf). */
  private end = new Vector3();
  private rest = new Vector3();
  private hit: CastHit = { t: 0, collider: -1 };
  /** pickLane's scratch: each lane's score. */
  private laneScore = new Float64Array(LANES.length);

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
    this.rammer = -1;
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
    this.recovering[b.id] = false;
    this.landSide[b.id] = 0;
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
    this.rammer = -1;
    this.rammedAt.fill(-Infinity);
    this.recovering.fill(false);
    this.landSide.fill(0);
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
    // A 'spar' ram plays out from the boost until the player is no longer launched: a second at least, so a ram
    // still on its way (or one that missed) counts too.
    if (this.rammer >= 0 && (!p || p.out || (this.world.tick - this.rammedAt[this.rammer] >= TICK_RATE && !p.launched))) this.rammer = -1;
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
        // Jet while under 5 m over home for 3.5 s of every 6 s (it coasts on up to 8–10 m), landing in between
        // and when hot to cool off: an aerial target that stays put.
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
        // the player with deck, and nobody else, along the whole carry (pickLane) and lines up SPAR_SETUP metres
        // behind the player on it (lineUp: round the player, never through them); from the 1 s mark it
        // boost-rams once (no stick, so the boost goes along the aim, straight at the player), then for a second
        // drives after the player while the ram carries it. Sparring etiquette: it only rams a player standing
        // still on the deck (SPAR_STILL_TIME), with deck under its own way in and along the player's whole carry,
        // nobody else in the way of either and nobody else in the air or thrown (safeRam), so a turn may pass
        // without a ram. While a ram plays out the other dummies hold still (recover aside), so nobody walks into the
        // carry safeRam cleared. No walk steers into the player (keepClear) or heads home straight through them
        // (walkTo), and a dummy flying home from off the deck steers for a point beside the player when the player is
        // near its way and that point, on the side it keeps, is over the deck (recover).
        if (this.rammer >= 0 && this.rammer !== id) break;
        const turnLen = TICK_RATE * 3;
        const active = w.tick < this.provokedUntil && Math.floor(w.tick / turnLen) % Math.max(1, w.bots.length - 1) === id - 1;
        const phase = w.tick % turnLen;
        const lane = this.lane[id];
        // Picked as the turn starts (or once the last ram has played out), or as the player provokes the dummies
        // mid-turn.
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
          this.rammer = id;
          break;
        }
        if (!me.grounded) break;
        const driving = w.tick - this.rammedAt[id] < TICK_RATE;
        if (active && this.laneOk[id] && !driving) {
          this.lineUp(me, player, lane, it);
          break;
        }
        if (!active && !driving && this.leashed(me, home, 18)) {
          this.walkTo(me, player, home, 0.6, it);
          break;
        }
        // Driving through: after the player while the ram carries it (not back at it after a miss). Else the spacing.
        const way = driving ? (player.launched ? 1 : 0) : dist > 14 ? 1 : dist < 8 ? -1 : 0;
        it.move.set((toP.x / flat) * way, 0, (toP.z / flat) * way).multiplyScalar(driving ? 1 : 0.6);
        this.keepClear(me, player, it);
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
   * that side (seen from the player) it heads straight for the setup point; elsewhere it circles the player
   * (circle) instead of cutting across: walking into a bot shoves it, and a shove toward the rim is a ring-out
   * with no hit. keepClear has the last word.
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
    } else this.circle(me, rx, rz, rd, off, 0.8, it);
    this.keepClear(me, player, it);
  }

  /**
   * Stick for a 'spar' dummy walking to `to` (at most `max`): straight there, unless the player stands short of
   * `to` within SPAR_CLEAR of that line; then round the player (circle) until the line is clear. keepClear has the
   * last word.
   */
  private walkTo(me: Bot, player: Bot, to: Vector3, max: number, it: BotIntent): void {
    const rd = Math.hypot(me.pos.x - player.pos.x, me.pos.z - player.pos.z) || 1e-6;
    const rx = (me.pos.x - player.pos.x) / rd;
    const rz = (me.pos.z - player.pos.z) / rd;
    const gx = to.x - me.pos.x;
    const gz = to.z - me.pos.z;
    const gl = Math.hypot(gx, gz) || 1e-6;
    // How far along the line to `to` the player stands, and how far off it.
    const along = (-(rx * gx + rz * gz) * rd) / gl;
    const across = (Math.abs(rx * gz - rz * gx) * rd) / gl;
    if (along > 0 && along < gl && across < SPAR_CLEAR) {
      // Signed angle from the player's side that faces `to`, round to the dummy.
      const vx = to.x - player.pos.x;
      const vz = to.z - player.pos.z;
      this.circle(me, rx, rz, rd, Math.atan2(vx * rz - vz * rx, vx * rx + vz * rz), max, it);
    } else this.steerTo(me, it, to, max);
    this.keepClear(me, player, it);
  }

  /**
   * Stick (`max`) round the player at about SPAR_SETUP, easing in or out to it, the short way to the side it makes
   * for (shrinking `off`, the signed angle from that side), or the other way where that runs off the deck.
   * (rx, rz) is the flat unit direction from the player to `me`, and rd the flat distance.
   */
  private circle(me: Bot, rx: number, rz: number, rd: number, off: number, max: number, it: BotIntent): void {
    const out = Math.max(-1, Math.min(1, (SPAR_SETUP - rd) / 3));
    for (const s of off > 0 ? [1, -1] : [-1, 1]) {
      it.move.set(s * rz + rx * out, 0, -s * rx + rz * out).normalize().multiplyScalar(max);
      if (this.groundAhead(me, it.move, 3)) break;
    }
  }

  /**
   * The last word on every 'spar' walk: it never steers toward a player closer than SPAR_CLEAR (that part of the
   * stick is dropped), and it stops where the deck runs out.
   */
  private keepClear(me: Bot, player: Bot, it: BotIntent): void {
    this.awayFrom(me, player, it);
    if (!this.groundAhead(me, it.move, 3)) it.move.set(0, 0, 0);
  }

  /** Drops the part of the stick toward `player` while it is closer than SPAR_CLEAR (flat). */
  private awayFrom(me: Bot, player: Bot, it: BotIntent): void {
    const rd = Math.hypot(me.pos.x - player.pos.x, me.pos.z - player.pos.z) || 1e-6;
    const rx = (me.pos.x - player.pos.x) / rd;
    const rz = (me.pos.z - player.pos.z) / rd;
    const into = -(it.move.x * rx + it.move.z * rz);
    if (rd < SPAR_CLEAR && into > 0) it.move.addScaledVector(this.side.set(rx, 0, rz), into);
  }

  /**
   * Sparring etiquette: whether `me` boost-ramming `target` along `toward` now would leave it on the deck, with
   * SPAR_CARRY_MARGIN on its modelled carry, and meet nobody else on the way. Nobody else may be in the air, thrown
   * or in hit-stun (it could come down, or slide, into the way while the ram plays out); the others, on the ground,
   * let go of the stick while it does (driveDummy, from the next tick at the latest), so each is judged by its slide
   * to rest (restOf). None may come within 1 m (plus both radii, flat) of the way from `me` to `target` (a boost
   * through another bot rams that one instead, and throws it about), nor near the carry (carryClear: the flying
   * player would hit it and be thrown further than modelled). `me`'s own way in must be over the deck too
   * (deckAlong, on its centre line): a boost across the void flies it off the deck, and it can come down on the
   * player.
   */
  private safeRam(me: Bot, target: Bot, toward: Vector3): boolean {
    this.end.set(me.pos.x + toward.x, me.pos.y, me.pos.z + toward.z);
    for (const b of this.world.bots) {
      if (b === me || b === target || b.out) continue;
      if (!b.grounded || b.launched || b.hitstun > 0) return false;
      if (flatGap(me.pos, this.end, b.pos, this.restOf(b)) < profileOf(me).radius + profileOf(b).radius + 1) return false;
    }
    const reach = this.ramCarry(me, target, toward, this.carryDir) * SPAR_CARRY_MARGIN + SPAR_CARRY_EXTRA;
    return (
      this.carryClear(me, target, this.carryDir, reach) &&
      this.deckAlong(me, toward, Math.hypot(toward.x, toward.z)) &&
      this.deckAlong(target, this.carryDir, reach, profileOf(target).radius)
    );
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
   * Measured on a level floor in 80,000 rams (every pair of presets, from 4–14 m, the target standing at Instability
   * 0–100 %), it was never 0.08 % short of the real carry. It was at most 6 % over it for rams from up to 10 m on a
   * target at Instability 0 or 33 %; at other Instability up to 33 % over, where the boost has slowed before it hits
   * or a landing just under the bounce speed counts as a bounce (SPAR_BOUNCE_BAND), and up to 208 % over for rams
   * from further out.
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
   * none will do. A lane will do when nobody else is on the way (carryClear), the deck runs on past the target for
   * `reach` metres (deckAlong) and its setup point (SPAR_SETUP behind the target) is over the deck; of those, the one
   * `me` is already nearest to lining up on.
   */
  private pickLane(me: Bot, target: Bot, reach: number, out: Vector3): boolean {
    const rd = Math.hypot(me.pos.x - target.pos.x, me.pos.z - target.pos.z) || 1;
    const score = this.laneScore;
    // How nearly the dummy is on each lane's setup side (-dir) already: the cosine of the angle between.
    for (let k = 0; k < LANES.length; k++) score[k] = -((me.pos.x - target.pos.x) * LANES[k].x + (me.pos.z - target.pos.z) * LANES[k].z) / rd;
    // Best first (the lower index on a tie): the first lane that will do is the one.
    for (let n = 0; n < LANES.length; n++) {
      let k = 0;
      for (let j = 1; j < LANES.length; j++) if (score[j] > score[k]) k = j;
      const dir = LANES[k];
      score[k] = -Infinity;
      if (!this.carryClear(me, target, dir, reach) || !this.groundAhead(target, this.side.copy(dir).negate(), SPAR_SETUP) || !this.deckAlong(target, dir, reach, profileOf(target).radius)) continue;
      out.copy(dir);
      return true;
    }
    return false;
  }

  /**
   * Whether no bot but `me` and `target` comes within SPAR_CARRY_CLEAR (plus its and `target`'s radii, flat) of
   * `target`'s carry, the strip from it out to `reach` metres along flat direction `dir`, on its slide to rest
   * (restOf).
   */
  private carryClear(me: Bot, target: Bot, dir: Vector3, reach: number): boolean {
    const len = Math.hypot(dir.x, dir.z) || 1;
    this.end.set(target.pos.x + (dir.x / len) * reach, target.pos.y, target.pos.z + (dir.z / len) * reach);
    for (const b of this.world.bots) {
      if (b === me || b === target || b.out) continue;
      if (flatGap(target.pos, this.end, b.pos, this.restOf(b)) < profileOf(target).radius + profileOf(b).radius + SPAR_CARRY_CLEAR) return false;
    }
    return true;
  }

  /**
   * Where `b` slides to (flat; a scratch vector) if it lets go of the stick now, on the ground out of hit-stun:
   * friction (groundFriction) stops a bot at run speed or under within speed / groundFriction metres, and one over
   * run speed skids (groundSkid) down to it first.
   */
  private restOf(b: Bot): Vector3 {
    const m = this.world.tuning.movement;
    const run = profileOf(b).maxGroundSpeed;
    const v = Math.hypot(b.vel.x, b.vel.z);
    const d = v > run ? (v - run) / m.groundSkid + run / m.groundFriction : v / m.groundFriction;
    const k = v > 1e-9 ? d / v : 0;
    return this.rest.set(b.pos.x + b.vel.x * k, b.pos.y, b.pos.z + b.vel.z * k);
  }

  /** Whether there is floor within 4 m below the point `dist` metres from `me` along flat direction `dir`. */
  private groundAhead(me: Bot, dir: Vector3, dist: number): boolean {
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-6) return false;
    return this.floorAt(me.pos.x + (dir.x / len) * dist, me.pos.y, me.pos.z + (dir.z / len) * dist);
  }

  /** Whether there is floor within 4 m below (x, y, z). */
  private floorAt(x: number, y: number, z: number): boolean {
    this.probe.set(x, y + 1, z);
    return castRay(this.world.arena, this.probe, DOWN, 5, this.world.broken, this.hit);
  }

  /** floorAt the point `d` metres from `p` along flat unit direction (ux, uz) and `left` metres to its left. */
  private floorAlong(p: Vector3, ux: number, uz: number, d: number, left: number): boolean {
    return this.floorAt(p.x + ux * d + uz * left, p.y, p.z + uz * d - ux * left);
  }

  /**
   * Whether there is floor under `bot` all the way out to `dist` metres along flat direction `dir`, every
   * SPAR_PROBE_STEP metres: under the centre line and, if `side` > 0, under lines `side` metres to each side of it.
   * A corner of the Toybox's void (150°) that reaches the centre line cuts at least 2·cot 15° (7.46) times `side`
   * of the nearer side line: with `side` a bot's radius (0.864 m or more for any legal loadout), at least 6.45 m, so
   * no corner slips between the probes. On the centre line alone, the tip of one can.
   */
  private deckAlong(bot: Bot, dir: Vector3, dist: number, side = 0): boolean {
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-6) return false;
    const ux = dir.x / len;
    const uz = dir.z / len;
    const p = bot.pos;
    // The probes are k steps out for every k with k steps short of `dist`, and `dist` itself (k = last).
    const last = Math.ceil(dist / SPAR_PROBE_STEP);
    // The far end and every fourth centre probe first: most lanes that fail, fail there, for a few probes. Then the
    // rest, probing no point twice.
    if (!this.floorAlong(p, ux, uz, dist, 0)) return false;
    for (let k = 4; k < last; k += 4) if (!this.floorAlong(p, ux, uz, k * SPAR_PROBE_STEP, 0)) return false;
    for (let k = 1; k <= last; k++) {
      const d = k < last ? k * SPAR_PROBE_STEP : dist;
      if (k % 4 !== 0 && k < last && !this.floorAlong(p, ux, uz, d, 0)) return false;
      if (side > 0 && (!this.floorAlong(p, ux, uz, d, side) || !this.floorAlong(p, ux, uz, d, -side))) return false;
    }
    return true;
  }

  /**
   * Airborne over nothing (knocked off the deck), and from then until it lands: fly home on the thrusters while they
   * are online, jetting up only while over nothing. While the player is within SPAR_CLEAR (plus both radii, flat)
   * of the way home, it flies instead for the point that far to one side of the player, square to the line from
   * `me`: first on the side of that line home is on, kept until it lands (landSide). It switches once to the other
   * side, when the point on its side is over nothing and the other is over the deck; while the point on its side is
   * over nothing, it flies home. It never steers toward a player closer than SPAR_CLEAR.
   */
  private recover(me: Bot, it: BotIntent, home: Vector3): void {
    if (me.grounded) {
      this.recovering[me.id] = false;
      this.landSide[me.id] = 0;
    }
    if (me.grounded || me.overheat > 0) return;
    this.probe.copy(me.pos);
    const deck = castRay(this.world.arena, this.probe, DOWN, 60, this.world.broken, this.hit) && me.pos.y > home.y - 3;
    if (!deck) this.recovering[me.id] = true;
    else if (!this.recovering[me.id]) return;
    it.boost = false;
    it.jet = !deck && me.pos.y < home.y + 3;
    const p = this.world.bots[this.playerId];
    if (!p || p === me || p.out) {
      this.steerHome(me, it, home, 1);
      return;
    }
    const gx = home.x - me.pos.x;
    const gz = home.z - me.pos.z;
    const gl = Math.hypot(gx, gz) || 1e-6;
    const px = p.pos.x - me.pos.x;
    const pz = p.pos.z - me.pos.z;
    const s = Math.max(0, Math.min(gl, (px * gx + pz * gz) / gl));
    const clear = SPAR_CLEAR + profileOf(me).radius + profileOf(p).radius;
    let to = home;
    if (Math.hypot(px - (gx / gl) * s, pz - (gz / gl) * s) < clear) {
      // The landing point: `clear` from the player to its left, (lx, lz), or right as seen from `me` (k > 0: left),
      // recomputed each tick. The side is kept from tick to tick (landSide): chosen afresh, it would flip each time
      // the dummy crossed the line from home to a player past home.
      const pl = Math.hypot(px, pz) || 1e-6;
      const lx = (pz / pl) * clear;
      const lz = (-px / pl) * clear;
      let side = this.landSide[me.id] || (px * gz - pz * gx < 0 ? 1 : -1);
      let k = Math.sign(side);
      let over = this.floorAt(p.pos.x + lx * k, p.pos.y, p.pos.z + lz * k);
      if (!over && Math.abs(side) === 1 && this.floorAt(p.pos.x - lx * k, p.pos.y, p.pos.z - lz * k)) {
        k = -k;
        side = 2 * k;
        over = true;
      }
      this.landSide[me.id] = side;
      if (over) to = this.aim.set(p.pos.x + lx * k, p.pos.y, p.pos.z + lz * k);
    }
    this.steerTo(me, it, to, 1);
    this.awayFrom(me, p, it);
  }
}

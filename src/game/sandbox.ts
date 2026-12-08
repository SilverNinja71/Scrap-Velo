import { Vector3 } from 'three';
import { createArenaDef, type ArenaId } from '../arenas';
import { cloneLoadout, type Loadout } from '../data/loadout';
import { DEFAULT_PRESET, presetById, type PaintScheme } from '../data/presets';
import { castRay, type CastHit } from '../sim/arena';
import { profileOf, type Bot } from '../sim/bot';
import { blankOutcome, computeRam } from '../sim/combat';
import { mph, NO_BOT, TICK_RATE } from '../sim/constants';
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
/** Spacing of the deck probes along a 'spar' ram's carry (m). */
const SPAR_PROBE_STEP = 8;
/** Where a 'spar' dummy lines up for its ram: this far behind the player on the lane (m). */
const SPAR_SETUP = 9;
const DOWN = new Vector3(0, -1, 0);
/** The eight flat directions a 'spar' dummy weighs as lanes. */
const LANES = Array.from({ length: 8 }, (_, k) => new Vector3(Math.sin((k * Math.PI) / 4), 0, Math.cos((k * Math.PI) / 4)));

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
  /** Per-dummy flat direction it means to ram the player along this turn (the most deck past the player). */
  private lane: Vector3[] = [];
  private outcome = blankOutcome();
  /** 'spar' dummies ram back until this tick: set whenever the player boost-rams one of them. */
  private provokedUntil = -Infinity;
  private respawnAt = new Map<number, number>();
  private spawnOf = new Map<number, number>();
  private tmp = new Vector3();
  private probe = new Vector3();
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
    this.rammedAt.fill(-Infinity);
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
        // seconds, take turns ramming back, one ram per 3 s turn. At the start of its turn a dummy picks the
        // lane past the player with the most deck, lines up SPAR_SETUP metres behind the player on it, and
        // from the 1 s mark boost-rams once (no stick, so the boost goes along the aim, straight at the
        // player), then drives through for a second. Sparring etiquette: no ram unless there is deck under the
        // player's whole carry (ramCarry: the flight plus the skid), so a turn may pass without a ram.
        const turnLen = TICK_RATE * 3;
        const active = w.tick < this.provokedUntil && Math.floor(w.tick / turnLen) % Math.max(1, w.bots.length - 1) === id - 1;
        const phase = w.tick % turnLen;
        const lane = this.lane[id];
        if (active && phase === 0) this.bestLane(player, this.ramCarry(me, player), lane);
        const lined = (toP.x * lane.x + toP.z * lane.z) / flat > 0.9;
        if (active && phase >= TICK_RATE && phase < 2 * TICK_RATE && w.tick - this.rammedAt[id] >= turnLen && dist > 4 && dist < 14 && lined && canBoost && this.landsOnDeck(player, toP, this.ramCarry(me, player))) {
          it.boost = true;
          this.rammedAt[id] = w.tick;
          break;
        }
        if (!me.grounded) break;
        const driving = w.tick - this.rammedAt[id] < TICK_RATE;
        if (active && !driving) {
          // Line up behind the player on the lane.
          this.probe.copy(player.pos).addScaledVector(lane, -SPAR_SETUP);
          this.steerTo(me, it, this.probe, 0.8);
          if (!this.groundAhead(me, it.move, 3)) it.move.set(0, 0, 0);
          break;
        }
        const way = driving ? 1 : dist > 14 ? 1 : dist < 8 ? -1 : 0;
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

  /** Stick toward `to`, damped by the current velocity so it settles there instead of orbiting. */
  private steerTo(me: Bot, it: BotIntent, to: Vector3, max: number): void {
    const x = (to.x - me.pos.x) * 0.35 - me.vel.x * 0.3;
    const z = (to.z - me.pos.z) * 0.35 - me.vel.z * 0.3;
    const len = Math.hypot(x, z);
    it.move.set(x, 0, z).multiplyScalar(len > max ? max / len : 1);
  }

  /**
   * Rough flat distance (m) `me`'s full boost-ram throws `target`, from the knockback it would deal now: the
   * flight of the launch (lifted by launchLift, no drag) plus the skid down to the target's run speed after
   * it lands. Measured carries are 5–10 % shorter, so the deck check errs on the safe side.
   */
  private ramCarry(me: Bot, target: Bot): number {
    const t = this.world.tuning;
    const own = t.movement.boostSpeed * profileOf(me).boostMult + mph(t.combat.ramBoostBonusMph);
    const kb = computeRam(t, me, target, own, 0, this.outcome).knockback;
    const lift = t.combat.launchLift;
    const vx = kb / Math.hypot(1, lift);
    const vy = vx * lift;
    const flight = ((2 * vy) / t.movement.gravity) * vx;
    const skid = Math.max(0, vx - profileOf(target).maxGroundSpeed) / t.movement.groundSkid;
    return flight + skid;
  }

  /** Writes to `out` the one of LANES along which `target` has deck the furthest, up to `reach` metres. */
  private bestLane(target: Bot, reach: number, out: Vector3): void {
    let best = -1;
    for (const dir of LANES) {
      let d = 0;
      while (d < reach && this.groundAhead(target, dir, Math.min(reach, d + SPAR_PROBE_STEP))) d += SPAR_PROBE_STEP;
      if (d > best) {
        best = d;
        out.copy(dir);
      }
    }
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

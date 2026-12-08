import { Vector3 } from 'three';
import { createArenaDef, type ArenaId } from '../arenas';
import { cloneLoadout, type Loadout } from '../data/loadout';
import { DEFAULT_PRESET, presetById, type PaintScheme } from '../data/presets';
import { castRay, type CastHit } from '../sim/arena';
import type { Bot } from '../sim/bot';
import { NO_BOT, TICK_RATE } from '../sim/constants';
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
/** How far past the player a 'spar' ram checks for deck: a full-speed ram carries a fresh bot ~30 m. */
const SPAR_LANDING = [8, 16, 24, 32];
const DOWN = new Vector3(0, -1, 0);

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
    this.spawnOf.set(b.id, spawn);
    this.intents.push(neutralIntent());
  }

  /** The build bot `id` runs (its paint is what BotViews draws). */
  buildOf(id: number): Build {
    return this.builds[id] ?? toBuild(DEFAULT_PRESET.id);
  }

  paintOf(id: number): PaintScheme {
    return this.buildOf(id).paint;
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

  resetAll(): void {
    for (const b of this.world.bots) this.world.respawnBot(b.id, this.spawnOf.get(b.id));
    this.world.broken.fill(false);
    this.respawnAt.clear();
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
        // seconds, take turns ramming back, one ram every 3 s: in its turn a dummy closes to ramming range,
        // boost-rams once at the 1 s mark (no stick, so the boost goes along the aim, straight at the player)
        // and drives through for a second. Sparring etiquette: no ram that would knock the player off the
        // deck (no floor somewhere along the ~30 m past them).
        const turnLen = TICK_RATE * 3;
        const active = w.tick < this.provokedUntil && Math.floor(w.tick / turnLen) % Math.max(1, w.bots.length - 1) === id - 1;
        const phase = w.tick % turnLen;
        if (active && phase === TICK_RATE && dist > 4 && dist < 14 && canBoost && this.landsOnDeck(player, toP)) {
          it.boost = true;
          this.rammedAt[id] = w.tick;
          break;
        }
        if (!me.grounded) break;
        const driving = w.tick - this.rammedAt[id] < TICK_RATE;
        const way = driving ? 1 : active ? (phase < TICK_RATE && dist > 9 ? 1 : 0) : dist > 14 ? 1 : dist < 8 ? -1 : 0;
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
    const x = (home.x - me.pos.x) * 0.35 - me.vel.x * 0.3;
    const z = (home.z - me.pos.z) * 0.35 - me.vel.z * 0.3;
    const len = Math.hypot(x, z);
    it.move.set(x, 0, z).multiplyScalar(len > max ? max / len : 1);
  }

  /** Whether there is floor within 4 m below the point `dist` metres from `me` along flat direction `dir`. */
  private groundAhead(me: Bot, dir: Vector3, dist: number): boolean {
    const len = Math.hypot(dir.x, dir.z);
    if (len < 1e-6) return false;
    this.probe.set(me.pos.x + (dir.x / len) * dist, me.pos.y + 1, me.pos.z + (dir.z / len) * dist);
    return castRay(this.world.arena, this.probe, DOWN, 5, this.world.broken, this.hit);
  }

  /** Whether `target` knocked along flat direction `dir` lands on floor all the way out to a full ram's carry. */
  private landsOnDeck(target: Bot, dir: Vector3): boolean {
    for (const d of SPAR_LANDING) if (!this.groundAhead(target, dir, d)) return false;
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

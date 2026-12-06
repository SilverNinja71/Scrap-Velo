import { Vector3 } from 'three';
import { createArenaDef, type ArenaId } from '../arenas';
import type { ArchetypeId } from '../sim/archetypes';
import { NO_BOT, TICK_RATE } from '../sim/constants';
import { neutralIntent, type BotIntent } from '../sim/intent';
import { World } from '../sim/world';

/**
 * Section 1 test harness: one player bot and scripted sparring dummies in the
 * greybox scrapyard. Dummies are deliberately simple; the real utility AI is
 * Section 2.2 and drives bots through the same BotIntent interface.
 */
export type DummyBehavior = 'idle' | 'hop' | 'parry' | 'spar';

export const DUMMY_BEHAVIORS: DummyBehavior[] = ['idle', 'hop', 'parry', 'spar'];

export class Sandbox {
  world: World;
  arenaId: ArenaId;
  readonly playerId = 0;
  readonly intents: BotIntent[] = [];
  behavior: DummyBehavior = 'spar';
  respawnDelay = 1.5;
  private respawnAt = new Map<number, number>();
  private spawnOf = new Map<number, number>();
  private tmp = new Vector3();

  constructor(
    player: ArchetypeId = 'strider',
    dummies: ArchetypeId[] = ['valkyrie', 'anvil', 'strider'],
    arenaId: ArenaId = 'scrapyard-greybox',
  ) {
    this.arenaId = arenaId;
    this.world = new World(createArenaDef(arenaId));
    this.populate(player, dummies);
  }

  private populate(player: ArchetypeId, dummies: ArchetypeId[]): void {
    this.intents.length = 0;
    this.respawnAt.clear();
    this.spawnOf.clear();
    const nSpawns = this.world.arena.spawns.length;
    this.add(player, 0);
    dummies.forEach((a, i) => this.add(a, Math.min(nSpawns - 1, (2 + i * 2) % nSpawns)));
    this.world.onType('ringOut', (e) => this.respawnAt.set(e.bot, this.world.tick + Math.round(this.respawnDelay * TICK_RATE)));
  }

  /** Switches arena while keeping the live Tuning object and current bot archetypes intact. */
  setArena(arenaId: ArenaId): World {
    const player = this.world.bots[this.playerId]?.archetype ?? 'strider';
    const dummies = this.world.bots.slice(1).map((b) => b.archetype);
    const tuning = this.world.tuning;
    this.arenaId = arenaId;
    this.world = new World(createArenaDef(arenaId), tuning);
    this.populate(player, dummies);
    return this.world;
  }

  private add(arch: ArchetypeId, spawn: number): void {
    const b = this.world.addBot(arch, spawn);
    this.spawnOf.set(b.id, spawn);
    this.intents.push(neutralIntent());
  }

  setPlayerArchetype(a: ArchetypeId): void {
    this.world.setArchetype(this.playerId, a);
    this.world.respawnBot(this.playerId, this.spawnOf.get(this.playerId));
    this.respawnAt.delete(this.playerId);
  }

  setDummyArchetype(index: number, a: ArchetypeId): void {
    const id = index + 1;
    if (!this.world.bots[id]) return;
    this.world.setArchetype(id, a);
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
      // Only if still out: a chassis switch, a reset or a mode may already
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
    it.jet = it.dash = it.grapple = it.mace = it.defense = it.dodge = false;
    it.reel = 0;
    it.lockTarget = NO_BOT;
    if (me.out) return;
    const toP = this.tmp.subVectors(player.pos, me.pos);
    const dist = toP.length();
    it.aim.copy(toP).normalize();
    const t = w.tick + id * 97;

    switch (this.behavior) {
      case 'idle':
        break;
      case 'hop':
        it.jet = t % 300 < 6;
        it.move.set(Math.sin(t / 200), 0, Math.cos(t / 260)).multiplyScalar(0.5);
        break;
      case 'parry': {
        // -(me.vel - player.vel)·aim, without a temporary vector (same arithmetic).
        const a = it.aim;
        const closing = -((me.vel.x - player.vel.x) * a.x + (me.vel.y - player.vel.y) * a.y + (me.vel.z - player.vel.z) * a.z);
        it.defense = !player.out && dist < 9 && closing < -8;
        break;
      }
      case 'spar': {
        if (player.out) break;
        // Stay on the barge ring: drift toward the player only while grounded.
        if (me.grounded && dist > 4 && dist < 40) it.move.set(toP.x, 0, toP.z).normalize().multiplyScalar(0.6);
        it.mace = dist < 4.5 && t % 50 < 3;
        it.defense = dist < 8 && player.mace.phase === 'swing' && t % 3 === 0;
        // Every ~7 s from mid range: tether onto the player and reel in (try EMP!).
        const cycle = t % (TICK_RATE * 7);
        if (dist > 10 && dist < 35 && cycle < TICK_RATE * 1.2) {
          it.grapple = true;
          it.reel = cycle > 20 ? 1 : 0;
        }
        // Recover if knocked off the ring.
        if (!me.grounded && me.pos.y < -3 && me.overheat <= 0) {
          it.jet = t % 30 < 15;
          this.tmp.set(-me.pos.x, 0, -me.pos.z).normalize();
          const r = Math.hypot(me.pos.x, me.pos.z);
          it.move.copy(this.tmp).multiplyScalar(r > 30 ? 1 : -1);
        }
        break;
      }
    }
  }
}

import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ARENAS, createArenaDef } from '../src/arenas';
import { thrusterToybox } from '../src/arenas/thrusterToybox';
import { castRay, type ArenaDef } from '../src/sim/arena';
import { DEFAULT_PRESET, presetById } from '../src/data/presets';
import { DUMMY_BEHAVIORS, Sandbox } from '../src/game/sandbox';
import { profileOf, type Bot } from '../src/sim/bot';
import { TICK_RATE } from '../src/sim/constants';
import { neutralIntent, type BotIntent } from '../src/sim/intent';
import { defaultTuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { ofType, run } from './helpers';

function tick(sb: Sandbox, n: number): void {
  for (let i = 0; i < n; i++) {
    sb.beforeStep();
    sb.world.step(sb.intents);
  }
}

/** The 'spar' internals the staged tests set or call directly. */
interface SparInternals {
  provokedUntil: number;
  rammedAt: number[];
  rammer: number;
  safeRam(me: Bot, target: Bot, toward: Vector3): boolean;
  pickLane(me: Bot, target: Bot, reach: number, out: Vector3): boolean;
  ramCarry(me: Bot, target: Bot, toward?: Vector3, dir?: Vector3): number;
  carryClear(me: Bot, target: Bot, dir: Vector3, reach: number): boolean;
  deckAlong(bot: Bot, dir: Vector3, dist: number, side?: number): boolean;
  groundAhead(me: Bot, dir: Vector3, dist: number): boolean;
  keepClear(me: Bot, player: Bot, it: BotIntent): void;
}
const internals = (sb: Sandbox) => sb as unknown as SparInternals;

/** Puts bot `id` at (x, z), at rest, at its current height. */
function place(sb: Sandbox, id: number, x: number, z: number): void {
  const b = sb.world.bots[id];
  b.pos.set(x, b.pos.y, z);
  b.prevPos.copy(b.pos);
  b.vel.set(0, 0, 0);
}

/** Whether there is floor within 4 m below (x, y, z), as the sandbox's deck probes look for it. */
function floorUnder(w: World, x: number, y: number, z: number): boolean {
  return castRay(w.arena, new Vector3(x, y + 1, z), new Vector3(0, -1, 0), 5, w.broken, { t: 0, collider: -1 });
}

describe('Thruster Toybox (Phase 1 test arena)', () => {
  it('is the default arena: a clean deck with tiers and coolant, and no rails, anchors, forge vents or barriers', () => {
    expect(ARENAS[0].id).toBe('thruster-toybox');
    expect(new Sandbox().arenaId).toBe('thruster-toybox');
    const def = thrusterToybox();
    expect(def.rails).toHaveLength(0);
    expect(def.anchors).toHaveLength(0);
    expect(def.hazards.length).toBeGreaterThanOrEqual(2);
    expect(def.hazards.every((h) => h.kind === 'coolant')).toBe(true);
    expect(def.colliders.some((c) => c.breakable || c.tag === 'barrier')).toBe(false);
    expect(createArenaDef('thruster-toybox')).toEqual(def);
  });

  it('every spawn stands on the deck: a bot dropped there lands within half a second and stays put', () => {
    const def = thrusterToybox();
    def.spawns.forEach((spawn, i) => {
      const w = new World(def, defaultTuning());
      w.addBot({ name: DEFAULT_PRESET.name, loadout: DEFAULT_PRESET.loadout }, i);
      const bot = w.bots[0];
      run(w, TICK_RATE / 2);
      expect(bot.grounded, `spawn ${i}`).toBe(true);
      expect(Math.hypot(bot.pos.x - spawn.pos[0], bot.pos.z - spawn.pos[2]), `spawn ${i}`).toBeLessThan(0.1);
      expect(Math.abs(bot.pos.y - profileOf(bot).radius), `spawn ${i}`).toBeLessThan(0.2);
    });
  });

  it('the deck waterfall and the central shaft both vent a hot, stalled bot to 0 % heat', () => {
    const def = thrusterToybox();
    for (const h of def.hazards) {
      const w = new World(def, defaultTuning());
      w.addBot({ name: DEFAULT_PRESET.name, loadout: DEFAULT_PRESET.loadout }, 0);
      const bot = w.bots[0];
      const [x, y, z] = h.volume.center;
      bot.pos.set(x, y, z);
      bot.prevPos.copy(bot.pos);
      bot.heat = 100;
      bot.overheat = 1.5;
      const events = run(w, 1);
      expect(ofType(events, 'coolantVent'), h.tag).toHaveLength(1);
      expect(bot.heat, h.tag).toBe(0);
      expect(bot.overheat, h.tag).toBe(0);
    }
  });

  it('the dummies spawn in an arc in front of the player, facing it', () => {
    const sb = new Sandbox();
    const [player, ...dummies] = sb.world.bots;
    const fwd = new Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    for (const d of dummies) {
      const to = d.pos.clone().sub(player.pos).setY(0);
      expect(to.length()).toBeGreaterThan(10);
      expect(to.length()).toBeLessThan(20);
      expect(to.normalize().dot(fwd)).toBeGreaterThan(0.7);
      const back = new Vector3(-Math.sin(d.yaw), 0, -Math.cos(d.yaw));
      expect(back.dot(to)).toBeLessThan(-0.7);
    }
  });
});

describe('sparring dummies (game/sandbox.ts)', () => {
  it('no behaviour knocks anyone off the deck while the player stands still', () => {
    for (const behavior of DUMMY_BEHAVIORS) {
      const sb = new Sandbox();
      sb.behavior = behavior;
      let outs = 0;
      sb.world.onType('ringOut', () => outs++);
      tick(sb, TICK_RATE * 20);
      expect(outs, behavior).toBe(0);
      for (const b of sb.world.bots) expect(b.out, `${behavior} bot ${b.id}`).toBe(false);
    }
  });

  it("'spar' dummies hold back until the player rams one of them, then ram back", () => {
    const sb = new Sandbox();
    const w = sb.world;
    const player = w.bots[0];
    let rammedBack = 0;
    w.onType('hit', (e) => {
      if (e.target === 0) rammedBack++;
    });
    // Mid-deck, so a ram back lands the player on the deck.
    player.pos.set(32, player.pos.y, 0);
    player.prevPos.copy(player.pos);
    tick(sb, TICK_RATE * 8);
    expect(rammedBack).toBe(0);
    // Ram the nearest dummy.
    let near = 1;
    for (let d = 2; d < w.bots.length; d++) if (w.bots[d].pos.distanceTo(player.pos) < w.bots[near].pos.distanceTo(player.pos)) near = d;
    let provoked = false;
    w.onType('hit', (e) => {
      if (e.attacker === 0) provoked = true;
    });
    for (let i = 0; i < TICK_RATE && !provoked; i++) {
      sb.beforeStep();
      const it = sb.intents[0];
      it.boost = i === 0;
      it.aim.subVectors(w.bots[near].pos, player.pos).normalize();
      w.step(sb.intents);
    }
    expect(provoked).toBe(true);
    expect(sb.provoked).toBe(true);
    sb.intents[0].boost = false;
    tick(sb, TICK_RATE * 8);
    expect(rammedBack).toBeGreaterThan(0);
  });

  /**
   * The player (`build`) stands at (r, a) on the Toybox deck for `settle` ticks, then while the 'spar' dummies are
   * provoked for 8 s, then 3 s more for any knock-off to play out (`hop`: the player hops whenever it lands).
   * Counts ram hits on the player by dummy, whether it rang out, whether it ended off the deck, and the furthest it
   * was moved (flat) from where it stood with no hit on it in the last 4 s: a shove.
   */
  function spar(build: string, r: number, a: number, hop = false, settle = TICK_RATE) {
    const sb = new Sandbox(build);
    const w = sb.world;
    const player = w.bots[0];
    player.pos.set(r * Math.cos(a), player.pos.y, r * Math.sin(a));
    player.prevPos.copy(player.pos);
    const rams = [0, 0, 0, 0];
    let out = false;
    let lastHit = -Infinity;
    w.onType('hit', (e) => {
      if (e.target !== 0) return;
      rams[e.attacker]++;
      lastHit = w.tick;
    });
    w.onType('ringOut', (e) => {
      if (e.bot === 0) out = true;
    });
    tick(sb, settle);
    // As if the player had just boost-rammed a dummy: 8 s of ram-backs, every dummy taking turns.
    internals(sb).provokedUntil = w.tick + 8 * TICK_RATE;
    const stood = player.pos.clone();
    let shove = 0;
    for (let i = 0; i < 11 * TICK_RATE; i++) {
      sb.beforeStep();
      if (hop) sb.intents[0].jet = player.grounded && i % 50 === 0;
      w.step(sb.intents);
      if (w.tick - lastHit < 4 * TICK_RATE || !player.grounded) stood.copy(player.pos);
      else shove = Math.max(shove, Math.hypot(player.pos.x - stood.x, player.pos.z - stood.z));
    }
    const probe = new Vector3(player.pos.x, player.pos.y + 1, player.pos.z);
    const onDeck = castRay(w.arena, probe, new Vector3(0, -1, 0), 5, w.broken, { t: 0, collider: -1 });
    return { rams, out, onDeck, shove };
  }
  const DECK = [20, 28, 36, 44, 46].flatMap((r) => Array.from({ length: 12 }, (_, k) => [r, (k * Math.PI) / 6 + 0.13] as const));

  it("'spar' ram-backs never knock a player standing still off the deck, nor shove one without a hit", () => {
    // The default Strider, which a fresh dummy's ram from 4–10 m carries 22–23 m (the Anvil dummy's), about 40 m (the
    // Valkyrie's) or about 46 m (the Ripper's) on a level floor, and the Anvil, carried 13–30 m; at the rim too.
    for (const build of ['strider', 'anvil']) {
      const byDummy = [0, 0, 0, 0];
      for (const [r, a] of DECK) {
        const s = spar(build, r, a);
        const at = `${build} at r ${r}, a ${a.toFixed(2)}`;
        expect(s.out, `${at}: rung out`).toBe(false);
        expect(s.onDeck, `${at}: ended off the deck`).toBe(true);
        expect(s.shove, `${at}: shoved with no hit`).toBeLessThan(1);
        s.rams.forEach((n, d) => (byDummy[d] += n));
      }
      // Rams do happen: 14 on the Strider (4/5/5 by dummy), 21 on the Anvil (8/9/4).
      if (build === 'anvil') for (const d of [1, 2, 3]) expect(byDummy[d], `dummy ${d} rams an Anvil`).toBeGreaterThan(2);
      else expect(byDummy[1] + byDummy[2] + byDummy[3], 'rams on the Strider').toBeGreaterThan(10);
    }
  });

  it("near the void (r 17–19.5) too, provoked 2, 4.5 or 7 s after the player is put there, 'spar' dummies never knock it off the deck nor shove it without a hit", { timeout: 60_000 }, () => {
    // Later provocations come at other points of a turn, with the dummies elsewhere; the grid above waits 1 s.
    for (const build of ['strider', 'anvil']) {
      for (const settle of [2 * TICK_RATE, 4.5 * TICK_RATE, 7 * TICK_RATE]) {
        for (const r of [17, 17.5, 18, 18.5, 19, 19.5]) {
          for (let k = 0; k < 12; k++) {
            const a = (k * Math.PI) / 6 + 0.13;
            const s = spar(build, r, a, false, settle);
            const at = `${build} at r ${r}, a ${a.toFixed(2)}, provoked after ${settle} ticks`;
            expect(s.out, `${at}: rung out`).toBe(false);
            expect(s.onDeck, `${at}: ended off the deck`).toBe(true);
            expect(s.shove, `${at}: shoved with no hit`).toBeLessThan(1);
          }
        }
      }
    }
  });

  it("'spar' cases that once knocked a player standing still off the deck or shoved it with no hit", () => {
    const cases: [string, number, number, number, string][] = [
      ['anvil', 16.846, 4.496, TICK_RATE, 'a leashed dummy walked home through the player and pushed it into the void'],
      ['anvil', 17.5, (7 * Math.PI) / 12 + 0.05, TICK_RATE, 'its ram missed, then the leashed dummy walked home through the player'],
      ['anvil', 17.068, 1.8193, TICK_RATE, 'a leashed dummy walked home through the player'],
      ['anvil', 19, 1.414, 530, 'its ram missed, then the leashed dummy pushed the player into the void'],
      ['strider', 20, -1.334, 700, 'a leashed dummy shoved the player about 3 m with no ram at all'],
      ['anvil', 20, 0.04, 250, 'its lane grazed a corner of the void between two 2 m deck probes, where the player slid off'],
      ['anvil', 20, 0.04, 400, 'the same graze, later'],
      ['anvil', 18.434, 1.5048, 475, 'a boost whose way in crossed the void flew the dummy off the deck, and it came down on the player'],
    ];
    for (const [build, r, a, settle, what] of cases) {
      const s = spar(build, r, a, false, settle);
      const at = `${build} at r ${r}, a ${a.toFixed(4)}, provoked after ${settle} ticks (${what})`;
      expect(s.out, `${at}: rung out`).toBe(false);
      expect(s.onDeck, `${at}: ended off the deck`).toBe(true);
      expect(s.shove, `${at}: shoved with no hit`).toBeLessThan(1);
    }
  });

  it("safeRam and pickLane refuse a lane with another bot on the player's carry, and take it once that bot stands clear", () => {
    // A Strider mid-deck; the Anvil dummy (bot 2) 9 m behind it on the +z lane, its modelled carry 23 m along +z;
    // the Ripper dummy (bot 3) 8 m past the player on that lane, where the flying player would hit it.
    const sb = new Sandbox();
    sb.behavior = 'idle';
    const w = sb.world;
    const [player, , anvil] = w.bots;
    const p = { x: 26 * Math.cos(5.496), z: 26 * Math.sin(5.496) };
    place(sb, 0, p.x, p.z);
    place(sb, 2, p.x, p.z - 9);
    place(sb, 3, p.x, p.z + 8);
    tick(sb, TICK_RATE / 2);
    const s = internals(sb);
    const reach = s.ramCarry(anvil, player) * 1.05 + 2;
    const toward = () => new Vector3().subVectors(player.pos, anvil.pos);
    const lane = new Vector3();
    expect(s.safeRam(anvil, player, toward()), 'ram with the Ripper on the carry').toBe(false);
    expect(s.pickLane(anvil, player, reach, lane)).toBe(true);
    expect(lane.z, 'lane picked with the Ripper on the +z carry').toBeLessThan(0.99);
    // The Ripper 10 m to the side of the carry: the same lane and ram will do.
    place(sb, 3, p.x + 10, p.z + 8);
    tick(sb, TICK_RATE / 2);
    expect(s.safeRam(anvil, player, toward()), 'ram with the Ripper clear').toBe(true);
    expect(s.pickLane(anvil, player, reach, lane)).toBe(true);
    expect(lane.z, 'lane picked with the Ripper clear').toBeGreaterThan(0.99);
  });

  it('safeRam refuses a boost whose way in to the player crosses the void', () => {
    // The Anvil dummy (bot 2) and a Strider both 18 m out, 60° apart round the void: the straight way between them
    // passes 15.6 m from the centre, over the void (the deck starts 16 m out). The carry beyond the player runs
    // away from the void, over the deck, and nobody else is near it.
    const sb = new Sandbox();
    sb.behavior = 'idle';
    const w = sb.world;
    const [player, , anvil] = w.bots;
    place(sb, 0, 18 * Math.cos(Math.PI / 3), 18 * Math.sin(Math.PI / 3));
    place(sb, 2, 18, 0);
    tick(sb, TICK_RATE / 2);
    const s = internals(sb);
    const toward = new Vector3().subVectors(player.pos, anvil.pos);
    const dir = new Vector3();
    expect(s.safeRam(anvil, player, toward)).toBe(false);
    // Refused for its way in alone.
    const reach = s.ramCarry(anvil, player, toward, dir) * 1.05 + 2;
    expect(s.carryClear(anvil, player, dir, reach)).toBe(true);
    expect(s.deckAlong(player, dir, reach, profileOf(player).radius)).toBe(true);
    expect(s.deckAlong(anvil, toward, Math.hypot(toward.x, toward.z))).toBe(false);
  });

  it('the deck probes catch a lane that grazes a corner of the void between 2 m probes, clips its tip, or passes a flank over it', () => {
    // An Anvil at r 20, a 0.04, rammed by the Anvil dummy along (-0.61, 0.79): 16.55 m of deck needed. Probes every
    // 2 m along the centre line all find deck (the 12 m and 14 m ones just inside two plates), yet its centre line
    // crosses the void corner between 13 and 14 m, past the modelled rest point at 13.85 m.
    const sb = new Sandbox('anvil');
    sb.behavior = 'idle';
    const player = sb.world.bots[0];
    place(sb, 0, 20 * Math.cos(0.04), 20 * Math.sin(0.04));
    tick(sb, TICK_RATE / 2);
    const s = internals(sb);
    const dir = new Vector3(-0.61, 0, 0.79).normalize();
    for (const d of [2, 4, 6, 8, 10, 12, 14, 16, 16.55]) expect(s.groundAhead(player, dir, d), `centre probe at ${d} m`).toBe(true);
    expect(s.deckAlong(player, dir, 16.55, profileOf(player).radius)).toBe(false);
    // From (-10.836, -15.977) along (-0.4029, 0.9152), the centre line clips a corner's tip between 12.63 and 12.82 m:
    // the centre probes, 0.5 m apart, miss it; the side lines, at a bot's radius, do not.
    const tip = { pos: new Vector3(-10.836, 1.05, -15.977) } as Bot;
    const along = new Vector3(-0.4029, 0, 0.9152);
    expect(s.deckAlong(tip, along, 26.36), 'centre line alone').toBe(true);
    expect(s.deckAlong(tip, along, 26.36, 0.95), 'with side lines 0.95 m out').toBe(false);
    // From (-11.125, 14.737) along (0.9543, 0.2987) the centre line stays on the deck, but the line 0.95 m to its left
    // crosses a corner of the void from 6.40 to 7.27 m: between side probes 2 m apart, not between ones 0.5 m apart.
    const flank = { pos: new Vector3(-11.125, 1.05, 14.737) } as Bot;
    const ahead = new Vector3(0.9543, 0, 0.2987);
    const left = (d: number) => floorUnder(sb.world, flank.pos.x + ahead.x * d + ahead.z * 0.95, 0, flank.pos.z + ahead.z * d - ahead.x * 0.95);
    expect([6, 6.5, 7, 7.5, 8].map(left)).toEqual([true, false, false, true, true]);
    expect(s.deckAlong(flank, ahead, 38.67), 'centre line alone').toBe(true);
    expect(s.deckAlong(flank, ahead, 38.67, 0.95), 'with side lines 0.95 m out').toBe(false);
  });

  it("keepClear, the last word on every 'spar' walk, drops any stick toward a player closer than 4.5 m and stops a walk off the deck", () => {
    const sb = new Sandbox();
    sb.behavior = 'idle';
    const w = sb.world;
    const [player, dummy] = w.bots;
    const s = internals(sb);
    const it = neutralIntent();
    place(sb, 0, 32, 0);
    tick(sb, TICK_RATE / 4);
    for (const [gap, kept] of [[3, false], [4.4, false], [4.6, true], [6, true]] as const) {
      place(sb, 1, 32, gap);
      // Straight at the player, with some sideways.
      it.move.set(0.3, 0, -0.8);
      s.keepClear(dummy, player, it);
      expect(it.move.z, `stick toward the player from ${gap} m`).toBeCloseTo(kept ? -0.8 : 0, 9);
      expect(it.move.x, `stick sideways from ${gap} m`).toBeCloseTo(0.3, 9);
    }
    // 1 m from the rim, walking out: no stick.
    place(sb, 1, 47 * Math.cos(0.2), 47 * Math.sin(0.2));
    it.move.set(Math.cos(0.2), 0, Math.sin(0.2)).multiplyScalar(0.6);
    s.keepClear(dummy, player, it);
    expect(it.move.length()).toBe(0);
  });

  it("with side lines a bot's radius out, the deck probes pass no corridor whose centre line leaves the deck", () => {
    // 300 corridors from spots on the deck 16.6–20.6 m out (the void's edge is 16–16.56 m out), any bearing, 2–52 m
    // long, checked every 1 cm.
    const sb = new Sandbox();
    const w = sb.world;
    const s = internals(sb);
    const bot = w.bots[0];
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let leaving = 0;
    for (let k = 0; k < 300; k++) {
      const r = 16.6 + 4 * rand();
      const a = 2 * Math.PI * rand();
      bot.pos.set(r * Math.cos(a), 1.05, r * Math.sin(a));
      if (!floorUnder(w, bot.pos.x, 0, bot.pos.z)) continue;
      const t = 2 * Math.PI * rand();
      const dir = new Vector3(Math.cos(t), 0, Math.sin(t));
      const dist = 2 + 50 * rand();
      let leaves = false;
      for (let d = 0; d <= dist && !leaves; d += 0.01) leaves = !floorUnder(w, bot.pos.x + dir.x * d, 0, bot.pos.z + dir.z * d);
      if (!leaves) continue;
      leaving++;
      expect(s.deckAlong(bot, dir, dist, 0.95), `from r ${r.toFixed(3)}, a ${a.toFixed(4)} along ${t.toFixed(4)} for ${dist.toFixed(2)} m`).toBe(false);
    }
    expect(leaving).toBeGreaterThan(100);
  });

  it("while a 'spar' ram plays out, from the boost until the player is no longer launched, the other dummies on the deck hold still", () => {
    // A Strider at r 20, a 0.13, provoked after 1 s: the Valkyrie dummy (bot 1) rams it a few ticks in.
    const sb = new Sandbox();
    const w = sb.world;
    const player = w.bots[0];
    place(sb, 0, 20 * Math.cos(0.13), 20 * Math.sin(0.13));
    tick(sb, TICK_RATE);
    internals(sb).provokedUntil = w.tick + 8 * TICK_RATE;
    let rammer = -1;
    let boostAt = -1;
    let launched = false;
    let held = 0;
    for (let i = 0; i < 8 * TICK_RATE; i++) {
      sb.beforeStep();
      if (rammer < 0) {
        for (let id = 1; id < w.bots.length; id++) if (sb.intents[id].boost) rammer = id;
        if (rammer >= 0) boostAt = w.tick;
      } else if (w.tick - boostAt < TICK_RATE || player.launched) {
        for (let id = 1; id < w.bots.length; id++) {
          if (id === rammer) continue;
          const it = sb.intents[id];
          expect(it.move.length(), `bot ${id}'s stick ${w.tick - boostAt} ticks after bot ${rammer}'s boost`).toBe(0);
          expect(it.boost || it.jet, `bot ${id} boosts or jets ${w.tick - boostAt} ticks after bot ${rammer}'s boost`).toBe(false);
          held++;
        }
      } else break;
      w.step(sb.intents);
      launched ||= player.launched;
    }
    expect(rammer).toBeGreaterThan(0);
    expect(launched, 'the ram launched the player').toBe(true);
    expect(held).toBeGreaterThan(2 * TICK_RATE);
  });

  it("a leashed 'spar' dummy walks home round a player standing in its way, not through it", () => {
    // The Anvil dummy (bot 2, home 25 m out on +x) put 30 m from home with an Anvil player halfway along the way.
    const sb = new Sandbox('anvil');
    const w = sb.world;
    const [player, , dummy] = w.bots;
    const home = w.arena.spawns[4].pos;
    place(sb, 2, 10, 26);
    place(sb, 0, (10 + home.x) / 2, (26 + home.z) / 2);
    tick(sb, TICK_RATE / 4);
    const stood = player.pos.clone();
    let closest = Infinity;
    let moved = 0;
    for (let i = 0; i < 8 * TICK_RATE; i++) {
      tick(sb, 1);
      closest = Math.min(closest, Math.hypot(dummy.pos.x - player.pos.x, dummy.pos.z - player.pos.z));
      moved = Math.max(moved, Math.hypot(player.pos.x - stood.x, player.pos.z - stood.z));
    }
    expect(Math.hypot(dummy.pos.x - home.x, dummy.pos.z - home.z), 'back within its 18 m leash').toBeLessThan(18);
    expect(closest, 'closest the dummy came').toBeGreaterThan(4);
    expect(moved, 'the player pushed').toBeLessThan(0.05);
  });

  it("a 'spar' dummy whose ram missed does not drive back at the player", () => {
    // The Anvil dummy (bot 2) just boosted past a standing Strider and stands 6 m beyond it, still driving
    // through; the player was never hit, so is not launched.
    const sb = new Sandbox();
    const w = sb.world;
    const [player, , dummy] = w.bots;
    place(sb, 0, 32, 0);
    place(sb, 2, 32, 6);
    tick(sb, TICK_RATE / 4);
    const s = internals(sb);
    s.rammedAt[2] = w.tick - 30;
    s.rammer = 2;
    const stood = player.pos.clone();
    let closest = Infinity;
    for (let i = 0; i < 1.5 * TICK_RATE; i++) {
      tick(sb, 1);
      closest = Math.min(closest, Math.hypot(dummy.pos.x - player.pos.x, dummy.pos.z - player.pos.z));
    }
    expect(closest).toBeGreaterThan(4);
    expect(Math.hypot(player.pos.x - stood.x, player.pos.z - stood.z)).toBeLessThan(0.05);
  });

  /** A level floor, 400 m across, to measure real carries on. */
  const FLAT: ArenaDef = {
    id: 'flat', name: 'flat', anchors: [], hazards: [], rails: [], center: [0, 0, 0], killY: -40, ceilingY: 300, blastRadius: 300,
    spawns: [{ pos: [0, 2, 0], yaw: 0 }, { pos: [-9, 2, 0], yaw: 0 }],
    colliders: [{ shape: 'box', center: [0, -1, 0], half: [200, 1, 200] }],
  };

  /**
   * A `rammer` boost-rams a `target` standing at Instability `instability` % on a level floor, `dist` metres away
   * (centre to centre). Returns whether it hit, ramCarry's carry as the boost starts, and the real carry: how far
   * (flat) the target ends up from where it stood, once at rest.
   */
  function flatRam(rammer: string, target: string, dist: number, instability: number) {
    const w = new World(FLAT, defaultTuning());
    for (const id of [target, rammer]) {
      const preset = presetById(id)!;
      w.addBot({ name: preset.name, loadout: preset.loadout }, w.bots.length);
    }
    const [tb, rb] = w.bots;
    tb.pos.set(0, profileOf(tb).radius + 0.01, 0);
    rb.pos.set(-dist, profileOf(rb).radius + 0.01, 0);
    tb.prevPos.copy(tb.pos);
    rb.prevPos.copy(rb.pos);
    const intents = [neutralIntent(), neutralIntent()];
    for (let i = 0; i < TICK_RATE; i++) w.step(intents);
    tb.instability = instability;
    const start = tb.pos.clone();
    const sb = new Sandbox();
    sb.world = w;
    const model = internals(sb).ramCarry(rb, tb, new Vector3().subVectors(tb.pos, rb.pos));
    let hit = false;
    w.onType('hit', (e) => {
      if (e.target === tb.id) hit = true;
    });
    for (let i = 0; i < 20 * TICK_RATE; i++) {
      intents[1].boost = i === 0;
      intents[1].aim.subVectors(tb.pos, rb.pos).normalize();
      w.step(intents);
      if (hit && i > 30 && tb.grounded && tb.hitstun <= 0 && Math.hypot(tb.vel.x, tb.vel.z) < 0.05) break;
    }
    return { hit, model, real: Math.hypot(tb.pos.x - start.x, tb.pos.z - start.z) };
  }

  it('ramCarry on a level floor is never 0.2 % short of a real carry, and at most 6 % over one for rams from up to 10 m on a target at Instability 0 or 33 %', { timeout: 60_000 }, () => {
    const presets = ['strider', 'valkyrie', 'anvil', 'ripper', 'glacier'];
    for (const rammer of presets) {
      for (const target of presets) {
        for (const [instability, dist] of [[0, 4], [0, 7], [0, 10], [33, 4], [33, 10], [0, 14], [100, 4], [100, 14]]) {
          const r = flatRam(rammer, target, dist, instability);
          const at = `${rammer} ramming ${target} from ${dist} m at Instability ${instability} %: modelled ${r.model.toFixed(2)} m, real ${r.real.toFixed(2)} m`;
          expect(r.hit, at).toBe(true);
          expect(r.model, at).toBeGreaterThan(r.real * 0.998);
          if (dist <= 10 && instability <= 33) expect(r.model, at).toBeLessThanOrEqual(r.real * 1.06);
        }
      }
    }
  });

  it("'spar' dummies never ram a hopping player: it could be met in the air and carried off", () => {
    for (const [r, a] of DECK.filter((_, i) => i % 2 === 0)) {
      const s = spar('strider', r, a, true);
      expect(s.rams.reduce((x, y) => x + y), `r ${r}, a ${a.toFixed(2)}`).toBe(0);
      expect(s.out).toBe(false);
    }
  });

  it("R (resetAll) calms the 'spar' dummies: no ram-backs on the freshly reset player", () => {
    const sb = new Sandbox();
    const w = sb.world;
    let rammedBack = 0;
    w.onType('hit', (e) => {
      if (e.target === 0) rammedBack++;
    });
    // The player rams the nearest dummy, then presses R at once.
    const player = w.bots[0];
    player.pos.set(32, player.pos.y, 0);
    player.prevPos.copy(player.pos);
    tick(sb, TICK_RATE);
    let near = 1;
    for (let d = 2; d < w.bots.length; d++) if (w.bots[d].pos.distanceTo(player.pos) < w.bots[near].pos.distanceTo(player.pos)) near = d;
    for (let i = 0; i < TICK_RATE && !sb.provoked; i++) {
      sb.beforeStep();
      sb.intents[0].boost = i === 0;
      sb.intents[0].aim.subVectors(w.bots[near].pos, player.pos).normalize();
      w.step(sb.intents);
    }
    expect(sb.provoked).toBe(true);
    sb.intents[0].boost = false;
    sb.resetAll();
    expect(sb.provoked).toBe(false);
    rammedBack = 0;
    player.pos.set(32, player.pos.y, 0);
    player.prevPos.copy(player.pos);
    tick(sb, TICK_RATE * 8);
    expect(rammedBack).toBe(0);
  });

  it("'hover' dummies hold a few metres over their spawn without overheating", () => {
    const sb = new Sandbox();
    sb.behavior = 'hover';
    let stalls = 0;
    sb.world.onType('overheat', () => stalls++);
    let peak = -Infinity;
    for (let i = 0; i < TICK_RATE * 20; i++) {
      tick(sb, 1);
      peak = Math.max(peak, sb.world.bots[1].pos.y);
    }
    expect(stalls).toBe(0);
    const home = sb.world.arena.spawns[2].pos;
    expect(peak - home.y).toBeGreaterThan(2);
    for (const d of sb.world.bots.slice(1)) expect(Math.hypot(d.pos.x - d.prevPos.x, d.pos.z - d.prevPos.z)).toBeLessThan(0.2);
    const d1 = sb.world.bots[1];
    expect(Math.hypot(d1.pos.x - home.x, d1.pos.z - home.z)).toBeLessThan(3);
  });
});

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

  it("'spar' ram-backs never knock a player standing still off the deck, nor shove one without a hit", { timeout: 30_000 }, () => {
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

  it("safeRam and pickLane refuse a carry whose centre line stays on the deck but whose flank, at the player's radius, crosses the void", () => {
    // A Strider at (24, 0), the Anvil dummy (bot 2) 9 m behind it on the lane along (-0.71, 0.71): the carry's centre
    // line passes 16.97 m from the centre, 0.41 m outside a corner of the void (16.56 m out), and the line 1.05 m (the
    // Strider's radius) off it on the void's side passes 15.92 m from the centre, over the void. The other dummies
    // stand 32 m out on the -x and -z axes, far off the way.
    const sb = new Sandbox();
    sb.behavior = 'idle';
    const [player, , anvil] = sb.world.bots;
    const dir = new Vector3(-Math.SQRT1_2, 0, Math.SQRT1_2);
    place(sb, 0, 24, 0);
    place(sb, 1, -32, 0);
    place(sb, 2, 24 - dir.x * 9, -dir.z * 9);
    place(sb, 3, 0, -32);
    tick(sb, TICK_RATE / 2);
    const s = internals(sb);
    const toward = new Vector3().subVectors(player.pos, anvil.pos);
    const carry = new Vector3();
    const reach = s.ramCarry(anvil, player, toward, carry) * 1.05 + 2;
    expect(carry.dot(dir), 'carried along the lane').toBeGreaterThan(0.9999);
    expect(s.carryClear(anvil, player, carry, reach), 'nobody near the carry').toBe(true);
    expect(s.deckAlong(anvil, toward, Math.hypot(toward.x, toward.z)), 'deck on the way in').toBe(true);
    expect(s.deckAlong(player, carry, reach), 'deck under the centre line').toBe(true);
    expect(s.deckAlong(player, carry, reach, profileOf(player).radius), "deck under the lines at the player's radius").toBe(false);
    expect(s.safeRam(anvil, player, toward)).toBe(false);
    // The dummy stands right on this lane's setup side, so it is the first pickLane weighs.
    const lane = new Vector3();
    expect(s.pickLane(anvil, player, s.ramCarry(anvil, player) * 1.05 + 2, lane)).toBe(true);
    expect(lane.dot(dir), 'the lane picked').toBeLessThan(0.99);
  });

  /**
   * The clear lane of the test above: a Strider mid-deck, the Anvil dummy (bot 2) 9 m behind it on the +z lane and the
   * Ripper dummy (bot 3) 10 m to the side of the carry, settled for half a second. `ram()`: whether safeRam lets the
   * Anvil ram the Strider now. The Ripper is in the way within 1 m (plus both radii: 3.33 m) of the way in, or 2 m
   * (plus both radii: 4.13 m) of the carry.
   */
  function clearLane() {
    const sb = new Sandbox();
    sb.behavior = 'idle';
    const [player, , anvil, ripper] = sb.world.bots;
    const p = { x: 26 * Math.cos(5.496), z: 26 * Math.sin(5.496) };
    place(sb, 0, p.x, p.z);
    place(sb, 2, p.x, p.z - 9);
    place(sb, 3, p.x + 10, p.z + 8);
    tick(sb, TICK_RATE / 2);
    const ram = () => internals(sb).safeRam(anvil, player, new Vector3().subVectors(player.pos, anvil.pos));
    return { sb, anvil, ripper, p, ram };
  }

  it('safeRam refuses a ram while another bot is in the air, and measures the gap to the way in flat', () => {
    expect(clearLane().ram(), 'the clear lane').toBe(true);
    // The Ripper at height 3 m, 6 m to the side of the way in and drifting toward it at 8 m/s: left alone, it comes
    // down and slides to within 1 m (plus both radii) of the way in.
    const air = clearLane();
    air.ripper.pos.set(air.p.x + 6, 3, air.p.z - 4.5);
    air.ripper.prevPos.copy(air.ripper.pos);
    air.ripper.vel.set(-8, 0, 0);
    air.ripper.grounded = false;
    expect(air.ram(), 'the Ripper in the air beside the way in').toBe(false);
    tick(air.sb, TICK_RATE);
    expect(air.ripper.pos.x - air.p.x, 'where the Ripper came to rest, off the way in').toBeLessThan(3.33);
    // The Anvil at height 4 m and the Ripper on the deck 2.4 m to the side of its way in, 1 m along: more than 3.33 m
    // from the way in as the crow flies, but not flat.
    const high = clearLane();
    high.anvil.pos.set(high.p.x, 4, high.p.z - 9);
    high.anvil.prevPos.copy(high.anvil.pos);
    high.anvil.grounded = false;
    place(high.sb, 3, high.p.x + 2.4, high.p.z - 8);
    expect(high.ram(), 'the Ripper beside the way in of the Anvil in the air').toBe(false);
  });

  it('safeRam refuses a ram while another bot on the deck, clear of the way, is still thrown or in hit-stun', () => {
    // The clear lane, the Ripper at rest 10 m to the side of the carry but still launched (thrown), or in hit-stun,
    // in which a bot on the ground has no grip at all: safeRam does not judge either by its slide (restOf).
    for (const state of ['launched', 'in hit-stun'] as const) {
      const lane = clearLane();
      expect(lane.ripper.grounded).toBe(true);
      if (state === 'launched') lane.ripper.launched = true;
      else lane.ripper.hitstun = 0.25;
      expect(lane.ram(), `the Ripper on the deck, ${state}`).toBe(false);
    }
  });

  it('safeRam judges another bot on the deck by its whole slide, and one over its run speed by its skid first', () => {
    // The clear lane, the Ripper 8 m along the carry. 3 m off its line (inside the 4.13 m it must keep) sliding away at
    // 12 m/s, it comes to rest 4.93 m off, but starts inside the strip. 9 m off sliding toward it at 20 m/s, over its
    // 16.7 m/s run speed, it skids (groundSkid) down to run speed and comes to rest 3.74 m off; friction alone
    // (speed / groundFriction) would put it 5.67 m off.
    for (const [off, speed] of [[3, -12], [9, 20]] as const) {
      const lane = clearLane();
      place(lane.sb, 3, lane.p.x + off, lane.p.z + 8);
      lane.ripper.vel.set(-speed, 0, 0);
      const at = `the Ripper ${off} m off the carry at ${speed} m/s toward it`;
      expect(lane.ram(), at).toBe(false);
      tick(lane.sb, 3 * TICK_RATE);
      const left = lane.ripper.pos.x - lane.p.x;
      if (speed < 0) expect(left, `${at}: came to rest`).toBeGreaterThan(4.13);
      else expect(left, `${at}: came to rest`).toBeLessThan(4.13);
    }
  });

  it('safeRam judges another bot on the deck by where it slides to once it lets go of the stick', () => {
    // The Ripper on the deck 5 m to the side of the way in, or 5.5 m to the side of the carry 8 m past the player,
    // walking straight at it: at 12 m/s, holding still, it slides 1.93 m, to within 3.33 m of the way in and 4.13 m of
    // the carry; at 6 m/s it stops short.
    for (const [off, along, speed, clear] of [[5, -4.5, 12, false], [5, -4.5, 6, true], [5.5, 8, 12, false], [5.5, 8, 6, true]] as const) {
      const lane = clearLane();
      place(lane.sb, 3, lane.p.x + off, lane.p.z + along);
      lane.ripper.vel.set(-speed, 0, 0);
      const at = `the Ripper ${off} m to the side, ${along} m along, at ${speed} m/s`;
      expect(lane.ram(), at).toBe(clear);
      tick(lane.sb, TICK_RATE);
      const left = lane.ripper.pos.x - lane.p.x;
      if (clear) expect(left, `${at}: came to rest`).toBeGreaterThan(along < 0 ? 3.33 : 4.13);
      else expect(left, `${at}: came to rest`).toBeLessThan(along < 0 ? 3.33 : 4.13);
    }
  });

  it("safeRam and carryClear keep another bot 2 m (plus both radii) off the player's carry: refused 1 or 1.9 m off, allowed 2.1 or 3 m off, refused on it past half its length", () => {
    // The clear lane, the Ripper moved 8 m along the carry, 1, 1.9, 2.1 or 3 m off its line beyond both radii, or onto
    // the line 20 m along, past half the reach.
    for (const [along, gap, clear] of [[8, 1, false], [8, 1.9, false], [8, 2.1, true], [8, 3, true], [20, null, false]] as const) {
      const lane = clearLane();
      const player = lane.sb.world.bots[0];
      const off = gap === null ? 0 : profileOf(player).radius + profileOf(lane.ripper).radius + gap;
      place(lane.sb, 3, lane.p.x + off, lane.p.z + along);
      tick(lane.sb, TICK_RATE / 4);
      const s = internals(lane.sb);
      const dir = new Vector3();
      const reach = s.ramCarry(lane.anvil, player, new Vector3().subVectors(player.pos, lane.anvil.pos), dir) * 1.05 + 2;
      expect(dir.z, 'carried along +z').toBeGreaterThan(0.9999);
      expect(reach / 2, 'half the reach').toBeLessThan(20);
      const at = `the Ripper ${along} m along the carry, ${off.toFixed(3)} m off its line`;
      expect(s.carryClear(lane.anvil, player, dir, reach), at).toBe(clear);
      expect(lane.ram(), at).toBe(clear);
    }
  });

  it('the deck probes catch a lane that grazes a corner of the void between 2 m probes, clips its tip, or passes a flank over it', () => {
    // An Anvil at r 20, a 0.04, rammed by the Anvil dummy along (-0.61, 0.79): 16.55 m of deck needed. Probes every
    // 2 m along the centre line all find deck (the 12 m one 0.78 m short of the void, the 14 m one 7 mm past it), yet
    // the centre line is over a corner of the void from 12.78 to 13.99 m, most of that short of the modelled rest point
    // at 13.85 m.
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

  it('deckAlong probes no point twice: along a clear corridor, three probes a step', () => {
    // From the player's spawn (38, 0) along +z for 10.2 m, side lines 1 m out: 21 steps (the last 0.2 m).
    const sb = new Sandbox();
    const s = internals(sb) as SparInternals & { floorAt(x: number, y: number, z: number): boolean };
    const floorAt = s.floorAt.bind(sb);
    const seen = new Set<string>();
    let twice = 0;
    s.floorAt = (x, y, z) => {
      const key = `${x.toFixed(6)} ${z.toFixed(6)}`;
      if (seen.has(key)) twice++;
      seen.add(key);
      return floorAt(x, y, z);
    };
    expect(s.deckAlong(sb.world.bots[0], new Vector3(0, 0, 1), 10.2, 1), 'deck all along').toBe(true);
    expect(twice, 'points probed twice').toBe(0);
    expect(seen.size, 'points probed').toBe(3 * 21);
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
    // Walking out, 1.98 m short of where the deck runs out: no stick.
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
    // A Strider at r 20, a 0.13, provoked after 1 s: the Valkyrie dummy (bot 1) boosts 47 ticks later.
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

  it("a leashed 'spar' dummy walks home round a player standing up to 3.5 m off its straight way, staying over 5 m off", () => {
    // As above, with the player 0, 2.5 or 3.5 m to the side of the straight way: walkTo circles it, coming no closer
    // than 5.85, 5.60 and 5.41 m. With walkTo's 4.5 m clearance halved, keepClear alone kept the dummy 4.14, 4.15 and
    // 4.37 m off.
    for (const off of [0, 2.5, 3.5]) {
      const sb = new Sandbox('anvil');
      const w = sb.world;
      const [player, , dummy] = w.bots;
      const home = w.arena.spawns[4].pos;
      const way = new Vector3(home.x - 10, 0, home.z - 26).normalize();
      place(sb, 2, 10, 26);
      place(sb, 0, (10 + home.x) / 2 - way.z * off, (26 + home.z) / 2 + way.x * off);
      tick(sb, TICK_RATE / 4);
      let closest = Infinity;
      for (let i = 0; i < 8 * TICK_RATE; i++) {
        tick(sb, 1);
        closest = Math.min(closest, Math.hypot(dummy.pos.x - player.pos.x, dummy.pos.z - player.pos.z));
      }
      expect(closest, `closest the dummy came, the player ${off} m off its way`).toBeGreaterThan(5);
    }
  });

  /**
   * The 'spar' dummy `dummy`, knocked into the void: at rest and airborne at height `dy`, `dr` m from the centre on its
   * home spawn's bearing plus `off` rad, where the player (`build`) has stood for a quarter of a second `pr` m out.
   * For 8 s, unprovoked: the least gap between the two, the hits on the player, whether the dummy rang out, and the
   * ticks it held its jets while over the deck.
   */
  function recovery(build: string, dummy: number, pr: number, dr: number, dy: number, off: number) {
    const sb = new Sandbox(build);
    const w = sb.world;
    const [player] = w.bots;
    const d = w.bots[dummy];
    const home = w.arena.spawns[2 * dummy].pos;
    const a = Math.atan2(home.z, home.x) + off;
    place(sb, 0, pr * Math.cos(a), pr * Math.sin(a));
    tick(sb, TICK_RATE / 4);
    d.pos.set(dr * Math.cos(a), dy, dr * Math.sin(a));
    d.prevPos.copy(d.pos);
    d.vel.set(0, 0, 0);
    d.grounded = false;
    let gap = Infinity;
    let hits = 0;
    let out = false;
    let jetOverDeck = 0;
    w.onType('hit', (e) => {
      if (e.target === 0) hits++;
    });
    w.onType('ringOut', (e) => {
      if (e.bot === dummy) out = true;
    });
    for (let i = 0; i < 8 * TICK_RATE; i++) {
      sb.beforeStep();
      const deck = castRay(w.arena, d.pos.clone(), new Vector3(0, -1, 0), 60, w.broken, { t: 0, collider: -1 }) && d.pos.y > home.y - 3;
      if (sb.intents[dummy].jet && deck) jetOverDeck++;
      w.step(sb.intents);
      gap = Math.min(gap, d.pos.distanceTo(player.pos) - profileOf(d).radius - profileOf(player).radius);
    }
    return { gap, hits, out, jetOverDeck };
  }

  it("a 'spar' dummy flying home from the void keeps off a player standing short of its home in four staged cases, and jets only over nothing", () => {
    // On 0be6425, flying straight home, the dummy touched the player in the first two cases, pushing it 1.76 m and
    // 0.80 m with no hit. In the last two it touches the player if recover keeps the part of its stick toward it.
    const cases: [string, number, number, number, number, number][] = [
      ['valkyrie', 2, 22, 4, 2, 0.03],
      ['anvil', 2, 17, 12, -3, 0],
      ['anvil', 1, 18, 12, -3, 0.03],
      ['anvil', 1, 18, 12, 0, 0.03],
    ];
    for (const [build, dummy, pr, dr, dy, off] of cases) {
      const r = recovery(build, dummy, pr, dr, dy, off);
      const at = `${build} player ${pr} m out, dummy ${dummy} from ${dr} m out at height ${dy}, ${off} rad off its bearing`;
      expect(r.gap, `${at}: least gap`).toBeGreaterThan(0.05);
      expect(r.hits, at).toBe(0);
      expect(r.out, `${at}: dummy rang out`).toBe(false);
      expect(r.jetOverDeck, `${at}: ticks jetting over the deck`).toBe(0);
    }
  });

  it("a 'spar' dummy flying home from the void keeps over 1 m off a player standing 0.5–3 m past its home on its bearing", { timeout: 20_000 }, () => {
    // Every dummy dropped 8 m out at height 1 m, with a Strider, Anvil or Valkyrie player 0.5, 1, 2 or 3 m past its home:
    // the least gap was 1.76 m. On c2978e3 the side it made for flipped each time it crossed the line from home to the
    // player: all 36 came down on the player (least gap 0, no hit), the first a Strider 26 m out on dummy 2's bearing.
    for (const dummy of [2, 1, 3]) {
      const home = new Sandbox().world.arena.spawns[2 * dummy].pos;
      for (const build of ['strider', 'anvil', 'valkyrie']) {
        for (const past of [1, 0.5, 2, 3]) {
          const r = recovery(build, dummy, Math.hypot(home.x, home.z) + past, 8, 1, 0);
          const at = `${build} player ${past} m past dummy ${dummy}'s home`;
          expect(r.gap, `${at}: least gap`).toBeGreaterThan(1);
          expect(r.hits, at).toBe(0);
          expect(r.out, `${at}: dummy rang out`).toBe(false);
          expect(r.jetOverDeck, `${at}: ticks jetting over the deck`).toBe(0);
        }
      }
    }
  });

  it("a 'spar' dummy flying home from the void steers until it is down, not coasting on into a player past its home", () => {
    // A Strider at r 22.557, a 5.8438 (Instability 33 %) boost-rams the nearest dummy, the Ripper (bot 3), 379 ticks
    // in and slides on to stand about 37 m out, 9 m past the Ripper's home; the Ripper is then put over the void, 8 m
    // out at height 1 m. On 0be6425 it steered only while over nothing: it coasted on, airborne, into the standing
    // player at 14 m/s and moved it 1.34 m with no hit.
    const sb = new Sandbox();
    const w = sb.world;
    const [player, , , ripper] = w.bots;
    player.pos.set(22.557 * Math.cos(5.8438), player.pos.y, 22.557 * Math.sin(5.8438));
    player.prevPos.copy(player.pos);
    player.instability = 33;
    const hits: [number, number][] = [];
    w.onType('hit', (e) => {
      if (e.target === 0) hits.push([e.attacker, w.tick]);
    });
    tick(sb, 379);
    let near = 1;
    for (let d = 2; d < w.bots.length; d++) if (w.bots[d].pos.distanceTo(player.pos) < w.bots[near].pos.distanceTo(player.pos)) near = d;
    expect(near).toBe(3);
    for (let i = 0; i < TICK_RATE && !sb.provoked; i++) {
      sb.beforeStep();
      sb.intents[0].boost = i === 0;
      sb.intents[0].aim.subVectors(ripper.pos, player.pos).normalize();
      w.step(sb.intents);
    }
    expect(sb.provoked).toBe(true);
    sb.intents[0].boost = false;
    const a = Math.atan2(ripper.pos.z, ripper.pos.x);
    ripper.pos.set(8 * Math.cos(a), 1, 8 * Math.sin(a));
    ripper.prevPos.copy(ripper.pos);
    ripper.vel.set(0, 0, 0);
    ripper.grounded = false;
    const touches: [number, number][] = [];
    for (let i = 0; i < 12 * TICK_RATE; i++) {
      tick(sb, 1);
      for (let id = 1; id < w.bots.length; id++) {
        const d = w.bots[id];
        if (!d.out && d.pos.distanceTo(player.pos) < profileOf(d).radius + profileOf(player).radius + 0.05) touches.push([id, w.tick]);
      }
    }
    // Any touch is a ram: a hit on the player by that dummy within 12 ticks of it.
    for (const [id, t] of touches) expect(hits.some(([d, h]) => d === id && Math.abs(h - t) <= 12), `bot ${id} touched the player at t${t} with no ram`).toBe(true);
  });

  it("a 'spar' dummy flying home from the void makes for the point beside a player short of its home, on the side its way home passes", () => {
    // The Anvil dummy (bot 2, home 25 m out on +x) at rest at height 1 m over the void, 4 m out on +x; a Strider 22 m
    // out at a ±0.03, 0.66 m to one side of the straight way home, which passes it on the other side. The points 4.5 m
    // (plus both radii) to either side of the player, square to the line from the dummy, are both over the deck.
    for (const a of [0.03, -0.03]) {
      const sb = new Sandbox();
      const w = sb.world;
      const [player, , dummy] = w.bots;
      place(sb, 0, 22 * Math.cos(a), 22 * Math.sin(a));
      tick(sb, TICK_RATE / 4);
      dummy.pos.set(4, 1, 0);
      dummy.prevPos.copy(dummy.pos);
      dummy.vel.set(0, 0, 0);
      dummy.grounded = false;
      const clear = 4.5 + profileOf(dummy).radius + profileOf(player).radius;
      const sight = new Vector3(player.pos.x - dummy.pos.x, 0, player.pos.z - dummy.pos.z).normalize();
      const points = [1, -1].map((k) => new Vector3(player.pos.x + sight.z * clear * k, 0, player.pos.z - sight.x * clear * k));
      for (const q of points) expect(floorUnder(w, q.x, player.pos.y, q.z), `a ${a}: a point over the deck`).toBe(true);
      const to = points.find((q) => Math.sign(q.z) !== Math.sign(a))!.sub(dummy.pos).setY(0).normalize();
      sb.beforeStep();
      const stick = sb.intents[2].move;
      expect(stick.dot(to) / stick.length(), `a ${a}: the stick toward the point the way home passes`).toBeGreaterThan(0.99);
    }
  });

  it("a 'spar' dummy flying home from beyond the rim makes for the side of a player on its way that is over the deck", () => {
    // A Strider 47.6 m out at a ±1.3, the Anvil dummy (bot 2, home 25 m out on +x) at height 1 m over nothing, 6 m
    // beyond the player on the line from its home and 0.5 m to one side: the way home passes the player on the side
    // where the point 4.5 m (plus both radii) off it is over nothing. The dummy makes for the point on the other side
    // instead.
    for (const [a, side] of [[1.3, -1], [-1.3, 1]] as const) {
      const sb = new Sandbox();
      const w = sb.world;
      const [player, , dummy] = w.bots;
      const home = w.arena.spawns[4].pos;
      place(sb, 0, 47.6 * Math.cos(a), 47.6 * Math.sin(a));
      tick(sb, TICK_RATE / 4);
      const u = new Vector3(player.pos.x - home.x, 0, player.pos.z - home.z).normalize();
      dummy.pos.set(player.pos.x + u.x * 6 - u.z * 0.5 * side, 1, player.pos.z + u.z * 6 + u.x * 0.5 * side);
      dummy.prevPos.copy(dummy.pos);
      dummy.vel.set(0, 0, 0);
      dummy.grounded = false;
      // The points 4.5 m (plus both radii) to either side of the player, square to the line from the dummy.
      const clear = 4.5 + profileOf(dummy).radius + profileOf(player).radius;
      const sight = new Vector3(player.pos.x - dummy.pos.x, 0, player.pos.z - dummy.pos.z).normalize();
      const points = [1, -1].map((k) => new Vector3(player.pos.x + sight.z * clear * k, 0, player.pos.z - sight.x * clear * k));
      const deck = points.map((q) => floorUnder(w, q.x, player.pos.y, q.z));
      expect(deck.filter(Boolean), `a ${a}: one side over the deck`).toHaveLength(1);
      const to = points[deck.indexOf(true)].sub(dummy.pos).setY(0).normalize();
      sb.beforeStep();
      const stick = sb.intents[2].move;
      expect(stick.dot(to) / stick.length(), `a ${a}: the stick toward the point over the deck`).toBeGreaterThan(0.99);
    }
  });

  it("a 'spar' dummy flying home keeps the side of the player it chose, switching once where that side's point leaves the deck, never back", () => {
    // The Anvil dummy (bot 2, home 25 m out on +x) airborne over nothing at (52, 0), beyond the rim, and a Strider moved
    // between three spots near its way. At (40, -3) home is left of the line from the dummy and both points 4.5 m (plus
    // both radii) to either side of the player, square to that line, are over the deck: it makes for the left one. At
    // (46, 4) the left point is over nothing: it switches to the right one. At (46, -4) the right point is over nothing
    // and the left one over the deck: it does not switch back, but makes for home. Once it has landed, a new recovery
    // chooses afresh: back at (40, -3), the left one again.
    const sb = new Sandbox();
    const w = sb.world;
    const [player, , dummy] = w.bots;
    const home = w.arena.spawns[4].pos;
    tick(sb, TICK_RATE / 4);
    dummy.pos.set(52, 1, 0);
    dummy.prevPos.copy(dummy.pos);
    dummy.vel.set(0, 0, 0);
    dummy.grounded = false;
    const clear = 4.5 + profileOf(dummy).radius + profileOf(player).radius;
    for (const [x, z, side, deck, landed] of [[40, -3, 1, [true, true], false], [46, 4, -1, [false, true], false], [46, -4, 0, [true, false], false], [40, -3, 1, [true, true], true]] as const) {
      if (landed) {
        dummy.grounded = true;
        sb.beforeStep();
        dummy.pos.set(52, 1, 0);
        dummy.grounded = false;
      }
      place(sb, 0, x, z);
      const sight = new Vector3(x - dummy.pos.x, 0, z - dummy.pos.z).normalize();
      const point = (k: number) => new Vector3(x + sight.z * clear * k, 0, z - sight.x * clear * k);
      expect([1, -1].map((k) => floorUnder(w, point(k).x, player.pos.y, point(k).z)), `(${x}, ${z}): left and right points over the deck`).toEqual(deck);
      sb.beforeStep();
      const to = (side === 0 ? home.clone() : point(side)).sub(dummy.pos).setY(0).normalize();
      const stick = sb.intents[2].move;
      expect(stick.dot(to) / stick.length(), `(${x}, ${z}): the stick toward ${['the right point', 'home', 'the left point'][side + 1]}`).toBeGreaterThan(0.999);
    }
  });

  it("a 'spar' dummy flying home does not switch sides while neither point beside the player is over the deck", () => {
    // The Anvil dummy (bot 2, home 25 m out on +x) airborne over nothing at (53.5, 14.8), beyond the deck's outer
    // corner near 15°, and a Strider at that corner, (47, 13), on its way home. Home is right of the line from the
    // dummy, and both points 4.5 m (plus both radii) to either side of the player, square to that line, are off the
    // deck: it makes for home, keeping the right side. Then at (43, 15.5) the right point is over the deck and the left
    // one over nothing: it makes for the right one. Had it switched at the corner, it would keep the left side and make
    // for home. Each spot holds with the player moved up to 0.2 m either way.
    const sb = new Sandbox();
    const w = sb.world;
    const [player, , dummy] = w.bots;
    const home = w.arena.spawns[4].pos;
    tick(sb, TICK_RATE / 4);
    dummy.pos.set(53.5, 1, 14.8);
    dummy.prevPos.copy(dummy.pos);
    dummy.vel.set(0, 0, 0);
    dummy.grounded = false;
    const clear = 4.5 + profileOf(dummy).radius + profileOf(player).radius;
    for (const [x, z, side, deck] of [[47, 13, 0, [false, false]], [43, 15.5, -1, [false, true]]] as const) {
      place(sb, 0, x, z);
      expect(floorUnder(w, x, player.pos.y, z), `(${x}, ${z}): the player on the deck`).toBe(true);
      const sight = new Vector3(x - dummy.pos.x, 0, z - dummy.pos.z).normalize();
      const point = (k: number) => new Vector3(x + sight.z * clear * k, 0, z - sight.x * clear * k);
      expect([1, -1].map((k) => floorUnder(w, point(k).x, player.pos.y, point(k).z)), `(${x}, ${z}): left and right points over the deck`).toEqual(deck);
      sb.beforeStep();
      const to = (side === 0 ? home.clone() : point(side)).sub(dummy.pos).setY(0).normalize();
      const stick = sb.intents[2].move;
      expect(stick.dot(to) / stick.length(), `(${x}, ${z}): the stick toward ${side === 0 ? 'home' : 'the right point'}`).toBeGreaterThan(0.999);
    }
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

  it("'spar' dummies never ram a hopping player: it could be met in the air and carried off", { timeout: 30_000 }, () => {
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

  it("a 'hover' dummy knocked into the void flies home, lands, and hovers again", { timeout: 20_000 }, () => {
    // The Valkyrie dummy (bot 1) put 8 m out on its home's bearing at height 1 m, at rest. recover flies it home and
    // lets go once it lands. Left recovering, it cut the jets each time the dummy left the deck: it only hopped, at
    // most 2.88 m over its home.
    const sb = new Sandbox();
    sb.behavior = 'hover';
    const w = sb.world;
    const d = w.bots[1];
    const home = w.arena.spawns[2].pos;
    tick(sb, TICK_RATE / 4);
    const a = Math.atan2(home.z, home.x);
    d.pos.set(8 * Math.cos(a), 1, 8 * Math.sin(a));
    d.prevPos.copy(d.pos);
    d.vel.set(0, 0, 0);
    d.grounded = false;
    let landed = -1;
    let peak = -Infinity;
    for (let i = 0; i < 16 * TICK_RATE; i++) {
      tick(sb, 1);
      if (landed < 0 && d.grounded) landed = i;
      if (landed >= 0) peak = Math.max(peak, d.pos.y);
    }
    expect(d.out, 'rang out').toBe(false);
    expect(landed, 'landed').toBeGreaterThanOrEqual(0);
    expect(Math.hypot(d.pos.x - home.x, d.pos.z - home.z), 'back over its home').toBeLessThan(3);
    expect(peak - home.y, 'height over its home after landing').toBeGreaterThan(4);
  });
});

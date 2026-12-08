import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ARENAS, createArenaDef } from '../src/arenas';
import { thrusterToybox } from '../src/arenas/thrusterToybox';
import { DEFAULT_PRESET } from '../src/data/presets';
import { DUMMY_BEHAVIORS, Sandbox } from '../src/game/sandbox';
import { profileOf } from '../src/sim/bot';
import { TICK_RATE } from '../src/sim/constants';
import { defaultTuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { ofType, run } from './helpers';

function tick(sb: Sandbox, n: number): void {
  for (let i = 0; i < n; i++) {
    sb.beforeStep();
    sb.world.step(sb.intents);
  }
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

  it("'spar' ram-backs line up on deck lanes: they land, and never knock the standing player off the deck", () => {
    let rams = 0;
    let outs = 0;
    for (const r of [20, 26, 32, 38, 44]) {
      for (const a of [0, 0.7, 2.2]) {
        const sb = new Sandbox();
        const w = sb.world;
        const player = w.bots[0];
        player.pos.set(r * Math.cos(a), player.pos.y, r * Math.sin(a));
        player.prevPos.copy(player.pos);
        w.onType('hit', (e) => {
          if (e.target === 0) rams++;
        });
        w.onType('ringOut', (e) => {
          if (e.bot === 0) outs++;
        });
        tick(sb, TICK_RATE);
        // As if the player had just boost-rammed a dummy: 8 s of ram-backs, every dummy taking turns.
        (sb as unknown as { provokedUntil: number }).provokedUntil = w.tick + 8 * TICK_RATE;
        tick(sb, 8 * TICK_RATE);
      }
    }
    expect(outs).toBe(0);
    expect(rams).toBeGreaterThan(5);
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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sandbox } from '../src/game/sandbox';
import { TICK_RATE } from '../src/sim/constants';

afterEach(() => {
  vi.restoreAllMocks();
});

function tick(sb: Sandbox, n: number): void {
  for (let i = 0; i < n; i++) {
    sb.beforeStep();
    sb.world.step(sb.intents);
  }
}

/** Drops a bot below the kill plane and steps until it is rung out. */
function ringOut(sb: Sandbox, id: number): void {
  sb.world.bots[id].pos.y = -100;
  tick(sb, 1);
  expect(sb.world.bots[id].out).toBe(true);
}

describe('sandbox respawns (sandbox-stale-respawn)', () => {
  const wait = () => Math.round(1.5 * TICK_RATE) + 20;

  it('control: a rung-out bot is respawned once after the delay', () => {
    const sb = new Sandbox();
    sb.behavior = 'idle';
    ringOut(sb, 0);
    const respawn = vi.spyOn(sb.world, 'respawnBot');
    tick(sb, wait() * 2);
    expect(respawn).toHaveBeenCalledTimes(1);
    expect(sb.world.bots[0].out).toBe(false);
  });

  it('switching your chassis during the wait respawns you once, with no snap-back later', () => {
    const sb = new Sandbox();
    sb.behavior = 'idle';
    ringOut(sb, 0);
    tick(sb, 10);
    sb.setPlayerArchetype('anvil');
    expect(sb.world.bots[0].out).toBe(false);
    const respawn = vi.spyOn(sb.world, 'respawnBot');
    tick(sb, wait());
    expect(respawn).not.toHaveBeenCalled();
  });

  it('the same holds for a dummy chassis switch', () => {
    const sb = new Sandbox();
    sb.behavior = 'idle';
    ringOut(sb, 1);
    tick(sb, 10);
    sb.setDummyArchetype(0, 'valkyrie');
    const respawn = vi.spyOn(sb.world, 'respawnBot');
    tick(sb, wait());
    expect(respawn).not.toHaveBeenCalled();
  });

  it('a bot brought back by anything else (console, a game mode) is not respawned again', () => {
    const sb = new Sandbox();
    sb.behavior = 'idle';
    ringOut(sb, 0);
    tick(sb, 10);
    sb.world.respawnBot(0, 0);
    const respawn = vi.spyOn(sb.world, 'respawnBot');
    tick(sb, wait());
    expect(respawn).not.toHaveBeenCalled();
  });
});

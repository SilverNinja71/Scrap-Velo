import { Session } from 'node:inspector/promises';
import { describe, expect, it } from 'vitest';
import { neutralIntent } from '../src/sim/intent';
import { makeWorld } from './helpers';

interface SampleNode {
  callFrame: { functionName: string };
  selfSize: number;
  children: SampleNode[];
}

/** Bytes the sampling heap profiler attributes to each function (self, summed over the call tree). */
function selfBytes(node: SampleNode, out: Map<string, number>): Map<string, number> {
  const name = node.callFrame.functionName;
  out.set(name, (out.get(name) ?? 0) + node.selfSize);
  for (const c of node.children) selfBytes(c, out);
  return out;
}

describe('the per-tick control path makes no closures or objects', () => {
  it('controlBot and tickTimers stay near zero bytes per bot-tick in a steady-state step', async () => {
    const w = makeWorld(['strider', 'strider', 'anvil', 'valkyrie']);
    const intents = w.bots.map(() => neutralIntent());
    for (let i = 0; i < 2000; i++) w.step(intents); // settle and warm up
    const ticks = 5000;
    const session = new Session();
    session.connect();
    try {
      await session.post('HeapProfiler.enable');
      await session.post('HeapProfiler.startSampling', {
        samplingInterval: 64,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
      });
      for (let i = 0; i < ticks; i++) w.step(intents);
      const { profile } = (await session.post('HeapProfiler.stopSampling')) as { profile: { head: SampleNode } };
      const bytes = selfBytes(profile.head, new Map());
      // Sanity: the profiler does see allocations in this loop (collideArena's contact list and the like).
      expect([...bytes.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
      // Per-tick closures (pressed / released / dec) and the applyControl edges literal cost about 220 bytes
      // per bot-tick. What may remain is the JIT boxing a double at a call boundary (about 16 bytes), which
      // depends on inlining, not on the code: so the bar is a budget, not zero.
      const perBotTick = ((bytes.get('controlBot') ?? 0) + (bytes.get('tickTimers') ?? 0)) / (ticks * w.bots.length);
      expect(perBotTick).toBeLessThan(64);
    } finally {
      await session.post('HeapProfiler.disable').catch(() => undefined);
      session.disconnect();
    }
  });
});

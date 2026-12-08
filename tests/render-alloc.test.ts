import { Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DUMMY_BEHAVIORS, Sandbox } from '../src/game/sandbox';
import { BotViews } from '../src/render/botViews';
import { CameraRig } from '../src/render/cameraRig';
import { Fx } from '../src/render/fx';
import { Hud } from '../src/render/hud';
import { NO_BOT } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import { FakeElement, installFakeDom } from './fakeDom';
import { makeWorld, placeBot } from './helpers';
import { woundWorld } from './wrapScene';

/**
 * Counts every Vector3 and Color made through the 'three' entry point (all of
 * src/ imports it that way; clone() goes through the subclass too) while
 * `on` is set, and every Float32Array.set fed a fresh array literal.
 */
const alloc = vi.hoisted(() => ({ on: false, vectors: 0, colors: 0, arrays: 0 }));
vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>();
  class Vector3 extends three.Vector3 {
    constructor(x?: number, y?: number, z?: number) {
      super(x, y, z);
      if (alloc.on) alloc.vectors++;
    }
  }
  class Color extends three.Color {
    constructor(...args: ConstructorParameters<typeof three.Color>) {
      super(...args);
      if (alloc.on) alloc.colors++;
    }
  }
  return { ...three, Vector3, Color };
});

function count(fn: () => void) {
  const set = Float32Array.prototype.set;
  const spy = vi.spyOn(Float32Array.prototype, 'set').mockImplementation(function (this: Float32Array, a: ArrayLike<number>, o?: number) {
    if (alloc.on && Array.isArray(a)) alloc.arrays++;
    return set.call(this, a, o);
  });
  alloc.vectors = alloc.colors = alloc.arrays = 0;
  alloc.on = true;
  try {
    fn();
  } finally {
    alloc.on = false;
    spy.mockRestore();
  }
  return { vectors: alloc.vectors, colors: alloc.colors, arrays: alloc.arrays };
}

const none = { vectors: 0, colors: 0, arrays: 0 };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Mid-fight state: cables out, maces swinging, a parry up, sparks and debris flying. */
function fight() {
  vi.useFakeTimers();
  const dom = installFakeDom();
  const w = makeWorld(['strider', 'anvil', 'valkyrie']);
  placeBot(w, 0, [0, 6, 0], [3, 1, -12]);
  placeBot(w, 1, [4, 6, -14], [-2, 0, 5]);
  placeBot(w, 2, [-8, 5, -25]);
  const b = w.bots;
  b[0].grapple.phase = 'latched';
  b[0].grapple.targetBot = 1;
  b[1].grapple.phase = 'flying';
  b[1].grapple.hookPos.set(10, 9, -30);
  b[2].grapple.phase = 'latched';
  b[2].grapple.targetBot = NO_BOT;
  b[2].grapple.point.set(-20, 30, -40);
  b[0].mace.phase = 'swing';
  b[1].mace.phase = 'charging';
  b[1].mace.charge = 0.6;
  b[2].parryTimer = 0.2;
  b[1].instability = 120;
  b[2].heat = 70;
  const scene = new Scene();
  const views = new BotViews(w, scene);
  const fx = new Fx(w);
  const rig = new CameraRig(16 / 9);
  const hud = new Hud(dom.document.body.appendChild(new FakeElement('div')) as unknown as HTMLElement);
  views.sync();
  const point = new Vector3(2, 6, -7);
  const events: SimEvent[] = [
    { type: 'hit', attacker: 0, target: 1, point, dir: new Vector3(0, 0.3, -1).normalize(), speedMph: 95, instabilityGain: 30, instability: 150, knockback: 20, hitstop: 0.1, shockwave: true },
    { type: 'clash', a: 0, b: 1, point },
    { type: 'parry', defender: 2, attacker: 0, point },
    { type: 'cableSnap', defender: 1, attacker: 0, point },
    { type: 'barrierBreak', collider: 0, point, normal: new Vector3(1, 0, 0), speedMph: 90 },
    { type: 'wallImpact', bot: 0, point, normal: new Vector3(0, 1, 0), speedMph: 50 },
    { type: 'grappleLatch', bot: 0, point },
    { type: 'coolantVent', bot: 2 },
    { type: 'overheat', bot: 1 },
    { type: 'ringOut', bot: 2, by: 0, point, speedMph: 80 },
  ] as unknown as SimEvent[];
  const frame = (dt: number) => {
    views.update(0.5, dt);
    fx.update(dt);
    rig.update(dt, w, 0, views.renderPosOf(0));
    hud.update(dt, w, 0, rig.camera, 1, views.renderPosOf);
  };
  return { w, views, fx, rig, hud, events, frame };
}

describe('render hot paths (render-per-frame-allocations)', () => {
  it('a frame allocates no vectors or colours, with cables, maces, sparks and debris all live', () => {
    const f = fight();
    for (const e of f.events) f.fx.handle(e);
    for (let i = 0; i < 5; i++) f.frame(1 / 60); // warm-up: lazily built HUD labels etc.
    expect(count(() => {
      for (let i = 0; i < 120; i++) f.frame(1 / 144);
    })).toEqual(none);
  });

  it('impact effects write straight into their pools: no vectors, colours or temporary arrays per event', () => {
    const f = fight();
    f.frame(1 / 60);
    expect(count(() => {
      for (let i = 0; i < 20; i++) for (const e of f.events) f.fx.handle(e);
    })).toEqual(none);
  });

  it('the sparring dummies (every behaviour) allocate nothing per tick', () => {
    for (const behavior of DUMMY_BEHAVIORS) {
      const s = new Sandbox();
      s.behavior = behavior;
      s.beforeStep();
      // Ticks through a few boost cycles; only the dummy driving is counted (the sim has its own budget).
      let vectors = 0;
      for (let i = 0; i < 720; i++) {
        vectors += count(() => s.beforeStep()).vectors;
        s.world.step(s.intents);
      }
      expect(vectors, behavior).toBe(0);
    }
  });

  it('a frame with wrapped cables (an arc round a pillar, a bend over a box edge) allocates nothing', () => {
    const w = woundWorld();
    expect(w.bots.map((b) => b.grapple.pivots.map((p) => p.kind))).toEqual([[1], [0]]);
    const views = new BotViews(w, new Scene());
    views.sync();
    const frame = (dt: number) => views.update(0.5, dt);
    for (let i = 0; i < 3; i++) frame(1 / 60); // warm-up: the segment pool grows to fit the polyline
    expect(count(() => {
      for (let i = 0; i < 120; i++) frame(1 / 144);
    })).toEqual(none);
  });

  it('wrap sparks write straight into the spark pool', () => {
    vi.useFakeTimers();
    installFakeDom();
    const w = woundWorld(1);
    const fx = new Fx(w);
    const live = () => (fx as unknown as { sparkLife: Float32Array }).sparkLife.filter((l) => l > 0).length;
    const point = new Vector3(3.54, 10, 0);
    const wrap = { type: 'cableWrap', bot: 0, collider: 0, point, wrapped: true } as SimEvent;
    fx.update(1 / 60);
    fx.handle(wrap);
    expect(live()).toBe(4); // a third of the latch burst
    fx.handle({ ...wrap, wrapped: false } as SimEvent);
    expect(live()).toBe(4); // coming off makes no sparks
    expect(count(() => {
      for (let i = 0; i < 50; i++) fx.handle(wrap);
      fx.update(1 / 60);
    })).toEqual(none);
  });
});

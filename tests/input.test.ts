import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerController } from '../src/game/playerController';
import { Sandbox } from '../src/game/sandbox';
import { SimLoop } from '../src/game/simLoop';
import { InputManager } from '../src/input/inputManager';
import { CameraRig } from '../src/render/cameraRig';
import { NO_BOT } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import { FakeElement, installFakeDom } from './fakeDom';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The real client input path (InputManager → SimLoop → World) on a fake DOM, pointer locked. */
function makeClient() {
  const dom = installFakeDom();
  const canvas = dom.document.body.appendChild(new FakeElement('canvas'));
  dom.document.pointerLockElement = canvas;
  const sandbox = new Sandbox();
  sandbox.behavior = 'idle';
  const world = sandbox.world;
  const rig = new CameraRig(16 / 9);
  rig.yaw = world.bots[0].yaw;
  const input = new InputManager(canvas as unknown as HTMLElement);
  const controller = new PlayerController(world, sandbox.playerId, rig);
  const loop = new SimLoop(input, rig, controller, sandbox);
  const events: SimEvent[] = [];
  world.on((e) => events.push(e));
  const frame = (dt: number) => {
    const steps = loop.frame(dt);
    rig.update(dt, world, 0, world.bots[0].pos);
    return steps;
  };
  const key = (type: 'keydown' | 'keyup', code: string) => dom.fire(dom.document.body, type, { code, repeat: false });
  const mouse = (type: 'mousedown' | 'mouseup', button: number) => dom.fire(type === 'mousedown' ? canvas : dom.document.body, type, { button });
  return { dom, canvas, sandbox, world, rig, input, loop, events, frame, key, mouse };
}

describe('input taps (sub-frame-taps-lost-high-refresh)', () => {
  it('a press and release inside one frame still reaches the sim on a 240 Hz display', () => {
    const c = makeClient();
    const dt = 1 / 240;
    for (let i = 0; i < 60; i++) c.frame(dt);
    let dashes = 0;
    let swings = 0;
    let zeroTickTaps = 0;
    const taps = 8;
    for (let k = 0; k < taps; k++) {
      c.sandbox.resetAll();
      // Odd/even settle counts put the tap before frames of both phases:
      // at 240 Hz every other frame runs no 120 Hz tick.
      for (let i = 0; i < 60 + (k % 2); i++) c.frame(dt);
      c.events.length = 0;
      // Trackpad tap-to-click and a very fast key tap: down and up in the same gap.
      c.key('keydown', 'KeyC');
      c.key('keyup', 'KeyC');
      c.mouse('mousedown', 0);
      c.mouse('mouseup', 0);
      if (c.frame(dt) === 0) zeroTickTaps++;
      for (let i = 0; i < 90; i++) c.frame(dt);
      if (c.events.some((e) => e.type === 'jet' && e.bot === 0 && e.kind === 'dash')) dashes++;
      if (c.events.some((e) => e.type === 'maceSwing' && e.bot === 0)) swings++;
    }
    expect(zeroTickTaps).toBeGreaterThan(0);
    expect(dashes).toBe(taps);
    expect(swings).toBe(taps);
  });

  it('a held press is not repeated: one swing per press, released when the key comes up', () => {
    const c = makeClient();
    const dt = 1 / 240;
    for (let i = 0; i < 60; i++) c.frame(dt);
    c.events.length = 0;
    c.mouse('mousedown', 0);
    for (let i = 0; i < 6; i++) c.frame(dt);
    expect(c.sandbox.intents[0].mace).toBe(true);
    c.mouse('mouseup', 0);
    for (let i = 0; i < 6; i++) c.frame(dt);
    expect(c.sandbox.intents[0].mace).toBe(false);
    expect(c.events.filter((e) => e.type === 'maceSwing' && e.bot === 0)).toHaveLength(1);
  });

  it('a lock tap toggles the soft lock exactly once, even across frames that run no tick (lock latch is per frame)', () => {
    for (const phase of [0, 1]) {
      const c = makeClient();
      const dt = 1 / 240;
      for (let i = 0; i < 60 + phase; i++) c.frame(dt);
      expect(c.rig.lockTarget).toBe(NO_BOT);
      c.key('keydown', 'KeyT');
      c.key('keyup', 'KeyT');
      for (let i = 0; i < 4; i++) c.frame(dt);
      expect(c.rig.lockTarget).not.toBe(NO_BOT);
      vi.unstubAllGlobals();
    }
  });
});

describe('stuck keys (stuck-key-lil-gui-keyup)', () => {
  /** A focused tuning-panel control: lil-gui stops key events on its controller element. */
  function panelControl(c: ReturnType<typeof makeClient>) {
    const control = c.dom.document.body.appendChild(new FakeElement('button'));
    for (const type of ['keydown', 'keyup']) control.addEventListener(type, (e) => e.stopPropagation());
    return control;
  }
  const moving = (c: ReturnType<typeof makeClient>) => c.sandbox.intents[0].move.length() > 0;
  const settle = (c: ReturnType<typeof makeClient>) => {
    for (let i = 0; i < 4; i++) c.frame(1 / 60);
  };

  it('a key released while a panel control has focus is still released', () => {
    const c = makeClient();
    const control = panelControl(c);
    c.key('keydown', 'KeyW');
    settle(c);
    expect(moving(c)).toBe(true);
    c.dom.fire(control, 'keyup', { code: 'KeyW' });
    settle(c);
    expect(moving(c)).toBe(false);
  });

  it('typing into a panel field does not drive the bot (keydown stays in the bubble phase)', () => {
    const c = makeClient();
    const control = panelControl(c);
    c.dom.fire(control, 'keydown', { code: 'KeyW', repeat: false });
    settle(c);
    expect(moving(c)).toBe(false);
  });

  it('losing window focus releases held keys and mouse buttons', () => {
    const c = makeClient();
    c.key('keydown', 'KeyW');
    c.mouse('mousedown', 0);
    settle(c);
    expect(moving(c)).toBe(true);
    expect(c.sandbox.intents[0].mace).toBe(true);
    c.dom.fire(c.dom.window, 'blur');
    settle(c);
    expect(moving(c)).toBe(false);
    expect(c.sandbox.intents[0].mace).toBe(false);
  });

  it('hiding the tab releases held keys and mouse buttons; becoming visible does not', () => {
    const c = makeClient();
    c.key('keydown', 'KeyW');
    c.mouse('mousedown', 2);
    settle(c);
    c.dom.fire(c.dom.document, 'visibilitychange');
    settle(c);
    expect(moving(c)).toBe(true);
    expect(c.sandbox.intents[0].grapple).toBe(true);
    c.dom.document.visibilityState = 'hidden';
    c.dom.fire(c.dom.document, 'visibilitychange');
    settle(c);
    expect(moving(c)).toBe(false);
    expect(c.sandbox.intents[0].grapple).toBe(false);
  });
});

describe('browser shortcuts (ui-keys-ignore-modifiers)', () => {
  const settle = (c: ReturnType<typeof makeClient>) => {
    for (let i = 0; i < 4; i++) c.frame(1 / 60);
  };
  const keydown = (c: ReturnType<typeof makeClient>, code: string, mods: Record<string, boolean> = {}) =>
    c.dom.fire(c.dom.document.body, 'keydown', { code, repeat: false, ...mods });

  it('Ctrl, Cmd and Alt shortcuts reach the browser: no UI action, no game input, no preventDefault', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      const c = makeClient();
      let resets = 0;
      let chassis = 0;
      c.input.onUiKey('KeyR', () => resets++);
      c.input.onUiKey('Digit1', () => chassis++);
      const reload = keydown(c, 'KeyR', { [mod]: true }); // Ctrl+R / Cmd+R: reload
      const tab = keydown(c, 'Digit1', { [mod]: true }); // Ctrl+1 / Cmd+1: first tab
      const jump = keydown(c, 'Space', { [mod]: true });
      settle(c);
      expect(resets, mod).toBe(0);
      expect(chassis, mod).toBe(0);
      expect([reload.defaultPrevented, tab.defaultPrevented, jump.defaultPrevented], mod).toEqual([false, false, false]);
      expect(c.sandbox.intents[0].jet, mod).toBe(false);
    }
  });

  it('a key first pressed under Ctrl works once Ctrl is released (its auto-repeat picks it up)', () => {
    const c = makeClient();
    let resets = 0;
    c.input.onUiKey('KeyR', () => resets++);
    c.dom.fire(c.dom.document.body, 'keydown', { code: 'ControlLeft', ctrlKey: true, repeat: false });
    keydown(c, 'KeyW', { ctrlKey: true });
    settle(c);
    expect(c.sandbox.intents[0].move.length()).toBe(0); // the shortcut is left to the browser
    c.dom.fire(c.dom.document.body, 'keyup', { code: 'ControlLeft' });
    for (let i = 0; i < 4; i++) {
      c.dom.fire(c.dom.document.body, 'keydown', { code: 'KeyW', repeat: true });
      c.dom.fire(c.dom.document.body, 'keydown', { code: 'KeyR', repeat: true }); // a UI key never repeats
      settle(c);
    }
    expect(c.sandbox.intents[0].move.length()).toBeGreaterThan(0.9);
    expect(resets).toBe(0);
  });

  it('releasing Cmd releases held keys: macOS sends no keyup for a key let go while Cmd is down', () => {
    const c = makeClient();
    for (let i = 0; i < 120; i++) c.frame(1 / 60);
    c.key('keydown', 'KeyW');
    for (let i = 0; i < 30; i++) c.frame(1 / 60);
    expect(c.sandbox.intents[0].move.length()).toBeGreaterThan(0.9);
    c.dom.fire(c.dom.document.body, 'keydown', { code: 'MetaLeft', metaKey: true, repeat: false });
    // W is let go here, but the browser sends no keyup for it.
    c.dom.fire(c.dom.document.body, 'keyup', { code: 'MetaLeft' });
    settle(c);
    expect(c.sandbox.intents[0].move.length()).toBe(0);
  });

  it('Shift is the dodge key, so Shift combinations still play, and plain keys still work', () => {
    const c = makeClient();
    let resets = 0;
    c.input.onUiKey('KeyR', () => resets++);
    const r = keydown(c, 'KeyR');
    expect(resets).toBe(1);
    expect(r.defaultPrevented).toBe(true);
    keydown(c, 'ShiftLeft', { shiftKey: true });
    keydown(c, 'KeyW', { shiftKey: true });
    settle(c);
    expect(c.sandbox.intents[0].dodge).toBe(true);
    expect(c.sandbox.intents[0].move.length()).toBeGreaterThan(0);
  });
});

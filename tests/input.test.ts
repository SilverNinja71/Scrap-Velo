import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerController } from '../src/game/playerController';
import { Sandbox } from '../src/game/sandbox';
import { SimLoop } from '../src/game/simLoop';
import { CONTROL_HINTS, KEYBOARD, STICKY_KEYS_HINT } from '../src/input/bindings';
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

describe('browser defaults on game keys', () => {
  it('Space, Tab and the arrows never scroll or move focus, auto-repeats of a held key included', () => {
    const c = makeClient();
    for (const code of ['Tab', 'Space', 'ArrowUp']) {
      expect(c.dom.fire(c.dom.document.body, 'keydown', { code, repeat: false }).defaultPrevented, code).toBe(true);
      // Held: the browser auto-repeats the keydown, which must not walk focus into the tuning panel.
      expect(c.dom.fire(c.dom.document.body, 'keydown', { code, repeat: true }).defaultPrevented, `${code} repeat`).toBe(true);
      c.key('keyup', code);
    }
    // Other keys keep their browser behaviour.
    expect(c.dom.fire(c.dom.document.body, 'keydown', { code: 'KeyW', repeat: true }).defaultPrevented).toBe(false);
  });
});

describe('input taps (sub-frame-taps-lost-high-refresh)', () => {
  it('a press and release inside one frame still reaches the sim on a 240 Hz display', () => {
    const c = makeClient();
    const dt = 1 / 240;
    for (let i = 0; i < 60; i++) c.frame(dt);
    let boosts = 0;
    let jumps = 0;
    let zeroTickTaps = 0;
    const taps = 8;
    for (let k = 0; k < taps; k++) {
      c.sandbox.resetAll();
      // Odd/even settle counts put the tap before frames of both phases:
      // at 240 Hz every other frame runs no 120 Hz tick.
      for (let i = 0; i < 60 + (k % 2); i++) c.frame(dt);
      c.events.length = 0;
      // Very fast key taps: down and up in the same gap.
      c.key('keydown', 'ShiftLeft');
      c.key('keyup', 'ShiftLeft');
      c.key('keydown', 'Space');
      c.key('keyup', 'Space');
      if (c.frame(dt) === 0) zeroTickTaps++;
      for (let i = 0; i < 90; i++) c.frame(dt);
      if (c.events.some((e) => e.type === 'jet' && e.bot === 0 && e.kind === 'boost')) boosts++;
      if (c.events.some((e) => e.type === 'jet' && e.bot === 0 && (e.kind === 'jump' || e.kind === 'burst'))) jumps++;
    }
    expect(zeroTickTaps).toBeGreaterThan(0);
    expect(boosts).toBe(taps);
    expect(jumps).toBe(taps);
  });

  it('a held press is not repeated: one quick-boost per press, however long Shift is held', () => {
    const c = makeClient();
    const dt = 1 / 240;
    for (let i = 0; i < 60; i++) c.frame(dt);
    c.events.length = 0;
    c.key('keydown', 'ShiftLeft');
    // Held well past the boost cooldown: still one boost.
    for (let i = 0; i < 240; i++) c.frame(dt);
    expect(c.sandbox.intents[0].boost).toBe(true);
    c.key('keyup', 'ShiftLeft');
    for (let i = 0; i < 6; i++) c.frame(dt);
    expect(c.sandbox.intents[0].boost).toBe(false);
    expect(c.events.filter((e) => e.type === 'jet' && e.bot === 0 && e.kind === 'boost')).toHaveLength(1);
  });

  it('a lock tap toggles the soft lock exactly once, even across frames that run no tick (lock latch is per frame)', () => {
    for (const phase of [0, 1]) {
      const c = makeClient();
      const dt = 1 / 240;
      for (let i = 0; i < 60 + phase; i++) c.frame(dt);
      expect(c.rig.lockTarget).toBe(NO_BOT);
      c.key('keydown', 'Tab');
      c.key('keyup', 'Tab');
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

  it('losing window focus releases held keys', () => {
    const c = makeClient();
    c.key('keydown', 'KeyW');
    c.key('keydown', 'Space');
    settle(c);
    expect(moving(c)).toBe(true);
    expect(c.sandbox.intents[0].jet).toBe(true);
    c.dom.fire(c.dom.window, 'blur');
    settle(c);
    expect(moving(c)).toBe(false);
    expect(c.sandbox.intents[0].jet).toBe(false);
  });

  it('hiding the tab releases held keys; becoming visible does not', () => {
    const c = makeClient();
    c.key('keydown', 'KeyW');
    c.key('keydown', 'Space');
    settle(c);
    c.dom.fire(c.dom.document, 'visibilitychange');
    settle(c);
    expect(moving(c)).toBe(true);
    expect(c.sandbox.intents[0].jet).toBe(true);
    c.dom.document.visibilityState = 'hidden';
    c.dom.fire(c.dom.document, 'visibilitychange');
    settle(c);
    expect(moving(c)).toBe(false);
    expect(c.sandbox.intents[0].jet).toBe(false);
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

  it('Shift is the quick-boost key, so Shift combinations still play, and plain keys still work', () => {
    const c = makeClient();
    let resets = 0;
    c.input.onUiKey('KeyR', () => resets++);
    const r = keydown(c, 'KeyR');
    expect(resets).toBe(1);
    expect(r.defaultPrevented).toBe(true);
    keydown(c, 'ShiftLeft', { shiftKey: true });
    keydown(c, 'KeyW', { shiftKey: true });
    settle(c);
    expect(c.sandbox.intents[0].boost).toBe(true);
    expect(c.sandbox.intents[0].move.length()).toBeGreaterThan(0);
  });
});

describe('Phase 1 bindings: no swinging', () => {
  it('no key or mouse button reaches the grapple, winch, mace, parry, dash or dodge', () => {
    const c = makeClient();
    for (let i = 0; i < 60; i++) c.frame(1 / 60);
    const codes = ['KeyQ', 'KeyE', 'KeyC', 'KeyF', 'KeyG', 'KeyT', 'ShiftLeft', 'Space', 'KeyW', 'ControlLeft', 'AltLeft'];
    for (const code of codes) c.key('keydown', code);
    for (const b of [0, 1, 2]) c.mouse('mousedown', b);
    c.dom.fire(c.canvas, 'wheel', { deltaY: -120 });
    for (let i = 0; i < 30; i++) c.frame(1 / 60);
    const it = c.sandbox.intents[0];
    expect([it.grapple, it.mace, it.defense, it.dash, it.dodge, it.reel]).toEqual([false, false, false, false, false, 0]);
    expect(c.events.some((e) => e.type === 'grappleFire' || e.type === 'maceSwing' || e.type === 'dodge' || e.type === 'parry')).toBe(false);
    // What is bound still works.
    expect(it.jet && it.boost).toBe(true);
  });

  it('F is a second quick-boost key (Shift spam raises the Windows Sticky Keys prompt), and the help says so', () => {
    const c = makeClient();
    for (let i = 0; i < 60; i++) c.frame(1 / 60); // settle on the deck
    c.key('keydown', 'KeyF');
    c.frame(1 / 60);
    c.key('keyup', 'KeyF');
    for (let i = 0; i < 3; i++) c.frame(1 / 60);
    expect(c.events.some((e) => e.type === 'jet' && e.kind === 'boost' && e.bot === c.sandbox.playerId)).toBe(true);
    expect(KEYBOARD.actions.boost).toEqual(['ShiftLeft', 'ShiftRight', 'KeyF']);
    expect(CONTROL_HINTS.find((h) => h.action.startsWith('Quick-boost'))!.kbm).toBe('Shift / F');
    expect(STICKY_KEYS_HINT).toMatch(/Sticky Keys/);
  });
});

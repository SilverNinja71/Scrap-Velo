import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wireShell } from '../src/game/shell';
import { InputManager } from '../src/input/inputManager';
import { Hud } from '../src/render/hud';
import { Sfx } from '../src/render/sfx';
import { FakeElement, allByClass, findByClass, installFakeDom } from './fakeDom';

/**
 * Web Audio stand-in. Browsers only let a context run if it is created or
 * resumed inside a user gesture (keydown, pointerdown, click); a gamepad
 * button is not one. Every context here starts as the gesture-made kind.
 */
class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  state: 'suspended' | 'running' | 'closed' = 'running';
  sampleRate = 48000;
  currentTime = 0;
  destination = {};
  resumes = 0;
  constructor() {
    FakeAudioContext.made.push(this);
  }
  resume(): Promise<void> {
    this.resumes++;
    this.state = 'running';
    return Promise.resolve();
  }
  createDynamicsCompressor() {
    return { threshold: { value: 0 }, ratio: { value: 0 }, connect: <T>(n: T) => n };
  }
  createGain() {
    return { gain: { value: 0 }, connect: <T>(n: T) => n };
  }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
}

const soundOn = () => FakeAudioContext.made.length === 1 && FakeAudioContext.made[0].state === 'running';

function makeShell() {
  const dom = installFakeDom();
  dom.window.AudioContext = FakeAudioContext;
  const overlay = dom.document.body.appendChild(new FakeElement('div'));
  const app = dom.document.body.appendChild(new FakeElement('div'));
  const canvas = app.appendChild(new FakeElement('canvas'));
  // A tuning-panel control: lil-gui stops key events on its inputs.
  const panelField = dom.document.body.appendChild(new FakeElement('input'));
  panelField.addEventListener('keydown', (e) => e.stopPropagation());
  const input = new InputManager(canvas as unknown as HTMLElement);
  const hud = new Hud(app as unknown as HTMLElement);
  const sfx = new Sfx();
  wireShell({ overlay: overlay as unknown as HTMLElement, input, hud, sfx });
  const help = findByClass(app, 'help')!;
  const feed = () => allByClass(app, 'feed-line').map((l) => l.textContent);
  return { dom, overlay, app, canvas, panelField, input, hud, sfx, help, feed };
}

beforeEach(() => {
  FakeAudioContext.made = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('controller-only start (controller-only-shell-gaps)', () => {
  it('control: pointer lock hides the start card and the help panel; releasing it brings the card back', () => {
    const s = makeShell();
    expect(s.help.classList.contains('hidden')).toBe(false);
    s.dom.document.pointerLockElement = s.canvas;
    s.dom.fire(s.dom.document, 'pointerlockchange');
    expect(s.overlay.classList.contains('hidden')).toBe(true);
    expect(s.help.classList.contains('hidden')).toBe(true);
    s.dom.document.pointerLockElement = null;
    s.dom.fire(s.dom.document, 'pointerlockchange');
    expect(s.overlay.classList.contains('hidden')).toBe(false);
  });

  it('connecting a controller clears the start card and the help panel, and says how to get sound', () => {
    const s = makeShell();
    s.dom.fire(s.dom.window, 'gamepadconnected');
    expect(s.overlay.classList.contains('hidden')).toBe(true);
    expect(s.help.classList.contains('hidden')).toBe(true);
    expect(s.feed()).toContain('Controller connected');
    // A pad button is not a user gesture, so sound is still locked.
    expect(FakeAudioContext.made).toHaveLength(0);
    expect(s.sfx.unlocked).toBe(false);
    expect(s.feed()).toContain('Click or press any key for sound');
  });

  it('no sound hint when sound is already on', () => {
    const s = makeShell();
    s.dom.fire(s.canvas, 'click');
    expect(soundOn()).toBe(true);
    s.dom.fire(s.dom.window, 'gamepadconnected');
    expect(s.feed()).toContain('Controller connected');
    expect(s.feed()).not.toContain('Click or press any key for sound');
  });

  it('any key press unlocks sound, even one a tuning-panel control swallows', () => {
    const s = makeShell();
    s.dom.fire(s.dom.window, 'gamepadconnected');
    s.dom.fire(s.panelField, 'keydown', { code: 'KeyA', repeat: false });
    expect(soundOn()).toBe(true);
    expect(s.sfx.unlocked).toBe(true);
  });

  it('Esc is not a user gesture, so it does not try to start sound; the next real key does', () => {
    const s = makeShell();
    s.dom.fire(s.dom.document.body, 'keydown', { code: 'Escape', key: 'Escape', repeat: false });
    expect(FakeAudioContext.made).toHaveLength(0);
    s.dom.fire(s.dom.document.body, 'keydown', { code: 'KeyW', key: 'w', repeat: false });
    expect(soundOn()).toBe(true);
  });

  it('a pointer press anywhere unlocks sound, not only on the canvas or the start card', () => {
    const s = makeShell();
    s.dom.fire(s.help, 'pointerdown', { button: 0, pointerType: 'mouse' });
    expect(soundOn()).toBe(true);
  });

  it('one audio context however many gestures; a suspended one is resumed by the next gesture', () => {
    const s = makeShell();
    for (let i = 0; i < 5; i++) {
      s.dom.fire(s.dom.document.body, 'keydown', { code: 'KeyW', repeat: false });
      s.dom.fire(s.dom.document.body, 'keyup', { code: 'KeyW' });
      s.dom.fire(s.canvas, 'pointerdown', { button: 0, pointerType: 'mouse' });
      s.dom.fire(s.canvas, 'click', { button: 0 });
    }
    expect(FakeAudioContext.made).toHaveLength(1);
    const ctx = FakeAudioContext.made[0];
    expect(ctx.resumes).toBe(0); // already running: nothing to do
    ctx.state = 'suspended'; // e.g. the OS took the audio device away
    expect(s.sfx.unlocked).toBe(false);
    s.dom.fire(s.dom.document.body, 'keydown', { code: 'KeyW', repeat: false });
    expect(ctx.state).toBe('running');
    expect(FakeAudioContext.made).toHaveLength(1);
  });
});

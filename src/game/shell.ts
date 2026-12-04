import type { InputManager } from '../input/inputManager';
import type { Hud } from '../render/hud';
import type { Sfx } from '../render/sfx';

export interface ShellParts {
  /** The "click to play" start card. */
  overlay: HTMLElement;
  input: InputManager;
  hud: Hud;
  sfx: Sfx;
}

/** Browser events that count as a user gesture, so audio may start in them. */
const GESTURES = ['keydown', 'pointerdown', 'click'] as const;

/** Start card, help panel and audio unlock (main.ts; kept here so tests can drive it). */
export function wireShell({ overlay, input, hud, sfx }: ShellParts): void {
  // Sound may only start inside a user gesture, and a gamepad button is not
  // one. Listen on the window in the capture phase so every key and pointer
  // press counts, including those a tuning-panel control stops.
  // Esc is not a user activation (HTML spec), so it would only make a
  // suspended context and a console warning.
  const unlock = (e: Event) => {
    if ((e as KeyboardEvent).key !== 'Escape') sfx.unlock();
  };
  for (const type of GESTURES) window.addEventListener(type, unlock, true);

  overlay.addEventListener('click', () => input.requestPointerLock());
  document.addEventListener('pointerlockchange', () => {
    overlay.classList.toggle('hidden', input.pointerLocked);
    if (input.pointerLocked) hud.toggleHelp(false);
  });
  // A controller player never takes pointer lock, so clear the start card and
  // the help panel here, and say how to get sound (pads cannot unlock it).
  window.addEventListener('gamepadconnected', () => {
    overlay.classList.add('hidden');
    hud.toggleHelp(false);
    hud.pushFeed('Controller connected');
    if (!sfx.unlocked) hud.pushFeed('Click or press any key for sound');
  });
}

import { GAMEPAD_ACTIONS, GAMEPAD_REEL_IN, KEYBOARD, PAD, type Action } from './bindings';

/** One frame of raw player input, device-agnostic. */
export interface PlayerInput {
  /** Stick space: x right, y forward. Length 0..1. */
  moveX: number;
  moveY: number;
  /** Camera look deltas in radians for this frame. */
  lookYaw: number;
  lookPitch: number;
  jet: boolean;
  dash: boolean;
  grapple: boolean;
  /** +1 reel in .. -1 pay out (analog on gamepad). */
  reel: number;
  mace: boolean;
  defense: boolean;
  dodge: boolean;
  /** Edge: toggle soft target lock this frame. */
  lockPressed: boolean;
  device: 'kbm' | 'pad';
}

const BUTTON_ACTIONS: Action[] = ['jet', 'dash', 'grapple', 'mace', 'defense', 'dodge'];

export interface InputSettings {
  mouseSensitivity: number;
  stickSensitivity: number;
  invertY: boolean;
  deadzone: number;
}

/**
 * Collects keyboard, mouse and gamepad state. Taps shorter than a frame are
 * latched so they still reach the simulation as one held tick: the latch
 * survives frames that run no tick (most frames above 120 Hz) and is only
 * dropped by `consumeTaps()` once a tick has read it.
 */
export class InputManager {
  settings: InputSettings = { mouseSensitivity: 0.0022, stickSensitivity: 3.2, invertY: false, deadzone: 0.18 };
  private down = new Set<string>();
  private latched = new Set<string>();
  /** Soft-lock tap: read at render rate, so it gets its own per-frame latch (a sim latch would toggle twice). */
  private lockTap = false;
  private mouseDX = 0;
  private mouseDY = 0;
  private wheel = 0;
  private wheelTimer = 0;
  private lastPadButtons: boolean[] = [];
  private device: 'kbm' | 'pad' = 'kbm';
  /** Keys the game shell listens to (help, debug, reset...). */
  private uiHandlers = new Map<string, () => void>();

  constructor(private readonly element: HTMLElement) {
    // keydown bubbles, so typing into a tuning-panel field never drives the
    // bot. keyup is captured: lil-gui stops it on a focused control, which
    // would leave the key held forever.
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp, true);
    element.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    element.addEventListener('wheel', this.onWheel, { passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    // No release arrives once focus is gone, so let go of everything.
    window.addEventListener('blur', this.releaseAll);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.releaseAll();
    });
  }

  /** Lets go of every held key and mouse button. */
  private releaseAll = () => {
    this.down.clear();
  };

  onUiKey(code: string, fn: () => void): void {
    this.uiHandlers.set(code, fn);
  }

  get pointerLocked(): boolean {
    return document.pointerLockElement === this.element;
  }

  requestPointerLock(): void {
    if (!this.pointerLocked) this.element.requestPointerLock?.();
  }

  private press(code: string): void {
    if (!this.down.has(code)) {
      this.latched.add(code);
      if (KEYBOARD.actions.lock.includes(code)) this.lockTap = true;
    }
    this.down.add(code);
    this.device = 'kbm';
  }

  /** Drops latched taps. Call after a frame that ran at least one sim tick: that tick saw them held. */
  consumeTaps(): void {
    this.latched.clear();
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // Browser and OS shortcuts (Ctrl+R, Ctrl+1, Cmd+W, Alt+F ...) are not game input: leave them to the
    // browser. Shift is not checked because it is the dodge key.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat) {
      // A key first pressed under a modifier only reaches us as auto-repeats once the modifier is let go:
      // take it as held now. Keys already held, and UI keys (which never repeat), are ignored.
      if (this.down.has(e.code) || this.uiHandlers.has(e.code)) return;
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
      this.press(e.code);
      return;
    }
    const ui = this.uiHandlers.get(e.code);
    if (ui) {
      ui();
      e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    this.press(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    // macOS sends no keyup for a key let go while Cmd is held, so releasing Cmd lets go of every held key
    // (a key still physically down has to be pressed again, as after losing focus).
    if (e.code === 'MetaLeft' || e.code === 'MetaRight') {
      this.releaseAll();
      return;
    }
    this.down.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.pointerLocked) {
      this.requestPointerLock();
      return;
    }
    e.preventDefault();
    this.press(`Mouse${e.button}`);
  };

  private onMouseUp = (e: MouseEvent) => {
    this.down.delete(`Mouse${e.button}`);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.pointerLocked) return;
    // Chrome can report a bogus jump (cursor warping to the corner) right after
    // pointer lock or a click. No real flick moves this far in one event.
    if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
    this.device = 'kbm';
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.wheel = -Math.sign(e.deltaY);
    this.wheelTimer = 0.12;
  };

  private held(codes: string[]): boolean {
    return codes.some((c) => this.down.has(c) || this.latched.has(c));
  }

  private readPad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected && p.mapping === 'standard') return p;
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  private dead(v: number): number {
    const dz = this.settings.deadzone;
    const a = Math.abs(v);
    return a < dz ? 0 : (Math.sign(v) * (a - dz)) / (1 - dz);
  }

  /** Reads this frame's input and clears the per-frame parts (look deltas, lock tap). */
  sample(dt: number): PlayerInput {
    const s = this.settings;
    const k = KEYBOARD;
    let mx = (this.held(k.right) ? 1 : 0) - (this.held(k.left) ? 1 : 0);
    let my = (this.held(k.forward) ? 1 : 0) - (this.held(k.back) ? 1 : 0);
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    const out: PlayerInput = {
      moveX: mx,
      moveY: my,
      lookYaw: -this.mouseDX * s.mouseSensitivity,
      lookPitch: -this.mouseDY * s.mouseSensitivity * (s.invertY ? -1 : 1),
      jet: this.held(k.actions.jet),
      dash: this.held(k.actions.dash),
      grapple: this.held(k.actions.grapple),
      reel: (this.held(k.actions.reelIn) ? 1 : 0) - (this.held(k.actions.reelOut) ? 1 : 0),
      mace: this.held(k.actions.mace),
      defense: this.held(k.actions.defense),
      dodge: this.held(k.actions.dodge),
      lockPressed: this.lockTap,
      device: this.device,
    };
    if (this.wheelTimer > 0) {
      this.wheelTimer -= dt;
      if (out.reel === 0) out.reel = this.wheel;
    }

    const pad = this.readPad();
    if (pad) {
      const ax = (i: number) => this.dead(pad.axes[i] ?? 0);
      const btn = (i: number) => !!pad.buttons[i]?.pressed;
      const lx = ax(0);
      const ly = -ax(1);
      const rx = ax(2);
      const ry = ax(3);
      const anyPad = lx || ly || rx || ry || pad.buttons.some((b) => b.pressed);
      if (anyPad) this.device = 'pad';
      if (lx || ly) {
        out.moveX = lx;
        out.moveY = ly;
        const l = Math.hypot(lx, ly);
        if (l > 1) {
          out.moveX /= l;
          out.moveY /= l;
        }
      }
      // Cubic response curve: fine aim near centre, fast turns at full tilt.
      const curve = (v: number) => v * v * v * 0.6 + v * 0.4;
      out.lookYaw += -curve(rx) * s.stickSensitivity * dt;
      out.lookPitch += -curve(ry) * s.stickSensitivity * 0.7 * dt * (s.invertY ? -1 : 1);
      for (const a of BUTTON_ACTIONS) {
        if (btn(GAMEPAD_ACTIONS[a as keyof typeof GAMEPAD_ACTIONS])) out[a as 'jet'] = true;
      }
      const lt = pad.buttons[GAMEPAD_REEL_IN]?.value ?? 0;
      if (lt > 0.1) out.reel = Math.max(out.reel, lt);
      if (btn(PAD.DPAD_DOWN)) out.reel = -1;
      const r3 = btn(GAMEPAD_ACTIONS.lock);
      if (r3 && !this.lastPadButtons[GAMEPAD_ACTIONS.lock]) out.lockPressed = true;
      this.lastPadButtons = pad.buttons.map((b) => b.pressed);
    }
    out.device = this.device;

    // Look is applied at render rate, so its deltas are per frame; latched
    // taps wait for consumeTaps().
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.lockTap = false;
    return out;
  }
}

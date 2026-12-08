/**
 * Phase 1 bindings (Master Design §4 controls table), mouse & keyboard first with controller parity.
 * Kept as data so the Phase 4 rebinding screen can edit them.
 *
 * No swinging: the magnetic grapple, its winch, the kinetic mace, the parry / EMP defence, the old dash along
 * aim and the Air-Brake Dodge have no bindings. Their sim code stays (and keeps its tests) until Phase 2
 * replaces them with arm weapons (Left / Right Click), the shoulder add-on (Q) and the Boost-Clash parry (E).
 */
export type Action = 'jet' | 'boost' | 'lock';

export interface KeyboardBindings {
  forward: string[];
  back: string[];
  left: string[];
  right: string[];
  actions: Record<Action, string[]>;
}

/** KeyboardEvent.code values, plus Mouse0/1/2 for buttons. */
export const KEYBOARD: KeyboardBindings = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  actions: {
    jet: ['Space'],
    // F is a second default: five Shift taps in a row raise the Windows Sticky Keys prompt (STICKY_KEYS_HINT).
    boost: ['ShiftLeft', 'ShiftRight', 'KeyF'],
    lock: ['Mouse1', 'Tab'],
  },
};

/** Standard Gamepad API button indices. */
export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  SELECT: 8,
  START: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

export const GAMEPAD_ACTIONS: Record<Action, number> = {
  jet: PAD.A,
  boost: PAD.B,
  lock: PAD.R3,
};

export interface ControlHint {
  action: string;
  pad: string;
  kbm: string;
}

export const CONTROL_HINTS: ControlHint[] = [
  { action: 'Thrusters (bank into turns)', pad: 'Left stick', kbm: 'W A S D' },
  { action: 'Camera / aim', pad: 'Right stick', kbm: 'Mouse' },
  { action: 'Jump / climb: tap to air-jump, hold to ascend', pad: 'A', kbm: 'Space' },
  { action: 'Quick-boost dash (25% heat): ram at speed', pad: 'B', kbm: 'Shift / F' },
  { action: 'Soft target lock (boost with no stick to dive at it)', pad: 'R3', kbm: 'Middle mouse / Tab' },
];

/** Shown under the controls: the quick-boost is spammed, and Shift spam raises a focus-stealing OS prompt. */
export const STICKY_KEYS_HINT = 'Windows: if a Sticky Keys prompt appears, choose No or turn off its shortcut (or boost with F).';

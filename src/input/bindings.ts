/**
 * Controller-first bindings with full mouse & keyboard parity (Work split 1.3).
 * Kept as data so a rebinding screen can edit them later.
 */
export type Action = 'jet' | 'dash' | 'grapple' | 'reelIn' | 'reelOut' | 'mace' | 'defense' | 'dodge' | 'lock';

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
    dash: ['KeyC'],
    grapple: ['Mouse2'],
    reelIn: ['KeyQ'],
    reelOut: ['KeyE'],
    mace: ['Mouse0'],
    defense: ['KeyF'],
    dodge: ['ShiftLeft', 'ShiftRight'],
    lock: ['Mouse1', 'KeyT'],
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

export const GAMEPAD_ACTIONS: Record<Exclude<Action, 'reelIn'>, number> = {
  jet: PAD.A,
  dodge: PAD.B,
  dash: PAD.X,
  defense: PAD.LB,
  mace: PAD.RB,
  grapple: PAD.RT,
  reelOut: PAD.DPAD_DOWN,
  lock: PAD.R3,
};

/** LT is analog: its pressure is the reel-in rate. */
export const GAMEPAD_REEL_IN = PAD.LT;

export interface ControlHint {
  action: string;
  pad: string;
  kbm: string;
}

export const CONTROL_HINTS: ControlHint[] = [
  { action: 'Thrusters', pad: 'Left stick', kbm: 'W A S D' },
  { action: 'Camera / aim', pad: 'Right stick', kbm: 'Mouse' },
  { action: 'Jump-jets (hold to hover)', pad: 'A', kbm: 'Space' },
  { action: 'Magnetic grapple (hold, release to slingshot)', pad: 'RT', kbm: 'Right mouse' },
  { action: 'Reel in / pay out', pad: 'LT / D-pad down', kbm: 'Q / E or wheel' },
  { action: 'Kinetic mace (hold to charge)', pad: 'RB', kbm: 'Left mouse' },
  { action: 'Parry / EMP Cable-Snap', pad: 'LB', kbm: 'F' },
  { action: 'Air-Brake Dodge', pad: 'B', kbm: 'Shift' },
  { action: 'Thruster dash (dive)', pad: 'X', kbm: 'C' },
  { action: 'Soft target lock', pad: 'R3', kbm: 'Middle mouse / T' },
];

import type { SocketType } from './parts';

/**
 * How each of the 36 parts looks: a recipe of stylized low-poly shapes (chamfered blocks, tapered wedges,
 * tubes, rings, faceted balls, barrel clusters, vent slats) that the render assembler (render/assembly)
 * builds, merges and paints. Plain data like parts.ts: adding a part is adding a recipe, never code.
 *
 * Units are bot radii (the assembler scales by the chassis' sim radius), +Y up, forward is -Z. A bot is
 * about 2 radii tall: the feet touch the ground at y = -1 (bot origin = the sim sphere's centre).
 *   legs      bot space; `hip` is where the core sits.
 *   core      at the hip; gives `neck`, `armL`, `armR` and `back` for the other sockets.
 *   head      at the neck.   shoulder  at the back mount (+Z is behind the bot).
 *   arm_r     at the right shoulder, authored with +X pointing away from the torso.
 *   arm_l     the same authoring (+X = away from the torso): the left socket is mirrored.
 * Finishes are the Matte-vs-Metal set: matte paint (primary, secondary), metal (frame, chrome, dark) and
 * emissive glow. `glow` is the visor (heads only): the paint scheme's glow colour, and with the thruster
 * nozzles the only finish that blooms at rest. `accent` is trim in that same colour (light strips, shield
 * rims, blade edges), `hot` plasma orange and `cool` coolant cyan: they glow but never bloom. `reactor` is
 * the core's plasma heart (cores only): trim like `hot` until its chest plate shears at 100 %, then the one
 * part of the hull that blooms. Thruster ports get a heat-coloured nozzle and plume. Budget: every
 * combination of parts stays under 4,000 triangles (tests/assembler.test.ts). In the builds the z-fight test
 * assembles, faces that face the same way, of different finishes or of one finish with one smooth-shaded,
 * share no patch over 1e-6 radii² that lies wholly within 0.002 radii of each other, which would z-fight
 * (tests/part-zfight.test.ts).
 *
 * Damage stages (Arena & Feel §2): at 50 % Instability the pauldron caps over the shoulder balls shear
 * (sh: 1); at 100 % the core's chest plate shears off a recessed reactor (the `reactor` finish), and the leg
 * guards go too (sh: 2); 150 %+ is warning arcs and smoke only, so no shape sheds then. `sh` only ever
 * marks a cover plate layered over structural shapes that stay, and every recipe stays in one piece at
 * every stage, still reaching the anchors it gives (tests/part-connectivity.test.ts).
 */
export type V3 = readonly [number, number, number];
export type ShapeKind = 'block' | 'wedge' | 'tube' | 'ring' | 'ball' | 'barrels' | 'slats';
export type Finish = 'primary' | 'secondary' | 'frame' | 'chrome' | 'dark' | 'glow' | 'accent' | 'hot' | 'cool' | 'reactor';
export type SpinAxis = 'x' | 'y' | 'z';
export type Anchor = 'hip' | 'neck' | 'armL' | 'armR' | 'back';

export interface ShapeSpec {
  k: ShapeKind;
  /**
   * block, wedge, slats: [width, height, depth]. tube: [radius, length, -] along local Y. ring: [radius,
   * thickness, -] round local Z. ball: [radius, -, -]. barrels: [barrel radius, length, circle radius] along Y.
   */
  s: V3;
  /** Centre, part space. */
  p: V3;
  /** Euler XYZ rotation, degrees. */
  r?: V3;
  f: Finish;
  /** Also place a copy mirrored across the bot's centre plane (x -> -x): pairs of legs, fins, pods. */
  mx?: boolean;
  /** wedge: scale of the front (-Z) face, [x, y]; tube: end-radius ratio at +Y (0 = cone). */
  t?: number | readonly [number, number];
  /** tube and ring sides, ball detail (0 or 1), barrel or slat count. */
  n?: number;
  /** Spins about its own local axis at `rate` rad/s (saw blades, gimbals, rotary barrels, turbines). */
  spin?: readonly [SpinAxis, number];
  /**
   * Shears off (hidden) from this Instability stage on: 1 = 50 % (pauldron caps), 2 = 100 % (core chest
   * plates, leg guards). Only on cover plates over structural shapes that stay; 150 % sheds nothing.
   */
  sh?: 1 | 2;
}

/** A thruster port: position, exhaust direction (part space) and nozzle radius. */
export interface PortSpec {
  p: V3;
  d: V3;
  s: number;
  mx?: boolean;
}

export interface PartShape {
  shapes: ShapeSpec[];
  ports?: PortSpec[];
  anchors?: Partial<Record<Anchor, V3>>;
  /** Hovers free of its mount on purpose (the repair drone), so it is exempt from the connectivity test. */
  free?: true;
}

/** Where a socket attaches, and anchors used when a part gives none. */
export const SOCKET_ANCHOR: Record<SocketType, Anchor | null> = {
  legs: null,
  core: 'hip',
  head: 'neck',
  arm_l: 'armL',
  arm_r: 'armR',
  shoulder: 'back',
};
export const DEFAULT_ANCHORS: Record<Anchor, V3> = {
  hip: [0, -0.14, 0],
  neck: [0, 0.78, 0],
  armL: [-0.56, 0.54, 0],
  armR: [0.56, 0.54, 0],
  back: [0, 0.56, 0.32],
};

type Opts = Omit<ShapeSpec, 'k' | 's' | 'p' | 'f'>;
const block = (s: V3, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'block', s, p, f, ...o });
const wedge = (s: V3, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'wedge', s, p, f, ...o });
const tube = (radius: number, length: number, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'tube', s: [radius, length, 0], p, f, ...o });
const ring = (radius: number, thick: number, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'ring', s: [radius, thick, 0], p, f, ...o });
const ball = (radius: number, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'ball', s: [radius, 0, 0], p, f, ...o });
const barrels = (s: V3, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'barrels', s, p, f, ...o });
const slats = (s: V3, p: V3, f: Finish, o: Opts = {}): ShapeSpec => ({ k: 'slats', s, p, f, ...o });

/** Tube axes: along Z (forward/back) and along X (sideways). */
const ALONG_Z: V3 = [90, 0, 0];
const FORWARD: V3 = [-90, 0, 0];
const ALONG_X: V3 = [0, 0, 90];

/**
 * Shoulder ball and upper-arm strut every arm hangs from (data shared by all twelve arms), under a pauldron
 * cap in the arm's paint that shears at 50 % and bares the frame.
 */
const shoulderJoint = (paint: Finish = 'primary'): ShapeSpec[] => [
  ball(0.1, [0.05, 0, 0], 'frame'),
  block([0.12, 0.3, 0.14], [0.1, -0.16, 0.02], 'frame'),
  block([0.24, 0.09, 0.26], [0.07, 0.09, 0], paint, { r: [0, 0, -18], sh: 1 }),
];
/** A frame axle from the torso out to the arm anchor at (±x, y, 0): what each shoulder ball turns on. */
const shoulderAxle = (from: number, x: number, y: number, radius = 0.06): ShapeSpec =>
  tube(radius, x + 0.01 - from, [(from + x + 0.01) / 2, y, 0], 'frame', { r: ALONG_X, n: 6, mx: true });
/** Short neck stub every head sits on. */
const neckStub = (f: Finish = 'frame'): ShapeSpec => tube(0.07, 0.12, [0, 0.05, 0], f, { n: 6 });

export const PART_SHAPES: Record<string, PartShape> = {
  // ==================== HEADS ====================
  head_strider_visor: {
    shapes: [
      neckStub(),
      block([0.36, 0.26, 0.34], [0, 0.22, 0], 'primary'),
      wedge([0.38, 0.08, 0.18], [0, 0.32, -0.1], 'secondary', { t: [0.8, 0.5] }),
      block([0.3, 0.05, 0.04], [0, 0.22, -0.17], 'glow'),
      wedge([0.28, 0.08, 0.14], [0, 0.1, -0.105], 'frame', { t: [0.7, 0.8] }),
      tube(0.014, 0.28, [0.17, 0.38, 0.08], 'frame', { r: [-15, 0, -14], t: 0.4, n: 4, mx: true }),
    ],
  },
  head_saw_crest: {
    shapes: [
      tube(0.055, 0.2, [0, 0.08, 0.02], 'chrome', { n: 6 }),
      tube(0.025, 0.18, [0.07, 0.1, 0.05], 'frame', { n: 5, r: [0, 0, -12] }),
      block([0.26, 0.18, 0.3], [0, 0.24, 0], 'primary'),
      // Low on the face, clear of the teeth's sweep (0.25 round the blade's hub).
      block([0.18, 0.04, 0.03], [0, 0.19, -0.15], 'glow'),
      block([0.06, 0.12, 0.2], [0, 0.36, 0.02], 'frame'),
      // The blade: a round body that looks the same spinning or not, ringed by nine teeth (three spinning
      // triangles 40° apart) turning slowly enough to read even at 30 fps (a 12-gon at 22 rad/s strobed).
      tube(0.2, 0.035, [0, 0.46, -0.06], 'chrome', { r: ALONG_X, n: 12 }),
      tube(0.25, 0.025, [0, 0.46, -0.06], 'chrome', { r: [0, 0, 90], n: 3, spin: ['y', 8] }),
      tube(0.25, 0.025, [0, 0.46, -0.06], 'chrome', { r: [40, 0, 90], n: 3, spin: ['y', 8] }),
      tube(0.25, 0.025, [0, 0.46, -0.06], 'chrome', { r: [80, 0, 90], n: 3, spin: ['y', 8] }),
    ],
  },
  head_heavy_bunker: {
    shapes: [
      tube(0.24, 0.1, [0, 0.05, 0], 'frame', { n: 8 }),
      block([0.44, 0.28, 0.42], [0, 0.22, 0], 'primary'),
      wedge([0.38, 0.36, 0.12], [0, 0.41, 0], 'secondary', { r: [90, 0, 0], t: [0.7, 0.75] }),
      block([0.26, 0.035, 0.03], [0, 0.24, -0.215], 'glow'),
      ball(0.035, [0.2, 0.09, -0.14], 'chrome', { mx: true }),
      ball(0.035, [0.2, 0.09, 0.14], 'chrome', { mx: true }),
    ],
  },
  head_vented_aero: {
    shapes: [
      // A taller stub: the head's underside slopes up from the back.
      tube(0.07, 0.14, [0, 0.06, 0], 'frame', { n: 6 }),
      wedge([0.3, 0.2, 0.46], [0, 0.2, -0.04], 'primary', { t: [0.25, 0.45] }),
      wedge([0.04, 0.3, 0.14], [0, 0.33, 0.1], 'secondary', { r: [90, 0, 0], t: [1, 0.2] }),
      block([0.16, 0.035, 0.05], [0, 0.25, -0.12], 'glow', { r: [-20, 0, 0] }),
      slats([0.03, 0.14, 0.16], [0.15, 0.19, 0.06], 'dark', { n: 3, mx: true }),
    ],
  },
  head_arc_sensor: {
    shapes: [
      neckStub(),
      block([0.32, 0.24, 0.3], [-0.03, 0.21, 0], 'primary'),
      tube(0.045, 0.04, [0.06, 0.23, -0.16], 'glow', { r: ALONG_Z, n: 8 }),
      tube(0.034, 0.04, [-0.08, 0.2, -0.16], 'glow', { r: ALONG_Z, n: 8 }),
      block([0.12, 0.14, 0.18], [-0.21, 0.18, 0.04], 'dark'),
      tube(0.02, 0.14, [0.09, 0.38, 0.04], 'frame', { n: 5 }),
      tube(0.15, 0.04, [0.09, 0.47, 0.04], 'secondary', { r: [-70, 0, 0], t: 0.35, n: 10, spin: ['y', 2] }),
    ],
  },
  head_furnace_mask: {
    shapes: [
      neckStub('dark'),
      block([0.34, 0.28, 0.32], [0, 0.21, 0.02], 'frame'),
      wedge([0.36, 0.3, 0.12], [0, 0.2, -0.16], 'primary', { t: [0.8, 0.9] }),
      slats([0.2, 0.12, 0.04], [0, 0.15, -0.23], 'hot', { n: 3 }),
      wedge([0.08, 0.2, 0.2], [0.19, 0.14, -0.1], 'secondary', { r: [0, 0, -15], t: [0.15, 1], mx: true }),
      block([0.07, 0.03, 0.02], [0.08, 0.28, -0.225], 'glow', { mx: true }),
    ],
  },

  // ==================== CORES ====================
  core_vanguard_chassis: {
    shapes: [
      block([0.78, 0.5, 0.52], [0, 0.38, 0.02], 'frame'),
      block([0.92, 0.36, 0.16], [0, 0.5, -0.24], 'primary', { sh: 2 }),
      block([0.56, 0.24, 0.44], [0, 0.08, 0], 'secondary'),
      // Down onto the frame, so the neck stays put when the chest plate shears.
      block([0.62, 0.12, 0.42], [0, 0.68, 0], 'secondary'),
      ball(0.1, [0, 0.42, -0.22], 'reactor'),
      tube(0.08, 0.3, [0.2, 0.58, 0.36], 'dark', { r: [-60, 0, 10], t: 0.8, mx: true }),
      slats([0.04, 0.22, 0.3], [0.41, 0.36, 0.02], 'dark', { n: 3, mx: true }),
      shoulderAxle(0.37, 0.56, 0.52),
    ],
    ports: [{ p: [0.2, 0.48, 0.5], d: [0, -0.5, 1], s: 0.07, mx: true }],
    anchors: { neck: [0, 0.74, -0.02], armL: [-0.56, 0.52, 0], armR: [0.56, 0.52, 0], back: [0, 0.56, 0.28] },
  },
  core_valkyrie_feather: {
    shapes: [
      block([0.5, 0.42, 0.4], [0, 0.38, 0.04], 'frame'),
      wedge([0.62, 0.48, 0.42], [0, 0.42, -0.06], 'primary', { t: [0.6, 0.8], sh: 2 }),
      ball(0.09, [0, 0.42, -0.14], 'reactor'),
      block([0.36, 0.2, 0.3], [0, 0.1, 0], 'secondary'),
      tube(0.065, 0.56, [0, 0.4, 0.25], 'cool', { n: 8 }),
      ring(0.1, 0.025, [0, 0.26, 0.25], 'frame', { r: [90, 0, 0], n: 8 }),
      ring(0.1, 0.025, [0, 0.52, 0.25], 'frame', { r: [90, 0, 0], n: 8 }),
      wedge([0.26, 0.04, 0.5], [0.46, 0.58, 0.16], 'secondary', { r: [0, -110, -10], t: [0.3, 1], mx: true }),
      // Down onto the frame, so the neck stays put when the shell shears; its back 0.005 inside the shell's.
      block([0.4, 0.12, 0.29], [0, 0.64, 0], 'frame'),
      shoulderAxle(0.235, 0.44, 0.52),
    ],
    ports: [{ p: [0.14, 0.24, 0.32], d: [0, -0.4, 1], s: 0.06, mx: true }],
    anchors: { neck: [0, 0.7, -0.02], armL: [-0.44, 0.52, 0], armR: [0.44, 0.52, 0], back: [0, 0.54, 0.3] },
  },
  core_anvil_furnace: {
    shapes: [
      block([1.0, 0.6, 0.62], [0, 0.38, 0.02], 'frame'),
      block([1.08, 0.44, 0.68], [0, 0.44, -0.02], 'primary', { sh: 2 }),
      block([0.08, 0.66, 0.76], [0.24, 0.42, 0], 'secondary', { mx: true }),
      block([0.08, 0.6, 0.72], [0.52, 0.4, 0], 'secondary', { mx: true }),
      block([1.0, 0.08, 0.1], [0, 0.76, 0.3], 'secondary'),
      slats([0.6, 0.16, 0.4], [0, 0.06, 0], 'dark', { n: 4 }),
      // The grate's housing: holds the lower vanes and sits on the hip, its sides 0.005 or more off every hip
      // block's.
      block([0.55, 0.2, 0.3], [0, 0.03, 0.02], 'dark'),
      slats([0.36, 0.2, 0.06], [0, 0.36, -0.37], 'reactor', { n: 3 }),
      // The furnace mouth the vents sit in, bared when the shell shears.
      block([0.4, 0.24, 0.08], [0, 0.36, -0.31], 'reactor'),
      tube(0.12, 0.16, [0, 0.74, 0], 'frame', { n: 8 }),
      shoulderAxle(0.49, 0.66, 0.56, 0.07),
    ],
    ports: [{ p: [0.3, 0.0, 0.1], d: [0, -1, 0.3], s: 0.09, mx: true }],
    anchors: { neck: [0, 0.82, 0], armL: [-0.66, 0.56, 0], armR: [0.66, 0.56, 0], back: [0, 0.6, 0.33] },
  },
  core_cryo_manifold: {
    shapes: [
      tube(0.4, 0.62, [0, 0.4, 0], 'primary', { n: 10 }),
      ring(0.41, 0.03, [0, 0.2, 0], 'frame', { r: [90, 0, 0], n: 10 }),
      ring(0.41, 0.03, [0, 0.42, 0], 'frame', { r: [90, 0, 0], n: 10 }),
      ring(0.41, 0.03, [0, 0.62, 0], 'frame', { r: [90, 0, 0], n: 10 }),
      block([0.5, 0.42, 0.12], [0, 0.42, -0.36], 'secondary', { sh: 2 }),
      tube(0.12, 0.05, [0, 0.42, -0.375], 'reactor', { r: ALONG_Z, n: 8 }),
      tube(0.03, 0.5, [0.3, 0.42, -0.3], 'cool', { n: 5, mx: true }),
      tube(0.03, 0.42, [0.42, 0.4, 0.08], 'cool', { r: [0, 0, 30], n: 5, mx: true }),
      tube(0.34, 0.08, [0, 0.74, 0], 'frame', { n: 10 }),
      block([0.44, 0.18, 0.34], [0, 0.06, 0], 'frame'),
      shoulderAxle(0.36, 0.5, 0.54),
    ],
    ports: [{ p: [0.22, 0.1, 0.32], d: [0, -0.6, 0.8], s: 0.06, mx: true }],
    anchors: { neck: [0, 0.78, 0], armL: [-0.5, 0.54, 0], armR: [0.5, 0.54, 0], back: [0, 0.52, 0.38] },
  },
  core_reactor_overdrive: {
    shapes: [
      block([0.7, 0.6, 0.26], [0, 0.4, 0.18], 'frame'),
      ball(0.24, [0, 0.42, -0.06], 'reactor', { n: 1 }),
      block([0.62, 0.05, 0.08], [0, 0.24, -0.3], 'dark'),
      block([0.62, 0.05, 0.08], [0, 0.42, -0.32], 'dark'),
      block([0.62, 0.05, 0.08], [0, 0.6, -0.3], 'dark'),
      block([0.06, 0.46, 0.36], [0.32, 0.42, -0.1], 'dark', { mx: true }),
      // The plasma sphere is bare from the start, so the yoke over the neck collar (topping it by 0.005) is
      // what goes at 100 %.
      block([0.86, 0.15, 0.4], [0, 0.7, 0.04], 'primary', { sh: 2 }),
      block([0.42, 0.2, 0.32], [0, 0.06, 0.04], 'secondary'),
      tube(0.08, 0.1, [0, 0.72, 0.04], 'frame', { n: 8 }),
      shoulderAxle(0.32, 0.52, 0.56),
    ],
    ports: [{ p: [0.2, 0.3, 0.34], d: [0, -0.3, 1], s: 0.07, mx: true }],
    anchors: { neck: [0, 0.77, 0], armL: [-0.52, 0.56, 0], armR: [0.52, 0.56, 0], back: [0, 0.56, 0.31] },
  },
  core_gyro_spin: {
    shapes: [
      block([0.5, 0.48, 0.44], [0, 0.4, 0], 'frame'),
      // A gyro: the ring spins in its own plane, so it never sweeps through the axles, plate or add-ons.
      ring(0.42, 0.05, [0, 0.42, 0], 'primary', { r: [0, 90, 0], n: 14, spin: ['z', 4] }),
      ring(0.36, 0.04, [0, 0.42, 0], 'secondary', { n: 12 }),
      tube(0.08, 0.18, [0.44, 0.24, 0], 'dark', { r: ALONG_X, n: 8, mx: true }),
      block([0.5, 0.1, 0.36], [0, 0.72, 0], 'secondary'),
      block([0.4, 0.2, 0.32], [0, 0.08, 0], 'frame'),
      ball(0.1, [0, 0.42, -0.2], 'reactor'),
      block([0.3, 0.28, 0.1], [0, 0.42, -0.27], 'primary', { sh: 2 }),
      shoulderAxle(0.235, 0.54, 0.56),
    ],
    ports: [
      { p: [0.54, 0.24, 0], d: [1, 0, 0.3], s: 0.06, mx: true },
      { p: [0.14, 0.28, 0.24], d: [0, -0.3, 1], s: 0.05, mx: true },
    ],
    anchors: { neck: [0, 0.77, 0], armL: [-0.54, 0.56, 0], armR: [0.54, 0.56, 0], back: [0, 0.54, 0.22] },
  },

  // ==================== LEFT ARMS (authored +X = away from the torso; the socket mirrors) ====================
  arml_pile_bunker: {
    shapes: [
      ...shoulderJoint(),
      block([0.24, 0.22, 0.46], [0.12, -0.36, -0.12], 'primary'),
      tube(0.07, 0.36, [0.12, -0.27, -0.1], 'frame', { r: ALONG_Z, n: 8 }),
      tube(0.035, 0.3, [0.12, -0.27, -0.42], 'chrome', { r: ALONG_Z, n: 6 }),
      block([0.26, 0.24, 0.06], [0.12, -0.36, -0.38], 'secondary'),
    ],
  },
  arml_pulse_repeater: {
    shapes: [
      ...shoulderJoint(),
      block([0.2, 0.18, 0.4], [0.12, -0.34, -0.1], 'primary'),
      tube(0.035, 0.26, [0.08, -0.32, -0.38], 'frame', { r: ALONG_Z, n: 6 }),
      tube(0.035, 0.26, [0.16, -0.32, -0.38], 'frame', { r: ALONG_Z, n: 6 }),
      block([0.1, 0.12, 0.14], [0.12, -0.46, -0.04], 'dark'),
      block([0.14, 0.03, 0.2], [0.12, -0.24, -0.12], 'accent'),
    ],
  },
  arml_repulsor_shield: {
    shapes: [
      ...shoulderJoint(),
      block([0.14, 0.14, 0.32], [0.12, -0.34, -0.08], 'frame'),
      tube(0.05, 0.12, [0.2, -0.32, -0.08], 'dark', { r: ALONG_X, n: 6 }),
      tube(0.32, 0.06, [0.25, -0.3, -0.12], 'primary', { r: ALONG_X, n: 6 }),
      ring(0.3, 0.02, [0.285, -0.3, -0.12], 'accent', { r: [0, 90, 0], n: 6 }),
    ],
  },
  arml_vernier_claw: {
    shapes: [
      ...shoulderJoint(),
      wedge([0.16, 0.16, 0.36], [0.12, -0.34, -0.1], 'primary', { t: [0.7, 0.7] }),
      wedge([0.04, 0.04, 0.2], [0.07, -0.295, -0.34], 'frame', { t: [0.2, 0.2] }),
      wedge([0.04, 0.04, 0.2], [0.17, -0.295, -0.34], 'frame', { t: [0.2, 0.2] }),
      wedge([0.04, 0.04, 0.2], [0.12, -0.42, -0.33], 'frame', { t: [0.2, 0.2] }),
      tube(0.06, 0.1, [0.22, -0.32, -0.04], 'dark', { r: ALONG_X, n: 8 }),
    ],
    ports: [{ p: [0.28, -0.32, -0.04], d: [1, 0, 0], s: 0.05 }],
  },
  arml_arc_welder: {
    shapes: [
      ...shoulderJoint(),
      block([0.17, 0.17, 0.34], [0.12, -0.34, -0.06], 'frame'),
      wedge([0.22, 0.04, 0.3], [0.12, -0.24, -0.12], 'secondary', { t: [0.6, 1] }),
      wedge([0.025, 0.05, 0.24], [0.09, -0.36, -0.34], 'hot', { t: [0.3, 0.3] }),
      wedge([0.025, 0.05, 0.24], [0.15, -0.36, -0.34], 'hot', { t: [0.3, 0.3] }),
      tube(0.05, 0.18, [0.21, -0.36, 0.025], 'primary', { r: ALONG_Z, n: 8 }),
    ],
  },
  arml_scrap_flak: {
    shapes: [
      ...shoulderJoint(),
      block([0.22, 0.2, 0.34], [0.12, -0.34, -0.06], 'primary'),
      tube(0.1, 0.18, [0.12, -0.34, -0.3], 'dark', { r: FORWARD, t: 1.3, n: 8 }),
      tube(0.07, 0.1, [0.25, -0.3, -0.02], 'secondary', { r: ALONG_X, n: 8 }),
      tube(0.07, 0.1, [0.25, -0.43, -0.02], 'secondary', { r: ALONG_X, n: 8 }),
    ],
  },

  // ==================== RIGHT ARMS (+X = away from the torso) ====================
  armr_kinetic_hammer: {
    shapes: [
      ...shoulderJoint(),
      block([0.3, 0.3, 0.3], [0.13, -0.42, -0.2], 'frame'),
      block([0.32, 0.12, 0.08], [0.13, -0.4, -0.37], 'secondary'),
      block([0.31, 0.05, 0.31], [0.13, -0.32, -0.2], 'secondary'),
      tube(0.035, 0.26, [0.05, -0.27, -0.1], 'chrome', { r: [60, 0, 0], n: 6 }),
      tube(0.035, 0.26, [0.21, -0.27, -0.1], 'chrome', { r: [60, 0, 0], n: 6 }),
    ],
  },
  armr_rail_lance: {
    shapes: [
      ...shoulderJoint(),
      block([0.17, 0.16, 0.3], [0.12, -0.34, -0.02], 'primary'),
      wedge([0.035, 0.05, 0.7], [0.08, -0.34, -0.45], 'frame', { t: [0.4, 0.5] }),
      wedge([0.035, 0.05, 0.7], [0.16, -0.34, -0.45], 'frame', { t: [0.4, 0.5] }),
      ring(0.07, 0.018, [0.12, -0.34, -0.3], 'cool', { n: 8 }),
      ring(0.065, 0.018, [0.12, -0.34, -0.46], 'cool', { n: 8 }),
      ring(0.06, 0.018, [0.12, -0.34, -0.62], 'cool', { n: 8 }),
    ],
  },
  armr_rotary_slugger: {
    shapes: [
      ...shoulderJoint(),
      tube(0.13, 0.3, [0.13, -0.36, -0.12], 'dark', { r: ALONG_Z, n: 8 }),
      barrels([0.025, 0.36, 0.07], [0.13, -0.36, -0.38], 'frame', { r: FORWARD, n: 6, spin: ['y', 10] }),
      block([0.12, 0.14, 0.16], [0.25, -0.32, 0], 'primary'),
    ],
  },
  armr_blade_gauntlet: {
    shapes: [
      ...shoulderJoint(),
      wedge([0.16, 0.16, 0.36], [0.12, -0.34, -0.08], 'primary', { t: [0.8, 0.8] }),
      wedge([0.03, 0.14, 0.56], [0.19, -0.32, -0.34], 'chrome', { t: [0.15, 0.3] }),
      wedge([0.014, 0.03, 0.5], [0.19, -0.41, -0.34], 'accent', { t: [0.15, 0.3] }),
    ],
  },
  armr_ion_blaster: {
    shapes: [
      ...shoulderJoint(),
      block([0.17, 0.16, 0.44], [0.12, -0.34, -0.14], 'primary'),
      tube(0.04, 0.2, [0.12, -0.34, -0.44], 'frame', { r: ALONG_Z, n: 8 }),
      wedge([0.014, 0.08, 0.06], [0.12, -0.23, -0.06], 'cool', { t: [1, 0.5] }),
      wedge([0.014, 0.08, 0.06], [0.12, -0.23, -0.14], 'cool', { t: [1, 0.5] }),
      wedge([0.014, 0.08, 0.06], [0.12, -0.23, -0.22], 'cool', { t: [1, 0.5] }),
      tube(0.03, 0.02, [0.12, -0.34, -0.55], 'cool', { r: ALONG_Z, n: 8 }),
    ],
  },
  armr_clamp_claw: {
    shapes: [
      ...shoulderJoint(),
      block([0.2, 0.2, 0.24], [0.13, -0.36, -0.04], 'primary'),
      wedge([0.18, 0.06, 0.3], [0.13, -0.28, -0.28], 'frame', { r: [-12, 0, 0], t: [0.6, 0.6] }),
      wedge([0.18, 0.06, 0.3], [0.13, -0.46, -0.28], 'frame', { r: [12, 0, 0], t: [0.6, 0.6] }),
      block([0.14, 0.02, 0.12], [0.13, -0.31, -0.34], 'hot'),
      block([0.14, 0.02, 0.12], [0.13, -0.43, -0.34], 'hot'),
    ],
  },

  // ==================== LEGS ====================
  legs_strider_biped: {
    shapes: [
      block([0.62, 0.2, 0.42], [0, -0.2, 0], 'frame'),
      block([0.2, 0.36, 0.24], [0.2, -0.42, 0.02], 'primary', { r: [-8, 0, 0], mx: true }),
      wedge([0.2, 0.16, 0.12], [0.2, -0.6, -0.12], 'secondary', { t: [0.7, 0.6], mx: true, sh: 2 }),
      block([0.18, 0.34, 0.2], [0.2, -0.76, 0.04], 'frame', { mx: true }),
      tube(0.08, 0.24, [0.2, -0.74, 0.18], 'dark', { t: 0.8, n: 8, mx: true }),
      wedge([0.22, 0.1, 0.36], [0.2, -0.95, -0.035], 'primary', { t: [0.7, 0.6], mx: true }),
    ],
    ports: [{ p: [0.2, -0.88, 0.2], d: [0, -0.7, 0.7], s: 0.07, mx: true }],
    anchors: { hip: [0, -0.12, 0] },
  },
  legs_reverse_joint: {
    shapes: [
      block([0.54, 0.18, 0.39], [0, -0.18, 0], 'frame'),
      block([0.18, 0.34, 0.22], [0.2, -0.36, -0.08], 'primary', { r: [30, 0, 0], mx: true }),
      block([0.12, 0.38, 0.14], [0.2, -0.62, 0.06], 'frame', { r: [-35, 0, 0], mx: true }),
      tube(0.035, 0.3, [0.2, -0.5, 0.1], 'dark', { r: [-35, 0, 0], n: 5, mx: true }),
      wedge([0.06, 0.16, 0.26], [0.2, -0.8, 0.2], 'secondary', { r: [-20, 0, 0], t: [1, 0.3], mx: true, sh: 2 }),
      wedge([0.2, 0.08, 0.3], [0.2, -0.95, -0.06], 'primary', { t: [0.4, 0.6], mx: true }),
      ball(0.078, [0.2, -0.86, 0.09], 'frame', { mx: true }),
    ],
    ports: [{ p: [0.2, -0.84, 0.32], d: [0, 0, 1], s: 0.05, mx: true }],
    anchors: { hip: [0, -0.12, 0] },
  },
  legs_quad_fortress: {
    shapes: [
      block([0.7, 0.22, 0.6], [0, -0.26, 0], 'frame'),
      block([0.22, 0.18, 0.4], [0.42, -0.36, -0.3], 'primary', { r: [0, -30, -25], mx: true }),
      block([0.22, 0.18, 0.4], [0.42, -0.36, 0.3], 'primary', { r: [0, 30, -25], mx: true }),
      block([0.1, 0.5, 0.1], [0.56, -0.7, -0.4], 'frame', { r: [0, 0, -12], mx: true }),
      block([0.1, 0.5, 0.1], [0.56, -0.7, 0.4], 'frame', { r: [0, 0, -12], mx: true }),
      block([0.18, 0.08, 0.19], [0.62, -0.96, -0.44], 'dark', { mx: true }),
      block([0.18, 0.08, 0.19], [0.62, -0.96, 0.44], 'dark', { mx: true }),
      tube(0.12, 0.12, [0, -0.42, 0], 'dark', { n: 8 }),
    ],
    ports: [{ p: [0, -0.49, 0], d: [0, -1, 0], s: 0.1 }],
    anchors: { hip: [0, -0.15, 0] },
  },
  legs_hover_turbines: {
    shapes: [
      block([0.5, 0.16, 0.36], [0, -0.22, 0], 'frame'),
      block([0.22, 0.1, 0.14], [0.27, -0.36, 0], 'frame', { r: [0, 0, -20], mx: true }),
      tube(0.17, 0.605, [0.36, -0.58, 0.0275], 'primary', { r: ALONG_Z, t: 0.8, n: 10, mx: true }),
      ring(0.17, 0.035, [0.36, -0.58, -0.3], 'cool', { n: 12, mx: true }),
      // The fan's face sits 0.03 behind the intake lip (the ring) and 0.03 proud of the nacelle's front cap;
      // its rear 0.01 is sunk into the cap (no coplanar faces).
      tube(0.13, 0.04, [0.36, -0.58, -0.285], 'dark', { r: ALONG_Z, n: 6, mx: true, spin: ['y', 18] }),
      tube(0.12, 0.1, [0.36, -0.58, 0.36], 'dark', { r: ALONG_Z, n: 8, mx: true }),
      wedge([0.3, 0.06, 0.4], [0, -0.325, 0], 'secondary', { t: [0.5, 1], sh: 2 }),
    ],
    ports: [{ p: [0.36, -0.62, 0.42], d: [0, -0.6, 0.8], s: 0.1, mx: true }],
    anchors: { hip: [0, -0.14, 0] },
  },
  legs_mag_skates: {
    shapes: [
      block([0.56, 0.18, 0.38], [0, -0.2, 0], 'frame'),
      block([0.18, 0.32, 0.22], [0.19, -0.42, 0], 'primary', { mx: true }),
      block([0.14, 0.36, 0.16], [0.19, -0.72, 0.06], 'frame', { mx: true }),
      wedge([0.2, 0.16, 0.42], [0.19, -0.7, -0.06], 'secondary', { r: [-80, 0, 0], t: [0.5, 1], mx: true, sh: 2 }),
      block([0.16, 0.08, 0.3], [0.19, -0.91, 0], 'dark', { mx: true }),
      block([0.1, 0.05, 0.62], [0.19, -0.97, -0.02], 'cool', { mx: true }),
    ],
    ports: [{ p: [0.19, -0.8, 0.16], d: [0, -0.3, 1], s: 0.05, mx: true }],
    anchors: { hip: [0, -0.12, 0] },
  },
  legs_piston_stompers: {
    shapes: [
      block([0.66, 0.22, 0.44], [0, -0.2, 0], 'frame'),
      block([0.24, 0.34, 0.28], [0.23, -0.42, 0], 'primary', { mx: true }),
      tube(0.07, 0.34, [0.23, -0.7, -0.06], 'chrome', { n: 8, mx: true }),
      tube(0.04, 0.3, [0.23, -0.72, 0.1], 'chrome', { n: 6, mx: true }),
      block([0.22, 0.24, 0.26], [0.23, -0.76, 0.04], 'secondary', { mx: true }),
      block([0.32, 0.13, 0.42], [0.24, -0.935, -0.02], 'dark', { mx: true }),
      wedge([0.24, 0.16, 0.12], [0.23, -0.56, -0.16], 'primary', { t: [0.7, 0.6], mx: true, sh: 2 }),
    ],
    ports: [{ p: [0.23, -0.86, 0.24], d: [0, -0.5, 1], s: 0.06, mx: true }],
    anchors: { hip: [0, -0.12, 0] },
  },

  // ==================== SHOULDER ADD-ONS (at the back mount; +Z is behind the bot) ====================
  shoulder_micro_missiles: {
    shapes: [
      // A base plate on the back anchor, so the pod's mount sits on every core.
      block([0.28, 0.06, 0.14], [0.08, 0, 0.04], 'frame'),
      block([0.08, 0.26, 0.08], [0.18, 0.1, 0.04], 'frame', { r: [0, 0, -20] }),
      block([0.28, 0.2, 0.34], [0.28, 0.28, 0], 'primary', { r: [-15, 0, 0] }),
      block([0.24, 0.16, 0.03], [0.28, 0.3, -0.17], 'dark', { r: [-15, 0, 0] }),
      // Warning strips on the pod's face, 4 cm either side of its centre, 8 mm sunk into it.
      block([0.22, 0.03, 0.02], [0.28, 0.334, -0.197], 'hot', { r: [-15, 0, 0] }),
      block([0.22, 0.03, 0.02], [0.28, 0.257, -0.176], 'hot', { r: [-15, 0, 0] }),
    ],
  },
  shoulder_coolant_radiator: {
    shapes: [
      block([0.5, 0.12, 0.2], [0, 0.06, 0.02], 'frame'),
      wedge([0.36, 0.03, 0.26], [0.3, 0.16, 0.06], 'secondary', { r: [0, 0, 20], t: [1, 0.7], mx: true }),
      wedge([0.32, 0.03, 0.24], [0.28, 0.26, 0.06], 'secondary', { r: [0, 0, 26], t: [1, 0.7], mx: true }),
      // The spine the upper fins hang from.
      block([0.04, 0.14, 0.06], [0.2, 0.17, 0.06], 'frame', { mx: true }),
      block([0.3, 0.015, 0.04], [0.3, 0.18, 0.06], 'cool', { r: [0, 0, 20], mx: true }),
      block([0.26, 0.015, 0.04], [0.28, 0.28, 0.06], 'cool', { r: [0, 0, 26], mx: true }),
    ],
  },
  shoulder_overboost_pack: {
    shapes: [
      block([0.44, 0.1, 0.18], [0, 0.06, 0.02], 'frame'),
      tube(0.09, 0.44, [0.22, 0.16, 0.12], 'primary', { r: [70, 0, 0], t: 0.8, n: 8, mx: true }),
      tube(0.07, 0.12, [0.22, 0.1, 0.34], 'hot', { r: [70, 0, 0], t: 0.5, n: 8, mx: true }),
    ],
    ports: [{ p: [0.22, 0.07, 0.42], d: [0, -0.3, 1], s: 0.08, mx: true }],
  },
  shoulder_emp_beacon: {
    shapes: [
      block([0.2, 0.1, 0.2], [0.16, 0.05, 0.04], 'frame'),
      tube(0.05, 0.34, [0.16, 0.27, 0.04], 'frame', { n: 6 }),
      // Coils hugging the mast.
      ring(0.07, 0.02, [0.16, 0.2, 0.04], 'cool', { r: [90, 0, 0], n: 8 }),
      ring(0.07, 0.02, [0.16, 0.3, 0.04], 'cool', { r: [90, 0, 0], n: 8 }),
      ring(0.07, 0.02, [0.16, 0.4, 0.04], 'cool', { r: [90, 0, 0], n: 8 }),
      ball(0.05, [0.16, 0.46, 0.04], 'cool'),
    ],
  },
  shoulder_spike_pauldron: {
    shapes: [
      block([0.2, 0.1, 0.18], [0.305, 0.03, -0.12], 'frame'),
      wedge([0.34, 0.14, 0.4], [0.5, 0.06, -0.3], 'primary', { r: [0, 0, -25], t: [0.8, 0.6] }),
      wedge([0.06, 0.06, 0.14], [0.44, 0.18, -0.38], 'secondary', { r: [90, 0, 0], t: [0.1, 0.1] }),
      wedge([0.06, 0.06, 0.14], [0.58, 0.12, -0.3], 'secondary', { r: [90, 0, -25], t: [0.1, 0.1] }),
      wedge([0.06, 0.06, 0.14], [0.44, 0.18, -0.22], 'secondary', { r: [90, 0, 0], t: [0.1, 0.1] }),
    ],
  },
  shoulder_repair_drone: {
    free: true,
    shapes: [
      block([0.3, 0.08, 0.24], [0, 0.05, 0.04], 'frame'),
      block([0.04, 0.12, 0.2], [0.13, 0.12, 0.04], 'frame', { mx: true }),
      ball(0.1, [0, 0.28, 0.04], 'primary', { n: 1 }),
      block([0.06, 0.03, 0.03], [0, 0.29, -0.06], 'hot'),
      ring(0.13, 0.015, [0, 0.33, 0.04], 'secondary', { r: [90, 0, 0], n: 10, spin: ['z', 6] }),
    ],
  },
};

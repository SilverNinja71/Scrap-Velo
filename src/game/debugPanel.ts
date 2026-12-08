import { ARENAS, type ArenaId } from '../arenas';
import { cloneLoadout, loadoutStats, partsForSocket, SOCKETS, type MkLevel } from '../data/loadout';
import type { SocketType } from '../data/parts';
import { PRESETS } from '../data/presets';
import type { InputManager } from '../input/inputManager';
import type { ArenaView } from '../render/arenaView';
import { CAMERA_DEFAULTS, type CameraRig, type CameraTuning } from '../render/cameraRig';
import { profileOf } from '../sim/bot';
import { defaultTuning } from '../sim/tuning';
import { DUMMY_BEHAVIORS, type BuildSpec, type Sandbox } from './sandbox';

export interface DebugTargets {
  sandbox: Sandbox;
  rig: CameraRig;
  input: InputManager;
  arenaView: ArenaView;
  /** Optional getter for the active ArenaView when arenas are swapped dynamically. */
  getArenaView?: () => ArenaView;
  /** The player's build switch shared with the 1–5 keys: sim, bot model and feed. */
  setChassis: (spec: BuildSpec) => void;
  /** Optional arena switch shared with the M key. */
  setArena?: (id: ArenaId) => void;
  getShadows: () => boolean;
  setShadows: (on: boolean) => void;
  getBloom?: () => boolean;
  setBloom?: (on: boolean) => void;
  sim: { timeScale: number };
}

function cameraTuning(rig: CameraRig): CameraTuning {
  return { fovMin: rig.fovMin, fovMax: rig.fovMax, baseDistance: rig.baseDistance, lockStrength: rig.lockStrength };
}

const SOCKET_LABEL: Record<SocketType, string> = {
  head: 'Head',
  core: 'Core',
  arm_l: 'Left arm',
  arm_r: 'Right arm',
  legs: 'Legs',
  shoulder: 'Shoulder add-on',
};

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Live tuning panel (lil-gui, loaded only when opened so it never touches the first-frame budget). Every
 * Phase 1 number worth feeling out is here, plus the 6-socket assembler: pick a preset or swap any socket's
 * part and Mk level, and the bot is rebuilt (model and handling) on the spot. "Copy tuning JSON" exports
 * `{ tuning, build, camera }`; "Restore default tuning" resets the tuning and camera. Player preferences
 * (sensitivity, invert) and the build are left alone by both.
 */
export async function openDebugPanel(t: DebugTargets) {
  const { default: GUI } = await import('lil-gui');
  const gui = new GUI({ title: 'Scrap-Velo · Phase 1 tuning', width: 340 });
  const tuning = t.sandbox.world.tuning;
  const playerId = t.sandbox.playerId;
  const build = () => t.sandbox.buildOf(playerId);
  /** Rebuilds the player with one socket changed (a custom build keeps the paint it had). */
  const editLoadout = (edit: (l: ReturnType<typeof cloneLoadout>) => void) => {
    const b = build();
    const loadout = cloneLoadout(b.loadout);
    edit(loadout);
    t.setChassis({ name: 'Custom', loadout, paint: b.paint, preset: null });
  };

  // Accessors bind the build and toggles to live state, so the panel is right
  // when reopened and follows the 1–5 keys (.listen()).
  const session = {
    get player(): string {
      return build().preset ?? 'custom';
    },
    set player(id: string) {
      // 'Custom' only names an edited build (sockets or Mk changed here); picking it keeps the build as it is.
      if (id === 'custom') return;
      t.setChassis(id);
    },
    get mk(): number {
      return Math.max(...SOCKETS.map((s) => build().loadout[s].mk));
    },
    set mk(v: number) {
      editLoadout((l) => {
        for (const s of SOCKETS) l[s] = { ...l[s], mk: Math.round(v) as MkLevel };
      });
    },
    get stats(): string {
      const st = loadoutStats(build().loadout).totals;
      return `mass ${r1(st.mass)} · thrust ${r1(st.thrustPower)} · dash ${r1(st.dashImpulse)} · heat cap ${r1(st.heatCapacity)} · cool ${r1(st.coolingRate)}`;
    },
    get handling(): string {
      const p = profileOf(t.sandbox.world.bots[playerId]);
      return `top ${r1(p.maxGroundSpeed)} m/s · boost ×${r2(p.boostMult)} · heat ×${r2(p.heatGainMult)} · cool ${r1(p.coolRate)}/s · knockback ×${r2(p.knockbackTaken)} · ram ×${r2(p.ramMult)}`;
    },
    dummyBehavior: t.sandbox.behavior,
    dummyInstability: 0,
    get shadows(): boolean {
      return t.getShadows();
    },
    set shadows(on: boolean) {
      t.setShadows(on);
    },
    get bloom(): boolean {
      return t.getBloom ? t.getBloom() : true;
    },
    set bloom(on: boolean) {
      t.setBloom?.(on);
    },
    get arena(): ArenaId {
      return t.sandbox.arenaId;
    },
    set arena(id: ArenaId) {
      t.setArena?.(id);
    },
    get colliders(): boolean {
      return (t.getArenaView ? t.getArenaView() : t.arenaView).wireframeVisible;
    },
    set colliders(on: boolean) {
      (t.getArenaView ? t.getArenaView() : t.arenaView).setWireframe(on);
    },
    reset: () => t.sandbox.resetAll(),
    resetTuning: () => {
      // Copy into the existing objects: the GUI controllers hold them.
      const fresh = defaultTuning();
      for (const k of Object.keys(fresh) as (keyof typeof fresh)[]) Object.assign(tuning[k], fresh[k]);
      Object.assign(t.rig, CAMERA_DEFAULTS);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    },
    copyTuning: () => {
      const { name, loadout } = build();
      void navigator.clipboard?.writeText(JSON.stringify({ tuning, build: { name, loadout }, camera: cameraTuning(t.rig) }, null, 2));
    },
  };
  const sockets: Record<SocketType, string> = {} as Record<SocketType, string>;
  for (const socket of SOCKETS) {
    Object.defineProperty(sockets, socket, {
      enumerable: true,
      get: () => build().loadout[socket].part,
      set: (part: string) => editLoadout((l) => (l[socket] = { part, mk: l[socket].mk, evolution: null })),
    });
  }

  // Never setValue() these from code: lil-gui would re-run the build switch.
  const asm = gui.addFolder('Assembler (your bot)');
  asm.add(session, 'player', { ...Object.fromEntries(PRESETS.map((p) => [`${p.name} · ${p.role}`, p.id])), Custom: 'custom' }).name('Preset (1–5)').listen();
  for (const socket of SOCKETS) {
    const options = Object.fromEntries(partsForSocket(socket).map((p) => [p.name, p.id]));
    asm.add(sockets, socket, options).name(SOCKET_LABEL[socket]).listen();
  }
  asm.add(session, 'mk', 0, 3, 1).name('Mk level (all sockets)').listen();
  asm.add(session, 'stats').name('Part totals').listen().disable();
  asm.add(session, 'handling').name('Handling').listen().disable();

  const s = gui.addFolder('Sandbox');
  if (t.setArena) {
    const arenaOptions = Object.fromEntries(ARENAS.map((a) => [a.label, a.id]));
    s.add(session, 'arena', arenaOptions).name('Arena (M)').listen();
  }
  s.add(session, 'dummyBehavior', DUMMY_BEHAVIORS).name('Dummy behaviour').onChange((b: typeof t.sandbox.behavior) => (t.sandbox.behavior = b));
  s.add(session, 'dummyInstability', 0, 300, 1).name('Set dummy Instability %').onFinishChange((v: number) => t.sandbox.setDummyInstability(v));
  s.add(t.sim, 'timeScale', 0.05, 1.5, 0.05).name('Time scale');
  s.add(session, 'shadows');
  if (t.setBloom) s.add(session, 'bloom').name('Selective bloom');
  s.add(session, 'colliders').name('Show colliders');
  s.add(session, 'reset').name('Reset bots (R)');
  s.add(session, 'copyTuning').name('Copy tuning JSON');
  s.add(session, 'resetTuning').name('Restore default tuning');

  const m = gui.addFolder('Thrusters & heat');
  m.add(tuning.movement, 'gravity', 5, 40, 0.5);
  m.add(tuning.movement, 'groundAccel', 10, 120, 1);
  m.add(tuning.movement, 'airAccel', 0, 60, 1);
  m.add(tuning.movement, 'jumpSpeed', 0, 25, 0.5);
  m.add(tuning.movement, 'jetBurstUp', 0, 25, 0.5);
  m.add(tuning.movement, 'jetBurstHeat', 0, 40, 1);
  m.add(tuning.movement, 'jetClimbSpeed', 0, 30, 0.5).name('climb speed (m/s)');
  m.add(tuning.movement, 'jetClimbAccel', 0, 120, 1).name('climb accel (m/s²)');
  m.add(tuning.movement, 'thinAirStart', 0, 60, 1).name('thin air from (m below ceiling)');
  m.add(tuning.movement, 'thinAirEnd', 0, 40, 1).name('no lift at (m below ceiling)');
  m.add(tuning.movement, 'jetHoldHeatPerSec', 0, 60, 1);
  m.add(tuning.heat, 'overheatStall', 0, 5, 0.1);
  m.add(tuning.heat, 'coolantVentStep', 1, 100, 1).name('coolant event step %');

  const b = gui.addFolder('Quick-boost & ram');
  b.add(tuning.movement, 'boostSpeed', 10, 60, 1).name('boost speed (m/s)');
  b.add(tuning.movement, 'boostHeat', 0, 50, 1).name('boost heat %');
  b.add(tuning.movement, 'boostCooldown', 0, 1.5, 0.05).name('boost cooldown (s)');
  b.add(tuning.movement, 'boostBuffer', 0, 0.5, 0.01).name('early press buffer (s)');
  b.add(tuning.movement, 'boostWindow', 0, 1, 0.05).name('boost window (s)');
  b.add(tuning.movement, 'boostKeepPerp', 0, 1, 0.05).name('keep sideways speed');
  b.add(tuning.movement, 'boostClimb', 0, 1.5, 0.05).name('climb tilt (Space)');
  b.add(tuning.movement, 'boostGravityScale', 0, 1, 0.05).name('gravity in window');
  b.add(tuning.movement, 'boostDragScale', 0, 1, 0.05).name('drag in window');
  b.add(tuning.movement, 'boostSettle', 0, 80, 1).name('settle decel (m/s²)');
  b.add(tuning.movement, 'boostCruiseOverRun', 1, 2, 0.05).name('settle to run speed ×');
  b.add(tuning.movement, 'boostLockRange', 0, 120, 1).name('lock-aim range (m)');
  b.add(tuning.movement, 'boostLockConeDeg', 0, 180, 5).name('lock-aim stick cone (°)');
  b.add(tuning.movement, 'boostLockGravComp', 0, 1.5, 0.05).name('lock-aim lift');
  b.add(tuning.combat, 'ramMinSpeed', 0, 30, 0.5).name('ram min speed (m/s)');
  b.add(tuning.combat, 'ramSpeedOverRun', 1, 2, 0.005).name('unboosted ram at run speed ×');
  b.add(tuning.combat, 'ramMinImpact', 0, 20, 0.5).name('ram min impact (m/s)');
  b.add(tuning.combat, 'ramHitstopMax', 0, 0.15, 0.005).name('ram hit-stop cap (s)');
  b.add(tuning.combat, 'ramBoostBonusMph', 0, 40, 1).name('boost-ram bonus (mph)');
  b.add(tuning.combat, 'ramCooldown', 0, 1.5, 0.05).name('ram cooldown (s)');
  b.add(tuning.combat, 'ramClashRatio', 0, 1, 0.05).name('boost-clash speed ratio');

  const c = gui.addFolder('Momentum damage');
  c.add(tuning.combat, 'instabilityScale', 0.1, 3, 0.05);
  c.add(tuning.combat, 'instabilityExponent', 1, 2.5, 0.05);
  c.add(tuning.combat, 'knockbackBase', 0, 10, 0.5);
  c.add(tuning.combat, 'knockbackPerMph', 0.05, 0.6, 0.01);
  c.add(tuning.combat, 'knockbackGrowth', 0, 3, 0.05);
  c.add(tuning.combat, 'knockOffSpeed', 0, 40, 0.5).name('knock-off speed (m/s)');
  c.add(tuning.combat, 'targetSpeedCredit', 0, 1, 0.01).name('target speed credit');
  c.add(tuning.combat, 'hitstopAt80Mph', 0, 0.15, 0.005).name('hit-stop @80mph (s)');
  c.add(tuning.combat, 'shockwaveMph', 40, 120, 1);
  c.add(tuning.combat, 'launchLift', 0, 1, 0.05);
  c.add(tuning.combat, 'clashHitstop', 0, 0.2, 0.005);
  c.add(tuning.arena, 'barrierBreakMph', 30, 120, 1);
  c.add(tuning.combat, 'launchSpentRunFactor', 0, 3, 0.05).name('launch spent at run speed ×');

  const cam = gui.addFolder('Camera & input');
  cam.add(t.rig, 'fovMin', 50, 100, 1);
  cam.add(t.rig, 'fovMax', 60, 130, 1);
  cam.add(t.rig, 'baseDistance', 3, 14, 0.25);
  cam.add(t.rig, 'lockStrength', 0, 15, 0.5);
  cam.add(t.input.settings, 'mouseSensitivity', 0.0005, 0.006, 0.0001);
  cam.add(t.input.settings, 'stickSensitivity', 1, 8, 0.1);
  cam.add(t.input.settings, 'invertY');
  return gui;
}

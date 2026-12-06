import { ARENAS, type ArenaId } from '../arenas';
import type { InputManager } from '../input/inputManager';
import type { ArenaView } from '../render/arenaView';
import { CAMERA_DEFAULTS, type CameraRig, type CameraTuning } from '../render/cameraRig';
import { ARCHETYPES, ARCHETYPE_IDS, type ArchetypeId } from '../sim/archetypes';
import { defaultTuning } from '../sim/tuning';
import { DUMMY_BEHAVIORS, type Sandbox } from './sandbox';

/**
 * Chassis profiles as shipped. Taken when this module loads: main.ts imports
 * it statically at startup, before the panel (the only thing that edits
 * ARCHETYPES) can open, so a later edit can never leak into the "defaults".
 */
const ARCHETYPE_DEFAULTS = structuredClone(ARCHETYPES);

export interface DebugTargets {
  sandbox: Sandbox;
  rig: CameraRig;
  input: InputManager;
  arenaView: ArenaView;
  /** Optional getter for the active ArenaView when arenas are swapped dynamically. */
  getArenaView?: () => ArenaView;
  /** The player's chassis switch shared with the 1/2/3 keys: sim, bot model and feed. */
  setChassis: (a: ArchetypeId) => void;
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

/**
 * Live tuning panel (lil-gui, loaded only when opened so it never touches the
 * first-frame budget). Every Section 1 number worth feeling out is here.
 * "Copy tuning JSON" exports `{ tuning, archetypes, camera }`; "Restore
 * default tuning" resets the same three. Player preferences (sensitivity,
 * invert) are left alone by both.
 */
export async function openDebugPanel(t: DebugTargets) {
  const { default: GUI } = await import('lil-gui');
  const gui = new GUI({ title: 'Scrap-Velo · Section 1 tuning', width: 320 });
  const tuning = t.sandbox.world.tuning;
  const player = () => t.sandbox.world.bots[t.sandbox.playerId];

  // Accessors bind the chassis and toggles to live state, so the panel is
  // right when reopened and the chassis follows the 1/2/3 keys (.listen()).
  const session = {
    get player(): ArchetypeId {
      return player().archetype;
    },
    set player(a: ArchetypeId) {
      t.setChassis(a);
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
      // Copy into the existing objects: the GUI controllers and profileOf() hold them.
      const fresh = defaultTuning();
      for (const k of Object.keys(fresh) as (keyof typeof fresh)[]) Object.assign(tuning[k], fresh[k]);
      for (const id of ARCHETYPE_IDS) Object.assign(ARCHETYPES[id], ARCHETYPE_DEFAULTS[id]);
      Object.assign(t.rig, CAMERA_DEFAULTS);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    },
    copyTuning: () =>
      void navigator.clipboard?.writeText(JSON.stringify({ tuning, archetypes: ARCHETYPES, camera: cameraTuning(t.rig) }, null, 2)),
  };
  const s = gui.addFolder('Sandbox');
  // Never setValue() this from code: lil-gui would re-run the chassis switch.
  s.add(session, 'player', ARCHETYPE_IDS).name('Your chassis').listen();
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
  s.add(session, 'reset').name('Reset bots & barriers (R)');
  s.add(session, 'copyTuning').name('Copy tuning JSON');
  s.add(session, 'resetTuning').name('Restore default tuning');

  const g = gui.addFolder('Grapple & tether');
  g.add(tuning.grapple, 'range', 15, 90, 1);
  g.add(tuning.grapple, 'hookSpeed', 60, 600, 10);
  g.add(tuning.grapple, 'snapConeDeg', 0, 30, 0.5);
  g.add(tuning.grapple, 'reelInSpeed', 2, 40, 0.5);
  g.add(tuning.grapple, 'reelOutSpeed', 2, 30, 0.5);
  g.add(tuning.grapple, 'latchConversion', 0, 1, 0.05);
  g.add(tuning.grapple, 'releaseBoost', 0, 15, 0.5);
  g.add(tuning.grapple, 'slingshotWindow', 0, 2, 0.05);
  g.add(tuning.grapple, 'slingshotMinTaut', 0, 1, 0.01).name('slingshot min taut (s)');
  g.add(tuning.grapple, 'slingshotMinSweep', 0, 3, 0.05).name('slingshot min sweep (rad)');
  g.add(tuning.grapple, 'compliance', 0, 0.001, 0.00001);
  g.add(tuning.grapple, 'wrap').name('cable wrapping');
  g.add(tuning.grapple, 'wrapAutoFling').name('wrap auto-fling');
  g.add(tuning.grapple, 'wrapKeepOrbitSpeed').name('wrap keep orbit speed');
  g.add(tuning.grapple, 'wrapMinFree', 1.5, 6, 0.1).name('wrap min free (m)');
  g.add(tuning.grapple, 'wrapFlingMargin', 0, 1.5, 0.05).name('wrap fling margin (m)');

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
  c.add(tuning.combat, 'meleeAssistRange', 0, 6, 0.25);
  c.add(tuning.arena, 'barrierBreakMph', 30, 120, 1);
  c.add(tuning.arena, 'barrierRequiresLaunch');
  c.add(tuning.combat, 'launchSpentRunFactor', 0, 3, 0.05).name('launch spent at run speed ×');

  const d = gui.addFolder('Counterplay');
  d.add(tuning.defense, 'parryWindow', 0.05, 0.6, 0.01);
  d.add(tuning.defense, 'parryMissCooldown', 0, 8, 0.25);
  d.add(tuning.defense, 'parryRecoil', 0, 1.5, 0.05);
  d.add(tuning.defense, 'empWinchStun', 0, 4, 0.1);
  d.add(tuning.defense, 'dodgeHeat', 0, 50, 1);
  d.add(tuning.defense, 'dodgeSpeed', 0, 40, 1);
  d.add(tuning.combat, 'clashHitstop', 0, 0.2, 0.005);

  const m = gui.addFolder('Movement & heat');
  m.add(tuning.movement, 'gravity', 5, 40, 0.5);
  m.add(tuning.movement, 'airAccel', 0, 60, 1);
  m.add(tuning.movement, 'jetBurstUp', 0, 25, 0.5);
  m.add(tuning.movement, 'jetBurstHeat', 0, 40, 1);
  m.add(tuning.movement, 'dashSpeed', 0, 40, 1);
  m.add(tuning.heat, 'overheatStall', 0, 5, 0.1);
  m.add(tuning.heat, 'forgeHeatPerSec', 0, 100, 1);
  m.add(tuning.heat, 'railHeatPerSec', 0, 100, 1);
  m.add(tuning.heat, 'railTargetSpeed', 10, 70, 1);
  m.add(tuning.heat, 'railJumpSide', 0, 20, 0.5);
  m.add(tuning.heat, 'coolantVentStep', 1, 100, 1).name('coolant event step %');

  const cam = gui.addFolder('Camera & input');
  cam.add(t.rig, 'fovMin', 50, 100, 1);
  cam.add(t.rig, 'fovMax', 60, 130, 1);
  cam.add(t.rig, 'baseDistance', 3, 14, 0.25);
  cam.add(t.rig, 'lockStrength', 0, 15, 0.5);
  cam.add(t.input.settings, 'mouseSensitivity', 0.0005, 0.006, 0.0001);
  cam.add(t.input.settings, 'stickSensitivity', 1, 8, 0.1);
  cam.add(t.input.settings, 'invertY');

  const a = gui.addFolder('Chassis profiles').close();
  for (const id of ARCHETYPE_IDS) {
    const f = a.addFolder(ARCHETYPES[id].displayName).close();
    const p = ARCHETYPES[id];
    f.add(p, 'mass', 0.3, 3, 0.05);
    f.add(p, 'maxGroundSpeed', 5, 30, 0.5);
    f.add(p, 'heatGainMult', 0.3, 2, 0.05);
    f.add(p, 'coolRate', 0, 50, 1);
    f.add(p, 'knockbackTaken', 0.3, 2, 0.05);
    f.add(p, 'maceInstabilityMult', 0.3, 2, 0.05);
    f.add(p, 'maceKnockbackMult', 0.3, 2, 0.05);
    f.add(p, 'hitstopMult', 0.3, 2.5, 0.05);
    f.add(p, 'tetherRangeMult', 0.5, 1.5, 0.05);
  }
  return gui;
}

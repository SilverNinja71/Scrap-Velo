import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDebugPanel, type DebugTargets } from '../src/game/debugPanel';
import { Sandbox, type BuildSpec } from '../src/game/sandbox';
import type { InputManager } from '../src/input/inputManager';
import type { ArenaView } from '../src/render/arenaView';
import { CameraRig } from '../src/render/cameraRig';
import { partsForSocket, SOCKETS } from '../src/data/loadout';
import { presetById } from '../src/data/presets';
import { defaultTuning } from '../src/sim/tuning';

/** lil-gui stand-in with its real value semantics (setValue skips equal values, then onChange). */
const ui = vi.hoisted(() => {
  class Controller {
    label = '';
    changeFn: ((v: unknown) => void) | null = null;
    listening = false;
    displayed: unknown;
    constructor(
      readonly object: Record<string, unknown>,
      readonly property: string,
    ) {
      this.displayed = object[property];
    }
    name(n: string) {
      this.label = n;
      return this;
    }
    onChange(fn: (v: unknown) => void) {
      this.changeFn = fn;
      return this;
    }
    onFinishChange() {
      return this;
    }
    listen(on = true) {
      this.listening = on;
      return this;
    }
    disabled = false;
    disable(on = true) {
      this.disabled = on;
      return this;
    }
    updateDisplay() {
      this.displayed = this.object[this.property];
      return this;
    }
    setValue(v: unknown) {
      if (this.object[this.property] !== v) {
        this.object[this.property] = v;
        this.changeFn?.(v);
        this.updateDisplay();
      }
      return this;
    }
  }
  const controllers: Controller[] = [];
  class GUI {
    add(object: Record<string, unknown>, property: string) {
      const c = new Controller(object, property);
      controllers.push(c);
      return c;
    }
    addFolder() {
      return new GUI();
    }
    close() {
      return this;
    }
    controllersRecursive() {
      return controllers;
    }
    destroy() {}
  }
  return { controllers, GUI, Controller };
});
vi.mock('lil-gui', () => ({ default: ui.GUI }));

function targets(over: Partial<DebugTargets> = {}) {
  const sandbox = new Sandbox();
  const rig = new CameraRig(1);
  const input = { settings: { mouseSensitivity: 0.0022, stickSensitivity: 3.2, invertY: false, deadzone: 0.18 } } as unknown as InputManager;
  const arenaView = { setWireframe: vi.fn(), wireframeVisible: false } as unknown as ArenaView;
  const t: DebugTargets = {
    sandbox,
    rig,
    input,
    arenaView,
    sim: { timeScale: 1 },
    setChassis: vi.fn((spec: BuildSpec) => sandbox.setPlayerBuild(spec)),
    getShadows: () => true,
    setShadows: vi.fn(),
    ...over,
  };
  return t;
}

const control = (prop: string) => {
  const c = ui.controllers.find((k) => k.property === prop);
  if (!c) throw new Error(`no controller for ${prop}`);
  return c;
};

let writeText: ReturnType<typeof vi.fn>;
beforeEach(() => {
  ui.controllers.length = 0;
  writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('tuning panel assembler and toggles (debug-panel-chassis-view-stale)', () => {
  it('"Preset" goes through the same setChassis as the 1–5 keys (sim, model and feed)', async () => {
    const t = targets();
    await openDebugPanel(t);
    control('player').setValue('anvil');
    expect(t.setChassis).toHaveBeenCalledTimes(1);
    expect(t.setChassis).toHaveBeenCalledWith('anvil');
    expect(t.sandbox.buildOf(0).preset).toBe('anvil');
    expect(t.sandbox.world.bots[0].loadout).toEqual(presetById('anvil')!.loadout);
  });

  it('the preset dropdown follows switches made with the keys, and the shown preset can be picked again', async () => {
    const t = targets();
    await openDebugPanel(t);
    const c = control('player');
    expect(c.listening).toBe(true);
    t.setChassis('valkyrie'); // key 1 while the panel is open
    expect(c.object.player).toBe('valkyrie');
    c.updateDisplay(); // what listen() does every frame
    expect(c.displayed).toBe('valkyrie');
    t.setChassis('strider'); // key 2
    c.setValue('valkyrie');
    expect(t.sandbox.buildOf(0).preset).toBe('valkyrie');
  });

  it('a socket dropdown swaps one part into a Custom build that keeps the rest and the paint', async () => {
    const t = targets();
    await openDebugPanel(t);
    t.setChassis('ripper');
    const before = t.sandbox.buildOf(0);
    const head = control('head');
    expect(head.listening).toBe(true);
    expect(head.object.head).toBe(before.loadout.head.part);
    const other = partsForSocket('head').find((p) => p.id !== before.loadout.head.part)!;
    head.setValue(other.id);
    const after = t.sandbox.buildOf(0);
    expect(after.preset).toBeNull();
    expect(after.name).toBe('Custom');
    expect(after.paint).toEqual(before.paint);
    expect(after.loadout.head).toEqual({ part: other.id, mk: before.loadout.head.mk, evolution: null });
    for (const s of SOCKETS) if (s !== 'head') expect(after.loadout[s]).toEqual(before.loadout[s]);
    expect(t.sandbox.world.bots[0].loadout).toEqual(after.loadout);
    expect(control('player').object.player).toBe('custom');
  });

  it('picking "Custom" in the preset dropdown keeps the build as it is (it only names an edited build)', async () => {
    const t = targets();
    await openDebugPanel(t);
    t.setChassis('anvil');
    const c = control('player');
    c.setValue('custom');
    expect(t.setChassis).toHaveBeenCalledTimes(1); // only the switch to the Anvil
    expect(t.sandbox.buildOf(0).preset).toBe('anvil');
    expect(t.sandbox.world.bots[0].loadout).toEqual(presetById('anvil')!.loadout);
    // A custom build stays custom (and keeps its parts) too.
    control('mk').setValue(2);
    const custom = t.sandbox.buildOf(0);
    expect(custom.preset).toBeNull();
    c.setValue('custom');
    expect(t.sandbox.buildOf(0)).toBe(custom);
  });

  it('the Mk slider sets every socket, and the totals and handling readouts are read-only', async () => {
    const t = targets();
    await openDebugPanel(t);
    control('mk').setValue(3);
    for (const s of SOCKETS) expect(t.sandbox.buildOf(0).loadout[s].mk).toBe(3);
    expect(control('stats').disabled).toBe(true);
    expect(control('handling').disabled).toBe(true);
    expect(control('stats').object.stats).toMatch(/^mass /);
  });

  it('shadow and collider toggles open showing the live state', async () => {
    const t = targets({
      getShadows: () => false,
      arenaView: { setWireframe: vi.fn(), wireframeVisible: true } as unknown as ArenaView,
    });
    await openDebugPanel(t);
    expect(control('shadows').displayed).toBe(false);
    expect(control('colliders').displayed).toBe(true);
    control('shadows').setValue(true);
    expect(t.setShadows).toHaveBeenCalledWith(true);
    control('colliders').setValue(false);
    expect(t.arenaView.setWireframe).toHaveBeenCalledWith(false);
  });
});

describe('tuning export and restore (tuning-export-ignores-chassis-camera)', () => {
  it('"Copy tuning JSON" exports the tuning, the build and the camera numbers', async () => {
    const t = targets();
    await openDebugPanel(t);
    t.setChassis('anvil');
    t.sandbox.world.tuning.movement.boostSpeed = 41;
    t.rig.fovMin = 90;
    t.input.settings.mouseSensitivity = 0.004;
    (control('copyTuning').object.copyTuning as () => void)();
    const json = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(json.tuning.movement.boostSpeed).toBe(41);
    expect(json.build).toEqual({ name: presetById('anvil')!.name, loadout: presetById('anvil')!.loadout });
    expect(json.camera).toEqual({ fovMin: 90, fovMax: 105, baseDistance: 8, lockStrength: 5 });
    expect(json.archetypes).toBeUndefined();
  });

  it('"Restore default tuning" resets tuning and camera in place, and leaves the build and player preferences alone', async () => {
    const t = targets();
    await openDebugPanel(t);
    t.setChassis('ripper');
    control('head').setValue(partsForSocket('head').find((p) => p.id !== t.sandbox.buildOf(0).loadout.head.part)!.id);
    const build = t.sandbox.buildOf(0);
    const movement = t.sandbox.world.tuning.movement;
    movement.boostSpeed = 41;
    t.rig.fovMin = 90;
    t.rig.lockStrength = 12;
    t.input.settings.mouseSensitivity = 0.004;
    t.input.settings.invertY = true;
    (control('resetTuning').object.resetTuning as () => void)();
    expect(t.sandbox.world.tuning.movement).toBe(movement); // same object: the GUI holds it
    expect(movement.boostSpeed).toBe(defaultTuning().movement.boostSpeed);
    expect([t.rig.fovMin, t.rig.fovMax, t.rig.baseDistance, t.rig.lockStrength]).toEqual([75, 105, 8, 5]);
    expect(t.sandbox.buildOf(0)).toBe(build);
    expect(t.input.settings.mouseSensitivity).toBe(0.004);
    expect(t.input.settings.invertY).toBe(true);
    // The panel shows the restored numbers.
    const speed = ui.controllers.find((c) => (c.object as unknown) === movement && c.property === 'boostSpeed')!;
    expect(speed.displayed).toBe(defaultTuning().movement.boostSpeed);
  });
});

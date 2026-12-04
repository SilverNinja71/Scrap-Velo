import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDebugPanel, type DebugTargets } from '../src/game/debugPanel';
import { Sandbox } from '../src/game/sandbox';
import type { InputManager } from '../src/input/inputManager';
import type { ArenaView } from '../src/render/arenaView';
import { CameraRig } from '../src/render/cameraRig';
import { ARCHETYPES, ARCHETYPE_IDS, type ArchetypeId } from '../src/sim/archetypes';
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

/** Chassis profiles as shipped (this module loads before any test edits them). */
const PRISTINE = structuredClone(ARCHETYPES);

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
    setChassis: vi.fn((a: ArchetypeId) => sandbox.setPlayerArchetype(a)),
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
  for (const id of ARCHETYPE_IDS) Object.assign(ARCHETYPES[id], PRISTINE[id]);
  vi.unstubAllGlobals();
});

describe('tuning panel chassis and toggles (debug-panel-chassis-view-stale)', () => {
  it('"Your chassis" goes through the same setChassis as the 1/2/3 keys (sim, model and feed)', async () => {
    const t = targets();
    await openDebugPanel(t);
    control('player').setValue('anvil');
    expect(t.setChassis).toHaveBeenCalledTimes(1);
    expect(t.setChassis).toHaveBeenCalledWith('anvil');
    expect(t.sandbox.world.bots[0].archetype).toBe('anvil');
  });

  it('the dropdown follows chassis switches made with the keys, and the shown chassis can be picked again', async () => {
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
    expect(t.sandbox.world.bots[0].archetype).toBe('valkyrie');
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
  it('"Copy tuning JSON" exports the tuning, the chassis profiles and the camera numbers', async () => {
    const t = targets();
    await openDebugPanel(t);
    t.sandbox.world.tuning.grapple.range = 60;
    ARCHETYPES.anvil.mass = 2.5;
    t.rig.fovMin = 90;
    t.input.settings.mouseSensitivity = 0.004;
    (control('copyTuning').object.copyTuning as () => void)();
    const json = JSON.parse(writeText.mock.calls[0][0] as string);
    expect(json.tuning.grapple.range).toBe(60);
    expect(json.archetypes.anvil.mass).toBe(2.5);
    expect(json.archetypes.valkyrie.knockbackTaken).toBe(PRISTINE.valkyrie.knockbackTaken);
    expect(json.camera).toEqual({ fovMin: 90, fovMax: 105, baseDistance: 8, lockStrength: 5 });
  });

  it('"Restore default tuning" resets tuning, chassis and camera in place, and leaves player preferences alone', async () => {
    // An edit made before the panel ever opened (console) is still undone: defaults are taken at load.
    ARCHETYPES.valkyrie.knockbackTaken = 1.4;
    const t = targets();
    await openDebugPanel(t);
    const anvil = ARCHETYPES.anvil;
    t.sandbox.world.tuning.grapple.range = 60;
    anvil.mass = 2.5;
    t.rig.fovMin = 90;
    t.rig.lockStrength = 12;
    t.input.settings.mouseSensitivity = 0.004;
    t.input.settings.invertY = true;
    (control('resetTuning').object.resetTuning as () => void)();
    expect(t.sandbox.world.tuning.grapple.range).toBe(defaultTuning().grapple.range);
    expect(ARCHETYPES.anvil).toBe(anvil); // same object: the GUI and profileOf() hold it
    expect(ARCHETYPES).toEqual(PRISTINE);
    expect([t.rig.fovMin, t.rig.fovMax, t.rig.baseDistance, t.rig.lockStrength]).toEqual([75, 105, 8, 5]);
    expect(t.input.settings.mouseSensitivity).toBe(0.004);
    expect(t.input.settings.invertY).toBe(true);
    // The panel shows the restored numbers.
    const mass = ui.controllers.find((c) => (c.object as unknown) === anvil && c.property === 'mass')!;
    expect(mass.displayed).toBe(PRISTINE.anvil.mass);
  });
});

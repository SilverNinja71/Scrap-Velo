import type { InputManager } from '../input/inputManager';
import type { CameraRig } from '../render/cameraRig';
import { DT } from '../sim/constants';
import type { PlayerController } from './playerController';
import type { Sandbox } from './sandbox';

/** After a long hitch the backlog is dropped instead of spiralling. */
const MAX_STEPS = 10;

/**
 * Input and the fixed 120 Hz simulation, driven once per display frame by
 * main.ts. Kept out of main.ts (which needs WebGL) so tests run the real loop.
 */
export class SimLoop {
  /** Debug-panel time scale. */
  timeScale = 1;
  private accumulator = 0;

  constructor(
    private readonly input: InputManager,
    private readonly rig: CameraRig,
    private readonly controller: PlayerController,
    private readonly sandbox: Sandbox,
  ) {}

  /** Samples input, aims the camera and runs every tick `dt` covers. Returns the ticks run. */
  frame(dt: number): number {
    const world = this.sandbox.world;
    const id = this.sandbox.playerId;
    const pin = this.input.sample(dt);
    this.rig.look(pin.lookYaw, pin.lookPitch);
    if (pin.lockPressed) this.rig.toggleLock(world, id);
    this.controller.build(pin, this.sandbox.intents[id]);

    this.accumulator += dt * this.timeScale;
    let steps = 0;
    while (this.accumulator >= DT && steps < MAX_STEPS) {
      this.sandbox.beforeStep();
      world.step(this.sandbox.intents);
      this.accumulator -= DT;
      steps++;
    }
    if (steps === MAX_STEPS) this.accumulator = 0;
    // Above 120 Hz many frames run no tick; a tap sampled on one of them must
    // stay latched until a tick has seen it.
    if (steps > 0) this.input.consumeTaps();
    return steps;
  }

  /** Render interpolation between the last two ticks. */
  get alpha(): number {
    return this.accumulator / DT;
  }
}

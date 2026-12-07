import type { Object3D, Vector3 } from 'three';
import type { SimEvent } from '../sim/events';
import type { World } from '../sim/world';
import { onBotModelLoaded, preloadBotModels } from './botModels';
import { BotView, type PlateShearHook } from './botView';

/** One BotView per bot, kept in step with the sim (main.ts owns one). Views get the arena for wrapped cables. */
export class BotViews {
  private views: BotView[] = [];
  private unsubModels: (() => void) | null = null;

  constructor(
    private world: World,
    private readonly parent: Object3D,
    private readonly onPlateShear: PlateShearHook | null = null,
  ) {
    preloadBotModels();
    this.unsubModels = onBotModelLoaded((arch) => {
      for (const v of this.views) {
        if (v && v.archetypeId === arch) v.attachGlbIfReady();
      }
    });
  }

  /** Rebinds to a fresh World when switching arenas, freeing previous views cleanly. */
  setWorld(world: World): void {
    this.dispose();
    this.world = world;
    this.sync();
  }

  /** Builds missing views and rebuilds any whose bot changed chassis. */
  sync(): void {
    const bots = this.world.bots;
    for (let i = 0; i < bots.length; i++) {
      const v = this.views[i];
      if (v && v.archetypeId === bots[i].archetype) continue;
      v?.dispose(this.parent);
      this.views[i] = new BotView(bots[i], this.world.arena, this.onPlateShear);
      this.views[i].addTo(this.parent);
    }
    while (this.views.length > bots.length) {
      this.views.pop()?.dispose(this.parent);
    }
  }

  get(id: number): BotView | undefined {
    return this.views[id];
  }

  /** Interpolated position (HUD anchors, cable ends); the sim position until a view exists. */
  readonly renderPosOf = (id: number): Vector3 => this.views[id]?.renderPos ?? this.world.bots[id].pos;

  update(alpha: number, dt: number): void {
    // Cheap (one id compare per bot), and catches chassis changes that do not
    // go through main.ts's setChassis: dummies, the console, Section 2 modes.
    this.sync();
    const bots = this.world.bots;
    for (let i = 0; i < bots.length; i++) this.views[i].update(bots[i], alpha, dt, this.renderPosOf);
  }

  /** View effects driven by sim events. */
  handle(e: SimEvent): void {
    // A successful parry closes the window (parryTimer = 0) on the same tick,
    // so without the flash the field would just blink out on deflection.
    if (e.type === 'parry') this.views[e.defender]?.flashParry();
  }

  dispose(): void {
    for (const v of this.views) v?.dispose(this.parent);
    this.views.length = 0;
  }

  destroy(): void {
    this.dispose();
    this.unsubModels?.();
    this.unsubModels = null;
  }
}

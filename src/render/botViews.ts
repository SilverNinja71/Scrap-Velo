import type { Object3D, Vector3 } from 'three';
import type { PaintScheme } from '../data/presets';
import type { SimEvent } from '../sim/events';
import type { World } from '../sim/world';
import { BotView, presetFor, type PlateShearHook } from './botView';

/**
 * Paint for bot `id`, or undefined for the preset its weight class is named after (also the default). Must
 * return the same object while the build is unchanged: a new object rebuilds the view.
 */
export type PaintSource = (id: number) => PaintScheme | undefined;

/**
 * One BotView per bot, kept in step with the sim (main.ts owns one). Views get the arena for wrapped cables.
 * A view is rebuilt when its bot's build changes (a new loadout object, archetype or paint scheme).
 */
export class BotViews {
  private views: BotView[] = [];

  constructor(
    private world: World,
    private readonly parent: Object3D,
    private readonly onPlateShear: PlateShearHook | null = null,
    private readonly paintOf: PaintSource | null = null,
  ) {}

  /** Rebinds to a fresh World when switching arenas, freeing previous views cleanly. */
  setWorld(world: World): void {
    this.dispose();
    this.world = world;
    this.sync();
  }

  private paint(id: number): PaintScheme {
    return this.paintOf?.(id) ?? presetFor(this.world.bots[id]).paint;
  }

  /** Builds missing views and rebuilds any whose bot changed build. */
  sync(): void {
    const bots = this.world.bots;
    for (let i = 0; i < bots.length; i++) {
      const v = this.views[i];
      const paint = this.paint(i);
      if (v && v.matches(bots[i], paint)) continue;
      v?.dispose(this.parent);
      this.views[i] = new BotView(bots[i], this.world.arena, this.onPlateShear, paint);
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
    // Cheap (three reference compares per bot), and catches build changes that do not
    // go through main.ts's setChassis: dummies, the console, game modes.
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
  }
}

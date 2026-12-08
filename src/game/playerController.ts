import { Vector3 } from 'three';
import type { PlayerInput } from '../input/inputManager';
import type { CameraRig } from '../render/cameraRig';
import { profileOf } from '../sim/bot';
import { raySphere } from '../sim/collision';
import { muzzle } from '../sim/grapple';
import type { BotIntent } from '../sim/intent';
import type { World } from '../sim/world';

/**
 * Turns raw device input + camera into a BotIntent: camera-relative thrust,
 * and an aim direction that points from the bot's muzzle at whatever is under
 * the reticle (so third-person aim converges on the crosshair, and a quick-boost
 * with no stick drives at it).
 */
export class PlayerController {
  private fwd = new Vector3();
  private right = new Vector3();
  private origin = new Vector3();
  private dir = new Vector3();
  private point = new Vector3();
  private m = new Vector3();

  constructor(
    private world: World,
    public botId: number,
    private readonly rig: CameraRig,
  ) {}

  setWorld(world: World): void {
    this.world = world;
  }

  build(input: PlayerInput, out: BotIntent): void {
    const bot = this.world.bots[this.botId];
    this.rig.groundBasis(this.fwd, this.right);
    out.move.copy(this.fwd).multiplyScalar(input.moveY).addScaledVector(this.right, input.moveX);

    // Ray from the camera through the reticle, starting level with the bot.
    this.rig.aimRay(this.origin, this.dir);
    const t0 = Math.max(0, this.m.subVectors(bot.pos, this.origin).dot(this.dir));
    this.origin.addScaledVector(this.dir, t0);
    const maxD = 220;
    const hit = this.world.raycast(this.origin, this.dir, maxD);
    let best = hit ? hit.t : maxD;
    for (const o of this.world.bots) {
      if (o.id === bot.id || o.out) continue;
      const t = raySphere(this.origin, this.dir, o.pos, profileOf(o).radius, best);
      if (t >= 0 && t < best) best = t;
    }
    this.point.copy(this.origin).addScaledVector(this.dir, best);
    out.aim.subVectors(this.point, muzzle(bot, this.m));
    if (out.aim.lengthSq() < 1e-4) out.aim.copy(this.dir);
    out.aim.normalize();

    out.jet = input.jet;
    out.boost = input.boost;
    // Unbound in Phase 1 (no swinging): nothing the player does reaches the dash along aim, the grapple and
    // its winch, the mace, the parry / EMP or the Air-Brake Dodge.
    out.dash = out.grapple = out.mace = out.defense = out.dodge = false;
    out.reel = 0;
    out.lockTarget = this.rig.lockTarget;
  }
}

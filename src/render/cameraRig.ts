import { PerspectiveCamera, Vector3 } from 'three';
import { NO_BOT, toMph } from '../sim/constants';
import type { World } from '../sim/world';

/** Steep up-look matters: crane hooks and tower anchors sit high overhead. */
const PITCH_MIN = -1.3;
const PITCH_MAX = 1.4;
/** Soft-lock pick range from the player; update() drops a lock past 140 m. */
const LOCK_RANGE = 120;
/** Metres one radian off the screen centre is worth: only breaks near-ties between rivals. */
const LOCK_ANGLE_WEIGHT = 4;
/** Half-width of the camera's wall probe: wide enough to catch a guardrail just under the centre ray. */
const CAMERA_RADIUS = 0.5;
/** Gap kept between the camera and whatever the probe hit. */
const CAMERA_MARGIN = 0.4;
/** Radians below the view centre at which the camera checks for low walls filling the bottom of the screen. */
const LOWER_VIEW_PITCH = [0.3, 0.45, 0.6];
/** FOV follow rate (1/s): about 90 % of a speed change shows within a quarter second. */
const FOV_RESPONSE = 9;

/** The rig's feel-tuning numbers (the tuning panel exports and restores these). */
export interface CameraTuning {
  fovMin: number;
  fovMax: number;
  baseDistance: number;
  lockStrength: number;
}

export const CAMERA_DEFAULTS: Readonly<CameraTuning> = Object.freeze({ fovMin: 75, fovMax: 105, baseDistance: 8, lockStrength: 5 });

/**
 * Dual-mode dynamic camera (Overview §2): third-person follow whose FOV
 * widens from 75° at rest to 105° at 100 mph, plus a soft target lock (R3)
 * that keeps a rival framed without taking away manual aim. Shake is pushed
 * along the strike vector by hit events. Boost and hit kicks punch the FOV
 * wider but never past fovMax (spec: 75–105°), so near top speed they have
 * little headroom left.
 */
export class CameraRig implements CameraTuning {
  readonly camera: PerspectiveCamera;
  yaw = 0;
  pitch = -0.18;
  lockTarget = NO_BOT;
  fovMin = CAMERA_DEFAULTS.fovMin;
  fovMax = CAMERA_DEFAULTS.fovMax;
  baseDistance = CAMERA_DEFAULTS.baseDistance;
  lockStrength = CAMERA_DEFAULTS.lockStrength;

  private pivot = new Vector3();
  private pivotInit = false;
  private fov = 75;
  private fovKick = 0;
  private trauma = 0;
  private shakeDir = new Vector3();
  private time = 0;
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();
  private readonly desired = new Vector3();
  private readonly tmp = new Vector3();
  private readonly probeFrom = new Vector3();
  private readonly probeTo = new Vector3();
  private readonly probeUp = new Vector3();
  private readonly probeSide = new Vector3();
  private readonly probeOrigin = new Vector3();
  /** Current allowed boom length after wall probing (eases back out). */
  private pull = Infinity;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(75, aspect, 0.1, 900);
  }

  look(dYaw: number, dPitch: number): void {
    this.yaw += dYaw;
    this.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, this.pitch + dPitch));
  }

  /** Adds trauma (0..1) pushed along `dir` (world space). */
  shake(amount: number, dir?: Vector3): void {
    this.trauma = Math.min(1, this.trauma + amount);
    if (dir) this.shakeDir.copy(dir).normalize();
  }

  kick(degrees: number): void {
    this.fovKick = Math.max(this.fovKick, degrees);
  }

  forward(out: Vector3): Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  /** Camera-relative horizontal basis for converting stick input. */
  groundBasis(outFwd: Vector3, outRight: Vector3): void {
    outFwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    outRight.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  toggleLock(world: World, selfId: number): void {
    if (this.lockTarget !== NO_BOT) {
      this.lockTarget = NO_BOT;
      return;
    }
    // The rival nearest the player (spec: R3 locks the nearest rival), so an
    // orbit partner beats a bystander under the reticle. Distance is from the
    // bot, not the camera, which would favour bots between the two. The angle
    // off the screen centre only breaks near-ties.
    const self = world.bots[selfId];
    this.forward(this.fwd);
    let best = NO_BOT;
    let bestScore = Infinity;
    for (const b of world.bots) {
      if (b.id === selfId || b.out) continue;
      const d = b.pos.distanceTo(self.pos);
      if (d > LOCK_RANGE) continue;
      this.tmp.subVectors(b.pos, this.camera.position);
      const len = this.tmp.length();
      const ang = len > 1e-6 ? Math.acos(Math.max(-1, Math.min(1, this.tmp.dot(this.fwd) / len))) : 0;
      const score = d + LOCK_ANGLE_WEIGHT * ang;
      if (score < bestScore) {
        bestScore = score;
        best = b.id;
      }
    }
    this.lockTarget = best;
  }

  update(dt: number, world: World, selfId: number, targetPos: Vector3): void {
    this.time += dt;
    const self = world.bots[selfId];
    const speedMph = toMph(self.vel.length());

    if (this.lockTarget !== NO_BOT) {
      const t = world.bots[this.lockTarget];
      if (!t || t.out || t.pos.distanceTo(self.pos) > 140) this.lockTarget = NO_BOT;
      else {
        this.tmp.subVectors(t.pos, this.pivot);
        const wantYaw = Math.atan2(-this.tmp.x, -this.tmp.z);
        const wantPitch = Math.atan2(this.tmp.y, Math.hypot(this.tmp.x, this.tmp.z)) - 0.12;
        const k = 1 - Math.exp(-this.lockStrength * dt);
        let dy = wantYaw - this.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += dy * k;
        this.pitch += (Math.max(PITCH_MIN, Math.min(PITCH_MAX, wantPitch)) - this.pitch) * k;
      }
    }

    // Follow with a little lag so speed reads on screen.
    this.desired.set(targetPos.x, targetPos.y + 1.6, targetPos.z);
    if (!this.pivotInit || this.pivot.distanceTo(this.desired) > 30) {
      this.pivot.copy(this.desired);
      this.pivotInit = true;
    } else {
      this.pivot.lerp(this.desired, 1 - Math.exp(-14 * dt));
    }

    const speedT = Math.min(1, speedMph / 100);
    const smooth = speedT * speedT * (3 - 2 * speedT);
    const dist = this.baseDistance + 2.5 * smooth;
    this.forward(this.fwd);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.desired.copy(this.pivot).addScaledVector(this.fwd, -dist).addScaledVector(this.right, 0.7);

    // Keep the camera out of walls, and keep low walls (guardrails behind a spawn) from filling the bottom
    // of the view: probe a bundle of rays from the pivot and from the bot's body, and pull in to the
    // nearest hit. Pull in at once; ease back out so the view does not pop.
    this.tmp.subVectors(this.desired, this.pivot);
    const len = this.tmp.length();
    this.tmp.multiplyScalar(1 / len);
    let allowed = this.probe(world, this.pivot, this.tmp, len);
    this.probeFrom.copy(this.pivot);
    this.probeFrom.y -= 1.6; // the bot's body
    this.probeTo.subVectors(this.desired, this.probeFrom);
    const bodyLen = this.probeTo.length();
    this.probeTo.multiplyScalar(1 / bodyLen);
    allowed = Math.min(allowed, len * (this.probe(world, this.probeFrom, this.probeTo, bodyLen) / bodyLen));
    // A low wall just in front of the camera (a guardrail behind the spawn) misses every ray to the bot
    // but fills the bottom of the screen. Look down the lower view: anything standing above the bot's feet
    // between camera and bot pulls the camera in past it. The floor the bot stands on is ignored.
    const feetY = targetPos.y - 0.3;
    for (const down of LOWER_VIEW_PITCH) {
      const p = this.pitch - down;
      const cp = Math.cos(p);
      this.probeTo.set(-Math.sin(this.yaw) * cp, Math.sin(p), -Math.cos(this.yaw) * cp);
      const hit = world.raycast(this.desired, this.probeTo, len);
      if (!hit || hit.point.y <= feetY) continue;
      const s = this.probeFrom.subVectors(hit.point, this.pivot).dot(this.tmp);
      if (s > 0 && s < len) allowed = Math.min(allowed, s - CAMERA_MARGIN);
    }
    allowed = Math.max(0.8, allowed);
    this.pull = allowed < this.pull ? allowed : this.pull + (allowed - this.pull) * (1 - Math.exp(-3 * dt));
    this.desired.copy(this.pivot).addScaledVector(this.tmp, Math.min(len, this.pull));

    // Shake along the strike vector plus jitter.
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    const s = this.trauma * this.trauma;
    const n1 = Math.sin(this.time * 71.3) + Math.sin(this.time * 43.1) * 0.5;
    const n2 = Math.sin(this.time * 59.7 + 1.3) + Math.sin(this.time * 37.9) * 0.5;
    this.desired.addScaledVector(this.shakeDir, s * 0.9 * n1);
    this.desired.y += s * 0.5 * n2;

    this.camera.position.copy(this.desired);
    this.tmp.copy(this.camera.position).addScaledVector(this.fwd, 10);
    this.camera.lookAt(this.tmp);
    this.camera.rotateZ(s * 0.04 * n2);

    const targetFov = this.fovMin + (this.fovMax - this.fovMin) * smooth;
    // Fast response so a boost widens the view and a brake snaps it back (weight, not float).
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-FOV_RESPONSE * dt));
    this.fovKick = Math.max(0, this.fovKick - dt * 40);
    const f = Math.min(this.fovMax, this.fov + this.fovKick);
    if (Math.abs(this.camera.fov - f) > 0.01) {
      this.camera.fov = f;
      this.camera.updateProjectionMatrix();
    }
    // lookAt refreshes the matrices before it sets the new rotation, so they
    // still hold last frame's. The HUD projects through them before render.
    this.camera.updateMatrixWorld();
  }

  /**
   * How far along `dir` (unit) from `from` the camera may sit, up to `len`: the nearest hit of the centre
   * ray and four rays offset by CAMERA_RADIUS around it, minus a margin.
   */
  private probe(world: World, from: Vector3, dir: Vector3, len: number): number {
    // Offsets perpendicular to dir: world up projected off dir, and the side vector.
    this.probeUp.set(0, 1, 0).addScaledVector(dir, -dir.y);
    if (this.probeUp.lengthSq() < 1e-6) this.probeUp.set(1, 0, 0);
    this.probeUp.normalize();
    this.probeSide.crossVectors(dir, this.probeUp);
    let best = len;
    for (let k = 0; k < 5; k++) {
      const o = k === 0 ? 0 : CAMERA_RADIUS;
      const axis = k === 1 || k === 2 ? this.probeUp : this.probeSide;
      const sign = k === 1 || k === 3 ? 1 : -1;
      this.probeOrigin.copy(from).addScaledVector(axis, o * sign);
      const hit = world.raycast(this.probeOrigin, dir, len + CAMERA_MARGIN);
      if (hit) best = Math.min(best, hit.t - CAMERA_MARGIN);
    }
    return best;
  }

  /** Aim ray from the unshaken camera through the reticle. */
  aimRay(outOrigin: Vector3, outDir: Vector3): void {
    this.forward(outDir);
    outOrigin.copy(this.pivot).addScaledVector(outDir, -this.baseDistance).addScaledVector(this.right, 0.7);
  }
}

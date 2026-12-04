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
 * along the strike vector by hit events.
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

    // Keep the camera out of walls.
    this.tmp.subVectors(this.desired, this.pivot);
    const len = this.tmp.length();
    this.tmp.multiplyScalar(1 / len);
    const hit = world.raycast(this.pivot, this.tmp, len + 0.4);
    if (hit) this.desired.copy(this.pivot).addScaledVector(this.tmp, Math.max(0.8, hit.t - 0.4));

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
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-4 * dt));
    this.fovKick = Math.max(0, this.fovKick - dt * 40);
    const f = this.fov + this.fovKick;
    if (Math.abs(this.camera.fov - f) > 0.01) {
      this.camera.fov = f;
      this.camera.updateProjectionMatrix();
    }
    // lookAt refreshes the matrices before it sets the new rotation, so they
    // still hold last frame's. The HUD projects through them before render.
    this.camera.updateMatrixWorld();
  }

  /** Aim ray from the unshaken camera through the reticle. */
  aimRay(outOrigin: Vector3, outDir: Vector3): void {
    this.forward(outDir);
    outOrigin.copy(this.pivot).addScaledVector(outDir, -this.baseDistance).addScaledVector(this.right, 0.7);
  }
}

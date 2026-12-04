import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { NO_BOT } from '../src/sim/constants';
import type { World } from '../src/sim/world';
import { makeWorld, placeBot } from './helpers';

/** Player at the origin facing -Z with the rig settled behind it. */
function setup(n = 3): { w: World; rig: CameraRig } {
  const w = makeWorld(Array.from({ length: n }, () => 'strider'));
  placeBot(w, 0, [0, 1.1, 0]);
  w.bots[0].yaw = 0;
  for (let i = 1; i < n; i++) placeBot(w, i, [0, 1.1, -100 - i * 50]); // parked far away
  const rig = new CameraRig(16 / 9);
  rig.yaw = 0;
  for (let i = 0; i < 30; i++) rig.update(1 / 60, w, 0, w.bots[0].pos);
  return { w, rig };
}

describe('soft target lock (soft-lock-centre-weighted)', () => {
  it('locks the nearest rival, not the one nearest the screen centre', () => {
    const { w, rig } = setup();
    placeBot(w, 1, [5, 1.1, 0]); // orbit partner, 5 m to the right
    placeBot(w, 2, [0, 1.1, -40]); // bystander 40 m ahead, almost under the reticle
    rig.toggleLock(w, 0);
    expect(rig.lockTarget).toBe(1);
    rig.toggleLock(w, 0);
    expect(rig.lockTarget).toBe(NO_BOT);
  });

  it('distance is measured from the player, so a bot between camera and player does not win by proximity to the camera', () => {
    const { w, rig } = setup();
    placeBot(w, 1, [0.5, 1.1, 5]); // behind the player, 5 m, near the camera
    placeBot(w, 2, [0, 1.1, -4]); // 4 m ahead
    rig.toggleLock(w, 0);
    expect(rig.lockTarget).toBe(2);
  });

  it('on equal distance the rival nearer the screen centre wins (angle tie-breaker)', () => {
    const { w, rig } = setup();
    placeBot(w, 1, [0, 1.1, 12]); // 12 m behind the player
    placeBot(w, 2, [0, 1.1, -12]); // 12 m ahead
    rig.toggleLock(w, 0);
    expect(rig.lockTarget).toBe(2);
  });

  it('skips rung-out bots and anything past 120 m', () => {
    const { w, rig } = setup();
    placeBot(w, 1, [5, 1.1, 0]);
    w.bots[1].out = true;
    placeBot(w, 2, [0, 1.1, -125]);
    rig.toggleLock(w, 0);
    expect(rig.lockTarget).toBe(NO_BOT);
    placeBot(w, 2, [0, 1.1, -110]);
    rig.toggleLock(w, 0);
    expect(rig.lockTarget).toBe(2);
  });
});

describe('camera matrices (hud-stale-camera-matrix)', () => {
  const projected = (rig: CameraRig, p: Vector3) => p.clone().project(rig.camera);

  it('after update() the camera matrices already hold this frame’s rotation (the HUD projects before render)', () => {
    const { w, rig } = setup(2);
    placeBot(w, 1, [6, 2, -10]);
    for (const [dYaw, dPitch, shake] of [
      [0.05, 0, 0],
      [-0.08, 0.03, 0],
      [0.02, -0.02, 1],
    ]) {
      rig.look(dYaw, dPitch);
      if (shake) rig.shake(shake);
      rig.update(1 / 60, w, 0, w.bots[0].pos);
      const hudTime = projected(rig, w.bots[1].pos);
      rig.camera.updateMatrixWorld(); // what the renderer does before drawing
      const drawTime = projected(rig, w.bots[1].pos);
      expect(hudTime.distanceTo(drawTime)).toBeLessThan(1e-9);
    }
  });
});

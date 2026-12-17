import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { NO_BOT } from '../src/sim/constants';
import { World } from '../src/sim/world';
import { scrapyardGreybox } from '../src/arenas/scrapyardGreybox';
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

describe('camera wall probe (camera-low-wall-occlusion)', () => {
  it('on every greybox spawn the camera sits inside the guardrail, with a clear view of the bot', () => {
    for (let i = 0; i < 8; i++) {
      const w = new World(scrapyardGreybox());
      const bot = w.addBot('strider', i);
      const rig = new CameraRig(16 / 9);
      rig.yaw = bot.yaw;
      for (let f = 0; f < 60; f++) rig.update(1 / 60, w, 0, bot.pos);
      const cam = rig.camera.position;
      // Guardrail inner face is at r = 35.0; the camera must not be behind it.
      expect(Math.hypot(cam.x, cam.z), `spawn ${i}`).toBeLessThan(35);
      // Nothing between the camera and the bot's body, nor just below it.
      for (const dy of [0, -0.5]) {
        const to = bot.pos.clone().setY(bot.pos.y + dy).sub(cam);
        const d = to.length();
        expect(w.raycast(cam, to.normalize(), d - 0.6), `spawn ${i}, dy ${dy}`).toBeNull();
      }
    }
  });

  it('pulls in at once and eases back out once the wall is gone', () => {
    const { w, rig } = setup(1);
    const free = rig.camera.position.distanceTo(w.bots[0].pos);
    // The test floor's pillar is elsewhere; drop a bot-height wall right behind the player via a barrier.
    placeBot(w, 0, [0, 1.1, -57]); // barrier face at z = -59.7 is ahead; turn round so it is behind
    rig.yaw = Math.PI;
    rig.update(1 / 60, w, 0, w.bots[0].pos);
    for (let f = 0; f < 5; f++) rig.update(1 / 60, w, 0, w.bots[0].pos);
    const near = rig.camera.position.distanceTo(w.bots[0].pos);
    expect(near).toBeLessThan(free - 3);
    expect(rig.camera.position.z).toBeGreaterThan(-59.7);
    placeBot(w, 0, [0, 1.1, 0]);
    rig.update(1 / 60, w, 0, w.bots[0].pos);
    const justAfter = rig.camera.position.distanceTo(w.bots[0].pos);
    expect(justAfter).toBeLessThan(free - 1); // no pop back out
    for (let f = 0; f < 180; f++) rig.update(1 / 60, w, 0, w.bots[0].pos);
    expect(rig.camera.position.distanceTo(w.bots[0].pos)).toBeCloseTo(free, 1);
  });
});

describe('dynamic FOV (fov-kick-past-spec)', () => {
  it('runs 75° at rest to 105° at 100 mph, and boost or hit kicks never take it past 105°', () => {
    const { w, rig } = setup(1);
    const bot = w.bots[0];
    const settle = (mph: number) => {
      bot.vel.set(0, 0, -mph / 2.23694);
      for (let i = 0; i < 120; i++) rig.update(1 / 60, w, 0, bot.pos);
    };
    settle(0);
    expect(rig.camera.fov).toBeCloseTo(75, 1);
    rig.kick(5); // a quick-boost from rest: the full punch
    rig.update(1 / 60, w, 0, bot.pos);
    expect(rig.camera.fov).toBeGreaterThan(79);
    let peak = 0;
    for (const mph of [60, 80, 95, 100, 130]) {
      settle(mph);
      for (const kick of [5, 6]) {
        rig.kick(kick);
        for (let i = 0; i < 30; i++) {
          rig.update(1 / 60, w, 0, bot.pos);
          peak = Math.max(peak, rig.camera.fov);
          expect(rig.camera.fov, `${mph} mph, ${kick}° kick`).toBeLessThanOrEqual(105 + 1e-9);
        }
      }
    }
    expect(peak).toBeCloseTo(105, 1);
  });
});

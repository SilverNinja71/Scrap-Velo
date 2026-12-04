import { Vector3 } from 'three';
import type { ArenaDef } from '../src/sim/arena';
import type { Bot } from '../src/sim/bot';
import { NO_BOT } from '../src/sim/constants';
import { latch } from '../src/sim/grapple';
import { defaultTuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';
import { placeBot, run } from './helpers';

/**
 * Render-side fixture for wrapped cables: a reactor-sized pillar (collider 0) and a barge (collider 1)
 * far apart, no gravity or drag. Bot 0 orbits the pillar with RT held (auto-fling off, so it stays
 * wound: one ARC pivot); bot 1 swings off the barge's side, its cable bent over the edge (POINT pivots).
 */
export function woundWorld(ticks = 60): World {
  const def: ArenaDef = {
    id: 'wrap-render',
    name: 'wrap-render',
    colliders: [
      { shape: 'cylinder', center: [0, 5, 0], radius: 3.5, halfHeight: 25, tag: 'reactor' },
      { shape: 'box', center: [80, 0, 0], half: [5, 1, 8], tag: 'barge' },
      { shape: 'box', center: [0, -300, 0], half: [400, 1, 400], tag: 'floor' },
    ],
    anchors: [],
    hazards: [],
    rails: [],
    spawns: [
      { pos: [20, 10, 0], yaw: 0 },
      { pos: [-20, 10, 0], yaw: 0 },
    ],
    center: [0, 0, 0],
    killY: -500,
    ceilingY: 500,
    blastRadius: 400,
  };
  const t = defaultTuning();
  t.movement.gravity = 0;
  t.movement.airDragLinear = 0;
  t.movement.airDragQuadratic = 0;
  t.grapple.wrapAutoFling = false;
  const w = new World(def, t);
  w.addBot('strider', 0);
  w.addBot('strider', 1);
  placeBot(w, 0, [3.53, 10, 16], [-30, 0, 0]);
  latchStatic(w, w.bots[0], new Vector3(3.53, 10, 0), 0);
  placeBot(w, 1, [88, 2.5, 0], [0, -4, 6]);
  latchStatic(w, w.bots[1], new Vector3(77, 1.03, 0), 1);
  run(w, ticks, (_, i) => {
    i[0].grapple = true;
    i[1].grapple = true;
  });
  return w;
}

function latchStatic(w: World, bot: Bot, point: Vector3, collider: number): void {
  const g = bot.grapple;
  g.phase = 'flying';
  g.targetBot = NO_BOT;
  g.collider = collider;
  g.point.copy(point);
  g.clearA.copy(bot.pos);
  g.clearB.copy(point);
  latch(w, bot);
}

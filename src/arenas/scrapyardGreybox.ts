import type { ArenaDef, ColliderDef, V3 } from '../sim/arena';

/**
 * Greybox test arena for Section 1 systems: a ring of 8 cargo barges around a
 * central void and reactor pillar. It exercises every mechanic (anchors, crane
 * booms, floating scrap, destructible guardrails, a forge vent, a coolant
 * waterfall and a magnetic rail spiralling the reactor).
 *
 * Final layouts are Section 3.2's job; they only need to export an ArenaDef.
 */
export function scrapyardGreybox(): ArenaDef {
  const colliders: ColliderDef[] = [];
  const anchors: V3[] = [];
  const spawns: ArenaDef['spawns'] = [];
  const polar = (r: number, a: number, y: number): V3 => [r * Math.cos(a), y, r * Math.sin(a)];

  // Reactor pillar in the void.
  colliders.push({ shape: 'cylinder', center: [0, 5, 0], radius: 3.5, halfHeight: 25, tag: 'reactor' });
  for (let k = 0; k < 4; k++) anchors.push(polar(4.2, (k * Math.PI) / 2 + Math.PI / 4, 27));

  // Barge ring with breakable guardrails on the outer edge.
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    colliders.push({ shape: 'box', center: polar(30, a, -1), half: [5, 1, 8], yaw: -a, tag: 'barge' });
    colliders.push({
      shape: 'box',
      center: polar(35.3, a, 1.25),
      half: [0.3, 1.25, 8],
      yaw: -a,
      breakable: true,
      tag: 'guardrail',
    });
    spawns.push({ pos: polar(30, a, 1.3), yaw: Math.atan2(Math.cos(a), Math.sin(a)) });
    if (i % 2 === 1) {
      // Off to one side of the barge so the spawn at its centre stays clear (tests/greybox.test.ts). The
      // a − 0.16 side keeps barge 7's container off the straight run-up to the rail feeder.
      colliders.push({ shape: 'box', center: polar(31, a - 0.16, 1.5), half: [1.2, 1.5, 2.6], yaw: -a, tag: 'container' });
    }
  }

  // Raised inner platforms.
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 8 + (k * Math.PI) / 2;
    colliders.push({ shape: 'box', center: polar(18, a, 7), half: [3, 0.5, 3], yaw: -a, tag: 'platform' });
  }

  // Crane towers with booms reaching over the ring; hooks are snap anchors.
  for (let k = 0; k < 4; k++) {
    const a = (3 * Math.PI) / 8 + (k * Math.PI) / 2;
    colliders.push({ shape: 'box', center: polar(46, a, 16), half: [1.2, 18, 1.2], yaw: -a, tag: 'crane' });
    colliders.push({ shape: 'box', center: polar(37, a, 33), half: [9, 0.6, 0.8], yaw: -a, tag: 'boom' });
    anchors.push(polar(28.6, a, 31.8));
  }

  // Floating scrap chunks over the void for swing chains.
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    colliders.push({ shape: 'box', center: polar(13, a, 15), half: [1.5, 1.5, 1.5], yaw: a * 0.7, tag: 'scrap' });
  }

  // Forge vent grate on barge 2 and coolant spout above barge 6, both 5 m off the
  // barge centre so spawns 2 and 6 stay out of the hazards (move each with its volume below).
  colliders.push({ shape: 'box', center: [5, 0.15, 30], half: [1.6, 0.15, 1.6], tag: 'forge-grate' });
  colliders.push({ shape: 'box', center: [-5, 22, -30], half: [3, 0.6, 1.5], tag: 'coolant-spout' });

  // Magnetic rail: feeder from barge 7 into 1.5 turns around the reactor.
  const rail: V3[] = [
    [22, 1.2, -14],
    [9, 1.6, -6],
  ];
  for (let k = 0; k <= 40; k++) {
    const th = (k * 3 * Math.PI) / 40;
    rail.push([7 * Math.cos(th), 2 + k * 0.55, 7 * Math.sin(th)]);
  }

  return {
    id: 'scrapyard-greybox',
    name: 'Orbital Scrapyard (greybox)',
    colliders,
    anchors,
    hazards: [
      { kind: 'forge', volume: { shape: 'cylinder', center: [5, 7.3, 30], radius: 2.2, halfHeight: 7 }, tag: 'forge' },
      { kind: 'coolant', volume: { shape: 'box', center: [-5, 10.5, -30], half: [2.5, 11, 1] }, tag: 'waterfall' },
    ],
    rails: [{ points: rail, tag: 'reactor-spiral' }],
    spawns,
    center: [0, 0, 0],
    killY: -40,
    ceilingY: 80,
    blastRadius: 90,
  };
}

/** Flat floor with one wall, one pillar and one barrier: for unit tests. */
export function testFloor(): ArenaDef {
  return {
    id: 'test-floor',
    name: 'Test floor',
    colliders: [
      { shape: 'box', center: [0, -1, 0], half: [200, 1, 200], tag: 'floor' },
      { shape: 'box', center: [0, 5, -60], half: [20, 5, 0.3], breakable: true, tag: 'barrier' },
      { shape: 'box', center: [60, 5, 0], half: [0.5, 5, 20], tag: 'wall' },
    ],
    anchors: [[0, 30, 0]],
    hazards: [
      { kind: 'coolant', volume: { shape: 'box', center: [-40, 5, 0], half: [2, 5, 2] } },
      { kind: 'forge', volume: { shape: 'cylinder', center: [-40, 5, 40], radius: 2, halfHeight: 5 } },
    ],
    rails: [{ points: [[0, 1, 40], [40, 1, 40]] }],
    spawns: [
      { pos: [0, 1.1, 0], yaw: 0 },
      { pos: [0, 1.1, -6], yaw: Math.PI },
      { pos: [10, 1.1, 0], yaw: 0 },
      { pos: [-10, 1.1, 0], yaw: 0 },
    ],
    center: [0, 0, 0],
    killY: -30,
    ceilingY: 200,
    blastRadius: 150,
  };
}

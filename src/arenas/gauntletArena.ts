import type { ArenaDef, ColliderDef, HazardDef, RailDef, V3 } from '../sim/arena';

/**
 * Arena 3 — Gauntlet Time Trial (Section 3.2):
 * A 60-second judge-onboarding obstacle course teaching every Scrap-Velo mechanic
 * in sequence along -Z:
 *   Start Deck -> Overhead Grapple Swing -> Magnetic Grind Rail -> Coolant Waterfall
 *   -> 65+ MPH Breakable Barrier Gate -> Molten Forge Launch -> Vertical Swing -> Finish Deck.
 */
export function gauntletArena(): ArenaDef {
  const colliders: ColliderDef[] = [];
  const anchors: V3[] = [];
  const hazards: HazardDef[] = [];
  const rails: RailDef[] = [];

  // Stage 0: Wide Start Deck (4 safe spawns for sandbox + sparring dummies).
  colliders.push({ shape: 'box', center: [0, -1, 0], half: [11, 1, 10], tag: 'barge' });
  colliders.push({ shape: 'box', center: [-11.4, 1.4, 0], half: [0.35, 1.4, 10], breakable: true, tag: 'guardrail' });
  colliders.push({ shape: 'box', center: [11.4, 1.4, 0], half: [0.35, 1.4, 10], breakable: true, tag: 'guardrail' });

  // Stage 1: Grapple Chasm — twin crane booms and overhead snap anchors.
  colliders.push({ shape: 'box', center: [-16, 12, -24], half: [1.4, 14, 1.4], tag: 'crane' });
  colliders.push({ shape: 'box', center: [-6, 25, -24], half: [10, 0.7, 0.9], tag: 'boom' });
  anchors.push([0, 23.5, -24]);
  anchors.push([0, 24.5, -42]);

  // Stage 2: Mid Landing & Rail Feeder Deck.
  colliders.push({ shape: 'box', center: [0, 1, -54], half: [8, 1, 9], tag: 'platform' });

  // Stage 3: High-Speed Magnetic Grind Rail curve (z = -62 -> -116, climbing from y = 3.2 to y = 11).
  const railPts: V3[] = [];
  for (let k = 0; k <= 24; k++) {
    const t = k / 24;
    railPts.push([Math.sin(t * Math.PI) * 9, 3.2 + t * 8.0, -62 - t * 54]);
  }
  rails.push({ points: railPts, tag: 'gauntlet-rail-1' });
  // Optional backup grapple anchor above the rail apex.
  anchors.push([10, 26, -89]);

  // Stage 4: Coolant Waterfall Deck (vents rail heat straight back to 0%).
  colliders.push({ shape: 'box', center: [0, 9.5, -124], half: [9, 1, 9], tag: 'barge' });
  colliders.push({ shape: 'box', center: [0, 28, -124], half: [5.5, 0.7, 1.8], tag: 'coolant-spout' });
  hazards.push({
    kind: 'coolant',
    volume: { shape: 'box', center: [0, 19, -124], half: [4.2, 8.2, 1.4] },
    tag: 'gauntlet-coolant',
  });

  // Stage 5: 65+ MPH Destructible Barrier Runway.
  colliders.push({ shape: 'box', center: [0, 9.5, -148], half: [8, 1, 14], tag: 'platform' });
  colliders.push({
    shape: 'box',
    center: [0, 13.5, -148],
    half: [7.6, 3.0, 0.4],
    breakable: true,
    tag: 'barrier',
  });
  anchors.push([0, 27, -142]);

  // Stage 6: Molten Forge Vertical Launch Shaft (catapults up +18 m).
  colliders.push({ shape: 'box', center: [0, 9.5, -172], half: [7, 1, 7], tag: 'barge' });
  colliders.push({ shape: 'box', center: [0, 10.65, -172], half: [2.2, 0.15, 2.2], tag: 'forge-grate' });
  hazards.push({
    kind: 'forge',
    volume: { shape: 'cylinder', center: [0, 20.5, -172], radius: 3.0, halfHeight: 9.8 },
    tag: 'gauntlet-forge',
  });

  // Stage 7: Twin Vertical Swing Pillars before Finish.
  colliders.push({ shape: 'cylinder', center: [-11, 24, -196], radius: 2.2, halfHeight: 18, tag: 'reactor' });
  colliders.push({ shape: 'cylinder', center: [11, 24, -196], radius: 2.2, halfHeight: 18, tag: 'reactor' });
  anchors.push([-7.5, 39, -196]);
  anchors.push([7.5, 39, -196]);
  anchors.push([0, 42, -210]);

  // Stage 8: Elevated Finish Platform with celebratory breakable finish wall.
  colliders.push({ shape: 'box', center: [0, 25, -224], half: [12, 1, 11], tag: 'barge' });
  colliders.push({ shape: 'box', center: [0, 29, -234.5], half: [11.5, 3.0, 0.4], breakable: true, tag: 'guardrail' });

  const spawns: ArenaDef['spawns'] = [
    { pos: [0, 1.4, 3], yaw: 0 },
    { pos: [-5.5, 1.4, -2], yaw: 0 },
    { pos: [5.5, 1.4, -2], yaw: 0 },
    { pos: [0, 1.4, -5], yaw: 0 },
  ];

  return {
    id: 'gauntlet-time-trial',
    name: 'Gauntlet Time Trial',
    colliders,
    anchors,
    hazards,
    rails,
    spawns,
    center: [0, 14, -110],
    killY: -35,
    ceilingY: 110,
    blastRadius: 280,
  };
}

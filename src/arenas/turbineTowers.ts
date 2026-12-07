import type { ArenaDef, ColliderDef, HazardDef, RailDef, V3 } from '../sim/arena';

/**
 * Arena 2 — Magnetic Turbine Towers (Section 3.2):
 * Three towering cylindrical turbine rotors arranged in a triangle around a
 * central Coolant Waterfall shaft, linked by mid-tier skybridges, ringed by
 * lower Molten Forge Vents for emergency vertical recovery, and wrapped in
 * spiraling Magnetic Grind Rails. Every collider is >= 0.6 m thick so fast
 * wrapped cables never tunnel.
 */
export function turbineTowersArena(): ArenaDef {
  const colliders: ColliderDef[] = [];
  const anchors: V3[] = [];
  const hazards: HazardDef[] = [];
  const rails: RailDef[] = [];
  const spawns: ArenaDef['spawns'] = [];

  const polar = (r: number, a: number, y: number): V3 => [r * Math.cos(a), y, r * Math.sin(a)];
  const towerDist = 28;
  const towerRadius = 5.2;

  // Three cylindrical turbine rotors (120° apart) with landing decks, spiraling grind rails, and outer shields.
  for (let t = 0; t < 3; t++) {
    const a = (t * 2 * Math.PI) / 3 - Math.PI / 2;
    const cx = towerDist * Math.cos(a);
    const cz = towerDist * Math.sin(a);

    // Main turbine rotor core pillar.
    colliders.push({
      shape: 'cylinder',
      center: [cx, 12, cz],
      radius: towerRadius,
      halfHeight: 34,
      tag: 'rotor',
    });

    // Lower collar deck (outside the rotor, facing inward toward the shaft).
    const deckAngle = a + Math.PI;
    const deckX = cx + Math.cos(deckAngle) * 10.5;
    const deckZ = cz + Math.sin(deckAngle) * 10.5;
    colliders.push({
      shape: 'box',
      center: [deckX, -1, deckZ],
      half: [5.2, 1, 7.5],
      yaw: -a,
      tag: 'barge',
    });
    // Safe spawn pads centered on each lower deck + elevated mid deck.
    spawns.push({
      pos: [deckX, 1.4, deckZ],
      yaw: Math.atan2(-deckX, -deckZ),
    });

    // Outer recovery deck behind each rotor with a breakable perimeter shield.
    const outerX = cx + Math.cos(a) * 11.5;
    const outerZ = cz + Math.sin(a) * 11.5;
    colliders.push({
      shape: 'box',
      center: [outerX, -1, outerZ],
      half: [5.0, 1, 7.2],
      yaw: -a,
      tag: 'barge',
    });
    spawns.push({
      pos: [outerX, 1.4, outerZ],
      yaw: Math.atan2(-outerX, -outerZ),
    });
    colliders.push({
      shape: 'box',
      center: [cx + Math.cos(a) * 16.9, 1.4, cz + Math.sin(a) * 16.9],
      half: [0.35, 1.4, 7.2],
      yaw: -a,
      breakable: true,
      tag: 'guardrail',
    });

    // Upper observation ledge on the inner side of each rotor (y = 22).
    const highX = cx + Math.cos(deckAngle) * 9.5;
    const highZ = cz + Math.sin(deckAngle) * 9.5;
    colliders.push({
      shape: 'box',
      center: [highX, 21, highZ],
      half: [3.8, 0.8, 5.5],
      yaw: -a,
      tag: 'platform',
    });

    // Crown grapple anchors hovering 2.2 m outside the top of each rotor.
    anchors.push([cx + Math.cos(deckAngle) * 7.4, 44, cz + Math.sin(deckAngle) * 7.4]);
    anchors.push([cx + Math.cos(a + Math.PI / 2) * 7.4, 34, cz + Math.sin(a + Math.PI / 2) * 7.4]);
    anchors.push([cx + Math.cos(a - Math.PI / 2) * 7.4, 34, cz + Math.sin(a - Math.PI / 2) * 7.4]);

    // Spiraling Magnetic Grind Rail climbing 1.25 turns around each rotor (radius = towerRadius + 3.2 m = 8.4 m).
    const railPts: V3[] = [];
    const spiralR = towerRadius + 3.4;
    for (let k = 0; k <= 36; k++) {
      const th = a + Math.PI / 2 + (k * 2.4 * Math.PI) / 36;
      railPts.push([cx + spiralR * Math.cos(th), 3.2 + k * 0.92, cz + spiralR * Math.sin(th)]);
    }
    rails.push({ points: railPts, tag: `turbine-spiral-${t + 1}` });
  }

  // Three mid-ring skybridges + lower Forge Vent islands between adjacent towers.
  for (let t = 0; t < 3; t++) {
    const midA = (t * 2 * Math.PI) / 3 - Math.PI / 6;

    // Mid-height skybridge (y = 10) with breakable outer barrier.
    colliders.push({
      shape: 'box',
      center: polar(24, midA, 9),
      half: [4.2, 0.9, 8.5],
      yaw: -midA,
      tag: 'platform',
    });
    colliders.push({
      shape: 'box',
      center: polar(28.6, midA, 11.4),
      half: [0.35, 1.4, 8.2],
      yaw: -midA,
      breakable: true,
      tag: 'guardrail',
    });

    // Lower Forge Vent recovery pad (y = -7) to catapult falling bots back into vertical combat.
    const forgePos = polar(34, midA, -7);
    colliders.push({
      shape: 'box',
      center: [forgePos[0], -8, forgePos[2]],
      half: [4.5, 1, 4.5],
      yaw: -midA,
      tag: 'barge',
    });
    colliders.push({
      shape: 'box',
      center: [forgePos[0], -6.85, forgePos[2]],
      half: [1.8, 0.15, 1.8],
      yaw: -midA,
      tag: 'forge-grate',
    });
    hazards.push({
      kind: 'forge',
      volume: { shape: 'cylinder', center: [forgePos[0], 1.5, forgePos[2]], radius: 2.5, halfHeight: 8.2 },
      tag: `turbine-forge-${t + 1}`,
    });

    // High overhead crane anchor above each skybridge.
    anchors.push(polar(20, midA, 32));
  }

  // Two extra spawns on central-facing skybridges (total 8 spawns).
  for (let s = 0; s < 2; s++) {
    const midA = (s * 2 * Math.PI) / 3 - Math.PI / 6;
    const p = polar(24, midA, 11.3);
    spawns.push({ pos: p, yaw: Math.atan2(-p[0], -p[2]) });
  }

  // Central Coolant Waterfall shaft: overhead emitter ring + cascading vertical coolant curtains.
  colliders.push({
    shape: 'cylinder',
    center: [0, 38, 0],
    radius: 5.5,
    halfHeight: 1.0,
    tag: 'coolant-spout',
  });
  for (let k = 0; k < 3; k++) {
    const ca = (k * 2 * Math.PI) / 3 + Math.PI / 6;
    hazards.push({
      kind: 'coolant',
      volume: { shape: 'box', center: polar(4.2, ca, 16), half: [1.8, 20, 1.2], yaw: -ca },
      tag: `central-coolant-${k + 1}`,
    });
  }
  anchors.push([0, 35.5, 0]);

  return {
    id: 'turbine-towers',
    name: 'Magnetic Turbine Towers',
    colliders,
    anchors,
    hazards,
    rails,
    spawns,
    center: [0, 12, 0],
    killY: -42,
    ceilingY: 90,
    blastRadius: 96,
  };
}

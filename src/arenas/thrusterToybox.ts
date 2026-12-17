import type { ArenaDef, ColliderDef, HazardDef, SpawnDef, V3 } from '../sim/arena';

/**
 * Thruster Toybox: the clean Phase 1 test arena for the thruster / quick-boost / boost-ram feel check.
 * Arena & Game Feel Spec metrics: a 96 m deck round a 32 m central void, climbable tiers 12–14 m apart, and
 * coolant waterfalls that vent Heat to 0 % (one on the deck, one down the central shaft, skimmed in flight).
 * Nothing else: no rails, forge vents, anchors or barriers, so every speed comes from thrusters and boosts.
 *
 * The deck is twelve plates (inner edge 16 m from the centre, outer edge 48 m). Neighbouring plates overlap
 * toward the void, so every other plate sits 6 cm lower: their tops never share a plane (no z-fighting),
 * and a 6 cm step is nothing to a 2 m bot. Tags reuse ArenaView's finishes (barge, platform, coolant-spout).
 */
export function thrusterToybox(): ArenaDef {
  const colliders: ColliderDef[] = [];
  const hazards: HazardDef[] = [];
  const spawns: SpawnDef[] = [];
  const polar = (r: number, a: number, y: number): V3 => [r * Math.cos(a), y, r * Math.sin(a)];
  /** Yaw that faces a point at angle `a` toward the centre (0 faces -Z). */
  const faceCentre = (a: number) => Math.atan2(Math.cos(a), Math.sin(a));

  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const top = i % 2 === 0 ? 0 : -0.06;
    colliders.push({ shape: 'box', center: polar(32, a, top - 1), half: [16, 1, 13], yaw: -a, tag: 'barge' });
  }

  // Tiers: four pads 12 m up round the ring, two perches 26 m up over the inner deck.
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    colliders.push({ shape: 'box', center: polar(34, a, 11.5), half: [4.5, 0.5, 4.5], yaw: -a, tag: 'platform' });
  }
  for (const a of [Math.PI / 2, -Math.PI / 2]) {
    colliders.push({ shape: 'box', center: polar(24, a, 25.5), half: [3.5, 0.5, 3.5], yaw: -a, tag: 'platform' });
  }

  // Coolant: a deck waterfall from a spout 22 m up, and a column down the central shaft (fly through it).
  const fallA = Math.PI;
  colliders.push({ shape: 'box', center: polar(41, fallA, 22.6), half: [1.5, 0.6, 3.2], yaw: -fallA, tag: 'coolant-spout' });
  hazards.push({ kind: 'coolant', volume: { shape: 'box', center: polar(41, fallA, 11), half: [1, 11, 2.6], yaw: -fallA }, tag: 'waterfall' });
  colliders.push({ shape: 'box', center: [0, 30.6, 0], half: [3.6, 0.6, 3.6], tag: 'coolant-spout' });
  hazards.push({ kind: 'coolant', volume: { shape: 'cylinder', center: [0, 6, 0], radius: 3, halfHeight: 24 }, tag: 'shaft' });

  // Spawn 0 is the player's, on the deck facing the void. The sandbox puts dummies on spawns 2, 4 and 6: an
  // arc 12–17 m in front of the player, facing it, so the first boost-ram is one Shift tap away.
  const deck = 1.3;
  const player = polar(38, 0, deck);
  /** Yaw that faces from `a` toward `b`. */
  const facing = (a: V3, b: V3) => Math.atan2(a[0] - b[0], a[2] - b[2]);
  const dummy = (r: number, a: number): SpawnDef => {
    const pos = polar(r, a, deck);
    return { pos, yaw: facing(pos, player) };
  };
  spawns.push({ pos: player, yaw: faceCentre(0) });
  spawns.push({ pos: polar(38, Math.PI, deck), yaw: faceCentre(Math.PI) });
  spawns.push(dummy(28, 0.45));
  spawns.push({ pos: polar(38, Math.PI / 2, deck), yaw: faceCentre(Math.PI / 2) });
  spawns.push(dummy(25, 0));
  spawns.push({ pos: polar(38, -Math.PI / 2, deck), yaw: faceCentre(-Math.PI / 2) });
  spawns.push(dummy(28, -0.45));
  spawns.push({ pos: polar(38, (3 * Math.PI) / 4, deck), yaw: faceCentre((3 * Math.PI) / 4) });

  return {
    id: 'thruster-toybox',
    name: 'Thruster Toybox',
    colliders,
    anchors: [],
    hazards,
    rails: [],
    spawns,
    center: [0, 0, 0],
    killY: -40,
    ceilingY: 90,
    blastRadius: 80,
  };
}

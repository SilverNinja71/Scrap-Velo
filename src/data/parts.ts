/**
 * Scrap-Velo parts registry: 36 modular parts (six per socket) with Mk I–III upgrade deltas and two
 * branching evolutions each. Copied verbatim from "Parts Registry — Scrap-Velo 36 Modular Parts and 72
 * Evolutions"; keep it that way so the design doc can be re-pasted. `mkUpgrades` and evolution `bonusStats`
 * are additive deltas on top of `baseStats` (see loadout.ts). Plain data: no imports, no code.
 */
export type SocketType = 'head' | 'core' | 'arm_l' | 'arm_r' | 'legs' | 'shoulder';

export interface StatDelta {
  mass: number;
  thrustPower: number;
  dashImpulse: number;
  ramDamageMultiplier: number;
  heatCapacity: number;
  coolingRate: number;
  partIntegrity: number;
}

export interface PartEvolution {
  id: string;
  name: string;
  branchTheme: string;
  craftCostAlloys: number;
  requiresEvolutionCore: boolean;
  bonusStats: StatDelta;
  specialTrait: string;
}

export interface MechPartDef {
  id: string;
  name: string;
  socket: SocketType;
  silhouetteNotes: string;
  tradeoffSummary: string;
  baseStats: StatDelta;
  mkUpgrades: {
    mk1: StatDelta;
    mk2: StatDelta;
    mk3: StatDelta;
  };
  evolutions: [PartEvolution, PartEvolution];
}

export const MECH_PARTS: MechPartDef[] = [
  // ==================== 1. HEADS (6) ====================
  {
    id: 'head_strider_visor',
    name: 'Strider Standard Visor',
    socket: 'head',
    silhouetteNotes: 'Chamfered angular helm with a single horizontal cyan visor slit and dual side antennae.',
    tradeoffSummary: 'Balanced integrity and cooling with no extreme weaknesses or spikes.',
    baseStats: { mass: 11, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 1.0, heatCapacity: 5, coolingRate: 2, partIntegrity: 85 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 6 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 1, partIntegrity: 12 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'head_strider_hawk', name: 'Hawk Telemetry Cowl', branchTheme: 'Speed / Lock-On', craftCostAlloys: 220, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 2, dashImpulse: 2, ramDamageMultiplier: 0.05, heatCapacity: 0, coolingRate: 2, partIntegrity: -10 }, specialTrait: 'Widens soft target-lock cone by 20% at the cost of thinner brow armor.' },
      { id: 'head_strider_bastion', name: 'Bastion Command Crest', branchTheme: 'Armor / Stability', craftCostAlloys: 260, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: -0.5, ramDamageMultiplier: 0.08, heatCapacity: 4, coolingRate: -1, partIntegrity: 25 }, specialTrait: 'Reduces incoming head-break stagger by 25%.' },
    ],
  },
  {
    id: 'head_saw_crest',
    name: 'Ripper Saw Crest',
    socket: 'head',
    silhouetteNotes: 'Forward-swept motorized circular saw fin mounted atop a narrow exposed hydraulic neck.',
    tradeoffSummary: 'Massive boost-ram shred damage, but thin neck snaps off easily under fire.',
    baseStats: { mass: 12, thrustPower: 0, dashImpulse: 2, ramDamageMultiplier: 1.35, heatCapacity: 2, coolingRate: 0, partIntegrity: 55 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.05, heatCapacity: 0, coolingRate: 0, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 0.1, heatCapacity: 1, coolingRate: 0, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 0.5, dashImpulse: 1.5, ramDamageMultiplier: 0.15, heatCapacity: 2, coolingRate: 0, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'head_buzzsaw_apex', name: 'Apex Buzzsaw Horn', branchTheme: 'Max Ram Shred', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 0.2, heatCapacity: -2, coolingRate: -2, partIntegrity: -10 }, specialTrait: 'Boost-ramming at 70+ mph deals 1.5x partIntegrity damage to enemy Cores.' },
      { id: 'head_serrated_guard', name: 'Serrated Collar Helm', branchTheme: 'Reinforced Ram', craftCostAlloys: 290, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.1, heatCapacity: 2, coolingRate: -1, partIntegrity: 22 }, specialTrait: 'Adds neck collar plating so the saw survives glancing clashes.' },
    ],
  },
  {
    id: 'head_heavy_bunker',
    name: 'Bunker Dome Head',
    socket: 'head',
    silhouetteNotes: 'Thick chamfered turret-style dome with recessed amber optic slit and heavy collar bolts.',
    tradeoffSummary: 'Highest head integrity and knockback resistance, but heavy mass and traps Heat.',
    baseStats: { mass: 18, thrustPower: 0, dashImpulse: -1, ramDamageMultiplier: 1.15, heatCapacity: 8, coolingRate: -3, partIntegrity: 110 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 0, partIntegrity: 8 },
      mk2: { mass: 1, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.04, heatCapacity: 4, coolingRate: 0.5, partIntegrity: 16 },
      mk3: { mass: 1.5, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.06, heatCapacity: 6, coolingRate: 1, partIntegrity: 24 },
    },
    evolutions: [
      { id: 'head_anvil_ram', name: 'Anvil Battering Brow', branchTheme: 'Heavy Impact', craftCostAlloys: 340, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 0.2, heatCapacity: 2, coolingRate: -2, partIntegrity: 20 }, specialTrait: 'Head-on Boost-Clashes win tiebreakers against lighter chassis.' },
      { id: 'head_vented_dome', name: 'Louvered Bunker Cap', branchTheme: 'Thermal Tank', craftCostAlloys: 300, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 1, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 6, coolingRate: 4, partIntegrity: 10 }, specialTrait: 'Top exhaust louvers cancel the base heat-trapping penalty.' },
    ],
  },
  {
    id: 'head_vented_aero',
    name: 'Aero-Vent Fin Head',
    socket: 'head',
    silhouetteNotes: 'Sleek wedge-shaped nosecone with open side radiator gills and glowing cyan optic strip.',
    tradeoffSummary: 'Rapid passive cooling and ultra-lightweight, but shatters in one heavy ram.',
    baseStats: { mass: 8, thrustPower: 2, dashImpulse: 2, ramDamageMultiplier: 0.85, heatCapacity: 2, coolingRate: 8, partIntegrity: 48 },
    mkUpgrades: {
      mk1: { mass: -0.3, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0, heatCapacity: 1, coolingRate: 1, partIntegrity: 3 },
      mk2: { mass: -0.6, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 2, partIntegrity: 6 },
      mk3: { mass: -1, thrustPower: 1.5, dashImpulse: 1.5, ramDamageMultiplier: 0.04, heatCapacity: 3, coolingRate: 3, partIntegrity: 10 },
    },
    evolutions: [
      { id: 'head_cryo_gills', name: 'Cryo-Gill Interceptor', branchTheme: 'Max Cooling', craftCostAlloys: 240, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: -0.05, heatCapacity: 4, coolingRate: 6, partIntegrity: -5 }, specialTrait: 'Grazing Coolant Waterfalls grants 2 seconds of zero-heat thrust.' },
      { id: 'head_dart_fairing', name: 'Dart Fairing Cowl', branchTheme: 'Dash Speed', craftCostAlloys: 260, requiresEvolutionCore: true, bonusStats: { mass: 0, thrustPower: 3, dashImpulse: 4, ramDamageMultiplier: 0.1, heatCapacity: 0, coolingRate: 2, partIntegrity: 8 }, specialTrait: 'Slices air resistance during quick-boost dashes (+10% dash range).' },
    ],
  },
  {
    id: 'head_arc_sensor',
    name: 'Arc-Dish Radar Pod',
    socket: 'head',
    silhouetteNotes: 'Asymmetric sensor pod with rotating chamfered dish and dual glowing target lenses.',
    tradeoffSummary: 'Boosts dash tracking and weak-point precision, but wide dish catches stray hits.',
    baseStats: { mass: 10, thrustPower: 1, dashImpulse: 2.5, ramDamageMultiplier: 1.05, heatCapacity: 6, coolingRate: 3, partIntegrity: 65 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.03, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 1, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1.5, ramDamageMultiplier: 0.09, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'head_weakpoint_eye', name: 'Weak-Point Laser Eye', branchTheme: 'Precision Crit', craftCostAlloys: 280, requiresEvolutionCore: true, bonusStats: { mass: 0, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 0.15, heatCapacity: 2, coolingRate: 1, partIntegrity: -5 }, specialTrait: 'Manual weak-point hits deal +25% bonus Instability.' },
      { id: 'head_armored_radome', name: 'Armored Radome Shell', branchTheme: 'Utility Tank', craftCostAlloys: 270, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 5, coolingRate: 3, partIntegrity: 25 }, specialTrait: 'Expands off-screen threat chevron warning range by 35m.' },
    ],
  },
  {
    id: 'head_furnace_mask',
    name: 'Forge-Mask Skull',
    socket: 'head',
    silhouetteNotes: 'Industrial slag-mask faceplate with glowing orange intake vents and jagged cheek guards.',
    tradeoffSummary: 'Converts high Heat into extra ram damage, pushing risky overheat playstyles.',
    baseStats: { mass: 13, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 1.2, heatCapacity: 10, coolingRate: -2, partIntegrity: 80 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 0, partIntegrity: 5 },
      mk2: { mass: 1, thrustPower: 1, dashImpulse: 0.5, ramDamageMultiplier: 0.08, heatCapacity: 4, coolingRate: 0, partIntegrity: 10 },
      mk3: { mass: 1, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.12, heatCapacity: 6, coolingRate: 0.5, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'head_slag_overdrive', name: 'Overheat Slag Visor', branchTheme: 'Thermal Risk', craftCostAlloys: 350, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0.2, heatCapacity: 8, coolingRate: -3, partIntegrity: 5 }, specialTrait: 'Above 75% Heat, all boost-rams ignite targets for +15% Instability.' },
      { id: 'head_quench_plate', name: 'Quench-Cooled Mask', branchTheme: 'Balanced Thermal', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.05, heatCapacity: 6, coolingRate: 5, partIntegrity: 18 }, specialTrait: 'Reduces overheat stall duration from 2.0s to 1.1s.' },
    ],
  },

  // ==================== 2. CORES (6) ====================
  {
    id: 'core_vanguard_chassis',
    name: 'Vanguard Frame Core',
    socket: 'core',
    silhouetteNotes: 'Crisp chamfered chest block with twin angled dorsal thrusters and recessed central reactor.',
    tradeoffSummary: 'Reliable all-round reactor with steady thrust and solid socket mounting.',
    baseStats: { mass: 32, thrustPower: 20, dashImpulse: 10, ramDamageMultiplier: 1.0, heatCapacity: 24, coolingRate: 5, partIntegrity: 150 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 8 },
      mk2: { mass: 1, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0.04, heatCapacity: 4, coolingRate: 1, partIntegrity: 16 },
      mk3: { mass: 1.5, thrustPower: 6, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 6, coolingRate: 1.5, partIntegrity: 24 },
    },
    evolutions: [
      { id: 'core_vanguard_turbo', name: 'Turbo-Twin Vanguard', branchTheme: 'High Thrust', craftCostAlloys: 380, requiresEvolutionCore: true, bonusStats: { mass: -3, thrustPower: 8, dashImpulse: 4, ramDamageMultiplier: 0.05, heatCapacity: 2, coolingRate: 2, partIntegrity: -15 }, specialTrait: 'Twin overboosters raise top cruise speed by 12 mph.' },
      { id: 'core_vanguard_aegis', name: 'Aegis Bulkhead Core', branchTheme: 'Armored Core', craftCostAlloys: 420, requiresEvolutionCore: true, bonusStats: { mass: 8, thrustPower: 2, dashImpulse: -1, ramDamageMultiplier: 0.1, heatCapacity: 8, coolingRate: 0, partIntegrity: 30 }, specialTrait: 'Reduces knockback received by 15% when above 100% Instability.' },
    ],
  },
  {
    id: 'core_valkyrie_feather',
    name: 'Valkyrie Feather Core',
    socket: 'core',
    silhouetteNotes: 'Ultra-slim aerodynamic chest with swept winglet stabilizers and exposed cyan turbine spine.',
    tradeoffSummary: 'Blistering acceleration and dash velocity, but lowest core integrity.',
    baseStats: { mass: 22, thrustPower: 28, dashImpulse: 16, ramDamageMultiplier: 0.9, heatCapacity: 18, coolingRate: 8, partIntegrity: 115 },
    mkUpgrades: {
      mk1: { mass: -0.5, thrustPower: 2, dashImpulse: 1.5, ramDamageMultiplier: 0, heatCapacity: 1, coolingRate: 1, partIntegrity: 5 },
      mk2: { mass: -1, thrustPower: 4, dashImpulse: 3, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 2, partIntegrity: 10 },
      mk3: { mass: -1.5, thrustPower: 6, dashImpulse: 4.5, ramDamageMultiplier: 0.04, heatCapacity: 3, coolingRate: 3, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'core_seraph_slipstream', name: 'Seraph Slipstream Core', branchTheme: 'Max Agility', craftCostAlloys: 400, requiresEvolutionCore: true, bonusStats: { mass: -4, thrustPower: 7, dashImpulse: 6, ramDamageMultiplier: -0.05, heatCapacity: -2, coolingRate: 4, partIntegrity: -10 }, specialTrait: 'Dash-canceling resets directional momentum instantaneously.' },
      { id: 'core_valkyrie_lancer', name: 'Valkyrie Lancer Core', branchTheme: 'Speed Rammer', craftCostAlloys: 410, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 4, dashImpulse: 3, ramDamageMultiplier: 0.25, heatCapacity: 4, coolingRate: 0, partIntegrity: 15 }, specialTrait: 'Adds forward nose-cone keel that spikes ram damage above 80 mph.' },
    ],
  },
  {
    id: 'core_anvil_furnace',
    name: 'Anvil Siege Core',
    socket: 'core',
    silhouetteNotes: 'Broad rectangular armored block with thick roll-cage ribs and heavy ventral vents.',
    tradeoffSummary: 'Massive integrity and heat capacity, but sluggish acceleration and heavy mass.',
    baseStats: { mass: 45, thrustPower: 14, dashImpulse: 6, ramDamageMultiplier: 1.3, heatCapacity: 34, coolingRate: -2, partIntegrity: 180 },
    mkUpgrades: {
      mk1: { mass: 1, thrustPower: 1.5, dashImpulse: 0.5, ramDamageMultiplier: 0.03, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 8 },
      mk2: { mass: 2, thrustPower: 3, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 4, coolingRate: 1, partIntegrity: 16 },
      mk3: { mass: 3, thrustPower: 4.5, dashImpulse: 1.5, ramDamageMultiplier: 0.09, heatCapacity: 6, coolingRate: 1.5, partIntegrity: 24 },
    },
    evolutions: [
      { id: 'core_juggernaut_hull', name: 'Juggernaut Reactor Hull', branchTheme: 'Unstoppable Tank', craftCostAlloys: 480, requiresEvolutionCore: true, bonusStats: { mass: 6, thrustPower: 2, dashImpulse: 0, ramDamageMultiplier: 0.2, heatCapacity: 6, coolingRate: -2, partIntegrity: 30 }, specialTrait: 'Survives ring-out launches up to 15% further before barrier break.' },
      { id: 'core_anvil_vented', name: 'Boiler-Vent Siege Core', branchTheme: 'Sustained Brawl', craftCostAlloys: 440, requiresEvolutionCore: true, bonusStats: { mass: -4, thrustPower: 5, dashImpulse: 2, ramDamageMultiplier: 0.05, heatCapacity: 4, coolingRate: 7, partIntegrity: 10 }, specialTrait: 'Releases a steam burst on Boost-Clash that cools 20% Heat.' },
    ],
  },
  {
    id: 'core_cryo_manifold',
    name: 'Cryo-Manifold Core',
    socket: 'core',
    silhouetteNotes: 'Cylindrical ribbed coolant tank chest with frosted matte-white plates and glowing blue pipes.',
    tradeoffSummary: 'Exceptional passive cooling for nonstop dashing, but lower raw thrust power.',
    baseStats: { mass: 29, thrustPower: 17, dashImpulse: 13, ramDamageMultiplier: 0.95, heatCapacity: 26, coolingRate: 14, partIntegrity: 140 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 1.5, partIntegrity: 6 },
      mk2: { mass: 0, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0.04, heatCapacity: 4, coolingRate: 3, partIntegrity: 12 },
      mk3: { mass: 0, thrustPower: 4.5, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 6, coolingRate: 4.5, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'core_glacier_burst', name: 'Glacier Flash-Cool Core', branchTheme: 'Zero-Heat Dash', craftCostAlloys: 390, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 3, dashImpulse: 5, ramDamageMultiplier: 0, heatCapacity: 4, coolingRate: 8, partIntegrity: -10 }, specialTrait: 'Quick-boost dashes generate 35% less Heat.' },
      { id: 'core_subzero_plate', name: 'Subzero Armored Core', branchTheme: 'Coolant Tank', craftCostAlloys: 410, requiresEvolutionCore: true, bonusStats: { mass: 5, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.1, heatCapacity: 8, coolingRate: 5, partIntegrity: 25 }, specialTrait: 'Absorbs molten forge vent heat spikes at half rate.' },
    ],
  },
  {
    id: 'core_reactor_overdrive',
    name: 'Overdrive Plasma Core',
    socket: 'core',
    silhouetteNotes: 'Exposed glowing orange plasma sphere caged inside dark gunmetal sternum ribs.',
    tradeoffSummary: 'Extreme thrust and ram multiplier, but low heat ceiling risks frequent stalls.',
    baseStats: { mass: 28, thrustPower: 32, dashImpulse: 14, ramDamageMultiplier: 1.25, heatCapacity: 14, coolingRate: -1, partIntegrity: 125 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.04, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 5 },
      mk2: { mass: 0, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0.08, heatCapacity: 2, coolingRate: 1, partIntegrity: 10 },
      mk3: { mass: 0, thrustPower: 6, dashImpulse: 3, ramDamageMultiplier: 0.12, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'core_nova_discharge', name: 'Nova Discharge Core', branchTheme: 'Glass Cannon', craftCostAlloys: 460, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 8, dashImpulse: 5, ramDamageMultiplier: 0.25, heatCapacity: -4, coolingRate: -2, partIntegrity: -15 }, specialTrait: 'Overheating triggers a radial shockwave that knocks nearby enemies back.' },
      { id: 'core_stabilized_plasma', name: 'Stabilized Plasma Cage', branchTheme: 'Controlled Power', craftCostAlloys: 430, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0.1, heatCapacity: 10, coolingRate: 4, partIntegrity: 20 }, specialTrait: 'Expands safe Heat threshold before stall warning.' },
    ],
  },
  {
    id: 'core_gyro_spin',
    name: 'Gyro-Pivot Core',
    socket: 'core',
    silhouetteNotes: 'Circular gimbaled chest ring with dual side-mounted vernier nozzles for rapid yaw/roll.',
    tradeoffSummary: 'Unmatched mid-air turn control and parry recovery, with moderate armor.',
    baseStats: { mass: 27, thrustPower: 22, dashImpulse: 15, ramDamageMultiplier: 1.05, heatCapacity: 22, coolingRate: 6, partIntegrity: 135 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 1.5, dashImpulse: 1.5, ramDamageMultiplier: 0.02, heatCapacity: 1.5, coolingRate: 0.5, partIntegrity: 6 },
      mk2: { mass: 0, thrustPower: 3, dashImpulse: 3, ramDamageMultiplier: 0.04, heatCapacity: 3, coolingRate: 1, partIntegrity: 12 },
      mk3: { mass: 0, thrustPower: 4.5, dashImpulse: 4.5, ramDamageMultiplier: 0.06, heatCapacity: 4.5, coolingRate: 1.5, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'core_vector_gyro', name: 'Vector-Lock Gyro Core', branchTheme: 'Evasive Duelist', craftCostAlloys: 370, requiresEvolutionCore: true, bonusStats: { mass: -3, thrustPower: 5, dashImpulse: 6, ramDamageMultiplier: 0, heatCapacity: 2, coolingRate: 4, partIntegrity: -5 }, specialTrait: 'Air-brake dodges cost 10% less Heat.' },
      { id: 'core_flywheel_ram', name: 'Flywheel Kinetic Core', branchTheme: 'Spinning Ram', craftCostAlloys: 390, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0.2, heatCapacity: 4, coolingRate: 1, partIntegrity: 20 }, specialTrait: 'Chaining two dashes within 1s boosts ramDamageMultiplier by +0.2.' },
    ],
  },

  // ==================== 3. LEFT ARMS (6) ====================
  {
    id: 'arml_pile_bunker',
    name: 'Scrap Pile-Bunker (L)',
    socket: 'arm_l',
    silhouetteNotes: 'Heavy hydraulic piston gauntlet with matte-orange impact plate and exposed steel rod.',
    tradeoffSummary: 'Devastating close-range punch and ram bonus, but heavy and adds Heat.',
    baseStats: { mass: 16, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 1.3, heatCapacity: 2, coolingRate: -2, partIntegrity: 110 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 0, coolingRate: 0, partIntegrity: 6 },
      mk2: { mass: 1, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.08, heatCapacity: 1, coolingRate: 0, partIntegrity: 12 },
      mk3: { mass: 1.5, thrustPower: 0.5, dashImpulse: 1.5, ramDamageMultiplier: 0.12, heatCapacity: 1, coolingRate: 0, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'arml_mag_bunker', name: 'Mag-Rail Pile-Bunker (L)', branchTheme: 'Kinetic Burst', craftCostAlloys: 330, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 1, dashImpulse: 4, ramDamageMultiplier: 0.2, heatCapacity: 0, coolingRate: -2, partIntegrity: 10 }, specialTrait: 'Firing on impact triggers an extra 20ms hit-stop shockwave.' },
      { id: 'arml_fortress_ram', name: 'Fortress Shield-Bunker (L)', branchTheme: 'Armored Guard', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.05, heatCapacity: 4, coolingRate: 1, partIntegrity: 30 }, specialTrait: 'Blocks 30% of incoming frontal Instability while charging.' },
    ],
  },
  {
    id: 'arml_pulse_repeater',
    name: 'Pulse Rivet Repeater (L)',
    socket: 'arm_l',
    silhouetteNotes: 'Compact twin-barrel pneumatic rivet gun forearm with chamfered cobalt casing.',
    tradeoffSummary: 'Steady chip damage and part-integrity wear at mid-range, low ram power.',
    baseStats: { mass: 10, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.9, heatCapacity: 3, coolingRate: 2, partIntegrity: 75 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.01, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 1, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.03, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'arml_gatling_rivet', name: 'Hyper-Rivet Shredder (L)', branchTheme: 'Part Stripper', craftCostAlloys: 280, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0, heatCapacity: 2, coolingRate: -2, partIntegrity: 5 }, specialTrait: 'Rapid bursts deal +30% bonus damage to exposed armor plates.' },
      { id: 'arml_vented_carbine', name: 'Vented Pulse Carbine (L)', branchTheme: 'Low-Heat Poke', craftCostAlloys: 260, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 2, dashImpulse: 2, ramDamageMultiplier: 0.05, heatCapacity: 3, coolingRate: 4, partIntegrity: 12 }, specialTrait: 'Firing generates 40% less Heat.' },
    ],
  },
  {
    id: 'arml_repulsor_shield',
    name: 'Mag-Buckler Arm (L)',
    socket: 'arm_l',
    silhouetteNotes: 'Angular hexagonal slab shield mounted on a reinforced forearm pivot with glowing rim strip.',
    tradeoffSummary: 'High arm integrity and forgiving parry window, but sacrifices left-hand offense.',
    baseStats: { mass: 15, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 1.05, heatCapacity: 6, coolingRate: 1, partIntegrity: 135 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 8 },
      mk2: { mass: 1, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 1, partIntegrity: 16 },
      mk3: { mass: 1, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 24 },
    },
    evolutions: [
      { id: 'arml_reflect_aegis', name: 'Reflector Aegis Slab (L)', branchTheme: 'Parry Counter', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 0, dashImpulse: 2, ramDamageMultiplier: 0.15, heatCapacity: 4, coolingRate: 2, partIntegrity: 20 }, specialTrait: 'Widens Boost-Clash parry window by 60ms.' },
      { id: 'arml_spike_buckler', name: 'Spiked Breaker Shield (L)', branchTheme: 'Ram Defense', craftCostAlloys: 300, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 0.25, heatCapacity: 2, coolingRate: -1, partIntegrity: 15 }, specialTrait: 'Shield-bashing reflects 25% of impact velocity back as Instability.' },
    ],
  },
  {
    id: 'arml_vernier_claw',
    name: 'Vernier Thruster Claw (L)',
    socket: 'arm_l',
    silhouetteNotes: 'Sleek three-pronged mechanical claw housing a lateral quick-boost thruster nozzle.',
    tradeoffSummary: 'Adds lateral dash snap and cooling, but fragile claw fingers shear easily.',
    baseStats: { mass: 8, thrustPower: 5, dashImpulse: 4, ramDamageMultiplier: 0.95, heatCapacity: 2, coolingRate: 4, partIntegrity: 60 },
    mkUpgrades: {
      mk1: { mass: -0.2, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: -0.4, thrustPower: 2, dashImpulse: 1.5, ramDamageMultiplier: 0.04, heatCapacity: 1, coolingRate: 1, partIntegrity: 8 },
      mk3: { mass: -0.5, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 1.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'arml_razor_talon', name: 'Razor Dash Talon (L)', branchTheme: 'Flank Shred', craftCostAlloys: 270, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 3, dashImpulse: 4, ramDamageMultiplier: 0.18, heatCapacity: 0, coolingRate: 2, partIntegrity: -5 }, specialTrait: 'Lateral dash attacks deal bonus sever damage to enemy arms.' },
      { id: 'arml_stabilizer_fin', name: 'Coolant Fin Claw (L)', branchTheme: 'Aerial Control', craftCostAlloys: 250, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0, heatCapacity: 4, coolingRate: 6, partIntegrity: 15 }, specialTrait: 'Improves mid-air strafe recovery after heavy knockback.' },
    ],
  },
  {
    id: 'arml_arc_welder',
    name: 'Arc-Plasma Cutter (L)',
    socket: 'arm_l',
    silhouetteNotes: 'Industrial torch-blade forearm with glowing orange plasma prongs and ceramic heat shield.',
    tradeoffSummary: 'Melts partIntegrity fast at close range, but builds Heat rapidly.',
    baseStats: { mass: 12, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 1.2, heatCapacity: 4, coolingRate: -3, partIntegrity: 85 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.03, heatCapacity: 1, coolingRate: 0, partIntegrity: 5 },
      mk2: { mass: 0.5, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 10 },
      mk3: { mass: 0.5, thrustPower: 1, dashImpulse: 1.5, ramDamageMultiplier: 0.09, heatCapacity: 3, coolingRate: 0.5, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'arml_plasma_lance', name: 'Superheated Torch Lance (L)', branchTheme: 'Armor Melter', craftCostAlloys: 340, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 2, dashImpulse: 3, ramDamageMultiplier: 0.2, heatCapacity: 2, coolingRate: -3, partIntegrity: 5 }, specialTrait: 'Deals 2x damage to intact armor plates.' },
      { id: 'arml_insulated_cutter', name: 'Ceramic-Shielded Cutter (L)', branchTheme: 'Heat Safe', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 0.08, heatCapacity: 6, coolingRate: 4, partIntegrity: 22 }, specialTrait: 'Eliminates self-heating penalty on sustained plasma swings.' },
    ],
  },
  {
    id: 'arml_scrap_flak',
    name: 'Scrap-Flak Scattergun (L)',
    socket: 'arm_l',
    silhouetteNotes: 'Boxy wide-bore blunderbuss forearm packed with magnetic shrapnel drums.',
    tradeoffSummary: 'Huge close-range knockback blast that punishes rushers, slow reload and heavy.',
    baseStats: { mass: 14, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 1.1, heatCapacity: 4, coolingRate: 0, partIntegrity: 95 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 5 },
      mk2: { mass: 0.5, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 10 },
      mk3: { mass: 1, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 1, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'arml_mag_shotgun', name: 'Mag-Burst Cannon (L)', branchTheme: 'Ring-Out Blast', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 0, dashImpulse: 2, ramDamageMultiplier: 0.15, heatCapacity: 2, coolingRate: -1, partIntegrity: 10 }, specialTrait: 'Point-blank blasts add +20% knockback to enemies above 80% Instability.' },
      { id: 'arml_choke_flak', name: 'Choked Shrapnel Bore (L)', branchTheme: 'Swarm Clear', craftCostAlloys: 290, requiresEvolutionCore: true, bonusStats: { mass: 0, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.05, heatCapacity: 4, coolingRate: 3, partIntegrity: 15 }, specialTrait: 'Tightens shrapnel cone for reliable mid-range Swarm bot clears.' },
    ],
  },

  // ==================== 4. RIGHT ARMS (6) ====================
  {
    id: 'armr_kinetic_hammer',
    name: 'Hydraulic Wrecking Fist (R)',
    socket: 'arm_r',
    silhouetteNotes: 'Oversized chamfered steel gauntlet with twin shock-absorber pistons and hazard stripes.',
    tradeoffSummary: 'Signature heavy ramming weapon with huge hit-stop, slows lateral turning.',
    baseStats: { mass: 17, thrustPower: 0, dashImpulse: 2, ramDamageMultiplier: 1.4, heatCapacity: 3, coolingRate: -2, partIntegrity: 120 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.05, heatCapacity: 0, coolingRate: 0, partIntegrity: 6 },
      mk2: { mass: 1, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 0.1, heatCapacity: 1, coolingRate: 0, partIntegrity: 12 },
      mk3: { mass: 1.5, thrustPower: 0.5, dashImpulse: 1.5, ramDamageMultiplier: 0.15, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'armr_rocket_knuckle', name: 'Rocket-Assisted Knuckle (R)', branchTheme: '80mph Finisher', craftCostAlloys: 360, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 3, dashImpulse: 5, ramDamageMultiplier: 0.25, heatCapacity: 0, coolingRate: -3, partIntegrity: 5 }, specialTrait: 'Triggers 80ms hit-stop and shatters 65 mph barriers on contact.' },
      { id: 'armr_hydraulic_maul', name: 'Reinforced Iron Maul (R)', branchTheme: 'Durable Brawler', craftCostAlloys: 330, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: 1, ramDamageMultiplier: 0.15, heatCapacity: 4, coolingRate: 1, partIntegrity: 30 }, specialTrait: 'Cannot be sheared off until Core drops below 40% integrity.' },
    ],
  },
  {
    id: 'armr_rail_lance',
    name: 'Magnetic Rail-Lance (R)',
    socket: 'arm_r',
    silhouetteNotes: 'Long tapered dual-rail electromagnetic spear housing glowing cyan acceleration coils.',
    tradeoffSummary: 'Long reach and lethal high-speed skewer damage, very fragile if hit from the side.',
    baseStats: { mass: 12, thrustPower: 2, dashImpulse: 3, ramDamageMultiplier: 1.35, heatCapacity: 4, coolingRate: 0, partIntegrity: 65 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 1, coolingRate: 0, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.08, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1.5, ramDamageMultiplier: 0.12, heatCapacity: 3, coolingRate: 1, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'armr_hyper_skewer', name: 'Hyper-Velocity Skewer (R)', branchTheme: 'Max Speed Ram', craftCostAlloys: 350, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 3, dashImpulse: 5, ramDamageMultiplier: 0.25, heatCapacity: 0, coolingRate: -2, partIntegrity: -5 }, specialTrait: 'Pierces straight through targets at 90+ mph for double Instability.' },
      { id: 'armr_guarded_halberd', name: 'Guarded Mag-Halberd (R)', branchTheme: 'Balanced Reach', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 0.12, heatCapacity: 4, coolingRate: 2, partIntegrity: 20 }, specialTrait: 'Adds side-guard plates that protect the rail barrel during clashes.' },
    ],
  },
  {
    id: 'armr_rotary_slugger',
    name: 'Rotary Slug Cannon (R)',
    socket: 'arm_r',
    silhouetteNotes: 'Six-barrel rotating industrial autocannon wrapped in matte-charcoal cooling shrouds.',
    tradeoffSummary: 'Sustained mid-range pressure that forces enemy dashes, heats up fast.',
    baseStats: { mass: 15, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.95, heatCapacity: 5, coolingRate: -2, partIntegrity: 95 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 5 },
      mk2: { mass: 0.5, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.03, heatCapacity: 2, coolingRate: 1, partIntegrity: 10 },
      mk3: { mass: 1, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'armr_tungsten_rotary', name: 'Tungsten Shredder Gun (R)', branchTheme: 'Armor Break', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.05, heatCapacity: 3, coolingRate: -2, partIntegrity: 15 }, specialTrait: 'Heavy slugs deal bonus stagger to high-mass Anvil builds.' },
      { id: 'armr_coolant_rotary', name: 'Liquid-Cooled Rotary (R)', branchTheme: 'Sustained Fire', craftCostAlloys: 300, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0, heatCapacity: 6, coolingRate: 5, partIntegrity: 10 }, specialTrait: 'Allows continuous firing for 50% longer before Heat spikes.' },
    ],
  },
  {
    id: 'armr_blade_gauntlet',
    name: 'High-Freq Scrap Blade (R)',
    socket: 'arm_r',
    silhouetteNotes: 'Folded industrial shear-blade mounted along a sleek cobalt forearm with glowing edge.',
    tradeoffSummary: 'Fast slash combo and light weight, low direct knockback compared to heavy fists.',
    baseStats: { mass: 10, thrustPower: 3, dashImpulse: 3, ramDamageMultiplier: 1.2, heatCapacity: 3, coolingRate: 3, partIntegrity: 75 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.03, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 1, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1.5, ramDamageMultiplier: 0.09, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'armr_dual_shear', name: 'Twin-Edge Razor Arm (R)', branchTheme: 'Speed Duelist', craftCostAlloys: 290, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 3, dashImpulse: 4, ramDamageMultiplier: 0.15, heatCapacity: 0, coolingRate: 2, partIntegrity: -5 }, specialTrait: 'Slashes during quick-boost dashes sever Weak-Point limbs 25% faster.' },
      { id: 'armr_breaker_cleaver', name: 'Heavy Breaker Cleaver (R)', branchTheme: 'Knockback Edge', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.2, heatCapacity: 3, coolingRate: 0, partIntegrity: 20 }, specialTrait: 'Adds heavy blade spine for stronger ring-out launches.' },
    ],
  },
  {
    id: 'armr_ion_blaster',
    name: 'Ion Arc Carbine (R)',
    socket: 'arm_r',
    silhouetteNotes: 'Clean matte-white plasma rifle forearm with exposed cyan capacitor fins.',
    tradeoffSummary: 'High projectile speed and solid cooling, minimal melee ram presence.',
    baseStats: { mass: 11, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.85, heatCapacity: 5, coolingRate: 5, partIntegrity: 70 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0, heatCapacity: 1, coolingRate: 1, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 1.5, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.04, heatCapacity: 3, coolingRate: 2, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'armr_overcharge_beam', name: 'Overcharge Ion Beam (R)', branchTheme: 'Burst Sniper', craftCostAlloys: 340, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.05, heatCapacity: 4, coolingRate: -2, partIntegrity: 0 }, specialTrait: 'Charged shots heat enemy cores by +20% on hit.' },
      { id: 'armr_cryo_carbine', name: 'Cryo-Capacitor Rifle (R)', branchTheme: 'Coolant Utility', craftCostAlloys: 300, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0, heatCapacity: 5, coolingRate: 7, partIntegrity: 10 }, specialTrait: 'Each landed hit vents 3% of your own Heat.' },
    ],
  },
  {
    id: 'armr_clamp_claw',
    name: 'Magnetic Clamp Vice (R)',
    socket: 'arm_r',
    silhouetteNotes: 'Heavy industrial pincer gauntlet with glowing orange electromagnetic grip pads.',
    tradeoffSummary: 'Locks onto targets during Boost-Clash and steals momentum, slow swing recovery.',
    baseStats: { mass: 15, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 1.25, heatCapacity: 4, coolingRate: 0, partIntegrity: 115 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.03, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 6 },
      mk2: { mass: 1, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 12 },
      mk3: { mass: 1, thrustPower: 0.5, dashImpulse: 1.5, ramDamageMultiplier: 0.09, heatCapacity: 3, coolingRate: 1, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'armr_slingshot_vice', name: 'Mag-Throw Vice (R)', branchTheme: 'Knockback Throw', craftCostAlloys: 330, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 2, dashImpulse: 3, ramDamageMultiplier: 0.2, heatCapacity: 2, coolingRate: -1, partIntegrity: 10 }, specialTrait: 'Winning a Boost-Clash flings the rival backward at 1.3x speed.' },
      { id: 'armr_crusher_pincer', name: 'Hydraulic Crusher Claw (R)', branchTheme: 'Part Breaker', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.15, heatCapacity: 4, coolingRate: 2, partIntegrity: 25 }, specialTrait: 'Deals +35% bonus damage directly to enemy Shoulder Add-Ons.' },
    ],
  },

  // ==================== 5. LEGS / THRUSTERS (6) ====================
  {
    id: 'legs_strider_biped',
    name: 'Strider Jump-Jet Legs',
    socket: 'legs',
    silhouetteNotes: 'Clean articulated humanoid mech legs with twin calf thruster pods and knee armor plates.',
    tradeoffSummary: 'Balanced aerial thrust, dash burst, and landing stability across all arenas.',
    baseStats: { mass: 24, thrustPower: 22, dashImpulse: 14, ramDamageMultiplier: 1.0, heatCapacity: 14, coolingRate: 4, partIntegrity: 110 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 6 },
      mk2: { mass: 0, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 1, partIntegrity: 12 },
      mk3: { mass: 0, thrustPower: 6, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'legs_strider_intercept', name: 'Interceptor Vector Legs', branchTheme: 'Speed / Dash', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: -3, thrustPower: 6, dashImpulse: 5, ramDamageMultiplier: 0.05, heatCapacity: 0, coolingRate: 2, partIntegrity: -10 }, specialTrait: 'Shortens quick-boost dash cooldown by 20%.' },
      { id: 'legs_strider_garrison', name: 'Garrison Heavy Greaves', branchTheme: 'Armor / Rail', craftCostAlloys: 340, requiresEvolutionCore: true, bonusStats: { mass: 5, thrustPower: 2, dashImpulse: 0, ramDamageMultiplier: 0.1, heatCapacity: 6, coolingRate: 1, partIntegrity: 25 }, specialTrait: 'Gains +15% extra acceleration when grinding Magnetic Rails.' },
    ],
  },
  {
    id: 'legs_reverse_joint',
    name: 'Raptor Reverse-Joints',
    socket: 'legs',
    silhouetteNotes: 'Digitigrade spring-loaded raptor legs with sleek rear-facing ankle thruster fins.',
    tradeoffSummary: 'Explosive vertical jump-jet burst and air dash, fragile knee actuators.',
    baseStats: { mass: 18, thrustPower: 26, dashImpulse: 20, ramDamageMultiplier: 1.05, heatCapacity: 10, coolingRate: 5, partIntegrity: 80 },
    mkUpgrades: {
      mk1: { mass: -0.3, thrustPower: 2, dashImpulse: 1.5, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: -0.6, thrustPower: 4, dashImpulse: 3, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 1, partIntegrity: 8 },
      mk3: { mass: -1, thrustPower: 6, dashImpulse: 4.5, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'legs_sky_mantis', name: 'Sky-Mantis Spring Legs', branchTheme: 'Max Verticality', craftCostAlloys: 330, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 6, dashImpulse: 6, ramDamageMultiplier: 0, heatCapacity: 0, coolingRate: 3, partIntegrity: -8 }, specialTrait: 'Vertical jump-jets gain +30% launch velocity.' },
      { id: 'legs_talon_kicker', name: 'Talon Dive-Kick Legs', branchTheme: 'Aerial Ram', craftCostAlloys: 350, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 3, dashImpulse: 4, ramDamageMultiplier: 0.25, heatCapacity: 2, coolingRate: 0, partIntegrity: 12 }, specialTrait: 'Downward diving rams deal +25% bonus knockback.' },
    ],
  },
  {
    id: 'legs_quad_fortress',
    name: 'Anvil Quad-Pylon Base',
    socket: 'legs',
    silhouetteNotes: 'Four-legged heavy industrial spider chassis with thick chamfered thigh shields.',
    tradeoffSummary: 'Highest leg integrity and knockback anchor, heavy mass slows climb speed.',
    baseStats: { mass: 36, thrustPower: 16, dashImpulse: 8, ramDamageMultiplier: 1.2, heatCapacity: 22, coolingRate: 0, partIntegrity: 145 },
    mkUpgrades: {
      mk1: { mass: 1, thrustPower: 1.5, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 8 },
      mk2: { mass: 1.5, thrustPower: 3, dashImpulse: 1, ramDamageMultiplier: 0.04, heatCapacity: 4, coolingRate: 1, partIntegrity: 16 },
      mk3: { mass: 2, thrustPower: 4.5, dashImpulse: 1.5, ramDamageMultiplier: 0.06, heatCapacity: 6, coolingRate: 1.5, partIntegrity: 24 },
    },
    evolutions: [
      { id: 'legs_siege_anchor', name: 'Magnetic Anchor Quad', branchTheme: 'Anti-Ringout', craftCostAlloys: 390, requiresEvolutionCore: true, bonusStats: { mass: 6, thrustPower: 2, dashImpulse: 0, ramDamageMultiplier: 0.15, heatCapacity: 6, coolingRate: 0, partIntegrity: 30 }, specialTrait: 'Reduces knockback distance by 20% while hovering over solid platforms.' },
      { id: 'legs_hover_quad', name: 'Hover-Skirt Quad Base', branchTheme: 'Glide Tank', craftCostAlloys: 360, requiresEvolutionCore: true, bonusStats: { mass: -4, thrustPower: 7, dashImpulse: 4, ramDamageMultiplier: 0.05, heatCapacity: 4, coolingRate: 4, partIntegrity: 10 }, specialTrait: 'Maintains horizontal hover speed with 30% less thruster Heat.' },
    ],
  },
  {
    id: 'legs_hover_turbines',
    name: 'Twin-Turbine Hover Pods',
    socket: 'legs',
    silhouetteNotes: 'Legless twin vectored jet-turbine nacelles with glowing cyan intake rings.',
    tradeoffSummary: 'Ultra-smooth continuous flight and rail-grinding, zero ground traction.',
    baseStats: { mass: 20, thrustPower: 30, dashImpulse: 16, ramDamageMultiplier: 0.95, heatCapacity: 12, coolingRate: 6, partIntegrity: 90 },
    mkUpgrades: {
      mk1: { mass: -0.2, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 5 },
      mk2: { mass: -0.4, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 1, partIntegrity: 10 },
      mk3: { mass: -0.5, thrustPower: 6, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'legs_afterburner_pods', name: 'Afterburner Jet Pods', branchTheme: 'Max Cruise', craftCostAlloys: 340, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 8, dashImpulse: 5, ramDamageMultiplier: 0.1, heatCapacity: -2, coolingRate: -2, partIntegrity: -10 }, specialTrait: 'Sustained flight easily hits 95+ mph without Forge Vents.' },
      { id: 'legs_ducted_coolers', name: 'Ducted Coolant Pods', branchTheme: 'Endless Flight', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0, heatCapacity: 6, coolingRate: 8, partIntegrity: 15 }, specialTrait: 'Passive hover generates near-zero Heat.' },
    ],
  },
  {
    id: 'legs_mag_skates',
    name: 'Mag-Rail Skate Greaves',
    socket: 'legs',
    silhouetteNotes: 'Sharp angular shin guards with glowing magnetic ski-runners built for rail grinding.',
    tradeoffSummary: 'Insane speed and cooling on Magnetic Rails, slower raw vertical climb.',
    baseStats: { mass: 21, thrustPower: 20, dashImpulse: 18, ramDamageMultiplier: 1.15, heatCapacity: 14, coolingRate: 7, partIntegrity: 95 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 1.5, dashImpulse: 1.5, ramDamageMultiplier: 0.03, heatCapacity: 1, coolingRate: 1, partIntegrity: 5 },
      mk2: { mass: 0, thrustPower: 3, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 2, partIntegrity: 10 },
      mk3: { mass: 0, thrustPower: 4.5, dashImpulse: 4.5, ramDamageMultiplier: 0.09, heatCapacity: 3, coolingRate: 3, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'legs_rail_slingshot', name: 'Rail-Slingshot Skates', branchTheme: 'Rail Speed', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 5, dashImpulse: 6, ramDamageMultiplier: 0.15, heatCapacity: 2, coolingRate: 3, partIntegrity: -5 }, specialTrait: 'Jumping off a Magnetic Rail preserves 100% rail velocity for 2.5s.' },
      { id: 'legs_ice_runners', name: 'Cryo-Runner Greaves', branchTheme: 'Coolant Drift', craftCostAlloys: 300, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 2, dashImpulse: 3, ramDamageMultiplier: 0.05, heatCapacity: 6, coolingRate: 7, partIntegrity: 18 }, specialTrait: 'Grinding Magnetic Rails cools Heat instead of building it.' },
    ],
  },
  {
    id: 'legs_piston_stompers',
    name: 'Piston Stomper Legs',
    socket: 'legs',
    silhouetteNotes: 'Thick industrial hydraulic legs with exposed silver cylinders and wide bolted feet.',
    tradeoffSummary: 'Huge forward dash impulse for sudden ram bursts, poor sustained hover efficiency.',
    baseStats: { mass: 29, thrustPower: 18, dashImpulse: 22, ramDamageMultiplier: 1.25, heatCapacity: 16, coolingRate: 1, partIntegrity: 125 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 1, dashImpulse: 1.5, ramDamageMultiplier: 0.03, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 7 },
      mk2: { mass: 1, thrustPower: 2, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 2, coolingRate: 1, partIntegrity: 14 },
      mk3: { mass: 1.5, thrustPower: 3, dashImpulse: 4.5, ramDamageMultiplier: 0.09, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 21 },
    },
    evolutions: [
      { id: 'legs_battering_pistons', name: 'Battering Piston Legs', branchTheme: 'Dash Ram', craftCostAlloys: 350, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 2, dashImpulse: 6, ramDamageMultiplier: 0.25, heatCapacity: 2, coolingRate: -2, partIntegrity: 15 }, specialTrait: 'First 0.4s of every dash gains +30% ramDamageMultiplier.' },
      { id: 'legs_shock_absorbers', name: 'Shock-Absorber Legs', branchTheme: 'Recovery', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 4, dashImpulse: 2, ramDamageMultiplier: 0.05, heatCapacity: 6, coolingRate: 4, partIntegrity: 25 }, specialTrait: 'Air-brake dodges recover instantly with zero end-lag.' },
    ],
  },

  // ==================== 6. SHOULDER ADD-ONS (6) ====================
  {
    id: 'shoulder_micro_missiles',
    name: 'Micro-Missile Pod',
    socket: 'shoulder',
    silhouetteNotes: 'Boxy 6-cell chamfered launcher pod mounted on a tilting dorsal arm.',
    tradeoffSummary: 'Locks onto dodging rivals to force mistakes, adds noticeable Heat per salvo.',
    baseStats: { mass: 9, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 1.0, heatCapacity: 2, coolingRate: -2, partIntegrity: 65 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.04, heatCapacity: 3, coolingRate: 1, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'shoulder_swarm_salvo', name: '12-Cell Swarm Pod', branchTheme: 'Swarm / Pressure', craftCostAlloys: 290, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 2, coolingRate: -3, partIntegrity: 5 }, specialTrait: 'Fires 12 micro-missiles that split across multiple Swarm targets.' },
      { id: 'shoulder_concussion_pod', name: 'Concussion Stagger Pod', branchTheme: '1v1 Setup', craftCostAlloys: 280, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 0, dashImpulse: 2, ramDamageMultiplier: 0.1, heatCapacity: 4, coolingRate: 0, partIntegrity: 15 }, specialTrait: 'Fires 2 heavy rockets that interrupt enemy dashes for easy ram setups.' },
    ],
  },
  {
    id: 'shoulder_coolant_radiator',
    name: 'Cryo-Fin Radiator Wing',
    socket: 'shoulder',
    silhouetteNotes: 'Wide folding heat-sink fins with glowing blue coolant veins along the upper back.',
    tradeoffSummary: 'Massively boosts cooling rate and heat cap, but wide fins are easy to shoot off.',
    baseStats: { mass: 7, thrustPower: 2, dashImpulse: 1, ramDamageMultiplier: 0.95, heatCapacity: 10, coolingRate: 10, partIntegrity: 45 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0, heatCapacity: 2, coolingRate: 1.5, partIntegrity: 3 },
      mk2: { mass: 0, thrustPower: 1, dashImpulse: 0.5, ramDamageMultiplier: 0, heatCapacity: 4, coolingRate: 3, partIntegrity: 6 },
      mk3: { mass: 0, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 6, coolingRate: 4.5, partIntegrity: 10 },
    },
    evolutions: [
      { id: 'shoulder_flash_vent', name: 'Active Flash-Vent Wing', branchTheme: 'Instant Cool', craftCostAlloys: 270, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 2, dashImpulse: 2, ramDamageMultiplier: 0, heatCapacity: 4, coolingRate: 6, partIntegrity: -5 }, specialTrait: 'Pressing Q vents 45% Heat instantly on a 10s cooldown.' },
      { id: 'shoulder_shrouded_sink', name: 'Shrouded Heat-Sink Pack', branchTheme: 'Durable Cooling', craftCostAlloys: 280, requiresEvolutionCore: true, bonusStats: { mass: 3, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.05, heatCapacity: 8, coolingRate: 4, partIntegrity: 25 }, specialTrait: 'Armored cowling protects cooling fins from stray fire.' },
    ],
  },
  {
    id: 'shoulder_overboost_pack',
    name: 'Overboost Wing Pack',
    socket: 'shoulder',
    silhouetteNotes: 'Twin swept-back jet nacelles with glowing orange afterburner cones.',
    tradeoffSummary: 'Turns any build into an 95+ mph missile, burns through Heat rapidly.',
    baseStats: { mass: 8, thrustPower: 10, dashImpulse: 6, ramDamageMultiplier: 1.1, heatCapacity: 2, coolingRate: -4, partIntegrity: 60 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 1.5, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 1, coolingRate: 0, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 3, dashImpulse: 2, ramDamageMultiplier: 0.04, heatCapacity: 2, coolingRate: 0.5, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 4.5, dashImpulse: 3, ramDamageMultiplier: 0.06, heatCapacity: 3, coolingRate: 0.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'shoulder_sonic_boom', name: 'Sonic-Boom Booster Pack', branchTheme: 'Max Velocity', craftCostAlloys: 330, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 8, dashImpulse: 6, ramDamageMultiplier: 0.15, heatCapacity: -2, coolingRate: -3, partIntegrity: -10 }, specialTrait: 'Activating Q triggers a 1.5s 105 mph Mach surge.' },
      { id: 'shoulder_vectored_wings', name: 'Vectored Aero Wings', branchTheme: 'Dogfight Agility', craftCostAlloys: 300, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 5, dashImpulse: 4, ramDamageMultiplier: 0.05, heatCapacity: 4, coolingRate: 2, partIntegrity: 12 }, specialTrait: 'Improves mid-air turn tightness at high speed by 25%.' },
    ],
  },
  {
    id: 'shoulder_emp_beacon',
    name: 'EMP Pulse Beacon',
    socket: 'shoulder',
    silhouetteNotes: 'Compact cylindrical Tesla-coil pylon with glowing cyan capacitor rings.',
    tradeoffSummary: 'Disrupts enemy thrusters and resets lock-ons in close range, zero direct ram damage.',
    baseStats: { mass: 8, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.9, heatCapacity: 5, coolingRate: 2, partIntegrity: 70 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 4 },
      mk2: { mass: 0, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0, heatCapacity: 2, coolingRate: 1, partIntegrity: 8 },
      mk3: { mass: 0, thrustPower: 1, dashImpulse: 1, ramDamageMultiplier: 0.02, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 12 },
    },
    evolutions: [
      { id: 'shoulder_arc_disruptor', name: 'Arc-Overload Disruptor', branchTheme: 'Anti-Dash', craftCostAlloys: 310, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 1, dashImpulse: 2, ramDamageMultiplier: 0, heatCapacity: 3, coolingRate: 0, partIntegrity: 10 }, specialTrait: 'EMP pulse adds +25% Heat to all enemies within 18m.' },
      { id: 'shoulder_stealth_scrambler', name: 'Radar Scrambler Mast', branchTheme: 'Evasion', craftCostAlloys: 280, requiresEvolutionCore: true, bonusStats: { mass: -2, thrustPower: 3, dashImpulse: 3, ramDamageMultiplier: 0, heatCapacity: 4, coolingRate: 4, partIntegrity: 5 }, specialTrait: 'Breaks enemy Soft Target-Lock for 2.5s on activation.' },
    ],
  },
  {
    id: 'shoulder_spike_pauldron',
    name: 'Reactive Ram Pauldron',
    socket: 'shoulder',
    silhouetteNotes: 'Asymmetric heavy sloped shoulder shield studded with explosive kinetic wedges.',
    tradeoffSummary: 'Huge boost-ram multiplier and durability, heavy mass and no ranged utility.',
    baseStats: { mass: 14, thrustPower: 0, dashImpulse: 2, ramDamageMultiplier: 1.35, heatCapacity: 4, coolingRate: -1, partIntegrity: 105 },
    mkUpgrades: {
      mk1: { mass: 0.5, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.04, heatCapacity: 1, coolingRate: 0, partIntegrity: 6 },
      mk2: { mass: 1, thrustPower: 0, dashImpulse: 0.5, ramDamageMultiplier: 0.08, heatCapacity: 2, coolingRate: 0, partIntegrity: 12 },
      mk3: { mass: 1, thrustPower: 0.5, dashImpulse: 1, ramDamageMultiplier: 0.12, heatCapacity: 3, coolingRate: 0.5, partIntegrity: 18 },
    },
    evolutions: [
      { id: 'shoulder_explosive_wedge', name: 'ERA Kinetic Wedge', branchTheme: 'Explosive Ram', craftCostAlloys: 340, requiresEvolutionCore: true, bonusStats: { mass: 2, thrustPower: 0, dashImpulse: 3, ramDamageMultiplier: 0.25, heatCapacity: 0, coolingRate: -2, partIntegrity: 10 }, specialTrait: 'First heavy ram every 12s detonates ERA charges for +30% knockback.' },
      { id: 'shoulder_fortress_mantle', name: 'Fortress Shoulder Mantle', branchTheme: 'Core Guard', craftCostAlloys: 320, requiresEvolutionCore: true, bonusStats: { mass: 4, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.1, heatCapacity: 6, coolingRate: 2, partIntegrity: 25 }, specialTrait: 'Absorbs 20% of incoming damage aimed at the Core.' },
    ],
  },
  {
    id: 'shoulder_repair_drone',
    name: 'Scrap-Weld Drone Dock',
    socket: 'shoulder',
    silhouetteNotes: 'Compact dorsal docking cradle carrying a hovering mini welder-drone with orange optic.',
    tradeoffSummary: 'Slowly repairs damaged limbs between skirmishes, offers zero combat speed.',
    baseStats: { mass: 10, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0.9, heatCapacity: 4, coolingRate: 3, partIntegrity: 75 },
    mkUpgrades: {
      mk1: { mass: 0, thrustPower: 0, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 1, coolingRate: 0.5, partIntegrity: 5 },
      mk2: { mass: 0, thrustPower: 0.5, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 2, coolingRate: 1, partIntegrity: 10 },
      mk3: { mass: 0, thrustPower: 0.5, dashImpulse: 0.5, ramDamageMultiplier: 0.02, heatCapacity: 3, coolingRate: 1.5, partIntegrity: 15 },
    },
    evolutions: [
      { id: 'shoulder_field_rebuild', name: 'Field-Rebuild Drone', branchTheme: 'Swarm Sustain', craftCostAlloys: 350, requiresEvolutionCore: true, bonusStats: { mass: 1, thrustPower: 1, dashImpulse: 0, ramDamageMultiplier: 0, heatCapacity: 4, coolingRate: 4, partIntegrity: 15 }, specialTrait: 'Activating Q restores 25% partIntegrity to all intact limbs.' },
      { id: 'shoulder_salvage_magnet', name: 'Salvage Magnet Drone', branchTheme: 'Loot & Alloys', craftCostAlloys: 290, requiresEvolutionCore: true, bonusStats: { mass: -1, thrustPower: 2, dashImpulse: 2, ramDamageMultiplier: 0.05, heatCapacity: 2, coolingRate: 3, partIntegrity: 5 }, specialTrait: 'Auto-collects dropped Scrap Alloys and Cores from 25m away.' },
    ],
  },
];

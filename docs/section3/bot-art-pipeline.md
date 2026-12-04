---
title: "Scrap-Velo Bot Art Pipeline — Zero-Rig Blender Chassis, Palettes, and Modular Damage Spec"
description: "Complete Section 3.1 art direction, matte PBR palette specification, measured Blender 5.3 zero-rig rigid-body bot polycounts, modular armor detachment contract, expressive visor states, and Tripo/Meshy handoff workflow for Scrap-Velo (Titan Swing)."
aliases:
  - "Section 3.1 Bot Pipeline"
  - "Scrap-Velo 3D Bot Pipeline — Zero-Rig Blender Chassis and Modular Damage"
  - "Scrap-Velo Bot Art Spec"
  - "Zero-Rig Blender Bot Pipeline"
tags:
  - lm-trainable
  - scrap-velo
  - titan-swing
  - game-dev
  - gemini
  - section-3
  - blender
  - 3d-modeling
  - art-direction
  - modular-damage
  - glb
  - pbr-materials
  - character-art
  - zero-rig
  - mech-combat
  - vertical-slice
---

# Scrap-Velo Bot Art Pipeline — Zero-Rig Blender Chassis, Palettes, and Modular Damage Spec

This specification governs **Section 3.1 (Zero-Rig Blender Bot Pipeline & Modular Damage)** for **Scrap-Velo (Titan Swing)**. It locks the stylized visual system, canonical matte PBR materials, measured **Blender 5.3** procedural rigid-body meshes, detachable armor contract for **Section 1 (Core Physics & Combat Systems)**, expressive visor state sheet, and AI-assisted **Tripo 3D / Meshy** handoff workflow across all three combat chassis: **Valkyrie**, **Strider**, and **Anvil**.

| Deliverable | Path | Measured Spec | Status |
| --- | --- | --- | --- |
| **Generator Script** | `Assets/Scripts/generate_scrap_velo_bots.py` | Blender 5.3.0 headless `bpy` + `bmesh` | Verified |
| **Valkyrie Runtime Model** | `Assets/Models/valkyrie.glb` | 3,572 tris · 1.95m tall · 292 KB · 0 skins | Verified |
| **Strider Runtime Model** | `Assets/Models/strider.glb` | 3,884 tris · 2.15m tall · 316 KB · 0 skins | Verified |
| **Anvil Runtime Model** | `Assets/Models/anvil.glb` | 3,972 tris · 2.40m tall · 325 KB · 0 skins | Verified |
| **Master Inspection Scene** | `Assets/Models/scrap_velo_bots.blend` | 3-bot lineup + 3-point rig + `#3A414C` floor | Verified |
| **Export QA Manifest** | `Assets/Models/bot_export_manifest.json` | Full per-node bounds, tris, pivot errors | Verified |

---

## 1. Art Direction and Matte Readability Rules at 100 MPH

Scrap-Velo matches play at extreme orbital velocities—ranging from 60 mph (26.8 m/s) off-screen dive threats and 65 mph (29.1 m/s) destructible barrier breaks up to 80+ mph (35.8+ m/s) heavy kinetic mace strikes and 90+ mph (40.2+ m/s) Molten Forge and Magnetic Rail boosts—running at a locked **60–120 FPS** over a **120Hz physics tick**. At these velocities, glossy metallic shaders, micro-greeble surface noise, and low-contrast military drab turn characters into unreadable visual sludge. Every modeling and shading decision therefore obeys a strict, measurable visual system designed for split-second silhouette recognition across three viewing distances: wide orbital camera framing (75°–105° dynamic FOV), mid-range duel distance, and close-up 360° hangar inspection.

**Shape Language and Silhouette Priority:** Each bot communicates its mass class before the player ever reads a nameplate. **Valkyrie** uses swept aerodynamic triangles, tapered waist proportions, forward-canted shins, swept dorsal jump-jet wings, and a sharp V-chevron visor. **Strider** uses balanced heroic trapezoids, symmetrical hexagonal thruster fins, and a wide wrap-around visor. **Anvil** uses monolithic industrial rectangles, massive overhang pauldrons, armored collarbone roll-cage bars, and a bunker slit visor. Every bot keeps clean negative space between torso, arms, legs, and Kinetic Mace so the swinging weapon arc never merges visually into the hull mass.

**Value Structure and Matte Paint Discipline:** Arena surfaces stay locked to desaturated **Industrial Steel (`#3A414C`)** and mid-dark structural framing so that player bots own the brightest luminance values and highest chroma in the viewport. All painted armor plates use a flat, tactile matte finish (`Roughness 0.80`, `Specular IOR Level 0.35`, low `Metallic 0.06–0.20`) with crisp single-segment hard-surface chamfers. Chamfered flat shading catches directional key and rim light cleanly on bevel edges without creating distracting mirror reflections or specular shimmering during rapid 360° camera orbits.

**Diegetic State Over UI Clutter:** Instead of forcing players or booth spectators to squint at overhead health bars, the physical chassis broadcasts combat state directly in 3D space. Missing armor plates expose dark inner frame struts (`#242830`) at **50% Instability**, uncover a fiercely glowing central reactor core at **100% Instability**, and strip forearm guards and helmet crests at **150%+ Instability** alongside continuous electrical warning arcs and smoke trails. Simultaneously, the dual rear thruster exhaust bells shift emission smoothly across the canonical thermal ramp from **Cyan (`#00E5FF`)** to **Amber (`#FFB000`)** to flickering **Red (`#FF2A2A`)** as Heat approaches the **2.0s Overheat Stall** ceiling.

**Zero-Rig Motion Character:** None of the bots carry skeletal armatures or vertex skinning weights (`skins = 0` in every exported GLB). All motion is rigid-body and procedural: `Core_Chassis` banks into orbital turns, `Arm_L` and `Arm_R` pivot from their shoulder origins to track grapple tension and mace recoil, `Leg_L` and `Leg_R` trail dynamically from hip origins during flight and compress on landing, `Head_Unit` tracks soft R3 target-locks from its neck origin, and `Thruster_Nozzle_L/R` gimbal subtly against thrust vectors. Hard-surface shapes never squash-deform organically; impact weight is sold through **60ms hit-stop** (**80ms** on Mace-to-Mace Clash), spring recoil, and flying rigid armor debris.

---

## 2. Canonical Hex Palette and PBR Material Specification

Every hex value in the Scrap-Velo pipeline is authored in **sRGB** for human readability and converted mathematically to **linear RGB** via the standard sRGB transfer function (`c / 12.92` for `c ≤ 0.04045`, else `((c + 0.055) / 1.055)^2.4`) inside `generate_scrap_velo_bots.py` before writing to Blender 5.3's Principled BSDF sockets. This prevents double-gamma washout when exporting `baseColorFactor` and `emissiveFactor` to glTF 2.0 and guarantees identical color reproduction across **Unity 6 URP**, **Godot 4.7**, and **Three.js / WebGL**.

| Canonical Swatch | sRGB Hex | Linear RGB (Blender / glTF) | Role Across Scrap-Velo | Roughness | Metallic | Emission Strength |
| --- | --- | --- | --- | --- | --- | --- |
| **Safety Orange** | `#FF5A1F` | `(1.000, 0.102, 0.014)` | Valkyrie primary hull, Anvil hazard trim, high-visibility highlights | `0.80` | `0.08–0.10` | `0.0` |
| **Cobalt Blue** | `#1B6EF3` | `(0.011, 0.156, 0.896)` | Strider primary hull, magnetic tether and grapple cues | `0.80` | `0.10` | `0.0` |
| **Stark White** | `#F2F4F8` | `(0.888, 0.905, 0.939)` | Valkyrie & Strider contrast hull plates, UI primary text | `0.80` | `0.06` | `0.0` |
| **Matte Charcoal** | `#242830` | `(0.018, 0.021, 0.030)` | Anvil primary hull, inner frame struts, joints, dark chassis core | `0.80–0.82` | `0.20–0.30` | `0.0` |
| **Industrial Steel** | `#3A414C` | `(0.042, 0.053, 0.072)` | Arena backdrop surfaces, Anvil secondary plating, trim collars | `0.78–0.85` | `0.25–0.32` | `0.0` |
| **Thruster Cyan** | `#00E5FF` | `(0.000, 0.784, 1.000)` | Thruster exhaust (0–59% Heat), Valkyrie visor & reactor core | `0.20–0.25` | `0.00` | `4.5–5.5` |
| **Thruster Amber** | `#FFB000` | `(1.000, 0.434, 0.000)` | Thruster exhaust (60–84% Heat), Strider visor & reactor core | `0.20–0.25` | `0.00` | `4.5–5.5` |
| **Thruster Red** | `#FF2A2A` | `(1.000, 0.023, 0.023)` | Thruster exhaust (85–100% Heat / 2.0s Stall), Anvil visor & core | `0.20–0.25` | `0.00` | `4.5–5.5` |

### Per-Archetype Material Slot Mapping

Each exported GLB contains exactly **6 reusable PBR materials** (`Mat_{Bot}_Primary`, `Mat_{Bot}_Secondary`, `Mat_{Bot}_Frame`, `Mat_{Bot}_Trim`, `Mat_{Bot}_VisorCore`, `Mat_{Bot}_ThrusterGlow`) and zero bloated bitmap textures. Separating `Mat_{Bot}_ThrusterGlow` from `Mat_{Bot}_VisorCore` allows runtime gameplay scripts to smoothly drive thruster exhaust color across the Heat spectrum (`#00E5FF` at 0–59%, `#FFB000` at 60–84%, `#FF2A2A` at 85–100%) without altering the bot's archetype visor identity, while still allowing `Mat_{Bot}_VisorCore` to pulse independently during **Hit-Stop**, **Lock-On**, **Overheat Stall**, and **100%+ Reactor Exposure**.

| Material Slot | Valkyrie | Strider | Anvil |
| --- | --- | --- | --- |
| **Slot 0 (`Primary`)** | Safety Orange `#FF5A1F` | Cobalt Blue `#1B6EF3` | Matte Charcoal `#242830` |
| **Slot 1 (`Secondary`)** | Stark White `#F2F4F8` | Stark White `#F2F4F8` | Industrial Steel `#3A414C` |
| **Slot 2 (`Frame`)** | Matte Charcoal `#242830` | Matte Charcoal `#242830` | Matte Charcoal `#242830` |
| **Slot 3 (`Trim`)** | Industrial Steel `#3A414C` | Industrial Steel `#3A414C` | Safety Orange `#FF5A1F` |
| **Slot 4 (`VisorCore`)** | Thruster Cyan `#00E5FF` | Thruster Amber `#FFB000` | Thruster Red `#FF2A2A` |
| **Slot 5 (`ThrusterGlow`)** | Thruster Cyan `#00E5FF` (runtime Heat ramp) | Thruster Cyan `#00E5FF` (runtime Heat ramp) | Thruster Cyan `#00E5FF` (runtime Heat ramp) |

---

## 3. Archetype Silhouette, Proportion, and Measured Polycount Breakdown

All three bot GLBs sit comfortably inside the **1,000–10,000 triangle** hero budget (averaging **3,809 triangles** per complete bot including its Kinetic Mace and all 7 detachable armor plates). Four active combat bots plus 28 sheared-off armor debris pieces consume under **16,000 total triangles** on screen, preserving headroom for **60–120 FPS** on integrated laptop GPUs and static browser exports. Every figure below is measured directly from the **Blender 5.3.0** export manifest (`Assets/Models/bot_export_manifest.json`) and verified against the binary GLB 2.0 files.

| Metric | Valkyrie (Light) | Strider (Balanced) | Anvil (Heavy) | Budget / Target |
| --- | --- | --- | --- | --- |
| **Exported File** | `valkyrie.glb` | `strider.glb` | `anvil.glb` | GLB 2.0 binary |
| **File Size** | 298,932 B (292 KB) | 323,384 B (316 KB) | 333,008 B (325 KB) | Under 1 MB each |
| **Total Vertices** | 1,936 | 2,102 | 2,150 | Low-poly clean |
| **Total Faces (Quads/Polys)** | 1,992 | 2,182 | 2,234 | 1K–5K faces |
| **Total Triangles** | **3,572** | **3,884** | **3,972** | 1K–10K tris |
| **Standing Height (Z)** | **1.950 m** | **2.150 m** | **2.400 m** | 1.95m / 2.15m / 2.40m |
| **Bounding Width (X)** | 1.357 m | 1.589 m | 2.183 m | Clear class separation |
| **Bounding Depth (Y)** | 1.181 m | 1.399 m | 1.810 m | Includes mace reach |
| **Feet Ground Plane** | `Z = 0.0000 m` | `Z = 0.0000 m` | `Z = 0.0000 m` | Exact `Z = 0.0` |
| **Total Nodes / Meshes** | 22 nodes / 21 meshes | 22 nodes / 21 meshes | 22 nodes / 21 meshes | 1 root empty + 21 parts |
| **Rig Skins / Armatures** | **0** | **0** | **0** | Strictly zero-rig |
| **Armor Origin Error** | `0.000000 m` | `0.000000 m` | `0.000000 m` | Centered for physics |

### Valkyrie (Light / Agile Harasser — 1.95m, 3,572 Tris)

Valkyrie is built for rapid acceleration, tight orbital turning radii, Core Dunk carries, and Gauntlet speedruns. Its silhouette narrows sharply at the waist (`0.34m` bottom torso width flaring to `0.56m` across the chest), paired with forward-angled agile thighs, swept jump-jet wings extending cleanly behind the shoulder line, and an aerodynamic dorsal crest fin peaking at exactly `1.950m`. The high-contrast **Safety Orange (`#FF5A1F`)** and **Stark White (`#F2F4F8`)** hull blocks read effortlessly against `#3A414C` scrapyard steel, while its recessed V-chevron **Cyan (`#00E5FF`)** visor sells predatory speed. Its signature **Razor Flail** Kinetic Mace (`0.18m` core radius, 316 tris) uses four swept orange blade flanges around a cyan induction ring, visually signaling a compact, whip-fast, long-tether weapon.

### Strider (Balanced / All-Rounder — 2.15m, 3,884 Tris)

Strider is the hero onboarding chassis designed so a booth judge understands Scrap-Velo's spatial footprint within 30 seconds. Standing `2.150m` tall with a `0.66m` chest width and symmetrical angled jetpack stabilizers, Strider balances athletic leg clearance with sturdy shoulder mass. Its **Cobalt Blue (`#1B6EF3`)** primary plating and **Stark White (`#F2F4F8`)** chest/thigh armor establish an unmistakable hero color contrast against orange forge vents and red danger flashes, anchored by a warm **Amber (`#FFB000`)** wrap-around visor and reactor core. Its **Mag-Hammer Core** Kinetic Mace (`0.22m` radius, 584 tris) combines orthogonal cobalt bands, six white impact lugs, and a glowing amber induction equator for clean directional readability during 80+ mph swings.

### Anvil (Heavy / Juggernaut Defender — 2.40m, 3,972 Tris)

Anvil towers over the roster at `2.400m` tall and `2.183m` wide across its mace-ready stance, visually communicating high knockback resistance and survival past 180%+ Instability in King of the Reactor. Broad hunched shoulders (`0.92m` upper chest width), armored collarbone roll-cage bars, oversized twin-intake thruster shrouds, and heavy bulldozer brow plating create a monolithic industrial silhouette. Because its main hull uses **Matte Charcoal (`#242830`)** and **Industrial Steel (`#3A414C`)**, high-visibility **Safety Orange (`#FF5A1F`)** hazard pauldrons, sternum badge, knee guards, and roll bars carve sharp exterior boundaries so Anvil never vanishes into dark arena shadows, punctuated by a menacing **Red-Orange (`#FF2A2A`)** bunker slit visor. Its oversized **Siege Breaker** Kinetic Mace (`0.30m` radius, 672 tris) packs dual orthogonal orange hazard bands, eight steel crushing studs, and a glowing red thermal equator that screams heavy hit-stop.

### Per-Node Triangle Distribution Across All Three Bots

| Node Name | Parent Node | Valkyrie Tris | Strider Tris | Anvil Tris | Functional Role |
| --- | --- | --- | --- | --- | --- |
| `{Archetype}_Root` | Scene Root | 0 (Empty) | 0 (Empty) | 0 (Empty) | Ground anchor (`Z = 0.0`), world transform |
| `Core_Chassis` | `{Archetype}_Root` | 324 | 324 | 412 | Central rigid torso & banking pivot |
| `Inner_Frame_Struts` | `Core_Chassis` | 396 | 396 | 396 | Exposed dark chassis skeleton under armor |
| `Reactor_Core_Emissive` | `Core_Chassis` | 220 | 220 | 220 | Glowing core exposed at 100% Instability |
| `Head_Unit` | `Core_Chassis` | 236 | 236 | 236 | Neck-pivoted helmet shell for target-lock |
| `Visor_Emissive` | `Head_Unit` | 88 | 44 | 44 | Expressive glowing visor state mesh |
| `Thruster_Pack` | `Core_Chassis` | 176 | 176 | 176 | Dorsal jump-jet pack & archetype wings/fins |
| `Thruster_Nozzle_L` | `Thruster_Pack` | 120 | 120 | 120 | Gimballed left exhaust bell + heat glow |
| `Thruster_Nozzle_R` | `Thruster_Pack` | 120 | 120 | 120 | Gimballed right exhaust bell + heat glow |
| `Arm_L` | `Core_Chassis` | 208 | 208 | 208 | Shoulder-pivoted left rigid arm |
| `Arm_R` | `Core_Chassis` | 208 | 208 | 208 | Shoulder-pivoted right rigid arm |
| `Leg_L` | `Core_Chassis` | 300 | 300 | 300 | Hip-pivoted left rigid leg (sole at `Z = 0`) |
| `Leg_R` | `Core_Chassis` | 300 | 300 | 300 | Hip-pivoted right rigid leg (sole at `Z = 0`) |
| `Mace_Tether_Anchor` | `Arm_R` | 120 | 120 | 120 | Right-wrist winch collar & tether start point |
| `Kinetic_Mace_Head` | `Mace_Tether_Anchor` | 316 | 584 | 672 | Archetype melee wrecking head (centered pivot) |
| `Armor_Dmg50_Pauldron_L` | `Arm_L` | 88 | 88 | 88 | Detachable Stage 1 left shoulder armor |
| `Armor_Dmg50_Pauldron_R` | `Arm_R` | 88 | 88 | 88 | Detachable Stage 1 right shoulder armor |
| `Armor_Dmg100_ChestPlate` | `Core_Chassis` | 88 | 88 | 88 | Detachable Stage 2 front reactor shield |
| `Armor_Dmg100_BackShroud` | `Core_Chassis` | 44 | 44 | 44 | Detachable Stage 2 rear reactor shroud |
| `Armor_Dmg150_ForearmGuard_L` | `Arm_L` | 44 | 44 | 44 | Detachable Stage 3 left forearm guard |
| `Armor_Dmg150_ForearmGuard_R` | `Arm_R` | 44 | 44 | 44 | Detachable Stage 3 right forearm guard |
| `Armor_Dmg150_CrestPlate` | `Head_Unit` | 44 | 132 | 44 | Detachable Stage 3 helmet crest armor |
| **Total** | **22 Nodes** | **3,572** | **3,884** | **3,972** | **All 3 cleanly within 1K–10K budget** |

---

## 4. Rigid-Body Node Hierarchy and Modular Damage Detachment Contract

This section is the binding technical contract between **Section 3.1 (Art Pipeline)** and **Section 1 (Claude's Core Physics, Momentum-Damage & Instability Controller)**. Every exported GLB (`valkyrie.glb`, `strider.glb`, `anvil.glb`) uses identical un-suffixed child node names so a single engine script binds to all three archetypes without per-character lookup tables.

### Coordinate Space and Pivot Convention

Inside **Blender 5.3**, every bot is authored in metric units (`1 unit = 1 meter`) with **+Z Up**, **-Y Forward** (visor facing Blender Front Orthographic camera), **+X Character Left (`_L`)**, and **-X Character Right (`_R`)**, with both feet soles touching `Z = 0.000m`. During GLB export (`export_yup=True`, `export_apply=True`), Blender converts coordinates cleanly to the Khronos **glTF 2.0 standard**: **+Y Up**, **+Z Forward**, **+X Character Left**, and **-X Character Right**. Unity 6 imports glTF `+Z` forward directly into character forward; Godot 4.7's glTF importer automatically rotates `+Z` forward to Godot's `-Z` forward convention. Every mesh carries normalized scale `(1, 1, 1)`, outward-recalculated normals, and box-projected `TEXCOORD_0` UVs.

```text
{Archetype}_Root  (Empty at world 0, 0, 0 — feet touch ground plane)
└── Core_Chassis  (Origin: torso center — procedural bank/pitch spring)
    ├── Inner_Frame_Struts  (Origin: torso center — stays intact under damage)
    ├── Reactor_Core_Emissive  (Origin: reactor center — uncovered at 100%)
    ├── Armor_Dmg100_ChestPlate  (Origin: plate geometric center — detaches at 100%)
    ├── Armor_Dmg100_BackShroud  (Origin: plate geometric center — detaches at 100%)
    ├── Head_Unit  (Origin: neck base — tracks soft R3 target-lock)
    │   ├── Visor_Emissive  (Origin: visor center — swaps expression/glow state)
    │   └── Armor_Dmg150_CrestPlate  (Origin: plate geometric center — detaches at 150%)
    ├── Thruster_Pack  (Origin: back mount — dorsal jump-jet assembly)
    │   ├── Thruster_Nozzle_L  (Origin: left gimbal mount — heat color + gimbal)
    │   └── Thruster_Nozzle_R  (Origin: right gimbal mount — heat color + gimbal)
    ├── Arm_L  (Origin: left shoulder joint — procedural swing/recoil)
    │   ├── Armor_Dmg50_Pauldron_L  (Origin: plate geometric center — detaches at 50%)
    │   └── Armor_Dmg150_ForearmGuard_L  (Origin: plate geometric center — detaches at 150%)
    ├── Arm_R  (Origin: right shoulder joint — procedural swing/recoil)
    │   ├── Armor_Dmg50_Pauldron_R  (Origin: plate geometric center — detaches at 50%)
    │   ├── Armor_Dmg150_ForearmGuard_R  (Origin: plate geometric center — detaches at 150%)
    │   └── Mace_Tether_Anchor  (Origin: right wrist winch exit — tether line start)
    │       └── Kinetic_Mace_Head  (Origin: mace center of mass — tethered weapon proxy)
    ├── Leg_L  (Origin: left hip joint — flight trail & landing squash)
    └── Leg_R  (Origin: right hip joint — flight trail & landing squash)
```

### Instability Threshold Detachment Contract for Section 1

Every detachable armor plate uses a deterministic prefix (`Armor_Dmg50_*`, `Armor_Dmg100_*`, `Armor_Dmg150_*`) AND embeds matching glTF 2.0 `extras` custom properties (`detachable: true`, `damage_threshold: 50|100|150`, `detach_impulse_dir: [x, y, z]`, plus `exposes_node: "Reactor_Core_Emissive"` on Stage 2 torso plates). Because every detachable plate's local origin is verified to lie at its exact geometric bounding center (`origin_center_error_m = 0.000000`), Claude's damage controller can detach any plate cleanly without visual popping or off-axis spin artifacts.

| Instability Stage | Visual Hull State | Nodes Detached on Threshold Crossing | Local Ejection Vector (Blender X, Y, Z) | Runtime VFX & Physics Behavior |
| --- | --- | --- | --- | --- |
| **0–49% (Intact)** | Clean matte paint, zero missing panels | None (all 7 plates attached) | N/A | Clean hull; minor impact sparks on mace hits below 80 mph |
| **50–99% (Exposed Struts)** | Outer pauldrons shear off, revealing `Inner_Frame_Struts` shoulder sockets | `Armor_Dmg50_Pauldron_L`, `Armor_Dmg50_Pauldron_R` | L: `(+0.85, +0.15, +0.50)` · R: `(-0.85, +0.15, +0.50)` | Unparent plates to world, add Convex/Box Collider + RigidBody, apply `6–12 m/s` ejection impulse + `30%` inherited hit velocity + `8–16 rad/s` spin |
| **100–149% (Core Exposed)** | Front/back torso armor shears off, exposing `Reactor_Core_Emissive` | `Armor_Dmg100_ChestPlate`, `Armor_Dmg100_BackShroud` | Chest: `(0.0, -0.90, +0.44)` · Back: `(0.0, +0.85, +0.52)` | Boost `Reactor_Core_Emissive` emission strength by `1.5×`, spawn intermittent spark bursts from reactor origin, launch both torso shields |
| **150%+ (Critical / Ring-Out Risk)** | Forearm guards and helmet crest shear off; frame heavily stripped | `Armor_Dmg150_ForearmGuard_L`, `Armor_Dmg150_ForearmGuard_R`, `Armor_Dmg150_CrestPlate` | L: `(+0.92, -0.25, +0.30)` · R: `(-0.92, -0.25, +0.30)` · Crest: `(0.0, +0.25, +0.97)` | Enable continuous warning arcs + dark smoke trail from `Reactor_Core_Emissive`, pulse visor warning flicker, signal imminent ring-out |

### Runtime Detachment & Respawn Pooling Protocol

When a bot crosses a damage threshold (e.g., an 80+ mph mace blow jumps Instability from 42% directly to 108%, crossing both 50% and 100% simultaneously), the Section 1 damage controller must detach **all** plates whose threshold is `≤ currentInstability` in that single impact frame—never delaying Stage 2 until a subsequent hit. Detached armor debris must be placed on a dedicated `Debris` physics layer that collides with arena geometry and destructible barriers but **never** collides with active player hitboxes, grapple raycasts, or kinetic mace sweep-tests at 120Hz. Debris pieces live for **4.5 seconds**, scale smoothly to zero over their final **0.4 seconds**, and return to the bot's pooled transform cache on respawn (restoring original local positions and rotations from the prefab).

For collision setup, do not attach MeshColliders directly to the 21 render meshes. Instead, bind one lightweight **CapsuleCollider** to `{Archetype}_Root` matching the bot's standing height (`1.95m` / `2.15m` / `2.40m`) for locomotion and grapple latch checks, plus a single **SphereCollider** (`radius = 0.20m` Valkyrie, `0.25m` Strider, `0.34m` Anvil) on `Kinetic_Mace_Head` for 120Hz swept melee hit detection and Mace-to-Mace Clash overlap checks.

---

## 5. Expressive Visor State Sheet

Because Scrap-Velo bots use zero-rig rigid heads (`Head_Unit` + `Visor_Emissive`), the glowing visor carries the full emotional personality of the fighter during gameplay, 60ms/80ms freeze-frames, and viral highlight replays. The visor is driven by a lightweight unlit/emissive shader parameter on `Mat_{Bot}_VisorCore` (combining a 2×3 UV-offset SDF/sprite mask atlas with HDR emission color and intensity overrides) so state changes happen with zero mesh swaps and zero allocations.

| Visor State | Gameplay Trigger & Timing | Visual Expression Pattern | Color / Emission Override | Animation & Readability Cue |
| --- | --- | --- | --- | --- |
| **Idle** | Neutral flight, grounded stance, Heat 0–59% | Calm archetype default visor (Valkyrie angled V-slits, Strider open rounded bar, Anvil steady horizontal slit) | Archetype base (`#00E5FF` / `#FFB000` / `#FF2A2A`) at `4.5` strength | Gentle `0.8 Hz` breathing pulse (`±10%` brightness); subtle random `3–5s` quick blink (`90ms`) |
| **Boost** | Active jump-jets, Forge/Rail boost (90+ mph), or 25% Heat Air-Brake Dodge | Narrowed aerodynamic speed-squint chevrons angled inward toward center | Base color pushed `+25%` toward Stark White `#F2F4F8` at `6.0` strength | Horizontal scanline streak scrolling outward; intensity scales linearly from 40 to 100 mph |
| **Lock-On** | R3 soft target-lock active or Magnetic Grapple latched onto a rival | Sharp focused triangular targeting iris / horizontal crosshair notches inside visor | High-contrast archetype hue at `6.5` strength (or Cobalt `#1B6EF3` ring flash on grapple latch) | `Head_Unit` rotates up to `±35°` yaw toward locked target; visor crosshair snaps in `50ms` |
| **Hit-Stop** | 60ms heavy mace impact (80+ mph), 80ms Mace-to-Mace Clash, or 1.5s EMP winch stun | **Attacker:** wide manic impact flare / star-burst bars; **Defender / Stunned:** crisp jagged `X_X` / static glitch crack | Flash Stark White `#F2F4F8` (`10.0` strength) for 2 frames, then Red `#FF2A2A` on Defender / Stunned | Holds frozen during exact 60ms/80ms hit-stop window, then shakes with head recoil spring; EMP stun adds `12 Hz` scanline jitter for `1.5s` |
| **Overheat Stall** | Thermal Heat hits 100% (2.0s thruster stall) or missed parry (4.0s cooldown caution) | Hollow pulsing warning brackets `[ ! ]` or flickering low-power half-lid droop | Thruster Red `#FF2A2A` (`7.5` strength, capped at `2.5 Hz` strobe for photosensitivity safety) | Paired with vented white steam particles from `Thruster_Pack` and dark flickering `Thruster_Nozzle_L/R` for full `2.0s` stall |
| **Victory** | Match win, Core Dunk goal scored, or Gauntlet personal best | Happy upward curved `^ ^` visor arcs (Valkyrie tilted wink, Strider bright double arcs, Anvil proud squared grin bar) | Archetype base boosted to `7.0` strength with brief Stark White rim sparkle | `Head_Unit` nods `12°` with buoyant thruster hover; loops smoothly on results podium |

**Accessibility Guardrail:** When the player enables `Reduce Flashing` in Settings, clamp all Hit-Stop and Overheat Stall visor flicker rates strictly below **3 Hz** and cap white impact flash luminance to `6.0` HDR strength while keeping the geometric `X_X` and `[ ! ]` silhouette icons crisp and instantly legible.

---

## 6. Blender 5.3, Tripo 3D, and Meshy Handoff Workflow

Scrap-Velo supports two complementary 3D production tracks that converge into the exact same 22-node GLB contract so engineering in **Section 1** and **Section 2** is never blocked on manual modeling.

### Track A — Deterministic Procedural Regeneration (Blender 5.3 Source of Truth)

The procedural script `Assets/Scripts/generate_scrap_velo_bots.py` is the authoritative baseline for vertical slice integration, collision tuning, and rapid proportion iteration. Adjusting any proportion constant in `ARCHETYPE_SPECS` (such as mace radius, shoulder span, or standing height) and re-running the headless command below regenerates all three GLB files, the combined `scrap_velo_bots.blend` inspection lineup, and `bot_export_manifest.json` in under two seconds with zero manual cleanup.

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python \
  "/Users/lin/Documents/Obsidian Vault/Game Development/Open Game 100 grand 2026/Scrap Velo/Assets/Scripts/generate_scrap_velo_bots.py"
```

Every run automatically verifies that all three GLBs contain `gltf_version == 2`, `glb_skin_count == 0`, exactly `22` canonical nodes, feet resting on `Z = 0.000m`, and `origin_center_error_m == 0.0` on all seven detachable armor plates.

### Track B — Tripo 3D and Meshy Up-Res Handoff (Hero Cosmetic & Variant Pass)

When upgrading an archetype or building earned cosmetic chassis variants (zero pay-to-win stats, per `Overview.md`) using **Tripo 3D** or **Meshy**, artists must treat the procedural GLBs as strict dimensional bounding-box templates rather than letting AI generators drift character height, palette, or pivot alignment. Follow [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]] alongside these mandatory normalization gates before replacing any runtime GLB:

1. **Concept and Silhouette Lock:** Import `scrap_velo_bots.blend` as the scale reference (`1.95m` Valkyrie, `2.15m` Strider, `2.40m` Anvil). Use **Tripo 3D** (`Engine-Ready Quad Mesh`, 5K–10K target) with **Part Splitting** for modular hero bot variants, and **Meshy** (`Smart Topology`, 1K–3K target) for alternate Kinetic Mace heads or arena hazard props.
2. **Zero-Rig Strip and Retarget:** Import the generated FBX/GLB into Blender 5.3 beside the matching bot collection in `scrap_velo_bots.blend`. Delete any auto-generated armature modifiers and vertex groups completely so `skins = 0`.
3. **Canonical Node Rename and Pivot Normalization:** Match every sub-mesh to the exact 22-node hierarchy above (`Core_Chassis`, `Armor_Dmg50_Pauldron_L`, etc.). Place joint pivots (`Arm_L/R`, `Leg_L/R`, `Head_Unit`, `Thruster_Nozzle_L/R`) on their mechanical hinge axes, and run `Object → Set Origin → Origin to Geometry` on all seven `Armor_Dmg*` plates and `Kinetic_Mace_Head`. Apply scale and rotation (`Ctrl+A → Rotation & Scale`) so every node exports with scale `(1, 1, 1)`.
4. **Matte Material Override and Color Space Check:** Replace noisy AI-baked diffuse maps with Scrap-Velo's canonical 6-slot Principled BSDF materials (`Roughness 0.80`, linear RGB hex conversions) or flat-quantized color masks so silhouette contrast holds at 100 mph against `#3A414C` backdrops.
5. **Engine Import Settings:** In **Unity 6 URP**, import GLB via `com.unity.cloud.gltfast`, disable `Generate Colliders` on sub-meshes, assign the root CapsuleCollider and mace SphereCollider via prefab wrapper, and enable HDR Bloom (`Threshold 1.0`, `Intensity 0.35`) so `Visor_Emissive`, `Reactor_Core_Emissive`, and `Thruster_Nozzle_L/R` glow crisply without washing out matte armor. In **Godot 4.7**, import `.glb` natively with `Physics` disabled on visual meshes, attach an `AnimationPlayer` or GDScript shader driver to `Mat_{Bot}_ThrusterGlow` and `Mat_{Bot}_VisorCore`, and enable `WorldEnvironment` Glow (`Normalized`, `Bloom 0.15`).
6. **Provenance and Licensing Record:** Every shipped mesh must record its origin (`procedural_blender_5_3`, `tripo_3d`, or `meshy`) inside `Assets/Models/bot_export_manifest.json` so the team can answer **Steam's Content Survey** (pre-generated vs. authored assets) accurately and cleanly satisfy jam ownership rules.

---

## 7. Production QA Gate Checklist

- **Zero-Rig Verification:** Confirm `glb_skin_count == 0` and zero armature nodes across `valkyrie.glb`, `strider.glb`, and `anvil.glb` (verified via automated GLB header check in `bot_export_manifest.json`).
- **Exact Scale and Grounding:** Confirm feet sit at `Z = 0.000m` and crest peaks match `1.950m` (Valkyrie), `2.150m` (Strider), and `2.400m` (Anvil) with zero unapplied object scale.
- **Triangle Budget Compliance:** Confirm every bot stays cleanly inside the `1,000–10,000` triangle cap (`3,572` / `3,884` / `3,972` tris verified).
- **Centered Detachable Pivots:** Confirm `origin_center_error_m == 0.0` on all seven `Armor_Dmg50_*`, `Armor_Dmg100_*`, and `Armor_Dmg150_*` meshes for clean rigid-body tumbling.
- **Visual Silhouette and Readability Check:** Inspect rendered front and three-quarter turnaround views of `scrap_velo_bots.blend` against `#3A414C` Industrial Steel to confirm distinct silhouettes, flush visors, zero z-fighting on Kinetic Maces, and immediate color separation across all three archetypes.
- **Damage Exposure Test:** Hide `Armor_Dmg100_ChestPlate` and `Armor_Dmg100_BackShroud` in-engine to verify `Reactor_Core_Emissive` and `Inner_Frame_Struts` read unmistakably from both front and rear camera angles.

---

## Related Vault Notes

[[Overview|Scrap-Velo Overview]] · [[Work split|Scrap-Velo Work Split]] · [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]] · [[Scrap-Velo Arena Design — Orbital Scrapyard, Magnetic Turbine Towers, and Gauntlet Layouts|Section 3.2 Arena Design]] · [[Scrap-Velo Game Feel Spec — VFX Particles, Diegetic HUD, and Layered Audio Design|Section 3.3 Game Feel VFX & Audio]] · [[Scrap-Velo $100k Pitch Deck — 10-Slide Deck, Budget Visuals, and Booth Demo Plan|Section 3.4 $100k Pitch Deck]] · [[Obsidian Style Guide — Vault Formatting, Tagging, and Folder Rules|Obsidian Style Guide]]

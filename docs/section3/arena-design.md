---
title: "Scrap-Velo Arena Design — Orbital Scrapyard, Magnetic Turbine Towers, and Gauntlet Layouts"
description: "Authoritative Section 3.2 level design specification for Scrap-Velo (Titan Swing), defining physics-calibrated player metrics, spatial layouts, thermal risk-reward loops, destructible barrier rules, and greybox GLB integration for Orbital Scrapyard, Magnetic Turbine Towers, and Gauntlet Time Trial."
aliases:
  - "Scrap-Velo Arena Design"
  - "Section 3.2 Arena Layouts"
  - "Scrap-Velo Arena Design — Orbital Scrapyard, Turbine Towers, and Gauntlet Layouts"
  - "Scrap-Velo Greybox Arenas"
tags:
  - lm-trainable
  - scrap-velo
  - titan-swing
  - game-dev
  - gemini
  - section-3
  - level-design
  - arena-design
  - greybox
  - blender
  - glb
  - orbital-scrapyard
  - magnetic-turbine-towers
  - gauntlet-time-trial
  - physics-combat
  - vertical-slice
---

# Scrap-Velo Arena Design — Orbital Scrapyard, Magnetic Turbine Towers, and Gauntlet Layouts

This specification defines Section 3.2 (**Arena Layouts & Environmental Design**) for **Scrap-Velo (Titan Swing)**, translating the core momentum-combat pillars from [[Overview|Scrap-Velo Overview]] and [[Work split|Scrap-Velo Work Split]] into exact, physics-calibrated 3D spaces. Every platform span, grapple anchor elevation, grind rail spline, thermal hazard volume, destructible perimeter barrier, and kill-box boundary across all three arenas is engineered from shared movement metrics, exported verbatim into `Assets/Data/arena_layouts.json`, and validated as color-coded greybox `.glb` scenes built in Blender 5.3.

---

## 1. Canonical Metrics, Palette & Physics Calibration

Every arena gap, vertical drop, and sightline in Scrap-Velo is derived directly from the 120Hz physics controller rather than eyeballed in isolation. The game targets **60–120 FPS** with a fixed **120Hz physics tick** (`dt = 0.008333 s`) and snappy arcade aerial gravity of **`18.0 m/s²`** so downward dives feel weighty and high-velocity slingshots never tunnel through barriers or rivals. Following disciplined blockout practice, mandatory critical-path traversal gaps sit near **0.65× to 0.75×** of the Strider reference bot's measured grapple reach (`38.0 m`), while optional speedrun and flanking shortcuts push toward **0.85× to 0.95×** to reward LT tether reel-in mastery and thermal boosting.

### Player Movement & Physics Threshold Table

| Metric / System Constant | Imperial / Gameplay Value | Metric / Physics Value | Arena Sizing & Design Impact |
| --- | --- | --- | --- |
| **Physics Tick / Frame Target** | 120Hz sim / 60–120 FPS | `dt = 0.008333 s` | Eliminates rope-constraint jitter and high-speed mace sweep tunneling |
| **World Gravity** | Snappy aerial brawler | `18.0 m/s²` | 2.0s stall drops `36.0 m`; guarantees lethal pit ring-outs without a clutch grapple |
| **Valkyrie Chassis (Light)** | Low mass, agile carry | `2.2 m` nav envelope (`1.95 m` mesh) × `0.65 m` R (`85 kg`) | Cruise `40 mph` (`17.9 m/s`), grapple reach `44.0 m`, full jump-jet climb `22.0 m` |
| **Strider Chassis (Reference)** | Balanced all-rounder | `2.5 m` nav envelope (`2.15 m` mesh) × `0.80 m` R (`120 kg`) | Cruise `35 mph` (`15.6 m/s`), grapple reach `38.0 m`, full jump-jet climb `18.0 m` |
| **Anvil Chassis (Heavy)** | High mass, zone anchor | `2.9 m` nav envelope (`2.40 m` mesh) × `1.05 m` R (`180 kg`) | Cruise `30 mph` (`13.4 m/s`), grapple reach `32.0 m`, full jump-jet climb `14.5 m` |
| **Minimum Portal / Gate Clearance** | Zero-snag swing opening | `6.0 m` W × `6.0 m` H (min) | Exceeds 2× Anvil height and 3× Anvil width; Gauntlet gates use `12.0–14.0 m` diameter |
| **Optimal Grapple Swing Radius** | Post-LT reel-in arc | `12.0 m – 24.0 m` (`6.0 m` min) | Overhead crane booms sit at `y = 24.0 m` so low swing arcs clear deck clutter cleanly |
| **Critical-Path Gap Margin** | `~0.70×` Strider reach | `20.0 m – 26.0 m` | Clearable comfortably by all three archetypes without mandatory thermal boost |
| **Skill Shortcut Gap Margin** | `~0.90×` Strider reach | `32.0 m – 38.0 m` | Rewarded for LT reel-in slingshots, Forge boosts, or Valkyrie extended reach |
| **Light Mace Tap Threshold** | Minimal knockback nudge | Under `15 mph` (`6.7 m/s`) | Never shatters barriers; preserves early-match neutral footsies |
| **Off-Screen Threat Chevron** | Incoming diver alert | `60 mph` (`26.8 m/s`) | Triggers directional edge chevron in HUD so defenders can react with parry or dodge |
| **Destructible Barrier Break** | Perimeter shatter speed | `65 mph` (`29.1 m/s`) | Permanently shatters outer guardrails into physics debris, opening new ring-out lanes |
| **Heavy Kinetic Mace Threshold** | Shockwave + freeze frame | `80+ mph` (`35.8+ m/s`) | Triggers **60ms hit-stop** (**80ms** on Mace-to-Mace Clash), spark burst, and massive launch |
| **Forge Vent / Rail Boost Speed** | Peak thermal highway | `90+ mph` (`40.2+ m/s`) | Caps near `105 mph` (`46.9 m/s`) at max `105°` dynamic camera FOV |
| **Air-Brake Dodge** | Lateral retro-thruster | `25% Heat` cost | `16.0 m/s` burst over `0.18 s` (`~2.8 m` sidestep) for dive evasion or rim recovery |
| **Overheat Stall Lockout** | At `100% Heat` | `2.0 s` thruster stall | Thrusters die for `2.0 s` (`36.0 m` freefall), though grapple winch stays live unless EMP-stunned |
| **Defense Counterplay Timings** | EMP / Parry windows | `1.5 s` EMP stun / `4.0 s` whiff CD | EMP Cable-Snap breaks rival tethers; Magnetic Pulse Parry (`< 0.3 s`) reflects 50% velocity |
| **Lower Void Kill-Box Margin** | Below main deck (`y = 0`) | `-24 m` to `-32 m` | Allows `~1.88 s` fall time (`-32 m`) for underside recovery saves while punishing overheated drops |
| **Horizontal Ring-Out Margin** | Past shattered barriers | `30.0 m – 38.0 m` | A `100 mph` (`44.7 m/s`) launch crosses `35 m` in `0.78 s`, ensuring snappy ring-outs at 150%+ Instability |

### Shared Canonical Visual & Greybox Color Coding

High-speed combat at 90+ mph demands instant silhouette and hazard separation against low-frequency industrial architecture. All three greybox `.glb` arenas enforce the exact canonical matte PBR palette so judges and engineers can read every interactive volume from across the map even before final art dressing.

| Functional Element | Canonical Palette Name | Hex Value | Greybox Material Name | Gameplay Readability Role |
| --- | --- | --- | --- | --- |
| **Platforms, Barges & Towers** | Industrial Steel Backdrop | `#3A414C` | `MAT_IndustrialSteel` | Desaturated neutral backdrop so colorful bots and arcs pop at 100 mph |
| **Inner Struts & Vent Nozzles** | Matte Charcoal | `#242830` | `MAT_MatteCharcoal` | Grounded structural framing and Anvil-aligned dark mechanical collars |
| **Grapple Anchors & Grind Rails** | Cobalt Blue | `#1B6EF3` | `MAT_CobaltGrappleAnchor` / `MAT_CobaltGrindRail` | Universal traversal affordance signaling RT magnetic latch or grind surfaces |
| **Molten Forge Vents & Barriers** | Safety Orange | `#FF5A1F` | `MAT_SafetyOrangeForgeVent` / `MAT_SafetyOrangeDestructible` | High-energy kinetic danger: thermal speed plumes and 65 mph breakable walls |
| **Coolant Waterfalls** | Thruster Cyan | `#00E5FF` | `MAT_ThrusterCyanCoolant` | Instant thermal relief volume flushing Heat from 100% to 0% on contact |
| **Checkpoints, Goals & Spawns** | Stark White | `#F2F4F8` | `MAT_StarkWhiteObjective` | High-contrast objective framing for Core Dunk hoops, Reactor zones, and Gauntlet rings |
| **Thermal Warning States (HUD/VFX)** | Thruster Amber / Red | `#FFB000` / `#FF2A2A` | Runtime shader driven | 0–59% Cyan (`#00E5FF`), 60–84% Amber (`#FFB000`), 85–100% Red (`#FF2A2A`) stall risk |

Bot silhouettes also communicate **Chassis Instability %** diegetically inside every arena without blocking spatial sightlines: **0–49%** remains intact, **50–99%** shears off outer pauldrons, **100–149%** exposes the glowing reactor core with intermittent sparks, and **150%+** emits continuous warning arcs and smoke trails signaling an imminent single-hit ring-out through any shattered barrier.

---

## 2. Thermal Risk-Reward Loop & Cross-Arena Flow

Every arena is structured as an aerial thermal race track overlaid on a brawler stage. Rather than camping flat ground, players constantly oscillate between **velocity generation** (grapple slingshots, Magnetic Grind Rails, Molten Forge Vents) and **thermal purging** (Coolant Waterfalls). Placing high-heat speed enhancers opposite instant-cooling cascades forces heated players to cross contested central airspace whenever they want to dump heat, generating predictable high-speed intercept points for rival mace dives.

```mermaid
flowchart LR
    A["Neutral Traversal (30-40 mph, 0-59% Heat Cyan)"] --> B["Molten Forge Vent (+35% Heat/s) or Grind Rail (+18-22% Heat/s)"]
    B --> C["Hyper-Velocity State (90+ mph / 40.2+ m/s, 60-84% Heat Amber)"]
    C --> D{"Combat Decision"}
    D -->|"Commit Strike (RB)"| E["80+ mph Kinetic Mace Smash (60ms Hit-Stop / 65 mph Barrier Break)"]
    D -->|"Overcommit (100% Heat Red)"| F["2.0s Overheat Stall (36m Freefall — Vulnerable to Ring-Out)"]
    E --> G["Dive Through Coolant Waterfall (Instant Reset to 0% Heat Cyan)"]
    F -->|"Clutch RT Grapple Save"| G
    G --> A
```

---

## 3. Arena 1: Orbital Scrapyard (Starter Arena)

**Orbital Scrapyard** is the flagship starter stage engineered for **1v1 Duels**, **4-Player Free-For-All**, and **King of the Reactor**. Its radial ring architecture teaches the complete Scrap-Velo combat loop within ten seconds of spawning: four cardinal suspended cargo barges (`26 m × 18 m` decks at `y = 0.0 m`) surround a dramatic **`32.0 m` diameter central void pit** (`R = 16.0 m`), linked by four diagonal catwalk bridges (`y = 2.0 m`) and crowned by four inward-cantilevered magnetic crane booms rising from the diagonal outer pylons (`y = 24.0 m`).

### Spatial Architecture & Tactical Flow

Positioning the four crane towers on the diagonal corners (`[±38, 12, ±38]`) rather than behind the cardinal barges serves two critical gameplay purposes. First, the two elevated Tier-2 salvage overlook decks (`overlook_ne` at `[32, 11.25, -32]` and `overlook_sw` at `[-32, 11.25, 32]`) bolt structurally into the crane gantries, creating believable high-ground dive perches. Second, every single one of the **12 destructible perimeter guardrails** lining the outer edges of the North, East, South, and West barges backs directly onto unobstructed outer-space void, so smashing a rival through any guardrail at 65+ mph never snags on a steel pillar behind the wall.

Thermal hazards follow strict **Cross-Axis Symmetry**. The East and West barges host the two **Molten Forge Vents** (`[±34, 0, 0]`, `R = 4.5 m`, `14.0 m` updraft plume), launching bots above `92 mph` (`41.1 m/s`) while climbing at `+35% Heat/s`. The North and South barges host the two **Coolant Waterfalls** (`[0, 9, ±34]`, `6.5 m × 18.0 m × 3.2 m`), resetting Heat to `0%` instantaneously. Four outer curved **Magnetic Grind Rails** (`R = 44.0 m`, `y = 4.5–6.5 m`) wrap the NE, SE, SW, and NW corners, letting Valkyrie and Strider players build `92 mph` perimeter orbit loops before cutting inward across the central pit on the four prime overhead crane-tip anchors (`[±12.5, 21.5, ±12.5]`). Four underside pit-recovery anchors (`y = -6.0 m`, `R = 18.0 m`) reward players knocked into the central abyss who keep their composure and snap a low-altitude recovery swing before hitting the `y = -32.0 m` kill plane.

### Orbital Scrapyard Key Coordinates & Mode Flow

| Element Group | Count | Canonical Coordinates / Dimensions (Y-Up Meters) | Tactical Purpose |
| --- | --- | --- | --- |
| **Main Cargo Barges (Tier 1)** | 4 | Centers `[0, -1.5, ±34]` & `[±34, -1.5, 0]`, decks `26 × 18 m` at `y = 0` | Primary neutral engagement decks with clear sightlines across pit |
| **Diagonal Catwalks & Overlooks** | 6 | Catwalks at `[±22.6, 1.4, ±22.6]` (`y = 2`); Overlooks at `[±32, 11.25, ∓32]` | Mid-elevation transit lanes and Tier-2 dive-bomb perches |
| **Grapple Anchors (Cobalt)** | 16 | 4 Crane Tips (`y = 21.5`), 4 Mid-Booms (`y = 21.5`), 4 Thermal Pivots (`y = 19`), 4 Pit Saves (`y = -6`) | `28.22 m` spawn-to-crane distance (`0.74×` Strider reach) |
| **Outer Magnetic Grind Rails** | 4 | Quadrant arcs at `R = 44 m`, `y = 4.5–6.5 m`, `92 mph` boost | Perimeter momentum ring connecting Forge Vents to Coolant Waterfalls |
| **Molten Forge Vents** | 2 | East `[34, 0, 0]` & West `[-34, 0, 0]`, `R = 4.5 m`, `H = 14 m` | High-risk `92 mph` launch columns (`+22 m/s` updraft) |
| **Coolant Waterfalls** | 2 | North `[0, 9, -34]` & South `[0, 9, 34]`, `6.5 × 18 × 3.2 m` | Instant heat flush across orthogonal axis from Forge Vents |
| **Destructible Guardrails** | 12 | 3 panels per barge outer rim (`R = 43.2 m`, `y = 2.2 m`), `7.8 × 4.4 m` | Shatter permanently at `65 mph` (`29.1 m/s`) into 8 debris chunks |
| **Spawn Pads** | 4 | `[0, 1.5, -28]`, `[0, 1.5, 28]`, `[28, 1.5, 0]`, `[-28, 1.5, 0]` | 1v1 uses North/South faceoff; 4P FFA uses all 4 cardinal pads |
| **King of the Reactor Path** | 6 | Shrinking `12 m → 6 m` anti-gravity zone over 180s match | Moves Center (`y = 6`) → N Coolant → E Forge → NE Overlook (`y = 15`) → S Coolant → High Core Climax (`y = 14`) |
| **Kill-Box Bounds** | 1 | `min [-90, -32, -90]`, `max [90, 85, 90]` | `38 m` outer margin past barriers; `32 m` vertical pit drop |

---

## 4. Arena 2: Magnetic Turbine Towers (Vertical Arena)

**Magnetic Turbine Towers** shifts combat from horizontal ring control to relentless 3D verticality, supporting **2v2 Core Dunk** as its headline competitive mode alongside high-altitude **4P FFA**. Three monumental steel rotor cylinders (`R = 10.0 m`, height `68.0 m`, spanning `y = -12.0 m` to `y = +56.0 m`) stand in a perfect equilateral triangle (`circumradius = 30.0 m`): **Tower Alpha** at `[0, 22, -30]`, **Tower Beta** at `[25.98, 22, 15]`, and **Tower Gamma** at `[-25.98, 22, 15]`.

### Vertical Traversal & 2v2 Core Dunk Symmetry

The triangle layout yields an exact **`51.96 m`** center-to-center tower spacing, leaving a **`31.96 m`** clear air gap between adjacent cylinder faces (`0.84×` Strider grapple reach) and a massive **`40.0 m` clear central shaft** for aerial dogfights. Crucially, the equilateral geometry is **100% mirror-symmetric across the `X = 0` plane**. The two opposing **Core Dunk Plasma Goals** sit cantilevered on flanking steel trusses at `[-42.0, 22.0, 0.0]` (Team A Cobalt West Goal, facing `+X`) and `[+42.0, 22.0, 0.0]` (Team B Orange East Goal, facing `-X`), with the **Center Plasma Battery Spawn** hovering on an anti-gravity pedestal at `[0.0, 20.0, 0.0]`. Both teams face an identical **`42.05 m`** trajectory from the center battery to the opposing `10.0 m` diameter Stark White goal ring—short enough for explosive 1.5-second slingshot dunks, yet long enough for Anvil goalkeepers to intercept with a Magnetic Pulse Parry.

Each tower is wrapped in an ascending helical **Magnetic Grind Rail** (`1.5` full turns / `540°` from `y = -6.0 m` up to `y = 44.0 m` at `R = 11.4 m`), accelerating bots to `95 mph` (`42.5 m/s`) while climbing `+20% Heat/s`. At the base of the shaft (`y = -8.0 m`), a circular recovery collar houses **3 Molten Forge Vents** (`[0, -7.5, 22]`, `[±19.05, -7.5, -11]`) generating violent `+32 m/s` emergency vertical updrafts so bots knocked below the mid-tier bridges (`y = 14.0 m`) can rocket straight back into play at the cost of intense heat. Plunging `70.0 m` down the heart of the shaft (`[0, 23, 0]`, `R = 3.8 m`), a towering **Central Coolant Waterfall**—flanked by two symmetric inner-wall cascades on Towers Beta and Gamma—lets red-hot climbers dive straight through center to vent heat to `0%` while contesting the plasma battery.

### Magnetic Turbine Towers Key Coordinates & Mode Flow

| Element Group | Count | Canonical Coordinates / Dimensions (Y-Up Meters) | Tactical Purpose |
| --- | --- | --- | --- |
| **Triangular Turbine Rotors** | 3 | Alpha `[0, 22, -30]`, Beta `[25.98, 22, 15]`, Gamma `[-25.98, 22, 15]` (`R = 10 m, H = 68 m`) | Primary vertical landmarks framing the `40 m` central combat shaft |
| **Flange Decks, Bridges & Goal Pads** | 13 | Mid flanges & 3 bridges (`y = 14`), upper flanges (`y = 42`), lower ring (`y = -8`), E/W goal decks (`x = ±38`) | 4 distinct elevation tiers preventing ground-camping stagnation |
| **Spiraling Magnetic Grind Rails** | 3 | 13-point helices per tower (`y = -6` to `y = 44`, `95 mph` boost) | High-speed vertical elevators building amber/red thermal pressure |
| **Molten Forge Vents** | 3 | Lower ring at `[0, -7.5, 22]` & `[±19.05, -7.5, -11]` (`H = 24 m`, `+32 m/s` updraft) | Emergency vertical recovery boosters saving low-altitude drops |
| **Coolant Waterfalls** | 3 | Central shaft column (`[0, 23, 0]`, `R = 3.8 m, H = 70 m`) + Beta/Gamma curtains | Rewards high-altitude dive-ins right onto the Core Dunk battery |
| **Grapple Anchors (Cobalt)** | 18 | 6 Mid (`y = 26`), 6 Crown (`y = 50`), 3 Shaft Apex (`y = 52`), 3 Lower Void Saves (`y = -3.5`) | Continuous vertical anchor lattice with zero dead-zone climbs |
| **Destructible Perimeter Shields** | 12 | 6 outer tower rim shields + 6 goal-flank bulkheads (`y = 16.5–22 m`) | Break at `65 mph` (`29.1 m/s`), exposing side dunk angles and outer ring-outs |
| **2v2 Core Dunk Objectives** | 3 | Battery `[0, 20, 0]` (`65 kg`); West Goal `[-42, 22, 0]` & East Goal `[42, 22, 0]` (`R = 5 m`) | Exact `42.05 m` mirror symmetry for fair competitive 2v2 |
| **Team Spawn Pads** | 4 | Team A West `[-34, 15.5, ±5]` facing `+X`; Team B East `[34, 15.5, ±5]` facing `-X` | Direct kickoff sightline down the central shaft toward battery |
| **Kill-Box Bounds** | 1 | `min [-95, -28, -95]`, `max [95, 110, 95]` | `20 m` drop margin beneath lower recovery ring; `110 m` high ceiling |

---

## 5. Arena 3: Gauntlet Time Trial (60-Second Judge Onboarding)

**Gauntlet Time Trial** is a linear-to-S-curve **664-meter**, `+52 m` ascending solo obstacle course built specifically so a booth judge or first-time player masters every Scrap-Velo mechanic inside a single 60-second run. Following the **Introduce → Develop → Twist → Test** lesson loop and sawtooth pacing discipline, every mechanic appears first where failure is non-lethal before being combined under high-speed pressure, with deliberate **Coolant Rest Beats** placed before both the 80+ mph mace smash test and the vertical finale.

### Par Times & Pacing Progression

Target par medals are calibrated directly to sustained course velocity across `664 m`: **Gold (`<= 35.0 s`)** demands an aggressive `~45 mph` (`20.1 m/s`) average utilizing chained rail spikes and zero missed grapples (authored Gold split sum = **`33.0 s`**, leaving `2.0 s` of execution breathing room); **Silver (`<= 45.0 s`)** corresponds to a clean `~35 mph` (`15.5 m/s`) run; and **Bronze (`<= 60.0 s`)** allows cautious first-time judges (`~26 mph` / `11.5 m/s`) to read prompts and complete the full victory dunk without frustration.

```mermaid
flowchart TD
    S["Start Pad [0, 1.5, 0] — Safe Launch Deck"] --> CP1["CP 1: Grapple Swing (Teach, 0.2) — Safety Net Below | Gold 4.0s"]
    CP1 --> CP2["CP 2: Slingshot Chasm (Develop, 0.45) — 25.4m Anchor Chain | Gold 8.5s"]
    CP2 --> CP3["CP 3: Magnetic Grind Rail (Develop, 0.65) — 94 mph Spike + Heat | Gold 12.0s"]
    CP3 --> CP4["CP 4: Coolant Waterfall (Rest, 0.25) — Instant 0% Heat Flush | Gold 15.0s"]
    CP4 --> CP5["CP 5: 80+ mph Mace Smash (Test, 0.80) — Forge Boost + Barrier Break | Gold 19.5s"]
    CP5 --> CP6["CP 6: Thermal Slalom (Rest, 0.35) — Air-Brake + Coolant Reset | Gold 24.0s"]
    CP6 --> CP7["CP 7: Vertical Turbine Climb (Build+Reset, 0.65) — Spiral Rail +52m | Gold 29.5s"]
    CP7 --> CP8["CP 8: Final Grapple Dunk Gate (Climax, 1.0) — Barrier Smash Victory | Gold 33.0s"]
```

### Gauntlet 8-Checkpoint Split & Reachability Matrix

| CP # | Checkpoint ID & Label | World Position (`[x, y, z]`) | Gate Radius | Pacing Beat (Intensity) | Mechanic Taught / Tested | Target Gold Split (Cumul.) |
| --- | --- | --- | --- | --- | --- | --- |
| **Start** | `gauntlet_start` | `[0.0, 1.5, 0.0]` | Launch Pad | Entry (`0.0`) | Framed sightline straight to CP 1 Cobalt anchor | `0.0 s` (`0.0 s`) |
| **CP 1** | `cp_1_grapple_swing` | `[68.0, 4.5, 0.0]` | `6.0 m` | Teach (`0.20`) | RT grapple latch + release over non-lethal safety sub-deck (`y = -9 m`) | `4.0 s` (`4.0 s`) |
| **CP 2** | `cp_2_slingshot_gap` | `[152.0, 8.5, 0.0]` | `6.0 m` | Develop (`0.45`) | LT tether reel-in across open chasm (`25.38 m` anchor chain = `0.67×` reach) | `4.5 s` (`8.5 s`) |
| **CP 3** | `cp_3_grind_rail` | `[260.0, 15.0, -18.0]` | `6.0 m` | Develop (`0.65`) | Sweeping S-curve rail (`94 mph` spike, `+22% Heat/s`) with recovery deck below | `3.5 s` (`12.0 s`) |
| **CP 4** | `cp_4_coolant_dump` | `[320.0, 15.0, -18.0]` | `6.0 m` | Rest (`0.25`) | Wide landing bay guiding hot bots directly through Cyan Coolant Waterfall | `3.0 s` (`15.0 s`) |
| **CP 5** | `cp_5_barrier_smash` | `[415.0, 15.0, 0.0]` | `6.5 m` | Test (`0.80`) | Forge Vent + anchor boost into 3 Safety Orange barriers (`65 mph` break / `80+ mph` mace hit-stop) | `4.5 s` (`19.5 s`) |
| **CP 6** | `cp_6_thermal_slalom` | `[502.0, 19.0, 16.0]` | `6.0 m` | Rest (`0.35`) | Island hop with Forge boost, Air-Brake Dodge alignment, and Coolant reset | `4.5 s` (`24.0 s`) |
| **CP 7** | `cp_7_turbine_climb` | `[560.0, 60.0, 0.0]` | `6.5 m` | Rest / Reset (`0.65`) | Mini Turbine Tower (`+34 m` climb via spiral rail OR 3 rising anchors) + crown coolant mist | `5.5 s` (`29.5 s`) |
| **CP 8** | `cp_8_final_dunk_gate` | `[630.0, 44.0, 0.0]` | `7.0 m` | Climax (`1.00`) | High-speed dive slingshot through final ceremonial barrier into Stark White victory dunk gate | `3.5 s` (`33.0 s`) |

Automated graph verification confirms that the Gauntlet progression graph (`start → cp8`) contains **zero soft-locks**, maintains `0` pacing violations (`pacing_problems == []`), and keeps every mandatory anchor-to-anchor gap at or below `0.67×` Strider grapple reach.

---

## 6. Hazard Placement, Sightlines & Destructible Barrier Rules

### Sightline & Guidance Architecture (No Invisible Walls)

High-velocity 3D arenas punish visual clutter and blind corners. Every arena guides player navigation without artificial walls using four layered affordances. **Color-coded silhouettes** guarantee that Cobalt Blue (`#1B6EF3`) always means grapple or grind, Safety Orange (`#FF5A1F`) always signals thermal surge or smashable cover, Thruster Cyan (`#00E5FF`) always means instant cooling, and Stark White (`#F2F4F8`) always marks scoring objectives. **Vertical landmark framing** anchors spatial orientation in mid-air: Orbital Scrapyard's four diagonal crane booms converge over the central void pit, Magnetic Turbine Towers' three `68 m` cylinders and central Cyan shaft instantly tell players which direction faces center, and Gauntlet's `+52 m` final turbine tower rises cleanly on the eastern horizon from the moment the player spawns at `[0, 1.5, 0]`. Finally, **unobstructed spawn-to-objective lines** ensure every spawn pad opens onto an immediate Cobalt anchor within `28–36 m` so players are airborne within their first two seconds.

### Destructible Barrier Progression Rules

Outer arena guardrails and goal-flank bulkheads dynamically transform arena lethality from early-match skirmishes into late-match sudden-death brawls:

- **Low-Speed Ricochet (Under `65 mph` / `29.1 m/s`):** Bots colliding with intact barriers below the threshold rebound cleanly back onto the deck with a metallic clank and spark scuff, protecting early-match players at 0–49% Instability from accidental cheap ring-outs.
- **Shatter Threshold (`65+ mph` / `29.1+ m/s`):** Any bot launched into a barrier—or slamming through one with a boosted mace strike—at or above `65 mph` permanently shatters that specific panel into `8–14` rigid-body debris chunks inheriting `60%` of the impact velocity vector, leaving an open ring-out gap for the rest of the match.
- **Heavy Kinetic Mace Bonus (`80+ mph` / `35.8+ m/s`):** Smashing a rival or Gauntlet gate barrier at `80+ mph` triggers the signature **60ms hit-stop freeze frame**, radial shockwave VFX, and sub-bass metallic clang, immediately converting intact corners into highlight-reel knockout corridors.
- **Structural Protection Rule:** Load-bearing crane towers, turbine rotors, and floor decks never fracture, guaranteeing that grappling sightlines and core traversal geometry remain intact even when 100% of perimeter barriers are destroyed.

---

## 7. Data Manifest & Greybox GLB Integration Notes

All arena geometry, trigger volumes, spline control points, spawn transforms, and mode objectives share a single source of truth so Section 1 (Physics/Thermal), Section 2 (Modes/AI), and Section 3 (Art/VFX) never drift out of sync.

### Generated Deliverables & Verification Summary

| File Path (Relative to `Scrap Velo/`) | Role | Verified Stats & Parity |
| --- | --- | --- |
| `Assets/Data/arena_layouts.json` | Machine-readable JSON manifest for Unity 6 / Godot 4.7 loaders | Valid JSON; all 3 arenas, canonical constants, `65 mph / 29.1 m/s` break thresholds |
| `Assets/Scripts/generate_scrap_velo_arenas.py` | Executable Blender 5.3 greybox scene builder | Zero errors/warnings in headless `--background` run; reads `arena_layouts.json` directly |
| `Assets/Models/orbital_scrapyard_greybox.glb` | Starter arena greybox mesh hierarchy | `710,616` bytes · `83` nodes/meshes · `8` PBR materials · `0.000000 m` coord error |
| `Assets/Models/magnetic_turbine_towers_greybox.glb` | Vertical arena & Core Dunk greybox hierarchy | `902,340` bytes · `83` nodes/meshes · `8` PBR materials · `0.000001 m` coord error |
| `Assets/Models/gauntlet_time_trial_greybox.glb` | 60s solo onboarding obstacle course greybox | `613,204` bytes · `59` nodes/meshes · `8` PBR materials · `0.000000 m` coord error |

### Engine Import & Coordinate Binding (Sections 1 & 2)

Both `arena_layouts.json` and the exported `.glb` scenes use identical **right-handed Y-up meter coordinates (`[x, y, z]`)**, verified mathematically to within `1e-6 m` across every anchor node. Inside `generate_scrap_velo_arenas.py`, world points map `[x, y, z]` to Blender `(x, -z, y)` and export with `export_yup=True`, so importing any `.glb` directly into **Godot 4.7** or **Unity 6** aligns 1:1 with programmatic trigger volumes instantiated from `arena_layouts.json`.

For rapid wiring in Claude's gameplay code, every `.glb` node preserves its exact JSON `id` as its mesh node name and binds one of eight canonical material names (`MAT_IndustrialSteel`, `MAT_MatteCharcoal`, `MAT_CobaltGrappleAnchor`, `MAT_CobaltGrindRail`, `MAT_SafetyOrangeForgeVent`, `MAT_SafetyOrangeDestructible`, `MAT_ThrusterCyanCoolant`, `MAT_StarkWhiteObjective`). Import scripts can auto-assign static colliders to `MAT_IndustrialSteel` / `MAT_MatteCharcoal`, magnetic latch layers to `MAT_CobaltGrappleAnchor`, spline rail triggers from `grind_rails[].control_points`, shatterable `65 mph` health components to `MAT_SafetyOrangeDestructible`, and thermal/objective trigger volumes directly from the JSON arrays.

### Blockout Playtest Checklist

- Confirm Strider reaches every Orbital Scrapyard prime crane-tip anchor from all four spawn pads (`28.22 m` distance, `0.74×` reach) with zero jump-jet assist.
- Verify falling into the Orbital Scrapyard central void pit without overheating allows a clean underside grapple recovery before crossing `y = -32.0 m`, whereas overheating at `y = 0` results in a lethal `2.0 s` (`36.0 m`) drop.
- Confirm Core Dunk kickoffs in Magnetic Turbine Towers reach the center battery simultaneously from Team A and Team B spawn pads (`42.05 m` exact mirror symmetry).
- Playtest the Gauntlet Time Trial with a fresh tester (zero verbal coaching) to verify first-attempt Bronze completion (`<= 60.0 s`) and veteran Gold feasibility (`<= 35.0 s`).
- Re-run reachability and coordinate parity checks after any future art-dressing pass replacing greybox primitives with final Meshy/Blender industrial assets.

---

## Related Vault Notes

[[Overview|Scrap-Velo Overview]] · [[Work split|Scrap-Velo Work Split]] · [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]] · [[Scrap-Velo Bot Art Pipeline — Zero-Rig Blender Chassis, Palettes, and Modular Damage Spec|Section 3.1 Bot Pipeline]] · [[Scrap-Velo Game Feel Spec — VFX Particles, Diegetic HUD, and Layered Audio Design|Section 3.3 Game Feel VFX & Audio]] · [[Scrap-Velo $100k Pitch Deck — 10-Slide Deck, Budget Visuals, and Booth Demo Plan|Section 3.4 $100k Pitch Deck]] · [[Obsidian Style Guide — Vault Formatting, Tagging, and Folder Rules|Obsidian Style Guide]]

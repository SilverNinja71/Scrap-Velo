---
title: "Scrap-Velo $100k Pitch Deck — 10-Slide Deck, Budget Visuals, and Booth Demo Plan"
description: "Authoritative Section 3.4 pitch and booth operations bible for Scrap-Velo (Titan Swing), containing the full 10-slide $100k pitch deck, budget and 6-month milestone visuals, 10 repeatable viral clip scenarios, and a 30-second judge onboarding runbook."
aliases:
  - "Scrap-Velo $100k Pitch Deck"
  - "Scrap-Velo Pitch & Booth Plan"
  - "Titan Swing Pitch Deck"
  - "Scrap-Velo Section 3.4"
tags:
  - lm-trainable
  - scrap-velo
  - titan-swing
  - game-dev
  - gemini
  - section-3
  - pitch-deck
  - booth-demo
  - vertical-slice
  - budget-plan
  - arena-brawler
  - mech-combat
  - physics-combat
  - viral-clips
  - judge-onboarding
  - indie-game
---

# Scrap-Velo $100k Pitch Deck — 10-Slide Deck, Budget Visuals, and Booth Demo Plan

This master pitch and booth operations note serves as the authoritative Section 3.4 deliverable for **Scrap-Velo (Titan Swing)**, aligning the narrative, visual direction, financial breakdown, viral capture pipeline, and live show-floor onboarding with [[Overview|Scrap-Velo Overview]], [[Work split|Scrap-Velo Work Split]], and [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]]. A standalone, 100% offline interactive HTML presentation mirrors every slide and chart below at `Assets/Pitch/scrap_velo_pitch_deck.html` for pitch meetings and conference booths with unreliable Wi-Fi.

## Canonical Visual Palette & Simulation Constants

Every slide, SVG graphic, gameplay capture, and printed booth card adheres strictly to the shared Section 3 visual identity and physics constants so engineering, 3D art, VFX, and pitch materials never drift out of sync.

| Token / System | Canonical Value | Gameplay & Pitch Usage |
| --- | --- | --- |
| **Safety Orange** | `#FF5A1F` | Valkyrie accent trim, Molten Forge hazard highlights, primary pitch CTA |
| **Cobalt Blue** | `#1B6EF3` | Strider primary hull, magnetic tether anchors, grind rail lighting |
| **Stark White** | `#F2F4F8` | High-contrast armor plates, primary pitch headlines, UI telemetry |
| **Matte Charcoal** | `#242830` | Anvil hull, exposed inner frame struts, pitch deck slide canvas |
| **Industrial Steel Backdrop** | `#3A414C` | Desaturated arena geometry guaranteeing bot silhouette readability at 100 mph |
| **Thruster Heat Spectrum** | `#00E5FF` (0–59%) · `#FFB000` (60–84%) · `#FF2A2A` (85–100%) | Diegetic thruster exhaust progression culminating in a 2.0s Overheat Stall |
| **Instability Damage Stages** | 0–49% Intact · 50–99% Pauldrons shear · 100–149% Core exposed + sparks · 150%+ Warning arcs + smoke | Physical hull readability replacing cluttered floating health bars |
| **Core Simulation & Impact** | 120Hz physics tick · 60–120 FPS · 60ms hit-stop · 80ms Clash | Deterministic rope constraints and heavy metallic impact feel |
| **Speed & Counterplay Gates** | 60 mph (26.8 m/s) threat chevron · 65 mph (29.1 m/s) barrier break · 80+ mph (35.8+ m/s) heavy mace · 90+ mph (40.2+ m/s) forge/rail boost | 1.5s EMP winch stun · 4.0s missed parry cooldown · 25% Heat Air-Brake Dodge |

---

## Full 10-Slide $100k Pitch Deck

The deck is structured for a tight five-to-seven-minute investor, publisher, or grant pitch followed by immediate live hands-on play. Each slide pairs high-contrast matte industrial art direction with concise on-slide proof points and copy-paste-ready speaker notes.

### Slide 1: Title & One-Line Hook

**Visual Direction:** Full-bleed dark matte charcoal canvas (`#242830`) overlaid with a diagonal Cobalt Blue (`#1B6EF3`) magnetic grapple cable arcing across the frame and a Safety Orange (`#FF5A1F`) velocity trail behind a mid-swing Strider silhouette. Bottom-right displays the studio pitch badge, target vertical slice ask (`$100,000 / 6 Months`), and platform targets (PC / Steam / Controller-First).

**Headline Copy:** SCRAP-VELO (TITAN SWING) — Velocity Is Your Weapon. Grapple-swing stylized combat mechs at 100 mph to shatter rivals out of floating orbital scrapyards.

**On-Slide Points:**
- 2-to-4 player aerial mech arena brawler built for instant viral clips and high-skill couch/online competition
- *Super Smash Bros.* Instability ring-outs fused with *Attack on Titan* pendulum grapple physics and *Rocket League* aerial sport precision
- Requesting **$100,000** for a 6-month vertical slice delivering 3 bots, 2 arenas, 3 modes, Smart AI Sparring Bots, and a booth-ready demo

**Presenter Speaker Notes:** Good afternoon. Scrap-Velo, also pitched under the working subtitle Titan Swing, is a high-velocity aerial mech arena brawler where speed is both your weapon and your survival. Picture the ring-out tension of Super Smash Bros. combined with high-speed magnetic grapple swinging and the instant readability of Rocket League. We are raising one hundred thousand dollars to deliver a polished six-month vertical slice built from day one to generate organic viral clips and hook any judge within thirty seconds of picking up a controller.

---

### Slide 2: The Core Loop — Velocity as Weaponry

**Visual Direction:** Clean three-stage horizontal telemetry diagram against Industrial Steel (`#3A414C`) panels with Stark White (`#F2F4F8`) typography and a bold speed bar jumping from `15 mph` (dull grey) to `80+ mph` (`#FF5A1F` impact burst with `60ms` freeze callout).

**Headline Copy:** Momentum Equals Damage — No HP Bars, Only Kinetic Ring-Outs.

**On-Slide Comparison:**

| Impact Speed | Kinetic Mace Result | Visual & Audio Feedback |
| --- | --- | --- |
| **Under 15 mph (Stationary)** | Minimal nudge and negligible Chassis Instability gain | Light metallic wrench clank, no hit-stop |
| **65 mph (29.1 m/s) Launch** | Shatters perimeter arena guardrails into physics debris | Debris spray, permanent new ring-out opening |
| **80+ mph (35.8+ m/s) Slingshot** | Massive Instability spike, radial shockwave, lethal knockback | **60ms hit-stop**, directional sparks, bass sub-drop |

**Presenter Speaker Notes:** In most arena brawlers, players stand still and trade light attacks to chip down a health bar. Scrap-Velo flips that math completely. Every bot tracks Chassis Instability from zero to three hundred percent plus, and your impact speed multiplies both Instability gain and knockback force. A stationary mace swing under fifteen miles per hour barely nudges a rival. Latch a magnetic grapple, reel in to whip past eighty miles per hour, and land a diving mace strike, and you trigger a sixty-millisecond hit-stop freeze frame that blasts your opponent straight through a sixty-five-mile-per-hour destructible barrier into the void.

---

### Slide 3: Why Robots & Zero-Rig Production Speed

**Visual Direction:** Split visual layout. Left side displays an exploded orthographic wireframe of a stylized matte robot showing detachable rigid-body plates (visor, torso, pauldrons, thruster pack) colored in `#FF5A1F`, `#1B6EF3`, and `#F2F4F8`. Right side displays a streamlined four-step production pipeline strip: Concept to Tripo 3D Part Splitting to Blender Rigid-Body Cleanup to Unity/Godot GLB.

**Headline Copy:** Robots Make the Mechanics Better — And Cut Character Art Cost by 70%.

**On-Slide Points:**
- **Mechanical Justification:** Magnetic grapple winches latch directly onto rival hulls, letting players orbit opponents and whip tethered maces like wrecking balls
- **Zero-Rig Animation:** Rigid-body joints, expressive glowing visors, and procedural spring banking eliminate expensive organic skeletal skinning and mocap
- **Rapid AI-Assisted Asset Pipeline:** Tripo 3D Part Splitting and Meshy Smart Topology feed clean 3K–15K quad meshes directly into Blender for rapid iteration
- **Matte Silhouette Clarity:** Flat matte surfaces (`Roughness 0.75–0.85`) against desaturated steel (`#3A414C`) keep 100 mph combat legible on compressed social video

**Presenter Speaker Notes:** Choosing stylized industrial robots is both a gameplay multiplier and a production superpower. Mechanically, metallic hulls justify magnetic chassis latches, modular armor shearing, and thermal exhaust states. From a budget standpoint, rigid-body joints and procedural spring physics let us skip organic rigging and skinning completely. Using Tripo 3D part splitting, Meshy smart topology, and Blender cleanup, we ship three expressive, destructible combat bots in weeks instead of quarters—leaving forty percent of our budget free to perfect core physics and game feel.

---

### Slide 4: Controls, Counterplay & High Skill Ceiling

**Visual Direction:** Minimalist controller schematic centered on `#242830` with crisp Cobalt Blue (`#1B6EF3`) and Safety Orange (`#FF5A1F`) callout lines pointing to triggers and bumpers, flanked by a compact counterplay timing strip showing `1.5s`, `0.3s / 4.0s`, `25% Heat`, and `80ms`.

**Headline Copy:** Pick Up in 30 Seconds. Master a Deep Kinetic Mind-Game.

**On-Slide Mapping & Counterplay:**

| Input (Controller / M&K Parity) | Mechanic | Exact Tuning & Counterplay Window |
| --- | --- | --- |
| **RT / Left Click (Hold & Release)** | Magnetic Grapple & Slingshot | Preserves tangential release velocity; soft R3 lock keeps rivals framed |
| **LT / Right Click** | Tether Reel-In / Extend | Tightens orbit radius mid-swing to spike angular speed |
| **RB / E** | Tethered Kinetic Mace | Swings along velocity vector; dual hits trigger **80ms Mace-to-Mace Clash** |
| **LB Tap / Q Tap** | EMP Cable-Snap | Severs enemy grapple latched to your hull; **1.5s** attacker winch stun |
| **LB Hold (under 0.3s) / Q Hold** | Magnetic Pulse Parry | Deflects 80 mph blows, reflects 50% recoil; **4.0s** cooldown on miss |
| **B / Circle / Shift** | Emergency Air-Brake Dodge | Costs **25% Heat** for sharp lateral evade or arena-rim recovery |

**Presenter Speaker Notes:** High-speed grapple games fail if controls feel chaotic or if latching onto an enemy creates an inescapable loop. We built controller-first parity where triggers own traversal and bumpers own combat. Every offensive tool has a crisp, high-stakes counter: an EMP Cable-Snap severs rival tethers with a one-point-five-second winch stun, a tight sub-three-hundred-millisecond Magnetic Pulse Parry reflects half of an attacker's velocity back at them with a four-second whiff penalty, and an Air-Brake Dodge burns twenty-five percent heat to save yourself at the ledge. When two maces collide head-on, an eighty-millisecond kinetic clash resets neutral with a shower of sparks.

---

### Slide 5: Chassis Archetypes & Modular Damage Readability

**Visual Direction:** Three vertical mech stat cards side by side—Valkyrie trimmed in Safety Orange (`#FF5A1F`), Strider in Cobalt Blue (`#1B6EF3`), and Anvil in Matte Charcoal (`#242830`) with Stark White (`#F2F4F8`) highlights—above a four-stage horizontal hull-damage progression bar (`0–49%`, `50–99%`, `100–149%`, `150%+`).

**Headline Copy:** Three Distinct Silhouettes. Zero Health-Bar Clutter.

**On-Slide Archetype & Damage Matrix:**

| Archetype | Silhouette & Primary Color | Mass / Speed / Heat | Signature Role |
| --- | --- | --- | --- |
| **Valkyrie (Light)** | Sleek angular frame · `#FF5A1F` | Low mass, fastest accel, low heat cap, rapid cooling | Whip-fast long tether; excels at Core Dunk carries and Gauntlet speedruns |
| **Strider (Balanced)** | Athletic visor frame · `#1B6EF3` | Balanced speed, air control, and rail-grind efficiency | Default onboarding chassis for judges and adaptable 2v2 skirmishes |
| **Anvil (Heavy)** | Broad industrial shoulders · `#242830` | High mass, high heat cap, heavy-head wrecking mace | King of the Reactor anchor; survives to 180%+ Instability and punishes sloppy latches |

**Diegetic Modular Damage Stages:**
- **0–49% Instability:** Intact armor plates with crisp matte paint
- **50–99% Instability:** Outer pauldrons shear off on impact, exposing dark charcoal frame struts
- **100–149% Instability:** Glowing reactor core exposed, trailing intermittent electrical sparks
- **150%+ Instability:** Continuous warning arcs and smoke trails broadcast imminent one-hit ring-out

**Presenter Speaker Notes:** Spectators watching a ten-second clip should understand who is winning without squinting at tiny corner meters. Each of our three chassis archetypes—Valkyrie, Strider, and Anvil—carries an unmistakable silhouette and matte primary color. As Instability climbs, physical armor plates shear right off the robot. At fifty percent, outer pauldrons fly away; at one hundred percent, the glowing reactor core cracks open; and above one hundred fifty percent, continuous arcs and smoke trails tell every player and viewer that the next clean strike ends the stock.

---

### Slide 6: Arenas & Thermal Risk-Reward

**Visual Direction:** Top-down/isometric callout diagrams of Orbital Scrapyard and Magnetic Turbine Towers rendered in Industrial Steel (`#3A414C`), punctuated by glowing Cobalt Blue (`#1B6EF3`) grind rails, Safety Orange (`#FF5A1F`) Molten Forge vents, and Thruster Cyan (`#00E5FF`) Coolant Waterfalls, paired with a three-zone diegetic Heat Gauge (`#00E5FF` to `#FFB000` to `#FF2A2A`).

**Headline Copy:** Every Arena Is a High-Speed Thermal Race Track Mid-Fight.

**On-Slide Arena & Thermal Mechanics:**
- **Orbital Scrapyard (Starter Arena):** Multi-tiered suspended cargo barges, magnetic crane booms, and **65 mph** destructible perimeter guardrails circling a central abyss for 1v1 and 4P FFA
- **Magnetic Turbine Towers (Vertical Arena):** Three towering cylindrical rotors linked by spiraling **Magnetic Grind Rails**, base **Molten Forge Vents**, and central **Coolant Waterfalls**
- **Thermal Heat Spectrum:** Thruster exhaust shifts cleanly from Cyan (`#00E5FF`, 0–59%) to Amber (`#FFB000`, 60–84%) to Flickering Red (`#FF2A2A`, 85–100%)
- **Risk-Reward Loop:** Grinding rails or grazing Forge Vents spikes speed past **90+ mph (40.2+ m/s)** at steep heat cost; hitting 100% triggers a lethal **2.0s Overheat Stall**, while diving through Coolant Waterfalls resets heat to 0% instantly

**Presenter Speaker Notes:** Arenas in Scrap-Velo are active tactical engines rather than flat fighting floors. Orbital Scrapyard teaches circular slingshots and dynamic wall breaks—once someone gets blasted through a guardrail above sixty-five miles per hour, that opening stays gone for the rest of the match. Magnetic Turbine Towers introduces vertical thermal strategy. Riding magnetic rails or boosting through molten forge vents rockets you past ninety miles per hour, pushing your thruster glow from cyan to amber to red. Overheat to one hundred percent and you stall for two full seconds—unless you thread a dive through the central coolant waterfall to vent straight back to zero.

---

### Slide 7: Game Modes Engineered for Viral Clips

**Visual Direction:** Three bold mode cards arranged horizontally with distinct accent borders (`#FF5A1F`, `#1B6EF3`, `#00E5FF`), each highlighting player count, match length, and the core clip-generating climax.

**Headline Copy:** Three Tight Modes Built for Judging, Couch Chaos, and Replayable Mastery.

**On-Slide Mode Matrix:**

| Mode | Format & Length | Core Objective | Viral & Judging Hook |
| --- | --- | --- | --- |
| **King of the Reactor** | 3-Min Free-For-All (2–4P) | Hold a shrinking, moving anti-gravity zone over a plasma core | Velocity-scaled knockout multipliers create frantic last-second 90 mph ring-outs |
| **Core Dunk** | 2v2 Competitive | Grapple-swing to slam a heavy plasma battery into the rival goal | *Rocket League* meets mace combat; mid-air alley-oops and goal-line parries |
| **Gauntlet Time Trials** | 60-Sec Solo Course | Chain grapple slingshots, rail grinds, coolant dives, and barrier smashes | Instant 30-second booth onboarding plus global ghost leaderboards |

**Presenter Speaker Notes:** Instead of bloating scope with a ten-hour campaign, our vertical slice ships three laser-focused modes where every minute produces highlight-reel moments. Gauntlet Time Trials is our sixty-second solo obstacle course that doubles as our booth tutorial and a speedrun leaderboard hook. King of the Reactor delivers three minutes of escalating chaos where impact speed multiplies knockout scores. And Core Dunk is our competitive flagship: two-versus-two aerial sport combat where teams pass, intercept, and smash a live plasma battery into the enemy reactor goal.

---

### Slide 8: Technical Architecture, 120Hz Physics & Booth-Safe Netcode

**Visual Direction:** Clean layered architecture diagram on Matte Charcoal (`#242830`) showing the `120Hz` Fixed Physics Loop at the foundation, feeding Dual-Mode Camera (`75°–105° FOV`), Threat Chevrons (`60+ mph`), Smart AI Sparring Bots (Rookie / Scrapper / Ace), and a two-phase networking rail (Phase 1 Offline/Remote Play to Phase 2 Predicted 2v2 Online).

**Headline Copy:** Zero Tunneling at 100 MPH. Zero Wi-Fi Failures on the Show Floor.

**On-Slide Technical Guarantees:**
- **Deterministic Feel:** Unity 6 (URP) or Godot 4.7 targeting locked **60–120 FPS** with a **120Hz physics tick** and continuous sweep-tests so maces and grapple ropes never tunnel
- **100 MPH Readability:** Dynamic FOV scales smoothly from `75°` to `105°`; incoming off-screen divers above **60 mph (26.8 m/s)** trigger crisp edge threat chevrons
- **Booth-Safe Phase 1 Multiplayer:** Rock-solid local couch play, Steam Remote Play Together, and utility-based **Smart AI Sparring Bots** (Rookie, Scrapper, Ace) that chain slingshots and vent heat above 75%
- **Scalable Phase 2 Netcode:** Lightweight rigid-body state snapshots with client-side prediction and server reconciliation designed specifically for 2v2 Core Dunk lobbies

**Presenter Speaker Notes:** Fast physics games live or die on technical discipline. Running our simulation at a fixed one-hundred-twenty-hertz tick guarantees that magnetic rope constraints and eighty-mile-per-hour mace sweeps never tunnel through a target, while dynamic field of view and sixty-mile-per-hour off-screen threat chevrons keep spatial awareness crystal clear. Equally critical for a pitch and festival demo: Phase One ships with bulletproof local multiplayer, Steam Remote Play Together, and three tiers of Smart AI Sparring Bots. Conference Wi-Fi can crash completely and our booth never drops a single frame or match.

---

### Slide 9: $100k Budget Allocation & 6-Month Vertical Slice Milestones

**Visual Direction:** Dual-panel executive data slide. Left half features a horizontal stacked/bar chart of the `$100,000` budget (`40% / 25% / 20% / 15%`). Right half displays a three-gate milestone timeline (Months 1–2 Core Toy, Months 3–4 Combat & Art, Months 5–6 Pitch-Ready Demo) with green/cyan milestone verification badges.

**Headline Copy:** $100k Deployed Where Players Feel It Most — 40% Straight Into Core Juice.

**On-Slide Financial & Milestone Summary:**

| Budget Pillar | Amount | Share | Primary Output |
| --- | --- | --- | --- |
| **Physics, Grapple Feel, Hit-Stop & Audio/VFX** | **$40,000** | **40%** | 120Hz tether math, 60ms/80ms impact juice, ElevenLabs metallic SFX, dynamic HUD |
| **3D Art, 3 Chassis & 2 Arenas** | **$25,000** | **25%** | Valkyrie/Strider/Anvil modular shear-off hulls, Orbital Scrapyard, Turbine Towers |
| **Smart AI Bots & 3 Game Modes** | **$20,000** | **20%** | Rookie/Scrapper/Ace utility AI, King of the Reactor, Core Dunk, Gauntlet |
| **Netcode, QA & Booth/Steam Demo Prep** | **$15,000** | **15%** | Local/Remote Play, 2v2 online prototype, playtest telemetry, festival build |

**6-Month Gate Schedule:**
- **Months 1–2 (Core Toy):** Greybox 120Hz grapple swinging, momentum-damage math, 60ms hit-stop, and playable 60-second Gauntlet Time Trial
- **Months 3–4 (Combat & Art):** All 3 Blender/Tripo chassis with modular damage stages, thermal hazards, and King of the Reactor with Smart AI Bots
- **Months 5–6 (Pitch-Ready Demo):** 2v2 Core Dunk, full layered metallic audio/announcer mix, Remote Play + early online lobby tests, and locked festival build

**Presenter Speaker Notes:** Every dollar of our one-hundred-thousand-dollar budget maps directly to playable value. Because game feel makes or breaks a kinetic brawler, forty percent—forty thousand dollars—funds core physics, grapple feel, hit-stop tuning, and layered audio-visual punch. Thanks to our zero-rig robot pipeline, twenty-five thousand covers all three modular chassis and both arenas. Twenty thousand builds our three modes and Smart AI Sparring Bots, and fifteen thousand locks down networking, QA playtesting, and Steam and festival demo polish. Every two months hits a hard playable gate, starting with a fun greybox Gauntlet toy by day sixty.

---

### Slide 10: Team Work Split, Retention Hook & Call to Action

**Visual Direction:** Clean three-column execution ownership band showing Section 1 (Physics & Combat), Section 2 (Modes, AI & Netcode), and Section 3 (3D Art, Arenas, VFX & Pitch) above a bold Safety Orange (`#FF5A1F`) Call-To-Action bar inviting judges to pick up the controller for the 30-second Gauntlet run.

**Headline Copy:** Built to Ship Lean, Scale Socially, and Play Right Now.

**On-Slide Retention & Ask:**
- **Parallel 3-Track Execution:** Non-overlapping ownership across Core Physics/Combat (Section 1), Modes/AI/Netcode (Section 2), and 3D Pipeline/Arenas/VFX/Pitch (Section 3) keeps engineering and art unblocked
- **Post-Slice Retention Engine:** Ranked **Core Dunk** seasonal ladders, **Gauntlet** global ghost leaderboards, and earned cosmetic chassis plates, visor expressions, and grapple cable trails with zero pay-to-win stats
- **Immediate Call to Action:** Partner on our **$100,000 / 6-Month Vertical Slice**—and step up to the demo rig right now to land your first 80 mph slingshot smash in 30 seconds

**Presenter Speaker Notes:** We have structured production into three parallel, non-overlapping lanes so physics engineering, AI and game modes, and our zero-rig art and audio pipeline ship side by side without bottlenecks. Long-term retention does not rely on endless content treadmills: ranked Core Dunk seasons, global Gauntlet ghost runs, and earnable cosmetic visors and cable trails keep competitive communities coming back with zero pay-to-win mechanics. Thank you for your time—we have two controllers live right here, and in the next thirty seconds I would love to hand you Strider and let you feel an eighty-mile-per-hour slingshot hit yourself.

---

## Budget & Milestone Visuals

The charts and tables below provide the executive financial and scheduling proof behind Slide 9. All figures match the `$100,000` vertical slice allocation defined in [[Overview|Scrap-Velo Overview]].

### $100k Vertical Slice Budget Allocation

```mermaid
xychart-beta
    title "Scrap-Velo $100k Budget Allocation ($k USD)"
    x-axis ["Physics & Feel (40%)", "Art & Arenas (25%)", "AI & Modes (20%)", "Netcode/QA/Demo (15%)"]
    y-axis "Budget ($k)" 0 --> 45
    bar [40, 25, 20, 15]
```

| Cost Bucket | Budget ($ USD) | Share | Section Ownership | Measurable Verification Gate |
| --- | --- | --- | --- | --- |
| **Physics, Grapple Feel, Hit-Stop & Audio/VFX** | $40,000 | 40% | Section 1 + Section 3.3 | 120Hz zero-tunneling sweep tests passing; 60ms/80ms impact juice + ElevenLabs WAV layers locked |
| **3D Art Pipeline, 3 Bot Chassis & 2 Arenas** | $25,000 | 25% | Section 3.1 + Section 3.2 | 3 zero-rig modular bots (3K–15K tris) shearing at 50/100/150%+; 2 playable arenas at 60–120 FPS |
| **Smart AI Sparring Bots & 3 Game Modes** | $20,000 | 20% | Section 2.1 + Section 2.2 | Rookie/Scrapper/Ace bots chaining slingshots and coolant resets across all 3 rulesets |
| **Netcode, QA Playtesting & Festival Demo Prep** | $15,000 | 15% | Section 2.3 + Section 3.4 | Zero-crash 4-hour booth soak test; Steam Remote Play + 2v2 prediction test harness green |
| **Total Vertical Slice Budget** | **$100,000** | **100%** | **All 3 Sections** | **Publisher/Grant-ready playable build + 10 captured viral clips** |

### 6-Month Vertical Slice Roadmap

```mermaid
flowchart LR
    M1["Months 1-2: Core Toy\n120Hz Grapple + Momentum Math\n60ms Hit-Stop + Gauntlet Greybox"]
    G1{"Gate 1\n30s Fun Test"}
    M2["Months 3-4: Combat & Art\n3 Modular Bots + Thermal Loop\nKing of the Reactor + Smart AI"]
    G2{"Gate 2\n60-120 FPS Lock"}
    M3["Months 5-6: Pitch-Ready Demo\nCore Dunk 2v2 + Full Metallic Audio\nRemote Play/Online + Booth Lock"]
    SHIP["Vertical Slice Ship\nLive Demo + Trailer Clips"]

    M1 --> G1 --> M2 --> G2 --> M3 --> SHIP
```

| Phase | Timeline | Core Deliverables | Exit Criteria (Pass/Fail) |
| --- | --- | --- | --- |
| **Phase 1: Core Toy** | Months 1–2 | 120Hz rope/spring solver, momentum-to-Instability formula, 60ms hit-stop, dynamic `75°–105°` FOV camera, 60-second greybox Gauntlet Time Trial | First-time testers complete a 65+ mph barrier smash in Gauntlet within 30 seconds without verbal coaching |
| **Phase 2: Combat & Art** | Months 3–4 | Valkyrie/Strider/Anvil Tripo+Blender hulls with 50%/100%/150%+ part shearing, EMP/Parry/Air-Brake counterplay, Molten/Rail/Coolant thermal loop, Orbital Scrapyard, Turbine Towers, King of the Reactor, Smart AI | 4-bot matches maintain locked 60–120 FPS on mid-tier hardware; spectators identify Instability tier at a glance without UI |
| **Phase 3: Pitch-Ready Demo** | Months 5–6 | 2v2 Core Dunk ruleset & plasma battery physics, full ElevenLabs metallic SFX and announcer voice pack, local + Steam Remote Play Together, early 2v2 online prediction tests, kiosk reset & booth build | 4-hour continuous booth soak test with zero crashes; all 10 viral clip scenarios captured at 1080p/60fps |

---

## Viral Clip Capture Checklist

Short-form clips on TikTok, YouTube Shorts, X, and Steam store capsules are Scrap-Velo's primary organic acquisition loop. Every clip below is engineered to last **6 to 10 seconds**, open mid-motion with immediate silhouette clarity against `#3A414C` Industrial Steel backdrops, peak with a tactile **60ms** or **80ms** freeze-frame and ElevenLabs metallic clang + sub-bass drop, and remain 100% readable on muted vertical mobile feeds.

**Global Capture Standards:** Record at 1080p or 1440p at locked 60 FPS (simulation locked at 120Hz), disable debug telemetry overlays, keep the minimal diegetic HUD active (corner Instability % + threat chevrons), and record clean split audio stems (SFX/Announcer separate from music) so editors can cut tight 9:16 and 16:9 exports.

- [ ] **Clip 01 — 90 MPH Forge-Vent Slingshot Ring-Out (8s):** *Arena:* Magnetic Turbine Towers. *Bots:* Strider (`#1B6EF3`) vs Anvil (`#242830` at 140% Instability). *Camera:* Player third-person follow scaling from `85°` to `105°` FOV. *Action:* Strider grazes a Molten Forge Vent (`#FF5A1F`, heat climbs to 80% Amber `#FFB000`), latches a high rotor pillar, whips past 90+ mph (40.2+ m/s), and delivers an 80+ mph mace dive with 60ms hit-stop blasting Anvil out of the tower. *Audio:* `"EIGHTY MILES PER HOUR"` + heavy sub-drop.
- [ ] **Clip 02 — 80ms Mace-to-Mace Clash into Parry Reversal (7s):** *Arena:* Orbital Scrapyard center barge. *Bots:* Valkyrie (`#FF5A1F`) vs Strider (`#1B6EF3`). *Camera:* Soft R3 target-lock keeping both silhouettes centered. *Action:* Both bots dive into a head-on Mace-to-Mace Clash (80ms spark-shower freeze frame), recoil, and Valkyrie immediately triggers a sub-0.3s Magnetic Pulse Parry on Strider's follow-up swing to bounce Strider off the edge. *Audio:* Resonant magnetic chime + crowd-pleasing metallic ring.
- [ ] **Clip 03 — 150% Instability Perimeter Barrier Shatter (6s):** *Arena:* Orbital Scrapyard outer rim. *Bots:* Anvil (`#242830`) vs Valkyrie (`#FF5A1F` at 155% Instability, emitting continuous warning arcs and smoke). *Camera:* Low-angle spectator chase cam right behind the destructible hazard-striped guardrail. *Action:* Anvil lands a 70+ mph heavy mace sweep; Valkyrie blasts straight through the 65 mph (29.1 m/s) barrier, exploding it into spinning physics debris over the abyss. *Audio:* `"INSTABILITY CRITICAL"` + steel shatter.
- [ ] **Clip 04 — Mid-Air Core Dunk Alley-Oop (9s):** *Arena:* Magnetic Turbine Towers (Core Dunk 2v2). *Bots:* Valkyrie + Strider vs Anvil + Strider. *Camera:* High wide broadcast angle tracking the glowing plasma battery, then cutting to scorer POV. *Action:* Strider bats the plasma battery high off a Magnetic Grind Rail; Valkyrie grapples the ceiling beam, intercepts mid-air at 85 mph, and dunks it past Anvil into the enemy goal. *Audio:* `"CORE DUNK"` announcer hit + goal shockwave.
- [ ] **Clip 05 — Orbital Rival-Latch Wrecking-Ball Whip (8s):** *Arena:* Orbital Scrapyard crane boom. *Bots:* Strider vs two Scrapper AI bots in King of the Reactor. *Camera:* Dynamic third-person follow rotating smoothly with orbit vector. *Action:* Strider latches directly onto Bot A's chassis, reels LT to accelerate into a tight 360-degree orbital whip, and smashes Bot A's spinning hull directly into Bot B inside the anti-gravity zone for a double knockout. *Audio:* `"KNOCKOUT MULTIPLIER X3"`.
- [ ] **Clip 06 — EMP Cable-Snap Counter Over the Abyss (7s):** *Arena:* Orbital Scrapyard void edge. *Bots:* Valkyrie (defender at 110% core-exposed) vs Strider (attacker). *Camera:* Defender POV showing the incoming Cobalt Blue tether lock. *Action:* Strider tries to drag Valkyrie off the barge; Valkyrie taps LB at the apex to fire an EMP Cable-Snap, severing the tether and locking Strider's winch for 1.5s so Strider plunges past the ledge while Valkyrie grapples back to safety. *Audio:* Electric arc zap + snapping cable twang.
- [ ] **Clip 07 — Coolant Waterfall Thermal Reset into Dive Ambush (8s):** *Arena:* Magnetic Turbine Towers central shaft. *Bots:* Valkyrie (at 92% Heat, flickering `#FF2A2A` Red thrusters) vs Anvil below. *Camera:* Tight over-the-shoulder vertical dive cam. *Action:* Valkyrie screams down the central shaft on the brink of stalling, slices through the Cyan (`#00E5FF`) Coolant Waterfall—instantly venting heat to 0% with a pressurized steam burst—and immediately spends fresh jump-jet burst to slam Anvil off the lower ring. *Audio:* Steam hiss + heavy clang.
- [ ] **Clip 08 — Overheat Stall Punish at 100% Heat (6s):** *Arena:* Orbital Scrapyard. *Bots:* Strider vs over-aggressive Ace AI Valkyrie. *Camera:* Clean side-profile spectator cam highlighting thruster exhaust color shifts. *Action:* Valkyrie spams jump-jets through Amber (`#FFB000`) into Red (`#FF2A2A`), triggers a 2.0s Overheat Stall with sputtering alarm beeps, and hangs helplessly mid-air while Strider lines up a crisp 80+ mph baseball-bat mace home run. *Audio:* `"OVERHEAT STALL"` + robotic sputter + home-run clang.
- [ ] **Clip 09 — Air-Brake Dodge Sidestep & Rim Recovery (7s):** *Arena:* Orbital Scrapyard outer crane. *Bots:* Strider (defender) vs Anvil (incoming 85 mph diver). *Camera:* Defender POV with `#FF5A1F` off-screen threat chevron flashing at the right screen edge (60+ mph trigger). *Action:* Seeing the chevron, Strider spends 25% Heat on a B/Circle Air-Brake Dodge, laterally sidestepping Anvil's dive so Anvil sails straight past the rim into a self-ring-out. *Audio:* Retro-thruster burst + Doppler whoosh.
- [ ] **Clip 10 — 60-Second Gauntlet Time Trial S-Rank Finish (10s):** *Arena:* Gauntlet Time Trial course. *Bots:* Valkyrie (`#FF5A1F`) racing a translucent Cyan (`#00E5FF`) developer ghost. *Camera:* Player POV with speed readout and split timer enabled. *Action:* Final 10 seconds of a chained rail-grind (90+ mph), coolant dip, double-pillar slingshot, and barrier-shattering mace strike through the finish gate, beating the ghost by 0.24 seconds. *Audio:* Rising turbine whine + finish horn.

---

## 30-Second Judge Onboarding Flow & Booth Runbook

Conference judges, investors, and show-floor attendees rarely spare more than three minutes at an indie booth—and they form their core impression in the first **30 seconds**. Scrap-Velo's onboarding flow skips menus, lore screens, and multi-page tutorials completely. Every judge starts directly inside a live, pre-loaded **Gauntlet Time Trial** warm-up with **Strider (Balanced)** and transitions seamlessly into real combat on second 25.

### Second-by-Second Booth Runbook (0–30s)

| Window | Judge Action | Facilitator Coaching Cue (Max 1 Sentence) | Target Sensory Payoff |
| --- | --- | --- | --- |
| **0–5s** | Picks up pre-connected controller; pulls **RT** toward glowing Cobalt Blue (`#1B6EF3`) magnetic grapple pylon right ahead | "Hold Right Trigger to grapple that blue crane ahead, and let go to sling yourself forward." | Crisp pneumatic harpoon clamp audio, taut cable physics, instant forward swing momentum |
| **5–15s** | Releases **RT** at peak arc to launch onto a spiraling **Magnetic Grind Rail** (`90+ mph`), then taps **LT** mid-second-swing to tighten orbit | "Hold Left Trigger while swinging to reel in faster—ride that glowing rail for ninety miles per hour." | Dynamic FOV widens (`75°` to `105°`), thruster glow warms Cyan to Amber, turbine hum spikes |
| **15–25s** | Rockets straight at a stationary target dummy behind a hazard-striped barrier and presses **RB** to swing the kinetic mace | "Hit Right Bumper at full speed to smash straight through that barrier." | **80+ mph** impact triggers **60ms hit-stop**, **65 mph** barrier shatters into physics debris, bass sub-drop hits |
| **25–30s** | Crosses the warm-up gate and immediately drops into **King of the Reactor** vs Scrapper AI (or 2P local couch duel if a second judge is present) | "Now you know the whole game—knock them out of the arena, or tap Left Bumper if they latch onto you." | Live competitive chaos starts before the judge ever sees a settings menu |

**Facilitator Protocol:** Stand slightly behind and to the side of the monitor rather than blocking the screen. Never grab the controller back to demonstrate once it is in the judge's hands unless they explicitly ask. If a judge falls into the void during the first 15 seconds, let the instant 0.8-second Gauntlet checkpoint respawn catch them naturally—or tap the dedicated **F10** reset key on the booth keyboard so flow never stalls.

### Booth Hardware, Controls Card & Failsafe Checklist

A polished pitch demo fails if a single Bluetooth dongle drops or conference Wi-Fi stalls. Run this checklist 45 minutes before doors open and verify every item before the first judge arrives.

- [ ] **100% Offline Booth Mode:** Launch the build with `--offline-booth` enabled so Steam login checks, telemetry pings, and online matchmaking menus are bypassed; zero conference Wi-Fi dependency at any point.
- [ ] **Instant Hotkey Failsafes (Facilitator Keyboard):** Bind **F9** (instant rematch reset in current arena), **F10** (instant snap back to 0-second Strider Gauntlet start for the next judge), **F11** (toggle attract-mode AI vs AI highlight camera when the booth is empty), and **F12** (toggle 1P vs Scrapper AI or 2P Couch Split/Shared screen).
- [ ] **Locked 60–120 FPS Hardware Profile:** Run on a dedicated desktop or gaming laptop plugged directly into AC power with High Performance mode forced, V-Sync tuned to a 120Hz 1080p/1440p low-latency monitor, and background OS updates/notifications paused.
- [ ] **Wired Controllers First (Zero Bluetooth Drift):** Connect 2 primary wired Xbox/DualSense controllers (plus 2 tested spares in the booth crate with extra braided USB-C cables) so pairing hiccups and dead batteries cannot interrupt a judge run.
- [ ] **Laminated Dual-Sided Control Card:** Place a tented Matte Charcoal (`#242830`) and Stark White (`#F2F4F8`) reference card directly beneath the monitor showing the 5 core inputs (**RT** Grapple/Slingshot, **LT** Reel, **RB** Mace, **LB** EMP/Parry, **B/Circle** Air-Brake) on Side A and Mouse/Keyboard parity on Side B.
- [ ] **Steam Remote Play Together Backup:** Keep a second pre-configured laptop on a local Ethernet switch or personal hotspot purely as an optional remote-judge test rig, never replacing the primary offline couch rig.
- [ ] **Local Instant Replay Capture:** Run a lightweight hardware-encoded 30-second OBS Replay Buffer saving directly to a dedicated SSD folder whenever a judge lands an unexpected 90 mph highlight clip (with verbal permission before posting).
- [ ] **Offline Interactive Pitch Deck Ready:** Keep `Assets/Pitch/scrap_velo_pitch_deck.html` pinned in a clean full-screen browser window on the pitch tablet/laptop with zero external CDN dependencies so investor decks launch instantaneously on airplanes, hotel lobbies, or dead convention halls.

---

## Related Vault Notes

[[Overview|Scrap-Velo Overview]] · [[Work split|Scrap-Velo Work Split]] · [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]] · [[Scrap-Velo Bot Art Pipeline — Zero-Rig Blender Chassis, Palettes, and Modular Damage Spec|Section 3.1: 3D Bot Pipeline]] · [[Scrap-Velo Arena Design — Orbital Scrapyard, Magnetic Turbine Towers, and Gauntlet Layouts|Section 3.2: Arena Design]] · [[Scrap-Velo Game Feel Spec — VFX Particles, Diegetic HUD, and Layered Audio Design|Section 3.3: VFX, HUD & Audio]] · [[INDEX|Vault Index]] · [[Obsidian Style Guide — Vault Formatting, Tagging, and Folder Rules|Obsidian Style Guide]]

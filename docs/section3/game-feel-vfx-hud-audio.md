---
title: "Scrap-Velo Game Feel Spec — VFX Particles, Diegetic HUD, and Layered Audio Design"
description: "Authoritative Section 3.3 game feel, VFX particle, diegetic HUD, and layered audio specification for Scrap-Velo (Titan Swing), paired with vfx_hud_audio_spec.json for Claude Sections 1 and 2."
aliases:
  - "Scrap-Velo Game Feel Spec"
  - "Section 3.3 Game Feel Spec"
  - "Scrap-Velo VFX HUD Audio Spec"
tags:
  - lm-trainable
  - scrap-velo
  - titan-swing
  - game-dev
  - gemini
  - section-3
  - game-feel
  - vfx
  - particles
  - diegetic-hud
  - game-ui-ux
  - sound-design
  - audio-mixing
  - elevenlabs
  - accessibility
  - vertical-slice
---

# Scrap-Velo Game Feel Spec — VFX Particles, Diegetic HUD, and Layered Audio Design

This specification defines the complete **Section 3.3** audiovisual polish layer for **Scrap-Velo (Titan Swing)**, translating the core design pillars from [[Overview|Scrap-Velo Overview]] and [[Work split|Scrap-Velo Work Split]] into engine-neutral formulas, exact hex values, and machine-readable tuning tables. All numeric constants documented below are mirrored verbatim in `Assets/Data/vfx_hud_audio_spec.json` so Claude's Section 1 (physics, combat, camera, counterplay) and Section 2 (game modes, AI sparring bots, networking) systems can load every threshold directly at boot without hard-coding magic numbers.

Game feel in Scrap-Velo sits strictly on top of the 120Hz fixed-timestep physics simulation and never alters body positions, tether constraints, or knockback math. Hit-stop manipulates presentation time scale on a real-time timer, camera shake writes only to a visual camera offset and roll pivot, particle emitters inherit gameplay launch vectors as read-only inputs, and HUD widgets react to discrete gameplay events rather than polling internal chassis state every frame.

---

## 1. Canonical Visual Palette, Speed Thresholds, and Combat Constants

Maintaining 100% silhouette readability at 100 mph across desktop monitors, ultrawide displays, and conference booth TVs depends on strict discipline across every VFX emitter, thruster cone, and HUD glyph. Saturated accent hues are reserved exclusively for active combat telemetry, thermal state, and archetype identification, while arena geometry stays anchored in desaturated industrial steel and matte charcoal.

| Token | Hex Code | Functional Assignment |
| --- | --- | --- |
| **Safety Orange** | `#FF5A1F` | Valkyrie archetype accent, hazard stripes, Stage 2 (100–149%) Instability, Molten Forge embers, Parry cooldown arc |
| **Cobalt Blue** | `#1B6EF3` | Strider primary hull, magnetic grapple snap brackets, Magnetic Pulse Parry hex wave |
| **Stark White** | `#F2F4F8` | High-contrast hull plates, UI primary text, Stage 0 (0–49%) Instability, impact flash cores, coolant steam |
| **Matte Charcoal** | `#242830` | Anvil hull, exposed inner frame struts, Overheat Stall dimmed nozzle, Stage 3 critical smoke trails |
| **Industrial Steel Backdrop** | `#3A414C` | Desaturated arena surfaces, destructible barrier shards |
| **Thruster Cyan** | `#00E5FF` | Thruster exhaust (0–59% Heat), EMP Cable-Snap outer arc, magnetic reticle lock center, coolant sheen |
| **Thruster Amber** | `#FFB000` | Thruster exhaust (60–84% Heat), Stage 1 (50–99%) Instability, directional spark mid-band, high tether tension |
| **Thruster Red** | `#FF2A2A` | Thruster exhaust (85–100% Heat), Stage 3 (150%+ Instability) warning arcs, imminent ring-out pulse |
| **HUD Contrast Outline** | `#12151A` | Mandatory 2.5 px dark outline behind all HUD numerals, reticles, and edge chevrons for 4.5:1 contrast |

Every feedback system keys off the shared simulation constants: **120Hz physics tick**, **60–120 FPS** render target, **60 ms** heavy hit-stop (**80 ms** Mace-to-Mace Clash, **40 ms** Destructible Barrier shatter), **60 mph (26.8 m/s)** off-screen threat chevron trigger, **65 mph (29.1 m/s)** destructible barrier break threshold, **80+ mph (35.8+ m/s)** heavy kinetic mace threshold, **90+ mph (40.2+ m/s)** Molten Forge and Magnetic Rail boost band, **2.0 s** Overheat Stall, **1.5 s** EMP winch stun, **4.0 s** missed Magnetic Pulse Parry cooldown, and **25% Heat** Air-Brake Dodge cost.

---

## 2. Hit-Stop Freeze Frames and Trauma Camera Shake

Impact weight in Scrap-Velo comes from synchronizing freeze frames, directional camera punch, particle burst density, and sub-bass transient layering through a single event-driven feedback dispatcher. Keeping every channel tied to the same impact velocity guarantees that a stationary nudge under 15 mph feels light and disposable while an 80+ mph slingshot strike stops the room.

### 2.1 Velocity-Scaled Hit-Stop Architecture

Hit-stop slows simulation time scale to `0.02` (or `0.01` on a Mace-to-Mace Clash) and restores `time_scale = 1.0` after an **unscaled real-time** duration. Relying on scaled timers causes permanent freezes whenever time scale approaches zero, so Godot 4.7 must call `get_tree().create_timer(duration_s, true, false, true)` (`ignore_time_scale = true`) and Unity 6.3 LTS must yield `WaitForSecondsRealtime(duration_s)`. Every hit-stop request increments a monotonic `_hit_stop_token` integer; when a timer completes, it restores `time_scale = 1.0` only if its captured token still matches the latest token, preventing an earlier overlapping hit from prematurely unfreezing a subsequent clash.

Lower-priority impacts arriving during an active freeze are skipped so multi-body pileups never lock the game, while a strictly higher-priority event (such as an 80 ms Mace-to-Mace Clash overriding a 35 ms strike) cleanly claims the monotonic token. Player inputs remain buffered throughout the freeze so Air-Brake Dodges, parries, and grapple releases execute on the first unfrozen physics tick. Audio playback speed is never slowed during these sub-80 ms freezes so metallic clang transients stay razor sharp.

| Impact Band / Special Event | Speed Range (mph / m/s) | Hit-Stop Duration | Priority | Interpolation / Notes |
| --- | --- | --- | --- | --- |
| **Stationary Nudge** | Below 15 mph (below 6.7 m/s) | 0 ms | 0 | No freeze; light tap audio and minimal sparks only |
| **Glancing Transition** | 15–19.9 mph (6.7–8.9 m/s) | 10–19 ms | 1 | Linear ramp bridging nudge to active combat hits |
| **Light-to-Medium Strike** | 20–45 mph (8.9–20.1 m/s) | 20–35 ms | 2 | Standard mid-skirmish mace swing impact |
| **High-Momentum Ramp** | 45–59.9 mph (20.1–26.8 m/s) | 36–44 ms | 2 | Linear ramp approaching high-speed orbital dive |
| **Hard Strike** | 60–79.9 mph (26.8–35.8 m/s) | 45–55 ms | 3 | Fast grapple-swing strike with heavy clang layer |
| **Heavy Kinetic Mace** | 80+ mph (35.8+ m/s) | 60 ms | 4 | Clamped canonical heavy freeze + radial shockwave + sub-bass drop |
| **Barrier Shatter** | Above 65 mph (above 29.1 m/s) | 40 ms | 3 | Triggers when a launched bot smashes through a perimeter guardrail |
| **EMP Cable-Snap** | Event override | 25 ms | 2 | Crisp micro-freeze on LB Tap tether sever and 1.5 s winch stun |
| **Magnetic Pulse Parry** | Event override | 50 ms | 4 | Timed LB Hold under 0.3 s deflection before 50% self-recoil launch |
| **Ring-Out Knockout** | Event override | 70 ms | 5 | Dramatic abyss boundary KO freeze paired with stadium KO boom |
| **Mace-to-Mace Clash** | Event override | 80 ms | 5 | Highest-priority mutual weapon lock freeze at `0.01` time scale |

Chassis archetypes apply a lightweight duration multiplier to standard mace strikes (`Valkyrie 0.9x`, `Strider 1.0x`, `Anvil 1.1x` capped at `68 ms`) while preserving the canonical `80 ms` cap on Mace-to-Mace Clashes.

### 2.2 Trauma-Based Camera Shake with Directional Strike Punch

Camera shake uses Squirrel Eiserloh's decaying trauma model squared (`shake = trauma^2 * user_strength`) combined with a short directional kick biased along the incoming **strike normal** transformed into camera space. Squaring trauma keeps routine grapple latches subtle while giving 80+ mph strikes and Core Dunk goals explosive authority. Trauma accumulates additively (`trauma = clamp(trauma + delta_trauma, 0.0, 1.0)`) and decays linearly at `1.5 / s` using **unscaled real-time delta** so the camera never freezes off-center during a 60 ms hit-stop.

Instead of per-frame random jitter that looks like noisy static at 120 FPS, translational and roll offsets are driven by summed sine waves at incommensurate angular rates (`30.0 rad/s` base multiplied by `1.7` on X, `2.3` on Y, `1.3` on Z, and `1.1` on roll) within maximum visual envelopes of `(0.34 m, 0.24 m, 0.14 m)` and `4.2°` (`0.0733 rad`) roll. The directional punch adds up to `0.45 m` along the camera-space strike normal (`bias_weight = 0.65`) with an `18 ms` ease-in attack and `140 ms` cubic ease-out recovery. When trauma reaches `0.0`, all offsets and roll snap cleanly back to zero. Shake writes strictly to the camera's local visual offset pivot (Godot `Camera3D` child pivot or Unity Cinemachine 3 `CinemachineImpulseListener` / `CinemachineBasicMultiChannelPerlin` offset) and never touches the physics body transform.

| Gameplay Event | Added Trauma | Directional Kick Scale | Feedback Tier |
| --- | --- | --- | --- |
| **Grapple Latch** | 0.14 | 0.20 | Small |
| **Air-Brake Dodge** | 0.18 | 0.35 | Small |
| **Mace Light Tap (under 20 mph)** | 0.20 | 0.30 | Small |
| **EMP Cable-Snap** | 0.28 | 0.40 | Medium |
| **Overheat Stall** | 0.32 | 0.15 | Medium |
| **Mace Medium Hit (20–79 mph)** | 0.45 | 0.60 | Medium |
| **Magnetic Pulse Parry Deflect** | 0.52 | 0.75 | Medium-Large |
| **Destructible Barrier Shatter** | 0.62 | 0.80 | Large |
| **Heavy Kinetic Mace (80+ mph)** | 0.78 | 1.00 | Large |
| **Ring-Out KO** | 0.82 | 0.50 | Large |
| **Mace-to-Mace Clash** | 0.88 | 0.85 | Large |
| **Core Dunk Goal** | 0.90 | 0.60 | Large |

---

## 3. VFX Particle Emitters and Modular Instability Damage

To hold a locked 60–120 FPS on ordinary demo laptops while delivering booth-stopping spectacle, Scrap-Velo enforces a global GPU particle budget of **1,800 active particles**, a hard cap of **48 active rigid-body debris chunks** with a **2.4 s** lifetime ceiling, and distance culling beyond **160 m**. Every emitter uses flat-shaded or velocity-stretched industrial billboards aligned to the canonical matte palette so particles never turn the arena into unreadable bloom soup.

### 3.1 Combat, Traversal, and Hazard Particle Matrix

Directional spark bursts on every mace strike explicitly inherit **75%** (`launch_vector_inheritance = 0.75`) of the struck bot's post-impact launch vector within a `24°` half-angle cone. This immediately telegraphs the victim's trajectory to both players and spectators during the 60 ms hit-stop window. Spark count scales smoothly with impact speed using the formula `round(lerp(8, 56, clamp((speed_mph - 15) / 65, 0, 1))) + (speed_mph >= 80 ? 12 : 0)`, yielding `8` sparks at 15 mph, `30` sparks at 45 mph, and `68` sparks at 80+ mph (hard-capped at `72`).

| Emitter ID | Trigger Event | Count / Rate | Initial Speed & Lifetime | Emissive / Base Colors | Trajectory & Physics Behavior |
| --- | --- | --- | --- | --- | --- |
| `vfx_directional_spark_burst` | `on_mace_impact` | 8–72 speed-scaled | 12–34 m/s · 0.18–0.48 s | `#F2F4F8` core, `#FFB000` mid, `#FF5A1F` tail | Inherits 75% of struck bot launch vector; 24° cone; velocity-stretched ribbons |
| `vfx_heavy_impact_shockwave_ring` | `on_mace_impact_80mph_plus` | 1 torus + quad ring | Radius 0.45–9.0 m · 0.26–0.30 s | `#F2F4F8` inner, `#FF5A1F` outer rim | Aligned to strike normal; quartic ease-out expansion with 0.04 screen refraction |
| `vfx_mace_clash_spark_fountain` | `on_mace_clash` | 64 sparks | 14–30 m/s · 0.22–0.52 s | `#F2F4F8`, `#00E5FF`, `#FFB000` | Bi-directional planar disc at weapon midpoint during 80 ms clash |
| `vfx_grapple_latch_magnetic_flash` | `on_grapple_latch` | 14 sparks + ring | 5–12 m/s · 0.12–0.22 s | `#1B6EF3` ring, `#F2F4F8` spark, `#00E5FF` accent | Surface-normal magnetic snap flash expanding from 0.15 m to 1.4 m |
| `vfx_emp_cable_snap_arc` | `on_emp_cable_snap` | 16-seg bolt + 26 sparks | 7–16 m/s · 0.24–0.38 s | `#00E5FF` outer, `#F2F4F8` core, `#1B6EF3` tint | Jagged spline along severed cable plus 1.5 s residual winch stun crackle |
| `vfx_magnetic_pulse_parry_wave` | `on_magnetic_parry_deflect` | Hex wave + 22 sparks | Radius 0.5–4.2 m · 0.22–0.28 s | `#1B6EF3` hex grid, `#00E5FF` edge, `#F2F4F8` flash | Expanding hexagonal hemisphere facing incoming strike normal |
| `vfx_air_brake_retro_burst` | `on_air_brake_dodge` | 18 plume puffs | 10–20 m/s · 0.14–0.26 s | `#F2F4F8` core, `#FFB000` edge | Fires from lateral retro-nozzles opposite the dodge impulse vector |
| `vfx_molten_forge_ember_trail` | `on_forge_vent_or_rail_boost` | 24/s base · 64/s at 90+ mph | 3–9 m/s · 0.35–0.85 s | `#FFB000` hot, `#FF5A1F` core, `#242830` ash | Trailing thruster wake with gentle upward thermal buoyancy (`+3.2 m/s^2`) |
| `vfx_coolant_waterfall_steam_plume` | `on_coolant_waterfall_contact` | 32 burst + 28/s loop | 3.5–11 m/s · 0.55–1.20 s | `#F2F4F8` primary, `#00E5FF` coolant tint | Billowy updraft plume (`0.45 m` to `2.1 m`) signaling instant reset to 0% Heat |
| `vfx_destructible_barrier_shatter` | `on_barrier_shatter` (65+ mph) | 12–20 shards + 36 sparks + 10 dust | 14–32 m/s · 1.5–2.4 s | `#3A414C` steel, `#FF5A1F` hazard, `#242830` core | Rigid-body shards inherit 85% of bot launch momentum in a 34° cone |

### 3.2 Modular Chassis Instability Damage VFX

Rather than hiding damage behind cluttered overhead health bars, each bot's physical silhouette escalates through four visual tiers tied directly to **Chassis Instability %**. At **0–49% (Stage 0)**, matte armor plates stay cleanly locked to the chassis with zero damage emitters. Crossing **50–99% (Stage 1)** triggers `vfx_armor_shear_stage_1_pauldron`, shearing 2–4 detachable pauldron rigid-body chunks off the bot at 8–18 m/s with tumbling angular velocity (`180–540 deg/s`) and 18 amber sparks to expose the `#242830` inner frame struts. Crossing **100–149% (Stage 2)** activates `vfx_armor_damage_stage_2_core_sparks`, unmasking the `#FF5A1F` emissive reactor core and firing intermittent electrical bursts of 6–12 sparks every `0.45–0.90 s`. Reaching **150%+ (Stage 3)** engages `vfx_armor_damage_stage_3_critical_arcs_smoke`, streaming continuous `#242830` matte smoke ribbons (`22/s`) and `#FF2A2A` / `#F2F4F8` electrical warning arcs (`3.0/s`, WCAG-safe flash cadence) so every player in the arena immediately recognizes a one-hit ring-out target.

---

## 4. Diegetic HUD and 100 MPH Readability Contract

Scrap-Velo's HUD targets a **1920x1080** reference resolution with an **expand** scaling policy (Godot `canvas_items` + `expand`; Unity `CanvasScaler` Scale With Screen Size at `Match = 0.5`), anchoring corner widgets outward so ultrawide 21:9 monitors gain peripheral visibility without stretching reticles or clipping indicators. Every critical HUD widget sits inside a **5% title-safe margin** (`96 px` horizontal, `54 px` vertical at 1080p) unioned with the operating system display safe area, recomputed exclusively on viewport resize or orientation change. All HUD widgets are strictly **event-driven**: they subscribe to gameplay signals (`heat_changed`, `instability_changed`, `grapple_state_changed`, `parry_cooldown_started`, `threat_vector_updated`), receive one initial push on connection, and never poll character scripts per frame.

### 4.1 Diegetic Thruster Heat Ramp and Overheat Stall

Thermal management is communicated directly on the bot's back-mounted thruster exhaust cones and echoed by a minimal corner thermal bar. Between **0–59% Heat**, exhaust burns clean **Thruster Cyan** (`#00E5FF`) with a steady, smooth cone silhouette. Between **60–84% Heat**, exhaust shifts to **Thruster Amber** (`#FFB000`), elongating by 20% and adding segmented heat rings as a secondary shape cue. Between **85–100% Heat**, exhaust spikes to **Thruster Red** (`#FF2A2A`) with open vent flaps and a sharp **12 Hz** nozzle flicker confined strictly to the small diegetic exhaust geometry (occupying well under 1.5% of screen area); whenever the **Reduce Flashing** accessibility toggle is enabled, that flicker smoothly clamps to a `2.0 Hz` pulse. Hitting **100% Heat** triggers the **2.0 s Overheat Stall**, dropping nozzle emissive intensity to `0.15` (`#242830`), venting `#F2F4F8` steam, displaying a crossed-flame lock glyph, and linearly draining the corner heat bar over 2.0 seconds. Consuming **25% Heat** for an **Air-Brake Dodge** flashes the consumed segment briefly in `#F2F4F8` before settling to the new heat band.

### 4.2 Instability % Corner Readout

Each player's **Chassis Instability %** is anchored inside the bottom-left safe area in single-player or distributed across the four safe corners for 2–4 player local couch multiplayer. Primary numerals render at **68 px** bold condensed tabular digits at 1080p (`36 px` `%` symbol, `26 px` archetype/status label, meeting Xbox Accessibility Guideline 101 TV readability minimums) with a mandatory `2.5 px` `#12151A` outline. Whenever Instability increases, the readout executes an unscaled-time spring-punch scale tween (`TRANS_BACK / EASE_OUT`, `0.22 s`) peaking at `1.24x` on light hits and `1.46x` on 80+ mph heavy strikes, killing any active tween on retrigger and snapping cleanly back to `1.0x` at rest.

| Instability Band | Primary Text Color | Pulse Cadence | Colorblind-Safe Secondary Shape Badge |
| --- | --- | --- | --- |
| **0–49% (Intact)** | `#F2F4F8` (Stark White) | Steady (0 Hz) | Solid hexagonal hull badge |
| **50–99% (Pauldrons Sheared)** | `#FFB000` (Thruster Amber) | Steady (0 Hz) | Cracked outer chevron badge |
| **100–149% (Core Exposed)** | `#FF5A1F` (Safety Orange) | Gentle 1.2 Hz breathe | Exposed triangle reactor warning badge |
| **150%+ (Imminent Ring-Out)** | `#FF2A2A` (Thruster Red) | 2.5 Hz urgency pulse (0 Hz when Reduce Flashing on) | Double-bordered critical hazard diamond |

### 4.3 Off-Screen Threat Chevrons (Above 60 MPH)

To make high-speed orbital dives counterable with a timed Magnetic Pulse Parry or Air-Brake Dodge, any rival bot outside the active camera frustum whose **closing velocity toward the player exceeds 60 mph (26.8 m/s)** spawns a directional edge chevron (up to 3 simultaneous chevrons prioritized by shortest time-to-impact). Each chevron projects the rival's world direction into screen space and clamps it onto an elliptical screen-edge safe band (`rx = 0.41 * viewport_width`, `ry = 0.39 * viewport_height`, strictly clamped within safe margins) with its tip rotated toward the incoming diver.

Urgency scales dynamically from **Time-to-Impact** (`tti = distance_m / closing_speed_mps`): distant dives (`1.5–3.0 s`) pulse at `1.0 Hz` (`0.90x` scale), fast dives (`0.75–1.49 s`) pulse at `2.0 Hz` (`1.12x` scale), and imminent strikes (under `0.75 s`) pulse at `3.0 Hz` (`1.35x` scale, staying within WCAG 2.3.1's 3-flash limit) while firing `sfx_offscreen_threat_ping`. Every chevron encodes rival archetype through both color and silhouette: **Valkyrie** uses `#FF5A1F` Safety Orange with a sleek double-needle chevron (`V`), **Strider** uses `#1B6EF3` Cobalt Blue with a standard single chevron (`S`), and **Anvil** uses a `#F2F4F8` / `#242830` wide blunt block chevron outlined in `#FFB000` (`A`).

### 4.4 Multi-State Aim Reticle and Defense Indicators

The viewport-center reticle remains lightweight so players never lose track of their bot's tether line during 3D orbital swings. All five states share a `2.0 px` `#12151A` outline for contrast over both bright Coolant Waterfalls and dark scrapyard hulls.

| Reticle State | Active Condition | Visual Geometry & Color Contract |
| --- | --- | --- |
| **No Lock** | Free camera aim; no grapple surface in snap cone | 4 open cardinal ticks, `14 px` radius, `#F2F4F8` at `55%` opacity |
| **Magnetic Snap Ready** | Metallic surface, turbine pillar, or rival chassis inside RT snap cone | Rotated `#1B6EF3` cobalt diamond brackets snap inward (`0.08 s` tween, `22 px` radius) around solid `#00E5FF` dot |
| **Grapple Active + Tension Ring** | RT held with active magnetic tether | `28 px` radial tension ring (`4 px` thick) shifting `#00E5FF` to `#FFB000` to `#FF5A1F` as LT reel/orbital tension peaks |
| **Target-Lock (R3 Soft Frame)** | R3 soft target-lock engaged on rival or Core Dunk plasma battery | World-projected `#F2F4F8` / `#00E5FF` corner brackets framing target while preserving independent manual grapple reticle |
| **Parry Cooldown & EMP Stun Arc** | Missed LB parry (`4.0 s` cooldown) or rival EMP stun (`1.5 s`) | Bottom `120°` semicircular arc (`36 px` radius) draining in `#FF5A1F` over `4.0 s` (flashes `#F2F4F8` on ready); `#00E5FF` crossed-bolt winch icon during `1.5 s` EMP stun |

### 4.5 Accessibility Minimums and Gamepad UX

Every HUD and menu screen enforces Xbox Accessibility Guidelines 101 and 102 plus WCAG 2.3.1 photosensitivity limits. Default body and label typography never drops below **26 px at 1080p** on TV/console (`18 px` minimum on PC), paired with a continuous **UI Scale Slider (`0.75x` to `2.0x`)** that expands containers cleanly without text overlap. Color is never the sole carrier of gameplay state—every thermal band, Instability stage, threat chevron, and reticle state pairs hue with distinct geometry, border weight, or iconography. Settings expose a continuous **Camera Shake Strength slider** (`100%` Full, `25%` Reduced, `0%` Off), a **Reduce Flashing toggle** (capping all luminance changes at or below 3 Hz, clamping emissive intensities per JSON `reduced_flash_emissive_cap`, and replacing full-frame impact flashes with flat border tints), and default-on **High-Contrast HUD Outlines** guaranteeing at least `4.5:1` text contrast. All menus operate on a **screen stack** that explicitly focuses one control on open, restores focus on pop, and traps gamepad focus inside modal overlays.

---

## 5. Layered Audio Architecture, Bus Routing, and ElevenLabs Catalog

Audio design for Scrap-Velo treats metallic combat feedback as a precision mixing graph targeting **-24 LUFS (±2 LU)** integrated loudness for desktop and console play (**-18 LUFS** portable) with a hard **-1.0 dBTP** true-peak ceiling enforced by a Master safety limiter. Every sound source routes into a named category bus—never straight to Master—so player settings sliders and dynamic ducking affect every voice predictably. Settings sliders map a normalized `0.0–1.0` control to decibels via a squared perceptual curve (`db = 20 * log10(max(slider^2, 0.0001))`, hard-muted at `0.0`) so volume changes feel even across the entire slider travel instead of bunching at the bottom fifth.

### 5.1 Audio Bus Graph and Slider-Safe Sidechain Ducking

To ensure dynamic ducking never overwrites a player's custom Music or Ambience slider value, sidechain attenuation acts on dedicated intermediate duck buses (`MusicDuck` and `SFX_AmbienceDuck`) positioned between the user-controlled buses and `Master`. When `VO_Announcer` fires a viral callout, `MusicDuck` attenuates by **-6.0 dB** with a **40 ms attack** and **250 ms release** (smooth enough to prevent audible pumping). Note for Godot 4.7 implementation: `AudioEffectCompressor.attack_us` caps at `2000 µs` (`2 ms`), so Godot builds should drive `MusicDuck` via an unscaled envelope tween for the exact 40 ms attack while Unity 6.3 LTS uses a Send-to-Duck-Volume group effect. When `SFX_Impacts` registers an **80+ mph heavy mace hit**, **Mace-to-Mace Clash**, or **Destructible Barrier shatter**, `SFX_AmbienceDuck` dips by **-8.0 dB** (`10 ms` attack, `60 ms` hold, `220 ms` release) to carve instant transient headroom for the metallic clang and sub-bass drop.

```mermaid
flowchart LR
    IMP["SFX_Impacts (0.0 dB)"] --> MASTER["Master Bus (0.0 dB · -1 dBTP Limiter)"]
    MOV["SFX_Movement (-2.0 dB · HPF 65Hz)"] --> MASTER
    AMB["SFX_Ambience (-6.0 dB · LPF 14kHz)"] --> AMBD["SFX_AmbienceDuck (0.0 dB)"]
    AMBD --> MASTER
    VO["VO_Announcer (-1.0 dB · Broadcast EQ)"] --> MASTER
    MUS["Music (-4.5 dB · Adaptive Stems)"] --> MUSD["MusicDuck (0.0 dB)"]
    MUSD --> MASTER
    VO -. "Sidechain: -6 dB (40ms atk / 250ms rel)" .-> MUSD
    IMP -. "80+ mph Trigger: -8 dB (10ms atk / 220ms rel)" .-> AMBD
```

### 5.2 Dynamic Velocity-Layer Mixing Formula (Mace Impacts)

Every kinetic mace collision dynamically blends three separate 48 kHz WAV stems—`sfx_mace_light_tap`, `sfx_mace_heavy_clang`, and `sfx_sub_bass_drop`—from impact velocity `speed_mph`. First, compute the normalized combat velocity `v = clamp((speed_mph - 15.0) / (80.0 - 15.0), 0.0, 1.0)` and the supersonic overdrive bonus `overdrive_db = clamp((speed_mph - 80.0) / 20.0, 0.0, 1.0) * 1.5`.

Each layer evaluates its linear gain envelope independently: `sfx_mace_light_tap` scales from `0.25` to `0.55` below 15 mph and crossfades from `0.95` down to `0.25` as `v` climbs from `0` to `1` so light taps stay crisp without muddying heavy hits; `sfx_mace_heavy_clang` enters above 20 mph via `smoothstep(0.08, 0.85, v)` reaching `0.0 dB` at 80 mph; and `sfx_sub_bass_drop` unlocks only above 55 mph via `pow(smoothstep(0.60, 1.0, v), 1.4)` to reserve clean 45 Hz low-end punch strictly for high-momentum launches. To eliminate repetitive "machine-gun" artifacts, each layer pulls from an avoid-repeat-last sample pool (2–4 takes) with **±4% pitch jitter** (`0.96x–1.04x`, roughly ±0.68 semitones) plus subtle mass pitch-drop (`-3%` on heavy clang and `-4%` on sub-bass at 80+ mph).

### 5.3 Complete SFX and Announcer VO Cue Catalog

All one-shot combat impacts and announcer callouts ship as **48 kHz uncompressed WAV** for zero decode latency during 60 ms hit-stop frames, while continuous thruster, winch, and environmental beds ship as trimmed **48 kHz OGG Vorbis seamless loops** (also carrying `bpm` / `bar_beats` metadata for bar-quantized adaptive music transitions). Prompts below align directly with [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]].

| Cue ID | Bus | Format & Pool | Base Gain / Jitter | Polyphony / Cooldown | ElevenLabs Generation Prompt |
| --- | --- | --- | --- | --- | --- |
| `sfx_mace_light_tap` | `SFX_Impacts` | 48kHz WAV · 4 takes | -2.0 dB · ±4% | 6 · 0.05 s | Short metallic wrench tap on hollow steel plate, crisp light clank, one-shot impact |
| `sfx_mace_heavy_clang` | `SFX_Impacts` | 48kHz WAV · 4 takes | 0.0 dB · ±4% | 4 · 0.08 s | Massive heavy steel wrecking ball slamming into hollow titanium armor, sharp metallic clang with resonant industrial ring, one-shot impact |
| `sfx_sub_bass_drop` | `SFX_Impacts` | 48kHz WAV · 2 takes | 0.0 dB · ±2% | 2 · 0.12 s | Deep cinematic sub-bass shockwave impact braam, clean 45Hz low-end punch with tight decay, one-shot impact |
| `sfx_mace_clash` | `SFX_Impacts` | 48kHz WAV · 3 takes | +0.5 dB · ±3% | 2 · 0.15 s | Two giant titanium maces colliding mid-air, blinding high-energy metallic anvil ring with electric spark burst and sub-bass shockwave, one-shot impact |
| `sfx_grapple_fire_latch` | `SFX_Movement` | 48kHz WAV · 3 takes | -2.5 dB · ±4% | 4 · 0.08 s | High-tension pneumatic harpoon launch with rapid metallic cable zip and sharp magnetic clamp lock, one-shot |
| `sfx_grapple_reel_loop` | `SFX_Movement` | 48kHz OGG · Loop | -7.0 dB · 0% | 4 · 0.0 s | Electric industrial winch motor winding steel cable under high tension, taut metallic hum, seamless loop |
| `sfx_emp_cable_snap` | `SFX_Impacts` | 48kHz WAV · 3 takes | -1.0 dB · ±4% | 3 · 0.12 s | Electric arc zap followed by snapping steel cable twang and brief magnetic power-down glitch, one-shot |
| `sfx_magnetic_parry_deflect` | `SFX_Impacts` | 48kHz WAV · 3 takes | 0.0 dB · ±3% | 2 · 0.15 s | Resonant sci-fi magnetic shield deflection chime with crisp metallic ring and repulsor pulse, one-shot |
| `sfx_parry_whiff_cooldown` | `SFX_Movement` | 48kHz WAV · 2 takes | -5.0 dB · ±3% | 2 · 0.30 s | Short magnetic coil discharge fizzle and low mechanical click-down, subtle power drain glitch, one-shot |
| `sfx_jump_jet_thruster_loop` | `SFX_Movement` | 48kHz OGG · Loop | -6.5 dB · 0% | 4 · 0.0 s | Compressed plasma thruster hiss with subtle turbine hum, clean sci-fi mech jet engine, seamless loop |
| `sfx_air_brake_dodge` | `SFX_Movement` | 48kHz WAV · 3 takes | -2.0 dB · ±4% | 4 · 0.10 s | Sharp lateral pressurized air-brake thruster burst, crisp pneumatic whoosh and retro-jet punch, one-shot |
| `sfx_molten_forge_boost_loop` | `SFX_Ambience` | 48kHz OGG · Loop | -5.5 dB · 0% | 2 · 0.0 s | Roaring industrial molten furnace exhaust vent with superheated air rush and glowing ember crackle, seamless loop |
| `sfx_magnetic_rail_grind_loop` | `SFX_Movement` | 48kHz OGG · Loop | -4.5 dB · 0% | 4 · 0.0 s | High-speed magnetic rail grind, energized steel-on-steel metallic screech with electromagnetic hum, seamless loop |
| `sfx_coolant_waterfall_loop` | `SFX_Ambience` | 48kHz OGG · Loop | -6.0 dB · 0% | 2 · 0.0 s | Rapid pressurized steam hiss and rushing liquid coolant splash in an orbital turbine shaft, seamless loop |
| `sfx_coolant_vent_burst` | `SFX_Movement` | 48kHz WAV · 2 takes | -2.5 dB · ±4% | 3 · 0.40 s | Instant hot metal flash-cooling steam quench hiss with crisp relief chime, one-shot |
| `sfx_overheat_stall_alarm` | `SFX_Movement` | 48kHz WAV · 2 takes | -1.5 dB · ±2% | 2 · 1.80 s | Mechanical engine sputter, high-pressure steam vent, and two-tone robotic warning beep, one-shot |
| `sfx_barrier_shatter` | `SFX_Impacts` | 48kHz WAV · 3 takes | 0.0 dB · ±4% | 2 · 0.20 s | Heavy industrial steel guardrail shattering into flying metal debris with resonant crunch and electric spark snap, one-shot impact |
| `sfx_armor_plate_shear` | `SFX_Impacts` | 48kHz WAV · 3 takes | -1.5 dB · ±4% | 3 · 0.25 s | Bolted steel armor plate ripping off a mech frame with sharp metallic shear snap and clattering debris, one-shot |
| `sfx_offscreen_threat_ping` | `SFX_Movement` | 48kHz WAV · 1 take | -5.0 dB · 0% | 1 · 0.65 s | Sharp high-tech radar proximity lock chirp, urgent double-pulse metallic sonar ping, one-shot |
| `sfx_ring_out_ko_boom` | `SFX_Impacts` | 48kHz WAV · 2 takes | 0.0 dB · ±2% | 2 · 0.50 s | Distant orbital plasma discharge explosion with stadium horn swell and deep bass drop, one-shot impact |
| `sfx_core_dunk_horn` | `SFX_Impacts` | 48kHz WAV · 1 take | 0.0 dB · 0% | 1 · 2.00 s | Industrial orbital arena goal horn blast combined with electric plasma battery detonation braam, one-shot |
| `vo_instability_critical` | `VO_Announcer` | 48kHz WAV · 2 takes | 0.0 dB · 0% | 1 · 6.0 s | Broadcast PA shout: `"INSTABILITY CRITICAL!"` |
| `vo_eighty_mph` | `VO_Announcer` | 48kHz WAV · 2 takes | 0.0 dB · 0% | 1 · 5.0 s | Stadium highlight shout: `"EIGHTY MILES PER HOUR!"` |
| `vo_core_dunk` | `VO_Announcer` | 48kHz WAV · 2 takes | +0.5 dB · 0% | 1 · 4.0 s | Explosive arena PA roar: `"CORE DUNK!"` |
| `vo_overheat_stall` | `VO_Announcer` | 48kHz WAV · 2 takes | -0.5 dB · 0% | 1 · 7.0 s | Crisp mechanical PA callout: `"OVERHEAT STALL!"` |
| `vo_knockout_multiplier_x3` | `VO_Announcer` | 48kHz WAV · 2 takes | +0.5 dB · 0% | 1 · 5.0 s | Hyped stadium PA shout: `"KNOCKOUT MULTIPLIER X3!"` |
| `vo_kinetic_clash` | `VO_Announcer` | 48kHz WAV · 2 takes | 0.0 dB · 0% | 1 · 6.0 s | Punchy broadcast PA callout: `"KINETIC CLASH!"` |
| `vo_barrier_breach` | `VO_Announcer` | 48kHz WAV · 2 takes | 0.0 dB · 0% | 1 · 8.0 s | Urgent scrapyard PA callout: `"BARRIER BREACHED!"` |
| `vo_gauntlet_go` | `VO_Announcer` | 48kHz WAV · 1 take | 0.0 dB · 0% | 1 · 3.0 s | Energetic countdown launch: `"THRUSTERS HOT — GO!"` |

Announcer playback enforces strict anti-spam governance: maximum **1 active VO voice** globally, a **2.2 s global minimum gap** between callouts, zero mid-word interruptions, and a **1.2 s staleness drop** on queued lines so late callouts never play after the highlight moment has passed.

---

## 6. Integration Contract for Claude Sections 1 & 2 and QA Verification

Claude's Section 1 combat/physics modules and Section 2 game-mode controllers should load `Assets/Data/vfx_hud_audio_spec.json` once into an immutable `GameFeelConfig` singleton at startup and emit clean event payloads into a unified `FeedbackRouter`. Every payload passes the world impact position, normalized strike normal, struck bot launch vector, impact speed in mph (or m/s converted via `0.44704`), and acting bot archetype ID. The router resolves the matching hit-stop duration, trauma delta, directional kick, VFX emitters, HUD spring-punch, and velocity-layered audio cues atomically in one call.

### Pre-Submission Verification Checklist

- **Overlapping Hit-Stop Recovery:** Fire two mace impacts 30 ms apart and assert `time_scale` returns to `1.0` strictly after the newer or higher-priority stop finishes, while buffered player dodge inputs execute on the next physics tick.
- **Zero-Drift Shake and Tween Rest:** Confirm camera shake decays to exact `(0, 0, 0)` offset and `0.0` roll within `1 / 1.5` seconds in unscaled time, and verify rapid Instability % hits leave the readout at exact `1.0` scale.
- **Multi-Aspect HUD Sweep:** Capture viewports at `1280x720`, `1920x1080`, `2560x1080` (ultrawide), and `1080x2340` to verify zero clipped corner Instability readouts, properly clamped elliptical threat chevrons, and intact gamepad focus on every menu screen.
- **Loudness and Ducking Audit:** Meter a representative 3-minute 4-player match with `ffmpeg -af ebur128=peak=true` to verify `-24 LUFS (±2 LU)` integrated loudness, true peak at or below `-1.0 dBTP`, clean `-6 dB` music ducking under announcer VO without pumping, and audible `-8 dB` ambience dip on 80+ mph mace launches.
- **Accessibility Pass:** Toggle `Reduce Flashing`, `Reduced Camera Shake (25%)`, and `UI Scale (200%)`, confirming zero large flashes above 3 Hz, readable secondary icons without color reliance, and zero text truncation.

---

## Related Vault Notes

[[Overview|Scrap-Velo Overview]] · [[Work split|Scrap-Velo Work Split]] · [[Asset Pipeline — ElevenLabs, Meshy, and Tripo 3D Guide|Asset Pipeline]] · [[Scrap-Velo Bot Art Pipeline — Zero-Rig Blender Chassis, Palettes, and Modular Damage Spec|Section 3.1 Bot Pipeline]] · [[Scrap-Velo Arena Design — Orbital Scrapyard, Magnetic Turbine Towers, and Gauntlet Layouts|Section 3.2 Arena Design]] · [[Scrap-Velo $100k Pitch Deck — 10-Slide Deck, Budget Visuals, and Booth Demo Plan|Section 3.4 Pitch Deck]] · [[Obsidian Style Guide — Vault Formatting, Tagging, and Folder Rules|Obsidian Style Guide]]

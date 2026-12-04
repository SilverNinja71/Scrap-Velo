# Section 3: 3D Art Pipeline, Arena Design, Audio/VFX & $100k Pitch

Owner: Antonio's Gemini. This covers work-split items **3.1 to 3.4** for Scrap-Velo (Titan Swing): the zero-rig Blender bot pipeline and modular damage meshes, physics-calibrated arena layouts and greybox GLBs, game-feel VFX/diegetic HUD/layered audio specs, and the $100k pitch deck and booth demo runbook.

## Deliverables Index

| Subsection | Spec Doc | Assets & Data |
|---|---|---|
| **3.1 Zero-Rig Blender Bot Pipeline & Modular Damage** | [docs/section3/bot-art-pipeline.md](section3/bot-art-pipeline.md) | `assets/models/valkyrie.glb` (3,572 tris), `strider.glb` (3,884 tris), `anvil.glb` (3,972 tris), `scrap_velo_bots.blend`, `bot_export_manifest.json`, `assets/scripts/generate_scrap_velo_bots.py` |
| **3.2 Arena Layouts & Environmental Design** | [docs/section3/arena-design.md](section3/arena-design.md) | `assets/data/arena_layouts.json`, `assets/models/orbital_scrapyard_greybox.glb`, `magnetic_turbine_towers_greybox.glb`, `gauntlet_time_trial_greybox.glb`, `assets/scripts/generate_scrap_velo_arenas.py` |
| **3.3 Game Feel VFX, Diegetic HUD & Sound Design** | [docs/section3/game-feel-vfx-hud-audio.md](section3/game-feel-vfx-hud-audio.md) | `assets/data/vfx_hud_audio_spec.json` (hit-stop curves, trauma shake, 13 VFX emitters, diegetic HUD & threat chevron specs, 8 audio buses, 29 ElevenLabs SFX/VO cues) |
| **3.4 $100k Pitch Deck & Booth Demo Prep** | [docs/section3/pitch-deck-booth-demo.md](section3/pitch-deck-booth-demo.md) | `docs/pitch/scrap_velo_pitch_deck.html` (100% offline 10-slide HTML presentation with inline SVG budget/timeline charts, arrow-key navigation, and `N` speaker notes toggle) |

## Regenerating 3D Assets Locally

All `.glb` models and the master `.blend` lineup are generated reproducibly with Blender 5.3+ headless scripts:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python assets/scripts/generate_scrap_velo_bots.py
/Applications/Blender.app/Contents/MacOS/Blender --background --python assets/scripts/generate_scrap_velo_arenas.py
```

## Integration Notes for Sections 1 & 2

- **Zero-rig bot swap (`src/render/botView.ts`):** Every bot GLB exports 22 canonical rigid-body nodes (0 skins) with feet at `Z = 0`, distinct matte high-contrast PBR materials (`Roughness 0.80`), emissive visors/cores, and 7 geometry-centered detachable armor plates (`Armor_Dmg50_*`, `Armor_Dmg100_*`, `Armor_Dmg150_*`) matching the 50% / 100% / 150%+ Instability thresholds.
- **Arena data (`src/sim/arena.ts`):** `assets/data/arena_layouts.json` supplies world-space coordinates for grapple anchors, grind rail splines, Molten Forge Vents, Coolant Waterfalls, 65 mph destructible barriers, spawns, Reactor waypoints, Core Dunk goals, and Gauntlet checkpoints.
- **VFX/HUD/Audio (`src/render/fx.ts`, `hud.ts`, `sfx.ts`):** `assets/data/vfx_hud_audio_spec.json` defines exact tuning values aligned with `SimEvent` triggers from [docs/section1-core-systems.md](section1-core-systems.md).

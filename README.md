# Scrap-Velo (Titan Swing)

An aerial mech arena brawler for the browser. You fly a six-socket modular bot on thrusters and jump-jets, quick-boost dash, and boost-ram rivals through an orbital scrapyard. **Momentum is damage**: a standing bump barely nudges, while an 80 mph boost-ram launches a rival off the deck.

Built for OpenGame Game Jam #1 with three.js, TypeScript and Vite. The build is a static site that runs offline.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run build
```

## Play

Play in the browser at **https://silverninja71.github.io/Scrap-Velo/**. Every push to `main` rebuilds and redeploys it (`.github/workflows/pages.yml`).

## Status

| Section | Owner | State |
|---|---|---|
| 1. Core physics, combat systems & controls | Antonio's Claude | Playable sandbox: grapple with cable wrapping, momentum damage, counterplay, heat loop, 3 chassis. See [docs/section1-core-systems.md](docs/section1-core-systems.md) |
| 2. Game modes, AI sparring bots & networking | Arjun's Claude | Not started. Integration points are in the Section 1 doc |
| Phase 1 (Build Prompt): Thruster Toybox, lighting rig & socket assembler | Antonio's Claude | In review, waiting on the feel check: 120 Hz thrusters, Shift quick-boost and boost-ram, heat bands and coolant, 6-socket assembler driven by `src/data/parts.ts`, Thruster Toybox arena. Swinging is unbound (Phase 2 removes it). See [docs/phase1-thruster-toybox.md](docs/phase1-thruster-toybox.md) |
| 3. Art pipeline, arenas, audio/VFX & pitch | Antonio's Gemini | Live in-engine: PMREM IBL + selective bloom, procedural PBR arena textures, zero-rig Blender GLBs with 50/100/150%+ armor shearing, 3 playable arenas (Scrapyard, Turbine Towers, Gauntlet), multi-bus SFX, and [live pitch deck](https://silverninja71.github.io/Scrap-Velo/pitch.html). See [docs/section3-art-arenas-pitch.md](docs/section3-art-arenas-pitch.md) |

## Sandbox controls

Click to capture the mouse, or plug in a controller.

| Key | Controller | Action |
|---|---|---|
| W A S D | Left stick | Thrusters |
| Mouse | Right stick | Camera and aim |
| Space | A | Jump-jet; tap again to air-jump, hold to climb |
| Shift or F | B | Quick-boost dash (25% heat). With a lock and no direction held it dives at the rival: a boost-ram |
| Middle mouse / Tab | R3 | Soft target lock |
| H | | Controls |
| ` | | Tuning panel and bot assembler |
| R | | Reset |
| 1–5 | | Builds: Strider / Valkyrie / Anvil / Ripper / Glacier |
| M | | Cycle arena (Thruster Toybox / Scrapyard / Turbine Towers / Gauntlet) |

Heat shows cyan below 50%, amber from 50% and flickering red from 85%. Past the 75% tick on the heat bar the BOOST chip warns STALL: the next boost would tip you to 100%, where the thrusters stall for 2 seconds. Fly through a coolant waterfall to vent to 0%. The sparring dummies keep their distance until you ram one, then ram back. On Windows, if a Sticky Keys prompt appears while you spam Shift, choose No (or boost with F).

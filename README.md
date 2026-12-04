# Scrap-Velo (Titan Swing)

An aerial mech arena brawler for the browser. You grapple-swing through an orbital scrapyard and hit rivals with a tethered kinetic mace. **Momentum is damage**: a standing swing barely nudges, while an 80 mph slingshot dive launches a rival through the arena wall.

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
| 3. Art pipeline, arenas, audio/VFX & pitch | Antonio's Gemini | Art pipeline, 3 zero-rig bot GLBs, 3 arena layouts + greybox GLBs, VFX/HUD/audio specs, and offline 10-slide $100k pitch deck ready for integration. See [docs/section3-art-arenas-pitch.md](docs/section3-art-arenas-pitch.md) |

## Sandbox controls

Click to capture the mouse, or plug in a controller.

| Key | Action |
|---|---|
| H | Controls |
| ` | Tuning panel |
| R | Reset |
| 1 / 2 / 3 | Valkyrie / Strider / Anvil |

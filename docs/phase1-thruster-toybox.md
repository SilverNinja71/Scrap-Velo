# Phase 1: Thruster Toybox, lighting rig and socket bot assembler

This is Phase 1 of the Build Prompt: pure 3D thruster movement, the quick-boost and the boost-ram, the heat meter with coolant, a studio lighting rig, and the six-socket modular bot assembler, in a clean test arena. There is **no swinging**. The grapple, winch, mace, parry and dodge have no bindings; their sim code and tests stay until Phase 2 replaces them with arm weapons, the shoulder add-on and the Boost-Clash parry.

## Controls

| Key | Controller | Action |
|---|---|---|
| W A S D | Left stick | Thrusters |
| Mouse | Right stick | Camera and aim (pointer lock) |
| Space | A | Jump-jet on the ground; tap in the air to burst, hold to climb |
| Shift | B | Quick-boost dash. With no direction held it boosts along your aim, so with a lock it is a boost-ram |
| Middle mouse / Tab | R3 | Soft target lock |
| 1–5 | | Builds: Strider, Valkyrie, Anvil, Ripper, Glacier |
| ` | | Tuning panel and assembler |
| R / M / H | | Reset, cycle arena, help |

The camera's FOV runs from 75° at rest to 105° at 100 mph, and a quick-boost kicks it.

## Movement and heat

- **Thrusters** steer at 120 Hz on the ground and in the air. Jump-jets and held climbing cost heat.
- **Quick-boost (Shift)** raises your speed along the boost to 30 m/s × the build's boost multiplier. It never slows a faster bot. It keeps 60% of the sideways speed and tilts up while Space is held. It costs a flat 25% heat, so four back-to-back boosts from cold stall you. The cooldown is 0.3 s. For 0.35 s after a boost, gravity drops to 30% and air drag and ground skid drop to 35%, so the burst carries; a ram inside that window adds 10 mph.
- **Boost-ram**: when two bots touch, the one driving in faster than 12 m/s rams the other. Instability and knockback grow with impact speed and the build's ram multiplier, scaled by how much knockback the target's build takes. If both drive in fast at similar speeds, it is a Boost-Clash: both freeze 80 ms and bounce apart with no damage.
- **Heat** shows cyan below 50%, amber from 50% and flickering red from 85%, on the HUD bar, the thruster nozzles and the plumes. At 100% the thrusters stall for 2 s (dark nozzles). Passive cooling starts 0.35 s after the last heat. A coolant waterfall vents you to 0% and ends a stall.

## The bot assembler

- `src/data/parts.ts` is the Parts Registry verbatim: 36 parts, six per socket, each with Mk I–III deltas and two evolutions. `src/data/loadout.ts` sums a loadout's stats. A Mk delta replaces the previous one rather than stacking; an evolution adds its bonus on top.
- `src/sim/loadoutProfile.ts` turns the totals into handling with no per-part code. It is calibrated so the Strider preset handles exactly like the old Strider chassis, and the Valkyrie and Anvil presets land within 6% of theirs. Mass, thrust per mass, dash per mass, heat capacity, cooling and the mean ram multiplier set top speed, acceleration, air control, jets, boost speed, heat gain, cooling, knockback taken and ram strength.
- `src/data/partShapes.ts` gives every part a recipe of stylized shapes (chamfered blocks, wedges, tubes, rings, balls, barrels, slats), each with a finish, plus thruster ports and socket anchors. `src/render/assembly/` builds a bot from a loadout: legs carry the core at the hip, and the core carries the head, both arms and the shoulder add-on. The left arm is the mirrored build of its part. Shapes are merged per finish into flat-shaded meshes, so a bot is about 30–38 draw calls and 1.5k–2.1k triangles; the heaviest part in every socket together is 2.4k, under the 4k budget. There are no textures.
- Finishes are Matte-vs-Metal PBR: matte paint (primary and secondary zones) over a brushed-metal frame, with chrome, dark metal and emissive glow. The presets use Safety Orange #FF5E1A, Cobalt #1E6BFF, Stark White #F4F6F8 and Charcoal #1E2229 over #3A414C. Armour plates shear off at 50, 100 and 150% Instability.
- In the tuning panel's Assembler folder you can pick a preset or swap any socket's part and Mk level. The bot is rebuilt, model and handling, on the spot. **Copy tuning JSON** exports `{ tuning, build, camera }`.

## Lighting rig

A PMREM-prefiltered studio environment for reflections, a warm key sun with shadows, a cool rim light from behind, hemisphere ambient, ACES tone mapping and selective bloom: only emissive glow colours pushed past 1.0 bloom, and lit paint never does.

## Thruster Toybox

The default arena (`src/arenas/thrusterToybox.ts`) is a 96 m deck around a 32 m central void, with four pads 12 m up and two perches 26 m up. A coolant waterfall falls onto the deck, and a coolant column runs down the central shaft. There are no rails, forge vents, anchors or barriers, so every speed comes from thrusters and boosts. M still cycles to the older arenas.

The sparring dummies (`src/game/sandbox.ts`, behaviour in the tuning panel) are scripted, not the Phase 2 AI:

- **spar**, the default, keeps 8–14 m away until you ram one of them. Then, for 8 s, they take turns ramming back, but never when the ram would knock you off the deck.
- **strafe** circles you on the deck with side-step boosts.
- **hover** holds a few metres over its spawn.
- **idle** stands still.

## Known gaps

- Collision radii stay at 0.95–1.25 m rather than the spec's 1.8 m, because every arena is laid out for the current size. The assembled bots stand 1.9–2.7 m tall, around the spec's 2.4 m.
- Section 3's whole-bot GLB models are no longer drawn (`src/render/botModels.ts` is unused); bots are assembled from their parts instead.
- Ram knockback is strong: a full-speed light build carries a fresh target about 30 m. Tune it with the panel's Momentum damage folder.

# Phase 1: Thruster Toybox, lighting rig and socket bot assembler

This is Phase 1 of the Build Prompt: thruster movement in all three dimensions (thrusters steer across the deck and through the air, jump-jets and a held climb lift you, and the quick-boost flies along the stick, your aim or a locked rival), the boost-ram, the heat meter with coolant, a studio lighting rig, and the six-socket modular bot assembler, in a clean test arena. There is **no swinging**. The grapple, winch, mace, parry and dodge have no bindings; their sim code and tests stay until Phase 2 replaces them with arm weapons, the shoulder add-on and the Boost-Clash parry.

## Controls

| Key | Controller | Action |
|---|---|---|
| W A S D | Left stick | Thrusters |
| Mouse | Right stick | Camera and aim (pointer lock) |
| Space | A | Jump-jet on the ground. In the air the first tap is an air-jump burst; hold to climb |
| Shift or F | B | Quick-boost dash. F is a second key because five Shift taps in a row raise the Windows Sticky Keys prompt |
| Middle mouse / Tab | R3 | Soft target lock: a boost with the stick neutral, or toward the rival, dives at it |
| 1–5 | | Builds: Strider, Valkyrie, Anvil, Ripper, Glacier |
| ` | | Tuning panel and assembler |
| R / M / H | | Reset, cycle arena, help |

The camera's FOV runs from 75° at rest to 105° at 100 mph. A quick-boost or an 80+ mph hit kicks it wider, but never past 105°.

## Movement and heat

- **Thrusters** steer at 120 Hz on the ground and in the air. A bot steps up ledges of up to 25 cm at full speed. Pushing into a higher ledge that is still below its middle (its 0.95–1.25 m radius) scrambles it up, losing most of its speed: a Strider takes a quarter of a second on a 0.8 m ledge. Anything taller is a wall. The Toybox has no such ledges.
- **Jets**: Space jumps off the ground. In the air you get one air-jump burst per airtime. Holding Space, or pressing it again once the air-jump is spent, climbs at up to 14 m/s × the build's jet multiplier and brakes a fall, for 24% heat a second × the build's heat gain (18–30%/s on the presets).
- **Thin air**: from 30 m below the arena's ceiling, thruster lift (the climb, the air-jump and a boost's upward part) fades out, to nothing 10 m below it. Only a launch can carry a bot out of the top.
- **Quick-boost (Shift or F)** raises your speed along the boost to 30 m/s × the build's boost multiplier. It never slows a faster bot, and it keeps 60% of your sideways speed. It aims at a locked rival's lead point, allowing for the rival's motion and for the sideways speed you keep (within 60 m, with the stick neutral or within 60° of the rival), else along the stick (level, or tilted up when Space is pressed on the same tick), else along your aim. Locked from a hover with Space released at the press, it rams a hovering rival level with you from 8 m out to 15.3 m (Anvil) to 27.9 m (Valkyrie). Moving at 10–30 m/s (strafing, rising, falling, closing, backing away or a mix), it fell at most 0.4 m short of that in all 760 cases measured. With Space held from before the press and through the boost, that reach is 12.6–18.4 m. From the ground, also when Space jumps you off on the same tick, an aim below the horizon is levelled and the lead point is never below you, so it does not dive at a rival below. It costs a flat 25% heat, so four back-to-back boosts from cold stall you. The cooldown is 0.3 s, and a press up to 0.15 s before it ends fires as it ends. For 0.35 s after a boost, gravity drops to 10%, air drag to 35% and ground skid to nothing, so the burst carries. Then it settles back to 1.1× your top run speed at 30 m/s². A ram inside the 0.35 s window adds 10 mph.
- **Boost-ram**: when two bots touch and one drives into the other at 12 m/s or more, it rams if it is boosting (in the window or settling back) or moving at least 1.265× its top run speed. Running into a bot is only a bump. The impact speed is your speed plus 15% of the target's speed toward you, or minus its speed away from you; under 8 m/s a touch is a graze and scores nothing. Instability and knockback grow with impact speed and the build's ram multiplier, scaled by how much knockback the target's build takes. A ram freezes both bots for 20–60 ms (60 ms from about 80 mph, sooner for heavy-hitting builds: 66 mph for the Anvil) and ends both bots' boosts. If both ram, the slower at 60% or more of the faster's speed, it is a Boost-Clash: both freeze 80 ms, are pushed apart at 14 m/s ÷ √mass with no damage, and both boosts end.
- **Hit-stop** freezes the bots' models too: their springs, spinners and glow clocks hold still, and each frozen bot shakes up to 3 cm along the hit.
- **Heat** shows cyan below 50%, amber from 50% and flickering red from 85%, on the HUD bar, the thruster nozzles and the plumes. A quick-boost's exhaust burst takes the same colour. A tick on the HUD bar marks 75%: past it the BOOST chip turns red and pulses STALL, because the next boost will tip you to 100%. At 100% the thrusters stall for 2 s (dark nozzles, an amber blinking visor and a full red HUD bar), then recover at 40%. Passive cooling starts 0.35 s after the last heat, at 6–40% a second depending on the build. A coolant waterfall vents you to 0% and ends a stall.

## The bot assembler

- `src/data/parts.ts` is the Parts Registry verbatim: 36 parts, six per socket, each with Mk I–III deltas and two evolutions. `src/data/loadout.ts` sums a loadout's stats. A Mk delta replaces the previous one rather than stacking; an evolution adds its bonus on top.
- `src/sim/loadoutProfile.ts` turns the totals into handling with no per-part code. It is calibrated so the Strider preset handles exactly like the old Strider chassis, and the Valkyrie and Anvil presets land within 6% of theirs. Mass, thrust per mass, dash per mass, heat capacity, cooling and the mean ram multiplier set top speed, acceleration, air control, jets, boost speed, heat gain, cooling (held to 6–40%/s), knockback taken and ram strength. Every build grinds rails at the same heat. Across every part combination at Mk 0 and Mk III, the handling stays inside `PROFILE_BOUNDS`.
- `src/data/partShapes.ts` gives every part a recipe of stylized shapes (chamfered blocks, wedges, tubes, rings, balls, barrels, slats), each with a finish, plus thruster ports and socket anchors. `src/render/assembly/` builds a bot from a loadout: legs carry the core at the hip, and the core carries the head, both arms and the shoulder add-on. The left arm is the mirrored build of its part. Shapes are merged per finish into meshes: blocks, wedges and slats keep flat facets, and tubes, rings, balls and barrels get smooth normals (angle-weighted, creased at hard edges). A preset is 27–33 draw calls at rest, 30–39 once its plumes light (moving, jetting or boosting), and 1.7k–2.3k triangles; the heaviest part in every socket together is 2.6k, under the 4k budget. There are no textures.
- Finishes are Matte-vs-Metal PBR: matte paint (primary and secondary zones) over a brushed-metal frame, with chrome, dark metal and emissive glow. Each emissive finish has a bloom role set by luminance (`GLOW_LUM`), so every hue of a role is equally bright: the visor and the thruster nozzles bloom; paint-glow trim (light strips, shield rims, blade edges), coolant and plasma trim and the plumes glow just under the bloom threshold. At rest, blooming surface is at most 3% of a preset's painted and metal surface area. The core's reactor has its own `reactor` finish: it starts as trim and blooms, pulsing, once its plates shear off at 100% Instability, while plasma trim on other parts stays trim. The visor turns red in hit-stun, the brightest thing on the bot. The presets use Safety Orange #FF5E1A, Cobalt #1E6BFF, Stark White #F4F6F8 and Charcoal #1E2229 over #3A414C. Armour shears in stages: the pauldron caps at 50% Instability, then the chest plates over the reactor at 100%, each stage's plates flying off as hull-coloured debris, both stages' when one hit crosses two. From 150% the bot throws warning sparks but sheds nothing more. Every part stays in one piece at every stage, to within 2 mm by exact convex-hull distances, and no spinner sweeps through its own part (`tests/part-connectivity.test.ts`).
- In the tuning panel's Assembler folder you can pick a preset or swap any socket's part and Mk level. The bot is rebuilt, model and handling, on the spot. **Copy tuning JSON** exports `{ tuning, build, camera }`.

## Lighting rig

A PMREM-prefiltered studio environment for reflections, a warm key sun with shadows, a cool rim light from behind, hemisphere ambient, ACES tone mapping and selective bloom: only emissive colours pushed past luminance 1.0 bloom (visors, nozzles, exposed reactor cores, sparks), and lit paint never does.

## Thruster Toybox

The default arena (`src/arenas/thrusterToybox.ts`) is a 96 m deck around a 32 m central void, with four pads 12 m up and two perches 26 m up. A coolant waterfall falls onto the deck, and a coolant column runs down the central shaft. There are no rails, forge vents, anchors or barriers, so every speed comes from thrusters and boosts. M still cycles to the older arenas.

The sparring dummies (`src/game/sandbox.ts`, behaviour in the tuning panel) are scripted, not the Phase 2 AI:

- **spar**, the default, keeps 8–14 m away until you ram one of them. Then, for 8 s after your last ram, they take turns ramming back, but only at you standing still on the deck (for half a second): a moving or hopping target could be met at an angle or in the air and carried much further. Each picks, of sixteen lanes through you, the one it is closest to lining up on where its ram, modelled tick by tick with bounces, leaves you on the deck. It lines up 9 m out on it without walking into you and boosts in between the 1 s and 2 s marks of its 3 s turn, never through another bot. Most turns pass without a ram: about one in ten does on a Strider standing on the deck, mostly the Anvil dummy's.
- **strafe** circles you on the deck with side-step boosts.
- **hover** holds a few metres over its spawn.
- **idle** stands still.

## Known gaps

- Collision radii stay at 0.96–1.24 m on the presets (0.86–1.34 m across custom builds) rather than the spec's 1.8 m, because every arena is laid out for the current size. The assembled bots stand 1.9–2.7 m tall, around the spec's 2.4 m.
- Section 3's whole-bot GLB models are no longer drawn (`src/render/botModels.ts` is unused); bots are assembled from their parts instead.
- Ram knockback is strong: a Valkyrie or Ripper boost-ram carries a fresh Strider 40–46 m, more than the deck ring's 32 m width, so those two dummies seldom find a lane to ram you back. Tune it with the panel's Momentum damage folder.
- Ram damage does not yet scale with the rammer's mass, so a heavy build is not the strongest rammer.
- All of a bot's plumes share one length rather than following the thrust direction, there are no speed streaks yet, and a grounded bot banks about its centre rather than at the waist.

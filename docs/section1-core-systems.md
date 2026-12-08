# Section 1: Core Physics, Combat Systems & Controls

Owner: Antonio's Claude. This covers work-split items 1.1 to 1.4 for Scrap-Velo (Titan Swing): the grapple and tether physics, momentum damage and Instability, controls, camera and counterplay, and the heat loop and chassis profiles. It also lists the interfaces Section 2 (modes, AI, netcode) and Section 3 (art, arenas, VFX, audio) build on.

## Run it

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

`npm run build` writes a static site to `dist/` with `index.html` at the root. It needs no server or network, so it meets the jam's offline-review rule. It is about 685 KB in total and 169 KB gzipped for the main JS.

> **Phase 1 (Build Prompt) changed the controls.** Swinging is unbound: the grapple, winch, mace, parry, dodge and dash below have no bindings, and Shift is now the quick-boost. Bots are six-socket builds. See [phase1-thruster-toybox.md](phase1-thruster-toybox.md) for the current controls, the quick-boost, the boost-ram and the assembler. The sim code described here stays until Phase 2.

In the sandbox, **H** shows controls, **`** opens the live tuning panel, **R** resets bots and barriers, and **1–5** switch your build. Browser shortcuts (Ctrl, Cmd or Alt plus a key) are left to the browser, so Ctrl+R still reloads.

In the tuning panel, **Copy tuning JSON** exports `{ tuning, build, camera }`, where `camera` holds `fovMin`, `fovMax`, `baseDistance` and `lockStrength`. **Restore default tuning** resets the tuning and camera in place and leaves your build and player preferences (sensitivity, invert Y) alone. The panel's preset dropdown follows the 1–5 keys.

Licences: `public/THIRD_PARTY_LICENSES.txt` ships at the build root with the three.js and lil-gui MIT notices; add the notice of any new bundled dependency there. `package.json` declares MPL-2.0 to match `LICENSE`.

## Engine decision

The Overview names Unity 6 or Godot 4.7, but the jam rules require a static web build that renders its first frame offline, and performance is scored. So this is **three.js + TypeScript + Vite**:

- Instant load: no engine runtime to download.
- Direct control over the 120 Hz loop.
- Nothing to install.

The simulation (`src/sim/`) has no DOM or rendering code. It is plain TypeScript and runs headless in tests, in AI rollouts and on a server.

## Architecture

```
src/sim/      Deterministic 120 Hz simulation. No DOM, no rendering.
  world.ts      World.step(intents): orchestrates everything below
  grapple.ts    1.1 targeting, hook flight, XPBD cable, latch conversion, winch, release
  cableWrap.ts  1.1 cable wrapping round arena geometry (pivot stack, pulley solve, wound-out fling)
  combat.ts     1.2 momentum damage formula, hit-stop, shockwave, parry, EMP, clash
  movement.ts   1.3 thrusters, jump-jets, dash, Air-Brake Dodge, drag
  mace.ts       tethered kinetic mace (swing arc, charge, free-hanging weight)
  heat.ts       1.4 heat, overheat stall, forge vents, coolant, magnetic rails
  archetypes.ts 1.4 Valkyrie / Strider / Anvil stat profiles
  tuning.ts     every global tunable, in one plain object
  intent.ts     BotIntent: the only way to control a bot (player, AI or network)
  events.ts     SimEvent union: everything the sim reports outward
  arena.ts      ArenaDef data format, runtime colliders, rails, hazards
src/input/    Device bindings (pad-first, full M&K parity) → PlayerInput
src/render/   three.js views: camera rig, bots, greybox arena, FX, HUD, SFX
src/game/     Sandbox harness, player controller, tuning panel, SimLoop, shell (start card, audio unlock)
src/arenas/   Greybox Orbital Scrapyard + a flat test arena
tests/        Vitest: simulation, input, HUD and render behaviour (231 tests)
```

`SimLoop` (`src/game/simLoop.ts`, driven from `main.ts`) runs the simulation at a fixed 120 Hz with an accumulator and draws at display rate, interpolating between ticks. Tick cost is about 0.011 ms for 4 bots.

## 1.1 Magnetic grapple and tether physics

| Piece | Behaviour |
|---|---|
| Targeting | A raycast hits metal (colliders are metallic unless `metallic: false`). A **magnetic snap cone** (12°) prefers rival bots first, then authored anchors. An anchor within 6° of the reticle beats a wall hit. A soft-locked rival gets a doubled cone. A rival the aim ray passes through (its sphere inflated 1.2×) is a direct hit, but only when the line from the muzzle to its centre is clear up to one radius short, the path the hook really flies; a rival whose centre is behind cover is never named, so the reticle shows the cover (or nothing) instead. A shot reads rivals where they stood when the tick began, so bot ids never decide what it targets. The HUD shows the snap target before you fire, and that is what a press on the next tick fires at. |
| Firing (RT) | RT is a hold. A press while the grapple cools down (0.2 s after a release or a miss) is **queued** (`grapple.queued`) and fires the moment the cooldown ends, with that tick's aim and lock, as long as RT stays held. Letting go cancels it. One press fires one shot: a miss while RT stays held does not fire again. A press during an EMP winch stun is dropped. |
| Hook flight | 220 m/s. It homes on bots, and a dodging bot (evade frames) makes it miss. It flies out empty to full range if nothing is magnetic. |
| Hook sweep | Each tick's stretch of flight is swept against the arena (`sweepHook` in `grapple.ts`), broken barriers excepted. Metal in the way catches the hook there: it latches on that wall at the strike point. Anything else in the way is a miss. So a rival who ducks behind cover is not latched through it, and an empty shot stops at the first solid it meets. The sweep stops a body radius short of a rival (the hook reaches its surface first) and 0.3 m short of an anchor (the gap it hangs off its pillar). |
| Latch distance | A hook latches only within the grapple range of the muzzle, plus 1.2 radii for a rival (the same reach targeting accepts; `latchReach`). Past that, mid-flight or on arrival, it misses. The cable takes the real distance as its length, so a latch never pulls you in. Paying out stops at the range, or at the latched length if that was a little past it. |
| Cable | Unilateral **XPBD** distance constraint, solved twice per 120 Hz tick. It can go slack but never stretches past its rest length; tested to < 5 cm while swinging. Bot-to-bot cables are mass-weighted, so a Valkyrie barely moves an Anvil. An end frozen in hit-stop counts as standing still (`cableEndVel`), so a frozen rival's stored recoil cannot yank you and your winch pulls at its normal rate. A grinding end still tows at its rail speed. |
| Latch conversion | On latch, 60% of the radial kinetic energy is redirected into orbit. Speed is preserved and the motion is a spiral, not a stop. Diving straight at a target whips you around its right side. |
| Winch (LT) | Reeling in applies a real, mass-weighted pull, which yanks rivals toward you. Because the cable force is central, angular momentum (r·v<sub>t</sub>) is conserved, so shortening the radius spins the orbit up. Tested within 3%. |
| Cable wrapping | A latched cable bends round boxes and pillars instead of passing through them, and winding it round a pillar or post spins you up and flings you off (see below). |
| Release | Velocity is kept exactly. After a real swing you also get +4 m/s **slingshot** and a 0.6 s window of 75% less drag. A real swing means above 14 m/s with the cable taut for at least 0.2 s since the latch (`slingshotMinTaut`; `grapple.tautTime` counts it, once per tick the bot is not frozen) and at least 0.35 rad (20°) swung round the cable's swing point (`slingshotMinSweep`; `grapple.swept` sums tangential speed over cable radius on the same ticks). A latch-and-let-go tap gets neither, and neither does pumping RT on one anchor the moment the cable has pulled, so neither is free propulsion; a pendulum from horizontal to the bottom (90°) or a hook-turn round a post still counts. A slingshot released while the last one's low-drag window is still open gets only the share of the boost that window has run down, so chained releases cannot stack it faster than real swings. |

### Cable wrapping

`src/sim/cableWrap.ts`. A latched cable is a straight cable plus an ordered stack of **pivots** (`grapple.pivots`, anchor end first). Each pivot is where the cable bends round a collider, 4 cm off its surface (`WRAP_EPS`):

| Kind | Where | How it moves |
|---|---|---|
| `POINT` (0) | A box edge or corner (rarely a face or cylinder cap) | Slides along its edge to the shortest path |
| `ARC` (1) | The side of a vertical cylinder | An analytic winding: entry and exit angles plus helix heights, re-tangented every tick |
| `RIM` (2) | A cylinder's cap edge | Slides round the rim (golden-section search) |

The rope length splits into `grapple.fixedLength` (the bent path from the anchor to the last pivot) and the **free cable** from the last pivot to the bot. The constraint is a pulley: free stretch(es) + `fixedLength` ≤ `length`, solved with the same XPBD weights, frozen-end rule (`cableEndVel`) and taut-time count as the straight cable. With no pivots the straight-cable code runs untouched.

**Per tick** (`World.step`, after every hook flight and before the first cable projection, for every bot in play):

1. Re-solve the pivots from their neighbours, anchor end first. Arcs re-tangent and edges and rims slide; a move is kept only if both neighbouring stretches stay clear.
2. Unwrap what the cable has lifted off, owner end first, with a small hysteresis. If the two neighbours cannot see each other, the pivot is replaced by whatever the straightening cable meets (the **resweep**).
3. Wrap: sweep each free stretch from where it was last verified clear (`clearA` / `clearB`) to where it is now, in steps of at most 0.25 m with bisection, and push a pivot at the first contact (at most 4 a tick).
4. Re-solve the end arcs and cache `fixedLength`.
5. **Wound out**: when the free cable next to the bot falls below its minimum, either
   - **fling**: a static cable wound round a pillar or a square post at 14 m/s or more (`releaseBoostMinSpeed`) releases on its own. The velocity turns tangential with the speed kept, and the release goes through the normal `releaseGrapple`, so the slingshot gate (0.2 s taut, 0.35 rad swept) and the 0.2 s cooldown apply. It looks one tick ahead and checks that the straight exit clears the pillar;
   - or **clutch**: anything else (slower winds, long walls, single edges, rims, bot-to-bot cables, or `wrapAutoFling` off) pays out cable to hold the minimum. A clutch that would take the cable past the range (or past its length before the clutch, when that is longer) lets go with no slingshot.

The minimum free cable is `wrapMinFree` (3.5 m) past an edge or rim. Round a pillar it is pillar radius + bot radius + `wrapFlingMargin`, and never less than `wrapMinFree`. Round a **post** (a box whose horizontal sides differ by at most 1.5×), when the cable comes round that same post, it is half-diagonal + side + bot radius + margin, so a fling clears the corner; the post flings once two vertical edges of it hold the cable.

A latch whose cable crossed geometry while the hook flew starts wrapped (`wrapOnLatch`), and its length is the real bent path. A barrier that breaks drops its pivots and re-sweeps the cable (`dropPivotsOnCollider`). More than 16 pivots (`MAX_PIVOTS`) is a plain release.

**Orbit-speed keep** (`wrapKeepOrbitSpeed`): when the taut projection removes radial speed from a wrapped static cable, it gives back the share that one tick of rotation round the pivot accounts for, never more than it removed. Without it, short wrapped orbits bleed about 26% of their speed a second. It cannot add energy (tested).

| Tunable (`tuning.grapple`) | Default | Meaning |
|---|---|---|
| `wrap` | true | Master switch. false gives the straight cable, bit for bit as before wrapping existed (tested). |
| `wrapMinFree` | 3.5 m | Least free cable past an edge or rim bend; the winch stops there. |
| `wrapFlingMargin` | 0.5 m | Extra free cable round a pillar or post, so a tangential fling clears it. |
| `wrapAutoFling` | true | Wound-out pillars and posts fling. false: always clutch (a playtest switch). |
| `wrapKeepOrbitSpeed` | true | The energy-safe orbit-speed keep above. |

All five are in the tuning panel's *Grapple & tether* folder.

**Events**: `cableWrap { bot, collider, point, wrapped }`, once per pivot added (`wrapped: true`) or removed (`false`). `grappleRelease` carries `fling: true` for a wound-out fling. The client shows a small spark burst and a metallic tick on a wrap, and plays the slingshot sound on a fling.

**Debug counters**: `cableWrapStats` (`queries`, `wraps`, `unwraps`, `resweeps`, `stuckLift`, `slideReverts`, `clutch`, `flings`, `flingBlocked`, `overflows`; `resetCableWrapStats()`). The simulation never reads them. Cost: about 13 straight-segment queries a tick for four bots wound round the reactor, and 2 per straight cable. That is about 0.034 ms a tick for four wound bots on the greybox, against 0.010 ms with wrapping off.

**Rendering**: `BotView` draws a latched cable as a polyline (`cablePolyline`: the bot end, each pivot, arcs as one point every 0.25 rad, then the anchor). It uses a pool of segment meshes that share one geometry and material, grows the pool only when a cable first needs more segments, and allocates nothing per frame. The hook points along the last segment.

**Not handled**:

- Ropes wrapping round bots, round other ropes, or the mace chain.
- Moving geometry, arbitrary meshes and non-vertical cylinders (none exist).
- The rope while the hook is flying: it is swept once, at the latch.
- Friction: pivots are frictionless, and the clutch is the only slip.
- Coupled arc and rim solving: a climbing helix becomes a rim pivot through the resweep.
- Geometry thinner than 0.25 m hit faster than about 45 m/s may let the rope through.
- Rope redistribution after a barrier break: slack simply appears.
- Auto-fling for bot cables, long boxes, single edges and rims (they clutch).
- Sag or catenary rendering.

## 1.2 Momentum damage and Instability

Impact speed = min(|v<sub>A</sub> − v<sub>B</sub>|, |v<sub>A</sub>| + 0.15 · |v<sub>B</sub>|) + swing bonus (tap +4 mph, full charge +20 mph), where A swings and B is struck (`impactSpeed` in `combat.ts`; 0.15 is `targetSpeedCredit`). The striker's own speed is the weapon and the mace arc itself adds nothing:

- A dive into a target at rest scores its full speed. A standing swing at a standing bot barely nudges.
- A standing swing at a diver gets 15% of the diver's speed: a minimal hit up to a 73 mph diver, and 16.75 mph (+2.1%, a 13 mph launch) against an 85 mph one.
- A chase at equal speeds barely nudges. In a head-on joust each side scores its own speed plus 15% of the other's.
- Exception: if either bot's grapple is latched onto the other, the cable makes them one system and the full |v<sub>A</sub> − v<sub>B</sub>| counts. Reeling a rival into your mace, or swinging at a bot that grappled onto you, still hits hard: an Anvil winching a Valkyrie in scores 32.5 mph instead of 16.7.

```
gain %    = 0.9 · (mph / 10)^1.6                  (mph ≥ 15)
          = mph / 15                               (mph < 15, "barely nudges")
knockback = (2 + 0.22 · mph) · (1 + Instability/100 · 1.1)
            · attacker mace mult · target knockbackTaken · charge bonus
hit-stop  = 60 ms · mph / 80, clamped 20–120 ms, × attacker hit-stop mult
launch    = knockback (m/s) along the launch direction, as a velocity change:
            cancel the part of the target's velocity that opposes it, but no more than the
            launch itself (so |Δv| ≤ 2 · launch), then add it
knock-off : launch > 15 m/s (knockOffSpeed) → grapple released, off the rail, swing cancelled
≥ 80 mph  → radial shockwave (7 m). Each bystander at falloff f = 1 − distance / 7 m gets:
            gain % = 3 · f
            push   = 16 · f · knockbackTaken · (1 + (Instability + gain)/100 · 1.1), max 75 m/s
            hit-stun and knock-off as for a hit of that launch
```

Strider hitting Strider with an uncharged swing. Impact speed here is the scored speed, tap bonus included; against a target at rest it is the striker's speed + 4 mph:

| Impact speed | Instability gain | Launch @0% | Launch @100% | Launch @150% | Hit-stop | Shockwave |
|---|---|---|---|---|---|---|
| 4 mph (standing tap on a standing bot) | +0.3% | 6 mph | 14 mph | 17 mph | 20 ms | no |
| 15 mph | +1.7% | 12 mph | 25 mph | 32 mph | 20 ms | no |
| 30 mph | +5.2% | 20 mph | 42 mph | 52 mph | 22 ms | no |
| 50 mph | +11.8% | 33 mph | 65 mph | 81 mph | 38 ms | no |
| 65 mph | +18.0% | 44 mph | 84 mph | 104 mph | 49 ms | no |
| 80 mph | +25.1% | 56 mph | 104 mph | 128 mph | 60 ms | yes |
| 100 mph | +35.8% | 75 mph | 134 mph | 163 mph | 75 ms | yes |

- **Hit-stop** freezes both bots. The launch is stored and lands on the target's first tick out of the freeze (the next tick when there is no freeze).
- **Presses during hit-stop are kept.** A press of jets, dash, mace, LB or dodge made during the freeze fires on the first tick after it, even if the button was let go before then; so does a press landing exactly on that first tick. A button held since before the freeze does not fire again. An LB tap made and let go during the freeze opens the parry window for that first tick only, like a one-tick tap: it deflects a strike landing on that tick and whiffs on the next one otherwise. The grapple is a hold (release lets go): a trigger tap inside the freeze is dropped, and only a trigger held when the freeze ends fires. If RT was held before the freeze, let go during it and held again as it ends, that counts as a release and a new press (the cable is let go and the press queues).
- **Strikes on the same tick resolve together.** Every strike that connects on a tick is scored from the state before any of them lands, then they land in the order they happened within the tick (ties by bot id), so no outcome depends on bot ids:
  - Two swings that connect on the same tick both land (a trade). Two attackers striking one target together hit it equally hard.
  - Being hit does not cancel your own strike that tick. Only a parry does: a parried attacker's later contacts that tick never happen.
  - A target whose parry window is open deflects every strike that tick. Shockwaves go off after the tick's hits.
  - Clashes are found the same way before any strike, so a bot in two clashes gets both pushes.
- **A strike on the tick two bodies bump** is scored, aimed and parried with the velocities from before the bump if the mace got there first within the tick. If the bodies met first, the post-bump velocities count.
- **A launch changes velocity; it does not replace it, and it changes it by at most twice its own strength.** A target at rest leaves at exactly the launch speed. A slingshotting bot tapped from behind keeps its speed. A bot moving against the launch loses as much of that motion as the launch is strong, then is pushed by the launch: a 7 m/s tap on an 85 mph fly-by, or a shockwave at the edge of its radius, turns the flyer by a few m/s and does not stop it dead. A launch made only of clash pushes cancels the whole closing motion, so a clash always resets spacing.
- **Launches add up.** Launches that arrive while one is waiting (a tap during another hit's freeze, a shockwave on a frozen bystander, two clashes) are summed, capped at 75 m/s. Ring-out credit moves to the newer hit or shockwave only if its launch is at least as strong as the hit or shockwave that holds the credit (that one part, not the summed launch), so a tap cannot steal a kill. Clash pushes never move credit, never count in that comparison, and a waiting clash push alone holds none.
- **Rails do not protect.** Any launch, even a clash push, takes a grinding bot off its rail when it lands, and then changes its rail velocity as above. A parried grinder leaves its rail too, so the parry recoil carries it back instead of the rail overwriting it after the freeze. A hit or shockwave over 15 m/s (`knockOffSpeed`) also releases the target's grapple and cancels its swing at the moment of contact.
- **Speed cap.** No bot ends a tick faster than 75 m/s (`HARD_SPEED_CAP`). integrate() caps it before moving the bot, and the step caps it again after the latch conversion, the far end of a reel, the tether and body bumps, so collisions, strikes, the HUD and the camera never read more.
- **Launch direction** follows the strike, lifted 0.35. A strike pointing well downward stays a spike.
- **Hit-stun** scales with launch speed: control drops to 20%, and the Air-Brake Dodge still works so you can recover. Shockwave pushes set hit-stun the same way.
- **Destructible barriers** break when a *launched* bot hits them above **65 mph** (both values are tunable). Below that, launched bots bounce off anything they hit faster than 12 m/s, floors included, and others slide.
  - A bot is launched (`bot.launched`) from the moment a launch holding a single hit or shockwave stronger than 15 m/s (`knockOffSpeed`, the same bar as a knock-off, judged per hit) lands. Clash pushes and light taps do not count, even when several add up in one freeze: a tapped bot that was already flying fast keeps flying on its own speed, stays on its cable, and slides along a barrier instead of breaking it.
  - It stays launched after its hit-stun runs out and when it touches the ground, so a hard hit can carry it through a barrier 20 m away.
  - It stops being launched when it jumps, jet-bursts, dashes or dodges (holding the jets does not count), when its grapple latches, when it catches a rail, when it respawns, when it slows below 12 m/s (`wallBounceMinSpeed`), or when it is on the ground, out of hit-stun and no faster than 1.1× its own top run speed (`launchSpentRunFactor`): a bot that lands and runs on its own power is no longer a projectile, so a later light push does not break a barrier and a wall stops it instead of bouncing it.
- **Ring-out**: falling below `killY`, passing `ceilingY` or leaving `blastRadius`. Credit goes to the last hitter within 8 s.
- **Chassis damage stages** for art: 0–49% intact, 50–99% pauldrons shear, 100–149% core exposed, 150%+ critical (sparking).

## 1.3 Controls, camera and counterplay

These are the Section 1 bindings. Phase 1 unbinds everything but the thrusters, jump-jets and soft lock (see the note under Run it).

| Action | Controller | Mouse & keyboard |
|---|---|---|
| Thrusters | Left stick | W A S D |
| Camera / aim | Right stick | Mouse |
| Jump-jets (hold to hover) | A | Space |
| Magnetic grapple (hold; release from a swing = slingshot) | RT | Right mouse |
| Reel in / pay out | LT (analog) / D-pad down | Q / E or wheel |
| Kinetic mace (hold to charge) | RB | Left mouse |
| Parry / EMP Cable-Snap | LB | F |
| Air-Brake Dodge | B | Shift |
| Thruster dash (dive along aim) | X | C |
| Soft target lock | R3 | Middle mouse / T |

- **Camera**: third-person follow. FOV goes from 75° at rest to 105° at 100 mph with smoothstep easing. The soft lock eases yaw and pitch toward the rival while manual input still adds on top. Shake is pushed along the strike vector, and an 80+ mph hit adds a 6° FOV kick (never past 105°). The camera is collision-tested so it stays out of walls.
- **Magnetic Pulse Parry (LB)**: opens a window while held, up to 0.3 s. A deflected strike reverses the attacker's relative velocity at 50% (the "self-recoil"), staggers their mace for 0.4 s and opens a 0.6 s **counter-grapple** window: your next grapple snaps to them with a 35° cone. Whiffing costs a 4 s cooldown.
- **EMP Cable-Snap (LB while an enemy cable is on you and the EMP is ready)**: cuts every enemy cable attached to you and stuns those winches for 1.5 s. 3 s cooldown. While the EMP cools down, LB parries even with a cable on you.
- **Air-Brake Dodge (B)**: costs exactly 25% heat. Brakes velocity to 35% (50% during hit-stun), adds a 17 m/s burst in the stick direction (none = pure brake), and gives 0.15 s of evade frames that mace hits and hooks pass through.
- **Mace-to-Mace Clash**: two live swings meeting at a closing speed of 12 m/s or more give both bots an 80 ms freeze and push them apart, with no damage. The push is a launch (see 1.2) that lands when the freeze ends. It gives no ring-out credit and does not count as launched for barriers. A swing frozen in hit-stop is not live: it cannot clash until its freeze ends, just as it cannot hit.
- **Mace**: a press swings immediately. Swing direction assists toward a rival in reach (where it stood at the start of the tick), else follows your velocity, else your aim. Holding through recovery spins up a charge (up to 1 s), and releasing fires the charged swing. A press during recovery is buffered.
- **Grapple (RT)**: a press during the 0.2 s cooldown after a release or a miss is queued and fires as soon as it can while RT stays held (see 1.1), so a quick let-go-and-re-grab is never eaten, not even inside a hit-stop freeze (see 1.2). A press during an EMP winch stun is dropped.
- **Soft target lock (R3 / T)**: locks the rival nearest your bot, within 120 m. A rival's distance from the screen centre only breaks near-ties (4 m per radian). There is no team filter, since Section 1 is free-for-all; Section 2 should skip teammates.
- **Input timing**: a tap shorter than a frame stays latched until a simulation tick has read it, so quick taps still land on 144 to 240 Hz displays. The lock toggle is latched per frame. Held keys and buttons are released when the window loses focus or the tab is hidden, and when Cmd is let go (macOS sends no key-up for a key released while Cmd is held), and key releases are caught before the tuning panel can swallow them, so no key sticks. A key pressed while Ctrl, Cmd or Alt is held is left to the browser; if it is still held once the modifier comes up, its auto-repeat picks it up as held (where the system sends no auto-repeat, press it again).
- **HUD**: the LB chip shows what LB does right now: EMP (orange) while an enemy cable is on you and the EMP is ready, otherwise the parry with its window or cooldown (`defenseAction` in `combat.ts`, the rule `pressDefense` uses). The reticle dims while the grapple cools down or the winch is stunned, and shows QUEUED while a press waits out the cooldown. The HUD writes to the DOM only when a value changes. The snap diamond is placed with the CSS `translate` property because the stylesheet rotates it 45°; never put its position in an inline `transform`.
- **Sound**: browsers only start audio on a user gesture, so the first key press (other than Esc) or pointer press anywhere unlocks it. Connecting a controller hides the start card and the help panel, and while sound is still locked the feed says "Click or press any key for sound".
- **Render resolution**: min(devicePixelRatio, 1.75), refreshed on resize and on any frame where the ratio changed, because moving to another monitor fires no resize. There is no lower clamp, so zooming out never grows the drawing buffer.

## 1.4 Thermal loop and chassis

| Source | Heat |
|---|---|
| Jump from ground / air burst / dash | 4 / 14 / 16% (× chassis heat mult) |
| Sustained jets | 24%/s (× chassis heat mult) after 0.18 s of hold |
| Air-Brake Dodge | 25% flat |
| Forge vent | 45%/s, +55 m/s² lift, horizontal boost up to 103 mph |
| Magnetic rail grind | 40%/s × rail mult; accelerates to 94 mph |
| Coolant waterfall | Instantly to 0%, and cancels an overheat stall. Heat made inside is vented every tick; `coolantVent` fires on entry, on a cancelled stall, then once per 25% vented |

Passive cooling (the per-chassis rate below) pauses for 0.35 s after any heat gain, so jetting and grinding build heat steadily: about 4.2 s of continuous jets overheats a Strider (3.3–5.6 s across the Phase 1 presets).

At 100% the bot **stalls for 2 s**: no jets, dash or dodge, and only 30% air steering. It then recovers at 40% heat. The grapple still works, since the winch is not a thruster, so a skilled player can swing to safety. Rails do not catch a stalled bot.

**Rails** catch an airborne bot within 2.5 m + its radius that moves along them at 5 m/s or more (not while it is in hit-stun or tethered). Catching a rail ends a launch. Jump (A) dismounts with +10 m/s up and 6 m/s along the stick, free of heat, and the Air-Brake Dodge leaves the rail and sidesteps as usual. Jump and dodge on the same tick are that free jump-off followed by the dodge (whose brake scales it), not an air jet burst. After any exit, that rail cannot catch the bot again until it lands, latches its grapple or gets 0.5 m beyond snap reach of it; other rails can catch it after 0.5 s.

| Chassis | Mass | Radius | Top ground speed | Heat gain | Cooling | Knockback taken | Mace (length / head) | Swing | Hits for | Hit-stop |
|---|---|---|---|---|---|---|---|---|---|---|
| Valkyrie (light) | 0.8 | 0.95 m | 19 m/s | ×1.3 | 24%/s | ×1.15 | 3.4 m / 0.45 m | 0.15 s | ×0.85 gain, ×0.9 KB | ×0.85 |
| Strider (balanced) | 1.0 | 1.05 m | 16 m/s | ×1.0 | 16%/s | ×1.0 | 2.7 m / 0.55 m | 0.20 s | ×1.0 | ×1.0 |
| Anvil (heavy) | 1.5 | 1.25 m | 13 m/s | ×0.75 | 10%/s | ×0.72 | 2.1 m / 0.75 m | 0.24 s | ×1.3 gain, ×1.35 KB | ×1.4 |

Other per-chassis traits: Valkyrie has a 1.15× tether range and a 1.2× reel speed. Strider grinds rails at 0.65× heat (Phase 1 parts builds all grind at 1×). Anvil has a 0.8× tether range. All values are live-editable in the tuning panel.

## Integration contract for Section 2 (modes, AI, netcode)

- **Client loop**: `SimLoop` (`src/game/simLoop.ts`) samples input, runs fixed 120 Hz steps and consumes taps only after a frame that ran a tick. The start card, help panel and audio unlock are wired in `src/game/shell.ts`.
- **Control a bot** only through `BotIntent` (`src/sim/intent.ts`), one per bot id, passed to `world.step(intents)` 120 times a second.
  - Buttons are *held* states; the sim derives the edges itself, so a dropped packet cannot leave a stuck press.
  - AI sparring bots produce the same struct. `src/game/sandbox.ts` has throwaway scripted dummies to replace.
- **Netcode**:
  - `packIntent` / `unpackIntent` give an 8-number tuple.
  - `world.snapshot()` / `world.restore()` give a full deep copy for rollback or reconciliation.
  - Identical inputs produce bit-identical worlds (tested).
  - Every peer must use the same `Tuning` object.
  - Cross-browser determinism of `Math.sin/cos/pow` is not guaranteed, and cable wrapping adds `atan2`, `acos`, `hypot` and `sqrt` to the state, so lockstep assumes one JS engine. Prefer server-authoritative reconciliation over pure lockstep.
  - Snapshots grow with wrapped cables: each pivot adds about 290 bytes of JSON (two bots with one pivot each: +16%).
- **Scoring hooks** via `world.on` / `world.onType`:
  - `ringOut { bot, by, speedMph }`: `by` is the credited attacker or −1.
  - `hit { attacker, target, speedMph, instabilityGain, knockback, shockwave }`.
  - `barrierBreak`.
  - Score multipliers scaled by impact velocity can read `speedMph` directly.
- **Teams**: Section 1 is free-for-all. LB's EMP Cable-Snap has no team check (`isTetheredByEnemy` in `grapple.ts` counts any other bot's cable), so team modes need to add one.
- **Respawns are the mode's call**: `world.respawnBot(id, spawnIndex, resetInstability)`. A rung-out bot stays `out` (frozen, untouchable) until then.
  - A respawn resets every per-bot field to a fresh bot's: heat, every cooldown (EMP, parry, dodge, dash), grapple, mace, rail, hit-stun, pending launch, `launched` and ring-out credit. It also cuts every cable attached to the bot.
  - It keeps only the id, team and chassis, plus Instability when `resetInstability` is false.
  - The bot spawns at rest at the spawn point, facing the spawn's yaw. A new `Bot` field is reset automatically as long as `createBot` sets it.
  - The sandbox drops a pending respawn when the bot is already back in play, so a mode that respawns bots itself gets no second snap-back.
- **Chassis changes**: any code may call `world.setArchetype`. `BotViews` rebuilds that bot's model on the next frame and frees the old one.
- **Useful AI queries**:
  - `world.grappleTarget(id, aimDir)`: what a grapple would hit. Called between ticks, it names exactly what a press on the next tick fires at (rivals as they stand now, which is where the next tick starts them). Inside a tick, `fireGrapple` reads rivals at `prevPos`; `findGrappleTarget`'s last argument (`inStep`) picks which.
  - `computeHit(tuning, attacker, target, impactSpeed, charge)`: threat and damage preview without side effects. `impactSpeed` is in m/s: pass `impactSpeed(tuning, attacker, target)`, which applies the striker-speed rule and the cable exception from 1.2.
  - `defenseAction(world, bot)`: what LB would do now, `'emp'` or `'parry'`.
  - `world.raycast`.
  - Bot fields: `heat`, `overheat`, `parryCooldown`, `grapple.phase`, `grapple.cooldown`, `grapple.queued` (a press is waiting out the cooldown), `grapple.tautTime` (seconds of taut cable since the latch) and `grapple.swept` (radians swung round the cable since the latch; 0.2 s and 0.35 rad make a release a slingshot), `mace.phase`, `hitstun`, `launched` (flying from a launch over `knockOffSpeed`; it breaks barriers).
- **Wrapped cables (AI)**:
  - Orbit `cableSwingCenter(world, bot, out)`, not `grapple.point`: it is the last pivot when the cable is wrapped. The swing radius is `cableFreeLength(world, bot)`.
  - `grapple.pivots.length` and `grapple.fixedLength` say how wound the cable is.
  - A cable can end without an RT release. A wound-out fling releases with `grappleRelease { fling: true }` (a slingshot if the cable was taut for 0.2 s and swung 0.35 rad), and an overflow or a clutch past the range releases with `{ slingshot: false, fling: false }`.
  - Holding RT after a fling does not refire: firing needs a new press. A new press during the cooldown is queued as usual.
- **Core Dunk battery**: not built. The cleanest path is a ball entity using the same sphere-vs-arena collision and tether solver (a grapple onto it is a bot-to-bot style cable).

## Integration contract for Section 3 (art, arenas, VFX, audio)

- **Arenas** are plain data (`ArenaDef` in `src/sim/arena.ts`):
  - Colliders are boxes (with yaw) or vertical cylinders, with `metallic`, `breakable` (with optional `thresholdMph`) and a free-form `tag`.
  - The rest of the def holds `anchors`, `hazards` (forge / coolant volumes), `rails` (polylines), `spawns`, `killY`, `ceilingY` and `blastRadius`.
  - Anything a fast cable can touch must be at least **0.25 m thick**, or a cable moving faster than about 45 m/s can pass through it.
  - Boxes whose horizontal sides differ by at most 1.5× are **posts**: a cable wound round one flings the bot, like a pillar. Longer boxes (walls, platforms) only clutch. Big square boxes count as posts too (a 6 × 6 m platform needs 11.75 m of free cable once wound round it).
  - **Reactor anchors**: the greybox's four reactor anchors sit 0.7 m off the reactor, so an orbit on one winds round the reactor and auto-flings. Measured with the shipped tuning, a Strider 14 m out and 6 m below an anchor, moving round the reactor at 20 or 30 m/s with RT held (24 runs per row):

    | Winch | Wraps | Flings | Time to fling (median) | Fling speed | Cable through the reactor |
    |---|---|---|---|---|---|
    | none | 24 / 24 | 24 | 1.26 s | 47–61 mph | 0 ticks (5130 with wrapping off) |
    | full reel-in | 20 / 24 | 20 | 0.38 s | 61–110 mph | 0 ticks (468 with wrapping off) |

    With no further input after the fling, most of those bots leave the arena within 5 s (15 / 24 without the winch, 20 / 24 with it), so a player must re-grapple. The sim agent's wider sweep (36 orbits) found 10 flings at 41–66 mph without the winch and 0 cable-blocked ticks. Either keep this as the reactor's signature move, or move those anchors farther from the reactor than a typical rope length.
  - `src/arenas/scrapyardGreybox.ts` is the reference layout. `tests/greybox.test.ts` checks that no spawn touches a hazard or collider; copy it for new layouts.
  - Final meshes can replace `ArenaView` as long as colliders match the silhouettes.
- **Bots**: `BotView` is a procedural placeholder.
  - Swap in Blender meshes and keep the hooks: `instability` stage thresholds (50 / 100 / 150), `heat` and `overheat` for thruster colour, `parryTimer`, `invuln`, `mace.pos` / `mace.phase` / `mace.charge`, `grapple.phase` / `point` / `hookPos`.
  - A wrapped cable is drawn from `cablePolyline(arena, bot, from, to, out, maxPts)` (allocation-free; `BotViews` passes the arena to each `BotView`). The real cable can reuse it.
  - The mace hangs from `handPoint()` (right side).
  - `BotView.dispose(parent)` frees the view's geometries and materials. Keep that when real meshes replace it, but do not dispose assets shared between views (refcount them or skip them).
- **VFX and audio** subscribe to the same events:
  - `hit` (`point`, unit launch `dir`, `speedMph`)
  - `clash`, `parry`, `cableSnap`, `barrierBreak` (`point`, `normal`)
  - `wallImpact`, `grappleFire` / `Latch` / `Miss` / `Release` (`fling` for a wound-out fling), `cableWrap` (`point`, `wrapped`), `jet`, `dodge`. A hook that strikes cover mid-flight emits `grappleLatch` at the strike point with `targetBot` −1 (metal) or `grappleMiss` (anything else), and leaves `grapple.hookPos` at the strike point.
  - `overheat`, `coolantVent`, `forgeBoost`, `railStart` / `railEnd`, `ringOut`
  - `src/render/fx.ts` and `sfx.ts` are fixed-cost placeholders that show the wiring.
  - `fx.ts`, `botView.ts` and `hud.ts` keep their per-frame paths allocation-free with scratch objects; replacements should do the same.
- **Look** (visual-direction pass, merged with Section 3's GLB bots, textures and arenas): shared materials and post live in `src/render/materials.ts`, `environment.ts`, `postprocessing.ts` and `backdrop.ts`.
  - Armour uses `metal()` / `applyMetalFinish()`: metalness 0.85–0.95, roughness 0.18–0.40, an optional Fresnel rim (cyan `#38BDF8` or amber `#FF7A1A`) and a soft knee that keeps lit surfaces just under luminance 1.0. `botModels.ts` applies the same finish to the GLB hull materials at load; the GLB visor, core and thruster materials keep their authored emissive.
  - Bloom threshold is 1.0 on a half-float 4× MSAA target, so only colours pushed above it bloom: arena glow, sparks and aviation lights built with `GLOW`, and a bot's emissive finishes by their role's luminance (`GLOW_LUM` with `glowLum()`). On a bot only the visor, the thruster nozzles and an exposed reactor core bloom; coolant and plasma trim and the plumes glow just under the threshold. A new glowing bot part picks one of those finishes; anything else should use `metal()`.
  - Reflections come from a PMREM-baked studio environment (`createEnvironment`), built once at startup and shared by every arena.
  - Distant megastructures use their own reduced haze (`HAZE`), so they stay visible through `FogExp2`.
  - The tuning panel has a `Selective bloom` toggle for comparison and for weak GPUs.
- **Budget today** (bloom off, start view): Orbital Scrapyard 462 draw calls and 95k triangles, Turbine Towers 287 and 102k, Gauntlet 416 and 72k, plus about 10 full-screen bloom passes. Most draw calls are the multi-material GLB bots. Final art should instance repeated props (barges, rails, debris) to keep a laptop at 60 fps.

## Not done yet / next steps

- Cable wrapping: the open items are listed under *Not handled* in 1.1, and the reactor anchors' auto-fling needs a design call (Section 3 above).
- A rebinding UI. Bindings are data in `src/input/bindings.ts`.
- Per-bot Instability-stage debris (detachable plates) waits on the Section 3 meshes.
- Feel tuning on real hardware with a pad: all numbers above are first-pass, and the tuning panel's "Copy tuning JSON" button exports changes.

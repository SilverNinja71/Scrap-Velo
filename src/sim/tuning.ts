/**
 * Global tunables for Section 1 systems. Everything here is plain data so the
 * debug panel can edit it live and so a match can ship a frozen copy to every
 * peer (netcode needs identical tuning on all machines).
 *
 * Per-chassis differences live in archetypes.ts as multipliers on these values.
 */
export interface Tuning {
  movement: {
    gravity: number;
    groundAccel: number;
    /** No-input stopping rate at walking speed (1/s). */
    groundFriction: number;
    /** Speed bleed on the ground above top speed (1/s). */
    groundSkid: number;
    airAccel: number;
    /** Quadratic drag coefficient (a = k * v^2). */
    airDragQuadratic: number;
    airDragLinear: number;
    jumpSpeed: number;
    jumpHeat: number;
    jetBurstUp: number;
    jetBurstSide: number;
    /** Heat % of the one air-jump (jet burst) a bot gets per airtime. */
    jetBurstHeat: number;
    /**
     * Holding Space in the air climbs at this speed (m/s, times the chassis jetMult), not faster: the thrust
     * (jetClimbAccel) only works until the climb speed is reached, then holds it.
     */
    jetClimbSpeed: number;
    /** Thrust while climbing slower than jetClimbSpeed, or braking a fall (m/s², times jetMult). */
    jetClimbAccel: number;
    jetHoldHeatPerSec: number;
    /** Hold the jet this long after a burst before sustained thrust kicks in. */
    jetHoldDelay: number;
    /**
     * Thin air under the ceiling: thruster lift (the climb, the air-jump and a boost's upward part) fades out
     * from this far below the arena's ceilingY (m) ...
     */
    thinAirStart: number;
    /** ... to nothing this far below it, so only a launch can carry a bot out of the top. */
    thinAirEnd: number;
    dashSpeed: number;
    dashMinSpeedAlongAim: number;
    dashHeat: number;
    dashCooldown: number;
    /**
     * Quick-boost (Shift): velocity along the boost direction is raised to at least this (m/s), times the
     * chassis boostMult. The direction is the stick (tilted up by boostClimb if Space is pressed with it), the
     * soft-lock target's lead point (locked, with the stick neutral or toward the target), or else the aim.
     */
    boostSpeed: number;
    /** Heat % per quick-boost, flat (not scaled by the chassis heat ceiling): four boosts from cold stall you. */
    boostHeat: number;
    boostCooldown: number;
    /**
     * A press made up to this long (s) before the cooldown ends fires as it ends (a fast double-tap, or a
     * press made during a hit-stop, which the cooldown waits out) instead of being lost.
     */
    boostBuffer: number;
    /** Seconds after a quick-boost with less drag and gravity, during which a ram counts as a boost-ram. */
    boostWindow: number;
    /** Share of the velocity across the boost direction that a quick-boost keeps (the rest snaps to it). */
    boostKeepPerp: number;
    /** Upward tilt of a stick boost when Space is pressed on the same tick (0 = flat, 1 = 45°). */
    boostClimb: number;
    /** Gravity scale inside the boost window. */
    boostGravityScale: number;
    /** Air drag scale inside the boost window (there is no ground skid in it), so the burst carries. */
    boostDragScale: number;
    /** After the window, the burst settles back to cruise speed at this rate (m/s², along the boost) ... */
    boostSettle: number;
    /** ... cruise being this share of the chassis' top run speed: a boost is a burst, not a launch. */
    boostCruiseOverRun: number;
    /** A soft-locked boost aims at the target's lead point within this range (m) ... */
    boostLockRange: number;
    /** ... when the stick is neutral or within this angle (°) of the bearing to the target. */
    boostLockConeDeg: number;
    /** Share of the gravity drop over the lead time that a locked boost aims above the target. */
    boostLockGravComp: number;
    /** Reduced control during hit-stun (fraction of normal air accel). */
    hitstunControl: number;
  };
  grapple: {
    range: number;
    hookSpeed: number;
    snapConeDeg: number;
    /** A snap target this close to the reticle beats a direct surface hit. */
    snapPriorityDeg: number;
    minLength: number;
    reelInSpeed: number;
    reelOutSpeed: number;
    /** XPBD compliance (m/N-ish). 0 = perfectly rigid cable. */
    compliance: number;
    /** Fraction of radial kinetic energy converted into orbit on latch. */
    latchConversion: number;
    releaseBoost: number;
    releaseBoostMinSpeed: number;
    /**
     * Seconds the cable must have been taut since the latch for a release to count as a slingshot (boost
     * and low-drag window). Keeps a latch-and-let-go tap from being free, heat-free propulsion; short enough
     * that a quick hook-turn round a post still counts.
     */
    slingshotMinTaut: number;
    /**
     * Radians the bot must have swung round the cable since the latch (grapple.swept) for a release to
     * count as a slingshot. A held pendulum from horizontal to the bottom sweeps 1.57 and a hook-turn round
     * a post about that, and a run-and-reel swing about 0.4. Re-latching one anchor every 0.2 s to farm the boost
     * sweeps less, and the low-drag window share stops chained releases stacking.
     */
    slingshotMinSweep: number;
    /**
     * Seconds of reduced drag after a slingshot. A slingshot released while the last one's window is still
     * open gets only the boost share the window has run down (1 − left / window), so chained releases
     * cannot stack the boost faster than real swings allow.
     */
    slingshotWindow: number;
    slingshotDragScale: number;
    cooldown: number;
    /**
     * Cable wrapping master switch (cableWrap.ts): a latched cable bends round box edges and faces and
     * round cylinder sides and rims instead of passing through them. false gives the straight cable,
     * bit-identical to the game before wrapping existed.
     */
    wrap: boolean;
    /** Least free cable (m) left next to the bot past a box-edge or rim bend; the winch stops there. */
    wrapMinFree: number;
    /**
     * Wound round a pillar or post, the free cable next to the bot is held at
     * pillar radius + bot radius + this margin (m): enough room for a tangential fling to clear it.
     */
    wrapFlingMargin: number;
    /**
     * Tetherball: a static cable wound out round a cylinder or a square post at releaseBoostMinSpeed or
     * more releases on its own, with the bot's velocity turned tangential (speed kept) and a normal
     * slingshot release (grappleRelease.fling). Slower winds, edges, rims and bot-to-bot cables clutch
     * instead (pay out to hold the free length). false: always clutch (a playtest switch).
     */
    wrapAutoFling: boolean;
    /**
     * Wrapped static cables keep orbit speed: the taut projection gives back the share of the removed
     * radial speed that one tick of rotation makes, never more than was removed (energy-safe).
     * Straight cables are unaffected.
     */
    wrapKeepOrbitSpeed: boolean;
  };
  combat: {
    /**
     * Share of the target's own speed a strike is credited with (see combat.ts impactSpeed). Impact speed
     * is min(|vA − vB|, |vA| + this · |vB|), so a standing swing at a diver only gets a sliver of the
     * diver's speed, while a chase at equal speeds still barely nudges. Not applied between two bots joined
     * by a latched grapple: they score the full |vA − vB|.
     */
    targetSpeedCredit: number;
    /** Below this impact speed (mph) a hit barely registers. */
    minimalHitMph: number;
    minimalHitInstability: number;
    instabilityScale: number;
    instabilityExponent: number;
    knockbackBase: number;
    knockbackPerMph: number;
    /** How strongly current Instability % amplifies knockback. */
    knockbackGrowth: number;
    minimalKnockbackMax: number;
    /**
     * A hit or shockwave push faster than this (m/s) knocks the target off its grapple and rail and
     * cancels its swing on contact. Lighter ones still move it once the launch lands.
     */
    knockOffSpeed: number;
    launchLift: number;
    spikeThresholdY: number;
    hitstopAt80Mph: number;
    hitstopMin: number;
    hitstopMax: number;
    hitstunPerMps: number;
    hitstunMax: number;
    shockwaveMph: number;
    shockwaveRadius: number;
    shockwaveKnockback: number;
    shockwaveInstability: number;
    tapSwingBonusMph: number;
    chargeSwingBonusMph: number;
    maxCharge: number;
    chargeInstabilityBonus: number;
    chargeKnockbackBonus: number;
    swingRecovery: number;
    meleeAssistRange: number;
    clashMinClosingSpeed: number;
    clashHitstop: number;
    clashPush: number;
    killCreditWindow: number;
    bodyRestitution: number;
    wallBounceRestitution: number;
    wallBounceMinSpeed: number;
    /**
     * A launch is spent once the bot is on the ground, out of hit-stun and no faster than this multiple of
     * its own top run speed: it is running on its own power again, so it no longer breaks barriers or
     * bounces off walls. A real launch skidding along the floor faster than that stays launched.
     */
    launchSpentRunFactor: number;
    /**
     * Boost-ram: two bodies touching where one drives into the other at least this fast (m/s, along the
     * contact normal) can score a hit from the rammer's momentum (combat.ts resolveRamContacts) ...
     */
    ramMinSpeed: number;
    /** ... if it is boosting (window or settle) or going this many times its top run speed (running is a bump) ... */
    ramSpeedOverRun: number;
    /** ... and the impact speed (closing speed, see computeRam) is at least this (m/s). */
    ramMinImpact: number;
    /** Longest hit-stop a ram freezes for (Game Feel spec: 60 ms for heavy 80+ mph rams; clashes 80 ms). */
    ramHitstopMax: number;
    /** Extra impact speed (mph) while the rammer's quick-boost window is open. */
    ramBoostBonusMph: number;
    /** After a ram or a boost-clash, the bot cannot ram again for this long (s). */
    ramCooldown: number;
    /** Both bots driving in at >= this share of the faster one's speed is a head-on Boost-Clash. */
    ramClashRatio: number;
  };
  defense: {
    parryWindow: number;
    parryMissCooldown: number;
    parrySuccessCooldown: number;
    parryRecoil: number;
    counterWindow: number;
    counterSnapConeDeg: number;
    attackerStagger: number;
    empWinchStun: number;
    empCooldown: number;
    dodgeHeat: number;
    dodgeBrake: number;
    dodgeBrakeInHitstun: number;
    dodgeSpeed: number;
    dodgeInvuln: number;
    dodgeCooldown: number;
  };
  heat: {
    /** Passive cooling pauses this long after any heat gain (s). */
    coolDelay: number;
    overheatStall: number;
    heatAfterStall: number;
    forgeLift: number;
    forgeBoost: number;
    forgeSpeedCap: number;
    forgeHeatPerSec: number;
    /**
     * Coolant vents heat every tick, but while a bot stays inside it raises
     * `coolantVent` (a VFX burst and a hiss) only each time this much heat (%)
     * has been vented. Entry and a cancelled stall always raise it.
     */
    coolantVentStep: number;
    railSnapRadius: number;
    railTargetSpeed: number;
    railAccel: number;
    railHeatPerSec: number;
    railMinEntrySpeed: number;
    railJumpOff: number;
    /** Push (m/s) along the stick on a rail jump: the stick is otherwise ignored while grinding. */
    railJumpSide: number;
    railReattachDelay: number;
  };
  arena: {
    barrierBreakMph: number;
    barrierRequiresLaunch: boolean;
    barrierSpeedKept: number;
  };
}

export function defaultTuning(): Tuning {
  return {
    movement: {
      gravity: 22,
      groundAccel: 70,
      groundFriction: 6,
      groundSkid: 1.2,
      airAccel: 24,
      airDragQuadratic: 0.0024,
      airDragLinear: 0.04,
      jumpSpeed: 11,
      jumpHeat: 4,
      jetBurstUp: 9,
      jetBurstSide: 8,
      jetBurstHeat: 14,
      jetClimbSpeed: 14,
      jetClimbAccel: 60,
      jetHoldHeatPerSec: 24,
      jetHoldDelay: 0.18,
      thinAirStart: 30,
      thinAirEnd: 10,
      dashSpeed: 18,
      dashMinSpeedAlongAim: 24,
      dashHeat: 16,
      dashCooldown: 0.35,
      boostSpeed: 30,
      boostHeat: 25,
      boostCooldown: 0.3,
      boostBuffer: 0.15,
      boostWindow: 0.35,
      boostKeepPerp: 0.6,
      boostClimb: 0.6,
      boostGravityScale: 0.1,
      boostDragScale: 0.35,
      boostSettle: 30,
      boostCruiseOverRun: 1.1,
      boostLockRange: 60,
      boostLockConeDeg: 60,
      boostLockGravComp: 0.6,
      hitstunControl: 0.2,
    },
    grapple: {
      range: 46,
      hookSpeed: 220,
      snapConeDeg: 12,
      snapPriorityDeg: 6,
      minLength: 2.5,
      reelInSpeed: 15,
      reelOutSpeed: 10,
      compliance: 0.00002,
      latchConversion: 0.6,
      releaseBoost: 4,
      releaseBoostMinSpeed: 14,
      slingshotMinTaut: 0.2,
      slingshotMinSweep: 0.35,
      slingshotWindow: 0.6,
      slingshotDragScale: 0.25,
      cooldown: 0.2,
      wrap: true,
      wrapMinFree: 3.5,
      wrapFlingMargin: 0.5,
      wrapAutoFling: true,
      wrapKeepOrbitSpeed: true,
    },
    combat: {
      targetSpeedCredit: 0.15,
      minimalHitMph: 15,
      minimalHitInstability: 1,
      instabilityScale: 0.9,
      instabilityExponent: 1.6,
      knockbackBase: 2,
      knockbackPerMph: 0.22,
      knockbackGrowth: 1.1,
      minimalKnockbackMax: 3.5,
      knockOffSpeed: 15,
      launchLift: 0.35,
      spikeThresholdY: -0.6,
      hitstopAt80Mph: 0.06,
      hitstopMin: 0.02,
      hitstopMax: 0.12,
      hitstunPerMps: 0.012,
      hitstunMax: 0.8,
      shockwaveMph: 80,
      shockwaveRadius: 7,
      shockwaveKnockback: 16,
      shockwaveInstability: 3,
      tapSwingBonusMph: 4,
      chargeSwingBonusMph: 16,
      maxCharge: 1,
      chargeInstabilityBonus: 0.5,
      chargeKnockbackBonus: 0.35,
      swingRecovery: 0.25,
      meleeAssistRange: 2.5,
      clashMinClosingSpeed: 12,
      clashHitstop: 0.08,
      clashPush: 14,
      killCreditWindow: 8,
      bodyRestitution: 0.2,
      wallBounceRestitution: 0.45,
      wallBounceMinSpeed: 12,
      launchSpentRunFactor: 1.1,
      ramMinSpeed: 12,
      ramSpeedOverRun: 1.265,
      ramMinImpact: 8,
      ramHitstopMax: 0.06,
      ramBoostBonusMph: 10,
      ramCooldown: 0.3,
      ramClashRatio: 0.6,
    },
    defense: {
      parryWindow: 0.3,
      parryMissCooldown: 4,
      parrySuccessCooldown: 0.5,
      parryRecoil: 0.5,
      counterWindow: 0.6,
      counterSnapConeDeg: 35,
      attackerStagger: 0.4,
      empWinchStun: 1.5,
      empCooldown: 3,
      dodgeHeat: 25,
      dodgeBrake: 0.35,
      dodgeBrakeInHitstun: 0.5,
      dodgeSpeed: 17,
      dodgeInvuln: 0.15,
      dodgeCooldown: 0.5,
    },
    heat: {
      coolDelay: 0.35,
      overheatStall: 2,
      heatAfterStall: 40,
      forgeLift: 55,
      forgeBoost: 20,
      forgeSpeedCap: 46,
      forgeHeatPerSec: 45,
      coolantVentStep: 25,
      railSnapRadius: 2.5,
      railTargetSpeed: 42,
      railAccel: 25,
      railHeatPerSec: 40,
      railMinEntrySpeed: 5,
      railJumpOff: 10,
      railJumpSide: 6,
      railReattachDelay: 0.5,
    },
    arena: {
      barrierBreakMph: 65,
      barrierRequiresLaunch: true,
      barrierSpeedKept: 0.85,
    },
  };
}

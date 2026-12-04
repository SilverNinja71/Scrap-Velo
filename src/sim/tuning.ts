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
    jetBurstHeat: number;
    jetHoldAccel: number;
    jetHoldHeatPerSec: number;
    /** Hold the jet this long after a burst before sustained thrust kicks in. */
    jetHoldDelay: number;
    dashSpeed: number;
    dashMinSpeedAlongAim: number;
    dashHeat: number;
    dashCooldown: number;
    /** Reduced control while launched (fraction of normal air accel). */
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
    slingshotWindow: number;
    slingshotDragScale: number;
    cooldown: number;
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
      jetHoldAccel: 30,
      jetHoldHeatPerSec: 28,
      jetHoldDelay: 0.18,
      dashSpeed: 18,
      dashMinSpeedAlongAim: 24,
      dashHeat: 16,
      dashCooldown: 0.35,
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
      slingshotWindow: 0.6,
      slingshotDragScale: 0.25,
      cooldown: 0.2,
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
      hitstopMin: 1 / 60,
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

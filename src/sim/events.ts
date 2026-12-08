import type { Vector3 } from 'three';

/**
 * Everything the simulation reports outward. Game modes (scoring, ring-out
 * credit), VFX, audio, HUD and camera juice all subscribe to these instead of
 * reaching into bot state. Vectors are copies owned by the event.
 */
export type SimEvent =
  | { type: 'grappleFire'; bot: number; targetBot: number; point: Vector3 }
  | { type: 'grappleLatch'; bot: number; targetBot: number; point: Vector3; length: number }
  | { type: 'grappleMiss'; bot: number }
  /**
   * A latched cable ended with the bot keeping its velocity: RT let go, or the sim let go for it.
   * `slingshot`: the boost and low-drag window were granted (a real swing). `fling`: a tetherball
   * release, the cable wound out round a pillar or post (cableWrap.ts); false for every other release.
   * Releases the player did not ask for that are not flings (range overflow, knock-offs, barrier breaks,
   * ring-outs) never slingshot.
   */
  | { type: 'grappleRelease'; bot: number; speedMph: number; slingshot: boolean; fling: boolean }
  /**
   * A latched cable bent round (`wrapped` true) or came off (false) a piece of arena geometry, once per
   * pivot (cableWrap.ts). `point` is where the cable touches it; `collider` is the collider's id.
   */
  | { type: 'cableWrap'; bot: number; collider: number; point: Vector3; wrapped: boolean }
  | { type: 'maceSwing'; bot: number; charge: number }
  | {
      type: 'hit';
      /** What landed it: a boost-ram (body contact) or the (unbound) kinetic mace. */
      source: 'ram' | 'mace';
      attacker: number;
      target: number;
      point: Vector3;
      /** Unit launch direction. */
      dir: Vector3;
      speedMph: number;
      instabilityGain: number;
      /** Target's Instability % after the hit. */
      instability: number;
      /**
       * Launch strength in m/s, applied as a velocity change when the freeze ends: a target at rest
       * leaves at this speed, and no target's velocity changes by more than twice it (see combat.ts
       * applyLaunch).
       */
      knockback: number;
      /** Hit-stop seconds applied to both bots. */
      hitstop: number;
      shockwave: boolean;
      charge: number;
    }
  | { type: 'shockwave'; source: number; point: Vector3; radius: number; affected: number[] }
  /** Two live mace swings meeting, or two bots boost-ramming head-on (`ram`): both freeze and bounce apart. */
  | { type: 'clash'; a: number; b: number; point: Vector3; hitstop: number; ram: boolean }
  | { type: 'parry'; defender: number; attacker: number; point: Vector3 }
  | { type: 'parryWhiff'; bot: number }
  | { type: 'cableSnap'; defender: number; attacker: number; point: Vector3 }
  /** Thrusters: a ground jump, an air-jump burst, a Shift quick-boost, or the (unbound) dash along aim. */
  | { type: 'jet'; bot: number; kind: 'jump' | 'burst' | 'boost' | 'dash' }
  | { type: 'dodge'; bot: number; dir: Vector3 }
  | { type: 'overheat'; bot: number }
  | { type: 'overheatRecover'; bot: number }
  | { type: 'coolantVent'; bot: number; heatVented: number }
  | { type: 'forgeBoost'; bot: number }
  | { type: 'railStart'; bot: number; rail: number }
  | { type: 'railEnd'; bot: number; rail: number; speedMph: number }
  | { type: 'wallImpact'; bot: number; point: Vector3; normal: Vector3; speedMph: number }
  | { type: 'barrierBreak'; barrier: number; bot: number; point: Vector3; normal: Vector3; speedMph: number }
  | { type: 'ringOut'; bot: number; by: number; point: Vector3; speedMph: number };

export type SimEventType = SimEvent['type'];
export type SimEventOf<T extends SimEventType> = Extract<SimEvent, { type: T }>;

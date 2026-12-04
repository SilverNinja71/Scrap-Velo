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
  | { type: 'grappleRelease'; bot: number; speedMph: number; slingshot: boolean }
  | { type: 'maceSwing'; bot: number; charge: number }
  | {
      type: 'hit';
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
       * Launch strength in m/s: the velocity change this hit adds when the freeze ends (a target at
       * rest leaves at this speed; see combat.ts applyLaunch).
       */
      knockback: number;
      /** Hit-stop seconds applied to both bots. */
      hitstop: number;
      shockwave: boolean;
      charge: number;
    }
  | { type: 'shockwave'; source: number; point: Vector3; radius: number; affected: number[] }
  | { type: 'clash'; a: number; b: number; point: Vector3; hitstop: number }
  | { type: 'parry'; defender: number; attacker: number; point: Vector3 }
  | { type: 'parryWhiff'; bot: number }
  | { type: 'cableSnap'; defender: number; attacker: number; point: Vector3 }
  | { type: 'jet'; bot: number; kind: 'jump' | 'burst' | 'dash' }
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

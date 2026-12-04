/**
 * Public surface of the Section 1 simulation. Game modes, AI, netcode and the
 * renderer should import from here rather than from individual files.
 */
export * from './constants';
export * from './tuning';
export * from './archetypes';
export * from './intent';
export * from './events';
export * from './arena';
export * from './bot';
export { computeHit, defenseAction, impactSpeed, launchDirection, ringOutCredit } from './combat';
export { findGrappleTarget, grappleRange, muzzle, anchorOf, isTetheredByEnemy, type GrappleTarget } from './grapple';
export { World, type WorldSnapshot } from './world';

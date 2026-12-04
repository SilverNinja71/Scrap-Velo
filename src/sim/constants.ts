/**
 * Simulation-wide constants. Units: metres, seconds, kilograms (relative mass).
 * Speeds shown to players are in mph, so every speed threshold in the design doc
 * is written in mph and converted here.
 */

/** Fixed simulation rate. 120 Hz keeps tethers stiff and mace sweeps from tunnelling. */
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

export const MPS_TO_MPH = 2.23694;
export const MPH_TO_MPS = 1 / MPS_TO_MPH;

export const mph = (v: number): number => v * MPH_TO_MPS;
export const toMph = (metresPerSecond: number): number => metresPerSecond * MPS_TO_MPH;

/** Converts seconds to whole ticks (at least 1 for any positive duration). */
export const ticks = (seconds: number): number => (seconds <= 0 ? 0 : Math.max(1, Math.round(seconds * TICK_RATE)));

/**
 * Absolute speed cap. 75 m/s moves 0.625 m per tick, less than the thinnest
 * collider half-thickness plus the smallest bot radius, so nothing tunnels.
 */
export const HARD_SPEED_CAP = 75;

export const NO_BOT = -1;

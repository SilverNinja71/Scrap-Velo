/**
 * Heat readout bands shared by the thruster nozzles and plumes and the HUD heat bar (Game Feel: Diegetic HUD):
 * cyan below 50 %, amber from 50 %, red from 85 % (flickering). While the thrusters are stalled the nozzles go
 * dark (`stalled` is gunmetal) and the HUD bar instead shows a full, flashing red alarm with the stall countdown.
 */
export type HeatBand = 'cool' | 'warm' | 'hot' | 'stalled';

export const HEAT_WARM = 50;
export const HEAT_HOT = 85;

export const HEAT_BAND_COLOR: Record<HeatBand, number> = {
  cool: 0x00e5ff,
  warm: 0xffb000,
  hot: 0xff2a2a,
  stalled: 0x3a414c,
};

/** `heat` in %, `overheat` the stall seconds left (bot.heat, bot.overheat). */
export function heatBand(heat: number, overheat: number): HeatBand {
  if (overheat > 0) return 'stalled';
  return heat >= HEAT_HOT ? 'hot' : heat >= HEAT_WARM ? 'warm' : 'cool';
}

/**
 * Flicker for the red band: a fast, irregular 0.75–1 multiplier from a running clock (seconds). Shallow enough
 * that a focal-luminance nozzle (GLOW_LUM.focal 1.6) still blooms at the flicker's dimmest (1.2).
 */
export function heatFlicker(time: number): number {
  return 0.875 + 0.125 * Math.sin(time * 47) * Math.sin(time * 13 + 1.3);
}

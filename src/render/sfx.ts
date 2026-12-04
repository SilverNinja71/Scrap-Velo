import type { SimEvent } from '../sim/events';

/**
 * Placeholder synthesized cues so impacts can be judged by ear during
 * tuning (layered metallic clang + sub-drop). Section 3.3 replaces these with
 * the real sound design; event hooks stay the same.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  volume = 0.5;

  /**
   * Must be called from a user gesture (keydown, pointerdown, click; a
   * gamepad button is not one). Cheap and idempotent, so the shell calls it on
   * every gesture: it makes the one context, or resumes it if the browser or
   * OS suspended it.
   */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state !== 'running') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 8;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 0.5;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Sound is playing: a context exists and is running. */
  get unlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private tone(freq: number, endFreq: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(dur: number, gain: number, freq: number, q = 1): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  handle(e: SimEvent, isPlayerInvolved: (...ids: number[]) => boolean): void {
    if (!this.ctx || !this.master) return;
    const near = (...ids: number[]) => (isPlayerInvolved(...ids) ? 1 : 0.45);
    switch (e.type) {
      case 'hit': {
        const s = Math.min(1, e.speedMph / 100);
        const v = near(e.attacker, e.target);
        this.tone(900 + 600 * s, 300, 0.25 + 0.2 * s, 0.25 * v, 'square');
        this.tone(1750, 1200, 0.35, 0.08 * v, 'triangle', 0.005);
        this.tone(120 + 40 * s, 35, 0.3 + 0.4 * s, 0.6 * s * v);
        this.hiss(0.12 + 0.1 * s, 0.4 * v, 2500, 0.8);
        break;
      }
      case 'clash':
        this.tone(2200, 1900, 0.6, 0.18, 'triangle');
        this.tone(1450, 1300, 0.7, 0.15, 'triangle');
        this.tone(90, 40, 0.4, 0.5);
        break;
      case 'parry':
        this.tone(600, 1800, 0.18, 0.2, 'sawtooth');
        break;
      case 'cableSnap':
        this.hiss(0.25, 0.4, 5000, 3);
        this.tone(300, 60, 0.25, 0.2, 'square');
        break;
      case 'grappleFire':
        if (isPlayerInvolved(e.bot)) this.hiss(0.08, 0.15, 3500, 2);
        break;
      case 'grappleLatch':
        if (isPlayerInvolved(e.bot)) this.tone(1400, 700, 0.07, 0.15, 'square');
        break;
      case 'grappleRelease':
        // A wound-out fling is a slingshot to the player even when the boost gate held it back.
        if (isPlayerInvolved(e.bot) && (e.slingshot || e.fling)) this.hiss(0.25, 0.2, 900, 0.7);
        break;
      case 'cableWrap':
        // Short metallic tick as the cable bites onto an edge (nothing when it comes off).
        if (e.wrapped && isPlayerInvolved(e.bot)) this.tone(2600, 1700, 0.04, 0.08, 'triangle');
        break;
      case 'jet':
        if (isPlayerInvolved(e.bot)) this.hiss(e.kind === 'dash' ? 0.3 : 0.18, 0.25, e.kind === 'dash' ? 600 : 1100, 0.6);
        break;
      case 'dodge':
        if (isPlayerInvolved(e.bot)) this.hiss(0.2, 0.3, 1800, 1.2);
        break;
      case 'overheat':
        if (isPlayerInvolved(e.bot)) {
          this.tone(880, 880, 0.12, 0.15, 'square');
          this.tone(660, 660, 0.12, 0.15, 'square', 0.15);
        }
        break;
      case 'coolantVent':
        if (isPlayerInvolved(e.bot)) this.hiss(0.5, 0.3, 4000, 0.5);
        break;
      case 'barrierBreak':
        this.hiss(0.5, 0.6, 700, 0.6);
        this.tone(70, 30, 0.6, 0.7);
        break;
      case 'wallImpact':
        this.tone(220, 80, 0.15, 0.2 * Math.min(1, e.speedMph / 60) * near(e.bot), 'square');
        break;
      case 'ringOut':
        this.tone(200, 30, 1.2, 0.5);
        this.hiss(0.8, 0.3, 400, 0.5);
        break;
      default:
        break;
    }
  }
}

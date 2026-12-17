import type { SimEvent } from '../sim/events';

/**
 * Multi-bus layered Web Audio engine (Section 3.3):
 * - Bus routing: Master (limiter) <- SFX_Impacts, SFX_Movement, SFX_Ambience, VO_Announcer, Music
 * - Automatic sidechain ducking on 80+ mph heavy impacts and barrier shatters
 * - +/- 4% pitch jitter so repeated metallic clangs never sound robotic
 * - Drop-in offline ElevenLabs WAV/OGG buffer hook (`loadAudioCue`) with zero-latency synth fallback
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private impactBus: GainNode | null = null;
  private moveBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private voBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  volume = 0.55;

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
    if (comp.threshold) comp.threshold.value = -8;
    if (comp.knee) comp.knee.value = 6;
    if (comp.ratio) comp.ratio.value = 10;
    if (comp.attack) comp.attack.value = 0.003;
    if (comp.release) comp.release.value = 0.14;

    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(this.ctx.destination);

    this.impactBus = this.makeBus(1.0);
    this.moveBus = this.makeBus(0.75);
    this.ambienceBus = this.makeBus(0.55);
    this.voBus = this.makeBus(0.95);
    this.musicBus = this.makeBus(0.6);

    const len = this.ctx.sampleRate * 0.6;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private makeBus(gain: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = gain;
    g.connect(this.master!);
    return g;
  }

  /** Sound is playing: a context exists and is running. */
  get unlocked(): boolean {
    return this.ctx?.state === 'running';
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Optional offline loader for drop-in ElevenLabs WAV/OGG cues placed under `public/audio/`. */
  async loadAudioCue(id: string, url: string): Promise<boolean> {
    if (!this.ctx || typeof fetch !== 'function') return false;
    try {
      const res = await fetch(url);
      if (!res.ok) return false;
      const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
      this.buffers.set(id, buf);
      return true;
    } catch {
      return false;
    }
  }

  private playBuffer(id: string, bus: GainNode, gain = 1, pitchJitter = 0.04): boolean {
    const buf = this.buffers.get(id);
    if (!buf || !this.ctx) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(bus);
    src.start();
    return true;
  }

  /** Briefly ducks Ambience & Music during 80+ mph heavy impacts for sub-bass clarity. */
  private duckForImpact(holdSec = 0.16): void {
    if (!this.ctx || !this.ambienceBus || !this.musicBus) return;
    const t = this.ctx.currentTime;
    for (const [bus, base] of [
      [this.ambienceBus, 0.55],
      [this.musicBus, 0.6],
    ] as const) {
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(bus.gain.value, t);
      bus.gain.linearRampToValueAtTime(base * 0.58, t + 0.02);
      bus.gain.linearRampToValueAtTime(base, t + holdSec + 0.22);
    }
  }

  private jitter(): number {
    return 0.96 + Math.random() * 0.08;
  }

  private tone(
    bus: GainNode,
    freq: number,
    endFreq: number,
    dur: number,
    gain: number,
    type: OscillatorType = 'sine',
    delay = 0,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private hiss(bus: GainNode, dur: number, gain: number, freq: number, q = 1): void {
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
    src.connect(f).connect(g).connect(bus);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /** Plays a pre-loaded ElevenLabs announcer cue on VO_Announcer, ducking Music by -6 dB. */
  playAnnouncer(cueId: string): boolean {
    if (!this.ctx || !this.voBus) return false;
    if (this.musicBus) {
      const t = this.ctx.currentTime;
      this.musicBus.gain.cancelScheduledValues(t);
      this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, t);
      this.musicBus.gain.linearRampToValueAtTime(0.3, t + 0.04);
      this.musicBus.gain.linearRampToValueAtTime(0.6, t + 1.1);
    }
    return this.playBuffer(cueId, this.voBus, 1.0, 0);
  }

  /** Metallic armor-plate tear cue when a chassis crosses 50%, 100%, or 150%+ Instability. */
  playPlateShear(stage: 1 | 2 | 3): void {
    if (!this.ctx || !this.impactBus) return;
    if (this.playBuffer('armor_shear', this.impactBus, 0.75)) return;
    const j = this.jitter();
    this.hiss(this.impactBus, 0.22 + stage * 0.05, 0.35, 3200 * j, 1.8);
    this.tone(this.impactBus, (1300 + stage * 220) * j, 420 * j, 0.22, 0.16, 'triangle');
    this.tone(this.impactBus, 460 * j, 110, 0.24, 0.22, 'sawtooth', 0.02);
  }

  handle(e: SimEvent, isPlayerInvolved: (...ids: number[]) => boolean): void {
    if (!this.ctx || !this.impactBus || !this.moveBus || !this.ambienceBus) return;
    const near = (...ids: number[]) => (isPlayerInvolved(...ids) ? 1 : 0.45);
    const j = this.jitter();
    switch (e.type) {
      case 'hit': {
        const s = Math.min(1, e.speedMph / 100);
        const v = near(e.attacker, e.target);
        if (e.speedMph >= 80) this.duckForImpact(0.18);
        const cue = e.speedMph >= 80 ? 'mace_heavy_80mph' : 'mace_light_20mph';
        if (this.playBuffer(cue, this.impactBus, (0.55 + 0.45 * s) * v)) break;
        // Layered metallic clang + resonant harmonic ring + velocity-scaled sub-bass drop.
        this.tone(this.impactBus, (880 + 640 * s) * j, 290 * j, 0.24 + 0.22 * s, 0.26 * v, 'square');
        this.tone(this.impactBus, 1820 * j, 1180 * j, 0.38, 0.11 * v, 'triangle', 0.005);
        this.tone(this.impactBus, (128 + 42 * s) * j, 34, 0.32 + 0.42 * s, 0.65 * s * v, 'sine');
        this.hiss(this.impactBus, 0.12 + 0.12 * s, 0.42 * v, 2600 * j, 0.85);
        break;
      }
      case 'clash':
        this.duckForImpact(0.2);
        if (this.playBuffer('mace_clash', this.impactBus, 0.9)) break;
        this.tone(this.impactBus, 2240 * j, 1880 * j, 0.62, 0.2, 'triangle');
        this.tone(this.impactBus, 1480 * j, 1290 * j, 0.72, 0.16, 'triangle');
        this.tone(this.impactBus, 92 * j, 36, 0.42, 0.55, 'sine');
        break;
      case 'parry':
        if (this.playBuffer('pulse_parry', this.impactBus, 0.85)) break;
        this.tone(this.impactBus, 640 * j, 1920 * j, 0.2, 0.22, 'sawtooth');
        this.tone(this.impactBus, 1280 * j, 2560 * j, 0.26, 0.12, 'triangle', 0.01);
        break;
      case 'cableSnap':
        if (this.playBuffer('emp_cable_snap', this.impactBus, 0.85)) break;
        this.hiss(this.impactBus, 0.26, 0.42, 5200 * j, 3);
        this.tone(this.impactBus, 320 * j, 58, 0.26, 0.22, 'square');
        break;
      case 'grappleFire':
        if (isPlayerInvolved(e.bot)) this.hiss(this.moveBus, 0.09, 0.18, 3600 * j, 2);
        break;
      case 'grappleLatch':
        if (isPlayerInvolved(e.bot)) this.tone(this.moveBus, 1420 * j, 710 * j, 0.08, 0.17, 'square');
        break;
      case 'grappleRelease':
        if (isPlayerInvolved(e.bot) && (e.slingshot || e.fling)) this.hiss(this.moveBus, 0.26, 0.24, 920 * j, 0.7);
        break;
      case 'cableWrap':
        if (e.wrapped && isPlayerInvolved(e.bot)) this.tone(this.moveBus, 2600 * j, 1700 * j, 0.04, 0.09, 'triangle');
        break;
      case 'jet':
        if (isPlayerInvolved(e.bot)) {
          const burst = e.kind === 'boost' || e.kind === 'dash';
          this.hiss(this.moveBus, burst ? 0.3 : 0.18, 0.26, (burst ? 620 : 1120) * j, 0.6);
        }
        break;
      case 'dodge':
        if (isPlayerInvolved(e.bot)) this.hiss(this.moveBus, 0.22, 0.32, 1850 * j, 1.2);
        break;
      case 'forgeBoost':
        if (isPlayerInvolved(e.bot)) {
          this.hiss(this.moveBus, 0.28, 0.28, 800 * j, 0.65);
          this.tone(this.moveBus, 150 * j, 420 * j, 0.24, 0.16, 'sawtooth');
        }
        break;
      case 'railStart':
        if (isPlayerInvolved(e.bot)) {
          this.tone(this.moveBus, 520 * j, 1280 * j, 0.16, 0.14, 'triangle');
          this.hiss(this.moveBus, 0.18, 0.18, 4200 * j, 2.2);
        }
        break;
      case 'overheat':
        if (isPlayerInvolved(e.bot)) {
          this.tone(this.impactBus, 880, 880, 0.12, 0.16, 'square');
          this.tone(this.impactBus, 660, 660, 0.12, 0.16, 'square', 0.15);
          this.hiss(this.moveBus, 0.35, 0.24, 2800, 0.9);
        }
        break;
      case 'coolantVent':
        if (isPlayerInvolved(e.bot)) this.hiss(this.ambienceBus, 0.52, 0.36, 4200 * j, 0.55);
        break;
      case 'barrierBreak':
        this.duckForImpact(0.22);
        if (this.playBuffer('barrier_shatter', this.impactBus, 0.9)) break;
        this.hiss(this.impactBus, 0.52, 0.62, 720 * j, 0.6);
        this.tone(this.impactBus, 74 * j, 28, 0.62, 0.72, 'sine');
        break;
      case 'wallImpact':
        this.tone(this.impactBus, 225 * j, 80, 0.15, 0.22 * Math.min(1, e.speedMph / 60) * near(e.bot), 'square');
        break;
      case 'ringOut':
        this.duckForImpact(0.3);
        this.tone(this.impactBus, 210 * j, 30, 1.25, 0.52, 'sine');
        this.hiss(this.impactBus, 0.8, 0.32, 420, 0.5);
        break;
      default:
        break;
    }
  }
}

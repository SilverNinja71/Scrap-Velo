import { Vector3, type PerspectiveCamera } from 'three';
import { CONTROL_HINTS } from '../input/bindings';
import { ARCHETYPES } from '../sim/archetypes';
import type { Bot } from '../sim/bot';
import { defenseAction } from '../sim/combat';
import { NO_BOT, toMph } from '../sim/constants';
import type { SimEvent } from '../sim/events';
import type { GrappleTarget, GrappleTargetKind } from '../sim/grapple';
import type { World } from '../sim/world';

/**
 * A HUD element that remembers what it last wrote and skips writes that would
 * change nothing. Rewriting the same value still costs: textContent replaces
 * the text node, and any write invalidates style and layout for the frame.
 * Numbers are compared before any string is built, so a steady frame neither
 * touches the DOM nor allocates.
 */
class El {
  private txt: string | null = null;
  private key = NaN;
  private pre = '';
  private suf = '';
  private cls: string | null = null;
  private flags: Record<string, boolean> = {};
  private styles: Record<string, string> = {};
  private nums: Record<string, number> = {};
  private x = NaN;
  private y = NaN;
  private turn = NaN;

  /** `via`: position with the `translate` property (composes with a stylesheet `rotate`) or with `transform`. */
  constructor(
    readonly node: HTMLElement,
    private readonly via: 'translate' | 'transform' = 'transform',
  ) {}

  static create(tag: string, cls: string, parent: HTMLElement, text?: string, via?: 'translate' | 'transform'): El {
    const e = new El(document.createElement(tag), via);
    if (cls) e.className(cls);
    if (text !== undefined) e.text(text);
    parent.appendChild(e.node);
    return e;
  }

  text(v: string): void {
    this.key = NaN;
    if (v === this.txt) return;
    this.txt = v;
    this.node.textContent = v;
  }

  /** Shows `prefix + v.toFixed(digits) + suffix`; the string is only built when the shown value changes. */
  num(v: number, digits: number, prefix = '', suffix = ''): void {
    const scale = POW10[digits];
    const k = Math.round(v * scale);
    if (k === this.key && prefix === this.pre && suffix === this.suf) return;
    this.key = k;
    this.pre = prefix;
    this.suf = suffix;
    this.txt = `${prefix}${(k / scale).toFixed(digits)}${suffix}`;
    this.node.textContent = this.txt;
  }

  className(v: string): void {
    if (v === this.cls) return;
    this.cls = v;
    this.node.className = v;
  }

  /** classList.toggle for elements whose class string is otherwise fixed. */
  toggle(cls: string, on: boolean): void {
    if (this.flags[cls] === on) return;
    this.flags[cls] = on;
    this.node.classList.toggle(cls, on);
  }

  style(prop: string, v: string): void {
    if (this.styles[prop] === v) return;
    this.styles[prop] = v;
    this.node.style.setProperty(prop, v);
  }

  styleNum(prop: string, v: number, digits: number, unit = ''): void {
    const scale = POW10[digits];
    const k = Math.round(v * scale);
    if (this.nums[prop] === k) return;
    this.nums[prop] = k;
    this.node.style.setProperty(prop, `${(k / scale).toFixed(digits)}${unit}`);
  }

  show(on: boolean): void {
    this.style('display', on ? '' : 'none');
  }

  /** Screen position in CSS px (to 0.1 px), plus an optional turn in radians. */
  moveTo(x: number, y: number, turn = 0): void {
    x = Math.round(x * 10) / 10;
    y = Math.round(y * 10) / 10;
    if (x === this.x && y === this.y && turn === this.turn) return;
    this.x = x;
    this.y = y;
    this.turn = turn;
    if (this.via === 'translate') this.node.style.translate = `${x}px ${y}px`;
    else this.node.style.transform = turn ? `translate(${x}px, ${y}px) rotate(${turn}rad)` : `translate(${x}px, ${y}px)`;
  }
}

const POW10 = [1, 10, 100, 1000];

interface Label {
  root: El;
  name: El;
  pct: El;
}

interface Callout {
  el: El;
  pos: Vector3;
  life: number;
}

// Class strings by state, so the per-frame path picks one instead of building it.
const CUES = ['', ' cooling', ' queued'];
const RETICLE: Record<GrappleTargetKind | 'none', string[]> = {
  none: CUES.map((c) => `reticle${c}`),
  bot: CUES.map((c) => `reticle on bot${c}`),
  anchor: CUES.map((c) => `reticle on anchor${c}`),
  surface: CUES.map((c) => `reticle on surface${c}`),
};
const SNAP: Record<GrappleTargetKind, string> = { bot: 'snap bot', anchor: 'snap anchor', surface: 'snap surface' };

const instColor = (i: number) => (i >= 150 ? '#ff2a2a' : i >= 100 ? '#ff5a1f' : i >= 50 ? '#ffb000' : '#f2f4f8');
const labelColor = (i: number) => (i >= 150 ? '#ff2a2a' : i >= 100 ? '#ff5a1f' : i >= 50 ? '#ffb000' : '#f2f4f8');

/**
 * Minimal diegetic-leaning HUD (Overview §8): Instability % in a corner, heat
 * bar, speed, magnetic reticle, cooldown chips, hit callouts and off-screen
 * threat chevrons for rivals diving in above 60 mph. Plain DOM: cheap, crisp
 * at any resolution, no font downloads. Every per-frame write goes through
 * El, so only values that changed reach the DOM.
 */
export class Hud {
  private root: HTMLElement;
  private inst: El;
  private instStage: El;
  private heatFill: El;
  private heatLabel: El;
  private speed: El;
  private speedTag: El;
  /** LB: parry, or EMP while an enemy cable is on you (one button, one chip). */
  private defence: El;
  private dodge: El;
  private winch: El;
  private counter: El;
  private reticle: El;
  private snap: El;
  private feed: HTMLElement;
  private arenaTag: El;
  private help: HTMLElement;
  private lockMark: El;
  private labels: Label[] = [];
  private chevrons: El[] = [];
  private callouts: Callout[] = [];
  private v = new Vector3();
  private v2 = new Vector3();
  /** project()'s result, in CSS px. */
  private px = 0;
  private py = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud', parent);
    const status = el('div', 'hud-status', this.root);
    this.inst = El.create('div', 'hud-inst', status);
    this.instStage = El.create('div', 'hud-inst-stage', status);
    const heat = el('div', 'hud-heat', status);
    this.heatLabel = El.create('div', 'hud-heat-label', heat);
    this.heatFill = El.create('div', 'hud-heat-fill', el('div', 'hud-heat-bar', heat));
    const chipRow = el('div', 'hud-chips', status);
    this.defence = El.create('div', 'chip', chipRow, 'PARRY');
    this.dodge = El.create('div', 'chip', chipRow, 'DODGE');
    this.winch = El.create('div', 'chip', chipRow, 'WINCH');
    this.counter = El.create('div', 'chip ready', chipRow, 'COUNTER-GRAPPLE!');
    this.counter.show(false);

    const spd = el('div', 'hud-speed', this.root);
    this.speed = El.create('div', 'hud-speed-num', spd);
    el('div', 'hud-speed-unit', spd, 'MPH');
    this.speedTag = El.create('div', 'hud-speed-tag', spd);

    this.reticle = El.create('div', 'reticle', this.root);
    // The diamond's 45° turn is the stylesheet's `rotate`, so its position must
    // go in `translate`: an inline transform would be turned with it.
    this.snap = El.create('div', 'snap', this.root, undefined, 'translate');
    this.snap.show(false);
    this.lockMark = El.create('div', 'lockmark', this.root);
    this.lockMark.show(false);
    this.feed = el('div', 'feed', this.root);
    this.arenaTag = El.create('div', 'hud-arena', this.root, 'ORBITAL SCRAPYARD');

    this.help = el('div', 'help', this.root);
    const rows = CONTROL_HINTS.map((h) => `<tr><td>${h.action}</td><td>${h.kbm}</td><td>${h.pad}</td></tr>`).join('');
    this.help.innerHTML = `<h2>Scrap-Velo · Titan Swing</h2>
      <p>Momentum is damage. Grapple-swing, release to slingshot, hit at 80+ mph.</p>
      <table><tr><th>Action</th><th>Mouse &amp; keyboard</th><th>Controller</th></tr>${rows}</table>
      <p class="dim">H help · \` tuning panel · R reset · 1/2/3 chassis · M switch arena · Esc release mouse</p>`;
  }

  setArenaName(name: string): void {
    this.arenaTag.text(name.toUpperCase());
  }

  toggleHelp(force?: boolean): void {
    this.help.classList.toggle('hidden', force === undefined ? !this.help.classList.contains('hidden') : !force);
  }

  handle(e: SimEvent, world: World, playerId: number): void {
    const name = (id: number) => (id === playerId ? 'YOU' : ARCHETYPES[world.bots[id].archetype].displayName.toUpperCase());
    switch (e.type) {
      case 'hit':
        this.callout(e.point, `${Math.round(e.speedMph)} MPH  +${Math.round(e.instabilityGain)}%`, e.speedMph >= 80 ? 'big' : e.speedMph < 15 ? 'small' : '');
        break;
      case 'clash':
        this.callout(e.point, 'CLASH!', 'big');
        break;
      case 'parry':
        this.callout(e.point, 'PARRY!', 'cool');
        break;
      case 'cableSnap':
        this.callout(e.point, 'CABLE SNAP', 'cool');
        break;
      case 'barrierBreak':
        this.pushFeed(`Barrier shattered at ${Math.round(e.speedMph)} mph`);
        break;
      case 'ringOut':
        this.pushFeed(e.by !== NO_BOT ? `RING-OUT! ${name(e.bot)} by ${name(e.by)} · ${Math.round(e.speedMph)} mph` : `RING-OUT! ${name(e.bot)} self-destructed`);
        break;
      case 'overheat':
        if (e.bot === playerId) this.pushFeed('OVERHEAT: thrusters stalled');
        break;
      default:
        break;
    }
  }

  private callout(pos: Vector3, text: string, cls: string): void {
    const c = El.create('div', cls ? `callout ${cls}` : 'callout', this.root, text);
    c.show(false); // placed by the next update()
    this.callouts.push({ el: c, pos: pos.clone(), life: 1.1 });
  }

  pushFeed(text: string): void {
    const line = el('div', 'feed-line', this.feed, text);
    setTimeout(() => line.remove(), 4000);
    while (this.feed.children.length > 5) this.feed.firstChild?.remove();
  }

  update(dt: number, world: World, playerId: number, camera: PerspectiveCamera, target: GrappleTarget | null, lockTarget: number, renderPos: (id: number) => Vector3): void {
    const bot = world.bots[playerId];
    const w = window.innerWidth;
    const h = window.innerHeight;

    const inst = Math.round(bot.instability);
    this.inst.num(inst, 0, '', '%');
    this.inst.style('color', instColor(inst));
    this.inst.toggle('critical', inst >= 150);
    this.instStage.text(inst >= 150 ? 'CRITICAL · ONE HIT FROM RING-OUT' : inst >= 100 ? 'CORE EXPOSED' : inst >= 50 ? 'ARMOR SHEARED' : 'CHASSIS STABLE');

    const heat = bot.heat;
    this.heatFill.styleNum('width', heat, 1, '%');
    this.heatFill.style('background', bot.overheat > 0 ? '#ff2a2a' : heat < 60 ? '#00e5ff' : heat < 85 ? '#ffb000' : '#ff2a2a');
    if (bot.overheat > 0) this.heatLabel.num(bot.overheat, 1, 'OVERHEAT ', 's');
    else this.heatLabel.num(heat, 0, 'HEAT ', '%');
    this.heatLabel.toggle('flash', bot.overheat > 0 || heat > 85);

    const mph = toMph(bot.vel.length());
    this.speed.num(mph, 0);
    this.speed.toggle('fast', mph >= 80);
    this.speedTag.text(
      bot.rail.id >= 0 ? 'RAIL GRIND' : bot.grapple.slingshot > 0 ? 'SLINGSHOT' : bot.grapple.phase === 'latched' ? 'TETHERED' : bot.inForge ? 'FORGE BOOST' : '',
    );

    this.updateChips(world, bot);

    // Magnetic reticle, dimmed while the grapple cannot fire yet. A press in
    // the cooldown is kept and fires when it ends (grapple.queued).
    const g = bot.grapple;
    const cue = g.winchStun > 0 || g.cooldown > 0 ? (g.queued ? 2 : 1) : 0;
    this.reticle.className(RETICLE[target ? target.kind : 'none'][cue]);
    if (target && this.project(target.kind === 'bot' ? renderPos(target.bot) : target.point, camera, w, h)) {
      this.snap.className(SNAP[target.kind]);
      this.snap.moveTo(this.px, this.py);
      this.snap.show(true);
    } else this.snap.show(false);

    if (lockTarget !== NO_BOT && !world.bots[lockTarget].out && this.project(renderPos(lockTarget), camera, w, h)) {
      this.lockMark.moveTo(this.px, this.py);
      this.lockMark.show(true);
    } else this.lockMark.show(false);

    // Rival labels and off-screen threat chevrons.
    let li = 0;
    let ci = 0;
    const bots = world.bots;
    for (let i = 0; i < bots.length; i++) {
      const o = bots[i];
      if (o.id === playerId || o.out) continue;
      this.v.copy(renderPos(o.id));
      this.v.y += 2.4;
      if (this.project(this.v, camera, w, h)) {
        const label = this.labels[li] ?? (this.labels[li] = this.makeLabel());
        label.root.moveTo(this.px, this.py);
        label.root.show(true);
        label.name.text(ARCHETYPES[o.archetype].displayName);
        const oi = Math.round(o.instability);
        label.pct.num(oi, 0, '', '%');
        label.pct.style('color', labelColor(oi));
        li++;
      } else {
        this.v.subVectors(o.pos, bot.pos).normalize();
        this.v2.subVectors(o.vel, bot.vel);
        const closing = -this.v.dot(this.v2);
        if (toMph(closing) > 60) {
          const chev = this.chevrons[ci] ?? (this.chevrons[ci] = El.create('div', 'chevron', this.root));
          const ang = this.screenAngle(o.pos, camera);
          chev.moveTo(w / 2 + Math.cos(ang) * (w / 2 - 40), h / 2 + Math.sin(ang) * (h / 2 - 40), ang);
          chev.show(true);
          ci++;
        }
      }
    }
    for (; li < this.labels.length; li++) this.labels[li].root.show(false);
    for (; ci < this.chevrons.length; ci++) this.chevrons[ci].show(false);

    // Callouts rise and fade; finished ones leave the DOM (compacted in place).
    let n = 0;
    for (let i = 0; i < this.callouts.length; i++) {
      const c = this.callouts[i];
      c.life -= dt;
      c.pos.y += dt * 1.5;
      if (c.life > 0 && this.project(c.pos, camera, w, h)) {
        c.el.moveTo(this.px, this.py);
        c.el.styleNum('opacity', Math.min(1, c.life * 2), 2);
        c.el.show(true);
      } else c.el.show(false);
      if (c.life > 0) this.callouts[n++] = c;
      else c.el.node.remove();
    }
    this.callouts.length = n;
  }

  /**
   * LB is one button: an EMP while an enemy cable is on you and the EMP is
   * ready, otherwise a parry (combat.pressDefense, decision S1.11). The chip
   * shows whichever it is now, with that move's own readiness.
   */
  private updateChips(world: World, bot: Bot): void {
    const d = this.defence;
    if (defenseAction(world, bot) === 'emp') {
      d.text('EMP');
      d.className('chip emp ready');
    } else if (bot.parryTimer > 0) {
      d.text('PARRY ●');
      d.className('chip ready');
    } else if (bot.parryCooldown > 0) {
      d.num(bot.parryCooldown, 1, 'PARRY ');
      d.className('chip');
    } else {
      d.text('PARRY');
      d.className('chip ready');
    }
    this.dodge.className(bot.dodgeCooldown <= 0 && bot.overheat <= 0 ? 'chip ready' : 'chip');
    const stun = bot.grapple.winchStun;
    if (stun > 0) this.winch.num(stun, 1, 'WINCH STUN ');
    else this.winch.text('WINCH');
    this.winch.className(stun > 0 ? 'chip' : 'chip ready');
    this.counter.show(bot.counterTimer > 0);
  }

  private makeLabel(): Label {
    const root = El.create('div', 'botlabel', this.root);
    return { root, name: El.create('span', '', root.node), pct: El.create('b', '', root.node) };
  }

  /** Projects to CSS px in `px`/`py`; false when behind the camera or off screen. */
  private project(p: Vector3, camera: PerspectiveCamera, w: number, h: number): boolean {
    const v = this.v.copy(p).project(camera);
    if (v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.05) return false;
    this.px = (v.x * 0.5 + 0.5) * w;
    this.py = (-v.y * 0.5 + 0.5) * h;
    return true;
  }

  private screenAngle(p: Vector3, camera: PerspectiveCamera): number {
    const local = this.v.copy(p).applyMatrix4(camera.matrixWorldInverse);
    return Math.atan2(-local.y, local.x);
  }
}

function el(tag: string, cls: string, parent: HTMLElement, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}

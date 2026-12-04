import { Vector3, type PerspectiveCamera } from 'three';
import { ARCHETYPES } from '../sim/archetypes';
import { NO_BOT, toMph } from '../sim/constants';
import type { SimEvent } from '../sim/events';
import type { GrappleTarget } from '../sim/grapple';
import type { World } from '../sim/world';
import { CONTROL_HINTS } from '../input/bindings';

/**
 * Minimal diegetic-leaning HUD (Overview §8): Instability % in a corner, heat
 * bar, speed, magnetic reticle, cooldown chips, hit callouts and off-screen
 * threat chevrons for rivals diving in above 60 mph. Plain DOM: cheap, crisp
 * at any resolution, no font downloads.
 */
export class Hud {
  private root: HTMLElement;
  private inst: HTMLElement;
  private instStage: HTMLElement;
  private heatFill: HTMLElement;
  private heatLabel: HTMLElement;
  private speed: HTMLElement;
  private speedTag: HTMLElement;
  private chips: Record<string, HTMLElement> = {};
  private reticle: HTMLElement;
  private snap: HTMLElement;
  private feed: HTMLElement;
  private help: HTMLElement;
  private lockMark: HTMLElement;
  private labels: HTMLElement[] = [];
  private chevrons: HTMLElement[] = [];
  private callouts: { el: HTMLElement; pos: Vector3; life: number }[] = [];
  private v = new Vector3();
  private v2 = new Vector3();

  constructor(parent: HTMLElement) {
    this.root = el('div', 'hud', parent);
    const status = el('div', 'hud-status', this.root);
    this.inst = el('div', 'hud-inst', status);
    this.instStage = el('div', 'hud-inst-stage', status);
    const heat = el('div', 'hud-heat', status);
    this.heatLabel = el('div', 'hud-heat-label', heat);
    this.heatFill = el('div', 'hud-heat-fill', el('div', 'hud-heat-bar', heat));
    const chipRow = el('div', 'hud-chips', status);
    for (const k of ['PARRY', 'EMP', 'DODGE', 'WINCH', 'COUNTER']) this.chips[k] = el('div', 'chip', chipRow, k);

    const spd = el('div', 'hud-speed', this.root);
    this.speed = el('div', 'hud-speed-num', spd);
    el('div', 'hud-speed-unit', spd, 'MPH');
    this.speedTag = el('div', 'hud-speed-tag', spd);

    this.reticle = el('div', 'reticle', this.root);
    this.snap = el('div', 'snap', this.root);
    this.lockMark = el('div', 'lockmark', this.root);
    this.feed = el('div', 'feed', this.root);

    this.help = el('div', 'help', this.root);
    const rows = CONTROL_HINTS.map((h) => `<tr><td>${h.action}</td><td>${h.kbm}</td><td>${h.pad}</td></tr>`).join('');
    this.help.innerHTML = `<h2>Scrap-Velo · Section 1 sandbox</h2>
      <p>Momentum is damage. Grapple-swing, release to slingshot, hit at 80+ mph.</p>
      <table><tr><th>Action</th><th>Mouse &amp; keyboard</th><th>Controller</th></tr>${rows}</table>
      <p class="dim">H help · \` tuning panel · R reset · 1/2/3 chassis (Valkyrie / Strider / Anvil) · Esc release mouse</p>`;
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
    const c = el('div', `callout ${cls}`, this.root, text);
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
    this.inst.textContent = `${inst}%`;
    this.inst.style.color = inst >= 150 ? '#ff3b2f' : inst >= 100 ? '#ff8a2a' : inst >= 50 ? '#ffd166' : '#f2f1ec';
    this.instStage.textContent = inst >= 150 ? 'CRITICAL · ONE HIT FROM RING-OUT' : inst >= 100 ? 'CORE EXPOSED' : inst >= 50 ? 'ARMOR SHEARED' : 'CHASSIS STABLE';

    const heat = bot.heat;
    this.heatFill.style.width = `${heat}%`;
    this.heatFill.style.background = bot.overheat > 0 ? '#ff2a1a' : heat < 50 ? '#46e6ff' : heat < 80 ? '#ffb020' : '#ff4a2a';
    this.heatLabel.textContent = bot.overheat > 0 ? `OVERHEAT ${bot.overheat.toFixed(1)}s` : `HEAT ${Math.round(heat)}%`;
    this.heatLabel.classList.toggle('flash', bot.overheat > 0 || heat > 85);

    const mph = toMph(bot.vel.length());
    this.speed.textContent = `${Math.round(mph)}`;
    this.speed.classList.toggle('fast', mph >= 80);
    this.speedTag.textContent =
      bot.rail.id >= 0 ? 'RAIL GRIND' : bot.grapple.slingshot > 0 ? 'SLINGSHOT' : bot.grapple.phase === 'latched' ? 'TETHERED' : bot.inForge ? 'FORGE BOOST' : '';

    const chip = (k: string, ready: boolean, label: string) => {
      this.chips[k].textContent = label;
      this.chips[k].classList.toggle('ready', ready);
    };
    chip('PARRY', bot.parryCooldown <= 0, bot.parryTimer > 0 ? 'PARRY ●' : bot.parryCooldown > 0 ? `PARRY ${bot.parryCooldown.toFixed(1)}` : 'PARRY');
    chip('EMP', bot.empCooldown <= 0, bot.empCooldown > 0 ? `EMP ${bot.empCooldown.toFixed(1)}` : 'EMP');
    chip('DODGE', bot.dodgeCooldown <= 0 && bot.overheat <= 0, 'DODGE');
    chip('WINCH', bot.grapple.winchStun <= 0, bot.grapple.winchStun > 0 ? `WINCH STUN ${bot.grapple.winchStun.toFixed(1)}` : 'WINCH');
    this.chips.COUNTER.style.display = bot.counterTimer > 0 ? '' : 'none';
    chip('COUNTER', true, 'COUNTER-GRAPPLE!');

    // Magnetic reticle.
    this.reticle.className = `reticle ${target ? `on ${target.kind}` : ''}`;
    if (target) {
      const p = this.project(target.kind === 'bot' ? renderPos(target.bot) : target.point, camera, w, h);
      this.snap.style.display = p ? '' : 'none';
      if (p) {
        this.snap.style.transform = `translate(${p.x}px, ${p.y}px)`;
        this.snap.className = `snap ${target.kind}`;
      }
    } else this.snap.style.display = 'none';

    if (lockTarget !== NO_BOT && !world.bots[lockTarget].out) {
      const p = this.project(renderPos(lockTarget), camera, w, h);
      this.lockMark.style.display = p ? '' : 'none';
      if (p) this.lockMark.style.transform = `translate(${p.x}px, ${p.y}px)`;
    } else this.lockMark.style.display = 'none';

    // Rival labels and off-screen threat chevrons.
    let li = 0;
    let ci = 0;
    for (const o of world.bots) {
      if (o.id === playerId || o.out) continue;
      const rp = renderPos(o.id);
      this.v.copy(rp);
      this.v.y += 2.4;
      const p = this.project(this.v, camera, w, h);
      if (p) {
        const label = this.labels[li] ?? (this.labels[li] = el('div', 'botlabel', this.root));
        label.style.display = '';
        label.style.transform = `translate(${p.x}px, ${p.y}px)`;
        const oi = Math.round(o.instability);
        label.innerHTML = `${ARCHETYPES[o.archetype].displayName}<b style="color:${oi >= 150 ? '#ff3b2f' : oi >= 100 ? '#ff8a2a' : oi >= 50 ? '#ffd166' : '#fff'}">${oi}%</b>`;
        li++;
      } else {
        this.v.subVectors(o.pos, bot.pos).normalize();
        this.v2.subVectors(o.vel, bot.vel);
        const closing = -this.v.dot(this.v2);
        if (toMph(closing) > 60) {
          const chev = this.chevrons[ci] ?? (this.chevrons[ci] = el('div', 'chevron', this.root));
          const ang = this.screenAngle(o.pos, camera);
          const rx = w / 2 + Math.cos(ang) * (w / 2 - 40);
          const ry = h / 2 + Math.sin(ang) * (h / 2 - 40);
          chev.style.display = '';
          chev.style.transform = `translate(${rx}px, ${ry}px) rotate(${ang}rad)`;
          ci++;
        }
      }
    }
    for (; li < this.labels.length; li++) this.labels[li].style.display = 'none';
    for (; ci < this.chevrons.length; ci++) this.chevrons[ci].style.display = 'none';

    for (const c of this.callouts) {
      c.life -= dt;
      c.pos.y += dt * 1.5;
      const p = this.project(c.pos, camera, w, h);
      if (!p || c.life <= 0) {
        c.el.style.display = 'none';
      } else {
        c.el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
        c.el.style.opacity = `${Math.min(1, c.life * 2)}`;
      }
      if (c.life <= 0) c.el.remove();
    }
    this.callouts = this.callouts.filter((c) => c.life > 0);
  }

  private project(p: Vector3, camera: PerspectiveCamera, w: number, h: number): { x: number; y: number } | null {
    this.v.copy(p).project(camera);
    if (this.v.z > 1 || this.v.x < -1.05 || this.v.x > 1.05 || this.v.y < -1.05 || this.v.y > 1.05) return null;
    return { x: (this.v.x * 0.5 + 0.5) * w, y: (-this.v.y * 0.5 + 0.5) * h };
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

import { readFileSync } from 'node:fs';
import { Vector3, type PerspectiveCamera } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { Hud } from '../src/render/hud';
import type { GrappleState } from '../src/sim/bot';
import { NO_BOT } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import type { GrappleTarget, GrappleTargetKind } from '../src/sim/grapple';
import { FakeElement, allByClass, findByClass, installFakeDom, resetStats, stats } from './fakeDom';
import { makeWorld, placeBot } from './helpers';

const W = 1280;
const H = 720;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The player at the origin facing -Z, rig settled behind it, two rivals on screen ahead. */
function setup() {
  vi.useFakeTimers();
  const dom = installFakeDom(W, H);
  const root = dom.document.body.appendChild(new FakeElement('div'));
  const w = makeWorld(['strider', 'anvil', 'valkyrie']);
  placeBot(w, 0, [0, 1.1, 0]);
  w.bots[0].yaw = 0;
  placeBot(w, 1, [4, 1.1, -20]);
  placeBot(w, 2, [-6, 1.1, -30]);
  const rig = new CameraRig(W / H);
  rig.yaw = 0;
  for (let i = 0; i < 30; i++) rig.update(1 / 60, w, 0, w.bots[0].pos);
  const hud = new Hud(root as unknown as HTMLElement);
  const renderPos = (id: number) => w.bots[id].pos;
  const update = (target: GrappleTarget | null = null, lock = NO_BOT, dt = 1 / 60) => hud.update(dt, w, 0, rig.camera, target, lock, renderPos);
  const q = (cls: string) => findByClass(root, cls)!;
  return { dom, root, w, rig, hud, update, q };
}

const target = (kind: GrappleTargetKind, point: Vector3, bot = NO_BOT): GrappleTarget => ({ kind, point, bot, collider: -1, angle: 0 });

function project(p: Vector3, camera: PerspectiveCamera): [number, number] {
  const v = p.clone().project(camera);
  return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H];
}

// ---- just enough CSS to place an element the way a browser does --------------------------------

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Declarations of every rule listing exactly `selector` (later rules win, as in the cascade). */
function declarations(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(',').some((sel: string) => sel.trim() === selector)) continue;
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':');
      if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return out;
}

/** 2D affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const T = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const R = (rad: number): M => [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0];
const px = (v: string) => {
  if (!/^-?[\d.]+(px)?$/.test(v)) throw new Error(`unsupported length ${v}`);
  return parseFloat(v);
};
const angle = (v: string) => (v.endsWith('rad') ? parseFloat(v) : (parseFloat(v) * Math.PI) / 180);

function transformList(v: string): M {
  if (!v || v === 'none') return I;
  let m = I;
  for (const [, fn, args] of v.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const a = args.split(/\s*,\s*|\s+/);
    if (fn === 'translate') m = mul(m, T(px(a[0]), px(a[1] ?? '0')));
    else if (fn === 'rotate') m = mul(m, R(angle(a[0])));
    else throw new Error(`unsupported transform ${fn}`);
  }
  return m;
}

/**
 * Where a browser draws an absolutely positioned element: CSS Transforms 2
 * applies translate, then rotate, then transform, all about transform-origin
 * (the box centre here; box-sizing is border-box). Inline style beats the sheet.
 */
function drawn(el: FakeElement, selectors: string[]): { centre: [number, number]; turn: number } {
  const sheet: Record<string, string> = Object.assign({}, ...selectors.map(declarations));
  const prop = (p: string) => el.style[p] || sheet[p] || '';
  const ox = px(sheet.left) + px(sheet.width) / 2;
  const oy = px(sheet.top) + px(sheet.height) / 2;
  const tr = prop('translate');
  const [tx, ty] = tr && tr !== 'none' ? tr.split(/\s+/) : ['0', '0'];
  const rot = prop('rotate');
  const m = [T(ox, oy), T(px(tx), px(ty ?? '0')), rot && rot !== 'none' ? R(angle(rot)) : I, transformList(prop('transform')), T(-ox, -oy)].reduce(mul);
  return { centre: [m[0] * ox + m[2] * oy + m[4], m[1] * ox + m[3] * oy + m[5]], turn: (Math.atan2(m[1], m[0]) * 180) / Math.PI };
}

// --------------------------------------------------------------------------------------------------

describe('grapple snap marker (snap-diamond-css-rotate)', () => {
  it('the diamond is drawn centred on the projected target, still turned 45°, for every target kind', () => {
    const s = setup();
    const cases: [GrappleTargetKind, Vector3, number][] = [
      ['anchor', new Vector3(3, 4, -25), NO_BOT],
      ['surface', new Vector3(-2, 0.2, -12), NO_BOT],
      ['bot', s.w.bots[1].pos, 1],
    ];
    for (const [kind, p, bot] of cases) {
      s.update(target(kind, p, bot));
      const snap = s.q('snap');
      expect(snap.className).toBe(`snap ${kind}`);
      expect(snap.style.display).toBe('');
      const [ex, ey] = project(p, s.rig.camera);
      expect(Math.abs(ex - W / 2) + Math.abs(ey - H / 2)).toBeGreaterThan(20); // off-centre on purpose
      const d = drawn(snap, ['.snap', `.snap.${kind}`]);
      expect(Math.hypot(d.centre[0] - ex, d.centre[1] - ey)).toBeLessThan(0.5);
      expect(d.turn).toBeCloseTo(45, 6);
    }
  });
});

describe('LB defence chip (parry-locked-out-tethered-emp-cooldown, HUD part)', () => {
  const lbChips = (s: ReturnType<typeof setup>) => allByClass(s.q('hud-chips'), 'chip').filter((c) => /^(PARRY|EMP)/.test(c.textContent));

  it('one chip says what LB does now: a parry, with its real readiness', () => {
    const s = setup();
    const bot = s.w.bots[0];
    s.update();
    expect(lbChips(s).map((c) => [c.textContent, c.classList.contains('ready')])).toEqual([['PARRY', true]]);
    bot.parryCooldown = 2.34; // after a whiff
    s.update();
    expect(lbChips(s).map((c) => [c.textContent, c.classList.contains('ready')])).toEqual([['PARRY 2.3', false]]);
    bot.parryCooldown = 0;
    bot.parryTimer = 0.2; // window open
    s.update();
    expect(lbChips(s).map((c) => [c.textContent, c.classList.contains('ready')])).toEqual([['PARRY ●', true]]);
  });

  it('with an enemy cable on you and the EMP ready, the chip says EMP', () => {
    const s = setup();
    const rival = s.w.bots[1].grapple;
    rival.phase = 'latched';
    rival.targetBot = 0;
    s.update();
    const chips = lbChips(s);
    expect(chips.map((c) => c.textContent)).toEqual(['EMP']);
    expect(chips[0].classList.contains('ready')).toBe(true);
    expect(chips[0].classList.contains('emp')).toBe(true);
  });

  it('with an enemy cable on you and the EMP cooling, LB parries again, and the chip says so', () => {
    const s = setup();
    const bot = s.w.bots[0];
    const rival = s.w.bots[1].grapple;
    rival.phase = 'latched';
    rival.targetBot = 0;
    bot.empCooldown = 1.26;
    s.update();
    let chips = lbChips(s);
    expect(chips.map((c) => [c.textContent, c.classList.contains('ready'), c.classList.contains('emp')])).toEqual([['PARRY', true, false]]);
    bot.parryCooldown = 2;
    s.update();
    chips = lbChips(s);
    expect(chips.map((c) => [c.textContent, c.classList.contains('ready')])).toEqual([['PARRY 2.0', false]]);
    // The EMP comes back while the cable is still on: LB is an EMP again.
    bot.empCooldown = 0;
    s.update();
    expect(lbChips(s).map((c) => c.textContent)).toEqual(['EMP']);
  });
});

describe('grapple reticle cue (grapple-press-during-cooldown-dropped, HUD part)', () => {
  const classes = (s: ReturnType<typeof setup>) => s.q('reticle').className.split(/\s+/).filter(Boolean).sort();

  it('the reticle dims while the grapple cools down, and a press made then reads "queued"', () => {
    const s = setup();
    const g = s.w.bots[0].grapple as GrappleState & { queued?: boolean };
    const t = target('anchor', new Vector3(3, 4, -25));
    s.update(t);
    expect(classes(s)).toEqual(['anchor', 'on', 'reticle']);
    g.cooldown = 0.15;
    s.update(t);
    expect(classes(s)).toEqual(['anchor', 'cooling', 'on', 'reticle']);
    g.queued = true; // Section 2.1: the press waits for the cooldown and then fires
    s.update(t);
    expect(classes(s)).toEqual(['anchor', 'on', 'queued', 'reticle']);
    g.cooldown = 0;
    g.queued = false;
    s.update(t);
    expect(classes(s)).toEqual(['anchor', 'on', 'reticle']);
    // The stylesheet words it as queued, never as blocked.
    expect(declarations('.reticle.queued::before').content).toBe("'QUEUED'");
    expect(css).not.toMatch(/blocked/i);
  });

  it('the reticle dims during an EMP winch stun too, with or without a target', () => {
    const s = setup();
    s.w.bots[0].grapple.winchStun = 1.2;
    s.update(target('anchor', new Vector3(3, 4, -25)));
    expect(classes(s)).toEqual(['anchor', 'cooling', 'on', 'reticle']);
    s.update(null);
    expect(classes(s)).toEqual(['cooling', 'reticle']);
    expect(declarations('.reticle.cooling').opacity).toBeDefined();
  });
});

describe('HUD DOM writes (hud-dom-rewrite-every-frame)', () => {
  const writes = () => ({ ...stats });
  const none = { textWrites: 0, htmlWrites: 0, classWrites: 0, styleWrites: 0, appended: 0, removed: 0 };

  it('a frame where nothing changed writes nothing to the DOM', () => {
    const s = setup();
    const t = target('anchor', new Vector3(3, 4, -25));
    s.update(t, 1);
    expect(allByClass(s.root, 'botlabel')).toHaveLength(2);
    resetStats();
    s.update(t, 1);
    expect(writes()).toEqual(none);
    resetStats();
    for (let i = 0; i < 10; i++) s.update(t, 1);
    expect(writes()).toEqual(none);
  });

  it('changed values are still written, once, without rebuilding nodes', () => {
    const s = setup();
    s.update();
    const inst = s.q('hud-inst');
    const labels = allByClass(s.root, 'botlabel');
    expect(labels.map((l) => l.textContent)).toEqual(['Anvil0%', 'Valkyrie0%']);

    s.w.bots[0].instability = 120.4;
    s.w.bots[2].instability = 151;
    resetStats();
    s.update();
    expect(inst.textContent).toBe('120%');
    expect(s.q('hud-inst-stage').textContent).toBe('CORE EXPOSED');
    expect(labels.map((l) => l.textContent)).toEqual(['Anvil0%', 'Valkyrie151%']);
    expect(stats.htmlWrites).toBe(0);
    expect(stats.appended).toBe(0);
    expect(stats.removed).toBe(0);
    expect(stats.textWrites).toBe(3); // player %, stage, Valkyrie %

    resetStats();
    s.update();
    expect(writes()).toEqual(none);
  });

  it('control: callouts rise, fade and leave the DOM', () => {
    const s = setup();
    s.update();
    const hit = { type: 'hit', attacker: 0, target: 1, point: s.w.bots[1].pos.clone(), dir: new Vector3(0, 0, -1), speedMph: 92, instabilityGain: 31, instability: 31, knockback: 20, hitstop: 0.09, shockwave: true } as unknown as SimEvent;
    s.hud.handle(hit, s.w, 0);
    s.hud.handle({ ...hit, speedMph: 12 } as SimEvent, s.w, 0);
    expect(allByClass(s.root, 'callout').map((c) => c.textContent)).toEqual(['92 MPH  +31%', '12 MPH  +31%']);
    for (let i = 0; i < 30; i++) s.update();
    expect(allByClass(s.root, 'callout')).toHaveLength(2);
    for (let i = 0; i < 60; i++) s.update();
    expect(allByClass(s.root, 'callout')).toHaveLength(0);
  });
});

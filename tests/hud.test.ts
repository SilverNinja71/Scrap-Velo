import { readFileSync } from 'node:fs';
import { Vector3, type PerspectiveCamera } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CameraRig } from '../src/render/cameraRig';
import { Hud } from '../src/render/hud';
import { NO_BOT } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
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
  const update = (lock = NO_BOT, dt = 1 / 60) => hud.update(dt, w, 0, rig.camera, lock, renderPos);
  const q = (cls: string) => findByClass(root, cls)!;
  return { dom, root, w, rig, hud, update, q };
}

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

describe('soft lock marker', () => {
  it('is drawn centred on the locked rival, and hidden without a lock', () => {
    const s = setup();
    s.update(1);
    const mark = s.q('lockmark');
    expect(mark.style.display).toBe('');
    const [ex, ey] = project(s.w.bots[1].pos, s.rig.camera);
    expect(Math.abs(ex - W / 2) + Math.abs(ey - H / 2)).toBeGreaterThan(20); // off-centre on purpose
    const d = drawn(mark, ['.lockmark']);
    expect(Math.hypot(d.centre[0] - ex, d.centre[1] - ey)).toBeLessThan(0.5);
    s.update(NO_BOT);
    expect(mark.style.display).toBe('none');
  });
});

describe('Phase 1 HUD: quick-boost chip, heat bands, no swinging chips', () => {
  const chips = (s: ReturnType<typeof setup>) => allByClass(s.q('hud-chips'), 'chip').map((c) => [c.textContent, c.classList.contains('ready')]);

  it('the only chip is BOOST, with its real readiness', () => {
    const s = setup();
    const bot = s.w.bots[0];
    s.update();
    expect(chips(s)).toEqual([['BOOST', true]]);
    bot.boostTime = 0.2; // inside the boost window
    s.update();
    expect(chips(s)).toEqual([['BOOST ●', true]]);
    bot.boostTime = 0;
    bot.boostCooldown = 0.26;
    s.update();
    expect(chips(s)).toEqual([['BOOST 0.3', false]]);
    bot.boostCooldown = 0;
    bot.overheat = 1.2; // stalled: no boosts
    s.update();
    expect(chips(s)).toEqual([['BOOST', false]]);
    // Nothing of the unbound swinging kit is on screen.
    const text = allByClass(s.root, 'hud-status')[0].textContent;
    expect(text).not.toMatch(/PARRY|EMP|WINCH|DODGE|COUNTER|GRAPPLE/);
    expect(findByClass(s.root, 'snap')).toBeFalsy();
  });

  it('the heat bar is cyan below 50 %, amber from 50 %, flickering red from 85 %, and an alarm while stalled', () => {
    const s = setup();
    const bot = s.w.bots[0];
    const fill = s.q('hud-heat-fill');
    const label = s.q('hud-heat-label');
    const read = () => [fill.style.background, fill.classList.contains('flicker'), label.textContent, label.classList.contains('flash')];
    bot.heat = 49;
    s.update();
    expect(read()).toEqual(['#00e5ff', false, 'HEAT 49%', false]);
    bot.heat = 50;
    s.update();
    expect(read()).toEqual(['#ffb000', false, 'HEAT 50%', false]);
    bot.heat = 85;
    s.update();
    expect(read()).toEqual(['#ff2a2a', true, 'HEAT 85%', true]);
    bot.heat = 40;
    bot.overheat = 1.6;
    s.update();
    expect(read()).toEqual(['#ff2a2a', true, 'OVERHEAT 1.6s', true]);
    expect(fill.style.width).toBe('100.0%');
  });

  it('flying through coolant calls out the vent', () => {
    const s = setup();
    s.update();
    s.hud.handle({ type: 'coolantVent', bot: 0 } as SimEvent, s.w, 0);
    s.hud.handle({ type: 'coolantVent', bot: 1 } as SimEvent, s.w, 0); // a rival's vent is not yours
    expect(allByClass(s.root, 'callout').map((c) => c.textContent)).toEqual(['HEAT VENTED']);
  });
});

describe('HUD DOM writes (hud-dom-rewrite-every-frame)', () => {
  const writes = () => ({ ...stats });
  const none = { textWrites: 0, htmlWrites: 0, classWrites: 0, styleWrites: 0, appended: 0, removed: 0 };

  it('a frame where nothing changed writes nothing to the DOM', () => {
    const s = setup();
    s.update(1);
    expect(allByClass(s.root, 'botlabel')).toHaveLength(2);
    resetStats();
    s.update(1);
    expect(writes()).toEqual(none);
    resetStats();
    for (let i = 0; i < 10; i++) s.update(1);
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

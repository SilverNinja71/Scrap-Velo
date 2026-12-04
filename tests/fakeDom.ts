import { vi } from 'vitest';

/**
 * A minimal DOM for running client code (HUD, input, shell) under vitest's
 * node environment. It models just what the client touches, plus the two
 * things a real browser has and a bare EventTarget lacks: capture / bubble
 * propagation with stopPropagation, and counters for DOM writes (so tests can
 * assert a steady frame touches nothing).
 */
export interface DomStats {
  textWrites: number;
  htmlWrites: number;
  classWrites: number;
  styleWrites: number;
  appended: number;
  removed: number;
}

export const stats: DomStats = { textWrites: 0, htmlWrites: 0, classWrites: 0, styleWrites: 0, appended: 0, removed: 0 };

export function resetStats(): void {
  for (const k of Object.keys(stats) as (keyof DomStats)[]) stats[k] = 0;
}

type Fn = (e: FakeEvent) => void;
interface Listener {
  fn: Fn;
  capture: boolean;
}

export class FakeEvent {
  [k: string]: unknown;
  readonly type: string;
  target: FakeTarget | null = null;
  defaultPrevented = false;
  propagationStopped = false;
  constructor(type: string, init: Record<string, unknown> = {}) {
    this.type = type;
    Object.assign(this, init);
  }
  preventDefault(): void {
    this.defaultPrevented = true;
  }
  stopPropagation(): void {
    this.propagationStopped = true;
  }
}

export class FakeTarget {
  parent: FakeTarget | null = null;
  private listeners = new Map<string, Listener[]>();

  addEventListener(type: string, fn: Fn, opts?: boolean | { capture?: boolean }): void {
    const capture = typeof opts === 'boolean' ? opts : !!opts?.capture;
    const list = this.listeners.get(type) ?? [];
    if (!list.some((l) => l.fn === fn && l.capture === capture)) list.push({ fn, capture });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: Fn, opts?: boolean | { capture?: boolean }): void {
    const capture = typeof opts === 'boolean' ? opts : !!opts?.capture;
    const list = this.listeners.get(type);
    if (list) this.listeners.set(type, list.filter((l) => !(l.fn === fn && l.capture === capture)));
  }

  /** Listeners for one propagation phase: capture-only, bubble-only, or both at the target. */
  fire(e: FakeEvent, phase: 'capture' | 'target' | 'bubble'): void {
    const list = [...(this.listeners.get(e.type) ?? [])];
    const ordered = phase === 'target' ? [...list.filter((l) => l.capture), ...list.filter((l) => !l.capture)] : list;
    for (const l of ordered) {
      if (phase === 'capture' && !l.capture) continue;
      if (phase === 'bubble' && l.capture) continue;
      l.fn(e);
    }
  }

  dispatchEvent(e: FakeEvent): boolean {
    dispatch(this, e);
    return !e.defaultPrevented;
  }
}

/** DOM event flow: capture from the top down to the target, the target, then bubble back up. */
export function dispatch(target: FakeTarget, e: FakeEvent): FakeEvent {
  const path: FakeTarget[] = [];
  for (let n = target.parent; n; n = n.parent) path.push(n);
  e.target = target;
  for (let i = path.length - 1; i >= 0 && !e.propagationStopped; i--) path[i].fire(e, 'capture');
  if (!e.propagationStopped) target.fire(e, 'target');
  for (let i = 0; i < path.length && !e.propagationStopped; i++) path[i].fire(e, 'bubble');
  return e;
}

const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Inline style: both `style.color = x` and `style.setProperty('color', x)` count as one write. */
function makeStyle(): Record<string, string> {
  const data: Record<string, string> = {};
  const api = {
    setProperty(k: string, v: string | null) {
      stats.styleWrites++;
      if (v === '' || v === null || v === undefined) delete data[k];
      else data[k] = String(v);
    },
    getPropertyValue(k: string) {
      return data[k] ?? '';
    },
    removeProperty(k: string) {
      stats.styleWrites++;
      const old = data[k] ?? '';
      delete data[k];
      return old;
    },
  };
  return new Proxy(api as unknown as Record<string, string>, {
    get(t, k) {
      if (typeof k === 'string' && k in t) return (t as Record<string, unknown>)[k];
      return typeof k === 'string' ? (data[kebab(k)] ?? '') : undefined;
    },
    set(_t, k, v) {
      api.setProperty(kebab(String(k)), v);
      return true;
    },
  });
}

export class FakeElement extends FakeTarget {
  readonly tagName: string;
  children: FakeElement[] = [];
  readonly style = makeStyle() as unknown as CSSStyleDeclaration & Record<string, string>;
  id = '';
  private cls = '';
  private text = '';
  private html = '';

  constructor(tag: string) {
    super();
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return this.cls;
  }
  set className(v: string) {
    stats.classWrites++;
    this.cls = v;
  }

  get classList() {
    const names = () => this.cls.split(/\s+/).filter(Boolean);
    const write = (list: string[]) => {
      const next = list.join(' ');
      if (next !== this.cls) this.className = next;
    };
    return {
      contains: (c: string) => names().includes(c),
      add: (...cs: string[]) => write([...names(), ...cs.filter((c) => !names().includes(c))]),
      remove: (...cs: string[]) => write(names().filter((n) => !cs.includes(n))),
      toggle: (c: string, force?: boolean) => {
        const on = force ?? !names().includes(c);
        write(on ? [...names().filter((n) => n !== c), c] : names().filter((n) => n !== c));
        return on;
      },
    };
  }

  get textContent(): string {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this.text;
  }
  set textContent(v: string) {
    stats.textWrites++;
    this.dropChildren();
    this.text = String(v);
  }

  get innerHTML(): string {
    return this.html;
  }
  set innerHTML(v: string) {
    stats.htmlWrites++;
    this.dropChildren();
    this.html = String(v);
  }

  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get parentElement(): FakeElement | null {
    return this.parent instanceof FakeElement ? this.parent : null;
  }

  appendChild<T extends FakeElement>(c: T): T {
    c.remove();
    c.parent = this;
    this.children.push(c);
    stats.appended++;
    return c;
  }

  remove(): void {
    const p = this.parentElement;
    if (p) {
      p.children.splice(p.children.indexOf(this), 1);
      stats.removed++;
    }
    this.parent = null;
  }

  requestPointerLock(): void {}

  /** Canvas stand-in for Fx's procedural sprite. */
  getContext(): unknown {
    return { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: '' };
  }

  private dropChildren(): void {
    for (const c of this.children) {
      c.parent = null;
      stats.removed++;
    }
    this.children = [];
  }
}

/** Depth-first search for the first element carrying every class in `cls` (space separated). */
export function findByClass(root: FakeElement, cls: string): FakeElement | null {
  const want = cls.split(/\s+/);
  if (want.every((c) => root.classList.contains(c))) return root;
  for (const c of root.children) {
    const f = findByClass(c, cls);
    if (f) return f;
  }
  return null;
}

export function allByClass(root: FakeElement, cls: string, out: FakeElement[] = []): FakeElement[] {
  if (root.classList.contains(cls)) out.push(root);
  for (const c of root.children) allByClass(c, cls, out);
  return out;
}

export interface FakeWindow extends FakeTarget {
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  AudioContext?: unknown;
}

export interface FakeDocument extends FakeTarget {
  body: FakeElement;
  pointerLockElement: FakeElement | null;
  visibilityState: 'visible' | 'hidden';
  createElement(tag: string): FakeElement;
}

export interface FakeDom {
  window: FakeWindow;
  document: FakeDocument;
  /** Fires a DOM event at `target` with full capture/bubble flow. */
  fire(target: FakeTarget, type: string, init?: Record<string, unknown>): FakeEvent;
}

/** Installs `window` and `document` globals; undo with `vi.unstubAllGlobals()`. */
export function installFakeDom(width = 1280, height = 720): FakeDom {
  const win = Object.assign(new FakeTarget(), { innerWidth: width, innerHeight: height, devicePixelRatio: 1 }) as FakeWindow;
  const doc = Object.assign(new FakeTarget(), {
    pointerLockElement: null,
    visibilityState: 'visible',
    createElement: (tag: string) => new FakeElement(tag),
  }) as unknown as FakeDocument;
  doc.parent = win;
  doc.body = new FakeElement('body');
  doc.body.parent = doc;
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  resetStats();
  return { window: win, document: doc, fire: (target, type, init) => dispatch(target, new FakeEvent(type, init)) };
}

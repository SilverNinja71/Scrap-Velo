import { BufferGeometry, Material, Mesh, Scene, Vector3, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotView } from '../src/render/botView';
import { BotViews } from '../src/render/botViews';
import { presetById, type PaintScheme } from '../src/data/presets';
import { Sandbox } from '../src/game/sandbox';
import { DT, mph } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import { cablePolyline } from '../src/sim/cableWrap';
import { makeWorld, placeBot, run } from './helpers';
import { woundWorld } from './wrapScene';

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every geometry and material reachable from what a view adds to the scene. */
function resources(roots: Object3D[]) {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  for (const r of roots) {
    r.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    });
  }
  return { geometries, materials };
}

describe('bot views (botview-dispose-leak)', () => {
  it('dispose() removes the view and frees each geometry and material it owns exactly once', () => {
    const w = makeWorld(['strider', 'anvil']);
    const scene = new Scene();
    const view = new BotView(w.bots[0]);
    const other = new BotView(w.bots[1]);
    view.addTo(scene);
    other.addTo(scene);
    const mine = resources([...scene.children].slice(0, 5));
    const theirs = resources([...scene.children].slice(5));
    expect(mine.geometries.size).toBeGreaterThan(15);
    expect(mine.materials.size).toBeGreaterThan(5);

    const geoDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const matDispose = vi.spyOn(Material.prototype, 'dispose');
    view.dispose(scene);

    expect(scene.children).toHaveLength(5); // only the other view is left
    const freedGeo = geoDispose.mock.contexts;
    const freedMat = matDispose.mock.contexts;
    for (const g of mine.geometries) expect(freedGeo.filter((c) => c === g)).toHaveLength(1);
    for (const m of mine.materials) expect(freedMat.filter((c) => c === m)).toHaveLength(1);
    expect(freedGeo).toHaveLength(mine.geometries.size);
    expect(freedMat).toHaveLength(mine.materials.size);
    // Nothing is shared between views, so the survivor keeps all of its resources.
    for (const g of theirs.geometries) expect(freedGeo).not.toContain(g);
    for (const m of theirs.materials) expect(freedMat).not.toContain(m);
  });

  it('a chassis change rebuilds the view and frees the old one', () => {
    const w = makeWorld(['strider']);
    const scene = new Scene();
    const views = new BotViews(w, scene);
    views.sync();
    const before = resources([...scene.children]);
    const geoDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    w.setArchetype(0, 'anvil');
    views.sync();
    expect(views.get(0)!.archetypeId).toBe('anvil');
    expect(scene.children).toHaveLength(5);
    expect(new Set(geoDispose.mock.contexts)).toEqual(before.geometries);
  });

  it('a chassis changed by anything else (dummy switch, console, a mode) is picked up on the next frame', () => {
    const w = makeWorld(['strider', 'strider']);
    const scene = new Scene();
    const views = new BotViews(w, scene);
    views.sync();
    w.setArchetype(1, 'valkyrie');
    views.update(0, 1 / 60);
    expect(views.get(1)!.archetypeId).toBe('valkyrie');
    expect(views.get(0)!.archetypeId).toBe('strider');
  });

  it('a bot the sandbox did not build keeps one view, in its weight class\'s preset paint (not rebuilt every frame)', () => {
    const sb = new Sandbox();
    const scene = new Scene();
    const shear = vi.fn();
    const views = new BotViews(sb.world, scene, shear, (id) => sb.paintOf(id));
    views.sync();
    const id = sb.world.bots.length;
    sb.world.addBot('anvil', 0); // from the console, or a game mode
    views.update(0, 1 / 60);
    const view = views.get(id)!;
    expect(sb.paintOf(id)).toBeUndefined();
    expect((view as unknown as { builtPaint: PaintScheme }).builtPaint).toBe(presetById('anvil')!.paint);
    const geoDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    sb.world.bots[id].instability = 120;
    for (let i = 0; i < 10; i++) views.update(0, 1 / 60);
    expect(views.get(id)).toBe(view);
    expect(geoDispose).not.toHaveBeenCalled();
    expect(shear.mock.calls.map((c) => c[3])).toEqual([1, 2]); // the jump to 120 % crosses 50 and 100 %: each once
  });

  it('a view built for an already damaged bot shows its stage without bursting the plates again', () => {
    const w = makeWorld(['strider']);
    w.bots[0].instability = 160;
    const shear = vi.fn();
    const view = new BotView(w.bots[0], null, shear);
    const scene = new Scene();
    view.addTo(scene);
    for (let i = 0; i < 5; i++) view.update(w.bots[0], 1, 1 / 60, () => null);
    expect(shear).not.toHaveBeenCalled();
    w.bots[0].instability = 0;
    view.update(w.bots[0], 1, 1 / 60, () => null);
    w.bots[0].instability = 60;
    view.update(w.bots[0], 1, 1 / 60, () => null);
    expect(shear).toHaveBeenCalledTimes(1); // a fresh crossing still bursts
    view.dispose(scene);
  });
});

/** The visible cable segments of a view, each as its two end points (from the mesh transform). */
function cableSegments(view: BotView): [Vector3, Vector3][] {
  const group = (view as unknown as { cable: Object3D }).cable;
  const out: [Vector3, Vector3][] = [];
  if (!group.visible) return out;
  for (const m of group.children) {
    if (!m.visible) continue;
    const half = new Vector3(0, 0.5 * m.scale.y, 0).applyQuaternion(m.quaternion);
    out.push([m.position.clone().sub(half), m.position.clone().add(half)]);
  }
  return out;
}

describe('wrapped cables (cable-polyline)', () => {
  it('a wound cable is drawn as a chain over its pivots that never cuts through the geometry', () => {
    const w = woundWorld();
    const scene = new Scene();
    const views = new BotViews(w, scene);
    views.sync();
    views.update(1, 1 / 60);
    const pts = Array.from({ length: 64 }, () => new Vector3());
    for (const bot of w.bots) {
      const view = views.get(bot.id)!;
      const segs = cableSegments(view);
      expect(bot.grapple.pivots.length).toBeGreaterThan(0);
      const n = cablePolyline(w.arena, bot, new Vector3(), new Vector3(), pts, 64);
      expect(segs).toHaveLength(n - 1); // one mesh per stretch, the rest of the pool hidden
      expect(segs.length).toBeGreaterThan(bot.grapple.pivots[0].kind === 1 ? 3 : 1);
      for (let j = 0; j < segs.length; j++) {
        const [a, b] = segs[j];
        if (j > 0) expect(a.distanceTo(segs[j - 1][1])).toBeLessThan(1e-6); // a connected chain
        const len = a.distanceTo(b);
        const dir = b.clone().sub(a).normalize();
        // Shrunk by 1 cm at each end: the ends sit on pivots 4 cm off the surface, the anchor on it.
        const hit = w.arena.raycast(a.clone().addScaledVector(dir, 0.01), dir, Math.max(0, len - 0.02), w.broken);
        expect(hit).toBeNull();
      }
      // The anchor end is the hook, pointed along the last stretch.
      const last = segs[segs.length - 1];
      expect(last[1].distanceTo(bot.grapple.point)).toBeLessThan(1e-6);
      const hook = (view as unknown as { hook: Mesh }).hook;
      const hookAxis = new Vector3(0, 1, 0).applyQuaternion(hook.quaternion);
      expect(hookAxis.dot(last[1].clone().sub(last[0]).normalize())).toBeGreaterThan(0.999);
    }
  });

  it('after a release the pool stays allocated but only one segment shows', () => {
    const w = woundWorld();
    const views = new BotViews(w, new Scene());
    views.sync();
    views.update(1, 1 / 60);
    const view = views.get(0)!;
    const pool = (view as unknown as { segs: Mesh[] }).segs;
    const grown = pool.length;
    expect(grown).toBeGreaterThan(3);
    const g = w.bots[0].grapple;
    g.phase = 'flying';
    g.hookPos.set(10, 10, 10);
    views.update(1, 1 / 60);
    expect(pool).toHaveLength(grown);
    expect(cableSegments(view)).toHaveLength(1);
  });

  it('dispose() frees the pooled segments’ shared geometry and material once each', () => {
    const w = woundWorld();
    const scene = new Scene();
    const views = new BotViews(w, scene);
    views.sync();
    views.update(1, 1 / 60);
    const view = views.get(0)!;
    const pool = (view as unknown as { segs: Mesh[] }).segs;
    expect(pool.length).toBeGreaterThan(3);
    expect(new Set(pool.map((m) => m.geometry)).size).toBe(1);
    expect(new Set(pool.map((m) => m.material)).size).toBe(1);
    const mine = resources([...scene.children].slice(0, 5));
    const geoDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const matDispose = vi.spyOn(Material.prototype, 'dispose');
    view.dispose(scene);
    expect(scene.children).toHaveLength(5);
    for (const m of pool) expect(m.parent?.parent ?? null).toBeNull(); // the segment group left the scene
    const freedGeo = geoDispose.mock.contexts;
    const freedMat = matDispose.mock.contexts;
    expect(freedGeo.filter((c) => c === pool[0].geometry)).toHaveLength(1);
    expect(freedMat.filter((c) => c === pool[0].material)).toHaveLength(1);
    expect(new Set(freedGeo)).toEqual(mine.geometries);
    expect(freedGeo).toHaveLength(mine.geometries.size);
    expect(freedMat).toHaveLength(mine.materials.size);
  });
});

describe('parry flash (flash-parry-dead-code)', () => {
  it('a successful parry flashes the defender’s field instead of blinking it out', () => {
    const w = makeWorld(['strider', 'strider'], (t) => {
      t.movement.gravity = 0;
      t.movement.airDragLinear = 0;
      t.movement.airDragQuadratic = 0;
    });
    const scene = new Scene();
    const views = new BotViews(w, scene);
    views.sync();
    placeBot(w, 0, [0, 20, 0], [0, 0, -mph(85)]);
    placeBot(w, 1, [0, 20, -12]);
    const field = views.get(1)!.root.getObjectByName('parryField') as Mesh;
    const opacity = () => (field.material as Material).opacity;

    // One render frame per tick, events handed to the views as main.ts does.
    let parryTick = -1;
    const shown: boolean[] = [];
    const opacities: number[] = [];
    let swung = false;
    run(w, 90, (t, i) => {
      for (const e of w.events as SimEvent[]) views.handle(e);
      if (w.events.some((e) => e.type === 'parry')) parryTick = t - 1;
      views.update(1, DT);
      shown.push(field.visible);
      opacities.push(opacity());
      i[0].aim.set(0, 0, -1);
      const d = w.bots[0].pos.distanceTo(w.bots[1].pos);
      if (!swung && d < 5) i[0].mace = swung = true;
      if (d < 9) i[1].defense = true;
    });
    expect(parryTick).toBeGreaterThan(0);
    expect(w.bots[1].parryTimer).toBe(0);
    // The flash: visible and brighter than the 0.22 idle field for the next ~0.2 s.
    const after = shown.slice(parryTick + 1, parryTick + 1 + Math.floor(0.2 / DT));
    expect(after.every(Boolean)).toBe(true);
    expect(opacities[parryTick + 1]).toBeGreaterThan(0.6);
    // Then it fades out.
    expect(shown[shown.length - 1]).toBe(false);
  });
});

describe('the unbound mace stays out of sight (Phase 1: no swinging)', () => {
  it('an idle mace shows neither its head nor its chain, and a swinging one shows both', () => {
    const w = makeWorld(['strider']);
    const bot = w.bots[0];
    run(w, 10);
    const scene = new Scene();
    const view = new BotView(bot);
    view.addTo(scene);
    const parts = view as unknown as { maceHead: Mesh; chain: Mesh };
    expect(bot.mace.phase).toBe('idle');
    for (let i = 0; i < 3; i++) view.update(bot, 1, DT, () => null);
    expect(parts.maceHead.visible).toBe(false);
    expect(parts.chain.visible).toBe(false);
    bot.mace.phase = 'swing';
    bot.mace.pos.copy(bot.pos).add(new Vector3(2, 0, 0));
    view.update(bot, 1, DT, () => null);
    expect(parts.maceHead.visible).toBe(true);
    expect(parts.chain.visible).toBe(true);
    view.dispose(scene);
  });
});

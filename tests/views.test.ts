import { BufferGeometry, Material, Mesh, Scene, type Object3D } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotView } from '../src/render/botView';
import { BotViews } from '../src/render/botViews';
import { DT, mph } from '../src/sim/constants';
import type { SimEvent } from '../src/sim/events';
import { makeWorld, placeBot, run } from './helpers';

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

import { Box3, Color, Mesh, MeshStandardMaterial, Scene, type BufferGeometry, type Material, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneLoadout, partsForSocket, SOCKETS, type Loadout } from '../src/data/loadout';
import { DEFAULT_ANCHORS, PART_SHAPES, SOCKET_ANCHOR, type Anchor } from '../src/data/partShapes';
import type { SocketType } from '../src/data/parts';
import { DEFAULT_PRESET, PRESETS, presetById } from '../src/data/presets';
import { assembleBot, type BotAssembly } from '../src/render/assembly/assembler';
import { BotView } from '../src/render/botView';
import { HEAT_BAND_COLOR, heatBand, heatFlicker } from '../src/render/heatBands';
import { GLOW } from '../src/render/materials';
import { TICK_RATE } from '../src/sim/constants';
import { makeWorld } from './helpers';

const build = (l: Loadout = DEFAULT_PRESET.loadout) => assembleBot(l, DEFAULT_PRESET.paint);
const swap = (socket: SocketType, part: string): Loadout => {
  const l = cloneLoadout(DEFAULT_PRESET.loadout);
  l[socket] = { part, mk: 0, evolution: null };
  return l;
};
const tris = (g: BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
const meshesUnder = (o: Object3D) => {
  const out: Mesh[] = [];
  o.traverse((c) => {
    if (c instanceof Mesh) out.push(c);
  });
  return out;
};
/** A socket's own meshes (not those of the sockets it carries). */
const ownMeshes = (a: BotAssembly, s: SocketType) => a.sockets[s].children.filter((c): c is Mesh => c instanceof Mesh);
const isPlume = (a: BotAssembly, m: Mesh) => a.plumes.some((p) => p.mesh === m);

describe('six-socket assembler (render/assembly)', () => {
  it('every one of the 36 parts builds into its socket as finite, non-empty geometry', () => {
    for (const s of SOCKETS) {
      for (const part of partsForSocket(s)) {
        const a = build(swap(s, part.id));
        const own = ownMeshes(a, s).filter((m) => !isPlume(a, m));
        expect(own.length, part.id).toBeGreaterThan(0);
        for (const m of own) {
          const pos = m.geometry.attributes.position.array as Float32Array;
          expect(pos.length, part.id).toBeGreaterThan(0);
          expect(pos.every(Number.isFinite), part.id).toBe(true);
        }
      }
    }
  });

  it('the heaviest part in every socket, all at once, stays under the 4k-triangle budget, as does every preset', () => {
    const worst = cloneLoadout(DEFAULT_PRESET.loadout);
    for (const s of SOCKETS) {
      let most = -1;
      for (const part of partsForSocket(s)) {
        const a = build(swap(s, part.id));
        const t = ownMeshes(a, s).reduce((n, m) => n + tris(m.geometry), 0);
        if (t > most) {
          most = t;
          worst[s] = { part: part.id, mk: 0, evolution: null };
        }
      }
    }
    const a = build(worst);
    // The count is honest: every mesh in the bot, plumes included.
    expect(a.triangles).toBe(meshesUnder(a.root).reduce((n, m) => n + tris(m.geometry), 0));
    expect(a.triangles).toBeLessThan(4000);
    for (const p of PRESETS) expect(assembleBot(p.loadout, p.paint).triangles, p.id).toBeLessThan(4000);
  });

  it('is merged, flat-shaded stylized shapes: no raw box primitives, no textures over 512 px, a few dozen draw calls', () => {
    for (const p of PRESETS) {
      const a = assembleBot(p.loadout, p.paint);
      const ms = meshesUnder(a.root);
      expect(ms.length, p.id).toBeLessThanOrEqual(40);
      for (const m of ms) {
        expect(m.geometry.type).not.toBe('BoxGeometry');
        for (const mat of ([] as Material[]).concat(m.material)) {
          for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap']) {
            const tex = (mat as unknown as Record<string, { image?: { width: number; height: number } } | null>)[key];
            if (tex?.image) expect(Math.max(tex.image.width, tex.image.height)).toBeLessThanOrEqual(512);
          }
        }
        if (isPlume(a, m)) continue;
        // Faceted: non-indexed, so every triangle keeps its own face normal; nothing but position and normal.
        expect(m.geometry.index, m.name).toBeNull();
        expect(Object.keys(m.geometry.attributes).sort(), m.name).toEqual(['normal', 'position']);
      }
    }
  });

  it('paints Matte-vs-Metal PBR: matte paint zones in the scheme colours over a metal frame, emissive glow', () => {
    const p = presetById('ripper')!;
    const m = assembleBot(p.loadout, p.paint).materials;
    for (const paint of [m.primary, m.secondary]) {
      expect(paint).toBeInstanceOf(MeshStandardMaterial);
      expect(paint.metalness).toBeLessThan(0.15);
      expect(paint.roughness).toBeGreaterThan(0.6);
    }
    expect(m.primary.color.getHex()).toBe(p.paint.primary);
    expect(m.secondary.color.getHex()).toBe(p.paint.secondary);
    expect(m.frame.color.getHex()).toBe(p.paint.frame);
    for (const metal of [m.frame, m.chrome, m.dark]) {
      expect(metal.metalness).toBeGreaterThan(0.7);
      expect(metal.roughness).toBeLessThan(0.5);
    }
    // Glow colours are pushed past the bloom threshold; paint never is.
    expect(Math.max(m.glow.color.r, m.glow.color.g, m.glow.color.b)).toBeGreaterThan(1);
    expect(Math.max(m.primary.color.r, m.primary.color.g, m.primary.color.b)).toBeLessThanOrEqual(1);
  });

  it('hangs the sockets on their anchors: legs carry the core at the hip, the core carries head, arms and shoulder', () => {
    for (const p of PRESETS) {
      const a = assembleBot(p.loadout, p.paint);
      expect(a.sockets.legs.parent).toBe(a.root);
      expect(a.sockets.core.parent).toBe(a.sockets.legs);
      for (const s of ['head', 'arm_l', 'arm_r', 'shoulder'] as const) expect(a.sockets[s].parent, s).toBe(a.sockets.core);
      const anchors = (from: SocketType, name: Anchor) => PART_SHAPES[p.loadout[from].part].anchors?.[name] ?? DEFAULT_ANCHORS[name];
      for (const s of SOCKETS) {
        const at = SOCKET_ANCHOR[s];
        if (!at) continue;
        const want = anchors(s === 'core' ? 'legs' : 'core', at);
        expect(a.sockets[s].position.toArray(), `${p.id}.${s}`).toEqual([...want]);
      }
      // The left arm is built mirrored across the bot's centre line.
      expect(a.sockets.arm_l.scale.x).toBe(-1);
      expect(a.sockets.arm_r.scale.x).toBe(1);
      expect(a.sockets.arm_l.position.x).toBeLessThan(0);
      expect(a.sockets.arm_r.position.x).toBeGreaterThan(0);
    }
  });

  it('stands on its feet: every legs part puts the soles at y = -1 (the legless hover turbines float just above)', () => {
    for (const part of partsForSocket('legs')) {
      const a = build(swap('legs', part.id));
      a.root.updateMatrixWorld(true);
      const box = new Box3();
      for (const m of meshesUnder(a.root)) if (!isPlume(a, m)) box.expandByObject(m);
      if (part.id === 'legs_hover_turbines') {
        expect(box.min.y).toBeGreaterThan(-0.95);
        expect(box.min.y).toBeLessThan(-0.7);
      } else expect(box.min.y, part.id).toBeCloseTo(-1, 1);
      expect(box.max.y - box.min.y, part.id).toBeGreaterThan(1.6);
      expect(box.max.y - box.min.y, part.id).toBeLessThan(3.2);
      expect(Math.max(-box.min.x, box.max.x), part.id).toBeLessThan(2);
    }
  });

  it('every preset sheds armour at each Instability stage and has thruster ports with hidden plumes', () => {
    for (const p of PRESETS) {
      const a = assembleBot(p.loadout, p.paint);
      expect(a.shear[0]).toHaveLength(0);
      for (const s of [1, 2, 3]) expect(a.shear[s].length, `${p.id} stage ${s}`).toBeGreaterThan(0);
      expect(a.plumes.length, p.id).toBeGreaterThanOrEqual(3);
      for (const pl of a.plumes) expect(pl.mesh.visible).toBe(false);
    }
  });

  it('builds deterministically: the same loadout gives the same meshes', () => {
    const names = (a: BotAssembly) => meshesUnder(a.root).map((m) => `${m.name}:${tris(m.geometry)}`);
    const l = presetById('glacier')!.loadout;
    expect(names(build(l))).toEqual(names(build(l)));
  });
});

describe('heat readout bands (render/heatBands.ts)', () => {
  it('cyan below 50 %, amber from 50 %, red from 85 %, dark while stalled', () => {
    expect(heatBand(0, 0)).toBe('cool');
    expect(heatBand(49.9, 0)).toBe('cool');
    expect(heatBand(50, 0)).toBe('warm');
    expect(heatBand(84.9, 0)).toBe('warm');
    expect(heatBand(85, 0)).toBe('hot');
    expect(heatBand(100, 0)).toBe('hot');
    expect(heatBand(100, 0.5)).toBe('stalled');
    expect(heatBand(10, 0.01)).toBe('stalled');
  });

  it('the red flicker stays within 0.55–1', () => {
    for (let t = 0; t < 5; t += 0.013) {
      expect(heatFlicker(t)).toBeGreaterThanOrEqual(0.55 - 1e-9);
      expect(heatFlicker(t)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('a bot view colours its nozzles by heat band and stretches its plumes on a quick-boost', () => {
    const w = makeWorld(['strider']);
    w.setChassis(0, { name: 'Strider', loadout: DEFAULT_PRESET.loadout });
    const bot = w.bots[0];
    const scene = new Scene();
    const view = new BotView(bot);
    view.addTo(scene);
    const asm = (view as unknown as { assembly: BotAssembly }).assembly;
    const nozzle = asm.materials.nozzle.color;
    const dt = 1 / TICK_RATE;
    /** Nozzle colour over the band colour, per channel (the band's brightest channel is a clean ratio). */
    const ratio = (hex: number) => {
      const ref = new Color(hex);
      return [nozzle.r / Math.max(ref.r, 1e-6), nozzle.g / Math.max(ref.g, 1e-6), nozzle.b / Math.max(ref.b, 1e-6)];
    };
    bot.heat = 20;
    view.update(bot, 1, dt, () => null);
    expect(ratio(HEAT_BAND_COLOR.cool)[1]).toBeCloseTo(GLOW, 3);
    expect(asm.plumes.every((p) => !p.mesh.visible)).toBe(true);
    bot.heat = 60;
    view.update(bot, 1, dt, () => null);
    expect(ratio(HEAT_BAND_COLOR.warm)[0]).toBeCloseTo(GLOW, 3);
    bot.overheat = 1;
    view.update(bot, 1, dt, () => null);
    expect(Math.max(nozzle.r, nozzle.g, nozzle.b)).toBeLessThan(0.5);
    bot.overheat = 0;
    bot.heat = 10;
    bot.boostTime = 0.3;
    view.update(bot, 1, dt, () => null);
    expect(asm.plumes.every((p) => p.mesh.visible && p.mesh.scale.y > 1.5)).toBe(true);
    view.dispose(scene);
  });
});

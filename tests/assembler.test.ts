import { Box3, Color, Matrix4, Mesh, MeshStandardMaterial, Scene, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { cloneLoadout, partsForSocket, SOCKETS, type Loadout } from '../src/data/loadout';
import { DEFAULT_ANCHORS, PART_SHAPES, SOCKET_ANCHOR, type Anchor } from '../src/data/partShapes';
import type { SocketType } from '../src/data/parts';
import { DEFAULT_PRESET, PRESETS, presetById } from '../src/data/presets';
import { assembleBot, COOL_COLOR, HOT_COLOR, type BotAssembly } from '../src/render/assembly/assembler';
import { BotView } from '../src/render/botView';
import { HEAT_BAND_COLOR, heatBand, heatFlicker } from '../src/render/heatBands';
import { GLOW_LUM, glowLum, glowLuminance } from '../src/render/materials';
import { BLOOM } from '../src/render/postprocessing';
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

  it('is merged stylized shapes: no raw box primitives, no textures over 512 px, a few dozen draw calls', () => {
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
        // Non-indexed, nothing but position and normal: blocks, wedges and slats keep their face normals, and
        // round shapes carry creased smooth ones (shapeKit).
        expect(m.geometry.index, m.name).toBeNull();
        expect(Object.keys(m.geometry.attributes).sort(), m.name).toEqual(['normal', 'position']);
      }
    }
  });

  it('paints Matte-vs-Metal PBR in the five-colour palette: matte paint zones over a #3A414C metal frame, emissive glow', () => {
    // Build Prompt: #3A414C, #FF5E1A, #1E6BFF, #F4F6F8, #1E2229. Master Design §5: matte armour at roughness
    // 0.72–0.85, brushed-metal frames at metallic 0.88. Visual Direction §2: metals 0.85–0.95 / 0.18–0.40.
    const PALETTE_HEX = [0x3a414c, 0xff5e1a, 0x1e6bff, 0xf4f6f8, 0x1e2229];
    for (const p of PRESETS) {
      const m = assembleBot(p.loadout, p.paint).materials;
      for (const paint of [m.primary, m.secondary]) {
        expect(paint).toBeInstanceOf(MeshStandardMaterial);
        expect(paint.metalness, p.id).toBeLessThan(0.15);
        expect(paint.roughness, p.id).toBeGreaterThanOrEqual(0.72);
        expect(paint.roughness, p.id).toBeLessThanOrEqual(0.85);
      }
      expect(m.primary.color.getHex()).toBe(p.paint.primary);
      expect(m.secondary.color.getHex()).toBe(p.paint.secondary);
      expect(m.frame.color.getHex(), p.id).toBe(0x3a414c);
      expect(m.frame.metalness).toBe(0.88);
      for (const mat of [m.primary, m.secondary, m.frame, m.chrome, m.dark]) expect(PALETTE_HEX, p.id).toContain(mat.color.getHex());
      for (const metal of [m.frame, m.chrome, m.dark]) {
        expect(metal.metalness, p.id).toBeGreaterThanOrEqual(0.85);
        expect(metal.metalness, p.id).toBeLessThanOrEqual(0.95);
        expect(metal.roughness, p.id).toBeGreaterThanOrEqual(0.18);
        expect(metal.roughness, p.id).toBeLessThanOrEqual(0.4);
      }
    }
    const p = presetById('ripper')!;
    const m = assembleBot(p.loadout, p.paint).materials;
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

  it('every preset sheds armour at 50 % and 100 % Instability (150 % is arcs and smoke) and has thruster ports with hidden plumes', () => {
    for (const p of PRESETS) {
      const a = assembleBot(p.loadout, p.paint);
      expect(a.shear[0]).toHaveLength(0);
      for (const s of [1, 2]) expect(a.shear[s].length, `${p.id} stage ${s}`).toBeGreaterThan(0);
      expect(a.shear[3], `${p.id} stage 3`).toHaveLength(0);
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

describe('spinning parts', () => {
  it('a mirrored spinner turns the other way, so the pair stays a mirror image (Glacier\'s hover fans)', () => {
    const p = presetById('glacier')!;
    const w = makeWorld(['strider']);
    w.setChassis(0, { name: p.name, loadout: p.loadout });
    const bot = w.bots[0];
    const scene = new Scene();
    const view = new BotView(bot, null, null, p.paint);
    view.addTo(scene);
    const spinners = (view as unknown as { assembly: BotAssembly }).assembly.spinners;
    const mirror = new Matrix4().makeScale(-1, 1, 1);
    let pairs = 0;
    for (let frame = 0; frame < 9; frame++) {
      view.update(bot, 1, 1 / 60, () => null);
      for (let i = 0; i + 1 < spinners.length; i++) {
        const [a, b] = [spinners[i].mesh, spinners[i + 1].mesh];
        if (a.parent !== b.parent || a.scale.x !== 1 || b.scale.x !== -1) continue;
        a.updateMatrix();
        b.updateMatrix();
        const want = mirror.clone().multiply(a.matrix).elements;
        b.matrix.elements.forEach((e, k) => expect(e).toBeCloseTo(want[k], 9));
        if (frame === 0) pairs++;
      }
    }
    expect(pairs).toBeGreaterThan(0);
    view.dispose(scene);
  });
});

describe('heat readout bands (render/heatBands.ts)', () => {
  /** A Strider view, its materials and a one-tick update(). */
  const viewOf = () => {
    const w = makeWorld(['strider']);
    w.setChassis(0, { name: 'Strider', loadout: DEFAULT_PRESET.loadout });
    const bot = w.bots[0];
    const scene = new Scene();
    const view = new BotView(bot);
    view.addTo(scene);
    const asm = view.assembly;
    const update = () => view.update(bot, 1, 1 / TICK_RATE, () => null);
    return { bot, scene, view, asm, m: asm.materials, update };
  };

  /** `c` over the colour `hex` on its lit channels, asserting one ratio for all (the hue is kept). */
  const hueKept = (c: Color, hex: number): number => {
    const ref = new Color(hex);
    const k = [c.r / ref.r, c.g / ref.g, c.b / ref.b].filter((_, i) => [ref.r, ref.g, ref.b][i] > 0.01);
    for (const x of k) expect(x).toBeCloseTo(k[0], 6);
    return k[0];
  };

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

  it('the red flicker stays within 0.75–1, so a focal nozzle still blooms at its dimmest', () => {
    let lo = 1;
    for (let t = 0; t < 5; t += 0.013) {
      const f = heatFlicker(t);
      expect(f).toBeGreaterThanOrEqual(0.75 - 1e-9);
      expect(f).toBeLessThanOrEqual(1 + 1e-9);
      lo = Math.min(lo, f);
    }
    expect(lo).toBeLessThan(0.8); // it does flicker
    expect(0.75 * GLOW_LUM.focal).toBeGreaterThanOrEqual(1.2 * BLOOM.threshold - 1e-9);
  });

  it('nozzles bloom at focal luminance in every band (the red flicker dips to 0.75 of it); plumes never bloom', () => {
    const { bot, scene, view, asm, m, update } = viewOf();
    const lum = () => glowLuminance(m.nozzle.color);
    for (const [heat, band] of [
      [20, 'cool'],
      [60, 'warm'],
    ] as const) {
      bot.heat = heat;
      update();
      hueKept(m.nozzle.color, HEAT_BAND_COLOR[band]);
      expect(lum(), band).toBeCloseTo(GLOW_LUM.focal, 6);
      hueKept(m.plume.color, HEAT_BAND_COLOR[band]);
      expect(glowLuminance(m.plume.color), band).toBeCloseTo(GLOW_LUM.plume, 6);
    }
    expect(asm.plumes.every((p) => !p.mesh.visible)).toBe(true); // idle: no exhaust
    bot.heat = 92;
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < 2 * TICK_RATE; i++) {
      update();
      hueKept(m.nozzle.color, HEAT_BAND_COLOR.hot);
      lo = Math.min(lo, lum());
      hi = Math.max(hi, lum());
      expect(glowLuminance(m.plume.color)).toBeLessThanOrEqual(GLOW_LUM.plume + 1e-9);
    }
    expect(lo).toBeGreaterThanOrEqual(1.2 * BLOOM.threshold - 1e-9); // blooms through the flicker
    expect(hi - lo).toBeGreaterThan(0.1 * GLOW_LUM.focal); // and visibly flickers
    expect(Math.abs(hi / GLOW_LUM.focal - 1)).toBeLessThan(0.05); // at its peak, as bright as cyan and amber
    // Stalled: dark, never blooming.
    bot.heat = 60;
    bot.overheat = 1;
    for (let i = 0; i < 20; i++) {
      update();
      expect(lum()).toBeLessThanOrEqual(0.9);
    }
    bot.overheat = 0;
    bot.heat = 10;
    bot.boostTime = 0.3;
    update();
    expect(asm.plumes.every((p) => p.mesh.visible && p.mesh.scale.y > 1.5)).toBe(true);
    view.dispose(scene);
  });

  it('bloom roles by luminance: visor and nozzles bloom from the first frame, accents and plumes never do', () => {
    // glowLum keeps the hue whatever the luminance, and caps the multiplier at 10 (black stays black).
    for (const hex of [HEAT_BAND_COLOR.cool, HEAT_BAND_COLOR.warm, HEAT_BAND_COLOR.hot, HOT_COLOR, COOL_COLOR, 0xff5e1a]) {
      const c = glowLum(new Color(), hex, GLOW_LUM.focal);
      expect(glowLuminance(c)).toBeCloseTo(GLOW_LUM.focal, 9);
      expect(hueKept(c, hex)).toBeLessThanOrEqual(10);
    }
    expect(glowLuminance(glowLum(new Color(), 0x000000, GLOW_LUM.focal))).toBe(0);
    expect(glowLuminance(glowLum(new Color(), 0x060606, GLOW_LUM.focal))).toBeLessThan(0.02); // ×10 at most
    for (const p of PRESETS) {
      const m = assembleBot(p.loadout, p.paint).materials;
      expect(glowLuminance(m.glow.color), p.id).toBeCloseTo(GLOW_LUM.focal, 6);
      expect(glowLuminance(m.nozzle.color), p.id).toBeCloseTo(GLOW_LUM.focal, 6);
      for (const g of [m.accent, m.hot, m.reactor, m.cool, m.plume]) expect(glowLuminance(g.color), p.id).toBeLessThanOrEqual(0.9);
      for (const [g, hex] of [
        [m.glow, p.paint.glow],
        [m.accent, p.paint.glow],
        [m.hot, HOT_COLOR],
        [m.reactor, HOT_COLOR],
        [m.cool, COOL_COLOR],
        [m.nozzle, HEAT_BAND_COLOR.cool],
        [m.plume, HEAT_BAND_COLOR.cool],
      ] as const) {
        expect(hueKept(g.color, hex), p.id).toBeLessThanOrEqual(10);
      }
    }
  });

  it('the glow (visor) finish is on heads only and the reactor on cores only (every core has one); paint-glow trim elsewhere is the non-blooming accent', () => {
    for (const [id, recipe] of Object.entries(PART_SHAPES)) {
      if (recipe.shapes.some((sh) => sh.f === 'glow')) expect(id, id).toMatch(/^head_/);
      expect(recipe.shapes.some((sh) => sh.f === 'reactor'), id).toBe(id.startsWith('core_'));
    }
    expect(Object.values(PART_SHAPES).some((r) => r.shapes.some((sh) => sh.f === 'accent'))).toBe(true);
  });

  it('at rest only visors and nozzles bloom: at most 3 % of the hull on every preset (4 % for any one-part swap)', () => {
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    /** Blooming surface over solid (painted and metal) surface, at heat 0 and Instability 0. */
    const bloomShare = (l: Loadout, paint: (typeof PRESETS)[number]['paint']) => {
      const asm = assembleBot(l, paint);
      asm.root.updateMatrixWorld(true);
      let solid = 0;
      let bloom = 0;
      for (const mesh of meshesUnder(asm.root)) {
        if (!mesh.visible) continue;
        const pos = mesh.geometry.attributes.position;
        const idx = mesh.geometry.index;
        const n = idx ? idx.count : pos.count;
        let area = 0;
        for (let i = 0; i < n; i += 3) {
          a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld);
          area += b.sub(a).cross(c.sub(a)).length() / 2;
        }
        const mat = mesh.material as Material & { color: Color };
        if (mat instanceof MeshStandardMaterial) solid += area;
        else if (glowLuminance(mat.color) > BLOOM.threshold) bloom += area;
      }
      return bloom / solid;
    };
    for (const p of PRESETS) {
      const share = bloomShare(p.loadout, p.paint);
      expect(share, p.id).toBeGreaterThan(0.005); // visors and nozzles do bloom
      expect(share, p.id).toBeLessThanOrEqual(0.03);
    }
    for (const p of PRESETS) {
      for (const socket of SOCKETS) {
        for (const part of partsForSocket(socket)) {
          const l = cloneLoadout(p.loadout);
          l[socket] = { part: part.id, mk: 0, evolution: null };
          expect(bloomShare(l, p.paint), `${p.id} + ${part.id}`).toBeLessThanOrEqual(0.04);
        }
      }
    }
  });

  it('the hit-stun visor is the brightest thing on the bot; an overheat blinks the visor amber at 8 Hz', () => {
    const { bot, scene, view, m, update } = viewOf();
    update();
    expect(glowLuminance(m.glow.color)).toBeCloseTo(GLOW_LUM.focal, 6);
    bot.hitstun = 0.4;
    update();
    expect(m.glow.color.r).toBeGreaterThan(5 * m.glow.color.g); // red
    expect(glowLuminance(m.glow.color)).toBeGreaterThanOrEqual(1.3);
    expect(glowLuminance(m.glow.color)).toBeCloseTo(GLOW_LUM.hit, 6);
    bot.hitstun = 0;
    bot.overheat = 1.5;
    const seen: number[] = [];
    for (let i = 0; i < TICK_RATE / 2; i++) {
      update();
      hueKept(m.glow.color, 0xffb000);
      seen.push(glowLuminance(m.glow.color));
    }
    expect([...new Set(seen.map((v) => v.toFixed(6)))].sort()).toEqual([(0.2).toFixed(6), GLOW_LUM.focal.toFixed(6)]);
    let flips = 0;
    for (let i = 1; i < seen.length; i++) if (seen[i] !== seen[i - 1]) flips++;
    expect(flips).toBeGreaterThanOrEqual(6); // 8 Hz: 8 half-blinks in half a second
    expect(flips).toBeLessThanOrEqual(9);
    view.dispose(scene);
  });

  it('the reactor is an accent until the core shows (100 %), then blooms, pulsing ±20 % about focal', () => {
    const { bot, scene, view, m, update } = viewOf();
    for (const inst of [0, 60]) {
      bot.instability = inst;
      update();
      hueKept(m.reactor.color, HOT_COLOR);
      expect(glowLuminance(m.reactor.color), `${inst}`).toBeCloseTo(GLOW_LUM.accent, 6);
    }
    for (const inst of [100, 150]) {
      bot.instability = inst;
      let lo = Infinity;
      let hi = 0;
      for (let i = 0; i < TICK_RATE; i++) {
        update();
        hueKept(m.reactor.color, HOT_COLOR);
        expect(glowLuminance(m.hot.color), `${inst}`).toBeCloseTo(GLOW_LUM.accent, 6); // plasma trim stays trim
        const l = glowLuminance(m.reactor.color);
        lo = Math.min(lo, l);
        hi = Math.max(hi, l);
      }
      expect(lo, `${inst}`).toBeGreaterThanOrEqual(0.8 * GLOW_LUM.focal - 1e-9);
      expect(lo, `${inst}`).toBeGreaterThan(BLOOM.threshold);
      expect(hi, `${inst}`).toBeLessThanOrEqual(1.2 * GLOW_LUM.focal + 1e-9);
      expect(hi - lo, `${inst}`).toBeGreaterThan(0.3 * GLOW_LUM.focal); // it pulses
    }
    view.dispose(scene);
  });

  it('only the visor, the nozzles and, from 100 %, the core\'s reactor bloom: plasma trim on other parts never does', () => {
    for (const p of PRESETS) {
      const w = makeWorld(['strider']);
      w.setChassis(0, { name: p.name, loadout: p.loadout });
      const bot = w.bots[0];
      const scene = new Scene();
      const view = new BotView(bot, null, null, p.paint);
      view.addTo(scene);
      const asm = view.assembly;
      const m = asm.materials;
      const all = meshesUnder(asm.root);
      const reactors = all.filter((x) => x.material === m.reactor);
      expect(reactors.length, p.id).toBeGreaterThan(0);
      for (const x of reactors) expect(x.parent, `${p.id} ${x.name}`).toBe(asm.sockets.core);
      for (const inst of [0, 60, 120, 160]) {
        bot.instability = inst;
        const allowed: Material[] = inst >= 100 ? [m.glow, m.nozzle, m.reactor] : [m.glow, m.nozzle];
        let reactorBloomed = false;
        for (let i = 0; i < TICK_RATE / 2; i++) {
          view.update(bot, 1, 1 / TICK_RATE, () => null);
          for (const x of all) {
            const mat = x.material as Material & { color: Color };
            if (!x.visible || mat instanceof MeshStandardMaterial || glowLuminance(mat.color) <= BLOOM.threshold) continue;
            expect(allowed.includes(mat), `${p.id} at ${inst} %: ${x.name} blooms`).toBe(true);
            if (mat === m.reactor) reactorBloomed = true;
          }
        }
        expect(reactorBloomed, `${p.id} at ${inst} %`).toBe(inst >= 100);
      }
      view.dispose(scene);
    }
  });

  it('hit-stop freezes the view (springs, spinners, plumes, glow clocks) and shakes it along the hit instead', () => {
    const p = PRESETS.find((q) => assembleBot(q.loadout, q.paint).spinners.length > 0)!;
    expect(p).toBeTruthy();
    const w = makeWorld(['strider']);
    w.setChassis(0, { name: p.name, loadout: p.loadout });
    const bot = w.bots[0];
    const scene = new Scene();
    const view = new BotView(bot, null, null, p.paint);
    view.addTo(scene);
    const asm = view.assembly;
    const dt = 1 / 60;
    const update = (alpha = 1) => view.update(bot, alpha, dt, () => null);
    // Turning hard on a quick-boost at red heat with an exposed core: every spring, spinner and clock is busy.
    bot.heat = 92;
    bot.instability = 120;
    bot.boostTime = 0.2;
    bot.vel.set(14, 0, -4);
    update();
    bot.vel.set(-10, 0, -9);
    update();
    const snap = () =>
      JSON.stringify({
        body: view.body.rotation.toArray(),
        spin: asm.spinners.map((s) => s.mesh.quaternion.toArray()),
        plumes: asm.plumes.map((pl) => [pl.mesh.scale.toArray(), pl.mesh.visible]),
        glow: [asm.materials.nozzle.color, asm.materials.plume.color, asm.materials.glow.color, asm.materials.reactor.color].map((c) => c.toArray()),
      });
    // Frozen by a ram, its launch stored along +X.
    bot.hitstop = 0.06;
    bot.hasPendingLaunch = true;
    bot.pendingLaunch.set(25, 0, 0);
    update();
    const frozen = snap();
    const shake: number[] = [];
    for (let i = 0; i < 4; i++) {
      update(i / 4);
      expect(snap()).toBe(frozen); // bit-identical
      expect(view.renderPos.toArray()).toEqual(bot.pos.toArray()); // pinned, whatever alpha
      const off = view.root.position.clone().sub(view.renderPos);
      expect(Math.abs(off.y) + Math.abs(off.z)).toBeLessThan(1e-12); // along the hit only
      shake.push(off.x);
    }
    for (const x of shake) {
      expect(Math.abs(x)).toBeCloseTo(0.03 * (0.06 / 0.08), 9); // 2.25 cm for a 60 ms ram freeze
    }
    for (let i = 1; i < shake.length; i++) expect(Math.sign(shake[i])).toBe(-Math.sign(shake[i - 1])); // every frame
    // Released: the shake stops and the view moves again.
    bot.hitstop = 0;
    bot.hasPendingLaunch = false;
    update();
    expect(view.root.position.toArray()).toEqual(view.renderPos.toArray());
    update();
    expect(snap()).not.toBe(frozen);
    view.dispose(scene);
  });
});

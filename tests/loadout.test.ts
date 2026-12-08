import { describe, expect, it } from 'vitest';
import { testFloor } from '../src/arenas/scrapyardGreybox';
import {
  cloneLoadout,
  effectiveStats,
  loadoutKey,
  loadoutStats,
  partById,
  partsForSocket,
  SOCKETS,
  stockLoadout,
  validateLoadout,
  type Loadout,
  type MkLevel,
} from '../src/data/loadout';
import { PART_SHAPES } from '../src/data/partShapes';
import { MECH_PARTS } from '../src/data/parts';
import { DEFAULT_PRESET, PRESETS, presetById } from '../src/data/presets';
import { ARCHETYPES, type ArchetypeProfile } from '../src/sim/archetypes';
import { profileOf } from '../src/sim/bot';
import { COOL_RATE, PROFILE_BOUNDS, profileFromLoadout, REFERENCE, weightClass } from '../src/sim/loadoutProfile';
import { defaultTuning } from '../src/sim/tuning';
import { World } from '../src/sim/world';

const preset = (id: string) => presetById(id)!;
const profile = (id: string) => profileFromLoadout(preset(id).loadout, preset(id).name);
const swap = (l: Loadout, socket: keyof Loadout, part: string, mk: MkLevel = 0): Loadout => {
  const c = cloneLoadout(l);
  c[socket] = { part, mk, evolution: null };
  return c;
};

describe('parts registry (data/parts.ts)', () => {
  it('holds 36 parts, six per socket, each with two evolutions, and every id is unique', () => {
    expect(MECH_PARTS).toHaveLength(36);
    for (const s of SOCKETS) expect(partsForSocket(s), s).toHaveLength(6);
    for (const p of MECH_PARTS) expect(p.evolutions, p.id).toHaveLength(2);
    const ids = [...MECH_PARTS.map((p) => p.id), ...MECH_PARTS.flatMap((p) => p.evolutions.map((e) => e.id))];
    expect(ids).toHaveLength(108);
    expect(new Set(ids).size).toBe(108);
  });

  it('every part has an assembler recipe, and every recipe belongs to a part (no bespoke per-part code)', () => {
    for (const p of MECH_PARTS) expect(PART_SHAPES[p.id], p.id).toBeDefined();
    for (const id of Object.keys(PART_SHAPES)) expect(partById(id), id).toBeDefined();
  });
});

describe('loadout stats (data/loadout.ts)', () => {
  it('a Mk level adds its own delta to the base: Mk deltas replace each other, they do not stack', () => {
    const part = partById('head_strider_visor')!;
    const at = (mk: MkLevel) => effectiveStats({ part: part.id, mk, evolution: null });
    expect(at(0)).toEqual(part.baseStats);
    expect(at(1).partIntegrity).toBe(part.baseStats.partIntegrity + part.mkUpgrades.mk1.partIntegrity);
    expect(at(3).partIntegrity).toBe(part.baseStats.partIntegrity + part.mkUpgrades.mk3.partIntegrity);
    expect(at(3).thrustPower).toBeCloseTo(part.baseStats.thrustPower + part.mkUpgrades.mk3.thrustPower, 10);
  });

  it('an evolution adds its bonus on top of the Mk level', () => {
    const part = partById('head_strider_visor')!;
    const evo = part.evolutions[1];
    const s = effectiveStats({ part: part.id, mk: 2, evolution: evo.id });
    expect(s.partIntegrity).toBe(part.baseStats.partIntegrity + part.mkUpgrades.mk2.partIntegrity + evo.bonusStats.partIntegrity);
    expect(s.mass).toBe(part.baseStats.mass + part.mkUpgrades.mk2.mass + evo.bonusStats.mass);
  });

  it('totals sum the six sockets, and the ram multiplier is their mean', () => {
    const l = DEFAULT_PRESET.loadout;
    const st = loadoutStats(l);
    let mass = 0;
    let ram = 0;
    for (const s of SOCKETS) {
      mass += partById(l[s].part)!.baseStats.mass;
      ram += partById(l[s].part)!.baseStats.ramDamageMultiplier;
      expect(st.perSocket[s]).toEqual(partById(l[s].part)!.baseStats);
    }
    expect(st.totals.mass).toBe(mass);
    expect(st.ramMultiplier).toBeCloseTo(ram / 6, 10);
  });

  it('validateLoadout catches unknown parts, wrong sockets, bad Mk levels and foreign evolutions; every preset is valid', () => {
    for (const p of PRESETS) expect(validateLoadout(p.loadout), p.id).toEqual([]);
    const l = cloneLoadout(DEFAULT_PRESET.loadout);
    l.head = { part: 'nope', mk: 0, evolution: null };
    l.core = { part: 'head_saw_crest', mk: 0, evolution: null };
    l.legs = { ...l.legs, mk: 4 as MkLevel };
    l.arm_l = { ...l.arm_l, evolution: 'head_strider_hawk' };
    const errors = validateLoadout(l);
    expect(errors).toHaveLength(4);
    expect(errors.join('\n')).toMatch(/head: unknown part/);
    expect(errors.join('\n')).toMatch(/core: "head_saw_crest" belongs in head/);
    expect(errors.join('\n')).toMatch(/legs: Mk level 4/);
    expect(errors.join('\n')).toMatch(/arm_l: "head_strider_hawk" is not an evolution/);
  });

  it('presets are five distinct stock builds with distinct paint, one per number key', () => {
    expect(PRESETS).toHaveLength(5);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(5);
    for (const p of PRESETS) for (const s of SOCKETS) expect(p.loadout[s].mk, `${p.id}.${s}`).toBe(0);
    expect(new Set(PRESETS.map((p) => `${p.paint.primary}/${p.paint.secondary}`)).size).toBe(5);
    expect(stockLoadout({ head: 'a', core: 'b', arm_l: 'c', arm_r: 'd', legs: 'e', shoulder: 'f' }).arm_r).toEqual({ part: 'd', mk: 0, evolution: null });
  });
});

describe('handling from parts (sim/loadoutProfile.ts)', () => {
  const HANDLING = ['mass', 'radius', 'maxGroundSpeed', 'accelMult', 'airControlMult', 'jetMult', 'boostMult', 'heatGainMult', 'knockbackTaken', 'ramMult'] as const;

  it('the Strider preset is the calibration reference: it handles exactly like the strider archetype', () => {
    expect(loadoutStats(preset('strider').loadout).totals).toMatchObject(REFERENCE);
    const p = profile('strider');
    expect(p.id).toBe('strider');
    for (const k of [...HANDLING, 'coolRate'] as const) {
      if (k === 'ramMult') continue; // the parts' own mean (1.0167)
      expect(p[k], k).toBeCloseTo(ARCHETYPES.strider[k], 4);
    }
  });

  it('the Valkyrie and Anvil presets land within 6 % of their archetypes on movement, boost, heat gain, knockback and ram', () => {
    for (const id of ['valkyrie', 'anvil'] as const) {
      const p = profile(id);
      expect(p.id).toBe(id);
      for (const k of HANDLING) expect(Math.abs(p[k] / ARCHETYPES[id][k] - 1), `${id}.${k}`).toBeLessThan(0.06);
    }
  });

  it('lighter, punchier builds run and boost faster; heavy ones shrug off knockback and ram harder', () => {
    const [v, s, a] = ['valkyrie', 'strider', 'anvil'].map(profile);
    const order = (k: keyof ArchetypeProfile, f: (p: ArchetypeProfile) => number = (p) => p[k] as number) => {
      expect(f(v), k).toBeGreaterThan(f(s));
      expect(f(s), k).toBeGreaterThan(f(a));
    };
    order('maxGroundSpeed');
    order('boostMult');
    order('knockbackTaken');
    order('heatGainMult');
    expect(a.ramMult).toBeGreaterThan(s.ramMult);
    expect(a.radius).toBeGreaterThan(v.radius);
  });

  it('weight classes split at 85 and 120 mass units', () => {
    expect(weightClass(84.9)).toBe('valkyrie');
    expect(weightClass(85)).toBe('strider');
    expect(weightClass(120)).toBe('strider');
    expect(weightClass(120.1)).toBe('anvil');
  });

  it('every derived number is rounded to 1e-4, so peers build bit-identical profiles', () => {
    for (const pr of PRESETS) {
      const p = profileFromLoadout(pr.loadout, pr.name);
      for (const k of [...HANDLING, 'coolRate', 'hitstopMult'] as const) {
        expect(Math.abs(p[k] * 1e4 - Math.round(p[k] * 1e4)), `${pr.id}.${k}`).toBeLessThan(1e-6);
      }
    }
  });

  it('every part combination, stock or Mk III, stays inside PROFILE_BOUNDS, with cooling held to 6–40 %/s and rail heat at 1', () => {
    const ids = SOCKETS.map((s) => partsForSocket(s).map((p) => p.id));
    const raw = (l: Loadout) => 16 * Math.exp(0.027 * (loadoutStats(l).totals.coolingRate - REFERENCE.coolingRate));
    for (const mk of [0, 3] as MkLevel[]) {
      const idx = SOCKETS.map(() => 0);
      let builds = 0;
      let clamped = 0;
      for (;;) {
        const l = {} as Loadout;
        SOCKETS.forEach((s, i) => (l[s] = { part: ids[i][idx[i]], mk, evolution: null }));
        const p = profileFromLoadout(l, 'x');
        for (const k of ['coolRate', 'maxGroundSpeed', 'boostMult', 'radius'] as const) {
          const [lo, hi] = PROFILE_BOUNDS[k];
          if (p[k] < lo - 1e-4 || p[k] > hi + 1e-4) expect.fail(`Mk ${mk} ${loadoutKey(l)}: ${k} ${p[k]} outside ${lo}–${hi}`);
        }
        if (p.railHeatMult !== 1) expect.fail(`${loadoutKey(l)}: railHeatMult ${p.railHeatMult}`);
        if (raw(l) > COOL_RATE.max) clamped++;
        builds++;
        let j = 0;
        while (j < SOCKETS.length && ++idx[j] >= ids[j].length) idx[j++] = 0;
        if (j === SOCKETS.length) break;
      }
      expect(builds).toBe(6 ** 6);
      // The cooling clamp is live: some builds would otherwise cool fast enough to make boost-spam free.
      expect(clamped, `Mk ${mk}`).toBeGreaterThan(0);
    }
    expect(PROFILE_BOUNDS.coolRate).toEqual([6, 40]);
  });

  it('Mk upgrades reach the handling: Mk III thrusters out-run stock ones', () => {
    const l = DEFAULT_PRESET.loadout;
    let mk3 = cloneLoadout(l);
    for (const s of SOCKETS) mk3 = swap(mk3, s, l[s].part, 3);
    expect(profileFromLoadout(mk3, 'mk3').maxGroundSpeed).toBeGreaterThan(profileFromLoadout(l, 'stock').maxGroundSpeed);
  });

  it('a socket swap reaches the physics through profileOf, with the loadout copied into the bot', () => {
    const w = new World(testFloor(), defaultTuning());
    w.addBot({ name: 'Strider', loadout: DEFAULT_PRESET.loadout }, 0);
    const bot = w.bots[0];
    const before = profileOf(bot);
    expect(before.displayName).toBe('Strider');
    const heavy = swap(DEFAULT_PRESET.loadout, 'legs', 'legs_quad_fortress');
    expect(partById('legs_quad_fortress')!.baseStats.mass).toBeGreaterThan(partById(DEFAULT_PRESET.loadout.legs.part)!.baseStats.mass);
    w.setChassis(0, { name: 'Custom', loadout: heavy });
    const after = profileOf(bot);
    expect(after.displayName).toBe('Custom');
    expect(after.mass).toBeGreaterThan(before.mass);
    expect(after.knockbackTaken).toBeLessThan(before.knockbackTaken);
    expect(bot.loadout).toEqual(heavy);
    expect(bot.loadout).not.toBe(heavy);
  });
});

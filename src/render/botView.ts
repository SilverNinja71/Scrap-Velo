import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import { DEFAULT_PRESET, presetById, type LoadoutPreset, type PaintScheme } from '../data/presets';
import type { Loadout } from '../data/loadout';
import type { ArchetypeId } from '../sim/archetypes';
import type { Arena } from '../sim/arena';
import { profileOf, type Bot } from '../sim/bot';
import { cablePolyline } from '../sim/cableWrap';
import { muzzle } from '../sim/grapple';
import { assembleBot, HOT_COLOR, type BotAssembly } from './assembly/assembler';
import { heatBand, heatFlicker, HEAT_BAND_COLOR } from './heatBands';
import { GLOW_LUM, metal, toLuminance } from './materials';

/**
 * Callback fired (allocation-free) for each Instability damage stage (50%, 100%, 150%) a bot crosses, once per
 * stage even when one hit crosses several, letting `Fx` burst hull-coloured plate debris as plates shear
 * (50, 100 %), or hot sparks at 150 %.
 */
export type PlateShearHook = (pos: Vector3, dir: Vector3, colorHex: number, stage: 1 | 2 | 3) => void;

/** Modular damage stage (Game Feel spec): pauldrons shear at 50 %, the core shows at 100 %, warning arcs from 150 %. */
function damageStage(instability: number): 0 | 1 | 2 | 3 {
  return instability >= 150 ? 3 : instability >= 100 ? 2 : instability >= 50 ? 1 : 0;
}

/** The preset an archetype bot (tests, Section 1 tools) is drawn as: same id, or the default. */
export function presetFor(bot: Bot): LoadoutPreset {
  return presetById(bot.archetype) ?? DEFAULT_PRESET;
}

/**
 * A bot as the 6-socket assembler builds it (render/assembly) from its loadout and paint, with banking and
 * pitch springs, heat-coloured thruster plumes (cyan, amber from 50 %, flickering red from 85 %, dark while
 * stalled), expressive visor states and 50 / 100 % plate shear, all at zero per-frame allocations.
 * Emissive finishes keep their bloom role (GLOW_LUM): visor and nozzles bloom, accents and plumes never do,
 * and the core's reactor blooms only once it shows. Hit-stop freezes the whole view (springs, spinners,
 * flicker and pulse clocks) and shakes it a few centimetres along the hit instead.
 * The mace and the grapple cable (unbound in Phase 1) are only drawn while in use.
 */
const UP = new Vector3(0, 1, 0);
const visorHit = new Color(0xff2a2a);
const visorOverheat = new Color(0xffb000);
const visorParry = new Color(0x00e5ff);
const bandColor = {
  cool: new Color(HEAT_BAND_COLOR.cool),
  warm: new Color(HEAT_BAND_COLOR.warm),
  hot: new Color(HEAT_BAND_COLOR.hot),
  stalled: new Color(HEAT_BAND_COLOR.stalled),
};
const hotBase = new Color(HOT_COLOR);

export class BotView {
  readonly root = new Group();
  readonly body = new Group();
  /** The assembled model: sockets, materials, plumes, spinners and shear groups. */
  readonly assembly: BotAssembly;
  private visorColor: Color;
  private hullColorHex: number;
  private parry: Mesh;
  private parryMat: MeshBasicMaterial;
  readonly maceHead: Mesh;
  private maceMat: MeshStandardMaterial;
  private chain: Mesh;
  /** Holds the cable's segment meshes (one per straight stretch of a wrapped cable). */
  private cable = new Group();
  /** Lazily grown pool of cable segments; all share `cableGeo` and `cableMat`. */
  private segs: Mesh[] = [];
  private cableGeo: CylinderGeometry;
  private cableMat: MeshBasicMaterial;
  /** Preallocated polyline points (owner end, pivots, anchor end). */
  private pts: Vector3[] = [];
  private hook: Mesh;
  private archetype: ArchetypeId;
  /** What the model was built from, compared by reference (BotViews.sync rebuilds on change). */
  private builtLoadout: Loadout | null;
  private builtPaint: PaintScheme;
  private radius: number;

  private bank = 0;
  private tilt = 0;
  private lastVel = new Vector3();
  /** View clock (s): stands still during hit-stop, with everything it drives. */
  private time = Math.random() * 10;
  /** Freeze shake side, flipped every frame of a hit-stop (any frame rate shows it; a sine would alias). */
  private shakeSign = 1;
  private parryFlash = 0;
  private lastDamageStage: 0 | 1 | 2 | 3 = 0;

  readonly renderPos = new Vector3();
  readonly renderMace = new Vector3();

  /**
   * `arena` lets a wrapped cable bend round its pivots; without it (tests, tools) the cable is drawn
   * straight. `paint` defaults to the preset the bot's weight class is named after.
   */
  constructor(
    bot: Bot,
    private readonly arena: Arena | null = null,
    private readonly onPlateShear: PlateShearHook | null = null,
    paint: PaintScheme = presetFor(bot).paint,
  ) {
    this.archetype = bot.archetype;
    this.builtLoadout = bot.loadout;
    this.builtPaint = paint;
    // A view built (or rebuilt) for an already damaged bot shows its stage without bursting debris again.
    this.lastDamageStage = damageStage(bot.instability);
    const r = profileOf(bot).radius;
    this.radius = r;
    this.hullColorHex = paint.primary;
    this.visorColor = new Color(paint.glow);

    this.assembly = assembleBot(bot.loadout ?? presetFor(bot).loadout, paint);
    this.assembly.root.scale.setScalar(r);
    this.body.add(this.assembly.root);

    this.parryMat = new MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.26, blending: AdditiveBlending, depthWrite: false });
    this.parry = new Mesh(new SphereGeometry(1.7 * r, 20, 14), this.parryMat);
    this.parry.name = 'parryField';
    this.parry.visible = false;

    this.root.add(this.body, this.parry);

    const p = profileOf(bot);
    this.maceMat = metal(0x9aa3ad, { metalness: 0.95, roughness: 0.22, rim: paint.rim });
    this.maceHead = new Mesh(new IcosahedronGeometry(p.maceRadius, 1), this.maceMat);
    this.maceHead.castShadow = true;
    this.chain = new Mesh(new CylinderGeometry(0.05, 0.05, 1, 5), this.assembly.materials.frame);
    this.cableMat = new MeshBasicMaterial({ color: 0xbfe9ff });
    this.cableGeo = new CylinderGeometry(0.04, 0.04, 1, 5);
    this.addSeg();
    for (let i = 0; i < MAX_CABLE_PTS; i++) this.pts.push(new Vector3());
    this.hook = new Mesh(new ConeGeometry(0.22, 0.5, 8), this.cableMat);
  }

  /** Whether this view still shows `bot` as built (same loadout object, archetype and paint). */
  matches(bot: Bot, paint: PaintScheme): boolean {
    return bot.loadout === this.builtLoadout && bot.archetype === this.archetype && paint === this.builtPaint;
  }

  /** Grows the segment pool by one mesh (only when a cable first needs more stretches than ever before). */
  private addSeg(): Mesh {
    const m = new Mesh(this.cableGeo, this.cableMat);
    m.visible = false;
    this.segs.push(m);
    this.cable.add(m);
    return m;
  }

  addTo(parent: Object3D): void {
    parent.add(this.root, this.maceHead, this.chain, this.cable, this.hook);
  }

  /** Removes the view and frees every geometry and material it owns, once each. */
  dispose(parent: Object3D): void {
    const parts = [this.root, this.maceHead, this.chain, this.cable, this.hook];
    parent.remove(...parts);
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    for (const part of parts) {
      part.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        geometries.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) materials.add(m);
      });
    }
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }

  get archetypeId(): ArchetypeId {
    return this.archetype;
  }

  flashParry(): void {
    this.parryFlash = 0.25;
  }

  /** `renderPosOf` gives other bots' interpolated positions (cable ends). */
  update(bot: Bot, alpha: number, dt: number, renderPosOf: (id: number) => Vector3 | null): void {
    // Hit-stop freezes the view with the bot (Game Feel: the freeze is the payoff): every clock below runs on vdt.
    const frozen = bot.hitstop > 0;
    const vdt = frozen ? 0 : dt;
    this.time += vdt;
    const visible = !bot.out;
    this.root.visible = visible;
    // The mace (unbound in Phase 1) only shows while it is actually swinging or charging.
    this.maceHead.visible = this.chain.visible = visible && bot.mace.phase !== 'idle';
    if (!visible) {
      this.cable.visible = this.hook.visible = false;
      return;
    }

    this.renderPos.lerpVectors(bot.prevPos, bot.pos, frozen ? 1 : alpha);
    this.root.position.copy(this.renderPos);
    if (frozen) {
      // Render-only shake while frozen: side to side every frame along the hit (the stored launch, else the
      // bot's own heading), SHAKE_AMP at a full clash freeze, fading with the hit-stop left. renderPos stays put.
      this.shakeSign = -this.shakeSign;
      shakeDir.copy(bot.hasPendingLaunch && bot.pendingLaunch.lengthSq() > 1e-6 ? bot.pendingLaunch : bot.vel);
      if (shakeDir.lengthSq() < 1e-6) shakeDir.set(1, 0, 0);
      else shakeDir.normalize();
      const amp = SHAKE_AMP * Math.min(1, bot.hitstop / SHAKE_FULL);
      this.root.position.addScaledVector(shakeDir, amp * this.shakeSign);
    } else this.shakeSign = 1;

    // Procedural springs: bank into turns, pitch with speed (held still while frozen).
    const acc = this.lastVel.subVectors(bot.vel, this.lastVel).multiplyScalar(vdt > 0 ? 1 / vdt : 0);
    const rightX = Math.cos(bot.yaw);
    const rightZ = -Math.sin(bot.yaw);
    const lat = acc.x * rightX + acc.z * rightZ;
    const speed = Math.hypot(bot.vel.x, bot.vel.z);
    const k = 1 - Math.exp(-8 * vdt);
    this.bank += (Math.max(-0.6, Math.min(0.6, -lat * 0.012)) - this.bank) * k;
    this.tilt += (Math.max(-0.5, Math.min(0.1, -speed * 0.012)) - this.tilt) * k;
    this.lastVel.copy(bot.vel);
    this.body.rotation.set(this.tilt, bot.yaw, this.bank, 'YXZ');

    // Modular damage stages: plates shear at 50 and 100 % Instability (150 % only bursts sparks). One heavy hit
    // can cross several stages at once: the hook fires for each, so every plate that hides here flies off.
    const stage = damageStage(bot.instability);
    if (stage > this.lastDamageStage && this.onPlateShear) {
      shearDir.copy(bot.vel);
      if (shearDir.lengthSq() < 0.01) shearDir.set(0, 1, 0);
      else shearDir.normalize();
      for (let s = this.lastDamageStage + 1; s <= stage; s++) this.onPlateShear(this.renderPos, shearDir, this.hullColorHex, s as 1 | 2 | 3);
    }
    this.lastDamageStage = stage;
    const asm = this.assembly;
    for (let s = 1; s <= 3; s++) {
      const meshes = asm.shear[s];
      for (let i = 0; i < meshes.length; i++) meshes[i].visible = stage < s;
    }
    const mats = asm.materials;
    // The reactor (its own `reactor` finish, cores only) is a decorative accent until the core shows (100 %):
    // then it blooms, pulsing ±20 % about focal, and races at 150 %. Plasma trim elsewhere (`hot`) never blooms.
    if (stage >= 2) toLuminance(mats.reactor.color.copy(hotBase), GLOW_LUM.focal * (1 + 0.2 * Math.sin(this.time * (stage >= 3 ? 36 : 10))));
    else toLuminance(mats.reactor.color.copy(hotBase), GLOW_LUM.accent);

    // Expressive visor states, each at its bloom role: hit-stun red at `hit` (the brightest thing on the bot),
    // overheat amber blinking at 8 Hz between 0.2 and focal (amber is also some paints' idle visor), parry
    // cyan, else the paint's glow, all at focal.
    const parrying = bot.parryTimer > 0 || this.parryFlash > 0;
    let visor = this.visorColor;
    let visorLum: number = GLOW_LUM.focal;
    if (bot.hitstun > 0) {
      visor = visorHit;
      visorLum = GLOW_LUM.hit;
    } else if (bot.overheat > 0) {
      visor = visorOverheat;
      visorLum = Math.floor(this.time * 16) % 2 === 0 ? GLOW_LUM.focal : OVERHEAT_BLINK_LOW;
    } else if (parrying) visor = visorParry;
    toLuminance(mats.glow.color.copy(visor), visorLum);

    // Thrusters in the heat band colour: cyan, amber from 50 %, flickering red from 85 %, dark when stalled.
    // Every band's nozzle sits at focal luminance (the red flicker dips to 0.75 of it, still blooming); plumes
    // at plume luminance, so they never bloom on their own.
    const band = heatBand(bot.heat, bot.overheat);
    const stalled = band === 'stalled';
    const flicker = band === 'hot' ? heatFlicker(this.time) : 1;
    mats.nozzle.color.copy(bandColor[band]);
    if (stalled) mats.nozzle.color.multiplyScalar(0.5 + 0.2 * Math.sin(this.time * 30));
    else toLuminance(mats.nozzle.color, GLOW_LUM.focal * flicker);
    toLuminance(mats.plume.color.copy(bandColor[band]), GLOW_LUM.plume * flicker);
    // Plumes stretch with thrust: a quick-boost is a full-length burst.
    const thrust = stalled
      ? 0
      : Math.min(1, (bot.boostTime > 0 ? 1 : 0) + (bot.prevIntent.jet ? 0.8 : 0) + speed / 50 + (bot.jetHeld > 0 ? 0.3 : 0));
    const plumes = asm.plumes;
    for (let i = 0; i < plumes.length; i++) {
      const m = plumes[i].mesh;
      m.visible = thrust > 0.05;
      m.scale.y = (0.25 + thrust * (1.1 + 0.25 * Math.sin(this.time * 50 + i))) * (bot.boostTime > 0 ? 1.5 : 1);
    }
    if (vdt > 0) {
      const spinners = asm.spinners;
      for (let i = 0; i < spinners.length; i++) {
        const sp = spinners[i];
        sp.mesh.rotateOnAxis(AXES[sp.axis], sp.rate * vdt);
      }
    }

    // Parry field.
    this.parryFlash = Math.max(0, this.parryFlash - vdt);
    this.parry.visible = bot.parryTimer > 0 || this.parryFlash > 0;
    this.parryMat.opacity = this.parryFlash > 0 ? 0.6 * (this.parryFlash / 0.25) + 0.15 : 0.22;
    this.root.visible = !(bot.invuln > 0 && Math.floor(this.time * 40) % 2 === 0);

    // Mace head and chain, only while the (unbound) mace is in use (see above): stretch() shows the chain.
    if (this.maceHead.visible) {
      this.renderMace.lerpVectors(bot.mace.prevPos, bot.mace.pos, bot.hitstop > 0 ? 1 : alpha);
      this.maceHead.position.copy(this.renderMace);
      this.maceHead.rotation.x += vdt * (bot.mace.phase === 'swing' ? 25 : 2);
      const charging = bot.mace.phase === 'charging';
      const glow = bot.mace.phase === 'swing' ? 1.35 : charging ? 0.4 + bot.mace.charge * 1.1 : 0.15;
      this.maceMat.emissive.setRGB(glow, glow * 0.45, glow * 0.1);
      const radius = this.radius;
      hand.set(
        this.renderPos.x + Math.cos(bot.yaw) * radius * 0.8,
        this.renderPos.y + radius * 0.1,
        this.renderPos.z - Math.sin(bot.yaw) * radius * 0.8,
      );
      stretch(this.chain, hand, this.renderMace);
    }

    // Grapple cable.
    const gs = bot.grapple;
    const show = gs.phase !== 'none';
    this.cable.visible = this.hook.visible = show;
    if (show) {
      const from = muzzle(bot, cableFrom).add(this.renderPos).sub(bot.pos);
      const to = gs.phase === 'latched' ? (gs.targetBot >= 0 ? (renderPosOf(gs.targetBot) ?? gs.point) : gs.point) : gs.hookPos;
      // A wrapped cable is a polyline over its pivots: owner end, pivots (arcs as several points), anchor.
      const pts = this.pts;
      let n = 2;
      if (gs.phase === 'latched' && gs.pivots.length > 0 && this.arena) {
        n = cablePolyline(this.arena, bot, from, to, pts, MAX_CABLE_PTS);
      } else {
        pts[0].copy(from);
        pts[1].copy(to);
      }
      while (this.segs.length < n - 1) this.addSeg();
      for (let j = 0; j < this.segs.length; j++) {
        if (j < n - 1) stretch(this.segs[j], pts[j], pts[j + 1]);
        else this.segs[j].visible = false;
      }
      this.cableMat.color.set(gs.phase === 'latched' ? 0x00e5ff : 0xe0f6ff);
      this.hook.position.copy(to);
      // Along the last stretch, so the hook points into whatever the cable comes off.
      hookDir.subVectors(pts[n - 1], pts[n - 2]);
      if (hookDir.lengthSq() > 1e-8) this.hook.quaternion.setFromUnitVectors(UP, hookDir.normalize());
    }
  }
}

/** Polyline capacity: enough for any cable (cablePolyline needs 34 for 16 pivots; arcs use the rest). */
const MAX_CABLE_PTS = 64;

/** Freeze shake: amplitude (m) at SHAKE_FULL s of hit-stop left (a clash freeze); a 60 ms ram hit shakes 2.25 cm. */
const SHAKE_AMP = 0.03;
const SHAKE_FULL = 0.08;
/** The overheat visor's dim half-blink luminance (its bright half is GLOW_LUM.focal). */
const OVERHEAT_BLINK_LOW = 0.2;

// Scratch for update() (one view updates at a time), so a frame allocates nothing.
const AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) };
const hand = new Vector3();
const cableFrom = new Vector3();
const hookDir = new Vector3();
const shearDir = new Vector3();
const shakeDir = new Vector3();
const mid = new Vector3();
const dir = new Vector3();

/** Orients a unit-height cylinder between two points. */
function stretch(m: Mesh, a: Vector3, b: Vector3): void {
  dir.subVectors(b, a);
  const len = dir.length();
  m.visible = len > 0.01;
  if (!m.visible) return;
  mid.addVectors(a, b).multiplyScalar(0.5);
  m.position.copy(mid);
  m.scale.set(1, len, 1);
  m.quaternion.setFromUnitVectors(UP, dir.multiplyScalar(1 / len));
}

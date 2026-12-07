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
import type { ArchetypeId } from '../sim/archetypes';
import type { Arena } from '../sim/arena';
import { profileOf, type Bot } from '../sim/bot';
import { cablePolyline } from '../sim/cableWrap';
import { muzzle } from '../sim/grapple';
import { instantiateBotModel, type BotModelInstance } from './botModels';
import { chamferBox, GLOW, glowColor, metal } from './materials';
import { CHASSIS_COLORS, PALETTE } from './palette';

/**
 * Callback fired (allocation-free) whenever a bot crosses an Instability armor-shear
 * stage (50%, 100%, 150%), letting `Fx` burst colored plate debris from the bot.
 */
export type PlateShearHook = (pos: Vector3, dir: Vector3, colorHex: number, stage: 1 | 2 | 3) => void;

/**
 * Stylized zero-rig robot view: renders the Section 3.1 Blender GLB (`valkyrie.glb`,
 * `strider.glb`, `anvil.glb`) once preloaded, with an instant synchronous procedural
 * fallback for frame 0 and headless tests. Banking, pitch, recoil, thruster heat
 * ramps, glowing visor states, and 50%/100%/150% modular armor shearing run at
 * zero per-frame allocations.
 */
const UP = new Vector3(0, 1, 0);
/** 0 below `a`, 1 above `b`, linear between. */
const band = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const heatCool = new Color(PALETTE.heatCool);
const heatWarm = new Color(PALETTE.heatWarm);
const heatHot = new Color(PALETTE.heatHot);
const visorHit = new Color(0xff2a2a);
const visorOverheat = new Color(0xffb000);
const visorParry = new Color(0x00e5ff);

export class BotView {
  readonly root = new Group();
  readonly body = new Group();
  private procedural = new Group();
  private glb: BotModelInstance | null = null;
  private pauldrons: Mesh[] = [];
  private core: Mesh;
  private coreMat: MeshBasicMaterial;
  private nozzleMat: MeshBasicMaterial;
  private flames: Mesh[] = [];
  private flameMat: MeshBasicMaterial;
  private visorMat: MeshBasicMaterial;
  private defaultVisorColor: Color;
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
  private radius: number;

  private bank = 0;
  private tilt = 0;
  private lastVel = new Vector3();
  private time = Math.random() * 10;
  private parryFlash = 0;
  private lastDamageStage: 0 | 1 | 2 | 3 = 0;

  readonly renderPos = new Vector3();
  readonly renderMace = new Vector3();

  /**
   * `arena` lets a wrapped cable bend round its pivots; without it (tests, tools) the cable is drawn
   * straight.
   */
  constructor(
    bot: Bot,
    private readonly arena: Arena | null = null,
    private readonly onPlateShear: PlateShearHook | null = null,
  ) {
    this.archetype = bot.archetype;
    const r = profileOf(bot).radius;
    this.radius = r;
    const colors = CHASSIS_COLORS[bot.archetype];
    this.hullColorHex = colors.body;
    this.defaultVisorColor = new Color(colors.visor);

    // Metallic armour with an anime Fresnel rim; the gunmetal frame gets no rim so the paint pops.
    const bodyMat = metal(colors.body, { metalness: 0.88, roughness: 0.3, rim: colors.rim });
    const accentMat = metal(colors.accent, { metalness: 0.85, roughness: 0.24, rim: colors.rim });
    const frameMat = metal(PALETTE.gunmetal, { metalness: 0.92, roughness: 0.36 });
    this.visorMat = new MeshBasicMaterial({ color: glowColor(new Color(), colors.visor) });

    const box = (w: number, h: number, d: number, mat: MeshStandardMaterial | MeshBasicMaterial, x: number, y: number, z: number) => {
      const m = new Mesh(chamferBox(w * r, h * r, d * r, 0.07 * r), mat);
      m.position.set(x * r, y * r, z * r);
      m.castShadow = true;
      m.receiveShadow = true;
      this.procedural.add(m);
      return m;
    };

    // Archetype silhouettes: Valkyrie slim, Anvil blocky (instant synchronous fallback until GLB attaches).
    const bulk = bot.archetype === 'anvil' ? 1.15 : bot.archetype === 'valkyrie' ? 0.85 : 1;
    box(1.3 * bulk, 1.1, 0.95, bodyMat, 0, 0.1, 0);
    box(0.9 * bulk, 0.35, 0.8, accentMat, 0, -0.55, 0.05);
    box(0.85, 0.32, 0.12, this.visorMat, 0, 0.42, -0.5);
    box(1.0, 0.2, 0.7, accentMat, 0, 0.72, 0);
    // Inner frame struts, exposed when pauldrons shear off.
    box(0.15, 0.6, 0.6, frameMat, 0.72 * bulk, 0.35, 0);
    box(0.15, 0.6, 0.6, frameMat, -0.72 * bulk, 0.35, 0);
    this.pauldrons.push(box(0.45, 0.45, 0.8, accentMat, 0.85 * bulk, 0.45, 0));
    this.pauldrons.push(box(0.45, 0.45, 0.8, accentMat, -0.85 * bulk, 0.45, 0));
    // Legs and grapple launcher.
    box(0.3, 0.5, 0.35, frameMat, 0.35, -0.8, 0);
    box(0.3, 0.5, 0.35, frameMat, -0.35, -0.8, 0);
    const launcher = new Mesh(new CylinderGeometry(0.13 * r, 0.16 * r, 0.7 * r, 10), frameMat);
    launcher.rotation.x = Math.PI / 2;
    launcher.position.set(-0.95 * bulk * r, 0.05 * r, -0.2 * r);
    this.procedural.add(launcher);

    this.coreMat = new MeshBasicMaterial({ color: glowColor(new Color(), 0xffa040) });
    this.core = new Mesh(new SphereGeometry(0.28 * r, 12, 8), this.coreMat);
    this.core.position.set(0, 0.15 * r, -0.42 * r);
    this.procedural.add(this.core);

    this.nozzleMat = new MeshBasicMaterial({ color: glowColor(new Color(), PALETTE.heatCool) });
    this.flameMat = new MeshBasicMaterial({ color: PALETTE.heatCool, transparent: true, opacity: 0.78, blending: AdditiveBlending, depthWrite: false });
    for (const sx of [-1, 1]) {
      const noz = new Mesh(new CylinderGeometry(0.11 * r, 0.15 * r, 0.3 * r, 10), this.nozzleMat);
      noz.rotation.x = Math.PI / 2;
      noz.position.set(sx * 0.32 * r, -0.05 * r, 0.55 * r);
      this.procedural.add(noz);
      const flame = new Mesh(new ConeGeometry(0.12 * r, 1.15 * r, 10, 1, true), this.flameMat);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(sx * 0.24 * r, 0.05 * r, 0.92 * r);
      this.body.add(flame);
      this.flames.push(flame);
    }

    this.body.add(this.procedural);

    this.parryMat = new MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.26, blending: AdditiveBlending, depthWrite: false });
    this.parry = new Mesh(new SphereGeometry(1.7 * r, 20, 14), this.parryMat);
    this.parry.name = 'parryField';
    this.parry.visible = false;

    this.root.add(this.body, this.parry);

    const p = profileOf(bot);
    this.maceMat = metal(0x9aa3ad, { metalness: 0.95, roughness: 0.22, rim: colors.rim });
    this.maceHead = new Mesh(new IcosahedronGeometry(p.maceRadius, 1), this.maceMat);
    this.maceHead.castShadow = true;
    this.chain = new Mesh(new CylinderGeometry(0.05, 0.05, 1, 5), frameMat);
    this.cableMat = new MeshBasicMaterial({ color: 0xbfe9ff });
    this.cableGeo = new CylinderGeometry(0.04, 0.04, 1, 5);
    this.addSeg();
    for (let i = 0; i < MAX_CABLE_PTS; i++) this.pts.push(new Vector3());
    this.hook = new Mesh(new ConeGeometry(0.22, 0.5, 8), this.cableMat);

    // If the Blender GLB is already cached, attach it immediately.
    this.attachGlbIfReady();
  }

  /** Upgrades from procedural fallback to the cached Blender GLB once available. */
  attachGlbIfReady(): boolean {
    if (this.glb) return true;
    const inst = instantiateBotModel(this.archetype, this.radius);
    if (!inst) return false;
    this.glb = inst;
    this.procedural.visible = false;
    this.body.add(inst.root);
    if (inst.maceVisual) {
      // Hide placeholder icosahedron surface while keeping `this.maceHead` as the world-space transform host.
      this.maceMat.visible = false;
      this.maceHead.add(inst.maceVisual);
    }
    return true;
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

  /**
   * Removes the view and frees its GPU resources. Shared GLB geometries and
   * uncloned GLB materials carry `userData.sharedGeo` / `userData.sharedMat`
   * so they stay alive in `botModels.ts` for other views.
   */
  dispose(parent: Object3D): void {
    const parts = [this.root, this.maceHead, this.chain, this.cable, this.hook];
    parent.remove(...parts);
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    for (const part of parts) {
      part.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        if (!o.geometry.userData.sharedGeo) geometries.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m && !m.userData.sharedMat) materials.add(m);
        }
      });
    }
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }

  get archetypeId(): ArchetypeId {
    return this.archetype;
  }

  get hasGlb(): boolean {
    return this.glb !== null;
  }

  flashParry(): void {
    this.parryFlash = 0.25;
  }

  /** `renderPosOf` gives other bots' interpolated positions (cable ends). */
  update(bot: Bot, alpha: number, dt: number, renderPosOf: (id: number) => Vector3 | null): void {
    this.time += dt;
    const visible = !bot.out;
    this.root.visible = this.maceHead.visible = this.chain.visible = visible;
    if (!visible) {
      this.cable.visible = this.hook.visible = false;
      return;
    }

    this.renderPos.lerpVectors(bot.prevPos, bot.pos, bot.hitstop > 0 ? 1 : alpha);
    this.root.position.copy(this.renderPos);

    // Procedural springs: bank into turns, pitch with speed.
    const acc = this.lastVel.subVectors(bot.vel, this.lastVel).multiplyScalar(dt > 0 ? 1 / dt : 0);
    const rightX = Math.cos(bot.yaw);
    const rightZ = -Math.sin(bot.yaw);
    const lat = acc.x * rightX + acc.z * rightZ;
    const speed = Math.hypot(bot.vel.x, bot.vel.z);
    const k = 1 - Math.exp(-8 * dt);
    this.bank += (Math.max(-0.6, Math.min(0.6, -lat * 0.012)) - this.bank) * k;
    this.tilt += (Math.max(-0.5, Math.min(0.1, -speed * 0.012)) - this.tilt) * k;
    this.lastVel.copy(bot.vel);
    this.body.rotation.set(this.tilt, bot.yaw, this.bank, 'YXZ');

    // Chassis modular damage stages (Overview §3 & Section 3.1): 0 / 50 / 100 / 150%.
    const inst = bot.instability;
    const stage: 0 | 1 | 2 | 3 = inst >= 150 ? 3 : inst >= 100 ? 2 : inst >= 50 ? 1 : 0;
    if (stage > this.lastDamageStage && this.onPlateShear) {
      shearDir.copy(bot.vel);
      if (shearDir.lengthSq() < 0.01) shearDir.set(0, 1, 0);
      else shearDir.normalize();
      this.onPlateShear(this.renderPos, shearDir, this.hullColorHex, stage as 1 | 2 | 3);
    }
    this.lastDamageStage = stage;

    if (this.glb) {
      const g = this.glb;
      for (let i = 0; i < g.stage50.length; i++) g.stage50[i].visible = stage < 1;
      for (let i = 0; i < g.stage100.length; i++) g.stage100[i].visible = stage < 2;
      for (let i = 0; i < g.stage150.length; i++) g.stage150[i].visible = stage < 3;
      const corePulse =
        stage >= 3 ? 1.8 + 1.4 * Math.sin(this.time * 36) : stage >= 2 ? 1.2 + 0.5 * Math.sin(this.time * 10) : 0.45;
      for (let i = 0; i < g.coreMats.length; i++) g.coreMats[i].emissiveIntensity = corePulse;

      // Expressive glowing visor states (Hit-Stun -> Overheat -> Parry -> Archetype Idle).
      const vc =
        bot.hitstun > 0
          ? visorHit
          : bot.overheat > 0
            ? visorOverheat
            : bot.parryTimer > 0 || this.parryFlash > 0
              ? visorParry
              : this.defaultVisorColor;
      const vGlow = bot.hitstun > 0 ? 3.2 : bot.parryTimer > 0 || this.parryFlash > 0 ? 3.0 : 2.1;
      for (let i = 0; i < g.visorMats.length; i++) {
        g.visorMats[i].emissive.copy(vc);
        g.visorMats[i].color.copy(vc);
        g.visorMats[i].emissiveIntensity = vGlow;
      }
    } else {
      for (let i = 0; i < this.pauldrons.length; i++) this.pauldrons[i].visible = stage < 1;
      this.core.visible = stage >= 2;
      if (this.core.visible) {
        const flick = stage >= 3 ? 0.6 + 0.4 * Math.sin(this.time * 40) : 0.85 + 0.15 * Math.sin(this.time * 6);
        this.coreMat.color.setRGB(1 * flick, 0.55 * flick, 0.2 * flick).multiplyScalar(GLOW);
      }
      this.visorMat.color
        .copy(bot.hitstun > 0 ? visorHit : bot.overheat > 0 ? visorOverheat : this.defaultVisorColor)
        .multiplyScalar(GLOW);
    }

    // Thruster colour (spec spectrum): cyan to 59 %, amber 60–84 %, red from 85 %, with short blends at
    // the edges; flickering dim red when stalled.
    const h = bot.heat / 100;
    const c = this.nozzleMat.color;
    if (bot.overheat > 0) c.setRGB(0.28 + 0.22 * Math.sin(this.time * 30), 0.05, 0.03);
    else if (h < 0.6) c.copy(heatCool).lerp(heatWarm, band(h, 0.52, 0.6));
    else c.copy(heatWarm).lerp(heatHot, band(h, 0.78, 0.85));
    // Plume just over the bloom threshold at full heat glow; the nozzle core is HDR (multiplied below,
    // after the GLB emissive copies the plain colour). A stalled nozzle stays dark.
    this.flameMat.color.copy(c).multiplyScalar(bot.overheat > 0 ? 1 : GLOW * 0.5);
    if (this.glb) {
      const nGlow = bot.overheat > 0 ? 0.4 : 1.5 + h * 1.4;
      for (let i = 0; i < this.glb.nozzleMats.length; i++) {
        this.glb.nozzleMats[i].emissive.copy(c);
        this.glb.nozzleMats[i].emissiveIntensity = nGlow;
      }
    }
    if (bot.overheat <= 0) c.multiplyScalar(GLOW);
    const thrust = bot.overheat > 0 ? 0 : Math.min(1, (bot.prevIntent.jet ? 0.8 : 0) + speed / 50 + (bot.jetHeld > 0 ? 0.3 : 0));
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = thrust > 0.05;
      f.scale.set(1, 0.4 + thrust * (0.9 + 0.2 * Math.sin(this.time * 50)), 1);
    }

    // Parry field.
    this.parryFlash = Math.max(0, this.parryFlash - dt);
    this.parry.visible = bot.parryTimer > 0 || this.parryFlash > 0;
    this.parryMat.opacity = this.parryFlash > 0 ? 0.6 * (this.parryFlash / 0.25) + 0.15 : 0.22;
    this.root.visible = !(bot.invuln > 0 && Math.floor(this.time * 40) % 2 === 0);

    // Mace head and chain.
    this.renderMace.lerpVectors(bot.mace.prevPos, bot.mace.pos, bot.hitstop > 0 ? 1 : alpha);
    this.maceHead.position.copy(this.renderMace);
    this.maceHead.rotation.x += dt * (bot.mace.phase === 'swing' ? 25 : 2);
    const charging = bot.mace.phase === 'charging';
    const glow = bot.mace.phase === 'swing' ? 1.35 : charging ? 0.4 + bot.mace.charge * 1.1 : 0.15;
    this.maceMat.emissive.setRGB(glow, glow * 0.45, glow * 0.1);
    if (this.glb) {
      for (let i = 0; i < this.glb.maceMats.length; i++) {
        this.glb.maceMats[i].emissive.setRGB(glow, glow * 0.42, glow * 0.12);
        this.glb.maceMats[i].emissiveIntensity = bot.mace.phase === 'swing' ? 1.8 : charging ? 1.1 : 0.35;
      }
    }
    const radius = this.radius;
    hand.set(
      this.renderPos.x + Math.cos(bot.yaw) * radius * 0.8,
      this.renderPos.y + radius * 0.1,
      this.renderPos.z - Math.sin(bot.yaw) * radius * 0.8,
    );
    stretch(this.chain, hand, this.renderMace);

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

// Scratch for update() (one view updates at a time), so a frame allocates nothing.
const hand = new Vector3();
const cableFrom = new Vector3();
const hookDir = new Vector3();
const shearDir = new Vector3();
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

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three';
import type { SimEvent } from '../sim/events';
import type { World } from '../sim/world';
import { heatBand, HEAT_BAND_COLOR } from './heatBands';
import { chamferBox, GLOW, metal } from './materials';
import { PALETTE } from './palette';

/**
 * Pooled zero-allocation combat & game-feel VFX (Section 3.3):
 * - Velocity-scaled directional spark bursts inheriting the struck bot's launch vector
 * - Per-instance hull-colored detachable armor-plate & barrier debris
 * - Event-tinted shockwave rings (heavy hit, parry, EMP, clash)
 * - Continuous 150%+ Instability critical warning sparks
 * - Forge ember plumes and Coolant steam bursts
 */
const MAX_SPARKS = 1100;
const MAX_DEBRIS = 96;
const MAX_RINGS = 8;

const UP = new Vector3(0, 1, 0);
const RING_AXIS = new Vector3(0, 0, 1);

export class Fx {
  readonly group = new Group();
  private sparkPos = new Float32Array(MAX_SPARKS * 3);
  private sparkCol = new Float32Array(MAX_SPARKS * 3);
  private sparkVel = new Float32Array(MAX_SPARKS * 3);
  private sparkLife = new Float32Array(MAX_SPARKS);
  private sparkHead = 0;
  private sparkGeo = new BufferGeometry();
  private debris: InstancedMesh;
  private debrisPos: Vector3[] = [];
  private debrisVel: Vector3[] = [];
  private debrisSpin: Vector3[] = [];
  private debrisRot: Vector3[] = [];
  private debrisLife = new Float32Array(MAX_DEBRIS);
  private debrisHead = 0;
  private rings: { mesh: Mesh; mat: MeshBasicMaterial; life: number; radius: number }[] = [];
  private ringHead = 0;
  private critSparkTimer = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3(1, 1, 1);
  // Scratch, so effects never allocate (per frame, per spark or per event).
  private axis = new Vector3();
  private back = new Vector3();
  private color = new Color();

  constructor(private world: World) {
    this.sparkGeo.setAttribute('position', new BufferAttribute(this.sparkPos, 3).setUsage(DynamicDrawUsage));
    this.sparkGeo.setAttribute('color', new BufferAttribute(this.sparkCol, 3).setUsage(DynamicDrawUsage));
    const sparks = new Points(
      this.sparkGeo,
      new PointsMaterial({ size: 0.38, map: dotTexture(), vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }),
    );
    sparks.frustumCulled = false;
    // Sparks are HDR so they bloom (visual-direction spec: only visors, thrusters, cores and sparks glow).
    // Their size is in metres, so a spark a metre from the lens would fill a tenth of the screen and bloom
    // into an orb: cap the on-screen size at under 2 % of the view height (`scale` is half of it).
    const sparkMat = sparks.material as PointsMaterial;
    sparkMat.color.setScalar(GLOW);
    sparkMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>',
        'gl_PointSize = min( gl_PointSize, scale * 0.035 );\n#include <logdepthbuf_vertex>',
      );
    };
    sparkMat.customProgramCacheKey = () => 'scrapvelo-spark';
    this.group.add(sparks);

    // Base white material lets per-instance `setColorAt` tint barrier chunks orange and sheared armor to match each chassis.
    this.debris = new InstancedMesh(
      chamferBox(0.55, 0.22, 0.55, 0.05),
      metal(0xffffff, { metalness: 0.85, roughness: 0.32 }),
      MAX_DEBRIS,
    );
    this.debris.instanceMatrix.setUsage(DynamicDrawUsage);
    this.debris.frustumCulled = false;
    this.debris.castShadow = true;
    this.color.setHex(PALETTE.barrier);
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debrisPos.push(new Vector3(0, -9999, 0));
      this.debrisVel.push(new Vector3());
      this.debrisSpin.push(new Vector3());
      this.debrisRot.push(new Vector3());
      this.m.makeScale(0, 0, 0);
      this.debris.setMatrixAt(i, this.m);
      this.debris.setColorAt(i, this.color);
    }
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
    this.group.add(this.debris);

    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0, blending: AdditiveBlending, side: DoubleSide, depthWrite: false });
      const mesh = new Mesh(new RingGeometry(0.84, 1, 48), mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, life: 0, radius: 1 });
    }
  }

  /** Rebinds to a fresh World when switching arenas without reallocating pools. */
  setWorld(world: World): void {
    this.world = world;
  }

  burst(at: Vector3, dir: Vector3 | null, count: number, speed: number, color: number, spread = 0.6): void {
    const c = this.color.setHex(color);
    const pos = this.sparkPos;
    const vel = this.sparkVel;
    const col = this.sparkCol;
    for (let i = 0; i < count; i++) {
      const k = this.sparkHead;
      this.sparkHead = (this.sparkHead + 1) % MAX_SPARKS;
      const rx = Math.random() * 2 - 1;
      const ry = Math.random() * 2 - 1;
      const rz = Math.random() * 2 - 1;
      let vx = rx;
      let vy = ry;
      let vz = rz;
      if (dir) {
        vx = dir.x + rx * spread;
        vy = dir.y + ry * spread;
        vz = dir.z + rz * spread;
      }
      const l = Math.hypot(vx, vy, vz) || 1;
      const sp = speed * (0.35 + Math.random() * 0.65);
      const j = k * 3;
      pos[j] = at.x;
      pos[j + 1] = at.y;
      pos[j + 2] = at.z;
      vel[j] = (vx / l) * sp;
      vel[j + 1] = (vy / l) * sp;
      vel[j + 2] = (vz / l) * sp;
      const bright = 0.72 + Math.random() * 0.28;
      col[j] = c.r * bright;
      col[j + 1] = c.g * bright;
      col[j + 2] = c.b * bright;
      this.sparkLife[k] = 0.35 + Math.random() * 0.45;
    }
  }

  ring(at: Vector3, radius: number, normal?: Vector3, colorHex = 0xfff0d0): void {
    const r = this.rings[this.ringHead];
    this.ringHead = (this.ringHead + 1) % MAX_RINGS;
    r.mesh.position.copy(at);
    r.mesh.quaternion.setFromUnitVectors(RING_AXIS, normal ?? UP);
    // Slightly HDR, so a shockwave flashes through the bloom as it expands.
    r.mat.color.setHex(colorHex).multiplyScalar(1.6);
    r.life = 0.35;
    r.radius = radius;
    r.mesh.visible = true;
  }

  debrisBurst(at: Vector3, dir: Vector3, count: number, colorHex = PALETTE.barrier): void {
    this.color.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const k = this.debrisHead;
      this.debrisHead = (this.debrisHead + 1) % MAX_DEBRIS;
      this.debrisPos[k].set(at.x + (Math.random() - 0.5) * 3.2, at.y + Math.random() * 1.8, at.z + (Math.random() - 0.5) * 3.2);
      const sp = 10 + Math.random() * 18;
      this.debrisVel[k].set(
        dir.x * sp + (Math.random() - 0.5) * 10,
        dir.y * sp + Math.random() * 8,
        dir.z * sp + (Math.random() - 0.5) * 10,
      );
      this.debrisSpin[k].set(Math.random() * 11, Math.random() * 11, Math.random() * 11);
      this.debrisLife[k] = 2.5;
      this.debris.setColorAt(k, this.color);
    }
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
  }

  /**
   * Called by BotView when a chassis crosses 50%, 100%, or 150%+ Instability. Plates shear at 50 and 100 %
   * (hull debris and warm sparks); 150 % sheds nothing (Game Feel spec: warning arcs), so it bursts hot sparks only.
   */
  armorDebrisBurst(at: Vector3, dir: Vector3, hullColorHex: number, stage: 1 | 2 | 3): void {
    const plateCount = stage === 3 ? 0 : 3;
    this.debrisBurst(at, dir, plateCount, hullColorHex);
    this.burst(at, dir, 22 + stage * 12, 12 + stage * 3, stage === 3 ? PALETTE.heatHot : PALETTE.heatWarm, 0.8);
  }

  handle(e: SimEvent): void {
    switch (e.type) {
      case 'hit': {
        const n = Math.min(180, 14 + e.speedMph * 1.5);
        this.burst(e.point, e.dir, n, 9 + e.speedMph * 0.36, e.speedMph >= 80 ? 0xffd27d : 0xffb860, 0.52);
        if (e.shockwave) this.ring(e.point, this.world.tuning.combat.shockwaveRadius, e.dir, 0xfff0d0);
        break;
      }
      case 'clash':
        this.burst(e.point, null, 130, 24, 0xfff2c0);
        this.ring(e.point, 4.4, UP, PALETTE.safetyOrange);
        break;
      case 'parry':
        this.burst(e.point, null, 70, 15, PALETTE.heatCool);
        this.ring(e.point, 3.6, UP, PALETTE.heatCool);
        break;
      case 'cableSnap':
        this.burst(e.point, null, 55, 13, 0x9fd0ff);
        this.ring(e.point, 3.2, UP, 0x9fd0ff);
        break;
      case 'barrierBreak':
        this.back.copy(e.normal).negate();
        this.debrisBurst(e.point, this.back, 16, PALETTE.barrier);
        this.burst(e.point, this.back, 88, 22, 0xffa840);
        this.ring(e.point, 4.2, e.normal, PALETTE.safetyOrange);
        break;
      case 'jet':
        if (e.kind === 'boost') {
          // Quick-boost: an exhaust kick out the back, against the new heading, in the nozzles' heat band colour
          // (the boost's own heat included). A boost that tips the bar into a stall kicks out alarm red.
          const b = this.world.bots[e.bot];
          this.back.copy(b.vel).normalize().negate();
          const band = heatBand(b.heat, b.overheat);
          this.burst(b.pos, this.back, 26, 11, HEAT_BAND_COLOR[band === 'stalled' ? 'hot' : band], 0.45);
        }
        break;
      case 'wallImpact':
        this.burst(e.point, e.normal, Math.min(65, e.speedMph * 0.65), 11, 0xffd090, 0.8);
        break;
      case 'grappleLatch':
        this.burst(e.point, null, 14, 6.5, PALETTE.heatCool);
        break;
      case 'cableWrap':
        // The cable biting onto a pillar edge or post: a third of the latch burst.
        if (e.wrapped) this.burst(e.point, null, 4, 5, 0xcff4ff);
        break;
      case 'forgeBoost':
        this.burst(this.world.bots[e.bot].pos, UP, 18, 12, PALETTE.forge, 0.75);
        break;
      case 'railStart':
        this.burst(this.world.bots[e.bot].pos, UP, 16, 9, PALETTE.rail, 0.7);
        break;
      case 'coolantVent':
        this.burst(this.world.bots[e.bot].pos, UP, 58, 9, PALETTE.coolant, 0.92);
        break;
      case 'overheat':
        this.burst(this.world.bots[e.bot].pos, UP, 46, 7, PALETTE.heatHot, 0.9);
        break;
      case 'ringOut':
        this.burst(e.point, null, 150, 32, PALETTE.safetyOrange);
        this.ring(e.point, 8, UP, PALETTE.heatHot);
        break;
      default:
        break;
    }
  }

  update(dt: number): void {
    // Emit continuous warning spark arcs on bots at 150%+ Instability (Overview §3).
    this.critSparkTimer += dt;
    if (this.critSparkTimer >= 0.14) {
      this.critSparkTimer = 0;
      const bots = this.world.bots;
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i];
        if (!b.out && b.instability >= 150) {
          this.burst(b.pos, UP, 5, 6.5, PALETTE.heatHot, 1.0);
        }
      }
    }

    const g = this.world.tuning.movement.gravity * 0.6;
    let any = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.sparkLife[i] <= 0) continue;
      any = true;
      this.sparkLife[i] -= dt;
      const j = i * 3;
      if (this.sparkLife[i] <= 0) {
        this.sparkPos[j + 1] = -9999;
        continue;
      }
      this.sparkVel[j + 1] -= g * dt;
      const drag = 1 - 2.2 * dt;
      this.sparkVel[j] *= drag;
      this.sparkVel[j + 1] *= drag;
      this.sparkVel[j + 2] *= drag;
      this.sparkPos[j] += this.sparkVel[j] * dt;
      this.sparkPos[j + 1] += this.sparkVel[j + 1] * dt;
      this.sparkPos[j + 2] += this.sparkVel[j + 2] * dt;
      this.sparkCol[j + 1] *= 1 - 1.5 * dt;
      this.sparkCol[j + 2] *= 1 - 3 * dt;
    }
    if (any) {
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkGeo.attributes.color.needsUpdate = true;
    }

    let debrisDirty = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      if (this.debrisLife[i] <= 0) continue;
      debrisDirty = true;
      this.debrisLife[i] -= dt;
      const v = this.debrisVel[i];
      v.y -= this.world.tuning.movement.gravity * dt;
      this.debrisPos[i].addScaledVector(v, dt);
      this.debrisRot[i].addScaledVector(this.debrisSpin[i], dt);
      const r = this.debrisRot[i];
      this.q.setFromAxisAngle(this.axis.copy(r).normalize(), r.length());
      this.s.setScalar(this.debrisLife[i] > 0 ? Math.min(1, this.debrisLife[i]) : 0);
      this.m.compose(this.debrisPos[i], this.q, this.s);
      this.debris.setMatrixAt(i, this.m);
    }
    if (debrisDirty) this.debris.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = 1 - Math.max(0, r.life) / 0.35;
      r.mesh.scale.setScalar(0.5 + t * r.radius);
      r.mat.opacity = (1 - t) * 0.85;
      if (r.life <= 0) r.mesh.visible = false;
    }
  }
}

/** Soft round sprite drawn at startup (no texture download). */
function dotTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

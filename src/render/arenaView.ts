import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CurvePath,
  CylinderGeometry,
  Group,
  LineCurve3,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type Material,
} from 'three';
import type { Shape } from '../sim/collision';
import type { World } from '../sim/world';
import { PALETTE } from './palette';

/**
 * Greybox arena renderer: one mesh per collider, plus hazard volumes, rails
 * and anchors. Section 3 replaces this with authored art; the collider data
 * stays the source of truth for gameplay.
 */
const TAG_COLORS: Record<string, number> = {
  barge: 0x6c727a,
  guardrail: PALETTE.barrier,
  reactor: 0x3b4048,
  platform: 0x8b9199,
  crane: 0x9aa0a8,
  boom: 0x9aa0a8,
  scrap: 0x7a6f62,
  container: PALETTE.cobalt,
  'forge-grate': 0x26211d,
  'coolant-spout': 0x5d7f8c,
  floor: 0x6c727a,
  wall: 0x8b9199,
  barrier: PALETTE.barrier,
};

export class ArenaView {
  readonly group = new Group();
  private colliderMeshes: Mesh[] = [];
  private anchorMeshes: Mesh[] = [];
  private hazardMats: { mat: MeshBasicMaterial; base: number; kind: string }[] = [];
  private wire: Group | null = null;
  private time = 0;

  constructor(private readonly world: World) {
    const mats = new Map<number, Material>();
    const matFor = (color: number, tag: string) => {
      if (!mats.has(color)) {
        mats.set(
          color,
          new MeshStandardMaterial({
            color,
            roughness: tag === 'guardrail' ? 0.55 : 0.85,
            metalness: 0.1,
            emissive: tag === 'guardrail' || tag === 'barrier' ? new Color(color).multiplyScalar(0.12) : new Color(0),
          }),
        );
      }
      return mats.get(color)!;
    };

    for (const c of world.arena.colliders) {
      const mesh = new Mesh(shapeGeometry(c.shape), matFor(TAG_COLORS[c.tag] ?? 0x777d85, c.tag));
      placeShape(mesh, c.shape);
      mesh.castShadow = c.tag !== 'reactor';
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.colliderMeshes.push(mesh);
    }

    // Reactor glow rings.
    const ringMat = new MeshBasicMaterial({ color: PALETTE.heatCool });
    for (const c of world.arena.colliders) {
      if (c.tag !== 'reactor') continue;
      for (let y = -15; y <= 25; y += 8) {
        const ring = new Mesh(new CylinderGeometry(c.shape.radius + 0.05, c.shape.radius + 0.05, 0.35, 32, 1, true), ringMat);
        ring.position.set(c.shape.center.x, y, c.shape.center.z);
        this.group.add(ring);
      }
    }

    for (const h of world.arena.hazards) {
      const base = h.kind === 'forge' ? PALETTE.forge : PALETTE.coolant;
      const mat = new MeshBasicMaterial({
        color: base,
        transparent: true,
        opacity: h.kind === 'forge' ? 0.22 : 0.3,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new Mesh(shapeGeometry(h.shape), mat);
      placeShape(mesh, h.shape);
      this.group.add(mesh);
      this.hazardMats.push({ mat, base: mat.opacity, kind: h.kind });
    }

    const railMat = new MeshStandardMaterial({ color: PALETTE.rail, emissive: PALETTE.rail, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.1 });
    for (const r of world.arena.rails) {
      const path = new CurvePath<Vector3>();
      for (let i = 0; i < r.points.length - 1; i++) path.add(new LineCurve3(r.points[i], r.points[i + 1]));
      const tube = new Mesh(new TubeGeometry(path, r.points.length * 4, 0.22, 6, false), railMat);
      tube.castShadow = true;
      this.group.add(tube);
    }

    const anchorGeo = new SphereGeometry(0.45, 12, 8);
    const anchorMat = new MeshBasicMaterial({ color: 0x9fe8ff });
    for (const a of world.arena.anchors) {
      const m = new Mesh(anchorGeo, anchorMat);
      m.position.copy(a);
      this.group.add(m);
      this.anchorMeshes.push(m);
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (const c of this.world.arena.colliders) {
      this.colliderMeshes[c.id].visible = !this.world.broken[c.id];
    }
    const pulse = 1 + 0.25 * Math.sin(this.time * 4);
    for (const m of this.anchorMeshes) m.scale.setScalar(pulse);
    for (const h of this.hazardMats) {
      h.mat.opacity = h.base * (h.kind === 'forge' ? 0.8 + 0.4 * Math.sin(this.time * 9) : 0.9 + 0.1 * Math.sin(this.time * 3));
    }
  }

  /** Debug: whether collider wireframes are showing. */
  get wireframeVisible(): boolean {
    return this.wire?.visible ?? false;
  }

  /** Debug: collider wireframes. */
  setWireframe(on: boolean): void {
    if (on && !this.wire) {
      this.wire = new Group();
      const mat = new MeshBasicMaterial({ color: 0x00ff88, wireframe: true });
      for (const c of this.world.arena.colliders) {
        const m = new Mesh(shapeGeometry(c.shape), mat);
        placeShape(m, c.shape);
        this.wire.add(m);
      }
      this.group.add(this.wire);
    }
    if (this.wire) this.wire.visible = on;
  }
}

function shapeGeometry(s: Shape) {
  return s.kind === 'box'
    ? new BoxGeometry(s.half.x * 2, s.half.y * 2, s.half.z * 2)
    : new CylinderGeometry(s.radius, s.radius, s.halfHeight * 2, 40);
}

function placeShape(mesh: Mesh, s: Shape): void {
  mesh.position.copy(s.center);
  mesh.rotation.y = s.yaw;
}

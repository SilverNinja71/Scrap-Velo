import {
  AdditiveBlending,
  BoxGeometry,
  Color,
  CurvePath,
  CylinderGeometry,
  Group,
  InstancedMesh,
  LineCurve3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { Shape } from '../sim/collision';
import type { World } from '../sim/world';
import { getArenaTextures, type ArenaTextureSet } from './arenaTextures';
import { PALETTE } from './palette';

/**
 * Stylized matte industrial PBR arena renderer (Section 3.2):
 * procedural plated steel + bump maps, diagonal hazard stripes on 65 mph
 * breakable barriers, emissive forge grates, scrolling coolant waterfalls,
 * glowing magnetic grind rails, and instanced grapple anchor beacons.
 * Keeps `world.arena.colliders` as the exact gameplay source of truth.
 */
const TAG_COLORS: Record<string, number> = {
  barge: 0x5c6472,
  guardrail: 0xffffff,
  reactor: 0x2c323c,
  rotor: 0x353c48,
  platform: 0x747d8c,
  crane: 0x828b99,
  boom: 0x9099a8,
  scrap: 0x6b645c,
  container: PALETTE.cobalt,
  'forge-grate': 0xffffff,
  'coolant-spout': 0x4b7485,
  floor: 0x5c6472,
  wall: 0x747d8c,
  barrier: 0xffffff,
};

const UNIT_Q = new Quaternion();

export class ArenaView {
  readonly group = new Group();
  private colliderMeshes: Mesh[] = [];
  private anchorInstanced: InstancedMesh | null = null;
  private anchorPositions: Vector3[] = [];
  private hazardMats: { mat: MeshBasicMaterial; base: number; kind: string }[] = [];
  private textures: ArenaTextureSet | null;
  private wire: Group | null = null;
  private time = 0;
  // Scratch matrices/vectors so update() allocates nothing per frame.
  private tmpMat = new Matrix4();
  private tmpScale = new Vector3(1, 1, 1);

  constructor(private readonly world: World) {
    this.textures = getArenaTextures();
    const mats = new Map<string, Material>();
    const matFor = (tag: string) => {
      if (!mats.has(tag)) {
        const color = TAG_COLORS[tag] ?? 0x6c7480;
        const isBreakable = tag === 'guardrail' || tag === 'barrier';
        const isForgeGrate = tag === 'forge-grate';
        const isSteel =
          tag === 'barge' ||
          tag === 'platform' ||
          tag === 'reactor' ||
          tag === 'rotor' ||
          tag === 'crane' ||
          tag === 'boom' ||
          tag === 'floor' ||
          tag === 'wall';
        const mat = new MeshStandardMaterial({
          color,
          roughness: isBreakable ? 0.62 : isForgeGrate ? 0.55 : isSteel ? 0.78 : 0.82,
          metalness: isSteel ? 0.28 : isBreakable ? 0.14 : 0.12,
          map: isBreakable
            ? (this.textures?.hazardAlbedo ?? null)
            : isForgeGrate
              ? (this.textures?.forgeGrateAlbedo ?? null)
              : isSteel
                ? (this.textures?.steelAlbedo ?? null)
                : null,
          bumpMap: isSteel ? (this.textures?.steelBump ?? null) : null,
          bumpScale: isSteel ? 0.08 : 0,
          emissive: isBreakable
            ? new Color(PALETTE.safetyOrange).multiplyScalar(0.18)
            : isForgeGrate
              ? new Color(PALETTE.forge).multiplyScalar(0.75)
              : new Color(0),
        });
        mats.set(tag, mat);
      }
      return mats.get(tag)!;
    };

    for (const c of world.arena.colliders) {
      const mesh = new Mesh(shapeGeometry(c.shape), matFor(c.tag));
      placeShape(mesh, c.shape);
      mesh.castShadow = c.tag !== 'reactor' && c.tag !== 'rotor';
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.colliderMeshes.push(mesh);
    }

    // Reactor & Turbine Rotor cyan emissive glow rings.
    const ringMat = new MeshBasicMaterial({ color: PALETTE.heatCool });
    for (const c of world.arena.colliders) {
      if ((c.tag !== 'reactor' && c.tag !== 'rotor') || c.shape.kind !== 'cylinder') continue;
      const yMin = c.shape.center.y - c.shape.halfHeight + 4;
      const yMax = c.shape.center.y + c.shape.halfHeight - 4;
      for (let y = yMin; y <= yMax; y += 8) {
        const ring = new Mesh(new CylinderGeometry(c.shape.radius + 0.07, c.shape.radius + 0.07, 0.4, 32, 1, true), ringMat);
        ring.position.set(c.shape.center.x, y, c.shape.center.z);
        this.group.add(ring);
      }
    }

    for (const h of world.arena.hazards) {
      const base = h.kind === 'forge' ? PALETTE.forge : PALETTE.coolant;
      const mat = new MeshBasicMaterial({
        color: base,
        map: h.kind === 'coolant' ? (this.textures?.coolantFlow ?? null) : null,
        transparent: true,
        opacity: h.kind === 'forge' ? 0.28 : 0.48,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new Mesh(shapeGeometry(h.shape), mat);
      placeShape(mesh, h.shape);
      this.group.add(mesh);
      this.hazardMats.push({ mat, base: mat.opacity, kind: h.kind });
    }

    const railMat = new MeshStandardMaterial({
      color: PALETTE.rail,
      emissive: new Color(PALETTE.rail),
      emissiveIntensity: 1.65,
      roughness: 0.35,
      metalness: 0.2,
    });
    for (const r of world.arena.rails) {
      const path = new CurvePath<Vector3>();
      for (let i = 0; i < r.points.length - 1; i++) path.add(new LineCurve3(r.points[i], r.points[i + 1]));
      const tube = new Mesh(new TubeGeometry(path, r.points.length * 4, 0.24, 8, false), railMat);
      tube.castShadow = true;
      this.group.add(tube);
    }

    // Batch all grapple anchors into a single InstancedMesh draw call.
    const anchors = world.arena.anchors;
    if (anchors.length > 0) {
      const anchorGeo = new SphereGeometry(0.48, 12, 8);
      const anchorMat = new MeshBasicMaterial({ color: 0x00e5ff });
      const inst = new InstancedMesh(anchorGeo, anchorMat, anchors.length);
      for (let i = 0; i < anchors.length; i++) {
        this.anchorPositions.push(anchors[i].clone());
        this.tmpMat.compose(anchors[i], UNIT_Q, this.tmpScale);
        inst.setMatrixAt(i, this.tmpMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
      this.anchorInstanced = inst;
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (const c of this.world.arena.colliders) {
      this.colliderMeshes[c.id].visible = !this.world.broken[c.id];
    }
    if (this.anchorInstanced) {
      const pulse = 1 + 0.22 * Math.sin(this.time * 4.5);
      this.tmpScale.setScalar(pulse);
      for (let i = 0; i < this.anchorPositions.length; i++) {
        this.tmpMat.compose(this.anchorPositions[i], UNIT_Q, this.tmpScale);
        this.anchorInstanced.setMatrixAt(i, this.tmpMat);
      }
      this.anchorInstanced.instanceMatrix.needsUpdate = true;
    }
    if (this.textures) {
      this.textures.coolantFlow.offset.y = (this.time * 0.9) % 1;
    }
    for (let i = 0; i < this.hazardMats.length; i++) {
      const h = this.hazardMats[i];
      h.mat.opacity = h.base * (h.kind === 'forge' ? 0.78 + 0.35 * Math.sin(this.time * 9) : 0.9 + 0.1 * Math.sin(this.time * 3));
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

  /** Removes the arena group and frees all non-shared geometries and materials. */
  dispose(parent: Object3D): void {
    parent.remove(this.group);
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    this.group.traverse((o) => {
      if (o instanceof Mesh || o instanceof InstancedMesh) {
        geometries.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m) materials.add(m);
        }
      }
    });
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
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

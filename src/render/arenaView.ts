import {
  AdditiveBlending,
  BufferAttribute,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Points,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import type { Shape } from '../sim/collision';
import type { World } from '../sim/world';
import { getArenaTextures, type ArenaTextureSet } from './arenaTextures';
import { chamferBox, GLOW, metal } from './materials';
import { PALETTE } from './palette';

/**
 * Arena renderer for every arena (Section 3.2 layouts): one chamfered metal mesh per collider with
 * the Section 3 procedural textures (plated steel and bump, hazard stripes on breakable barriers, the
 * forge grate), plus animated hazards, smooth grind rails, instanced anchor beacons and the structure
 * that holds the floating pieces up (instanced under-trusses and magnetic pylons). The collider data
 * stays the source of truth for gameplay, and nothing here touches the simulation. `dispose` frees
 * it all when the arena is switched.
 */
interface Finish {
  color: number;
  metalness: number;
  roughness: number;
  emissive?: number;
  emissiveIntensity?: number;
  /** Which Section 3 texture to use; the colour tints it (hazard and forge textures carry their own colour). */
  map?: 'steel' | 'hazard' | 'forge';
}

const FINISH: Record<string, Finish> = {
  barge: { color: 0x5c6472, metalness: 0.88, roughness: 0.38, map: 'steel' },
  floor: { color: 0x5c6472, metalness: 0.88, roughness: 0.38, map: 'steel' },
  guardrail: { color: PALETTE.barrier, metalness: 0.85, roughness: 0.32, emissive: PALETTE.safetyOrange, emissiveIntensity: 0.12, map: 'hazard' },
  barrier: { color: PALETTE.barrier, metalness: 0.85, roughness: 0.32, emissive: PALETTE.safetyOrange, emissiveIntensity: 0.12, map: 'hazard' },
  reactor: { color: 0x1b222d, metalness: 0.95, roughness: 0.2 },
  rotor: { color: 0x2a313c, metalness: 0.95, roughness: 0.22 },
  platform: { color: 0x747d8c, metalness: 0.9, roughness: 0.3, map: 'steel' },
  wall: { color: 0x747d8c, metalness: 0.9, roughness: 0.3, map: 'steel' },
  crane: { color: 0x8794a8, metalness: 0.9, roughness: 0.34, map: 'steel' },
  boom: { color: 0x8794a8, metalness: 0.9, roughness: 0.34, map: 'steel' },
  scrap: { color: 0x6e5f52, metalness: 0.85, roughness: 0.4 },
  container: { color: PALETTE.cobalt, metalness: 0.85, roughness: 0.34 },
  'forge-grate': { color: 0x221c18, metalness: 0.9, roughness: 0.4, emissive: PALETTE.forge, emissiveIntensity: 0.6, map: 'forge' },
  'coolant-spout': { color: 0x5d7f8c, metalness: 0.9, roughness: 0.28 },
};
const DEFAULT_FINISH: Finish = { color: 0x5b6472, metalness: 0.88, roughness: 0.35 };

/** Rail tube resolution: Catmull-Rom through the sim's polyline, at least 48 segments (spec: no facets). */
const RAIL_SEGMENTS_PER_POINT = 12;
const RAIL_RADIAL = 12;
const MIST_COUNT = 90;
const UNIT_Q = new Quaternion();

export class ArenaView {
  readonly group = new Group();
  private colliderMeshes: Mesh[] = [];
  private anchorInstanced: InstancedMesh | null = null;
  private anchorPositions: Vector3[] = [];
  private hazardUniforms: { uTime: { value: number } }[] = [];
  private wire: Group | null = null;
  private time = 0;
  // Scratch so update() allocates nothing per frame.
  private tmpMat = new Matrix4();
  private tmpScale = new Vector3(1, 1, 1);

  constructor(private readonly world: World) {
    // Shared, cached canvas textures (null in headless tests); never disposed with the arena.
    const textures = getArenaTextures();
    const mats = new Map<string, Material>();
    const matFor = (tag: string) => {
      const f = FINISH[tag] ?? DEFAULT_FINISH;
      const key = FINISH[tag] ? tag : 'default';
      if (!mats.has(key)) {
        const tex = textureFor(textures, f.map);
        // A coloured texture (stripes, grate) carries its own paint, so the tint goes white.
        const ownColour = tex !== null && f.map !== 'steel';
        const m = metal(ownColour ? 0xffffff : f.color, {
          metalness: f.metalness,
          roughness: f.roughness,
          emissive: f.emissive ?? 0x000000,
          emissiveIntensity: f.emissiveIntensity ?? 1,
        });
        m.map = tex;
        if (f.map === 'steel' && textures) {
          m.bumpMap = textures.steelBump;
          m.bumpScale = 0.08;
        }
        mats.set(key, m);
      }
      return mats.get(key)!;
    };

    for (const c of world.arena.colliders) {
      const mesh = new Mesh(shapeGeometry(c.shape, true), matFor(c.tag));
      placeShape(mesh, c.shape);
      mesh.castShadow = c.tag !== 'reactor' && c.tag !== 'rotor';
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.colliderMeshes.push(mesh);
    }

    // Reactor and turbine-rotor core bands: among the few things allowed to bloom.
    const ringMat = new MeshBasicMaterial({ color: new Color(PALETTE.heatCool).multiplyScalar(GLOW * 0.75) });
    for (const c of world.arena.colliders) {
      if ((c.tag !== 'reactor' && c.tag !== 'rotor') || c.shape.kind !== 'cylinder') continue;
      const geo = new CylinderGeometry(c.shape.radius + 0.05, c.shape.radius + 0.05, 0.3, 64, 1, true);
      const yMax = c.shape.center.y + c.shape.halfHeight - 4;
      for (let y = c.shape.center.y - c.shape.halfHeight + 4; y <= yMax; y += 8) {
        const ring = new Mesh(geo, ringMat);
        ring.position.set(c.shape.center.x, y, c.shape.center.z);
        this.group.add(ring);
      }
    }

    this.buildSupports();

    for (const h of world.arena.hazards) {
      const forge = h.kind === 'forge';
      const uniforms = {
        uTime: { value: 0 },
        uColor: { value: new Color(forge ? PALETTE.forge : PALETTE.coolant) },
        uDir: { value: forge ? 1 : -1 },
        uDensity: { value: forge ? 0.7 : 1.0 },
      };
      const mesh = new Mesh(shapeGeometry(h.shape, false), hazardMaterial(uniforms));
      placeShape(mesh, h.shape);
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.hazardUniforms.push(uniforms);
      if (!forge) {
        const mist = coolantMist(h.shape, uniforms.uTime);
        this.group.add(mist);
      }
    }

    const railMat = metal(PALETTE.rail, { metalness: 0.9, roughness: 0.22, emissive: PALETTE.rail, emissiveIntensity: 0.35 });
    for (const r of world.arena.rails) {
      const curve = new CatmullRomCurve3(r.points, false, 'centripetal');
      const segs = Math.max(48, r.points.length * RAIL_SEGMENTS_PER_POINT);
      const tube = new Mesh(new TubeGeometry(curve, segs, 0.22, RAIL_RADIAL, false), railMat);
      tube.castShadow = true;
      tube.name = 'rail';
      this.group.add(tube);
    }

    // Grapple anchor beacons: one instanced draw, pulsing (bright, but under the bloom threshold).
    const anchors = world.arena.anchors;
    if (anchors.length > 0) {
      const inst = new InstancedMesh(new SphereGeometry(0.45, 16, 12), new MeshBasicMaterial({ color: 0x9fe8ff }), anchors.length);
      for (let i = 0; i < anchors.length; i++) {
        this.anchorPositions.push(anchors[i].clone());
        inst.setMatrixAt(i, this.tmpMat.compose(anchors[i], UNIT_Q, this.tmpScale));
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.name = 'anchors';
      this.group.add(inst);
      this.anchorInstanced = inst;
    }
  }

  /**
   * Under-trusses and magnetic pylons for every floating piece (spec: no unanchored platforms):
   * keel beams, ribs and an emitter cone under each barge, cross-bracing and an emitter under each
   * raised platform, and a pylon foot under each crane tower. Three instanced draw calls in all.
   */
  private buildSupports(): void {
    type Part = { pos: Vector3; yaw: number; sx: number; sy: number; sz: number; tilt?: number };
    const beams: Part[] = [];
    const cones: Part[] = [];
    const rings: Part[] = [];
    const local = (s: Shape, x: number, y: number, z: number) => {
      const c = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      return new Vector3(s.center.x + x * c + z * sn, y, s.center.z - x * sn + z * c);
    };
    for (const col of this.world.arena.colliders) {
      const s = col.shape;
      if (s.kind !== 'box' && col.tag !== 'crane') continue;
      if (col.tag === 'barge' && s.kind === 'box') {
        const bottom = s.center.y - s.half.y;
        const hx = s.half.x;
        const hz = s.half.z;
        for (const x of [-hx * 0.6, hx * 0.6]) beams.push({ pos: local(s, x, bottom - 0.45, 0), yaw: s.yaw, sx: 0.6, sy: 0.9, sz: hz * 1.85 });
        for (let z = -hz * 0.75; z <= hz * 0.76; z += hz * 0.5) beams.push({ pos: local(s, 0, bottom - 0.35, z), yaw: s.yaw, sx: hx * 1.45, sy: 0.5, sz: 0.5 });
        for (const z of [-hz * 0.45, hz * 0.45]) {
          cones.push({ pos: local(s, 0, bottom - 2.6, z), yaw: s.yaw, sx: 1.3, sy: 3.4, sz: 1.3 });
          rings.push({ pos: local(s, 0, bottom - 4.6, z), yaw: s.yaw, sx: 1, sy: 1, sz: 1 });
        }
      } else if (col.tag === 'platform' && s.kind === 'box') {
        const bottom = s.center.y - s.half.y;
        const span = Math.hypot(s.half.x, s.half.z) * 1.7;
        for (const turn of [Math.PI / 4, -Math.PI / 4]) beams.push({ pos: local(s, 0, bottom - 0.25, 0), yaw: s.yaw + turn, sx: 0.45, sy: 0.45, sz: span });
        cones.push({ pos: local(s, 0, bottom - 1.6, 0), yaw: s.yaw, sx: 0.9, sy: 2.4, sz: 0.9 });
        rings.push({ pos: local(s, 0, bottom - 3.0, 0), yaw: s.yaw, sx: 0.7, sy: 0.7, sz: 0.7 });
      } else if (col.tag === 'crane' && s.kind === 'box') {
        const bottom = s.center.y - s.half.y;
        cones.push({ pos: local(s, 0, bottom - 2.2, 0), yaw: s.yaw, sx: 2.4, sy: 4.4, sz: 2.4 });
        rings.push({ pos: local(s, 0, bottom - 4.8, 0), yaw: s.yaw, sx: 1.6, sy: 1.6, sz: 1.6 });
      }
    }

    const dummy = new Object3D();
    const fill = (mesh: InstancedMesh, parts: Part[]) => {
      parts.forEach((p, i) => {
        dummy.position.copy(p.pos);
        dummy.rotation.set(p.tilt ?? 0, p.yaw, 0, 'YXZ');
        dummy.scale.set(p.sx, p.sy, p.sz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    };
    const frame = metal(0x2b313b, { metalness: 0.9, roughness: 0.36 });
    const beamMesh = new InstancedMesh(chamferBox(1, 1, 1, 0.12), frame, beams.length);
    beamMesh.castShadow = true;
    beamMesh.receiveShadow = true;
    beamMesh.name = 'supports';
    fill(beamMesh, beams);
    // Emitter cones point down: a cone's tip is +y, so flip it.
    const coneGeo = new ConeGeometry(1, 1, 24, 1);
    coneGeo.rotateX(Math.PI);
    const coneMesh = new InstancedMesh(coneGeo, frame, cones.length);
    coneMesh.castShadow = true;
    coneMesh.name = 'pylons';
    fill(coneMesh, cones);
    const ringGeo = new TorusGeometry(0.9, 0.12, 8, 32);
    ringGeo.rotateX(Math.PI / 2);
    const ringMesh = new InstancedMesh(ringGeo, new MeshBasicMaterial({ color: PALETTE.heatCool }), rings.length);
    ringMesh.name = 'pylonRings';
    fill(ringMesh, rings);
  }

  update(dt: number): void {
    this.time += dt;
    for (const c of this.world.arena.colliders) {
      this.colliderMeshes[c.id].visible = !this.world.broken[c.id];
    }
    if (this.anchorInstanced) {
      this.tmpScale.setScalar(1 + 0.25 * Math.sin(this.time * 4));
      for (let i = 0; i < this.anchorPositions.length; i++) {
        this.anchorInstanced.setMatrixAt(i, this.tmpMat.compose(this.anchorPositions[i], UNIT_Q, this.tmpScale));
      }
      this.anchorInstanced.instanceMatrix.needsUpdate = true;
    }
    for (const u of this.hazardUniforms) u.uTime.value = this.time;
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
        const m = new Mesh(shapeGeometry(c.shape, false), mat);
        placeShape(m, c.shape);
        this.wire.add(m);
      }
      this.group.add(this.wire);
    }
    if (this.wire) this.wire.visible = on;
  }

  /** Removes the arena group and frees its geometries and materials (the shared textures stay cached). */
  dispose(parent: Object3D): void {
    parent.remove(this.group);
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    this.group.traverse((o) => {
      if (!(o instanceof Mesh) && !(o instanceof Points)) return;
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) materials.add(m);
    });
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  }
}

function textureFor(t: ArenaTextureSet | null, kind: Finish['map']): Texture | null {
  if (!t || !kind) return null;
  return kind === 'steel' ? t.steelAlbedo : kind === 'hazard' ? t.hazardAlbedo : t.forgeGrateAlbedo;
}

/** Collider and hazard silhouettes. Chamfered boxes match the collider within the bevel (≤ 0.25 m). */
function shapeGeometry(s: Shape, chamfer: boolean): BufferGeometry {
  if (s.kind === 'box') {
    const w = s.half.x * 2;
    const h = s.half.y * 2;
    const d = s.half.z * 2;
    if (!chamfer) return new BoxGeometry(w, h, d); // hazard volumes and debug wireframes
    return chamferBox(w, h, d, Math.min(0.25, 0.18 * Math.min(w, h, d)));
  }
  return new CylinderGeometry(s.radius, s.radius, s.halfHeight * 2, 64);
}

function placeShape(mesh: Object3D, s: Shape): void {
  mesh.position.copy(s.center);
  mesh.rotation.y = s.yaw;
}

/**
 * Animated hazard volume: scrolling streaks in local space (falling sheets for the coolant
 * waterfall, rising heat for the forge), additive and kept under the bloom threshold.
 */
function hazardMaterial(uniforms: Record<string, { value: unknown }>): ShaderMaterial {
  return new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      varying vec3 vNormalV;
      varying vec3 vView;
      void main() {
        vLocal = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uDir; uniform float uDensity;
      varying vec3 vLocal; varying vec3 vNormalV; varying vec3 vView;
      float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
      void main() {
        float across = vLocal.x * 1.7 + vLocal.z * 2.3;
        float lane = floor(across * 2.2);
        float h = hash(lane);
        float speed = 0.9 + h * 0.9;
        float v = vLocal.y * 0.11 - uDir * uTime * speed * 0.5 + h * 13.0;
        float streak = smoothstep(0.62, 1.0, fract(v)) * step(0.25, h) * uDensity;
        float fine = 0.55 + 0.45 * sin(across * 23.0 + h * 40.0 + vLocal.y * 0.7);
        float sheen = 0.09 + 0.12 * pow(1.0 - abs(dot(vNormalV, vView)), 2.0);
        float a = sheen + 0.75 * streak * fine;
        gl_FragColor = vec4(uColor * a * 0.85, 1.0);
      }`,
  });
}

/** Soft rising mist at the waterfall's foot: one Points draw, animated wholly in the vertex shader. */
function coolantMist(shape: Shape, uTime: { value: number }): Points {
  const geo = new BufferGeometry();
  const seeds = new Float32Array(MIST_COUNT * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(MIST_COUNT * 3), 3));
  geo.setAttribute('seed', new BufferAttribute(seeds, 3));
  const half = shape.kind === 'box' ? shape.half : new Vector3(shape.radius, shape.halfHeight, shape.radius);
  const base = new Vector3(shape.center.x, shape.center.y - half.y + 0.6, shape.center.z);
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime,
      uBase: { value: base },
      uHalf: { value: new Vector3(half.x, 0, half.z) },
      uYaw: { value: shape.yaw },
      uColor: { value: new Color(0xdff6ff) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 seed;
      uniform float uTime; uniform vec3 uBase; uniform vec3 uHalf; uniform float uYaw;
      varying float vA;
      void main() {
        float life = fract(uTime * 0.3 + seed.x);
        float spread = 1.0 + life * 1.4;
        vec2 xz = vec2((seed.y * 2.0 - 1.0) * uHalf.x, (seed.z * 2.0 - 1.0) * (uHalf.z + 1.2)) * spread;
        float c = cos(uYaw), s = sin(uYaw);
        vec3 p = uBase + vec3(xz.x * c + xz.y * s, life * 3.2, -xz.x * s + xz.y * c);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (0.9 + 2.2 * life) * 450.0 / max(1.0, -mv.z);
        vA = (1.0 - life) * smoothstep(0.0, 0.2, life);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * vA * 0.32;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  pts.name = 'coolantMist';
  return pts;
}

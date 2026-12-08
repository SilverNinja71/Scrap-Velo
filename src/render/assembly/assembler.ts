import {
  AdditiveBlending,
  ConeGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
} from 'three';
import { SOCKETS, type Loadout } from '../../data/loadout';
import { DEFAULT_ANCHORS, PART_SHAPES, SOCKET_ANCHOR, type Anchor, type Finish, type SpinAxis, type V3 } from '../../data/partShapes';
import type { SocketType } from '../../data/parts';
import type { PaintScheme } from '../../data/presets';
import { GLOW_LUM, glowLum, matte, metal } from '../materials';
import { PALETTE } from '../palette';
import { bake, mergeShapes, placement, shapeGeometry, throatGeometry, triangles } from './shapeKit';

/**
 * The 6-socket rigid-body assembler: turns a loadout (six part ids) and a paint scheme into one bot model
 * from the part recipes in data/partShapes.ts, with no code per part. Legs stand at the bot origin, the
 * core sits on the legs' hip, and the head, arms and shoulder add-on hang off the core's anchors, so a
 * broad core carries its arms wider. The left arm socket is the right-arm authoring mirrored.
 *
 * Within each socket the static shapes merge into one mesh per finish (and per shear stage), so a bot
 * is a few dozen draw calls whatever it is built from. Spinning shapes stay separate meshes, and every
 * thruster port gets a nozzle (merged) and a plume (its own mesh, scaled by BotView with thrust).
 * Everything is in bot radii: BotView scales the root by the chassis' sim radius.
 */
export interface BotMaterials {
  primary: MeshStandardMaterial;
  secondary: MeshStandardMaterial;
  frame: MeshStandardMaterial;
  chrome: MeshStandardMaterial;
  dark: MeshStandardMaterial;
  /** The visor: the paint's glow colour at focal luminance (it blooms), recoloured by BotView for hit-stun and overheat. */
  glow: MeshBasicMaterial;
  /** Trim in the paint's glow colour (light strips, shield rims, blade edges): an accent, it glows but never blooms. */
  accent: MeshBasicMaterial;
  /** Plasma orange trim (vents, afterburners, weapon tips): an accent, it glows but never blooms. */
  hot: MeshBasicMaterial;
  /**
   * The core's reactor, plasma orange: an accent like `hot` until its chest plate shears at 100 % Instability,
   * then BotView makes it bloom. Its own material so no other plasma trim blooms with it.
   */
  reactor: MeshBasicMaterial;
  /** Coolant cyan (pipes, coils, intake rings): an accent, it glows but never blooms. */
  cool: MeshBasicMaterial;
  /** Thruster throats, in the heat band colour at focal luminance (BotView). */
  nozzle: MeshBasicMaterial;
  /** Additive exhaust cones, at plume luminance: they glow, never bloom on their own. */
  plume: MeshBasicMaterial;
}

export const HOT_COLOR = 0xff6a1a;
export const COOL_COLOR = 0x38d4ff;

/**
 * Matte paint over a metal frame (Build Prompt: Matte-vs-Metal PBR), and emissive finishes at their bloom role's
 * luminance (GLOW_LUM): only the visor and the nozzles bloom from the first frame.
 */
export function createBotMaterials(paint: PaintScheme): BotMaterials {
  const basic = (hex: number, lum: number) => {
    const m = new MeshBasicMaterial();
    glowLum(m.color, hex, lum);
    return m;
  };
  const plume = new MeshBasicMaterial({ transparent: true, opacity: 0.78, blending: AdditiveBlending, depthWrite: false });
  glowLum(plume.color, PALETTE.heatCool, GLOW_LUM.plume);
  return {
    primary: matte(paint.primary, { rim: paint.rim }),
    secondary: matte(paint.secondary, { rim: paint.rim, roughness: 0.72 }),
    // Brushed metal at the Master Design's metallic 0.88; every metal stays in the five-colour palette.
    frame: metal(paint.frame, { metalness: 0.88, roughness: 0.32 }),
    chrome: metal(PALETTE.starkWhite, { metalness: 0.95, roughness: 0.2 }),
    dark: metal(PALETTE.charcoal, { metalness: 0.85, roughness: 0.4 }),
    glow: basic(paint.glow, GLOW_LUM.focal),
    accent: basic(paint.glow, GLOW_LUM.accent),
    hot: basic(HOT_COLOR, GLOW_LUM.accent),
    reactor: basic(HOT_COLOR, GLOW_LUM.accent),
    cool: basic(COOL_COLOR, GLOW_LUM.accent),
    nozzle: basic(PALETTE.heatCool, GLOW_LUM.focal),
    plume,
  };
}

export interface Spinner {
  mesh: Mesh;
  axis: SpinAxis;
  rate: number;
}

/** A thruster plume: unit length along its local +Y (BotView scales Y by thrust), `size` = nozzle radius. */
export interface Plume {
  mesh: Mesh;
  size: number;
}

export interface BotAssembly {
  /** Bot-radius units; scale by the sim radius. */
  root: Group;
  sockets: Record<SocketType, Group>;
  materials: BotMaterials;
  plumes: Plume[];
  spinners: Spinner[];
  /** shear[s]: meshes hidden from Instability stage s on (1 = 50 %, 2 = 100 %); 150 % sheds nothing, so shear[0] and shear[3] are empty. */
  shear: Mesh[][];
  /** Triangles in every mesh of the bot (plumes included). */
  triangles: number;
}

type MeshFinish = Finish | 'nozzle';
const SOLID: ReadonlySet<MeshFinish> = new Set(['primary', 'secondary', 'frame', 'chrome', 'dark']);

const UP = new Vector3(0, 1, 0);
const tmpM = new Matrix4();
const tmpV = new Vector3();
const tmpQ = new Quaternion();
const ONE = new Vector3(1, 1, 1);

/** Unit plume: base at the origin, tip at +Y (open cone, shared by a bot's ports). */
function plumeGeometry(): BufferGeometry {
  const g = new ConeGeometry(1, 1, 8, 1, true);
  g.translate(0, 0.5, 0); // wide base on the nozzle, tapering to a point downstream
  return g;
}

/** Orients +Y along `d` and places at `p` (a port). */
function portMatrix(p: V3, d: V3, mirror: boolean, out: Matrix4): Matrix4 {
  tmpV.set(mirror ? -d[0] : d[0], d[1], d[2]).normalize();
  tmpQ.setFromUnitVectors(UP, tmpV);
  return out.compose(new Vector3(mirror ? -p[0] : p[0], p[1], p[2]), tmpQ, ONE);
}

/**
 * Builds a bot from `loadout` painted with `paint`. Parts without a recipe (none in the registry) build
 * empty. `materials` may be passed in to share them; by default the bot owns a fresh set.
 */
export function assembleBot(loadout: Loadout, paint: PaintScheme, materials: BotMaterials = createBotMaterials(paint)): BotAssembly {
  const root = new Group();
  root.name = 'assembledBot';
  const sockets = {} as Record<SocketType, Group>;
  const plumes: Plume[] = [];
  const spinners: Spinner[] = [];
  const shear: Mesh[][] = [[], [], [], []];
  let tris = 0;
  const plumeGeo = plumeGeometry();
  const anchors: Record<Anchor, V3> = { ...DEFAULT_ANCHORS };

  // SOCKETS lists the legs first (they give the hip), then the core (the rest hang off its anchors).
  for (const socket of SOCKETS) {
    const recipe = PART_SHAPES[loadout[socket].part] ?? { shapes: [] };
    for (const [name, v] of Object.entries(recipe.anchors ?? {}) as [Anchor, V3][]) {
      if (socket === 'legs' ? name === 'hip' : socket === 'core' && name !== 'hip') anchors[name] = v;
    }
    const g = new Group();
    g.name = `socket_${socket}`;
    const at = SOCKET_ANCHOR[socket];
    if (at) g.position.set(anchors[at][0], anchors[at][1], anchors[at][2]);
    if (socket === 'arm_l') g.scale.x = -1;
    // Head, arms and shoulder ride the core; the core rides the legs.
    (socket === 'legs' ? root : socket === 'core' ? sockets.legs : sockets.core).add(g);
    sockets[socket] = g;

    const buckets = new Map<string, { finish: MeshFinish; sh: number; parts: BufferGeometry[] }>();
    const bucket = (finish: MeshFinish, sh: number) => {
      const key = `${finish}|${sh}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { finish, sh, parts: [] }));
      return b.parts;
    };

    for (const s of recipe.shapes) {
      for (const mirror of s.mx ? [false, true] : [false]) {
        if (s.spin) {
          // Its own mesh, pivoting on the shape centre.
          const geo = shapeGeometry(s);
          const mesh = new Mesh(geo, materials[s.f]);
          placement(s.p, s.r, tmpM).decompose(mesh.position, mesh.quaternion, mesh.scale);
          if (mirror) {
            mesh.position.x = -mesh.position.x;
            mesh.quaternion.y = -mesh.quaternion.y;
            mesh.quaternion.z = -mesh.quaternion.z;
            mesh.scale.x = -1;
          }
          mesh.castShadow = mesh.receiveShadow = SOLID.has(s.f);
          g.add(mesh);
          // The spin is applied after the mirroring scale, so a mirror copy turning about y or z must turn the
          // other way to stay the mirror image (the arm_l socket's mirror, a parent scale, does this by itself).
          const [axis, rate] = s.spin;
          spinners.push({ mesh, axis, rate: mirror && axis !== 'x' ? -rate : rate });
          if (s.sh) shear[s.sh].push(mesh);
          tris += triangles(geo);
          continue;
        }
        bucket(s.f, s.sh ?? 0).push(bake(shapeGeometry(s), placement(s.p, s.r, tmpM), mirror));
      }
    }

    for (const port of recipe.ports ?? []) {
      for (const mirror of port.mx ? [false, true] : [false]) {
        portMatrix(port.p, port.d, mirror, tmpM);
        bucket('nozzle', 0).push(bake(throatGeometry(port.s), tmpM));
        const plume = new Mesh(plumeGeo, materials.plume);
        tmpM.decompose(plume.position, plume.quaternion, plume.scale);
        plume.scale.set(port.s * 0.9, 1, port.s * 0.9);
        plume.visible = false;
        plume.frustumCulled = false;
        g.add(plume);
        plumes.push({ mesh: plume, size: port.s });
        tris += triangles(plumeGeo);
      }
    }

    for (const b of buckets.values()) {
      const geo = mergeShapes(b.parts);
      const mesh = new Mesh(geo, materials[b.finish] as Material);
      mesh.name = `${socket}:${b.finish}${b.sh ? `:shear${b.sh}` : ''}`;
      mesh.castShadow = mesh.receiveShadow = SOLID.has(b.finish);
      g.add(mesh);
      if (b.sh) shear[b.sh].push(mesh);
      tris += triangles(geo);
    }
  }

  return { root, sockets, materials, plumes, spinners, shear, triangles: tris };
}

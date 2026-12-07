import { Group, Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ARCHETYPE_IDS, type ArchetypeId } from '../sim/archetypes';
import { applyMetalFinish } from './materials';
import { CHASSIS_COLORS } from './palette';

export interface BotModelInstance {
  root: Group;
  maceVisual: Object3D | null;
  stage50: Object3D[];
  stage100: Object3D[];
  stage150: Object3D[];
  core: Object3D | null;
  coreMats: MeshStandardMaterial[];
  visorMats: MeshStandardMaterial[];
  nozzleMats: MeshStandardMaterial[];
  maceMats: MeshStandardMaterial[];
}

const cache = new Map<ArchetypeId, Group>();
const listeners = new Set<(arch: ArchetypeId) => void>();
let started = false;

/** Subscribe to be notified when a bot GLB finishes loading. */
export function onBotModelLoaded(fn: (arch: ArchetypeId) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True if the Blender GLB for `arch` is cached and ready to instantiate synchronously. */
export function hasBotModel(arch: ArchetypeId): boolean {
  return cache.has(arch);
}

/**
 * Asynchronously preloads `public/models/{valkyrie,strider,anvil}.glb` in the browser.
 * Safe no-op in headless Node/Vitest where relative browser fetch isn't available.
 */
export function preloadBotModels(): void {
  if (started) return;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  started = true;
  const loader = new GLTFLoader();
  for (const arch of ARCHETYPE_IDS) {
    loader
      .loadAsync(`./models/${arch}.glb`)
      .then((gltf) => {
        const root = gltf.scene;
        const finished = new Set<Material>();
        root.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          o.castShadow = true;
          o.receiveShadow = true;
          o.geometry.userData.sharedGeo = true;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (!m) continue;
            m.userData.sharedMat = true;
            if (!finished.has(m)) {
              finished.add(m);
              finishHull(m, arch);
            }
          }
        });
        cache.set(arch, root);
        for (const fn of listeners) fn(arch);
      })
      .catch(() => {
        // Offline/test fallback: procedural BotView remains active with zero errors.
      });
  }
}

/**
 * Visual-direction armour finish for the GLB's painted hull materials (Primary, Secondary, Frame,
 * Trim): metallic PBR in the spec range with the chassis's Fresnel rim, and the soft knee that keeps
 * lit armour under the bloom threshold. The emissive materials (visor/core, thruster glow) are left
 * as authored: they are the parts meant to bloom.
 */
function finishHull(m: Material, arch: ArchetypeId): void {
  if (!(m instanceof MeshStandardMaterial)) return;
  if (m.emissive.getHex() !== 0 && m.emissiveIntensity > 0) return;
  const frame = /frame/i.test(m.name);
  applyMetalFinish(m, {
    metalness: frame ? 0.92 : 0.88,
    roughness: frame ? 0.36 : /secondary|trim/i.test(m.name) ? 0.26 : 0.3,
    rim: frame ? undefined : CHASSIS_COLORS[arch].rim,
  });
}

/**
 * Clones a cached Blender GLB for a single bot view:
 * - Geometries stay shared (`userData.sharedGeo = true`) so disposal never destroys the cache.
 * - Dynamic emissive materials (visor, reactor core, thruster nozzles, mace) are cloned per instance.
 * - `Kinetic_Mace_Head` is detached so `BotView` drives it at `bot.mace.pos`.
 */
export function instantiateBotModel(arch: ArchetypeId, physicsRadius: number): BotModelInstance | null {
  const src = cache.get(arch);
  if (!src) return null;

  const wrapper = new Group();
  wrapper.name = `glb_${arch}`;
  const cloned = src.clone(true);
  // Blender exports -Y front as +Z glTF; BotView faces -Z, so rotate PI around Y.
  cloned.rotation.y = Math.PI;
  // Scale so feet (Y=0) sit at -physicsRadius and full height fills ~2*physicsRadius.
  const nominalHeight = arch === 'valkyrie' ? 1.95 : arch === 'anvil' ? 2.4 : 2.15;
  const scale = (physicsRadius * 2.02) / nominalHeight;
  cloned.scale.setScalar(scale);
  cloned.position.y = -physicsRadius;
  wrapper.add(cloned);

  const stage50: Object3D[] = [];
  const stage100: Object3D[] = [];
  const stage150: Object3D[] = [];
  const coreMats: MeshStandardMaterial[] = [];
  const visorMats: MeshStandardMaterial[] = [];
  const nozzleMats: MeshStandardMaterial[] = [];
  const maceMats: MeshStandardMaterial[] = [];
  let core: Object3D | null = null;
  let maceVisual: Object3D | null = null;

  const cloneDynamicMat = (mesh: Mesh, target: MeshStandardMaterial[]) => {
    const cloneOne = (m: Material): Material => {
      if (m instanceof MeshStandardMaterial) {
        const c = m.clone();
        c.userData.sharedMat = false;
        target.push(c);
        return c;
      }
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneOne) : cloneOne(mesh.material);
  };

  cloned.traverse((o) => {
    const name = o.name;
    if (name.startsWith('Armor_Dmg50')) stage50.push(o);
    else if (name.startsWith('Armor_Dmg100')) stage100.push(o);
    else if (name.startsWith('Armor_Dmg150')) stage150.push(o);
    else if (name === 'Reactor_Core_Emissive') core = o;
    else if (name === 'Kinetic_Mace_Head') maceVisual = o;

    if (o instanceof Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      if (name === 'Visor_Emissive') cloneDynamicMat(o, visorMats);
      else if (name === 'Reactor_Core_Emissive') cloneDynamicMat(o, coreMats);
      else if (name.startsWith('Thruster_Nozzle')) cloneDynamicMat(o, nozzleMats);
      else if (name === 'Kinetic_Mace_Head') cloneDynamicMat(o, maceMats);
    }
  });

  // Detach the Blender mace head from Arm_R so BotView tracks it to bot.mace.pos in world space.
  if (maceVisual) {
    const mv = maceVisual as Object3D;
    mv.parent?.remove(mv);
    mv.position.set(0, 0, 0);
    mv.rotation.set(0, 0, 0);
    mv.scale.setScalar(scale * 1.18);
  }

  return {
    root: wrapper,
    maceVisual,
    stage50,
    stage100,
    stage150,
    core,
    coreMats,
    visorMats,
    nozzleMats,
    maceMats,
  };
}

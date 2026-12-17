import { Vector3 } from 'three';
import './style.css';
import { ARENAS, ARENA_IDS, type ArenaId } from './arenas';
import { PRESETS } from './data/presets';
import { openDebugPanel } from './game/debugPanel';
import { PlayerController } from './game/playerController';
import { Sandbox, toBuild, type BuildSpec } from './game/sandbox';
import { wireShell } from './game/shell';
import { SimLoop } from './game/simLoop';
import { InputManager } from './input/inputManager';
import { ArenaView } from './render/arenaView';
import { createBackdrop } from './render/backdrop';
import { BotViews } from './render/botViews';
import { CameraRig } from './render/cameraRig';
import { createEnvironment } from './render/environment';
import { Fx } from './render/fx';
import { Hud } from './render/hud';
import { PostPipeline } from './render/postprocessing';
import { createScene, fitRenderer, refitIfPixelRatioChanged } from './render/scene';
import { Sfx } from './render/sfx';
import type { SimEvent } from './sim/events';

/**
 * Scrap-Velo (Titan Swing) entry point: fixed 120 Hz simulation, interpolated Three.js r187 rendering with
 * an offline PMREM studio environment, key and rim lights and selective bloom; bots built by the 6-socket
 * assembler from data/parts.ts loadouts; the Thruster Toybox test arena first, then the Section 3 arenas.
 */
const app = document.getElementById('app')!;
const { renderer, scene, sun, sky } = createScene(app);
// Studio environment for metal reflections, and distant megastructures shared by every arena.
scene.environment = createEnvironment(renderer);
scene.add(createBackdrop());
const sandbox = new Sandbox();
let world = sandbox.world;
const playerId = sandbox.playerId;

const rig = new CameraRig(window.innerWidth / window.innerHeight);
rig.yaw = world.bots[playerId].yaw;
const post = new PostPipeline(renderer, scene, rig.camera);
const input = new InputManager(renderer.domElement);
const controller = new PlayerController(world, playerId, rig);
const loop = new SimLoop(input, rig, controller, sandbox);
const hud = new Hud(app);
const sfx = new Sfx();
const fx = new Fx(world);
let arenaView = new ArenaView(world);
scene.add(arenaView.group, fx.group);
hud.setArenaName(ARENAS.find((a) => a.id === sandbox.arenaId)?.label ?? sandbox.arenaId);

const views = new BotViews(
  world,
  scene,
  (pos, dir, hullColor, stage) => {
    fx.armorDebrisBurst(pos, dir, hullColor, stage);
    sfx.playPlateShear(stage);
  },
  (id) => sandbox.paintOf(id),
);
views.sync();
const renderPosOf = views.renderPosOf;

const frameEvents: SimEvent[] = [];
const bindWorldEvents = () => world.on((e) => frameEvents.push(e));
bindWorldEvents();

let last = performance.now();
let debugGui: { destroy(): void } | null = null;

/** The player's build switch, for the 1–5 keys and the tuning panel's assembler alike: sim, model, feed. */
function setChassis(spec: BuildSpec): void {
  sandbox.setPlayerBuild(spec);
  views.sync();
  hud.pushFeed(`Build: ${toBuild(spec).name.toUpperCase()}`);
}

/** Switches cleanly between the arenas (M cycles ARENAS: the Thruster Toybox, then the Section 1 arenas). */
function setArena(id: ArenaId): void {
  if (id === sandbox.arenaId) return;
  const showWire = arenaView.wireframeVisible;
  arenaView.dispose(scene);
  world = sandbox.setArena(id);
  frameEvents.length = 0;
  bindWorldEvents();
  controller.setWorld(world);
  fx.setWorld(world);
  arenaView = new ArenaView(world);
  if (showWire) arenaView.setWireframe(true);
  scene.add(arenaView.group);
  views.setWorld(world);
  rig.yaw = world.bots[playerId].yaw;
  rig.lockTarget = -1;
  const label = ARENAS.find((a) => a.id === id)?.label ?? id;
  hud.setArenaName(label);
  hud.pushFeed(`Arena: ${label.toUpperCase()}`);
  (window as unknown as { scrapVelo: Record<string, unknown> }).scrapVelo.world = world;
}

// Shell keys.
input.onUiKey('KeyH', () => hud.toggleHelp());
input.onUiKey('KeyR', () => sandbox.resetAll());
input.onUiKey('KeyM', () => {
  const next = ARENA_IDS[(ARENA_IDS.indexOf(sandbox.arenaId) + 1) % ARENA_IDS.length];
  setArena(next);
});
input.onUiKey('Backquote', async () => {
  if (debugGui) {
    debugGui.destroy();
    debugGui = null;
    return;
  }
  debugGui = await openDebugPanel({
    sandbox,
    rig,
    input,
    arenaView,
    getArenaView: () => arenaView,
    sim: loop,
    setChassis,
    setArena,
    getShadows: () => renderer.shadowMap.enabled,
    setShadows: (on) => {
      renderer.shadowMap.enabled = on;
      sun.castShadow = on;
    },
    getBloom: () => post.bloomEnabled,
    setBloom: (on) => post.setBloom(on),
  });
});
// 1–5: the preset builds, in the order the tuning panel lists them.
PRESETS.forEach((p, i) => input.onUiKey(`Digit${i + 1}`, () => setChassis(p.id)));

wireShell({ overlay: document.getElementById('start')!, input, hud, sfx });

window.addEventListener('resize', () => {
  fitRenderer(renderer, rig.camera);
  post.syncSize();
});

const involved = (...ids: number[]) => ids.includes(playerId);
const sunOffset = new Vector3(60, 90, 40);

function handleEvents(): void {
  for (const e of frameEvents) {
    fx.handle(e);
    views.handle(e);
    hud.handle(e, world, playerId);
    sfx.handle(e, involved);
    if (e.type === 'hit' && (e.attacker === playerId || e.target === playerId)) {
      const s = Math.min(1, e.speedMph / 100);
      rig.shake(0.25 + 0.6 * s, e.dir);
      // FOV punch scales with impact speed: nothing on a tap, 6° on an 80 mph+ hit.
      if (e.speedMph >= 30) rig.kick(Math.min(6, 6 * ((e.speedMph - 30) / 50)));
    } else if (e.type === 'clash' && (e.a === playerId || e.b === playerId)) {
      rig.shake(0.6);
    } else if (e.type === 'barrierBreak' || (e.type === 'wallImpact' && e.bot === playerId && e.speedMph > 40)) {
      rig.shake(0.35, e.normal);
    } else if (e.type === 'jet' && e.kind === 'boost' && e.bot === playerId) {
      rig.kick(5); // the quick-boost reads as a burst of speed before the speed itself arrives
    } else if (e.type === 'shockwave') {
      rig.shake(0.3);
    }
  }
  frameEvents.length = 0;
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (refitIfPixelRatioChanged(renderer, rig.camera)) post.syncSize();

  loop.frame(dt);
  const alpha = loop.alpha;
  handleEvents();

  views.update(alpha, dt);
  arenaView.update(dt);
  fx.update(dt);
  const playerPos = renderPosOf(playerId);
  rig.update(dt, world, playerId, playerPos);
  sky.position.copy(rig.camera.position);
  sun.position.copy(playerPos).add(sunOffset);
  sun.target.position.copy(playerPos);

  hud.update(dt, world, playerId, rig.camera, rig.lockTarget, renderPosOf);

  post.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for console tuning, Playwright visual checks, and Section 2/3 teammates poking at state.
Object.assign(window as unknown as Record<string, unknown>, {
  scrapVelo: { world, sandbox, rig, renderer, scene, post, views, setArena, setChassis },
});

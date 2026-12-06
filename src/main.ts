import { Vector3 } from 'three';
import './style.css';
import { openDebugPanel } from './game/debugPanel';
import { PlayerController } from './game/playerController';
import { Sandbox } from './game/sandbox';
import { wireShell } from './game/shell';
import { SimLoop } from './game/simLoop';
import { InputManager } from './input/inputManager';
import { ArenaView } from './render/arenaView';
import { BotViews } from './render/botViews';
import { CameraRig } from './render/cameraRig';
import { Fx } from './render/fx';
import { Hud } from './render/hud';
import { createBackdrop } from './render/backdrop';
import { createEnvironment } from './render/environment';
import { PostFx } from './render/post';
import { createScene, fitRenderer, refitIfPixelRatioChanged } from './render/scene';
import { Sfx } from './render/sfx';
import type { ArchetypeId } from './sim/archetypes';
import type { SimEvent } from './sim/events';

/**
 * Section 1 sandbox entry point: fixed 120 Hz simulation, interpolated
 * rendering at display rate, everything local (works offline, no network).
 */
const app = document.getElementById('app')!;
const { renderer, scene, sun, sky } = createScene(app);
scene.environment = createEnvironment(renderer);
scene.add(createBackdrop());
const sandbox = new Sandbox();
const world = sandbox.world;
const playerId = sandbox.playerId;

const rig = new CameraRig(window.innerWidth / window.innerHeight);
const post = new PostFx(renderer, scene, rig.camera);
rig.yaw = world.bots[playerId].yaw;
const input = new InputManager(renderer.domElement);
const controller = new PlayerController(world, playerId, rig);
const loop = new SimLoop(input, rig, controller, sandbox);
const hud = new Hud(app);
const sfx = new Sfx();
const fx = new Fx(world);
const arenaView = new ArenaView(world);
scene.add(arenaView.group, fx.group);

const views = new BotViews(world, scene);
views.sync();
const renderPosOf = views.renderPosOf;

const frameEvents: SimEvent[] = [];
world.on((e) => frameEvents.push(e));

let last = performance.now();
let debugGui: { destroy(): void } | null = null;

/** The player's chassis switch, for the 1/2/3 keys and the tuning panel alike: sim, model, feed. */
function setChassis(arch: ArchetypeId): void {
  sandbox.setPlayerArchetype(arch);
  views.sync();
  hud.pushFeed(`Chassis: ${arch.toUpperCase()}`);
}

// Shell keys.
input.onUiKey('KeyH', () => hud.toggleHelp());
input.onUiKey('KeyR', () => sandbox.resetAll());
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
    sim: loop,
    setChassis,
    getBloom: () => post.enabled,
    setBloom: (on) => (post.enabled = on),
    getShadows: () => renderer.shadowMap.enabled,
    setShadows: (on) => {
      renderer.shadowMap.enabled = on;
      sun.castShadow = on;
    },
  });
});
const chassisKeys: [string, ArchetypeId][] = [
  ['Digit1', 'valkyrie'],
  ['Digit2', 'strider'],
  ['Digit3', 'anvil'],
];
for (const [code, arch] of chassisKeys) input.onUiKey(code, () => setChassis(arch));

wireShell({ overlay: document.getElementById('start')!, input, hud, sfx });

window.addEventListener('resize', () => {
  fitRenderer(renderer, rig.camera);
  post.resize();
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
    } else if (e.type === 'jet' && e.kind === 'dash' && e.bot === playerId) {
      rig.kick(4); // the dash reads as a burst of speed before the speed itself arrives
    } else if (e.type === 'dodge' && e.bot === playerId) {
      rig.shake(0.15, e.dir);
    } else if (e.type === 'shockwave') {
      rig.shake(0.3);
    }
  }
  frameEvents.length = 0;
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (refitIfPixelRatioChanged(renderer, rig.camera)) post.resize(); // monitor moves fire no 'resize'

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

  const aim = sandbox.intents[playerId].aim;
  const target = world.bots[playerId].out ? null : world.grappleTarget(playerId, aim, rig.lockTarget);
  hud.update(dt, world, playerId, rig.camera, target, rig.lockTarget, renderPosOf);

  post.render(scene, rig.camera, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for console tuning and for Section 2/3 teammates poking at state.
Object.assign(window as unknown as Record<string, unknown>, { scrapVelo: { world, sandbox, rig, renderer, post } });

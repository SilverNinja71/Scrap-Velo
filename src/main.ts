import { Vector3 } from 'three';
import './style.css';
import { openDebugPanel } from './game/debugPanel';
import { PlayerController } from './game/playerController';
import { Sandbox } from './game/sandbox';
import { InputManager } from './input/inputManager';
import { ArenaView } from './render/arenaView';
import { BotView } from './render/botView';
import { CameraRig } from './render/cameraRig';
import { Fx } from './render/fx';
import { Hud } from './render/hud';
import { createScene } from './render/scene';
import { Sfx } from './render/sfx';
import type { ArchetypeId } from './sim/archetypes';
import { DT } from './sim/constants';
import type { SimEvent } from './sim/events';

/**
 * Section 1 sandbox entry point: fixed 120 Hz simulation, interpolated
 * rendering at display rate, everything local (works offline, no network).
 */
const app = document.getElementById('app')!;
const { renderer, scene, sun, sky } = createScene(app);
const sandbox = new Sandbox();
const world = sandbox.world;
const playerId = sandbox.playerId;

const rig = new CameraRig(window.innerWidth / window.innerHeight);
rig.yaw = world.bots[playerId].yaw;
const input = new InputManager(renderer.domElement);
const controller = new PlayerController(world, playerId, rig);
const hud = new Hud(app);
const sfx = new Sfx();
const fx = new Fx(world);
const arenaView = new ArenaView(world);
scene.add(arenaView.group, fx.group);

let views: BotView[] = [];
function syncViews(): void {
  // Rebuild a view when a bot's chassis changes.
  world.bots.forEach((b, i) => {
    if (views[i] && views[i].archetypeId === b.archetype) return;
    views[i]?.dispose(scene);
    views[i] = new BotView(b);
    views[i].addTo(scene);
  });
}
syncViews();
const renderPosOf = (id: number) => views[id]?.renderPos ?? world.bots[id].pos;

const frameEvents: SimEvent[] = [];
world.on((e) => frameEvents.push(e));

const sim = { timeScale: 1 };
let accumulator = 0;
let last = performance.now();
let debugGui: { destroy(): void } | null = null;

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
    sim,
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
for (const [code, arch] of chassisKeys) {
  input.onUiKey(code, () => {
    sandbox.setPlayerArchetype(arch);
    syncViews();
    hud.pushFeed(`Chassis: ${arch.toUpperCase()}`);
  });
}

const overlay = document.getElementById('start')!;
renderer.domElement.addEventListener('click', () => sfx.unlock());
overlay.addEventListener('click', () => {
  sfx.unlock();
  input.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  overlay.classList.toggle('hidden', input.pointerLocked);
  if (input.pointerLocked) hud.toggleHelp(false);
});
window.addEventListener('gamepadconnected', () => {
  overlay.classList.add('hidden');
  hud.pushFeed('Controller connected');
});

function onResize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight);
  rig.camera.aspect = window.innerWidth / window.innerHeight;
  rig.camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);

const involved = (...ids: number[]) => ids.includes(playerId);
const sunOffset = new Vector3(60, 90, 40);

function handleEvents(): void {
  for (const e of frameEvents) {
    fx.handle(e);
    hud.handle(e, world, playerId);
    sfx.handle(e, involved);
    if (e.type === 'hit' && (e.attacker === playerId || e.target === playerId)) {
      const s = Math.min(1, e.speedMph / 100);
      rig.shake(0.25 + 0.6 * s, e.dir);
      if (e.speedMph >= 80) rig.kick(6);
    } else if (e.type === 'clash' && (e.a === playerId || e.b === playerId)) {
      rig.shake(0.6);
    } else if (e.type === 'barrierBreak' || (e.type === 'wallImpact' && e.bot === playerId && e.speedMph > 40)) {
      rig.shake(0.35, e.normal);
    } else if (e.type === 'shockwave') {
      rig.shake(0.3);
    }
  }
  frameEvents.length = 0;
}

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const pin = input.sample(dt);
  rig.look(pin.lookYaw, pin.lookPitch);
  if (pin.lockPressed) rig.toggleLock(world, playerId);
  controller.build(pin, sandbox.intents[playerId]);

  accumulator += dt * sim.timeScale;
  let steps = 0;
  while (accumulator >= DT && steps < 10) {
    sandbox.beforeStep();
    world.step(sandbox.intents);
    accumulator -= DT;
    steps++;
  }
  if (steps === 10) accumulator = 0;
  const alpha = accumulator / DT;
  handleEvents();

  world.bots.forEach((b, i) => views[i].update(b, alpha, dt, renderPosOf));
  arenaView.update(dt);
  fx.update(dt);
  rig.update(dt, world, playerId, views[playerId].renderPos);
  sky.position.copy(rig.camera.position);
  sun.position.copy(views[playerId].renderPos).add(sunOffset);
  sun.target.position.copy(views[playerId].renderPos);

  const aim = sandbox.intents[playerId].aim;
  const target = world.bots[playerId].out ? null : world.grappleTarget(playerId, aim, rig.lockTarget);
  hud.update(dt, world, playerId, rig.camera, target, rig.lockTarget, renderPosOf);

  renderer.render(scene, rig.camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for console tuning and for Section 2/3 teammates poking at state.
Object.assign(window as unknown as Record<string, unknown>, { scrapVelo: { world, sandbox, rig, renderer } });

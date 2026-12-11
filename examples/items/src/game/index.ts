// EXAMPLE, not part of the game in src/game. This is src/game/index.ts of the sample game as it
// would stand after an items update that set the list in items.json beside this file: two skins,
// two perks and a coin. Only this file, robot.ts and items.json differ from src/game; copy the three
// over src/game to run it. Every place items touch the game is marked ITEMS. Read it for how each
// kind is wired through the kit; do not copy its items.
//
// Lamplight: the template's sample game, and the bar a Toki game is held to.
//
// A small lamplighter robot rolls through a walled garden at night. Light the
// six braziers, ring the bell at the centre and hold out while it tolls, then
// drive off the Hollow that guards the north gate and leave. Shades and
// stalkers hunt the light the whole way.
//
// This file is the rules of the run. The garden is in world.ts, the robot in
// robot.ts, the hunters in wisps.ts, sound in audio.ts, textures in textures.ts.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Game, GameDefinition, InputState, Kit, RunOptions } from '../platform/kit/types';
import { createSound } from './audio';
import { clearOverlay, drawOverlay, type Marker } from './overlay';
import { Particles } from './particles';
import { buildRobot, pickSkin, type Robot, type SkinId } from './robot';
import { Wisps, type WispEvents } from './wisps';
import { glowTexture } from './textures';
import { buildWorld, HALF, START } from './world';

type Stage = 'kindle' | 'bell' | 'toll' | 'hollow' | 'leave' | 'endless';

const RADIUS = 0.45;
const SPEED = 5;
const DASH_SPEED = 17;
const DASH_TIME = 0.2;
const DASH_RECHARGE = 3.2;
const PULSE_COST = 0.5;
const PULSE_RATE = 0.15;
const LIGHT_SECONDS = 2;
const BELL_SECONDS = 2;
const TOLLS = 6;
const TOLL_GAP = 7;
const BURN_SECONDS = 55;

const WHITE = new THREE.Color(0xffffff);
// ITEMS: the ids of the two perks, as items.json lists them.
const PERK_DASH = 'second-wind';
const PERK_PULSE = 'wide-pulse';

function setup(kit: Kit): Game {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 700);
  kit.renderer.toneMappingExposure = 1.05;

  const world = buildWorld(kit, scene);
  const particles = new Particles(kit.quality === 'low' ? 700 : 1800);
  scene.add(particles.points);
  const wisps = new Wisps(scene, particles, world.hollowLight, 44);
  const sound = createSound(kit);
  const total = world.braziers.length;

  // ITEMS (skin): the robot is built in the skin the player owns. kit.owns is false for everything until an item is bought.
  let skin: SkinId = pickSkin(kit.owns);
  let robot: Robot = buildRobot(kit, skin);
  scene.add(robot.group);
  world.lanternLight.color.copy(robot.flameColor).lerp(WHITE, 0.4);

  // The pulse: a ring of light that runs out along the ground.
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 96).rotateX(-Math.PI / 2), ringMaterial);
  ring.position.y = 0.1;
  ring.visible = false;
  scene.add(ring);
  const waveMaterial = new THREE.MeshBasicMaterial({ map: glowTexture(kit), color: 0xffc27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const wave = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), waveMaterial);
  wave.visible = false;
  scene.add(wave);
  let ringAge = 1;
  let ringReach = 6;

  // ---- the run -------------------------------------------------------------
  const player = new THREE.Vector3(START.x, 0, START.z);
  const velocity = new THREE.Vector3();
  const dashDirection = new THREE.Vector3();
  const focus = new THREE.Vector3(START.x, 1.5, START.z);
  const lanternAt = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  const viewSize = new THREE.Vector2();
  let facing = Math.PI;
  let camYaw = 0;
  let camPitch = 0.26;
  let shake = 0;

  let stage: Stage = 'kindle';
  let endless = false;
  let pace = 1;
  let damage = 0.25;
  let time = 0;
  let clock = 0;
  let score = 0;
  let progress = 0;
  let health = 1;
  let invulnerable = 0;
  let hurtFlash = 0;
  let energy = 1;
  let flash = 0;
  let maxDash = 2;
  let dashCharges = 2;
  let dashTimer = 0;
  let dashRefill = 0;
  let pulseRange = 6;
  let lit = 0;
  let channel = 0;
  let channelTarget = -2; // -2 nothing, -1 the bell, 0 and up a brazier
  let promptFor = -2;
  let spawnIn = 5;
  let tollsDone = 0;
  let tollIn = 0;
  let hollowWounds = 0;
  let over = false;
  let started = false;
  let lastSpeed = 0;
  let lanternDim = 1;
  const burn: number[] = world.braziers.map(() => 0);

  const useWord = (input: InputState): string => (input.device === 'touch' ? 'Hold Light' : input.device === 'gamepad' ? 'Hold X' : 'Hold E');
  const bestSlot = (): string => (endless ? 'bestEndless' : pace > 1 ? 'bestHard' : 'best');

  const events: WispEvents = {
    hurt(amount, fromX, fromZ) {
      if (over || invulnerable > 0) return false;
      health = Math.max(0, health - amount);
      invulnerable = 1.2;
      hurtFlash = 1;
      channel = 0;
      const d = Math.hypot(player.x - fromX, player.z - fromZ) || 1;
      velocity.x += ((player.x - fromX) / d) * 7;
      velocity.z += ((player.z - fromZ) / d) * 7;
      if (!kit.reducedMotion) shake = Math.max(shake, 0.35);
      particles.burst(player.x, 1, player.z, 14, 4, 0.5, 0.35, 2, 0.5, 0.3);
      return true;
    },
    sound(name) { sound.play(name); },
    shake(amount) { if (!kit.reducedMotion) shake = Math.max(shake, amount); },
    summon(x, z) {
      for (let i = 0; i < 2; i += 1) wisps.spawn('shade', x + (Math.random() - 0.5) * 6, z + (Math.random() - 0.5) * 6);
    },
    hollowFell() {
      stage = 'leave';
      score += Math.round(600 * pace);
      world.setGate(true);
      sound.play('gate');
      sound.play('ignite');
      kit.hud.say('The Hollow is gone and the gate is opening. Leave the garden.', 6);
    },
  };

  const pulseAt = (x: number, z: number, reach: number) => {
    ring.position.set(x, 0.1, z);
    ring.visible = true;
    wave.position.set(x, 0.14, z);
    wave.visible = true;
    ringAge = 0;
    ringReach = reach;
    particles.burst(x, 1.1, z, 40, reach * 1.6, 0.6, 0.4, robot.flameColor.r * 2, robot.flameColor.g * 2, robot.flameColor.b * 2, 0.5);
    const hit = wisps.pulse(x, z, reach, events);
    score += Math.round((hit.shades * 25 + hit.stalkers * 60 + (hit.hollow ? 100 : 0)) * pace);
    energy = Math.min(1, energy + (hit.shades + hit.stalkers) * 0.06);
    if (hit.hollow) hollowWounds += 1;
  };

  const light = (index: number) => {
    const b = world.braziers[index];
    b.lit = true;
    burn[index] = BURN_SECONDS;
    lit = world.braziers.filter((x) => x.lit).length;
    health = Math.min(1, health + damage);
    energy = 1;
    dashCharges = maxDash;
    score += Math.round(150 * pace);
    sound.play('ignite');
    particles.burst(b.x, 2.2, b.z, 80, 7, 1.6, 0.2, 2.4, 1.1, 0.3, 2.5);
    wisps.clearNear(b.x, b.z, 9);
    if (!kit.reducedMotion) flash = Math.max(flash, 0.6);
    if (endless) { kit.hud.say('Burning again. It will not last.', 3); return; }
    const left = total - lit;
    if (left === 0) {
      stage = 'bell';
      kit.hud.say('All six burn. Now ring the bell at the centre of the garden.', 6);
    } else if (lit === 2) {
      kit.hud.say(`Brazier lit. ${left} to go. Something faster is circling now.`, 5);
    } else {
      kit.hud.say(`Brazier lit. ${left} to go.`, 3.5);
    }
  };

  const spawn = () => {
    let interval = 9;
    let most = 3;
    let stalkers = 0;
    if (stage === 'kindle') {
      interval = 9 - (lit / total) * 5.5;
      most = 2 + lit;
      stalkers = lit >= 2 ? 0.2 + lit * 0.08 : 0;
    } else if (stage === 'bell') { interval = 4; most = 8; stalkers = 0.4; }
    else if (stage === 'toll') { interval = 1.7; most = 12; stalkers = 0.3; }
    else if (stage === 'hollow') { interval = 6; most = 5; stalkers = 0.35; }
    else if (stage === 'endless') { interval = Math.max(1.6, 8 - time / 40); most = Math.min(14, 3 + time / 25); stalkers = Math.min(0.5, time / 200); }
    else return;
    spawnIn = interval / pace;
    if (wisps.alive >= most) return;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = 22 + Math.random() * 6;
      const x = Math.max(-HALF + 2, Math.min(HALF - 2, player.x + Math.cos(a) * r));
      const z = Math.max(-HALF + 2, Math.min(HALF - 2, player.z + Math.sin(a) * r));
      if (Math.hypot(x - player.x, z - player.z) < 14) continue;
      wisps.spawn(Math.random() < stalkers ? 'stalker' : 'shade', x, z);
      return;
    }
  };

  const placeCamera = (dt: number, snap: boolean) => {
    scratch.set(player.x, 1.5, player.z);
    if (snap) focus.copy(scratch); else focus.lerp(scratch, 1 - Math.exp(-dt * 10));
    const distance = 7.2;
    const flat = Math.cos(camPitch) * distance;
    camera.position.set(focus.x + Math.sin(camYaw) * flat, focus.y + Math.sin(camPitch) * distance, focus.z + Math.cos(camYaw) * flat);
    const edge = HALF - 0.9;
    camera.position.x = Math.max(-edge, Math.min(edge, camera.position.x));
    camera.position.z = Math.min(edge, camera.position.z);
    if (Math.abs(camera.position.x) > 3.2 || world.gateOpen < 0.5) camera.position.z = Math.max(-edge, camera.position.z);
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      shake *= Math.max(0, 1 - dt * 7);
    }
    camera.lookAt(focus.x, focus.y + 1.0, focus.z);
  };

  const ambient = (dt: number) => {
    world.braziers.forEach((b) => {
      if (Math.hypot(b.x - camera.position.x, b.z - camera.position.z) > 60) return;
      const rate = b.glow > 0.3 ? 16 : 0.7;
      if (Math.random() < dt * rate) {
        particles.emit({
          x: b.x + (Math.random() - 0.5) * 0.8, y: 1.9, z: b.z + (Math.random() - 0.5) * 0.8,
          vx: (Math.random() - 0.5) * 0.8, vy: 1 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 0.8,
          life: 1.4 + Math.random() * 1.6, size: 0.09 + Math.random() * 0.05, r: 2.4, g: 0.9 + Math.random() * 0.5, b: 0.2, lift: 0.8, drag: 0.3,
        });
      }
    });
    if (Math.random() < dt * 9) {
      const a = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * 12;
      particles.emit({ x: player.x + Math.cos(a) * r, y: 0.3 + Math.random() * 3, z: player.z + Math.sin(a) * r, vx: 0.3, vy: 0.05, vz: 0.1, life: 4, size: 0.09, r: 0.3, g: 0.36, b: 0.5 });
    }
    if (Math.random() < dt * 5) {
      particles.emit({
        x: lanternAt.x + (Math.random() - 0.5) * 0.2, y: lanternAt.y, z: lanternAt.z + (Math.random() - 0.5) * 0.2,
        vx: 0, vy: 0.5, vz: 0, life: 1.2, size: 0.1, r: robot.flameColor.r * 1.6, g: robot.flameColor.g * 1.6, b: robot.flameColor.b * 1.6, lift: 0.4,
      });
    }
  };

  /** Everything that moves whether or not a run is being played. */
  const animate = (dt: number, speed: number, channeling: boolean) => {
    clock += dt;
    robot.group.position.set(player.x, 0, player.z);
    robot.group.rotation.y = facing;
    robot.update(dt, { time: clock, speed, surge: ((speed - lastSpeed) / Math.max(dt, 0.001)) * 0.05, dashing: dashTimer > 0, channeling, hurt: hurtFlash });
    lastSpeed = speed;
    robot.group.updateMatrixWorld(true);
    robot.lantern.getWorldPosition(lanternAt);
    // The light sits a little ahead of the lantern, clear of the crook, so nothing next to it burns out white.
    world.lanternLight.position.set(lanternAt.x + Math.sin(facing) * 0.4, lanternAt.y + 0.12, lanternAt.z + Math.cos(facing) * 0.4);
    flash = Math.max(0, flash - dt * 2.4);
    const flicker = 0.92 + Math.sin(clock * 13) * 0.04 + Math.sin(clock * 29) * 0.04;
    // The lantern gutters when the robot has fallen, and comes back if the run is continued.
    const fallen = over && health <= 0;
    lanternDim += ((fallen ? 0.12 : 1) - lanternDim) * Math.min(1, dt * 3);
    world.lanternLight.intensity = (58 + flash * 220) * flicker * lanternDim;
    robot.group.visible = !(invulnerable > 0 && !over && !kit.reducedMotion && Math.floor(clock * 14) % 2 === 0 && dashTimer <= 0);
    if (ringAge < 1) {
      ringAge = Math.min(1, ringAge + dt * 2.6);
      const eased = 1 - Math.pow(1 - ringAge, 3);
      ring.scale.setScalar(0.4 + eased * (ringReach - 0.4));
      ringMaterial.opacity = (1 - ringAge) * 0.9;
      wave.scale.setScalar(0.6 + eased * ringReach * 1.25);
      waveMaterial.opacity = (1 - ringAge) * (kit.reducedMotion ? 0.15 : 0.3);
      if (ringAge >= 1) { ring.visible = false; wave.visible = false; }
    }
    ambient(dt);
    world.update(dt, clock, focus, camera);
    kit.renderer.getDrawingBufferSize(viewSize);
    particles.update(dt, viewSize.y, camera.fov);
  };

  const nearestFire = (): number => {
    let best = 0;
    for (const b of world.braziers) if (b.glow > 0.2) best = Math.max(best, b.glow * Math.max(0, 1 - Math.hypot(b.x - player.x, b.z - player.z) / 26));
    return best;
  };

  // ---- drawing, with a soft glow on everything bright ----------------------
  let composer: EffectComposer | null = null;
  const sized = new THREE.Vector2();
  let composedAt = '';
  const render = (renderer: THREE.WebGLRenderer) => {
    if (kit.quality === 'low') { renderer.render(scene, camera); return; }
    renderer.getDrawingBufferSize(sized);
    if (!composer) {
      const target = new THREE.WebGLRenderTarget(sized.x, sized.y, { type: THREE.HalfFloatType, samples: kit.quality === 'high' ? 4 : 0 });
      composer = new EffectComposer(renderer, target);
      composer.addPass(new RenderPass(scene, camera));
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(sized.x / 2, sized.y / 2), 0.5, 0.7, 1.0));
      composer.addPass(new OutputPass());
    }
    const key = `${sized.x}x${sized.y}`;
    if (key !== composedAt) { composedAt = key; composer.setSize(sized.x, sized.y); }
    composer.render();
  };

  const game: Game = {
    scene,
    camera,
    render,
    start(options: RunOptions) {
      // ITEMS (skin): read again at the start of every run, so a skin bought between runs is worn at once.
      const wanted = pickSkin(kit.owns);
      if (wanted !== skin) {
        scene.remove(robot.group);
        robot.dispose();
        skin = wanted;
        robot = buildRobot(kit, skin);
        scene.add(robot.group);
        world.lanternLight.color.copy(robot.flameColor).lerp(WHITE, 0.4);
      }
      ringMaterial.color.copy(robot.flameColor);
      waveMaterial.color.copy(robot.flameColor);
      endless = options.mode === 'endless';
      const hard = options.difficulty === 'hard';
      pace = hard ? 1.2 : 1;
      damage = hard ? 0.34 : 0.25;
      // ITEMS (perk): each perk changes one rule of the run, exactly as its description says, and the number
      // it changes is reported in snapshot().stats. The game is won without either.
      maxDash = kit.owns(PERK_DASH) ? 3 : 2;
      pulseRange = kit.owns(PERK_PULSE) ? 8 : 6;
      stage = endless ? 'endless' : 'kindle';
      player.set(START.x, 0, START.z);
      velocity.set(0, 0, 0);
      facing = Math.PI;
      camYaw = 0;
      camPitch = 0.26;
      time = 0; score = 0; progress = 0; health = 1; invulnerable = 0; hurtFlash = 0; energy = 1; flash = 0;
      dashCharges = maxDash; dashTimer = 0; dashRefill = 0;
      lit = 0; channel = 0; channelTarget = -2; promptFor = -2; spawnIn = 5; tollsDone = 0; tollIn = 0; hollowWounds = 0;
      over = false;
      started = true;
      burn.fill(0);
      world.reset();
      wisps.clearAll();
      if (!endless) for (const b of world.braziers) wisps.guard(b.x, b.z, hard ? 4 : 3);
      particles.clear();
      ring.visible = false;
      wave.visible = false;
      sound.channel(0);
      placeCamera(0, true);
      const best = Number(kit.store.get(bestSlot())) || 0;
      kit.hud.say(endless
        ? 'Braziers burn out in this mode. Keep as many alight as you can.'
        : `The garden has gone dark. Light the six braziers.${best > 0 ? ` Best so far: ${best}.` : ''}`, 6);
    },
    // ITEMS (coin): the paid continue. The kit calls this after a lost run when the player has paid. The same
    // run carries on: score, progress and everything lit are kept, health is restored, and what killed
    // the player is cleared. The run can still be lost again.
    resume() {
      health = 1;
      energy = 1;
      dashCharges = maxDash;
      invulnerable = 3;
      hurtFlash = 0;
      over = false;
      velocity.set(0, 0, 0);
      wisps.clearNear(player.x, player.z, 22);
      spawnIn = 4;
      pulseAt(player.x, player.z, 10);
      sound.play('ignite');
      kit.hud.say('Relit. Everything you lit still burns.', 4);
    },
    update(dt: number, input: InputState) {
      time += dt;
      invulnerable = Math.max(0, invulnerable - dt);
      hurtFlash = Math.max(0, hurtFlash - dt * 2.5);
      energy = Math.min(1, energy + (PULSE_RATE * dt) / (pace > 1 ? 1.15 : 1));

      // Look and move.
      camYaw -= input.look.x;
      camPitch = Math.max(0.06, Math.min(1.25, camPitch - input.look.y));
      let wantX = -Math.sin(camYaw) * input.move.y + Math.cos(camYaw) * input.move.x;
      let wantZ = -Math.cos(camYaw) * input.move.y - Math.sin(camYaw) * input.move.x;
      const want = Math.hypot(wantX, wantZ);

      // What can be lit from here.
      let target = -2;
      if (stage === 'kindle' || stage === 'endless') {
        let nearest = 3.1;
        for (let i = 0; i < world.braziers.length; i += 1) {
          const b = world.braziers[i];
          const d = Math.hypot(b.x - player.x, b.z - player.z);
          if (!b.lit && d < nearest) { nearest = d; target = i; }
        }
      } else if (stage === 'bell' && Math.hypot(player.x, player.z) < 4.6) {
        target = -1;
      }
      if (target !== channelTarget) { channelTarget = target; channel = 0; }
      if (target !== -2 && target !== promptFor) {
        kit.hud.say(target === -1 ? `${useWord(input)} to ring the bell` : `${useWord(input)} to light the brazier`, 2.5);
      }
      promptFor = target;
      const need = target === -1 ? BELL_SECONDS : LIGHT_SECONDS;
      const channeling = target !== -2 && input.held('use');
      if (channeling) {
        channel += dt;
        wantX *= 0.25;
        wantZ *= 0.25;
        if (Math.random() < dt * 30) {
          const tx = target === -1 ? 0 : world.braziers[target].x;
          const tz = target === -1 ? 0 : world.braziers[target].z;
          const t = Math.random();
          particles.emit({ x: lanternAt.x + (tx - lanternAt.x) * t, y: lanternAt.y + (2 - lanternAt.y) * t, z: lanternAt.z + (tz - lanternAt.z) * t, vx: 0, vy: 0.8, vz: 0, life: 0.5, size: 0.14, r: 2, g: 1.2, b: 0.5 });
        }
        if (channel >= need) {
          channel = 0;
          if (target === -1) {
            stage = 'toll';
            tollsDone = 0;
            tollIn = 0;
            score += Math.round(200 * pace);
            kit.hud.say('The bell is waking. Stay close to it until the sixth toll.', 6);
          } else {
            light(target);
          }
        }
      } else {
        channel = Math.max(0, channel - dt * 2);
      }
      sound.channel(channeling ? channel / need + 0.01 : 0);

      // Dash.
      if (dashCharges < maxDash) {
        dashRefill += dt;
        if (dashRefill >= DASH_RECHARGE) { dashRefill = 0; dashCharges += 1; sound.play('ready'); }
      } else {
        dashRefill = 0;
      }
      if (input.pressed('dash') && dashCharges > 0 && dashTimer <= 0) {
        dashCharges -= 1;
        dashTimer = DASH_TIME;
        if (want > 0.2) dashDirection.set(wantX / want, 0, wantZ / want); else dashDirection.set(Math.sin(facing), 0, Math.cos(facing));
        invulnerable = Math.max(invulnerable, 0.38);
        channel = 0;
        sound.play('dash');
      }
      if (dashTimer > 0) {
        dashTimer -= dt;
        velocity.copy(dashDirection).multiplyScalar(DASH_SPEED);
        for (let i = 0; i < 3; i += 1) {
          particles.emit({ x: player.x + (Math.random() - 0.5) * 0.5, y: 0.4 + Math.random() * 1.1, z: player.z + (Math.random() - 0.5) * 0.5, vx: 0, vy: 0.2, vz: 0, life: 0.45, size: 0.3, r: robot.flameColor.r, g: robot.flameColor.g, b: robot.flameColor.b });
        }
      } else {
        const ease = Math.min(1, dt * 12);
        velocity.x += (wantX * SPEED - velocity.x) * ease;
        velocity.z += (wantZ * SPEED - velocity.z) * ease;
      }
      player.x += velocity.x * dt;
      player.z += velocity.z * dt;
      world.resolve(player, RADIUS);
      const speed = Math.hypot(velocity.x, velocity.z);
      if (speed > 0.4) {
        let turn = Math.atan2(velocity.x, velocity.z) - facing;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        facing += turn * Math.min(1, dt * 12);
      }

      // Pulse.
      if (input.pressed('primary')) {
        if (energy >= PULSE_COST) {
          energy -= PULSE_COST;
          flash = kit.reducedMotion ? 0.25 : 1;
          sound.play('pulse');
          pulseAt(player.x, player.z, pulseRange);
        } else {
          sound.play('empty');
        }
      }

      // The stages of the run.
      if (stage === 'toll') {
        tollIn -= dt;
        if (tollIn <= 0) {
          tollsDone += 1;
          tollIn = TOLL_GAP;
          world.toll();
          sound.play('bell');
          pulseAt(0, 0, 11);
          events.shake(0.15);
          if (tollsDone >= TOLLS) {
            stage = 'hollow';
            wisps.summonHollow(0, -HALF + 8, pace > 1 ? 8 : 6);
            hollowWounds = 0;
            sound.play('rumble');
            kit.hud.say('The Hollow has come to the north gate. Pulse it when it is close, and dash clear of its ring.', 7);
          }
        }
      } else if (stage === 'leave') {
        if (player.z < -HALF - 1.3) {
          score += Math.round((400 + Math.max(0, 420 - time) * 2 + health * 200) * pace);
          progress = 1;
          over = true;
          sound.play('win');
          kit.store.set(bestSlot(), Math.max(Math.floor(score), Number(kit.store.get(bestSlot())) || 0));
          kit.end({
            won: true,
            title: 'The garden is lit',
            reason: 'Six braziers burning, the bell rung, the Hollow broken, and you walked out by the north gate.',
            results: [{ label: 'Time', value: `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}` }, { label: 'Braziers lit', value: `${lit} of 6` }, { label: 'Tolls outlasted', value: String(tollsDone) }],
          });
          return;
        }
      } else if (stage === 'endless') {
        for (let i = 0; i < world.braziers.length; i += 1) {
          const b = world.braziers[i];
          if (!b.lit) continue;
          burn[i] -= dt;
          if (burn[i] <= 0) { b.lit = false; lit = world.braziers.filter((x) => x.lit).length; kit.hud.say('A brazier has burned out.', 3); }
        }
        score += lit * dt * 12 * pace;
      }
      spawnIn -= dt;
      if (spawnIn <= 0) spawn();
      wisps.update(dt, clock, player.x, player.z, pace, damage, events);

      // Progress never goes down.
      let now = 0;
      if (endless) now = 1 - Math.exp(-time / 240);
      else if (stage === 'kindle') now = (lit / total) * 0.6;
      else if (stage === 'bell') now = 0.6;
      else if (stage === 'toll') now = 0.62 + (tollsDone / TOLLS) * 0.13;
      else if (stage === 'hollow') now = 0.75 + Math.min(1, hollowWounds / Math.max(1, wisps.hollow.maxHp)) * 0.15;
      else now = 0.9 + Math.min(0.09, (Math.max(0, -player.z - 20) / (HALF - 20)) * 0.09);
      progress = Math.max(progress, now);

      placeCamera(dt, false);
      animate(dt, Math.min(1, speed / SPEED), channeling);

      // Sound and the HUD.
      let danger = 0;
      if (wisps.hollow.active && !wisps.hollow.dying) danger = Math.max(0, 1 - Math.hypot(wisps.hollow.x - player.x, wisps.hollow.z - player.z) / 18);
      sound.update(dt, { warmth: world.warmth, speed: Math.min(1, speed / SPEED), fire: nearestFire(), danger });

      const hud = kit.hud;
      if (stage === 'kindle') hud.objective(`Light the braziers: ${lit} of ${total}`);
      else if (stage === 'bell') hud.objective('Ring the bell at the centre of the garden');
      else if (stage === 'toll') hud.objective(`Stay by the bell: toll ${tollsDone} of ${TOLLS}`);
      else if (stage === 'hollow') hud.objective('Drive off the Hollow at the north gate');
      else if (stage === 'leave') hud.objective('Leave through the north gate');
      else hud.objective(`Keep the braziers burning: ${lit} alight`);
      hud.meter('health', 'Casing', health);
      hud.meter('pulse', 'Pulse', energy);
      hud.meter('hollow', 'The Hollow', wisps.hollow.active && !wisps.hollow.dying ? wisps.hollow.hp / wisps.hollow.maxHp : null);
      hud.counter('dash', 'Dash', String(dashCharges));
      hud.counter('lit', 'Braziers', `${lit} / ${total}`);
      hud.counter('score', 'Score', String(Math.floor(score)));

      const markers: Marker[] = [];
      if (stage === 'kindle' || stage === 'endless') {
        for (const b of world.braziers) if (!b.lit) markers.push({ x: b.x, y: 3.2, z: b.z, color: 'rgba(255, 176, 87, 0.95)' });
      } else if (stage === 'bell' || stage === 'toll') {
        markers.push({ x: 0, y: 7.6, z: 0, color: 'rgba(255, 224, 150, 0.95)', urgent: stage === 'bell' });
      } else if (stage === 'hollow') {
        markers.push({ x: wisps.hollow.x, y: 7.5, z: wisps.hollow.z, color: 'rgba(190, 150, 255, 0.95)', urgent: true });
      } else {
        markers.push({ x: 0, y: 5, z: -HALF - 1, color: 'rgba(170, 205, 255, 0.95)', urgent: true });
      }
      let ringAt: { x: number; y: number; z: number; progress: number } | null = null;
      if (target !== -2 && channel > 0) {
        ringAt = target === -1
          ? { x: 0, y: 4, z: 0, progress: channel / BELL_SECONDS }
          : { x: world.braziers[target].x, y: 3.2, z: world.braziers[target].z, progress: channel / LIGHT_SECONDS };
      }
      drawOverlay(hud.canvas, hud.layout(), { camera, markers, playerX: player.x, playerZ: player.z, health, hurt: hurtFlash, channel: ringAt, reducedMotion: kit.reducedMotion, time: clock });

      if (health <= 0 && !over) {
        over = true;
        sound.play('lose');
        sound.channel(0);
        particles.burst(player.x, 1, player.z, 50, 5, 1.2, 0.4, 2, 0.7, 0.3, 1);
        kit.store.set(bestSlot(), Math.max(Math.floor(score), Number(kit.store.get(bestSlot())) || 0));
        const where: Record<Stage, string> = {
          kindle: 'Your casing failed before every brazier was lit.',
          bell: 'Your casing failed on the way to the bell.',
          toll: 'Your casing failed while the bell was still tolling.',
          hollow: 'The Hollow put your lantern out.',
          leave: 'Your casing failed within sight of the gate.',
          endless: 'The night ran longer than your lantern.',
        };
        kit.end({
          won: false,
          title: 'The dark closed in',
          reason: where[stage],
          results: endless
            ? [{ label: 'Time held', value: `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}` }, { label: 'Braziers lit', value: String(lit) }]
            : [{ label: 'Time', value: `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}` }, { label: 'Braziers lit', value: `${lit} of 6` }, { label: 'Tolls outlasted', value: String(tollsDone) }],
        });
      }
    },
    idle(dt: number) {
      // Title and end screens: the garden stays alive and the camera circles.
      // No circling after a win: the robot is in the gateway and the camera would pass through its walls.
      if (!(over && progress >= 1)) camYaw += dt * (started ? 0.12 : 0.07);
      hurtFlash = Math.max(0, hurtFlash - dt * 2.5);
      velocity.set(0, 0, 0);
      dashTimer = 0;
      placeCamera(dt, false);
      animate(dt, 0, false);
      wisps.hover(clock);
      sound.update(dt, { warmth: world.warmth, speed: 0, fire: nearestFire(), danger: 0 });
      sound.channel(0);
      clearOverlay(kit.hud.canvas);
    },
    snapshot() {
      return {
        score: Math.max(0, Math.floor(score)),
        progress,
        health,
        stats: { dashCharges: maxDash, pulseRange, hitsToFall: Math.round(1 / damage), moveSpeed: SPEED },
      };
    },
  };
  camYaw = 0.5;
  placeCamera(0, true);
  return game;
}

export const gameDefinition: GameDefinition = {
  title: 'Lamplight',
  tagline: 'Light the garden. Wake the bell. Leave by the gate.',
  briefing: 'The old garden has gone dark, and something lives in the dark. Roll between the six braziers and light each one, ring the bell at the centre, then drive off what guards the north gate.',
  theme: { accent: '#ffb057', ink: '#f3ead8', surface: '#0a0f1a' },
  actions: { primary: 'Pulse', dash: 'Dash', use: 'Light' },
  options: [
    { id: 'difficulty', label: 'Difficulty', choices: [{ id: 'standard', label: 'Standard' }, { id: 'hard', label: 'Hard' }] },
    { id: 'mode', label: 'Mode', choices: [{ id: 'vigil', label: 'Vigil' }, { id: 'endless', label: 'Endless night' }] },
  ],
  setup,
  // ITEMS (skin): what the page that sells the items shows on a turntable, built by the same builder the game uses.
  preview: (kit, owned) => buildRobot(kit, pickSkin((id) => owned.includes(id))).group,
};

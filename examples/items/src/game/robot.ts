// EXAMPLE, not part of the game in src/game: robot.ts of the sample game after an items update
// (see index.ts beside this file). The skins are marked ITEMS.
//
// The lamplighter: a small one-wheeled robot in a brimmed cap that carries a
// lantern on a crook. The same builder makes the robot in the game and the one
// on the item preview turntable, so a skin looks the same in both.
import * as THREE from 'three';
import type { Kit } from '../platform/kit/types';
import { flameTexture, glowTexture, metalTexture } from './textures';

// ITEMS (skin): 'tin' is what every player has; the other two are the ids of the skins in items.json.
export type SkinId = 'tin' | 'brass-lamplighter' | 'moonglass';

interface Palette {
  body: number; bodyMetal: number; bodyRough: number; bodyGlow: number;
  trim: number; trimMetal: number; trimRough: number;
  cap: number;
  eye: number;
  flame: number;
}

const PALETTES: Record<SkinId, Palette> = {
  tin: { body: 0x4d8580, bodyMetal: 0.55, bodyRough: 0.58, bodyGlow: 0x000000, trim: 0x9a6b3c, trimMetal: 0.8, trimRough: 0.45, cap: 0x1d2a44, eye: 0xffe2b0, flame: 0xffa64d },
  'brass-lamplighter': { body: 0xe0a640, bodyMetal: 1, bodyRough: 0.26, bodyGlow: 0x000000, trim: 0x7a2f22, trimMetal: 0.3, trimRough: 0.6, cap: 0x4a1d16, eye: 0xfff0c8, flame: 0xffd166 },
  moonglass: { body: 0xc4d2ea, bodyMetal: 0.15, bodyRough: 0.14, bodyGlow: 0x22406e, trim: 0x8fb4ff, trimMetal: 0.9, trimRough: 0.2, cap: 0xdfe9ff, eye: 0xbfe6ff, flame: 0x7fc8ff },
};

/** ITEMS (skin): which skin a player wears: the highest one they own. Called with kit.owns in play and with the preview's list on the turntable. */
export function pickSkin(owns: (id: string) => boolean): SkinId {
  if (owns('moonglass')) return 'moonglass';
  if (owns('brass-lamplighter')) return 'brass-lamplighter';
  return 'tin';
}

export interface RobotPose {
  time: number;
  /** 0 standing, 1 full speed. */
  speed: number;
  /** Change in speed along the facing direction, for the lantern's swing. */
  surge: number;
  dashing: boolean;
  channeling: boolean;
  hurt: number;
}

export interface Robot {
  group: THREE.Group;
  /** Where the lantern's light sits. Read its world position after update. */
  lantern: THREE.Object3D;
  flameColor: THREE.Color;
  update(dt: number, pose: RobotPose): void;
  dispose(): void;
}

let reflection: { renderer: THREE.WebGLRenderer; texture: THREE.Texture } | null = null;

/** A small night sky for the metal to reflect: dark below, blue above, one warm and one cold light. */
function reflections(kit: Kit): THREE.Texture {
  if (reflection && reflection.renderer === kit.renderer) return reflection.texture;
  const scene = new THREE.Scene();
  const dome = new THREE.SphereGeometry(20, 24, 12);
  const colors = new Float32Array(dome.attributes.position.count * 3);
  for (let i = 0; i < dome.attributes.position.count; i += 1) {
    const t = Math.min(1, Math.max(0, dome.attributes.position.getY(i) / 20 * 0.5 + 0.5));
    colors[i * 3] = 0.02 + t * 0.1;
    colors[i * 3 + 1] = 0.025 + t * 0.14;
    colors[i * 3 + 2] = 0.04 + t * 0.24;
  }
  dome.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  scene.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true })));
  const blob = (x: number, y: number, z: number, radius: number, r: number, g: number, b: number) => {
    const material = new THREE.MeshBasicMaterial();
    material.color.setRGB(r, g, b);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  blob(6, 5, 12, 3.5, 9, 6, 3);
  blob(-10, 12, -8, 3, 3, 4.5, 8);
  blob(0, 16, 2, 4, 1.5, 1.8, 2.4);
  const generator = new THREE.PMREMGenerator(kit.renderer);
  const texture = generator.fromScene(scene, 0.05).texture;
  generator.dispose();
  reflection = { renderer: kit.renderer, texture };
  return texture;
}

export function buildRobot(kit: Kit, skin: SkinId): Robot {
  const palette = PALETTES[skin];
  const env = reflections(kit);
  const plate = metalTexture(kit, 31);
  const made: Array<THREE.Material | THREE.BufferGeometry | THREE.Texture> = [plate];
  const keep = <T extends THREE.Material | THREE.BufferGeometry>(thing: T): T => { made.push(thing); return thing; };

  const body = keep(new THREE.MeshStandardMaterial({
    color: palette.body, map: plate, metalness: palette.bodyMetal, roughness: palette.bodyRough,
    emissive: palette.bodyGlow, emissiveIntensity: 0.5, envMap: env, envMapIntensity: 1.1,
  }));
  const trim = keep(new THREE.MeshStandardMaterial({ color: palette.trim, map: plate, metalness: palette.trimMetal, roughness: palette.trimRough, envMap: env, envMapIntensity: 1 }));
  const cap = keep(new THREE.MeshStandardMaterial({ color: palette.cap, roughness: 0.75, metalness: 0.1, envMap: env, envMapIntensity: 0.5 }));
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6, metalness: 0.6, envMap: env, envMapIntensity: 0.6 }));
  const eye = keep(new THREE.MeshStandardMaterial({ color: 0x111111, emissive: palette.eye, emissiveIntensity: 1.15 }));
  const glass = keep(new THREE.MeshStandardMaterial({ color: 0x221a10, emissive: palette.flame, emissiveIntensity: 1.7, roughness: 0.3 }));

  const group = new THREE.Group();
  const tilt = new THREE.Group();
  group.add(tilt);
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0, shadow = true): THREE.Mesh => {
    const m = new THREE.Mesh(keep(geometry), material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    parent.add(m);
    return m;
  };

  // One wheel: a ball with a band, so the roll shows.
  const ball = new THREE.Group();
  ball.position.y = 0.3;
  tilt.add(ball);
  mesh(new THREE.SphereGeometry(0.3, 24, 16), dark, ball);
  const band = mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 28), trim, ball);
  band.rotation.y = Math.PI / 2;
  const band2 = mesh(new THREE.TorusGeometry(0.3, 0.02, 8, 28), trim, ball);
  band2.rotation.x = Math.PI / 2;

  const upper = new THREE.Group();
  tilt.add(upper);
  mesh(new THREE.CylinderGeometry(0.3, 0.4, 0.18, 24), trim, upper, 0, 0.6, 0);
  const profile = [
    [0.3, 0], [0.4, 0.05], [0.44, 0.2], [0.42, 0.38], [0.34, 0.5], [0.2, 0.57], [0.12, 0.6],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  mesh(new THREE.LatheGeometry(profile, 28), body, upper, 0, 0.68, 0);
  // Belt, chest gauge and rivets.
  const belt = mesh(new THREE.TorusGeometry(0.44, 0.028, 8, 32), trim, upper, 0, 0.9, 0);
  belt.rotation.x = Math.PI / 2;
  const gauge = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.04, 20), dark, upper, 0, 1.03, 0.4);
  gauge.rotation.x = Math.PI / 2 - 0.2;
  const dial = keep(new THREE.MeshStandardMaterial({ color: 0x221a10, emissive: palette.flame, emissiveIntensity: 0.8, roughness: 0.3 }));
  const gaugeGlow = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.045, 20), dial, upper, 0, 1.03, 0.405);
  gaugeGlow.rotation.x = Math.PI / 2 - 0.2;
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    mesh(new THREE.SphereGeometry(0.022, 8, 6), trim, upper, Math.cos(a) * 0.435, 0.8, Math.sin(a) * 0.435, false);
  }
  // Oil tank and pipe on the back.
  const tank = mesh(new THREE.CapsuleGeometry(0.11, 0.26, 6, 14), trim, upper, 0, 1.0, -0.42);
  tank.rotation.z = Math.PI / 2;
  mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8), dark, upper, 0.12, 1.22, -0.4);
  mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.06, 10), dark, upper, 0.12, 1.41, -0.4);

  // Head, lens and cap.
  const head = new THREE.Group();
  head.position.y = 1.47;
  upper.add(head);
  mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.1, 16), dark, head, 0, -0.17, 0);
  const dome = mesh(new THREE.SphereGeometry(0.27, 28, 20), body, head);
  dome.scale.y = 0.86;
  const bezel = mesh(new THREE.TorusGeometry(0.105, 0.028, 10, 24), dark, head, 0, 0.0, 0.245);
  bezel.rotation.x = 0;
  const lens = mesh(new THREE.SphereGeometry(0.095, 20, 14), eye, head, 0, 0.0, 0.22, false);
  lens.scale.z = 0.55;
  mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 32), cap, head, 0, 0.17, 0.02);
  mesh(new THREE.CylinderGeometry(0.18, 0.23, 0.2, 24), cap, head, 0, 0.28, 0);
  const hatBand = mesh(new THREE.TorusGeometry(0.228, 0.02, 8, 28), trim, head, 0, 0.2, 0);
  hatBand.rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.03, 10, 8), trim, head, 0, 0.39, 0, false);

  // Free arm.
  const armL = new THREE.Group();
  armL.position.set(0.45, 1.12, 0);
  upper.add(armL);
  mesh(new THREE.SphereGeometry(0.07, 12, 10), trim, armL);
  mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.36, 10), dark, armL, 0, -0.2, 0);
  mesh(new THREE.SphereGeometry(0.055, 12, 10), body, armL, 0, -0.4, 0);

  // Lantern arm: shoulder, forearm, crook, and the lantern hanging from its tip.
  const armR = new THREE.Group();
  armR.position.set(-0.45, 1.12, 0);
  upper.add(armR);
  mesh(new THREE.SphereGeometry(0.07, 12, 10), trim, armR);
  const fore = mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.34, 10), dark, armR, 0, -0.1, 0.14);
  fore.rotation.x = -0.95;
  mesh(new THREE.SphereGeometry(0.055, 12, 10), body, armR, 0, -0.2, 0.28);
  const crook = keep(new THREE.MeshStandardMaterial({ color: palette.trim, roughness: 0.95, metalness: 0 }));
  const pole = mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.2, 8), crook, armR, 0, 0.22, 0.5, false);
  pole.rotation.x = 0.44;
  const hook = mesh(new THREE.TorusGeometry(0.07, 0.014, 6, 14, Math.PI), crook, armR, 0, 0.76, 0.82, false);
  hook.rotation.y = Math.PI / 2;

  const swing = new THREE.Group();
  swing.position.set(0, 0.76, 0.89);
  armR.add(swing);
  mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), dark, swing, 0, -0.06, 0, false);
  mesh(new THREE.ConeGeometry(0.13, 0.1, 4), trim, swing, 0, -0.16, 0, false).rotation.y = Math.PI / 4;
  mesh(new THREE.BoxGeometry(0.15, 0.24, 0.15), glass, swing, 0, -0.33, 0, false);
  for (let i = 0; i < 4; i += 1) {
    const sx = i % 2 === 0 ? -0.082 : 0.082;
    const sz = i < 2 ? -0.082 : 0.082;
    mesh(new THREE.BoxGeometry(0.018, 0.26, 0.018), dark, swing, sx, -0.33, sz, false);
  }
  mesh(new THREE.CylinderGeometry(0.125, 0.11, 0.04, 4), trim, swing, 0, -0.47, 0, false).rotation.y = Math.PI / 4;
  const lantern = new THREE.Object3D();
  lantern.position.set(0, -0.33, 0);
  swing.add(lantern);

  const flameColor = new THREE.Color(palette.flame);
  const flameMap = flameTexture(kit);
  const glowMap = glowTexture(kit);
  made.push(flameMap, glowMap);
  const flameMaterial = keep(new THREE.SpriteMaterial({ map: flameMap, color: flameColor, blending: THREE.AdditiveBlending, depthWrite: false }));
  const flame = new THREE.Sprite(flameMaterial);
  flame.scale.set(0.16, 0.24, 1);
  lantern.add(flame);
  const haloMaterial = keep(new THREE.SpriteMaterial({ map: glowMap, color: flameColor, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.3 }));
  const halo = new THREE.Sprite(haloMaterial);
  halo.scale.set(0.7, 0.7, 1);
  lantern.add(halo);

  let roll = 0;
  let swingAngle = 0;
  let swingSpeed = 0;
  let blink = 3;
  const baseGlow = new THREE.Color(palette.bodyGlow);
  const hurtGlow = new THREE.Color(0xff3020);

  return {
    group,
    lantern,
    flameColor,
    update(dt, pose) {
      const t = pose.time;
      roll += pose.speed * dt * 16;
      ball.rotation.x = roll;
      const lean = pose.dashing ? 0.42 : pose.speed * 0.2;
      tilt.rotation.x += (lean - tilt.rotation.x) * Math.min(1, dt * 9);
      upper.position.y = Math.sin(t * 2.1) * 0.012 + Math.abs(Math.sin(t * 9)) * 0.022 * pose.speed;
      head.rotation.y = Math.sin(t * 0.7) * 0.25 * (1 - pose.speed);
      head.rotation.x = pose.channeling ? -0.3 : Math.sin(t * 1.3) * 0.04;
      armL.rotation.x = Math.sin(t * 9) * 0.5 * pose.speed + (pose.dashing ? 0.9 : 0);
      const raise = pose.channeling ? -0.5 : 0;
      armR.rotation.x += (raise + Math.sin(t * 2.1) * 0.03 - armR.rotation.x) * Math.min(1, dt * 6);
      // The lantern is a damped pendulum pushed by every start, stop and dash.
      swingSpeed += (-swingAngle * 30 - swingSpeed * 2.4 - pose.surge * 9) * dt;
      swingAngle = Math.max(-1.1, Math.min(1.1, swingAngle + swingSpeed * dt));
      swing.rotation.x = swingAngle - armR.rotation.x - tilt.rotation.x;
      swing.rotation.z = Math.sin(t * 1.7) * 0.05;
      blink -= dt;
      if (blink < -0.12) blink = 2 + Math.random() * 4;
      lens.scale.y = blink < 0 ? 0.15 : 1;
      const flicker = 0.9 + Math.sin(t * 17) * 0.06 + Math.sin(t * 31.7) * 0.05;
      flame.scale.set(0.16 * flicker, 0.24 * (2 - flicker), 1);
      halo.scale.setScalar(0.7 * flicker);
      glass.emissiveIntensity = 1.7 * flicker;
      body.emissive.copy(baseGlow).lerp(hurtGlow, Math.min(1, pose.hurt));
      body.emissiveIntensity = 0.5 + pose.hurt * 2;
    },
    dispose() {
      for (const thing of made) thing.dispose();
    },
  };
}

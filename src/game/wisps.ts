// What hunts the lamplighter. Shades drift straight at the light. Stalkers
// circle outside pulse range, flare, and lunge. The Hollow is the large one
// that guards the gate at the end.
import * as THREE from 'three';
import type { Particles } from './particles';

export type WispKind = 'shade' | 'stalker';
type WispState = 'guard' | 'chase' | 'recoil' | 'approach' | 'orbit' | 'windup' | 'lunge' | 'recover';

export interface WispEvents {
  /** Try to hurt the player. Returns false if the player could not be hurt just now. */
  hurt(amount: number, fromX: number, fromZ: number): boolean;
  sound(name: 'hiss' | 'die' | 'bite' | 'slam' | 'rumble' | 'wound'): void;
  shake(amount: number): void;
  /** The Hollow calls for help. */
  summon(x: number, z: number): void;
  hollowFell(x: number, z: number): void;
}

interface Wisp {
  active: boolean;
  kind: WispKind;
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  eyes: THREE.Mesh[];
  x: number; z: number;
  vx: number; vz: number;
  state: WispState;
  timer: number;
  fade: number;
  dying: boolean;
  phase: number;
  turn: number;
  aimX: number; aimZ: number;
  hissed: boolean;
  /** The brazier a guard circles until the player comes near. */
  homeX: number; homeZ: number;
}

const BODY_VERTEX = `
uniform float uTime;
uniform float uPhase;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float loose = clamp(0.4 - position.y, 0.0, 1.6);
  vec3 p = position;
  p.x += sin(position.y * 5.0 + uTime * 3.1 + uPhase) * 0.1 * loose;
  p.z += cos(position.y * 4.0 + uTime * 2.6 + uPhase * 1.7) * 0.1 * loose;
  p += normal * sin(position.y * 9.0 - uTime * 4.0 + uPhase) * 0.025;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const BODY_FRAGMENT = `
uniform float uFade;
uniform float uFlare;
uniform vec3 uRim;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float facing = abs(dot(normalize(vNormal), normalize(vView)));
  float rim = pow(1.0 - facing, 3.0);
  vec3 col = mix(vec3(0.004, 0.002, 0.012), uRim * 1.25, rim);
  col += vec3(2.4, 0.5, 0.3) * uFlare * (0.2 + rim);
  gl_FragColor = vec4(col, uFade * 0.94);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SHADE_SPEED = 3.1;
const WAKE = 10.5;
const STALKER_SPEED = 5.6;
const ORBIT = 8.4;

export class Wisps {
  readonly hollow = { active: false, hp: 0, maxHp: 0, x: 0, z: 0, fade: 0, dying: false, state: 'drift' as 'drift' | 'windup' | 'rest' | 'stagger', timer: 0, slamIn: 5, summonIn: 6, vx: 0, vz: 0 };
  private pool: Wisp[] = [];
  private time = { value: 0 };
  private hollowGroup = new THREE.Group();
  private hollowMaterial: THREE.ShaderMaterial;
  private ring: THREE.Mesh;
  private ringMaterial: THREE.MeshBasicMaterial;
  private woke = false;
  static readonly SLAM_RADIUS = 7.5;

  constructor(private scene: THREE.Scene, private particles: Particles, private light: THREE.PointLight, size: number) {
    const profile = [[0, 0.56], [0.2, 0.52], [0.38, 0.38], [0.47, 0.14], [0.46, -0.1], [0.36, -0.42], [0.22, -0.74], [0.1, -1.0], [0, -1.25]].map(([r, y]) => new THREE.Vector2(r, y));
    const body = new THREE.LatheGeometry(profile, 18);
    const eye = new THREE.SphereGeometry(0.05, 10, 8);
    const material = (rim: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      vertexShader: BODY_VERTEX,
      fragmentShader: BODY_FRAGMENT,
      uniforms: { uTime: this.time, uPhase: { value: Math.random() * 6 }, uFade: { value: 0 }, uFlare: { value: 0 }, uRim: { value: new THREE.Color(rim) } },
      transparent: true,
      depthWrite: false,
    });
    for (let i = 0; i < size; i += 1) {
      const group = new THREE.Group();
      const mat = material(0x9a6bff);
      const mesh = new THREE.Mesh(body, mat);
      mesh.renderOrder = 2;
      group.add(mesh);
      const eyes: THREE.Mesh[] = [];
      for (const side of [-1, 1]) {
        const eyeMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
        const e = new THREE.Mesh(eye, eyeMaterial);
        e.position.set(side * 0.16, 0.2, 0.4);
        e.renderOrder = 4;
        group.add(e);
        eyes.push(e);
      }
      group.visible = false;
      scene.add(group);
      this.pool.push({ active: false, kind: 'shade', group, material: mat, eyes, x: 0, z: 0, vx: 0, vz: 0, state: 'chase', timer: 0, fade: 0, dying: false, phase: 0, turn: 1, aimX: 0, aimZ: 1, hissed: false, homeX: 0, homeZ: 0 });
    }
    // The Hollow: the same shape, far larger, with a crown of eyes.
    this.hollowMaterial = material(0xc9a2ff);
    const big = new THREE.Mesh(body, this.hollowMaterial);
    big.scale.setScalar(3.6);
    big.renderOrder = 2;
    this.hollowGroup.add(big);
    for (let i = 0; i < 7; i += 1) {
      const a = (i - 3) * 0.3;
      const eyeMaterial = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
      eyeMaterial.color.setRGB(2.6, 2.0, 3.6);
      const e = new THREE.Mesh(eye, eyeMaterial);
      e.scale.setScalar(i === 3 ? 3.4 : 2.0);
      e.position.set(Math.sin(a) * 1.62, 0.9 - Math.abs(i - 3) * 0.16, Math.cos(a) * 1.62);
      e.renderOrder = 4;
      this.hollowGroup.add(e);
    }
    this.hollowGroup.visible = false;
    scene.add(this.hollowGroup);
    this.ringMaterial = new THREE.MeshBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), this.ringMaterial);
    this.ring.position.y = 0.08;
    this.ring.visible = false;
    scene.add(this.ring);
  }

  /** How many are hunting, not counting the ones still circling a brazier. */
  get alive(): number {
    let n = 0;
    for (const w of this.pool) if (w.active && !w.dying && w.state !== 'guard') n += 1;
    return n;
  }

  /** Shades that circle a cold brazier until the player comes close. */
  guard(x: number, z: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const w = this.spawn('shade', x + Math.cos(a) * 2.8, z + Math.sin(a) * 2.8);
      if (!w) return;
      w.state = 'guard';
      w.homeX = x;
      w.homeZ = z;
      w.fade = 1;
    }
  }

  spawn(kind: WispKind, x: number, z: number): Wisp | null {
    const w = this.pool.find((candidate) => !candidate.active);
    if (!w) return null;
    w.active = true;
    w.kind = kind;
    w.x = x; w.z = z; w.vx = 0; w.vz = 0;
    w.state = kind === 'shade' ? 'chase' : 'approach';
    w.timer = 0;
    w.fade = 0;
    w.dying = false;
    w.hissed = false;
    w.phase = Math.random() * Math.PI * 2;
    w.turn = Math.random() < 0.5 ? -1 : 1;
    w.material.uniforms.uPhase.value = w.phase;
    w.material.uniforms.uFlare.value = 0;
    (w.material.uniforms.uRim.value as THREE.Color).set(kind === 'shade' ? 0x8f6bff : 0xff5a8a);
    const [r, g, b] = kind === 'shade' ? [2.0, 1.8, 3.0] : [3.2, 1.3, 0.7];
    for (const e of w.eyes) (e.material as THREE.MeshBasicMaterial).color.setRGB(r, g, b);
    w.group.scale.set(kind === 'shade' ? 1 : 0.78, kind === 'shade' ? 1 : 1.15, kind === 'shade' ? 1 : 0.78);
    w.group.visible = true;
    return w;
  }

  private kill(w: Wisp, quiet = false): void {
    if (!w.active || w.dying) return;
    w.dying = true;
    w.timer = 0;
    const violet = w.kind === 'shade';
    if (!quiet) this.particles.burst(w.x, 1.2, w.z, 26, 5, 0.8, 0.26, violet ? 0.6 : 1.3, violet ? 0.4 : 0.35, violet ? 1.5 : 0.5, 1.5);
  }

  /** A light pulse at a point. Returns how many of each kind it ended. */
  pulse(x: number, z: number, radius: number, events: WispEvents): { shades: number; stalkers: number; hollow: boolean } {
    const result = { shades: 0, stalkers: 0, hollow: false };
    for (const w of this.pool) {
      if (!w.active || w.dying || w.fade < 0.3) continue;
      if (Math.hypot(w.x - x, w.z - z) > radius + 0.4) continue;
      if (w.kind === 'shade') result.shades += 1; else result.stalkers += 1;
      this.kill(w);
    }
    if (result.shades + result.stalkers > 0) events.sound('die');
    const h = this.hollow;
    if (h.active && !h.dying && h.fade > 0.5 && Math.hypot(h.x - x, h.z - z) < radius + 1.8) {
      result.hollow = true;
      h.hp -= 1;
      h.state = 'stagger';
      h.timer = 1.3;
      const d = Math.hypot(h.x - x, h.z - z) || 1;
      h.vx = ((h.x - x) / d) * 7;
      h.vz = ((h.z - z) / d) * 7;
      this.ring.visible = false;
      this.particles.burst(h.x, 2.6, h.z, 70, 9, 1.1, 0.4, 1.0, 0.6, 1.9, 1);
      events.sound('wound');
      if (h.hp <= 0) {
        h.dying = true;
        h.timer = 0;
        for (const w of this.pool) this.kill(w);
        events.hollowFell(h.x, h.z);
      }
    }
    return result;
  }

  clearNear(x: number, z: number, radius: number): void {
    for (const w of this.pool) if (w.active && Math.hypot(w.x - x, w.z - z) < radius) this.kill(w);
    const h = this.hollow;
    if (h.active && !h.dying && Math.hypot(h.x - x, h.z - z) < radius) {
      const d = Math.hypot(h.x - x, h.z - z) || 1;
      h.x = x + ((h.x - x) / d) * radius;
      h.z = z + ((h.z - z) / d) * radius;
      h.state = 'rest';
      h.timer = 2.5;
      this.ring.visible = false;
    }
  }

  clearAll(): void {
    for (const w of this.pool) { w.active = false; w.group.visible = false; }
    this.hollow.active = false;
    this.hollowGroup.visible = false;
    this.ring.visible = false;
    this.light.intensity = 0;
  }

  summonHollow(x: number, z: number, hp: number): void {
    const h = this.hollow;
    h.active = true; h.dying = false;
    h.hp = hp; h.maxHp = hp;
    h.x = x; h.z = z; h.vx = 0; h.vz = 0;
    h.fade = 0;
    h.state = 'rest';
    h.timer = 2.5;
    h.slamIn = 6;
    h.summonIn = 7;
    this.hollowGroup.visible = true;
  }

  /** Menus: nothing hunts, but everything still hangs in the air and ripples. */
  hover(time: number): void {
    this.time.value = time;
    for (const w of this.pool) if (w.active) w.group.position.y = 1.35 + Math.sin(time * 2.1 + w.phase) * 0.14;
    if (this.hollow.active) this.hollowGroup.position.y = 4.3 + Math.sin(time * 1.3) * 0.25;
  }

  update(dt: number, time: number, px: number, pz: number, pace: number, damage: number, events: WispEvents): void {
    this.time.value = time;
    this.woke = false;
    for (const w of this.pool) {
      if (!w.active) continue;
      if (w.dying) {
        w.timer += dt;
        w.fade = Math.max(0, w.fade - dt * 3.2);
        w.group.scale.multiplyScalar(Math.max(0, 1 - dt * 2.5));
        if (w.fade <= 0) { w.active = false; w.group.visible = false; }
      } else {
        w.fade = Math.min(1, w.fade + dt * 0.9);
        const dx = px - w.x;
        const dz = pz - w.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        const nx = dx / dist;
        const nz = dz / dist;
        let tx = 0;
        let tz = 0;
        let flare = 0;
        if (w.state === 'guard') {
          const hx = w.x - w.homeX;
          const hz = w.z - w.homeZ;
          const hd = Math.hypot(hx, hz) || 0.001;
          const pull = (2.8 - hd) * 1.2;
          tx = (-hz / hd) * 1.5 + (hx / hd) * pull;
          tz = (hx / hd) * 1.5 + (hz / hd) * pull;
          if (Math.hypot(px - w.homeX, pz - w.homeZ) < WAKE) {
            w.state = 'chase';
            if (!this.woke) { this.woke = true; events.sound('hiss'); }
          }
        } else if (w.kind === 'shade') {
          if (w.state === 'recoil') {
            w.timer -= dt;
            tx = -nx * 3; tz = -nz * 3;
            if (w.timer <= 0) w.state = 'chase';
          } else {
            const weave = Math.sin(time * 1.4 + w.phase) * 0.55;
            tx = (nx - nz * weave) * SHADE_SPEED * pace;
            tz = (nz + nx * weave) * SHADE_SPEED * pace;
          }
          if (dist < 0.95 && w.fade > 0.6 && w.state !== 'recoil') {
            if (events.hurt(damage, w.x, w.z)) { events.sound('bite'); this.kill(w); } else { w.state = 'recoil'; w.timer = 0.7; }
          }
        } else if (w.state === 'approach') {
          tx = nx * STALKER_SPEED * pace; tz = nz * STALKER_SPEED * pace;
          if (dist < ORBIT + 1) { w.state = 'orbit'; w.timer = 2.2 + Math.random() * 1.8; }
        } else if (w.state === 'orbit') {
          const pull = (dist - ORBIT) * 0.9;
          tx = (-nz * w.turn + nx * pull) * STALKER_SPEED * 0.8 * pace;
          tz = (nx * w.turn + nz * pull) * STALKER_SPEED * 0.8 * pace;
          w.timer -= dt;
          if (w.timer <= 0 && w.fade > 0.9) { w.state = 'windup'; w.timer = 0.7; w.hissed = false; }
        } else if (w.state === 'windup') {
          w.timer -= dt;
          flare = 1 - w.timer / 0.7;
          if (!w.hissed) { w.hissed = true; events.sound('hiss'); }
          if (w.timer > 0.15) { w.aimX = nx; w.aimZ = nz; }
          if (w.timer <= 0) { w.state = 'lunge'; w.timer = Math.min(1.1, (dist + 4) / 15); }
        } else if (w.state === 'lunge') {
          w.timer -= dt;
          flare = 1;
          tx = w.aimX * 15; tz = w.aimZ * 15;
          w.vx = tx; w.vz = tz;
          if (Math.random() < dt * 40) this.particles.emit({ x: w.x, y: 1.1, z: w.z, vx: 0, vy: 0.4, vz: 0, life: 0.5, size: 0.4, r: 1.6, g: 0.4, b: 0.5 });
          if (dist < 1.05 && events.hurt(damage * 1.34, w.x, w.z)) events.sound('bite');
          if (w.timer <= 0) { w.state = 'recover'; w.timer = 1.5; }
        } else {
          w.timer -= dt;
          tx = -nx * 0.8; tz = -nz * 0.8;
          if (w.timer <= 0) { w.state = 'orbit'; w.timer = 2 + Math.random() * 2; w.turn = -w.turn; }
        }
        const ease = Math.min(1, dt * (w.state === 'lunge' ? 20 : 3));
        w.vx += (tx - w.vx) * ease;
        w.vz += (tz - w.vz) * ease;
        w.x += w.vx * dt;
        w.z += w.vz * dt;
        w.material.uniforms.uFlare.value = flare;
        w.group.rotation.y = w.state === 'guard' ? Math.atan2(w.vx, w.vz) : Math.atan2(dx, dz);
        if (Math.random() < dt * 5) {
          const violet = w.kind === 'shade';
          this.particles.emit({ x: w.x + (Math.random() - 0.5) * 0.5, y: 0.5 + Math.random() * 0.9, z: w.z + (Math.random() - 0.5) * 0.5, vx: 0, vy: -0.3, vz: 0, life: 1.1, size: 0.28, r: violet ? 0.5 : 1.0, g: 0.3, b: violet ? 1.2 : 0.5 });
        }
      }
      w.material.uniforms.uFade.value = w.fade;
      for (const e of w.eyes) (e.material as THREE.MeshBasicMaterial).opacity = w.fade;
      w.group.position.set(w.x, 1.35 + Math.sin(time * 2.1 + w.phase) * 0.14, w.z);
    }
    this.updateHollow(dt, time, px, pz, pace, damage, events);
  }

  private updateHollow(dt: number, time: number, px: number, pz: number, pace: number, damage: number, events: WispEvents): void {
    const h = this.hollow;
    if (!h.active) { this.light.intensity = 0; return; }
    const dx = px - h.x;
    const dz = pz - h.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    if (h.dying) {
      h.timer += dt;
      h.fade = Math.max(0, h.fade - dt * 0.7);
      if (Math.random() < dt * 30) this.particles.burst(h.x + (Math.random() - 0.5) * 3, 1 + Math.random() * 4, h.z + (Math.random() - 0.5) * 3, 6, 4, 1.2, 0.6, 1.3, 0.9, 2.2, 2);
      if (h.fade <= 0) { h.active = false; this.hollowGroup.visible = false; }
    } else {
      h.fade = Math.min(1, h.fade + dt * 0.5);
      let tx = 0;
      let tz = 0;
      if (h.state === 'stagger' || h.state === 'rest') {
        h.timer -= dt;
        if (h.timer <= 0) h.state = 'drift';
      } else if (h.state === 'drift') {
        tx = (dx / dist) * 2.5 * pace;
        tz = (dz / dist) * 2.5 * pace;
        h.slamIn -= dt;
        h.summonIn -= dt;
        if (h.summonIn <= 0) { h.summonIn = 9 / pace; events.summon(h.x, h.z); }
        if (h.slamIn <= 0 && dist < 11) {
          h.state = 'windup';
          h.timer = 1.4;
          events.sound('rumble');
          this.ring.visible = true;
        }
        if (dist < 2.5 && events.hurt(damage, h.x, h.z)) events.sound('bite');
      } else if (h.state === 'windup') {
        h.timer -= dt;
        const t = 1 - Math.max(0, h.timer) / 1.4;
        this.ring.position.set(h.x, 0.08, h.z);
        this.ring.scale.setScalar(0.5 + t * (Wisps.SLAM_RADIUS - 0.5));
        this.ringMaterial.opacity = 0.25 + t * 0.6;
        if (h.timer <= 0) {
          this.ring.visible = false;
          events.sound('slam');
          events.shake(0.5);
          for (let i = 0; i < 70; i += 1) {
            const a = (i / 70) * Math.PI * 2;
            this.particles.emit({ x: h.x + Math.cos(a) * 2, y: 0.3, z: h.z + Math.sin(a) * 2, vx: Math.cos(a) * 9, vy: 1.5, vz: Math.sin(a) * 9, life: 0.6, size: 0.6, r: 1.1, g: 0.6, b: 2, drag: 1.2 });
          }
          if (dist < Wisps.SLAM_RADIUS) events.hurt(damage * 1.34, h.x, h.z);
          h.state = 'rest';
          h.timer = 1.8;
          h.slamIn = 6.5 / pace;
        }
      }
      const ease = Math.min(1, dt * 2.5);
      h.vx += (tx - h.vx) * ease;
      h.vz += (tz - h.vz) * ease;
      h.x += h.vx * dt;
      h.z += h.vz * dt;
      if (Math.random() < dt * 14) this.particles.emit({ x: h.x + (Math.random() - 0.5) * 2.6, y: 0.4 + Math.random() * 3, z: h.z + (Math.random() - 0.5) * 2.6, vx: 0, vy: -0.5, vz: 0, life: 1.4, size: 0.45, r: 0.7, g: 0.4, b: 1.5 });
    }
    this.hollowMaterial.uniforms.uFade.value = h.fade;
    this.hollowMaterial.uniforms.uFlare.value = h.state === 'windup' ? 0.6 : h.state === 'stagger' ? 0.9 : 0;
    this.hollowGroup.position.set(h.x, 4.3 + Math.sin(time * 1.3) * 0.25, h.z);
    this.hollowGroup.rotation.y = Math.atan2(dx, dz);
    for (const child of this.hollowGroup.children) {
      const m = (child as THREE.Mesh).material as THREE.Material;
      if (m !== this.hollowMaterial) m.opacity = h.fade;
    }
    this.light.position.set(h.x, 3.2, h.z);
    this.light.intensity = h.fade * 70;
  }
}

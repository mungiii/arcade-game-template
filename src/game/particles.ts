// One pool of glowing points for everything small that moves: embers, sparks,
// wisp trails, pulse bursts and drifting motes. One draw call.
import * as THREE from 'three';

const VERTEX = `
attribute float aSize;
attribute vec4 aColor;
uniform float uScale;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float haze = exp(-0.00055 * mv.z * mv.z);
  vColor = vec4(aColor.rgb, aColor.a * haze);
  gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), uScale * 0.032);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = `
varying vec4 vColor;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vColor.rgb * a * a * vColor.a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Spark {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  size: number;
  r: number; g: number; b: number;
  /** Upward pull per second (negative falls). */
  lift?: number;
  /** Fraction of speed lost per second. */
  drag?: number;
}

export class Particles {
  readonly points: THREE.Points;
  private capacity: number;
  private count = 0;
  private data: Float32Array; // x y z vx vy vz life maxLife size r g b lift drag
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private geometry = new THREE.BufferGeometry();
  private material: THREE.ShaderMaterial;
  private static STRIDE = 14;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * Particles.STRIDE);
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 4);
    this.sizes = new Float32Array(capacity);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uScale: { value: 600 } },
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.geometry.setDrawRange(0, 0);
  }

  emit(s: Spark): void {
    if (this.count >= this.capacity) return;
    const o = this.count * Particles.STRIDE;
    const d = this.data;
    d[o] = s.x; d[o + 1] = s.y; d[o + 2] = s.z;
    d[o + 3] = s.vx; d[o + 4] = s.vy; d[o + 5] = s.vz;
    d[o + 6] = s.life; d[o + 7] = s.life;
    d[o + 8] = s.size;
    d[o + 9] = s.r; d[o + 10] = s.g; d[o + 11] = s.b;
    d[o + 12] = s.lift ?? 0;
    d[o + 13] = s.drag ?? 0;
    this.count += 1;
  }

  /** A round burst, for pulses, deaths and ignitions. */
  burst(x: number, y: number, z: number, amount: number, speed: number, life: number, size: number, r: number, g: number, b: number, lift = 0): void {
    for (let i = 0; i < amount; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 2 - 1;
      const flat = Math.sqrt(1 - up * up);
      const v = speed * (0.35 + Math.random() * 0.65);
      this.emit({
        x, y, z, vx: Math.cos(a) * flat * v, vy: up * v * 0.6 + speed * 0.2, vz: Math.sin(a) * flat * v,
        life: life * (0.5 + Math.random() * 0.5), size: size * (0.6 + Math.random() * 0.8), r, g, b, lift, drag: 1.6,
      });
    }
  }

  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  update(dt: number, viewHeight: number, fovDegrees: number): void {
    const d = this.data;
    const stride = Particles.STRIDE;
    let i = 0;
    while (i < this.count) {
      const o = i * stride;
      d[o + 6] -= dt;
      if (d[o + 6] <= 0) {
        // Fill the hole with the last live particle.
        this.count -= 1;
        const last = this.count * stride;
        if (last !== o) for (let k = 0; k < stride; k += 1) d[o + k] = d[last + k];
        continue;
      }
      const drag = Math.max(0, 1 - d[o + 13] * dt);
      d[o + 3] *= drag;
      d[o + 4] = d[o + 4] * drag + d[o + 12] * dt;
      d[o + 5] *= drag;
      d[o] += d[o + 3] * dt;
      d[o + 1] += d[o + 4] * dt;
      d[o + 2] += d[o + 5] * dt;
      const t = d[o + 6] / d[o + 7];
      const fade = Math.min(1, t * 2.5) * Math.min(1, (1 - t) * 8);
      this.positions[i * 3] = d[o];
      this.positions[i * 3 + 1] = d[o + 1];
      this.positions[i * 3 + 2] = d[o + 2];
      this.colors[i * 4] = d[o + 9];
      this.colors[i * 4 + 1] = d[o + 10];
      this.colors[i * 4 + 2] = d[o + 11];
      this.colors[i * 4 + 3] = fade;
      this.sizes[i] = d[o + 8] * (0.6 + 0.4 * t);
      i += 1;
    }
    this.geometry.setDrawRange(0, this.count);
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    this.material.uniforms.uScale.value = viewHeight / (2 * Math.tan((fovDegrees * Math.PI) / 360));
  }
}

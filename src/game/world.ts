// The walled garden: ground, ruins, trees, grass, the six braziers, the bell at
// the centre, the gate to the north, the sky, the mist and every light.
// All of it is built here from code; the layout is the same on every visit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Kit } from '../platform/kit/types';
import { barkTexture, flameTexture, glowTexture, grassTexture, makeRng, mistTexture, pavingTextures, stoneTexture } from './textures';

/** Half the width of the garden, wall to wall. */
export const HALF = 54;
export const START = { x: 0, z: 44 };
export const BRAZIER_SPOTS: Array<[number, number]> = [[-30, 30], [32, 26], [-40, -4], [38, -10], [-22, -36], [24, -38]];
const MOON = new THREE.Vector3(-0.38, 0.5, -0.78).normalize();

export interface Circle { x: number; z: number; r: number }
export interface Block { x0: number; x1: number; z0: number; z1: number }

export interface Brazier {
  x: number;
  z: number;
  lit: boolean;
  /** 0 cold, 1 burning. Follows `lit` over a second or so. */
  glow: number;
  light: THREE.PointLight;
  flames: THREE.Sprite[];
  halo: THREE.Sprite;
  coals: THREE.MeshStandardMaterial;
}

export interface World {
  braziers: Brazier[];
  lanternLight: THREE.PointLight;
  hollowLight: THREE.PointLight;
  /** 0 shut, 1 open. */
  gateOpen: number;
  setGate(open: boolean): void;
  /** Start the bell swinging. */
  toll(): void;
  /** Push a point out of everything solid. */
  resolve(position: THREE.Vector3, radius: number): void;
  /** 0 when every brazier is cold, 1 when all burn. */
  warmth: number;
  reset(): void;
  update(dt: number, time: number, focus: THREE.Vector3, camera: THREE.Camera): void;
}

const SKY_VERTEX = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = `
varying vec3 vDir;
uniform vec3 uMoon;
uniform vec3 uHorizon;
uniform float uTime;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, vec3(0.003, 0.007, 0.02), pow(h, 0.42));
  vec3 grid = d * 380.0;
  float s = hash(floor(grid));
  float star = step(0.9972, s) * smoothstep(0.5, 0.1, length(fract(grid) - 0.5)) * smoothstep(0.04, 0.3, d.y);
  col += vec3(0.75, 0.82, 1.0) * star * (0.7 + 0.5 * sin(uTime * (1.0 + s * 5.0) + s * 60.0)) * 1.6;
  float m = max(dot(d, uMoon), 0.0);
  float disc = smoothstep(0.99905, 0.99935, m);
  float seas = noise(d * 55.0) * 0.5 + noise(d * 130.0) * 0.3;
  col += vec3(1.0, 0.96, 0.86) * disc * (2.6 - seas * 1.6);
  col += vec3(0.35, 0.46, 0.75) * (pow(m, 90.0) * 0.55 + pow(m, 10.0) * 0.1);
  float c = noise(d * vec3(2.6, 9.0, 2.6) + vec3(uTime * 0.008, 0.0, 0.0)) * 0.62 + noise(d * vec3(6.0, 21.0, 6.0) - vec3(uTime * 0.012, 0.0, 0.0)) * 0.38;
  float cloud = smoothstep(0.5, 0.78, c) * smoothstep(0.02, 0.22, d.y);
  vec3 cloudColor = mix(vec3(0.015, 0.022, 0.04), vec3(0.3, 0.36, 0.5), pow(m, 5.0));
  col = mix(col, cloudColor, cloud * 0.7);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A box whose texture keeps the same scale on every face, whatever its size. */
function stoneBox(w: number, h: number, d: number, shift = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f += 1) {
    for (let v = 0; v < 4; v += 1) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] * 0.25 + shift + f * 0.17, uv.getY(i) * dims[f][1] * 0.25 + shift * 0.6);
    }
  }
  return g;
}

function stoneCylinder(top: number, bottom: number, h: number, sides: number): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(top, bottom, h, sides);
  const uv = g.attributes.uv;
  const around = Math.PI * (top + bottom) * 0.25;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * around, uv.getY(i) * h * 0.25);
  return g;
}

function archGeometry(span: number, rise: number, depth: number): THREE.BufferGeometry {
  const half = span / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(-half, rise);
  shape.lineTo(half, rise);
  shape.lineTo(half, 0);
  shape.lineTo(half - 0.55, 0);
  shape.absellipse(0, 0, half - 0.55, rise - 0.45, 0, Math.PI, false, 0);
  shape.lineTo(-half, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 0.25, uv.getY(i) * 0.25);
  return g;
}

function treeGeometry(seed: number): THREE.BufferGeometry {
  const rand = makeRng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const grow = (base: THREE.Matrix4, length: number, radius: number, depth: number) => {
    const piece = new THREE.CylinderGeometry(radius * 0.62, radius, length, depth > 1 ? 6 : 5);
    piece.translate(0, length / 2, 0);
    piece.applyMatrix4(base);
    parts.push(piece);
    if (depth === 0) return;
    const children = depth === 3 ? 3 : 2 + (rand() < 0.4 ? 1 : 0);
    for (let c = 0; c < children; c += 1) {
      const child = base.clone()
        .multiply(new THREE.Matrix4().makeTranslation(0, length * (0.62 + rand() * 0.36), 0))
        .multiply(new THREE.Matrix4().makeRotationY((c / children) * Math.PI * 2 + rand() * 1.2))
        .multiply(new THREE.Matrix4().makeRotationZ(0.45 + rand() * 0.55));
      grow(child, length * (0.6 + rand() * 0.16), radius * 0.6, depth - 1);
    }
  };
  grow(new THREE.Matrix4().makeRotationZ((rand() - 0.5) * 0.2), 2.6 + rand() * 1.2, 0.3 + rand() * 0.1, 3);
  return mergeGeometries(parts) as THREE.BufferGeometry;
}

/** 1 on the paved paths and plazas, 0 in the overgrown beds. */
export function paved(x: number, z: number): number {
  const band = (d: number, inner: number, outer: number) => 1 - Math.min(1, Math.max(0, (d - inner) / (outer - inner)));
  let p = band(Math.abs(x), 3.4, 5.4);
  if (Math.abs(x) < 46) p = Math.max(p, band(Math.abs(z), 2.6, 4.4));
  p = Math.max(p, band(Math.hypot(x, z), 13.5, 16));
  for (const [bx, bz] of BRAZIER_SPOTS) p = Math.max(p, band(Math.hypot(x - bx, z - bz), 3.6, 5.6));
  p = Math.max(p, band(Math.hypot(x - START.x, z - START.z), 5, 8));
  return p;
}

export function buildWorld(kit: Kit, scene: THREE.Scene): World {
  const rand = makeRng(20261);
  const detail = kit.quality === 'high' ? 1 : kit.quality === 'medium' ? 0.6 : 0.3;
  const circles: Circle[] = [];
  const blocks: Block[] = [];

  // ---- sky, fog, lights ----------------------------------------------------
  const coldFog = new THREE.Color(0x0e1829);
  const warmFog = new THREE.Color(0x211d26);
  const fog = new THREE.FogExp2(coldFog.getHex(), 0.019);
  scene.fog = fog;
  scene.background = coldFog.clone();
  const skyMaterial = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    uniforms: { uMoon: { value: MOON }, uHorizon: { value: new THREE.Color(0x0e1829) }, uTime: { value: 0 } },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), skyMaterial);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0x3f5a92, 0x0b0e14, 0.62);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x9db8ff, 1.35);
  moon.castShadow = true;
  const shadowSize = kit.quality === 'high' ? 2048 : 1024;
  moon.shadow.mapSize.set(shadowSize, shadowSize);
  moon.shadow.camera.left = -34;
  moon.shadow.camera.right = 34;
  moon.shadow.camera.top = 34;
  moon.shadow.camera.bottom = -34;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 160;
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.05;
  scene.add(moon, moon.target);

  const lanternLight = new THREE.PointLight(0xffa64d, 0, 30, 1.7);
  lanternLight.castShadow = kit.quality === 'high';
  lanternLight.shadow.mapSize.set(512, 512);
  lanternLight.shadow.camera.near = 0.25;
  lanternLight.shadow.camera.far = 30;
  lanternLight.shadow.bias = -0.004;
  lanternLight.shadow.normalBias = 0.04;
  scene.add(lanternLight);
  const hollowLight = new THREE.PointLight(0x9a5cff, 0, 26, 1.6);
  scene.add(hollowLight);

  // ---- materials -----------------------------------------------------------
  const stoneMap = stoneTexture(kit, 7);
  const stone = new THREE.MeshLambertMaterial({ map: stoneMap, bumpMap: stoneMap, bumpScale: 2.2 });
  const darkStone = new THREE.MeshLambertMaterial({ map: stoneMap, bumpMap: stoneMap, bumpScale: 2.2, color: 0x8b90a0 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.55, metalness: 0.85 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.4, metalness: 0.9, emissive: 0x2a1a08, emissiveIntensity: 0.6 });
  const slate = new THREE.MeshLambertMaterial({ color: 0x1c2230 });
  const bark = new THREE.MeshLambertMaterial({ map: barkTexture(kit, 3) });
  const paving = pavingTextures(kit, 41);
  const groundSize = HALF * 2 + 60;
  paving.map.repeat.set(groundSize / 8, groundSize / 8);
  paving.bump.repeat.copy(paving.map.repeat);
  const groundMaterial = new THREE.MeshStandardMaterial({ map: paving.map, bumpMap: paving.bump, bumpScale: 1.5, roughness: 0.66, metalness: 0.04, vertexColors: true });

  const tint = new THREE.Color();
  const place = (geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[], cast = true, shade = 0.3): THREE.InstancedMesh | null => {
    if (matrices.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      if (shade > 0) mesh.setColorAt(i, tint.setScalar(1 - rand() * shade));
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const at = (x: number, y: number, z: number, turn = 0, sx = 1, sy = 1, sz = 1, lean = 0): THREE.Matrix4 =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, turn, lean * 0.6)), new THREE.Vector3(sx, sy, sz));
  const solid = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---- ground --------------------------------------------------------------
  const groundGeometry = new THREE.PlaneGeometry(groundSize, groundSize, 120, 120);
  groundGeometry.rotateX(-Math.PI / 2);
  const gp = groundGeometry.attributes.position;
  const groundColors = new Float32Array(gp.count * 3);
  for (let i = 0; i < gp.count; i += 1) {
    const p = paved(gp.getX(i), gp.getZ(i));
    const vary = 0.82 + rand() * 0.3;
    groundColors[i * 3] = (0.26 + p * 0.74) * vary;
    groundColors[i * 3 + 1] = (0.36 + p * 0.64) * vary;
    groundColors[i * 3 + 2] = (0.25 + p * 0.75) * vary;
  }
  groundGeometry.setAttribute('color', new THREE.BufferAttribute(groundColors, 3));
  const ground = new THREE.Mesh(groundGeometry, groundMaterial);
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- the outer wall ------------------------------------------------------
  const wallHeights = [3.6, 4.6, 5.6, 6.8];
  const wallSets: THREE.Matrix4[][] = wallHeights.map(() => []);
  for (let side = 0; side < 4; side += 1) {
    for (let i = -18; i < 18; i += 1) {
      const along = i * 3 + 1.5;
      if (side === 0 && Math.abs(along) < 10) continue; // the gate stands here
      const which = Math.floor(rand() * wallHeights.length);
      const h = wallHeights[which];
      const out = HALF + 0.8 + (rand() - 0.5) * 0.3;
      const x = side === 0 ? along : side === 1 ? along : side === 2 ? -out : out;
      const z = side === 0 ? -out : side === 1 ? out : along;
      wallSets[which].push(at(x, h / 2 - 0.1, z, (side < 2 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.05));
    }
  }
  wallHeights.forEach((h, i) => place(stoneBox(3.06, h, 1.7, i * 0.31), darkStone, wallSets[i]));
  // Fallen blocks at the foot of the wall.
  const fallen: THREE.Matrix4[] = [];
  for (let i = 0; i < 46; i += 1) {
    const side = Math.floor(rand() * 4);
    const along = (rand() * 2 - 1) * (HALF - 3);
    const inset = HALF - 1.6 - rand() * 2.4;
    if (side === 0 && Math.abs(along) < 8) continue;
    const x = side < 2 ? along : side === 2 ? -inset : inset;
    const z = side === 0 ? -inset : side === 1 ? inset : along;
    fallen.push(at(x, 0.25 + rand() * 0.2, z, rand() * Math.PI, 1, 1, 1, (rand() - 0.5) * 0.5));
  }
  place(stoneBox(1.5, 0.8, 1.0, 0.4), darkStone, fallen);

  // ---- ruined inner walls --------------------------------------------------
  const runs: Array<{ x: number; z: number; length: number; northSouth: boolean }> = [
    { x: -46, z: 14, length: 26, northSouth: false }, { x: 20, z: 12, length: 26, northSouth: false },
    { x: -13, z: -34, length: 18, northSouth: true }, { x: 14, z: -36, length: 20, northSouth: true },
    { x: -50, z: -20, length: 18, northSouth: false }, { x: 30, z: -24, length: 20, northSouth: false },
    { x: -18, z: 22, length: 16, northSouth: true }, { x: 20, z: 24, length: 18, northSouth: true },
    { x: -34, z: -46, length: 16, northSouth: false }, { x: 36, z: 36, length: 12, northSouth: true },
  ];
  const runHeights = [1.2, 2.5, 3.5];
  const runSets: THREE.Matrix4[][] = runHeights.map(() => []);
  for (const run of runs) {
    for (let step = 0; step < run.length / 2; step += 1) {
      if (rand() < 0.2) continue;
      const which = rand() < 0.25 ? 0 : rand() < 0.55 ? 1 : 2;
      const h = runHeights[which];
      const x = run.northSouth ? run.x : run.x + step * 2 + 1;
      const z = run.northSouth ? run.z + step * 2 + 1 : run.z;
      if (paved(x, z) > 0.5) continue;
      runSets[which].push(at(x, h / 2 - 0.05, z, (run.northSouth ? Math.PI / 2 : 0) + (rand() - 0.5) * 0.06));
      const lx = run.northSouth ? 0.6 : 1;
      const lz = run.northSouth ? 1 : 0.6;
      blocks.push({ x0: x - lx, x1: x + lx, z0: z - lz, z1: z + lz });
    }
  }
  runHeights.forEach((h, i) => place(stoneBox(2.04, h, 1.15, 0.2 + i * 0.27), stone, runSets[i]));

  // ---- pillars and arches --------------------------------------------------
  const pillar = (shaft: number, capital: boolean): THREE.BufferGeometry => {
    const parts: THREE.BufferGeometry[] = [stoneBox(1.5, 0.4, 1.5).translate(0, 0.2, 0), stoneCylinder(0.5, 0.56, shaft, 14).translate(0, 0.4 + shaft / 2, 0)];
    if (capital) parts.push(stoneBox(1.4, 0.36, 1.4, 0.5).translate(0, 0.4 + shaft + 0.18, 0));
    return mergeGeometries(parts) as THREE.BufferGeometry;
  };
  const pillarSets: THREE.Matrix4[][] = [[], [], []];
  const fullAt: Array<{ x: number; z: number }> = [];
  const addPillar = (x: number, z: number, kind: number) => {
    pillarSets[kind].push(at(x, 0, z, rand() * 0.2));
    circles.push({ x, z, r: 0.85 });
    if (kind === 2) fullAt.push({ x, z });
  };
  const ring: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const kind = rand() < 0.68 ? 2 : rand() < 0.5 ? 1 : 0;
    ring.push(kind);
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    addPillar(Math.cos(a) * 12, Math.sin(a) * 12, kind);
  }
  const ringArches: THREE.Matrix4[] = [];
  for (let i = 0; i < 12; i += 1) {
    const next = (i + 1) % 12;
    if (ring[i] !== 2 || ring[next] !== 2 || next % 3 === 0) continue;
    const a = ((i + 1) / 12) * Math.PI * 2;
    const r = 12 * Math.cos(Math.PI / 12);
    ringArches.push(at(Math.cos(a) * r, 6.0, Math.sin(a) * r, -a + Math.PI / 2));
  }
  place(archGeometry(7.5, 1.9, 1.1), stone, ringArches);
  const pathArches: THREE.Matrix4[] = [];
  for (const z of [36, 28, 20, -20, -28, -36, -44]) {
    const left = rand() < 0.75 ? 2 : 1;
    const right = rand() < 0.75 ? 2 : 1;
    addPillar(-5.6, z, left);
    addPillar(5.6, z, right);
    if (left === 2 && right === 2 && rand() < 0.8) pathArches.push(at(0, 6.0, z, 0));
  }
  place(archGeometry(12.6, 2.2, 1.1), stone, pathArches);
  for (let i = 0; i < 14; i += 1) {
    const x = (rand() * 2 - 1) * (HALF - 6);
    const z = (rand() * 2 - 1) * (HALF - 6);
    if (paved(x, z) > 0.1 || Math.hypot(x, z) < 18) continue;
    addPillar(x, z, Math.floor(rand() * 3));
  }
  place(pillar(0.9, false), stone, pillarSets[0]);
  place(pillar(2.9, false), stone, pillarSets[1]);
  place(pillar(5.24, true), stone, pillarSets[2]);

  // ---- dead trees, rocks, grass, the dark line of cypresses outside -------
  const clear = (x: number, z: number, room: number): boolean => {
    if (paved(x, z) > 0.15) return false;
    for (const c of circles) if (Math.hypot(x - c.x, z - c.z) < c.r + room) return false;
    for (const b of blocks) if (x > b.x0 - room && x < b.x1 + room && z > b.z0 - room && z < b.z1 + room) return false;
    return true;
  };
  const treeSets: THREE.Matrix4[][] = [[], [], []];
  for (let i = 0; i < 60 && treeSets[0].length + treeSets[1].length + treeSets[2].length < 30; i += 1) {
    const x = (rand() * 2 - 1) * (HALF - 4);
    const z = (rand() * 2 - 1) * (HALF - 4);
    if (!clear(x, z, 2.2)) continue;
    const s = 0.85 + rand() * 0.6;
    treeSets[i % 3].push(at(x, -0.05, z, rand() * Math.PI * 2, s, s, s));
    circles.push({ x, z, r: 0.45 * s });
  }
  treeSets.forEach((set, i) => place(treeGeometry(100 + i * 7), bark, set, true, 0.25));

  const rocks: THREE.Matrix4[] = [];
  for (let i = 0; i < 170 * detail + 40; i += 1) {
    const x = (rand() * 2 - 1) * (HALF - 2);
    const z = (rand() * 2 - 1) * (HALF - 2);
    if (paved(x, z) > 0.6) continue;
    const s = 0.4 + rand() * 0.9;
    rocks.push(at(x, 0.05 * s, z, rand() * 6, s * (0.7 + rand() * 0.8), s * 0.6, s * (0.7 + rand() * 0.6), rand()));
  }
  place(new THREE.DodecahedronGeometry(0.4, 0), stone, rocks, true, 0.4);

  const windTime = { value: 0 };
  const blade = new THREE.PlaneGeometry(0.95, 0.62);
  blade.translate(0, 0.31, 0);
  // Six blades: three planes, each with a twin facing the other way, so no side is ever unlit.
  const tuft = mergeGeometries([0, 1, 2, 3, 4, 5].map((k) => blade.clone().rotateY((k * Math.PI) / 3))) as THREE.BufferGeometry;
  const tuftNormals = tuft.attributes.normal;
  for (let i = 0; i < tuftNormals.count; i += 1) tuftNormals.setXYZ(i, 0, 1, 0);
  const grassMaterial = new THREE.MeshLambertMaterial({ map: grassTexture(kit, 9), alphaTest: 0.4 });
  grassMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windTime;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  float sway = sin(uTime * 1.7 + instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.23) * 0.16 * position.y;\n  transformed.x += sway;\n  transformed.z += sway * 0.5;',
    );
  };
  const tufts: THREE.Matrix4[] = [];
  const wanted = Math.floor(5200 * detail);
  for (let i = 0; i < wanted * 3 && tufts.length < wanted; i += 1) {
    const x = (rand() * 2 - 1) * (HALF - 1);
    const z = (rand() * 2 - 1) * (HALF - 1);
    const p = paved(x, z);
    if (p > 0.75 || (p > 0.2 && rand() < 0.7)) continue;
    const s = 0.55 + rand() * 0.95;
    tufts.push(at(x, 0, z, rand() * Math.PI, s, s * (0.7 + rand() * 0.7), s));
  }
  const grass = place(tuft, grassMaterial, tufts, false, 0.45);
  if (grass) grass.receiveShadow = true;

  const cypress: THREE.Matrix4[] = [];
  for (let i = 0; i < 130; i += 1) {
    const side = i % 4;
    const along = (rand() * 2 - 1) * (HALF + 14);
    const out = HALF + 5 + rand() * 16;
    if (side === 0 && Math.abs(along) < 9) continue; // keep the road beyond the gate clear
    const s = 0.7 + rand() * 0.9;
    cypress.push(at(side < 2 ? along : side === 2 ? -out : out, 7 * s - 0.5, side === 0 ? -out : side === 1 ? out : along, rand() * 6, s, s, s));
  }
  place(new THREE.ConeGeometry(2.6, 14, 7), new THREE.MeshLambertMaterial({ color: 0x070b0d }), cypress, false, 0);

  // ---- the six braziers ----------------------------------------------------
  const flameMap = flameTexture(kit);
  const glowMap = glowTexture(kit);
  const pedestal = mergeGeometries([
    stoneCylinder(1.05, 1.2, 0.36, 8).translate(0, 0.18, 0),
    stoneCylinder(0.8, 0.9, 0.2, 8).translate(0, 0.46, 0),
    stoneCylinder(0.38, 0.46, 0.8, 10).translate(0, 0.96, 0),
  ]) as THREE.BufferGeometry;
  const bowlProfile = [[0.2, 0], [0.5, 0.06], [0.74, 0.24], [0.82, 0.44], [0.76, 0.44], [0.66, 0.28], [0.4, 0.14], [0, 0.12]].map(([r, y]) => new THREE.Vector2(r, y));
  const bowl = new THREE.LatheGeometry(bowlProfile, 20);
  const coalGeometry = new THREE.CircleGeometry(0.68, 16);
  coalGeometry.rotateX(-Math.PI / 2);
  const braziers: Brazier[] = BRAZIER_SPOTS.map(([x, z], index) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = index * 0.7;
    scene.add(group);
    solid(pedestal, stone, 0, 0, 0, group);
    solid(bowl, iron, 0, 1.36, 0, group);
    const coals = new THREE.MeshStandardMaterial({ color: 0x0c0a09, emissive: 0xff5a1e, emissiveIntensity: 0.2, roughness: 1 });
    const bed = new THREE.Mesh(coalGeometry, coals);
    bed.position.y = 1.7;
    group.add(bed);
    // The fire: one tongue at the base and a column of soft blobs that rise, shrink and redden.
    const flames: THREE.Sprite[] = [];
    for (let f = 0; f < 8; f += 1) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: f === 0 ? flameMap : glowMap, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      sprite.position.set(0, 2.0, 0);
      if (f === 0) sprite.center.set(0.5, 0.18);
      group.add(sprite);
      flames.push(sprite);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: 0xff8a3a, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    halo.position.set(0, 2.3, 0);
    halo.scale.set(7, 7, 1);
    group.add(halo);
    const light = new THREE.PointLight(0xff8f3c, 0, 46, 1.6);
    light.position.set(x, 3.0, z);
    scene.add(light);
    circles.push({ x, z, r: 1.2 });
    return { x, z, lit: false, glow: 0, light, flames, halo, coals };
  });

  // ---- the bell at the centre ---------------------------------------------
  solid(stoneCylinder(2.0, 2.2, 0.5, 8), stone, 0, 0.25, 0);
  for (const [px, pz] of [[-1.35, -1.35], [1.35, -1.35], [-1.35, 1.35], [1.35, 1.35]]) solid(stoneBox(0.45, 4.6, 0.45, px * 0.2), stone, px, 2.8, pz);
  solid(stoneBox(3.5, 0.4, 0.5), stone, 0, 5.2, -1.35);
  solid(stoneBox(3.5, 0.4, 0.5, 0.3), stone, 0, 5.2, 1.35);
  solid(stoneBox(0.4, 0.4, 3.2, 0.6), slate, 0, 5.3, 0);
  const roof = solid(new THREE.ConeGeometry(3.0, 1.9, 4), slate, 0, 6.35, 0);
  roof.rotation.y = Math.PI / 4;
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, 5.1, 0);
  scene.add(bellPivot);
  const bellProfile = [[0.03, 0], [0.26, -0.06], [0.4, -0.28], [0.47, -0.7], [0.6, -1.02], [0.78, -1.16], [0.7, -1.16], [0.5, -0.98]].map(([r, y]) => new THREE.Vector2(r, y));
  const bellMesh = solid(new THREE.LatheGeometry(bellProfile, 24), bronze, 0, 0, 0, bellPivot);
  (bellMesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  solid(new THREE.SphereGeometry(0.13, 10, 8), iron, 0, -1.12, 0, bellPivot);
  circles.push({ x: 0, z: 0, r: 2.25 });

  // ---- the gate ------------------------------------------------------------
  const gz = -HALF - 0.8;
  for (const side of [-1, 1]) {
    solid(stoneBox(5, 11, 4.4, side * 0.3 + 0.5), darkStone, side * 7, 5.4, gz);
    for (let c = 0; c < 3; c += 1) solid(stoneBox(1.1, 1.1, 4.4, c * 0.2), darkStone, side * 7 + (c - 1) * 1.9, 11.4, gz);
    solid(stoneBox(3, 5.6, 1.7), darkStone, side * 10.3, 2.7, gz);
    blocks.push({ x0: side * 7 - 2.6, x1: side * 7 + 2.6, z0: gz - 2.4, z1: gz + 2.4 });
  }
  const gateArch = solid(archGeometry(9.2, 3.2, 3.0), darkStone, 0, 6.4, gz);
  gateArch.castShadow = true;
  solid(stoneBox(9.2, 2.8, 3.0, 0.7), darkStone, 0, 10.9, gz);
  const portcullis = new THREE.Group();
  portcullis.position.set(0, 0, gz);
  scene.add(portcullis);
  const bars: THREE.BufferGeometry[] = [];
  for (let i = -4; i <= 4; i += 1) bars.push(new THREE.CylinderGeometry(0.09, 0.09, 6.6, 6).translate(i * 0.95, 3.3, 0));
  for (let i = 0; i < 4; i += 1) bars.push(new THREE.CylinderGeometry(0.07, 0.07, 8.4, 6).rotateZ(Math.PI / 2).translate(0, 0.9 + i * 1.7, 0));
  for (let i = -4; i <= 4; i += 1) bars.push(new THREE.ConeGeometry(0.14, 0.4, 6).rotateX(Math.PI).translate(i * 0.95, -0.1, 0));
  solid(mergeGeometries(bars) as THREE.BufferGeometry, iron, 0, 0.3, 0, portcullis);
  const beyond = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: 0xa9c8ff, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, fog: false }));
  beyond.position.set(0, 4, gz - 7);
  beyond.scale.set(22, 16, 1);
  scene.add(beyond);
  const gateLight = new THREE.PointLight(0xa9c8ff, 0, 40, 1.5);
  gateLight.position.set(0, 4, gz + 3);
  scene.add(gateLight);

  // ---- mist ----------------------------------------------------------------
  const mistMap = mistTexture(kit, 77);
  const mist: Array<{ sprite: THREE.Sprite; drift: number; base: number }> = [];
  for (let i = 0; i < Math.floor(34 * detail) + 6; i += 1) {
    const material = new THREE.SpriteMaterial({ map: mistMap, color: 0x8ea6d0, transparent: true, opacity: 0.05 + rand() * 0.06, depthWrite: false });
    const sprite = new THREE.Sprite(material);
    sprite.position.set((rand() * 2 - 1) * HALF, 1 + rand() * 1.6, (rand() * 2 - 1) * HALF);
    const w = 16 + rand() * 16;
    sprite.scale.set(w, w * 0.34, 1);
    sprite.renderOrder = 3;
    scene.add(sprite);
    mist.push({ sprite, drift: 0.25 + rand() * 0.5, base: material.opacity });
  }

  let gateTarget = 0;
  let bellSwing = 0;
  let bellPhase = 0;
  const horizon = skyMaterial.uniforms.uHorizon.value as THREE.Color;

  const world: World = {
    braziers,
    lanternLight,
    hollowLight,
    gateOpen: 0,
    warmth: 0,
    setGate(open) { gateTarget = open ? 1 : 0; },
    toll() { bellSwing = 1; bellPhase = 0; },
    resolve(position, radius) {
      for (let pass = 0; pass < 2; pass += 1) {
        for (const c of circles) {
          const dx = position.x - c.x;
          const dz = position.z - c.z;
          const reach = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < reach * reach && d2 > 0.000001) {
            const d = Math.sqrt(d2);
            position.x = c.x + (dx / d) * reach;
            position.z = c.z + (dz / d) * reach;
          }
        }
        for (const b of blocks) {
          const nx = Math.max(b.x0, Math.min(b.x1, position.x));
          const nz = Math.max(b.z0, Math.min(b.z1, position.z));
          const dx = position.x - nx;
          const dz = position.z - nz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= radius * radius) continue;
          if (d2 > 0.000001) {
            const d = Math.sqrt(d2);
            position.x = nx + (dx / d) * radius;
            position.z = nz + (dz / d) * radius;
          } else {
            // Inside the block: leave by the nearest face.
            const left = position.x - b.x0;
            const right = b.x1 - position.x;
            const back = position.z - b.z0;
            const front = b.z1 - position.z;
            const least = Math.min(left, right, back, front);
            if (least === left) position.x = b.x0 - radius;
            else if (least === right) position.x = b.x1 + radius;
            else if (least === back) position.z = b.z0 - radius;
            else position.z = b.z1 + radius;
          }
        }
      }
      const edge = HALF - 0.4 - radius;
      position.x = Math.max(-edge, Math.min(edge, position.x));
      position.z = Math.min(edge, position.z);
      // The gateway is the only way through the north wall, and only once it is open.
      const inGateway = Math.abs(position.x) < 3.6 && world.gateOpen > 0.9;
      if (!inGateway) position.z = Math.max(-edge, position.z);
      else if (position.z < -edge) position.x = Math.max(-3.4, Math.min(3.4, position.x));
    },
    reset() {
      for (const b of braziers) { b.lit = false; b.glow = 0; }
      gateTarget = 0;
      world.gateOpen = 0;
      bellSwing = 0;
      hollowLight.intensity = 0;
    },
    update(dt, time, focus, camera) {
      windTime.value = time;
      skyMaterial.uniforms.uTime.value = time;
      sky.position.copy(camera.position);
      moon.position.copy(focus).addScaledVector(MOON, 80);
      moon.target.position.copy(focus);

      let burning = 0;
      braziers.forEach((b, index) => {
        b.glow += ((b.lit ? 1 : 0) - b.glow) * Math.min(1, dt * (b.lit ? 2.2 : 1.2));
        burning += b.glow;
        const flick = 0.86 + Math.sin(time * 11 + index * 2.1) * 0.07 + Math.sin(time * 23.3 + index) * 0.05 + Math.sin(time * 5.1 + index * 4) * 0.04;
        b.light.intensity = b.glow * 150 * flick;
        b.coals.emissiveIntensity = 0.22 + Math.sin(time * 1.3 + index) * 0.06 + b.glow * 4;
        b.halo.material.opacity = b.glow * 0.16 * flick;
        b.flames.forEach((sprite, f) => {
          if (f === 0) {
            const wave = Math.sin(time * 9 + index * 1.7);
            sprite.scale.set(1.0 + wave * 0.1, 1.35 + wave * 0.25 + Math.sin(time * 17) * 0.12, 1);
            sprite.position.set(Math.sin(time * 4 + index) * 0.05, 1.72, 0);
            sprite.material.color.setRGB(2.6, 1.6, 0.5);
            sprite.material.opacity = b.glow * 0.5;
            return;
          }
          const cycle = time * (0.85 + f * 0.06) + f / 7 + index * 0.37;
          const p = cycle - Math.floor(cycle);
          const lane = Math.sin(Math.floor(cycle) * 7.3 + f * 12.9);
          const size = (1.25 - p * 0.95) * (0.5 + b.glow * 0.5);
          sprite.scale.set(size, size * 1.25, 1);
          sprite.position.set(lane * 0.26 * (1 - p * 0.4) + Math.sin(time * 5 + f) * 0.04, 1.8 + p * 1.55, Math.cos(Math.floor(cycle) * 3.1 + f) * 0.2);
          sprite.material.color.setRGB(2.3 - p * 0.6, 1.25 - p * 1.0, 0.32 - p * 0.28);
          sprite.material.opacity = b.glow * Math.min(1, p * 7) * (1 - p) * 0.95;
        });
      });
      world.warmth = burning / braziers.length;
      fog.color.copy(coldFog).lerp(warmFog, world.warmth);
      (scene.background as THREE.Color).copy(fog.color);
      horizon.copy(fog.color);
      fog.density = 0.019 - world.warmth * 0.003;
      hemi.intensity = 0.62 + world.warmth * 0.45;

      world.gateOpen += (gateTarget - world.gateOpen) * Math.min(1, dt * 0.9);
      if (Math.abs(gateTarget - world.gateOpen) < 0.02) world.gateOpen = gateTarget;
      portcullis.position.y = world.gateOpen * 5.6;
      beyond.material.opacity = world.gateOpen * 0.5;
      gateLight.intensity = world.gateOpen * 220;

      if (bellSwing > 0.001) {
        bellPhase += dt * 4.2;
        bellSwing *= Math.max(0, 1 - dt * 0.55);
        bellPivot.rotation.z = Math.sin(bellPhase) * 0.42 * bellSwing;
      }
      for (const m of mist) {
        m.sprite.position.x += m.drift * dt;
        if (m.sprite.position.x > HALF + 10) m.sprite.position.x = -HALF - 10;
        const near = Math.hypot(m.sprite.position.x - camera.position.x, m.sprite.position.z - camera.position.z);
        m.sprite.material.opacity = m.base * Math.min(1, Math.max(0, (near - 5) / 10));
      }
    },
  };
  return world;
}

// Every texture in the game is painted here, in code, when the game starts.
// Nothing is downloaded.
import * as THREE from 'three';
import type { Kit } from '../platform/kit/types';

/** Small repeatable random number generator, so the garden is the same every visit. */
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiling fractal noise, size x size values from 0 to 1. */
export function fbmField(size: number, basePeriod: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  const rand = makeRng(seed);
  let amp = 0.5;
  let total = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    const lattice = new Float32Array(period * period);
    for (let i = 0; i < lattice.length; i += 1) lattice[i] = rand();
    const cell = size / period;
    for (let y = 0; y < size; y += 1) {
      const fy = y / cell;
      const y0 = Math.floor(fy) % period;
      const y1 = (y0 + 1) % period;
      let ty = fy - Math.floor(fy);
      ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x += 1) {
        const fx = x / cell;
        const x0 = Math.floor(fx) % period;
        const x1 = (x0 + 1) % period;
        let tx = fx - Math.floor(fx);
        tx = tx * tx * (3 - 2 * tx);
        const a = lattice[y0 * period + x0];
        const b = lattice[y0 * period + x1];
        const c = lattice[y1 * period + x0];
        const d = lattice[y1 * period + x1];
        out[y * size + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
      }
    }
    total += amp;
    amp *= 0.5;
    period *= 2;
  }
  for (let i = 0; i < out.length; i += 1) out[i] /= total;
  return out;
}

function finish(canvas: HTMLCanvasElement, repeat: boolean, colour: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  return canvas.getContext('2d') as CanvasRenderingContext2D;
}

/** Weathered stone with moss and cracks, for walls, pillars and the gate. */
export function stoneTexture(kit: Kit, seed: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const image = ctx.createImageData(size, size);
  const body = fbmField(size, 4, 6, seed);
  const moss = fbmField(size, 3, 4, seed + 11);
  const grain = fbmField(size, 64, 2, seed + 23);
  for (let i = 0; i < size * size; i += 1) {
    const shade = 0.3 + body[i] * 1.15 + (grain[i] - 0.5) * 0.5;
    let r = 0.4 * shade;
    let g = 0.42 * shade;
    let b = 0.47 * shade;
    const m = Math.min(1, Math.max(0, (moss[i] - 0.54) * 7));
    r += (0.2 * shade - r) * m * 0.8;
    g += (0.33 * shade - g) * m * 0.8;
    b += (0.17 * shade - b) * m * 0.8;
    image.data[i * 4] = Math.min(255, r * 255);
    image.data[i * 4 + 1] = Math.min(255, g * 255);
    image.data[i * 4 + 2] = Math.min(255, b * 255);
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const rand = makeRng(seed + 5);
  ctx.lineCap = 'round';
  for (let c = 0; c < 14; c += 1) {
    let x = rand() * size;
    let y = rand() * size;
    let angle = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(12, 13, 16, ${0.35 + rand() * 0.4})`;
    ctx.lineWidth = 0.8 + rand() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 6 + Math.floor(rand() * 10);
    for (let s = 0; s < steps; s += 1) {
      angle += (rand() - 0.5) * 1.1;
      x += Math.cos(angle) * (8 + rand() * 14);
      y += Math.sin(angle) * (8 + rand() * 14);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return finish(canvas, true, true);
}

/** Flagstone paving. Returns the colour map and a matching height map. */
export function pavingTextures(kit: Kit, seed: number): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const cells = 8;
  const cell = size / cells;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const heightCanvas = kit.canvas2d(size, size);
  const hctx = context(heightCanvas);
  const rand = makeRng(seed);
  ctx.fillStyle = '#0d100b';
  ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#000';
  hctx.fillRect(0, 0, size, size);
  // A grid of corners, each nudged, so every stone is an uneven four-sided slab.
  const nudge: Array<[number, number]> = [];
  for (let i = 0; i < cells * cells; i += 1) nudge.push([(rand() - 0.5) * cell * 0.4, (rand() - 0.5) * cell * 0.4]);
  const corner = (i: number, j: number): [number, number] => {
    const n = nudge[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
    return [i * cell + n[0], j * cell + n[1]];
  };
  const mid = (p: [number, number], q: [number, number], t: number): [number, number] => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const slab = (points: Array<[number, number]>) => {
    const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
    const cy = points.reduce((sum, p) => sum + p[1], 0) / points.length;
    const tone = 74 + Math.floor(rand() * 58);
    const warm = Math.floor(rand() * 12) - 4;
    const level = 140 + Math.floor(rand() * 100);
    const shrink = 0.84 + rand() * 0.04;
    for (const c of [ctx, hctx]) {
      c.fillStyle = c === ctx ? `rgb(${tone + warm}, ${tone + Math.floor(warm / 2)}, ${tone + 5 - warm})` : `rgb(${level}, ${level}, ${level})`;
      c.strokeStyle = c.fillStyle;
      c.lineJoin = 'round';
      c.lineWidth = 9;
      // Drawn nine times over so slabs that cross an edge wrap to the other side.
      for (let oy = -size; oy <= size; oy += size) {
        for (let ox = -size; ox <= size; ox += size) {
          c.beginPath();
          points.forEach((p, k) => {
            const x = cx + (p[0] - cx) * shrink + ox;
            const y = cy + (p[1] - cy) * shrink + oy;
            if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
          });
          c.closePath();
          c.fill();
          c.stroke();
        }
      }
    }
  };
  for (let j = 0; j < cells; j += 1) {
    for (let i = 0; i < cells; i += 1) {
      const a = corner(i, j);
      const b = corner(i + 1, j);
      const c = corner(i + 1, j + 1);
      const d = corner(i, j + 1);
      const roll = rand();
      if (roll < 0.22) {
        const t = 0.35 + rand() * 0.3;
        slab([a, mid(a, b, t), mid(d, c, t), d]);
        slab([mid(a, b, t), b, c, mid(d, c, t)]);
      } else if (roll < 0.44) {
        const t = 0.35 + rand() * 0.3;
        slab([a, b, mid(b, c, t), mid(a, d, t)]);
        slab([mid(a, d, t), mid(b, c, t), c, d]);
      } else {
        slab([a, b, c, d]);
      }
    }
  }
  const image = ctx.getImageData(0, 0, size, size);
  const himage = hctx.getImageData(0, 0, size, size);
  const body = fbmField(size, 4, 7, seed + 3);
  const moss = fbmField(size, 5, 5, seed + 17);
  const pits = fbmField(size, 128, 2, seed + 29);
  for (let i = 0; i < size * size; i += 1) {
    const pit = 0.9 + pits[i] * 0.2;
    const shade = (0.45 + body[i] * 1.1) * pit;
    const gap = image.data[i * 4] < 40;
    const m = Math.min(1, Math.max(0, (moss[i] - (gap ? 0.28 : 0.55)) * 6));
    let r = image.data[i * 4] * shade;
    let g = image.data[i * 4 + 1] * shade;
    let b = image.data[i * 4 + 2] * shade;
    r += (40 * shade - r) * m * 0.85;
    g += (66 * shade - g) * m * 0.85;
    b += (36 * shade - b) * m * 0.85;
    image.data[i * 4] = Math.min(255, r);
    image.data[i * 4 + 1] = Math.min(255, g);
    image.data[i * 4 + 2] = Math.min(255, b);
    const h = Math.min(255, himage.data[i * 4] * (0.6 + body[i] * 0.7) * pit + m * 40);
    himage.data[i * 4] = h;
    himage.data[i * 4 + 1] = h;
    himage.data[i * 4 + 2] = h;
  }
  // Round the slab edges in the height map, or every joint reads as a drawn line.
  const heights = new Float32Array(size * size);
  for (let i = 0; i < size * size; i += 1) heights[i] = himage.data[i * 4];
  const mask = size - 1;
  for (let pass = 0; pass < 3; pass += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = y * size + x;
        heights[i] = (heights[i] * 2 + heights[y * size + ((x + 1) & mask)] + heights[y * size + ((x - 1) & mask)] + heights[((y + 1) & mask) * size + x] + heights[((y - 1) & mask) * size + x]) / 6;
      }
    }
  }
  for (let i = 0; i < size * size; i += 1) {
    himage.data[i * 4] = heights[i];
    himage.data[i * 4 + 1] = heights[i];
    himage.data[i * 4 + 2] = heights[i];
  }
  ctx.putImageData(image, 0, 0);
  hctx.putImageData(himage, 0, 0);
  return { map: finish(canvas, true, true), bump: finish(heightCanvas, true, false) };
}

/** Dead bark: dark vertical streaks. */
export function barkTexture(kit: Kit, seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const rand = makeRng(seed);
  ctx.fillStyle = '#2a2622';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i += 1) {
    const x = rand() * size;
    const tone = 20 + Math.floor(rand() * 50);
    ctx.strokeStyle = `rgba(${tone + 8}, ${tone + 4}, ${tone}, ${0.3 + rand() * 0.5})`;
    ctx.lineWidth = 1 + rand() * 3;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + (rand() - 0.5) * 30, size * 0.33, x + (rand() - 0.5) * 30, size * 0.66, x, size);
    ctx.stroke();
  }
  return finish(canvas, true, true);
}

/** A tuft of grass blades on a clear background. */
export function grassTexture(kit: Kit, seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const rand = makeRng(seed);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 34; i += 1) {
    const x = 24 + rand() * (size - 48);
    const lean = (rand() - 0.5) * 90;
    const height = size * (0.35 + rand() * 0.6);
    const width = 3 + rand() * 4.5;
    const tone = 0.55 + rand() * 0.45;
    ctx.fillStyle = `rgb(${Math.floor(118 * tone)}, ${Math.floor(150 * tone)}, ${Math.floor(104 * tone)})`;
    ctx.beginPath();
    ctx.moveTo(x - width, size);
    ctx.quadraticCurveTo(x - width * 0.5 + lean * 0.25, size - height * 0.6, x + lean, size - height);
    ctx.quadraticCurveTo(x + width * 0.5 + lean * 0.25, size - height * 0.6, x + width, size);
    ctx.closePath();
    ctx.fill();
  }
  return finish(canvas, false, true);
}

/** Soft round glow, white to clear. */
export function glowTexture(kit: Kit): THREE.CanvasTexture {
  const size = 128;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)');
  gradient.addColorStop(0.6, 'rgba(255, 255, 255, 0.12)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return finish(canvas, false, true);
}

/** A flame tongue: wide at the base, pointed at the top. */
export function flameTexture(kit: Kit): THREE.CanvasTexture {
  const size = 128;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  ctx.clearRect(0, 0, size, size);
  for (let layer = 0; layer < 5; layer += 1) {
    const t = layer / 4;
    const width = size * (0.36 - t * 0.2);
    const top = size * (0.06 + t * 0.3);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.14 + t * 0.2})`;
    ctx.beginPath();
    ctx.moveTo(size / 2, top);
    ctx.bezierCurveTo(size / 2 + width * 0.5, size * 0.4, size / 2 + width, size * 0.62, size / 2 + width * 0.7, size * 0.86);
    ctx.quadraticCurveTo(size / 2, size * 1.02, size / 2 - width * 0.7, size * 0.86);
    ctx.bezierCurveTo(size / 2 - width, size * 0.62, size / 2 - width * 0.5, size * 0.4, size / 2, top);
    ctx.fill();
  }
  const image = ctx.getImageData(0, 0, size, size);
  // Soften the stacked shapes into one tongue.
  for (let pass = 0; pass < 2; pass += 1) {
    for (let y = 1; y < size - 1; y += 1) {
      for (let x = 1; x < size - 1; x += 1) {
        const i = (y * size + x) * 4 + 3;
        image.data[i] = (image.data[i] * 2 + image.data[i - 4] + image.data[i + 4] + image.data[i - size * 4] + image.data[i + size * 4]) / 6;
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return finish(canvas, false, true);
}

/** A blotchy patch of ground mist. */
export function mistTexture(kit: Kit, seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const image = ctx.createImageData(size, size);
  const body = fbmField(size, 3, 5, seed);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x;
      const dx = (x - size / 2) / (size / 2);
      const dy = (y - size / 2) / (size / 2);
      const edge = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
      const value = Math.max(0, body[i] - 0.3) * 1.6 * edge * edge;
      image.data[i * 4] = 255;
      image.data[i * 4 + 1] = 255;
      image.data[i * 4 + 2] = 255;
      image.data[i * 4 + 3] = Math.min(255, value * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  return finish(canvas, false, true);
}

/** Worn, scratched metal plate in neutral grey, tinted by the material colour. */
export function metalTexture(kit: Kit, seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = kit.canvas2d(size, size);
  const ctx = context(canvas);
  const image = ctx.createImageData(size, size);
  const body = fbmField(size, 4, 5, seed);
  const wear = fbmField(size, 6, 4, seed + 9);
  for (let i = 0; i < size * size; i += 1) {
    let shade = 0.78 + body[i] * 0.3;
    const w = Math.min(1, Math.max(0, (wear[i] - 0.6) * 6));
    shade *= 1 - w * 0.45;
    image.data[i * 4] = Math.min(255, shade * 255);
    image.data[i * 4 + 1] = Math.min(255, shade * (1 - w * 0.12) * 255);
    image.data[i * 4 + 2] = Math.min(255, shade * (1 - w * 0.25) * 255);
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const rand = makeRng(seed + 2);
  for (let i = 0; i < 70; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const length = 6 + rand() * 30;
    const angle = (rand() - 0.5) * 0.6;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.05 + rand() * 0.12})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    ctx.stroke();
  }
  return finish(canvas, true, true);
}

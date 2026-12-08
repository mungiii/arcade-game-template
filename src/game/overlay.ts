// What is drawn over the view on the kit's HUD canvas: a compass strip, a
// marker for each place the player has to go, the ring that fills while a
// brazier is being lit, and the dark and red edges of the screen.
import * as THREE from 'three';

export interface Marker { x: number; y: number; z: number; color: string; urgent?: boolean }

export interface OverlayState {
  camera: THREE.PerspectiveCamera;
  markers: Marker[];
  playerX: number;
  playerZ: number;
  health: number;
  /** 1 right after a hit, falling to 0. */
  hurt: number;
  /** Where the lighting ring goes and how full it is, or null. */
  channel: { x: number; y: number; z: number; progress: number } | null;
  reducedMotion: boolean;
  time: number;
}

const view = new THREE.Vector3();
const forward = new THREE.Vector3();
const FONT = '600 12px system-ui, -apple-system, Segoe UI, sans-serif';

export function clearOverlay(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
}

export function drawOverlay(canvas: HTMLCanvasElement, state: OverlayState): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Dark corners always; red edges when the casing is failing or was just hit.
  const corner = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  corner.addColorStop(0, 'rgba(0, 0, 0, 0)');
  corner.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
  ctx.fillStyle = corner;
  ctx.fillRect(0, 0, w, h);
  const low = Math.max(0, 0.55 - state.health) / 0.55;
  const throb = state.reducedMotion ? 0.8 : 0.7 + 0.3 * Math.sin(state.time * 5);
  const red = Math.min(0.75, low * 0.4 * throb + (state.reducedMotion ? 0 : state.hurt * 0.5));
  if (red > 0.01) {
    const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.55);
    edge.addColorStop(0, 'rgba(190, 30, 20, 0)');
    edge.addColorStop(1, `rgba(190, 30, 20, ${red.toFixed(3)})`);
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  }

  const camera = state.camera;
  camera.getWorldDirection(forward);
  const heading = Math.atan2(forward.x, -forward.z);

  // Compass strip.
  const stripWidth = Math.min(360, w * 0.5);
  const cx = w / 2;
  const top = 18;
  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(8, 12, 20, 0.45)';
  ctx.fillRect(cx - stripWidth / 2, top - 10, stripWidth, 20);
  const span = Math.PI * 0.6;
  const onStrip = (bearing: number): number | null => {
    let rel = bearing - heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (Math.abs(rel) > span) return null;
    return cx + (rel / span) * (stripWidth / 2 - 8);
  };
  const letters: Array<[string, number]> = [['N', 0], ['E', Math.PI / 2], ['S', Math.PI], ['W', -Math.PI / 2]];
  for (const [letter, bearing] of letters) {
    const x = onStrip(bearing);
    if (x === null) continue;
    ctx.fillStyle = letter === 'N' ? 'rgba(255, 230, 190, 0.95)' : 'rgba(210, 220, 240, 0.6)';
    ctx.fillText(letter, x, top);
  }
  for (let tick = 0; tick < 8; tick += 1) {
    const x = onStrip((tick / 8) * Math.PI * 2 + Math.PI / 8);
    if (x === null) continue;
    ctx.fillStyle = 'rgba(210, 220, 240, 0.3)';
    ctx.fillRect(x - 0.5, top - 4, 1, 8);
  }
  ctx.fillStyle = 'rgba(255, 230, 190, 0.9)';
  ctx.beginPath();
  ctx.moveTo(cx, top + 15);
  ctx.lineTo(cx - 5, top + 21);
  ctx.lineTo(cx + 5, top + 21);
  ctx.closePath();
  ctx.fill();

  // Markers.
  const margin = 46;
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  for (const marker of state.markers) {
    const distance = Math.hypot(marker.x - state.playerX, marker.z - state.playerZ);
    const bearing = Math.atan2(marker.x - camera.position.x, -(marker.z - camera.position.z));
    const pip = onStrip(bearing);
    ctx.fillStyle = marker.color;
    if (pip !== null) {
      ctx.beginPath();
      ctx.arc(pip, top + 6, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    view.set(marker.x, marker.y, marker.z).applyMatrix4(camera.matrixWorldInverse);
    const depth = -view.z;
    let sx = 0;
    let sy = 0;
    let inside = false;
    if (depth > 0.1) {
      sx = w / 2 + (view.x / (depth * tanHalf * camera.aspect)) * (w / 2);
      sy = h / 2 - (view.y / (depth * tanHalf)) * (h / 2);
      inside = sx > margin && sx < w - margin && sy > margin + 30 && sy < h - margin;
    }
    if (distance < 6) continue;
    const pulse = marker.urgent && !state.reducedMotion ? 1 + 0.15 * Math.sin(state.time * 6) : 1;
    if (inside) {
      const size = 6 * pulse;
      ctx.globalAlpha = Math.min(1, 0.35 + distance / 40);
      ctx.beginPath();
      ctx.moveTo(sx, sy - size);
      ctx.lineTo(sx + size, sy);
      ctx.lineTo(sx, sy + size);
      ctx.lineTo(sx - size, sy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(240, 236, 226, 0.9)';
      ctx.fillText(`${Math.round(distance)} m`, sx, sy + size + 11);
      ctx.globalAlpha = 1;
    } else {
      // Off screen: an arrow on the edge, pointing the way.
      let dx = view.x;
      let dy = -view.y;
      // Behind the camera: send the arrow to the bottom edge, on the side to turn towards.
      if (depth <= 0.1) { dy = Math.abs(dy) + Math.abs(view.z) * 0.5 + 0.001; if (Math.abs(dx) < 0.001) dx = 0.001; }
      const angle = Math.atan2(dy, dx);
      const rx = w / 2 - margin;
      const ry = h / 2 - margin - 10;
      const scale = 1 / Math.max(Math.abs(Math.cos(angle)) / rx, Math.abs(Math.sin(angle)) / ry);
      const ex = w / 2 + Math.cos(angle) * scale;
      // Kept above the meters and counters along the bottom.
      const ey = Math.min(h - 124, h / 2 + 10 + Math.sin(angle) * scale);
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(11 * pulse, 0);
      ctx.lineTo(-6, -7 * pulse);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-6, 7 * pulse);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(240, 236, 226, 0.85)';
      ctx.fillText(`${Math.round(distance)} m`, ex - Math.cos(angle) * 26, ey - Math.sin(angle) * 20);
    }
  }

  // The ring that fills while lighting.
  if (state.channel) {
    view.set(state.channel.x, state.channel.y, state.channel.z).applyMatrix4(camera.matrixWorldInverse);
    const depth = -view.z;
    if (depth > 0.1) {
      const sx = w / 2 + (view.x / (depth * tanHalf * camera.aspect)) * (w / 2);
      const sy = h / 2 - (view.y / (depth * tanHalf)) * (h / 2);
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(10, 14, 22, 0.6)';
      ctx.beginPath();
      ctx.arc(sx, sy, 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 190, 110, 0.95)';
      ctx.beginPath();
      ctx.arc(sx, sy, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, state.channel.progress));
      ctx.stroke();
    }
  }
}

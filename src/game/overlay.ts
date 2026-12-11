// What is drawn over the view on the kit's HUD canvas: a compass strip, a
// marker for each place the player has to go, the ring that fills while a
// brazier is being lit, and the dark and red edges of the screen.
//
// The compass and the markers are laid out three ways: for a wide view, for an
// upright phone and for a phone on its side. On a phone they keep to the room
// the kit's own heads-up display leaves (see hudroom.ts).
import * as THREE from 'three';
import type { HudLayout } from '../platform/kit/types';
import { hudRoom } from './hudroom';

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
const placed: number[] = [];

export function clearOverlay(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
}

export function drawOverlay(canvas: HTMLCanvasElement, layout: HudLayout, state: OverlayState): void {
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

  // Compass strip. Top centre on a wide view. On an upright phone it goes under the objective and the
  // pause button; on a phone on its side, into the gap between them, or under the objective if that is too small.
  const room = hudRoom(layout);
  const phone = room.shape !== 'wide';
  let stripWidth = Math.min(360, w * 0.5);
  let cx = w / 2;
  let top = 18;
  // The part of the view the markers may use.
  let fieldLeft = 0;
  let fieldRight = w;
  let fieldTop = 0;
  let fieldBottom = h;
  if (phone) {
    const gap = room.slot.r - room.slot.l;
    if (room.shape === 'side' && gap >= 150) {
      stripWidth = Math.min(360, gap);
      cx = (room.slot.l + room.slot.r) / 2;
      top = room.slot.t + 10;
      fieldTop = room.clear.t;
    } else {
      stripWidth = Math.min(360, room.clear.r - room.clear.l);
      cx = (room.clear.l + room.clear.r) / 2;
      top = room.clear.t + 10;
      fieldTop = top + 24;
    }
    fieldRight = room.shape === 'side' ? room.clear.r : w;
    fieldBottom = Math.max(fieldTop + 60, room.clear.b);
  }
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
  const margin = phone ? 34 : 46;
  placed.length = 0;
  const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
  if (phone) {
    // On a narrow view the arrows at the edges also step clear of the markers in view: note where those are first.
    for (const marker of state.markers) {
      if (Math.hypot(marker.x - state.playerX, marker.z - state.playerZ) < 6) continue;
      view.set(marker.x, marker.y, marker.z).applyMatrix4(camera.matrixWorldInverse);
      if (view.z >= -0.1) continue;
      const qx = w / 2 + (view.x / (-view.z * tanHalf * camera.aspect)) * (w / 2);
      const qy = h / 2 - (view.y / (-view.z * tanHalf)) * (h / 2);
      if (qx > fieldLeft + margin && qx < fieldRight - margin && qy > fieldTop + 12 && qy < fieldBottom - 26) placed.push(qx, qy + 9, 24, 16);
    }
  }
  /** Whether a box that size, centred there, would touch anything already placed. */
  const taken = (x: number, y: number, halfWide: number, halfTall: number): boolean => {
    for (let i = 0; i < placed.length; i += 4) if (Math.abs(placed[i] - x) < placed[i + 2] + halfWide && Math.abs(placed[i + 1] - y) < placed[i + 3] + halfTall) return true;
    return false;
  };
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
      inside = phone
        ? sx > fieldLeft + margin && sx < fieldRight - margin && sy > fieldTop + 12 && sy < fieldBottom - 26
        : sx > margin && sx < w - margin && sy > margin + 30 && sy < h - margin;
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
      const rx = phone ? (fieldRight - fieldLeft) / 2 - margin : w / 2 - margin;
      const ry = phone ? Math.max(20, (fieldBottom - fieldTop) / 2 - 18) : h / 2 - margin - 10;
      const scale = 1 / Math.max(Math.abs(Math.cos(angle)) / rx, Math.abs(Math.sin(angle)) / ry);
      let ex = (phone ? (fieldLeft + fieldRight) / 2 : w / 2) + Math.cos(angle) * scale;
      // Kept above the meters and counters along the bottom.
      let ey = phone ? (fieldTop + fieldBottom) / 2 + Math.sin(angle) * scale : Math.min(h - 124, h / 2 + 10 + Math.sin(angle) * scale);
      // On a tablet, where the kit shows its action buttons on a wide view: not under them.
      if (!phone && room.touch && ex > room.buttons.l - 30 && ey > room.buttons.t - 24 && ey < room.buttons.b + 24) ex = room.buttons.l - 30;
      const words = `${Math.round(distance)} m`;
      const wordsX = ex - Math.cos(angle) * 26;
      const wordsDown = -Math.sin(angle) * 20;
      let worded = true;
      if (phone) {
        // On a narrow view an arrow and its distance take the nearest free row on their edge, instead of sitting on
        // another arrow or on a marker in view. With no row free the arrow goes without its distance.
        const half = ctx.measureText(words).width / 2 + 3;
        worded = false;
        for (let step = 0; step < 28 && !worded; step += 1) {
          for (const sign of step === 0 ? [1] : [1, -1]) {
            const y = ey + sign * step * 8;
            if (y < fieldTop + 10 || y > fieldBottom - 10) continue;
            if (taken(ex, y, 13, 10) || taken(wordsX, y + wordsDown, half, 9)) continue;
            ey = y;
            worded = true;
            break;
          }
        }
        if (worded) placed.push(ex, ey, 13, 10, wordsX, ey + wordsDown, half, 9);
      }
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
      if (worded) ctx.fillText(words, wordsX, ey + wordsDown);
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

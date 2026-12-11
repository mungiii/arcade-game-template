// The room the platform kit's own heads-up display leaves for what the game
// draws on the HUD canvas.
//
// The kit says where its pieces are: `kit.hud.layout()` (HudLayout in
// ../platform/kit/types.ts). This file only turns that into the boxes an
// overlay is laid out by. It holds no sizes of the kit's own, so when the
// kit's layout changes, what comes out of here changes with it.
import type { HudLayout, Rect } from '../platform/kit/types';

export interface Box { l: number; t: number; r: number; b: number }

export interface Room {
  /** wide: a desktop or a tablet. upright: an upright phone. side: a phone on its side, or any other short view. */
  shape: 'wide' | 'upright' | 'side';
  /** The pause button and the action buttons are on screen (the player uses touch). */
  touch: boolean;
  /** The kit's objective, pause button and action buttons. One that is not showing is an empty box in its corner. */
  objective: Box;
  pause: Box;
  buttons: Box;
  /**
   * The part of the view the kit leaves alone, a margin in from it: under its
   * top row, above what it keeps along the bottom, and beside or above its
   * action buttons.
   */
  clear: Box;
  /** The gap in the top row, between the objective and the next thing of the kit's to its right. */
  slot: Box;
  /**
   * True where the kit leaves less than 150 of height (a phone on its side
   * inside a page's frame). An overlay cannot fit everything there: draw what
   * matters most, and call `keepClear` first so nothing lands on the kit.
   */
  tight: boolean;
}

function boxOf(rect: Rect | null, x: number, y: number): Box {
  return rect ? { l: rect.left, t: rect.top, r: rect.right, b: rect.bottom } : { l: x, t: y, r: x, b: y };
}

let from: HudLayout | null = null;
let room: Room | null = null;

/** The room in the layout the kit reports. Worked out again only when the kit's layout has changed. */
export function hudRoom(layout: HudLayout): Room {
  if (room && layout === from) return room;
  const { width, height, inset, free } = layout;
  const viewRight = width - inset.right;
  const objective = boxOf(layout.objective, inset.left, inset.top);
  const pause = boxOf(layout.pause, viewRight, inset.top);
  const buttons = boxOf(layout.actions, viewRight, height - inset.bottom);
  // The top row ends, on the right, at whichever of the kit's pieces comes first after the objective.
  let rowEnd = viewRight;
  for (const piece of [layout.pause, layout.counters]) {
    if (piece && piece.top + piece.bottom < height && piece.left > objective.r) rowEnd = Math.min(rowEnd, piece.left);
  }
  const upright = layout.shape === 'upright';
  from = layout;
  room = {
    shape: upright ? 'upright' : layout.shape === 'short' ? 'side' : 'wide',
    touch: layout.touch,
    objective, pause, buttons,
    clear: { l: free.left + (upright ? 12 : 20), t: free.top + 8, r: free.right - (free.right < viewRight ? 8 : 12), b: free.bottom - 8 },
    slot: { l: objective.r + 8, t: inset.top + 8, r: rowEnd - 8, b: Math.max(inset.top + 8, free.top) },
    tight: !upright && layout.shape === 'short' && free.bottom - free.top < 150,
  };
  return room;
}

/**
 * Limits drawing to the part of the view the kit leaves alone, and to the gap
 * in its top row. Call between `ctx.save()` and `ctx.restore()`.
 */
export function keepClear(ctx: CanvasRenderingContext2D, layout: HudLayout): void {
  const free = layout.free;
  const made = hudRoom(layout);
  ctx.beginPath();
  ctx.rect(free.left, free.top, free.right - free.left, free.bottom - free.top);
  if (made.slot.r > made.slot.l) ctx.rect(made.slot.l, layout.inset.top, made.slot.r - made.slot.l, free.top - layout.inset.top);
  ctx.clip();
}

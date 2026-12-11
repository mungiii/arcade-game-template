// PROTECTED FILE. One input layer for every game: keyboard and mouse, touch,
// and controller all arrive as the same move, look and five actions, so a game
// written against InputState works on all three without knowing which is in use.
import type { Action, InputState } from './types';

export const ACTIONS: Action[] = ['primary', 'secondary', 'jump', 'dash', 'use'];

export const KEYBOARD_HELP: Array<[string, string]> = [
  ['Move', 'W A S D or arrow keys'],
  ['Look', 'Mouse, or I J K L'],
];
export const ACTION_KEYS: Record<Action, { keyboard: string; controller: string }> = {
  primary: { keyboard: 'Left mouse button or F', controller: 'Right trigger' },
  secondary: { keyboard: 'Right mouse button or G', controller: 'Left trigger' },
  jump: { keyboard: 'Space', controller: 'A' },
  dash: { keyboard: 'Shift', controller: 'B' },
  use: { keyboard: 'E', controller: 'X' },
};

const KEY_ACTION: Record<string, Action> = { KeyF: 'primary', KeyG: 'secondary', Space: 'jump', ShiftLeft: 'dash', ShiftRight: 'dash', KeyE: 'use' };
const PAD_ACTION: Record<number, Action> = { 7: 'primary', 6: 'secondary', 0: 'jump', 1: 'dash', 2: 'use' };
const STICK_RADIUS = 56;
const DEADZONE = 0.16;

export interface InputOptions {
  /** The element that receives pointer input (the game view). */
  surface: HTMLElement;
  sensitivity: () => number;
  invertY: () => boolean;
  /** Called when the player asks to pause (Esc, P, controller Start). */
  onPause: () => void;
  /** Called the first time a touch arrives, so the kit can show touch controls. */
  onTouch: () => void;
  /** Draws the touch stick. null hides it. */
  onStick: (stick: { x: number; y: number; dx: number; dy: number } | null) => void;
}

export class Input implements InputState {
  move = { x: 0, y: 0 };
  look = { x: 0, y: 0 };
  device: 'keyboard' | 'touch' | 'gamepad' = 'keyboard';

  private keys = new Set<string>();
  private mouseButtons = new Set<number>();
  private touchHeld = new Set<Action>();
  /** Keys that went down since the last frame, so a tap shorter than one frame still counts. */
  private tapped = new Set<string>();
  private lookPending = { x: 0, y: 0 };
  private heldNow = new Set<Action>();
  private heldBefore = new Set<Action>();
  private stickId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private stickVector = { x: 0, y: 0 };
  private lookTouches = new Map<number, { x: number; y: number }>();
  private padPauseHeld = false;
  private sawTouch = false;

  constructor(private options: InputOptions) {
    const { surface } = options;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') { options.onPause(); return; }
      this.keys.add(e.code);
      this.tapped.add(e.code);
      this.device = 'keyboard';
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    // The first touch anywhere counts, a tap on Play included: a run started by a tap has its pause
    // and action buttons from its first frame (not from the first touch on the view), and is not
    // taken for a keyboard-and-mouse player, for whom the kit would ask to capture the mouse.
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !this.sawTouch) { this.sawTouch = true; this.device = 'touch'; options.onTouch(); }
    }, true);

    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        if (!this.sawTouch) { this.sawTouch = true; options.onTouch(); }
        this.device = 'touch';
        const rect = surface.getBoundingClientRect();
        if (this.stickId === null && e.clientX - rect.left < rect.width * 0.45) {
          this.stickId = e.pointerId;
          this.stickOrigin = { x: e.clientX, y: e.clientY };
          this.stickVector = { x: 0, y: 0 };
          options.onStick({ x: e.clientX - rect.left, y: e.clientY - rect.top, dx: 0, dy: 0 });
        } else {
          this.lookTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }
      } else {
        this.device = 'keyboard';
        this.mouseButtons.add(e.button);
      }
      try { surface.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    });
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.stickId) {
          const dx = e.clientX - this.stickOrigin.x;
          const dy = e.clientY - this.stickOrigin.y;
          const length = Math.hypot(dx, dy) || 1;
          const clamped = Math.min(length, STICK_RADIUS);
          this.stickVector = { x: (dx / length) * (clamped / STICK_RADIUS), y: (-dy / length) * (clamped / STICK_RADIUS) };
          const rect = surface.getBoundingClientRect();
          options.onStick({ x: this.stickOrigin.x - rect.left, y: this.stickOrigin.y - rect.top, dx: (dx / length) * clamped, dy: (dy / length) * clamped });
        } else {
          const last = this.lookTouches.get(e.pointerId);
          if (last) {
            this.lookPending.x += (e.clientX - last.x) * 0.006;
            this.lookPending.y -= (e.clientY - last.y) * 0.006;
            this.lookTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }
        }
      } else if (document.pointerLockElement === surface || this.mouseButtons.size > 0) {
        // Captured mouse, or (where the browser will not capture it) drag to look.
        this.lookPending.x += e.movementX * 0.0024;
        this.lookPending.y -= e.movementY * 0.0024;
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.stickId) { this.stickId = null; this.stickVector = { x: 0, y: 0 }; options.onStick(null); }
        this.lookTouches.delete(e.pointerId);
      } else {
        this.mouseButtons.delete(e.button);
      }
    };
    surface.addEventListener('pointerup', up);
    surface.addEventListener('pointercancel', up);
  }

  /** Touch buttons drawn by the kit call this. */
  setTouchAction(action: Action, held: boolean): void {
    this.device = 'touch';
    if (held) this.touchHeld.add(action); else this.touchHeld.delete(action);
  }

  releaseAll(): void {
    this.keys.clear();
    this.tapped.clear();
    this.mouseButtons.clear();
    this.touchHeld.clear();
    this.stickId = null;
    this.stickVector = { x: 0, y: 0 };
    this.lookTouches.clear();
    this.lookPending = { x: 0, y: 0 };
    this.options.onStick(null);
  }

  /** Gather every device into one state. Called once per frame before the game's update. */
  beginFrame(dt: number): void {
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let lx = this.lookPending.x + ((k.has('KeyL') ? 1 : 0) - (k.has('KeyJ') ? 1 : 0)) * 2.2 * dt;
    let ly = this.lookPending.y + ((k.has('KeyI') ? 1 : 0) - (k.has('KeyK') ? 1 : 0)) * 1.6 * dt;
    this.lookPending = { x: 0, y: 0 };

    const held = new Set<Action>(this.touchHeld);
    for (const code of k) if (KEY_ACTION[code]) held.add(KEY_ACTION[code]);
    for (const code of this.tapped) if (KEY_ACTION[code]) held.add(KEY_ACTION[code]);
    this.tapped.clear();
    if (this.mouseButtons.has(0)) held.add('primary');
    if (this.mouseButtons.has(2)) held.add('secondary');

    mx += this.stickVector.x;
    my += this.stickVector.y;

    // A frame that was not granted the controller throws here in Firefox and
    // Safari. That must cost the player the controller, never the frame loop.
    let pads: ReturnType<Navigator['getGamepads']> | never[] = [];
    try { if (typeof navigator.getGamepads === 'function') pads = navigator.getGamepads(); } catch { /* not allowed in this frame: play on without a controller */ }
    let pausePressed = false;
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const axis = (i: number) => (Math.abs(pad.axes[i] ?? 0) > DEADZONE ? pad.axes[i] : 0);
      const ax = axis(0);
      const ay = axis(1);
      const rx = axis(2);
      const ry = axis(3);
      let used = ax !== 0 || ay !== 0 || rx !== 0 || ry !== 0;
      mx += ax;
      my -= ay;
      lx += rx * 2.6 * dt;
      ly -= ry * 1.8 * dt;
      for (const [index, action] of Object.entries(PAD_ACTION)) {
        if (pad.buttons[Number(index)]?.pressed) { held.add(action); used = true; }
      }
      if (pad.buttons[9]?.pressed) pausePressed = true;
      if (used) this.device = 'gamepad';
    }
    if (pausePressed && !this.padPauseHeld) this.options.onPause();
    this.padPauseHeld = pausePressed;

    const length = Math.hypot(mx, my);
    if (length > 1) { mx /= length; my /= length; }
    const sensitivity = this.options.sensitivity();
    this.move = { x: mx, y: my };
    this.look = { x: lx * sensitivity, y: ly * sensitivity * (this.options.invertY() ? -1 : 1) };
    this.heldBefore = this.heldNow;
    this.heldNow = held;
  }

  held(action: Action): boolean {
    return this.heldNow.has(action);
  }

  pressed(action: Action): boolean {
    return this.heldNow.has(action) && !this.heldBefore.has(action);
  }
}

// PROTECTED FILE. The contract between a game and the platform kit.
//
// The kit owns everything every game needs and every player expects to work the
// same way: the renderer and the frame loop, keyboard, mouse, touch and
// controller input, the title screen, pause, settings, the controls screen, the
// end screen, sound output, saved settings, and the link to the host page.
// The game owns the world: what is in it, how it plays, how it looks and sounds.
import type * as THREE from 'three';

/** The five things a player can do besides move and look. Use the ones the game needs. */
export type Action = 'primary' | 'secondary' | 'jump' | 'dash' | 'use';

export interface InputState {
  /** Movement, each axis -1 to 1. y is forward. Already combined across keyboard, touch stick and controller. */
  readonly move: { readonly x: number; readonly y: number };
  /** Look change for this frame in radians. x turns right, y looks up. Sensitivity and invert are already applied. */
  readonly look: { readonly x: number; readonly y: number };
  /** True while the action is held. */
  held(action: Action): boolean;
  /** True only on the frame the action went down. */
  pressed(action: Action): boolean;
  /** What the player last used. */
  readonly device: 'keyboard' | 'touch' | 'gamepad';
}

export interface RunSnapshot {
  /** Whole number, never negative. */
  score: number;
  /** How far through the run the player is, 0 to 1. Must never go down during a run. */
  progress: number;
  /** 1 is full health, 0 is dead. */
  health: number;
  /** Numbers that describe the run's rules right now (dash charges, max health, pulse range...). */
  stats: Record<string, number>;
}

/** How a run ended, for the end screen. Only `won` is required. */
export interface RunResult {
  won: boolean;
  /** Heading in the game's own words ("Through the gate", "The storm has you"). Up to 40 characters. Default: "Run complete" or "Run over". */
  title?: string;
  /** One sentence saying why the run ended or what was achieved. Up to 160 characters. */
  reason?: string;
  /** Up to six lines of what the player did this run (time, things saved, enemies downed). Label up to 24 characters, value up to 24. */
  results?: Array<{ label: string; value: string }>;
}

/** The choices the player made on the title screen, by option id. */
export type RunOptions = Record<string, string>;

export interface Game {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Begin a new run from the start. Called from the title screen and from "Play again". */
  start(options: RunOptions): void;
  /**
   * Only for a game whose item list has a coin (the paid continue). The player paid to continue after
   * losing: carry on the same run. Keep score and progress, restore health, clear what killed the
   * player. A game with no coin leaves this out, and the kit then never offers a continue.
   */
  resume?(): void;
  /** One step of play. Called only while a run is being played, never while paused. dt is seconds, at most 1/20. */
  update(dt: number, input: InputState): void;
  /** Called instead of update on the title and end screens, so the world can stay alive behind the menu. */
  idle?(dt: number): void;
  /** The run's state, read every frame. */
  snapshot(): RunSnapshot;
  /** Only for a custom render pipeline (post-processing). Default is renderer.render(scene, camera). */
  render?(renderer: THREE.WebGLRenderer): void;
  /** The view changed size. The kit has already updated the renderer and the camera aspect. */
  resize?(width: number, height: number): void;
}

/** A rectangle in the view, in the pixels of `Hud.canvas`, measured from its top left corner. */
export interface Rect { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/**
 * Where the kit's own heads-up display is at this moment, so that what the game
 * draws on `Hud.canvas` can keep clear of it. Numbers only: the kit measures its
 * own pieces and reports where they are. Nothing here can be changed, and none
 * of it is a way to reach the pieces themselves.
 */
export interface HudLayout {
  /** The size of the view, which is the size of `Hud.canvas`. */
  readonly width: number;
  readonly height: number;
  /**
   * Which of its three layouts the kit is using. wide: a desktop or a tablet.
   * upright: an upright phone (600 wide or less, taller than wide). short: a
   * phone on its side, or any view wider than tall and 500 tall or less.
   */
  readonly shape: 'wide' | 'upright' | 'short';
  /** True while the pause button and the action buttons are on screen: the player uses touch and a run is being played. */
  readonly touch: boolean;
  /** What a notch, a rounded corner or the home bar takes from each edge of the view. All zero on most screens. */
  readonly inset: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
  /** The kit's pieces. null when a piece is not showing. */
  readonly objective: Rect | null;
  readonly meters: Rect | null;
  readonly counters: Rect | null;
  /** The room kept for the notice line (`Hud.say`), whether or not a notice is showing. */
  readonly say: Rect | null;
  /** The action buttons, all of them as one block. */
  readonly actions: Rect | null;
  readonly pause: Rect | null;
  /**
   * The largest part of the view none of the pieces above stands in, inside the
   * insets: under the top row, above what is along the bottom, and beside or
   * above the action buttons, whichever leaves more. It runs to the edges of
   * the view and to the edges of the pieces, so leave a margin of your own.
   * The touch stick is not counted: it appears under the player's thumb.
   */
  readonly free: Rect;
}

export interface Hud {
  /**
   * Where the kit's own heads-up display is now. Cheap to call every frame: it
   * is measured again only after something moved, and the same object comes
   * back until then, so `layout() !== last` says that something did.
   */
  layout(): HudLayout;
  /**
   * Calls `listener` with the new layout after the view changes size or turns,
   * and when the touch controls come or go. Called at the start of a frame,
   * before `update`. Read-outs that change (a longer objective, another meter)
   * do not call it: read `layout()` for those.
   */
  onLayout(listener: (layout: HudLayout) => void): void;
  /** The current objective, top left. Empty string hides it. */
  objective(text: string): void;
  /** A labelled bar, bottom left. value is 0 to 1. Pass null to remove it. */
  meter(id: string, label: string, value: number | null): void;
  /** A labelled value, bottom right (on a phone: along the bottom when upright, in the top row on its side). Pass null to remove it. */
  counter(id: string, label: string, value: string | null): void;
  /** A line of speech or a notice, for a few seconds: bottom centre, or above the meters on a phone. */
  say(text: string, seconds?: number): void;
  /** Show or hide the centre crosshair. */
  crosshair(visible: boolean): void;
  /** A transparent 2D canvas over the view for anything else (markers, compass, damage flash). Cleared by the game. Keep what is drawn on it clear of the kit's own display: see `layout`. */
  readonly canvas: HTMLCanvasElement;
}

export interface Kit {
  readonly renderer: THREE.WebGLRenderer;
  /** Sound. Connect everything to `out`; the kit handles volume, mute, pause and the browser's autoplay rule. */
  readonly audio: { readonly ctx: AudioContext; readonly out: AudioNode };
  readonly hud: Hud;
  /**
   * True if the player has the item with this id. Only ids listed in src/game/items.json can ever be
   * owned: for any other id, and for every id in a game with no items, this is false. Read it at the
   * start of each run.
   */
  owns(itemId: string): boolean;
  /** The player's quality setting. Use it to scale shadow resolution, particle counts and draw distance. */
  readonly quality: 'low' | 'medium' | 'high';
  /** The player asked for less motion: no camera shake, no screen flashes. */
  readonly reducedMotion: boolean;
  /** A canvas for generating textures. Games may not create DOM elements themselves. */
  canvas2d(width: number, height: number): HTMLCanvasElement;
  /**
   * End the run. The kit shows the end screen and tells the host. Say how it
   * ended: the end screen shows the heading, the reason, the score and best
   * score (kept by the kit), and the result lines.
   */
  end(result: RunResult): void;
  /** Small saved values that survive a reload (best score, unlocked difficulty). Not for anything valuable. */
  readonly store: { get(key: string): unknown; set(key: string, value: string | number | boolean): void };
}

export interface GameDefinition {
  title: string;
  /** One line under the title. */
  tagline: string;
  /** Two or three sentences shown on the title screen: the situation and the goal. */
  briefing: string;
  /** Colours for the kit's screens so they belong to the game. CSS colours. */
  theme: { accent: string; ink: string; surface: string };
  /** A name for each action the game uses. Shown on the controls screen and on the touch buttons. */
  actions: Partial<Record<Action, string>>;
  /** Choices offered on the title screen (mode, difficulty). The first choice of each is the default. */
  options?: Array<{ id: string; label: string; choices: Array<{ id: string; label: string }> }>;
  /** Build the world. Called once. */
  setup(kit: Kit): Game;
  /**
   * Only for a game whose item list has a skin. The thing skins change (the
   * player's character, vehicle or tool), built the same way the game builds
   * it, as it looks with exactly these items owned. The page that sells the
   * items shows it on a turntable. A game with no skin leaves this out.
   */
  preview?(kit: Kit, owned: string[]): THREE.Object3D;
}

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

/** The choices the player made on the title screen, by option id. */
export type RunOptions = Record<string, string>;

export interface Game {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Begin a new run from the start. Called from the title screen and from "Play again". */
  start(options: RunOptions): void;
  /** The player paid to continue after losing: carry on the same run. Keep score and progress, restore health, clear what killed the player. */
  resume(): void;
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

export interface Hud {
  /** The current objective, top left. Empty string hides it. */
  objective(text: string): void;
  /** A labelled bar, bottom left. value is 0 to 1. Pass null to remove it. */
  meter(id: string, label: string, value: number | null): void;
  /** A labelled value, bottom right. Pass null to remove it. */
  counter(id: string, label: string, value: string | null): void;
  /** A line of speech or a notice, bottom centre, for a few seconds. */
  say(text: string, seconds?: number): void;
  /** Show or hide the centre crosshair. */
  crosshair(visible: boolean): void;
  /** A transparent 2D canvas over the view for anything else (markers, compass, damage flash). Cleared by the game. */
  readonly canvas: HTMLCanvasElement;
}

export interface Kit {
  readonly renderer: THREE.WebGLRenderer;
  /** Sound. Connect everything to `out`; the kit handles volume, mute, pause and the browser's autoplay rule. */
  readonly audio: { readonly ctx: AudioContext; readonly out: AudioNode };
  readonly hud: Hud;
  /** True if the player has the item with this id from src/game/items.json. Read at the start of each run. */
  owns(itemId: string): boolean;
  /** The player's quality setting. Use it to scale shadow resolution, particle counts and draw distance. */
  readonly quality: 'low' | 'medium' | 'high';
  /** The player asked for less motion: no camera shake, no screen flashes. */
  readonly reducedMotion: boolean;
  /** A canvas for generating textures. Games may not create DOM elements themselves. */
  canvas2d(width: number, height: number): HTMLCanvasElement;
  /** End the run. The kit shows the end screen and tells the host. */
  end(result: { won: boolean }): void;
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
   * The thing skins change (the player's character, ship, weapon), built the
   * same way the game builds it, as it looks with exactly these items owned.
   * The platform shows it on a turntable and checks that each skin changes it.
   */
  preview(kit: Kit, owned: string[]): THREE.Object3D;
}

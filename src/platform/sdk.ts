// PROTECTED FILE. The only channel between a game and the page that hosts it.
//
// A game runs in a sandboxed iframe on its own origin with no network access.
// It can tell the host that it is ready, that a run started, that a run ended
// (with a score and whether the player won), and it can ask the host to keep a
// small blob of settings. The host can tell it which of the game's items the
// player has, hand back the saved blob, and say that the player paid to
// continue. The kit's menus can also ask the host to open the game's store,
// which the host draws itself, over the frame: the game never sees a wallet,
// an address, a balance or a price, and never draws one.
//
// Games do not use this file directly. They use the kit in ./kit, which calls it.

export type Phase = 'title' | 'playing' | 'paused' | 'ended' | 'preview';

/** What the platform's automated play test reads. Written by the kit every frame. */
export type GameSnapshot = {
  phase: Phase;
  score: number;
  progress: number;
  health: number;
  stats: Record<string, number>;
  tick: number;
  runSeconds: number;
  fps: number;
  triangles: number;
  drawCalls: number;
  shadows: boolean;
  audioPeak: number;
  camera: [number, number, number];
  yaw: number;
  pitch: number;
  device: 'keyboard' | 'touch' | 'gamepad';
};

type Outbound =
  | { type: 'hello' }
  | { type: 'ready' }
  | { type: 'gameplayStart' }
  | { type: 'gameOver'; score: number; won: boolean }
  | { type: 'save'; data: string }
  | { type: 'store'; item?: string };

const NS = 'arcade-sdk';
const HOST_NS = 'arcade-host';
const VERSION = 2;
const ITEM_ID = /^[a-z][a-z0-9-]{1,23}$/;
export const SAVE_LIMIT = 4096;

let snapshot: GameSnapshot = {
  phase: 'title', score: 0, progress: 0, health: 1, stats: {}, tick: 0, runSeconds: 0, fps: 0,
  triangles: 0, drawCalls: 0, shadows: false, audioPeak: 0, camera: [0, 0, 0], yaw: 0, pitch: 0, device: 'keyboard',
};
let readySent = false;
let owned = new Set<string>();
let saved = '';
let continueHandler: (() => void) | null = null;
let canContinue = false;
let pauseHandler: (() => void) | null = null;
let storeOpen = false; // the host has a store for this game
let coinItem = '';     // the id of the paid continue, if the game has one
let resolveConnected: (() => void) | null = null;

function send(message: Outbound): void {
  // The sandbox gives this frame an opaque origin, so the host identifies it by
  // window reference, not by origin. Nothing secret is ever sent.
  if (window.parent !== window) {
    window.parent.postMessage({ ns: NS, v: VERSION, ...message }, '*');
  }
}

// Messages from the host. Only the page that frames the game is listened to,
// and only two shapes are accepted.
window.addEventListener('message', (event: MessageEvent) => {
  if (window.parent === window || event.source !== window.parent) return;
  const m = event.data;
  if (!m || typeof m !== 'object' || m.ns !== HOST_NS || m.v !== VERSION) return;
  if (m.type === 'inventory' && Array.isArray(m.owned) && m.owned.length <= 16) {
    owned = new Set(m.owned.filter((id: unknown): id is string => typeof id === 'string' && ITEM_ID.test(id)));
    if (typeof m.saved === 'string' && m.saved.length <= SAVE_LIMIT) saved = m.saved;
    storeOpen = m.store === true;
    coinItem = typeof m.coin === 'string' && ITEM_ID.test(m.coin) ? m.coin : '';
    resolveConnected?.();
    resolveConnected = null;
  } else if (m.type === 'continue' && canContinue && continueHandler) {
    canContinue = false;
    continueHandler();
  } else if (m.type === 'pause' && pauseHandler) {
    // The host is about to cover the game (its store). Stop play first.
    pauseHandler();
  }
});

/**
 * Asks the host which items the player has and for the saved settings.
 * Resolves at once when the game runs on its own, and after a short wait if
 * the host does not answer, so a game always starts.
 */
export function connect(timeoutMs = 600): Promise<void> {
  if (window.parent === window) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    resolveConnected = () => {
      window.clearTimeout(timer);
      resolve();
    };
    send({ type: 'hello' });
  });
}

export const platform = {
  ready(): void {
    if (readySent) return;
    readySent = true;
    send({ type: 'ready' });
  },
  gameplayStart(): void {
    canContinue = false;
    send({ type: 'gameplayStart' });
  },
  /** A run ended. A lost run can be continued if the player pays; a won run cannot. */
  gameOver(score: number, won: boolean): void {
    canContinue = !won;
    send({ type: 'gameOver', score: Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0, won: !!won });
  },
  report(next: GameSnapshot): void {
    snapshot = next;
  },
  owns(itemId: string): boolean {
    return owned.has(itemId);
  },
  /** Used by the item preview, which shows an item whether or not the player has it. */
  setOwnedForPreview(ids: string[]): void {
    owned = new Set(ids.filter((id) => ITEM_ID.test(id)));
  },
  onContinue(handler: () => void): void {
    continueHandler = handler;
  },
  onPause(handler: () => void): void {
    pauseHandler = handler;
  },
  /** True when the host page has a store for this game's items. */
  hasStore(): boolean {
    return storeOpen;
  },
  /** True when the game has a paid continue the host can sell after a loss. */
  hasContinue(): boolean {
    return storeOpen && coinItem !== '';
  },
  /** Ask the host to open its store over the game. The host draws it and takes every payment. */
  openStore(): void {
    if (storeOpen) send({ type: 'store' });
  },
  /** Ask the host to offer the paid continue. Only after a lost run. */
  offerContinue(): void {
    if (storeOpen && coinItem && canContinue) send({ type: 'store', item: coinItem });
  },
  loadSaved(): string {
    return saved;
  },
  save(data: string): void {
    if (data.length > SAVE_LIMIT) return;
    saved = data;
    send({ type: 'save', data });
  },
};

// Read-only state hook used by the platform's automated play test.
Object.defineProperty(window, '__gameState', {
  value: () => ({ ...snapshot, stats: { ...snapshot.stats }, camera: [...snapshot.camera] }),
  writable: false,
  configurable: false,
});

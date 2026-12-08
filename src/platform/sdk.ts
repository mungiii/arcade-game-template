// PROTECTED FILE. The only channel between a game and the page that hosts it.
//
// A game runs in a sandboxed iframe on its own origin with no network access.
// It can tell the host four things (ready, gameplay started, game over, state
// snapshot). The host can tell it two things: which of the game's items the
// player has, and that the player paid to continue. The game never sees a
// wallet, an address, a balance or a price. The host sells the items.

export type GameSnapshot = {
  scene: 'title' | 'play' | 'gameover';
  score: number;
  tick: number;
  playerX: number;
  playerY: number;
  /** Numbers that describe the run's rules right now (lives, speed, shield...). */
  stats?: Record<string, number>;
};

type Outbound =
  | { type: 'hello' }
  | { type: 'ready' }
  | { type: 'gameplayStart' }
  | { type: 'gameOver'; score: number };

const NS = 'arcade-sdk';
const HOST_NS = 'arcade-host';
const VERSION = 1;
const ITEM_ID = /^[a-z][a-z0-9-]{1,23}$/;

let snapshot: GameSnapshot = { scene: 'title', score: 0, tick: 0, playerX: 0, playerY: 0 };
let readySent = false;
let owned = new Set<string>();
let continueHandler: (() => void) | null = null;
let canContinue = false;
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
    resolveConnected?.();
    resolveConnected = null;
  } else if (m.type === 'continue' && canContinue && continueHandler) {
    canContinue = false;
    continueHandler();
  }
});

/**
 * Used by src/main.tsx before the game starts: asks the host which items the
 * player has. Resolves at once when the game runs on its own, and after a
 * short wait if the host does not answer, so a game always starts.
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
  /** Call once, when the title screen is interactive. */
  ready(): void {
    if (readySent) return;
    readySent = true;
    send({ type: 'ready' });
  },
  /** Call each time a new run begins (not when a run is continued). */
  gameplayStart(): void {
    canContinue = false;
    send({ type: 'gameplayStart' });
  },
  /** Call once each time the player loses. Score must be a finite number. */
  gameOver(score: number): void {
    canContinue = true;
    send({ type: 'gameOver', score: Number.isFinite(score) ? Math.floor(score) : 0 });
  },
  /** Call every frame with the current state. Read by the platform's tests. */
  report(next: GameSnapshot): void {
    snapshot = next;
  },
  /** True if the player has the item with this id from src/game/items.json. Read it at the start of each run. */
  owns(itemId: string): boolean {
    return owned.has(itemId);
  },
  /**
   * Register what happens when the player pays to continue after losing:
   * resume the same run with the score kept. Called at most once per loss.
   */
  onContinue(handler: () => void): void {
    continueHandler = handler;
  },
};

// Read-only state hook used by the platform's automated play test.
Object.defineProperty(window, '__gameState', {
  value: () => ({ ...snapshot, stats: { ...(snapshot.stats ?? {}) } }),
  writable: false,
  configurable: false,
});

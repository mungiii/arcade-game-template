// PROTECTED FILE. Mounts the Phaser game that src/game/index.ts describes.
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import Phaser from 'phaser';
import { gameDefinition } from './game';
import { connect } from './platform/sdk';

export const GAME_WIDTH = 720;
export const GAME_HEIGHT = 1080;

function GameHost() {
  const parent = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: parent.current!,
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
      backgroundColor: gameDefinition.backgroundColor ?? '#0b1020',
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      input: { keyboard: true, touch: true },
      banner: false,
      autoFocus: false, // the host focuses the frame; a game never grabs focus itself
      scene: gameDefinition.scenes,
    });
    return () => game.destroy(true);
  }, []);

  return <div id="game-root" ref={parent} />;
}

// Take keyboard focus when the player first touches the game. Focus is only
// requested from a real tap or click, never on load.
for (const type of ['pointerdown', 'mousedown', 'touchstart']) {
  window.addEventListener(type, () => window.focus(), true);
}

document.title = gameDefinition.title;
// Learn which items the player has before the first scene runs.
connect().then(() => createRoot(document.getElementById('root')!).render(<GameHost />));

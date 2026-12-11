// PROTECTED FILE. Starts the platform kit with the game that src/game/index.ts describes.
// The link to the host page comes first, before any file of the game is evaluated: it registers the one
// listener for the host's messages, and the page's start-up script may refuse every later one.
import './platform/sdk';
import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { gameDefinition } from './game';
import { boot } from './platform/kit/kit';

function GameHost() {
  const root = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !root.current) return;
    started.current = true;
    void boot(gameDefinition, root.current);
  }, []);
  return <div id="game-root" ref={root} style={{ width: '100%', height: '100%' }} />;
}

createRoot(document.getElementById('root')!).render(<GameHost />);

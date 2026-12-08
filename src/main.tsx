// PROTECTED FILE. Starts the platform kit with the game that src/game/index.ts describes.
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

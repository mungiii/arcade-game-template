# Rules for building a game in this repository

This repository is a game template. A build changes the game and nothing else.
The platform checks every rule below mechanically and rejects a build that breaks one.

## What you may change

- `src/game/**` — the game: scenes, logic, text, and the item list `src/game/items.json`.
- `public/assets/**` — images and sounds the game loads. Allowed types: png, jpg, webp, ogg, mp3, wav, json. No svg, no html, no scripts. 2 MB per file, 10 MB in total.

Everything else is the platform and is read-only: `package.json`, `package-lock.json`, `vite.config.mjs`, `index.html`, `tsconfig.json`, `src/main.tsx`, `src/platform/**`. The platform rebuilds the game from source with its own copies of those files and ignores a delivered `dist/`, so a change outside the game is discarded. Add no dependency.

## What the game must do

- Export `gameDefinition` from `src/game/index.ts` with a `title` and Phaser scenes.
- Single player, 2D, portrait 720 x 1080, keyboard and touch.
- Call `platform.ready()` once the title screen accepts input.
- Start a run from the title screen on one key press or tap, and call `platform.gameplayStart()`.
- Call `platform.report({scene, score, tick, playerX, playerY, stats})` every frame of a run. `tick` rises by one per frame; `scene` is `title`, `play` or `gameover`; `stats` is a small object of numbers that describe the run's rules right now (for example `{lives: 3, speed: 520, shield: 0}`).
- Player input must change `playerX` or `playerY`.
- A player who does nothing must lose within 60 seconds.
- On losing, call `platform.gameOver(score)` once, show the score, and let one key press or tap start a new run without reloading the page.
- Start scenes with explicit data (`this.scene.start('play', {})`): Phaser reuses the previous data when none is given.

## Token items

Every game on the platform has items that players get by spending the game's own token. The platform sells them and shows every price and confirmation in its own page. The game never does: it only declares the items and reacts to what the player has.

List the items in `src/game/items.json`:

```json
{ "items": [ { "id": "gold-ship", "kind": "skin", "name": "Gold ship", "description": "Turns your ship gold with a bright outline.", "tier": 1 } ] }
```

- 3 to 6 items. At least one `skin`, at least one `perk`, exactly one `coin`.
- `id`: lower-case letters, digits and hyphens, 2 to 24 characters, unique. `name`: 2 to 24 characters. `description`: 8 to 100 characters, plain ASCII, and it must say exactly what the item does. `tier`: 1 (small), 2 (medium) or 3 (large); the platform turns the tier into a price.
- `skin`: a permanent change to how the player looks. When `platform.owns(id)` is true, the player's colour or shape must be visibly different from the first frame of a run.
- `perk`: a permanent change to how the game plays (an extra life, a shield, a magnet). When `platform.owns(id)` is true, play must really change and at least one number in the reported `stats` must differ from the first frame of a run.
- `coin`: the paid continue. Register `platform.onContinue(handler)` when the player loses. If the handler is called, resume the same run: keep the score, clear the hazards that killed the player, and do not call `platform.gameplayStart()` again. The continued run must still be losable.
- Read `platform.owns(id)` at the start of every run. The game must be fully playable, and losable, with no item owned.
- An item never pays anything back: no rewards, prizes, winnings, random drops or anything that can be sold. Tokens go into a game and do not come out.
- Draw no price, shop, buy button, balance or token name. The platform's page does all of that next to the game.

## What the game must never do

The game runs in a sandbox with no network. These are refused outright:

- Any wallet, token, payment or sign-in: no `window.ethereum`, no wallet provider of any kind, no "connect wallet" screen, no request for a seed phrase, private key or password, no token sale, airdrop or claim text, and no price, shop or purchase screen of its own.
- Any network access: no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, WebRTC, or remote scripts, fonts, images or styles. Load assets only through Phaser's loader from `assets/`.
- Any way out of the frame: no links, no URLs or web addresses in text or code, no QR codes, no `window.open`, no navigation, no `postMessage` except through `src/platform/sdk.ts`, no access to `window.parent` or `window.top`.
- Generated or hidden code: no `eval`, no `new Function`, no strings assembled from character codes or base64.
- Storage and device access: no cookies, `localStorage`, `indexedDB`, clipboard, camera, microphone or location.
- Gambling mechanics: no slots, roulette, wagering or paid random rewards.
- Other people's characters, brands, logos or music.

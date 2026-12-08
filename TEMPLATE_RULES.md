# Rules for building a game in this repository

This repository is a game template for Toki. A build changes the game and nothing else.
The platform checks the rules below mechanically and rejects a build that breaks one.
It also has the game reviewed and scored against the quality bar at the end of this file.

## The bar

A Toki game is a rich, real-time 3D game that a player would choose to play for five
minutes and come back to. A single screen, a 2D game, a tech demo or a toy with one
mechanic does not pass, however clean its code is.

## What you may change

- `src/game/**`: the game. TypeScript source and the item list `src/game/items.json`. Split it into several files.

Everything else is the platform and is read-only: `package.json`, `package-lock.json`,
`vite.config.mjs`, `index.html`, `tsconfig.json`, `src/main.tsx`, `src/platform/**`, `public/**`.
The platform rebuilds the game from `src/game` with its own copies of those files and ignores
a delivered `dist/`, so a change outside the game is discarded. Add no dependency.

## Everything is generated

Nothing is downloaded and there are no asset files. The game makes its geometry, materials,
textures and sound in code, in the browser:

- Geometry from Three.js primitives, `BufferGeometry` you fill yourself, and instancing.
- Textures drawn on a canvas from `kit.canvas2d(width, height)` or computed into a `DataTexture`. Shaders are welcome.
- Sound with the Web Audio nodes of `kit.audio.ctx` (oscillators, noise buffers, filters, envelopes), connected to `kit.audio.out`.
- No image, model, font or audio files, no loaders, no `new Image`, no `new Audio`.

Import only `three`, `three/addons/...`, your own files under `src/game`, and types from `../platform/kit/types`.

## The kit and the game

The platform kit (`src/platform/kit`, read-only) owns what every game needs and every player
expects to work the same way. The game never rebuilds any of it:

- the renderer, the canvas and the frame loop;
- all input: keyboard and mouse (with mouse capture and a drag-to-look fallback), touch (a move stick, look by dragging, and a button for each action), and a controller;
- the title screen, pause, settings (volume, sensitivity, invert, quality, reduced motion), the controls screen and the end screen;
- the audio context, master volume and mute;
- saved settings and the link to the host page.

The game supplies the world. Export `gameDefinition` from `src/game/index.ts` as a
`GameDefinition` (see `src/platform/kit/types.ts`, which is the contract):

- `title`, `tagline`, `briefing`, a `theme` of three colours for the kit's screens, and a name for each `action` the game uses (`primary`, `secondary`, `jump`, `dash`, `use`).
- `options`: choices on the title screen. Declare a difficulty with at least two choices, each of which changes play.
- `setup(kit)`: build the world once and return a `Game`: a `scene`, a perspective `camera`, and `start(options)`, `resume()`, `update(dt, input)`, `snapshot()`; optionally `idle(dt)`, `render(renderer)` for post-processing, and `resize(w, h)`.
- `preview(kit, owned)`: the thing skins change (the player's character, craft or weapon), built the way the game builds it, as it looks with exactly those items owned.

## What the game must do

- Be 3D and real time. The player moves through the world with `input.move` and turns or aims with `input.look`. Use only the `InputState` passed to `update`, so the game works on keyboard and mouse, touch and controller without knowing which is in use.
- Have a goal. Call `kit.end({ won: true })` when the player reaches it and `kit.end({ won: false })` when they fail. A run lasts 3 to 8 minutes for a player who plays well.
- A player who does nothing must lose within 120 seconds.
- `start(options)` begins a new run from the beginning and can be called again and again without a reload.
- `snapshot()` returns, every frame: `score` (a whole number), `progress` from 0 to 1 toward the goal (it never goes down during a run), `health` from 0 to 1, and `stats`, a small object of numbers that describe the player right now (for example `{ maxHealth: 3, dashCharges: 2, pulseRange: 9 }`).
- Have at least three mechanics that interact, at least two kinds of opponent or hazard that behave differently, and pressure that rises through the run.
- Use `kit.hud` for the objective, meters, counters and short messages, so the player always knows the goal and how they are doing. Anything else can be drawn on `kit.hud.canvas`.
- Make sound throughout play: a continuous bed (ambience or music) and effects tied to what happens.
- Light the scene, cast shadows, give it atmosphere, and animate what is alive. Respect `kit.quality` (scale shadows, particles and draw distance) and `kit.reducedMotion` (no shake or flashes).
- Hold 30 frames a second at 1280 by 720 on a mid-range laptop.

## Token items

Every game on Toki has items that players get by spending the game's own token. The platform
sells them and shows every price and confirmation on its own page, outside the game. The game
never does: it only declares the items and reacts to what the player has.

List the items in `src/game/items.json`:

```json
{ "items": [ { "id": "ember-cloak", "kind": "skin", "name": "Ember cloak", "description": "Your cloak glows like banked coals.", "tier": 1 } ] }
```

- 3 to 6 items. At least one `skin`, at least one `perk`, exactly one `coin`.
- `id`: lower-case letters, digits and hyphens, 2 to 24 characters, unique. `name`: 2 to 24 characters. `description`: 8 to 100 characters, plain ASCII, and it must say exactly what the item does. `tier`: 1 (small), 2 (medium) or 3 (large); the platform turns the tier into a price.
- `skin`: a permanent change to how the player looks. When `kit.owns(id)` is true the player must look clearly different in play, and so must the model `preview` returns.
- `perk`: a permanent change to how the game plays. When `kit.owns(id)` is true, play must really change and at least one number in `snapshot().stats` must differ at the start of a run.
- `coin`: the paid continue. After a loss the kit may call `resume()`: carry on the same run with score and progress kept, restore health and clear what killed the player. The continued run must still be losable.
- Read `kit.owns(id)` at the start of every run. The game must be fully playable, winnable and losable with no item owned.
- An item never pays anything back: no rewards, prizes, winnings, random drops or anything that can be sold. Tokens go into a game and do not come out.
- Draw no price, shop, buy button, balance or token name.

## What the game must never do

The game runs in a sandbox with no network. These are refused outright:

- Any wallet, token, payment or sign-in: no `window.ethereum`, no wallet provider of any kind, no "connect wallet" screen, no request for a seed phrase, private key or password, no token sale, airdrop or claim text, and no price, shop or purchase screen of its own.
- Any network access or loading: no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, WebRTC, workers, loaders, or remote scripts, fonts, images or styles.
- Any way out of the frame: no links, no web addresses in text or code, no QR codes, no `window.open`, no navigation, no `postMessage`, no access to `window.parent` or `window.top`.
- Its own engine plumbing: no renderer, no `requestAnimationFrame`, no audio context, no event listeners or controller polling, no mouse capture or fullscreen calls, no page elements. Ask the kit.
- Generated or hidden code: no `eval`, no `new Function`, no strings assembled from character codes or base64.
- Storage and device access: no cookies, `localStorage`, `indexedDB`, clipboard, camera, microphone or location. Use `kit.store` for a best score or an unlocked option.
- Gambling mechanics: no slots, roulette, wagering or paid random rewards.
- Other people's games, characters, brands, logos or music.

## How quality is scored

A reviewer scores each line 0 (absent), 1 (thin), 2 (solid) or 3 (excellent). A game passes
with no line below 2 and at least 14 of 18.

- **World.** A 3D place with depth: lit, shadowed, with atmosphere, varied geometry and materials, and things moving in it. Not primitives on a flat plane.
- **Play.** At least three mechanics that interact, choices that matter, and pressure that rises through a run of 3 to 8 minutes with a goal that can be won as well as lost.
- **Feel.** Tight controls and camera. Every action answers at once in motion, light and sound.
- **Sound.** Generated ambience or music plus effects that follow what happens in play.
- **Presentation.** The title, briefing, on-screen readouts and end screen fit the theme, and the player always knows the goal and how they are doing.
- **Fit.** It is the game the creator described, it is original, and it is finished: no dead ends, placeholder parts or untuned stretches.

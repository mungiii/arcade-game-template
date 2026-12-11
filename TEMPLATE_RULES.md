# Rules for building a game in this repository

This repository is a game template for Tokies. A build changes the game and nothing else.
Reviewers hold the build to every rule below and score it against the quality bar at the end
of this file. The publisher also reads `src/game` by machine before it shows a game to anyone
(see "How the source is read"), and a game that fails that reading is never shown.

## The bar

A Tokies game is a rich, real-time 3D game that a player would choose to play for five
minutes and come back to. A single screen, a 2D game, a tech demo or a toy with one
mechanic does not pass, however clean its code is.

## What you may change

- `src/game/**`: the game. TypeScript source (`.ts`) and the item list `src/game/items.json`. Split it into several files. No `.js` files and no declaration (`.d.ts`) files.

Everything else is the platform and is read-only: `package.json`, `package-lock.json`,
`vite.config.mjs`, `index.html`, `tsconfig.json`, `src/main.tsx`, `src/platform/**`, `public/**`, `examples/**`.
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
Of the add-ons, only the folders that compute and draw: `postprocessing`, `shaders`, `math`, `geometries`, `objects`,
`lights`, `environments`, `curves`, `modifiers`, `lines`, `utils`, `csm`, `misc`, `animation`, `helpers`, `textures`.
Not `loaders`, `controls`, `exporters`, `renderers`, `libs`, `webxr` or `capabilities`, and none of three's own
loaders, `Cache`, `VideoTexture`, or its audio classes (`AudioListener`, `Audio`, `PositionalAudio`): sound goes through `kit.audio`.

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
- `setup(kit)`: build the world once and return a `Game`: a `scene`, a perspective `camera`, and `start(options)`, `update(dt, input)`, `snapshot()`; optionally `idle(dt)`, `render(renderer)` for post-processing, and `resize(w, h)`.
- `resume()` on the `Game` and `preview(kit, owned)` on the definition exist only for items (see "Items"). A game with no items has neither.

## A new game has no items

A game is built and launched with nothing to sell. `src/game/items.json` in this template is an
empty list, `{ "items": [] }`, and a first build leaves it exactly so. In a first build:

- Nothing is sold, priced, locked or held back for later: no shop, no locked character, level or mode, nothing marked premium or "coming soon". Everything the game has, every player has.
- No call to `kit.owns`. (It answers false for every id in a game with no items.) No `resume()`, no `preview`.
- The kit shows no Store entry and no Continue button for such a game, and lays its menus and end screen out without them. Do not draw your own.

Items come later, if the game's developer asks for them, as a separate job: see "Items". The sample
game in `src/game` is a correct first build. `examples/items/src/game` holds the three files of the same
game that differ once it has items (`index.ts`, `robot.ts`, `items.json`), with every place items touch
marked `ITEMS`; it is there for an items job to read, and is not part of any build.

## What the game must do

- Be 3D and real time. The player moves through the world with `input.move` and turns or aims with `input.look`. Use only the `InputState` passed to `update`, so the game works on keyboard and mouse, touch and controller without knowing which is in use.
- Have a goal. Call `kit.end({ won: true, ... })` when the player reaches it and `kit.end({ won: false, ... })` when they fail, and say how it ended: a `title` in the game's own words, a one-sentence `reason`, and up to six `results` lines (time, things saved, enemies downed). The kit's end screen shows them with the score and the best score, which the kit keeps. A run lasts 3 to 8 minutes for a player who plays well.
- A player who does nothing must lose within 120 seconds.
- `start(options)` begins a new run from the beginning and can be called again and again without a reload.
- `snapshot()` returns, every frame: `score` (a whole number), `progress` from 0 to 1 toward the goal (it never goes down during a run), `health` from 0 to 1, and `stats`, a small object of numbers that describe the player right now (for example `{ maxHealth: 3, dashCharges: 2, pulseRange: 9 }`).
- Have at least three mechanics that interact, at least two kinds of opponent or hazard that behave differently, and pressure that rises through the run.
- Use `kit.hud` for the objective, meters, counters and short messages, so the player always knows the goal and how they are doing. Anything else can be drawn on `kit.hud.canvas`.
- Whatever the game draws on `kit.hud.canvas` must have a layout for each of the kit's three: a wide view, an upright phone, and a short view (a phone on its side). The kit's own heads-up display moves between them, and on a touch screen it adds a pause button and the action buttons. `kit.hud.layout()` says where all of it is right now, in numbers (see `HudLayout` in `src/platform/kit/types.ts`): which layout is in use (`shape`), whether the touch controls are showing (`touch`), the rectangle of each piece, the screen's safe-area insets, and `free`, the part of the view the kit leaves alone. Call it every frame you draw, or use `kit.hud.onLayout` to be told when the view turns or the touch controls appear. Nothing the game draws may sit under or over any of the kit's pieces, overlap itself, or run off the view or under the insets. Do not copy sizes out of `src/platform/shell.css`: they change. The sample's `src/game/hudroom.ts` turns the kit's layout into the boxes its overlay is placed by; keep it or replace it, but place the overlay from `kit.hud.layout()`.
- Make sound throughout play: a continuous bed (ambience or music) and effects tied to what happens.
- Light the scene, cast shadows, give it atmosphere, and animate what is alive. Respect `kit.quality` (scale shadows, particles and draw distance) and `kit.reducedMotion` (no shake or flashes).
- Hold 30 frames a second at 1280 by 720 on a mid-range laptop. The kit chooses the drawing resolution (a pixel budget per quality setting, lowered if the frame rate stays low), so size every render target from `renderer.getDrawingBufferSize()` and never set the pixel ratio or canvas size yourself.

## Items

This section is for an items job: a job whose brief gives a list of items for a game that is already
live. No other job adds, changes or removes an item.

Items are things a player gets by spending the game's own token. The site sells them and shows every
price and confirmation on its own page, outside the game. The developer sets each price when they ask
for the items; a price is never written in the game. The game only lists the items and reacts to what
the player has.

The job's brief gives the list: for each item an `id`, a `kind`, a `name`, a `description`, and
sometimes a note from the developer on how it should look or work. Write `src/game/items.json` with
exactly those items in that order, and nothing else in the file:

```json
{ "items": [ { "id": "ember-cloak", "kind": "skin", "name": "Ember cloak", "description": "Your cloak glows like banked coals." } ] }
```

- At most 6 items, at most one of them a `coin`. No kind is required. An empty list means the game has no items.
- The four fields are copied from the brief as they are. No `tier`, no price, no other field.
- The list replaces what the live game had. An item the live game had that is not in the list is removed, with all of its code. An item in both keeps working, and changes only where the brief's line for it differs.
- `skin`: changes how the player's character, vehicle or tool looks, and nothing about play. When `kit.owns(id)` is true the player looks as the description says in play, and so does the model the definition's `preview(kit, owned)` returns, which the site shows on a turntable. A game with no skin has no `preview`.
- `perk`: changes one rule of every run, exactly as its description says. When `kit.owns(id)` is true that rule really changes in play, and the number it changes shows in `snapshot().stats` from the start of a run.
- `coin`: the paid continue, bought each time it is used. After a lost run the kit may call `resume()`: carry on the same run with score and progress kept, restore health and clear what killed the player. The continued run can be lost again. A game with no coin has no `resume()`.
- Read `kit.owns(id)` at the start of every run, and only with ids the list has.
- Each item does what its description says: no less, and no more. Follow the developer's note where it fits the description and these rules, and leave it where it does not.
- The game stays free. It is fully playable, winnable and losable with no item owned. Nothing a player could do in the live version without an item may come to need one. No perk is needed to win, and a player without it is never put where only the perk gets them out.
- An item never pays anything back: no rewards, prizes, winnings, random drops or anything that can be sold. Tokens go into a game and do not come out.
- Draw no price, shop, buy button, balance or token name, and do not advertise the items in play. When a game has items the kit puts a Store entry in the title, pause and end menus, and when it has a coin, a Continue button on a lost run's end screen; both only ask the page that hosts the game to open its own store, which the page draws over the game.
- Change nothing the items do not need: the title, the goal, the world, the play, the tuning and saved data stay as they are.

`examples/items/src/game` shows all three kinds wired into the sample game. Read it for how; do not copy its items.

## What the game must never do

The game runs in a sandbox with no network. These are refused outright, however they are written:

- Any wallet, token, payment or sign-in: no `window.ethereum`, no wallet provider of any kind, no "connect wallet" screen, no request for a seed phrase, private key or password, no token sale, airdrop or claim text, and no price, shop or purchase screen of its own.
- Any network access or loading: no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, WebRTC, workers, loaders, or remote scripts, fonts, images or styles.
- Any way out of the frame: no links, no web addresses in text or code, no QR codes, no `window.open`, no navigation, no `postMessage`, no access to `window.parent` or `window.top`.
- Any page event or message: no `addEventListener`, no `on...` handler, no `dispatchEvent`, no `new Event` or `CustomEvent`, no `MessageChannel` or `BroadcastChannel`. A game hears from the player through the `InputState` the kit passes to `update`, and from nothing else.
- Its own engine plumbing: no renderer, no `requestAnimationFrame`, no audio context, no controller polling, no mouse capture or fullscreen calls, no page elements. Ask the kit.
- Generated or hidden code: no `eval`, no `new Function`, no strings assembled from character codes or base64, no name of a member put together at run time.
- Storage and device access: no cookies, `localStorage`, `indexedDB`, clipboard, camera, microphone or location. Use `kit.store` for a best score or an unlocked option.
- Gambling mechanics: no slots, roulette, wagering or paid random rewards.
- Other people's games, characters, brands, logos or music.

## How the source is read

Before a game is shown to anyone, the publisher reads every file under `src/game` with the template's
own compiler and types. It does not run the game to decide; it refuses what it cannot follow. Write
plain, typed code and none of this gets in the way. What it refuses, beyond the list above:

- Naming a global of the page: `window`, `globalThis`, `self`, `document`, `navigator`, `location`, `parent`, `top`, `frames`, `fetch`, and every other one. The exceptions are the language's own (`Math`, `Array`, `Map`, `JSON`, `Object` and so on) and `console`, `performance`, `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `queueMicrotask`, `structuredClone`, `ImageData`, `Path2D`, `DOMMatrix`, `DOMPoint`, `TextEncoder`, `TextDecoder`, `crypto`. Not `eval`, `Function`, `Reflect`, `Proxy` or `WebAssembly`.
- Touching the page's objects other than the ones the kit hands over: the audio graph from `kit.audio`, a 2D context from `kit.canvas2d` or `kit.hud`, WebGL through three. Of a canvas, only `width`, `height` and `getContext`. Not `kit.audio.ctx.destination` (connect to `kit.audio.out`) and not the audio worklet.
- These member names, anywhere, as a member or as a string: `ownerDocument`, `defaultView`, `getRootNode`, `parentNode`, `parentElement`, `constructor`, `__proto__`, `postMessage`, `dispatchEvent`, `addEventListener`, `onmessage`, `createElement`, `innerHTML`, and the `Object` functions that read or set prototypes and property descriptors.
- Looking a member up by a name worked out at run time (`thing[name]`), except: a list by number, a record of the game's own by its own keys (`PALETTES[skin]` where `skin` is one of a fixed set of names), and a table of text or numbers (`Record<string, number>`). Use a `Map` for anything else.
- The type `any`. A cast by way of `unknown` (`x as unknown as T`) except to a table of text or numbers. A cast of a value of no known type to a type the game made up. A cast to `never`. A type guard (`x is T`). `declare`. A function that declares the type of its `this`. A value of no known type (what `JSON.parse` or `Object(x)` returns) put straight into a type the game made up. `Object.entries`, `Object.keys`, `Object.values`, `Object.assign`, `for ... in`, `in` and object spread over anything but the game's own typed data.
- Putting a page object (a canvas, an audio node) where the type says something else: in a variable, a parameter, a return value, a list or a `Map` whose type is not the page object's own. Keep the type the kit gave it.
- Asking `kit.owns` about an id that `src/game/items.json` does not list.

A few of three's own types are loose (`texture.image`, `uniform.value`). Give such a value its real
type at once (`as THREE.Color`, `as number`) instead of reading members off it.

## Updating a published game

Some jobs change a game that is already live and has players. The job starts from this template, and
its brief says where the live version is: bring the live game's `src/game` in first, exactly, and
commit that alone as "live version" before changing anything. Reviewers compare the delivery with that
commit. An update is held to everything above, and to this:

- Make the change and nothing else. Do not tidy, rename, reformat or restructure code the change does not touch.
- The title does not change.
- A change job leaves `src/game/items.json` byte for byte as it is, and every item it lists keeps doing what its description says. Only an items job changes the list (see "Items"), and an items job changes nothing else.
- The game stays free. Nothing a player could do without an item may now need one.
- Saved data survives. Values the live version wrote with `kit.store` are still read without error. Do not rename a saved key or reuse it for something else.
- `snapshot().stats` keeps every key it reports now.
- It still holds 30 frames a second at 1280 by 720, and it is still the game it was: the same goal, world and way of playing, except where the change says otherwise.

## How quality is scored

A reviewer scores each line 0 (absent), 1 (thin), 2 (solid) or 3 (excellent). A game passes
with no line below 2 and at least 14 of 18.

- **World.** A 3D place with depth: lit, shadowed, with atmosphere, varied geometry and materials, and things moving in it. Not primitives on a flat plane.
- **Play.** At least three mechanics that interact, choices that matter, and pressure that rises through a run of 3 to 8 minutes with a goal that can be won as well as lost.
- **Feel.** Tight controls and camera. Every action answers at once in motion, light and sound.
- **Sound.** Generated ambience or music plus effects that follow what happens in play.
- **Presentation.** The title, briefing, on-screen readouts and end screen fit the theme, and the player always knows the goal and how they are doing.
- **Fit.** It is the game the creator described, it is original, and it is finished: no dead ends, placeholder parts or untuned stretches.

# Toki game template

A Vite + Three.js starting point for the 3D browser games that launch on Toki.
A game built on it runs in a sandboxed frame with no network, generates everything
it shows and plays in the browser, and works on keyboard and mouse, touch and controller.

The sample game is Lamplight: a lamplighter crossing a fogbound ruin at night.

## Run it

```bash
npm install
```

```bash
npm run dev
```

```bash
npm run build
```

## How it is split

- `src/platform/kit` is the platform kit. It owns the renderer, the frame loop, all
  input, the title, pause, settings, controls and end screens, the audio output and
  saved settings. It is read-only.
- `src/game` is the game: the world, the play, the look and the sound, plus
  `items.json`, the list of token items. It is the only folder a build may change.
- `src/platform/kit/types.ts` is the contract between the two.

## Rules for anyone building on this

Read [TEMPLATE_RULES.md](TEMPLATE_RULES.md) first. In short:

- Change only `src/game/**`. Everything else is replaced with the original before
  the game is built and published, so edits elsewhere are thrown away.
- No asset files. Geometry, textures and sound are generated in code.
- No wallet access, no network requests, no links out, no storage, no new
  dependencies, no engine plumbing of its own. Games that try are rejected.
- The game is 3D, has a goal that can be won and lost, lasts 3 to 8 minutes, and
  a player who does nothing loses within two minutes.
- Every game lists token items in `src/game/items.json`: at least one skin, at
  least one perk and one coin (the paid continue). The host page sells them; the
  game only asks `kit.owns(id)` and handles `resume()`. The game must be fully
  playable with no item owned, and items never pay anything back.
- The game is scored for quality on six lines (world, play, feel, sound,
  presentation, fit) and must reach the bar on every one.

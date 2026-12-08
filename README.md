# Arcade game template

A small Vite + React + Phaser 3 starting point for single-player 2D browser games
that run inside a sandboxed frame.

The sample game is Star Dodge: catch stars, dodge rocks.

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

## Rules for anyone building on this

Read [TEMPLATE_RULES.md](TEMPLATE_RULES.md) first. In short:

- Change only `src/game/**` and `public/assets/**`. Everything else is replaced
  with the original before the game is built and published, so edits elsewhere
  are thrown away.
- The game talks to its host page only through `src/platform/sdk.ts`.
- No wallet access, no network requests, no links out, no storage, no new
  dependencies. Games that try are rejected.
- The game must start on one tap, work with keyboard and touch, be losable,
  show a score, and restart without a page reload.
- Every game lists token items in `src/game/items.json`: at least one skin, at
  least one perk and one coin (the paid continue). The host page sells them; the
  game only asks `platform.owns(id)` and handles `platform.onContinue`. The game
  must be fully playable with no item owned, and items never pay anything back.

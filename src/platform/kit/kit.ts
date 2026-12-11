// PROTECTED FILE. The platform kit: runs the game the definition in src/game
// describes. See ./types.ts for what the game provides and what it gets.
import * as THREE from 'three';
import { platform, connect, type GameSnapshot, type Phase } from '../sdk';
import { Input, ACTIONS, ACTION_KEYS, KEYBOARD_HELP } from './input';
import type { Action, Game, GameDefinition, Hud, HudLayout, Kit, Rect, RunOptions } from './types';
import catalog from '../../game/items.json';

// What this build sells: the item list in src/game/items.json, which a game is published with. A game
// launches with none. The kit shows a Store entry, offers a continue and answers owns() from this list,
// whatever the page around the game says: a build with no items has no Store button, no Continue
// button and no owned item.
// Read as unknown: the file is the game's, and the kit takes from it only what it checks here.
const listed: unknown = (catalog as { items?: unknown } | null)?.items;
const ITEMS = (Array.isArray(listed) ? (listed as Array<{ id?: unknown; kind?: unknown } | null>) : [])
  .filter((item): item is { id: string; kind: string } => !!item && typeof item.id === 'string' && typeof item.kind === 'string');
const LISTED = new Set(ITEMS.map((item) => item.id));
const HAS_COIN = ITEMS.some((item) => item.kind === 'coin');

type Quality = 'low' | 'medium' | 'high';
type Settings = { volume: number; sensitivity: number; invertY: boolean; quality: Quality; reducedMotion: boolean };
type Screen = 'title' | 'pause' | 'ended' | 'settings' | 'controls' | null;

const DEFAULTS: Settings = { volume: 0.8, sensitivity: 1, invertY: false, quality: 'high', reducedMotion: false };
const PIXEL_RATIO: Record<Quality, number> = { low: 1, medium: 1.5, high: 2 };
// The most pixels a game draws in a frame, by quality. A retina screen has four
// times the pixels of the same view at 1x, and games draw through multisampled
// float buffers with a glow pass, so drawing every one of them costs far more
// than it shows. The view is drawn at the largest pixel ratio that fits.
const PIXEL_BUDGET: Record<Quality, number> = { low: 1.0e6, medium: 1.6e6, high: 1.6e6 };

// Every string a game hands the kit to show a player is recorded here, so the
// platform's checks can read all of it wherever and whenever it was shown.
const shown = new Set<string>();
const note = (text: string): string => { if (text && shown.size < 4000) shown.add(text.slice(0, 300)); return text; };
Object.defineProperty(window, '__shownText', { value: () => [...shown], writable: false, configurable: false });

type Child = Node | string | null | false | undefined;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, children: Child[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'text') node.textContent = String(value);
    else if (key === 'onclick') node.addEventListener('click', value as EventListener);
    else if (key === 'oninput') node.addEventListener('input', value as EventListener);
    else if (value !== false && value !== null && value !== undefined) node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

export async function boot(definition: GameDefinition, root: HTMLElement): Promise<void> {
  await connect();

  // ---- saved settings and small saved values ------------------------------
  let settings: Settings = { ...DEFAULTS };
  let store: Record<string, string | number | boolean> = {};
  let best = 0;
  try {
    const saved = JSON.parse(platform.loadSaved() || '{}');
    if (saved && typeof saved === 'object') {
      const s = saved.settings || {};
      settings = {
        volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : DEFAULTS.volume,
        sensitivity: typeof s.sensitivity === 'number' ? Math.min(3, Math.max(0.2, s.sensitivity)) : DEFAULTS.sensitivity,
        invertY: s.invertY === true,
        quality: ['low', 'medium', 'high'].includes(s.quality) ? s.quality : DEFAULTS.quality,
        reducedMotion: typeof s.reducedMotion === 'boolean' ? s.reducedMotion : window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      };
      if (saved.store && typeof saved.store === 'object') store = saved.store;
      if (typeof saved.best === 'number' && Number.isFinite(saved.best)) best = Math.max(0, Math.floor(saved.best));
    }
  } catch { /* first visit or unreadable: defaults */ }
  const persist = () => platform.save(JSON.stringify({ settings, store, best }));

  const params = new URLSearchParams(window.location.search);
  const previewMode = params.has('preview');
  const still = params.has('still');

  // ---- the page ------------------------------------------------------------
  const view = h('canvas', { id: 'toki-view', tabindex: 0 });
  const hudCanvas = h('canvas', { id: 'toki-hud-canvas' });
  const objectiveEl = h('div', { class: 'toki-objective' });
  const metersEl = h('div', { class: 'toki-meters' });
  const countersEl = h('div', { class: 'toki-counters' });
  const sayEl = h('div', { class: 'toki-say', role: 'status' });
  const crosshairEl = h('div', { class: 'toki-crosshair', hidden: true });
  const sayRoomEl = h('div', { class: 'toki-say-room' }, [sayEl]);
  const hudEl = h('div', { id: 'toki-hud' }, [objectiveEl, metersEl, countersEl, sayRoomEl, crosshairEl]);
  const safeEl = h('div', { class: 'toki-safe' }); // its padding is the screen's safe-area insets, to be read as numbers
  const stickEl = h('div', { class: 'toki-stick', hidden: true }, [h('div', { class: 'toki-knob' })]);
  const touchButtons = h('div', { class: 'toki-touch-buttons', hidden: true });
  const pauseButton = h('button', { id: 'toki-pause-button', type: 'button', 'aria-label': 'Pause', text: 'II', hidden: true, onclick: () => pause() });
  const screenEl = h('div', { id: 'toki-screen', hidden: true });
  const shell = h('div', { id: 'toki-shell' }, [view, hudCanvas, hudEl, stickEl, touchButtons, pauseButton, screenEl, safeEl]);
  shell.style.setProperty('--accent', definition.theme.accent);
  shell.style.setProperty('--ink', definition.theme.ink);
  shell.style.setProperty('--surface', definition.theme.surface);
  root.replaceChildren(shell);
  document.title = definition.title;

  // ---- renderer and sound --------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: settings.quality !== 'low', powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = settings.quality !== 'low';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.info.autoReset = false; // counted per frame below, across every pass a game renders
  let resolutionScale = 1;
  // The frame rate before the first cut in resolution (0: no cut is being judged), and whether that cut
  // showed that pixels are not what holds the rate. See the frame loop.
  let rateBeforeCut = 0;
  let rateHeld = false;
  const applyPixelRatio = () => {
    const area = Math.max(1, (root.clientWidth || 1) * (root.clientHeight || 1));
    const fits = Math.sqrt(PIXEL_BUDGET[settings.quality] / area);
    const ratio = Math.min(window.devicePixelRatio || 1, PIXEL_RATIO[settings.quality], fits) * resolutionScale;
    if (Math.abs(ratio - renderer.getPixelRatio()) > 0.01) renderer.setPixelRatio(ratio);
  };
  applyPixelRatio();

  const ctx = new AudioContext();
  const master = ctx.createGain();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  master.gain.value = settings.volume;
  master.connect(analyser);
  analyser.connect(ctx.destination);
  const wave = new Float32Array(analyser.fftSize);
  let audioPeak = 0;

  // ---- HUD -----------------------------------------------------------------
  const meters = new Map<string, { row: HTMLElement; fill: HTMLElement }>();
  const counters = new Map<string, { row: HTMLElement; value: HTMLElement }>();
  let sayTimer = 0;
  // Where the HUD is, for the game's own drawing (Hud.layout). The game is told where the kit's pieces are,
  // in numbers, and is never handed them: every value is a fresh frozen object of numbers, measured here.
  let layoutNow: HudLayout | null = null; // null: something moved, so measure again when next asked
  let layoutTurned = false;               // the view or the touch controls changed: tell the listeners at the next frame
  const layoutListeners: Array<(layout: HudLayout) => void> = [];
  const measureLayout = (): HudLayout => {
    const frame = shell.getBoundingClientRect();
    const width = root.clientWidth || 1;
    const height = root.clientHeight || 1;
    const box = (el: HTMLElement): Rect | null => {
      const r = el.getBoundingClientRect(); // all zero for a piece that is hidden
      if (r.width < 1 || r.height < 1) return null;
      return Object.freeze({ left: Math.floor(r.left - frame.left), top: Math.floor(r.top - frame.top), right: Math.ceil(r.right - frame.left), bottom: Math.ceil(r.bottom - frame.top) });
    };
    const safe = window.getComputedStyle(safeEl);
    const edge = (value: string) => Math.max(0, Math.round(parseFloat(value) || 0));
    const inset = Object.freeze({ top: edge(safe.paddingTop), right: edge(safe.paddingRight), bottom: edge(safe.paddingBottom), left: edge(safe.paddingLeft) });
    const named = window.getComputedStyle(shell).getPropertyValue('--toki-shape').trim();
    const objective = box(objectiveEl);
    const metersBox = box(metersEl);
    const countersBox = box(countersEl);
    const say = box(sayRoomEl);
    const actions = box(touchButtons);
    const pauseBox = box(pauseButton);
    // The free part: what stands in the top half of the view pushes its top down, what stands in the bottom
    // half pushes its bottom up, and the action buttons take the side or the bottom, whichever costs less.
    let left = inset.left;
    let top = inset.top;
    let right = width - inset.right;
    let bottom = height - inset.bottom;
    for (const piece of [objective, pauseBox, countersBox, metersBox, say]) {
      if (!piece) continue;
      if (piece.top + piece.bottom < height) top = Math.max(top, piece.bottom); else bottom = Math.min(bottom, piece.top);
    }
    if (actions && actions.top < bottom && actions.bottom > top) {
      if ((actions.left - left) * (bottom - top) >= (right - left) * (actions.top - top)) right = Math.min(right, actions.left);
      else bottom = actions.top;
    }
    right = Math.max(left, right);
    bottom = Math.max(top, bottom);
    return Object.freeze({
      width, height,
      shape: named === 'upright' || named === 'short' ? named : 'wide',
      touch: !pauseButton.hidden,
      inset, objective, meters: metersBox, counters: countersBox, say, actions, pause: pauseBox,
      free: Object.freeze({ left, top, right, bottom }),
    });
  };
  const hud: Hud = {
    layout() { return (layoutNow ??= measureLayout()); },
    onLayout(listener) { if (typeof listener === 'function' && layoutListeners.length < 8) layoutListeners.push(listener); },
    objective(text) {
      if (objectiveEl.textContent !== text) layoutNow = null;
      objectiveEl.textContent = note(text);
      objectiveEl.hidden = !text;
    },
    meter(id, label, value) {
      let m = meters.get(id);
      if (value === null) { m?.row.remove(); meters.delete(id); layoutNow = null; return; }
      if (!m) {
        layoutNow = null;
        const fill = h('div', { class: 'toki-meter-fill' });
        const row = h('div', { class: 'toki-meter' }, [h('span', { text: note(label) }), h('div', { class: 'toki-meter-track' }, [fill])]);
        metersEl.append(row);
        m = { row, fill };
        meters.set(id, m);
      }
      m.fill.style.width = `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
    },
    counter(id, label, value) {
      let c = counters.get(id);
      if (value === null) { c?.row.remove(); counters.delete(id); layoutNow = null; return; }
      if (!c) {
        layoutNow = null;
        const valueEl = h('strong');
        const row = h('div', { class: 'toki-counter' }, [h('span', { text: note(label) }), valueEl]);
        countersEl.append(row);
        c = { row, value: valueEl };
        counters.set(id, c);
      }
      if (c.value.textContent !== value) {
        // The figures are all one width, so a value of the same length takes the same room.
        if ((c.value.textContent || '').length !== value.length) layoutNow = null;
        c.value.textContent = note(value);
      }
    },
    say(text, seconds = 4) {
      sayEl.textContent = note(text);
      sayEl.hidden = !text;
      layoutNow = null; // a notice of three lines or more is taller than the room kept for it
      window.clearTimeout(sayTimer);
      if (text) sayTimer = window.setTimeout(() => { sayEl.hidden = true; layoutNow = null; }, seconds * 1000);
    },
    crosshair(visible) { crosshairEl.hidden = !visible; },
    canvas: hudCanvas,
  };
  const clearHud = () => {
    hud.objective('');
    for (const id of [...meters.keys()]) hud.meter(id, '', null);
    for (const id of [...counters.keys()]) hud.counter(id, '', null);
    hud.say('');
    hud.crosshair(false);
    hudCanvas.getContext('2d')?.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
  };

  // ---- the kit handed to the game -----------------------------------------
  let phase: Phase = previewMode ? 'preview' : 'title';
  let wonLast = false;
  // What the game said about how the last run ended, cut to size, for the end screen.
  let lastResult: { title: string; reason: string; results: Array<{ label: string; value: string }>; newBest: boolean } = { title: '', reason: '', results: [], newBest: false };
  const short = (value: unknown, max: number): string => (typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const kit: Kit = {
    renderer,
    audio: { ctx, out: master },
    hud,
    owns: (id) => LISTED.has(id) && platform.owns(id),
    get quality() { return settings.quality; },
    get reducedMotion() { return settings.reducedMotion; },
    canvas2d(width, height) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.min(4096, Math.floor(width)));
      canvas.height = Math.max(1, Math.min(4096, Math.floor(height)));
      return canvas;
    },
    end(result) {
      if (phase !== 'playing') return;
      phase = 'ended';
      wonLast = !!result?.won;
      input.releaseAll();
      releasePointer();
      const score = Math.max(0, Math.floor(game.snapshot().score || 0));
      const results = (Array.isArray(result?.results) ? result.results : []).slice(0, 6)
        .map((line) => ({ label: short(line?.label, 24), value: short(line?.value, 24) }))
        .filter((line) => line.label && line.value);
      const newBest = score > best;
      if (newBest) { best = score; persist(); }
      lastResult = { title: short(result?.title, 40), reason: short(result?.reason, 160), results, newBest };
      platform.gameOver(score, wonLast);
      show('ended');
    },
    store: {
      get: (key) => store[key],
      set(key, value) {
        if (key.length > 32 || (Object.keys(store).length >= 16 && !(key in store))) return;
        store[key] = typeof value === 'string' ? value.slice(0, 120) : value;
        persist();
      },
    },
  };

  // ---- item preview: the thing skins change, on a turntable --------------
  if (previewMode) {
    const owned = (params.get('preview') || '').split(',').filter(Boolean);
    platform.setOwnedForPreview(owned);
    hudEl.hidden = true;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x191b21);
    scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x20222a, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(3, 5, 4);
    key.castShadow = true;
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fb7ff, 1.2);
    rim.position.set(-4, 2, -3);
    scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshStandardMaterial({ color: 0x24262e, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    // A game with no skin has no preview: the turntable stands empty.
    const subject = definition.preview ? definition.preview(kit, owned) : new THREE.Group();
    const box = new THREE.Box3().setFromObject(subject);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const scale = 1.5 / Math.max(size.x, size.y, size.z, 0.001);
    const pivot = new THREE.Group();
    subject.position.sub(centre);
    pivot.add(subject);
    pivot.scale.setScalar(scale);
    pivot.position.y = (size.y * scale) / 2 + 0.02;
    scene.add(pivot);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
    camera.position.set(2.1, 1.5, 2.6);
    camera.lookAt(0, 0.7, 0);
    const fit = () => {
      const w = root.clientWidth || 1;
      const hgt = root.clientHeight || 1;
      renderer.setSize(w, hgt, false);
      camera.aspect = w / hgt;
      camera.updateProjectionMatrix();
    };
    new ResizeObserver(fit).observe(root);
    fit();
    let frames = 0;
    const turn = (time: number) => {
      if (!still) pivot.rotation.y = time * 0.0006;
      renderer.info.reset();
      renderer.render(scene, camera);
      frames += 1;
      platform.report({
        phase: 'preview', score: 0, progress: 0, health: 1, stats: {}, tick: frames, runSeconds: 0, fps: 0,
        triangles: renderer.info.render.triangles, drawCalls: renderer.info.render.calls, shadows: true, audioPeak: 0,
        camera: [camera.position.x, camera.position.y, camera.position.z], yaw: 0, pitch: 0, device: 'keyboard',
      });
      if (frames === 3) platform.ready();
      window.requestAnimationFrame(turn);
    };
    window.requestAnimationFrame(turn);
    return;
  }

  // ---- input ---------------------------------------------------------------
  const declared = ACTIONS.filter((a) => typeof definition.actions[a] === 'string');
  const input = new Input({
    surface: view,
    sensitivity: () => settings.sensitivity,
    invertY: () => settings.invertY,
    onPause: () => { if (phase === 'playing') pause(); else if (phase === 'paused' && screen === 'pause') unpause(); },
    onTouch: () => { touchSeen = true; placeTouch(); },
    onStick: (stick) => {
      stickEl.hidden = !stick;
      if (!stick) return;
      stickEl.style.left = `${stick.x}px`;
      stickEl.style.top = `${stick.y}px`;
      (stickEl.firstElementChild as HTMLElement).style.transform = `translate(${stick.dx}px, ${stick.dy}px)`;
    },
  });
  for (const action of declared) {
    const button = h('button', { type: 'button', class: `toki-touch toki-touch-${action}`, text: note(definition.actions[action] as string) });
    const set = (held: boolean) => (event: Event) => { event.preventDefault(); input.setTouchAction(action, held); };
    button.addEventListener('pointerdown', set(true));
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, set(false));
    touchButtons.append(button);
  }
  let hadLock = false;
  const capturePointer = () => {
    if (input.device !== 'keyboard') return;
    try { const request = view.requestPointerLock() as unknown as Promise<void> | undefined; request?.catch?.(() => {}); } catch { /* drag-to-look still works */ }
  };
  const releasePointer = () => { if (document.pointerLockElement) document.exitPointerLock(); hadLock = false; };
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === view) hadLock = true;
    else if (hadLock && phase === 'playing') { hadLock = false; pause(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && phase === 'playing') pause(); });
  view.addEventListener('pointerdown', (e) => { window.focus(); if (phase === 'playing' && e.pointerType === 'mouse') capturePointer(); });

  // ---- the game ------------------------------------------------------------
  const game: Game = definition.setup(kit);
  const options: RunOptions = {};
  for (const option of definition.options || []) options[option.id] = option.choices[0]?.id ?? '';
  let tick = 0;
  let runSeconds = 0;

  const startRun = () => {
    clearHud();
    input.releaseAll();
    game.start({ ...options });
    tick = 0;
    runSeconds = 0;
    audioPeak = 0;
    phase = 'playing';
    show(null);
    void ctx.resume();
    platform.gameplayStart();
    capturePointer();
    // A new run is judged afresh: Safari stops holding a frame at 30 a second once the player has touched it.
    rateHeld = false;
    rateBeforeCut = 0;
  };
  const pause = () => {
    if (phase !== 'playing') return;
    phase = 'paused';
    input.releaseAll();
    releasePointer();
    void ctx.suspend();
    show('pause');
  };
  const unpause = () => {
    if (phase !== 'paused') return;
    phase = 'playing';
    show(null);
    void ctx.resume();
    capturePointer();
  };
  const toTitle = () => {
    clearHud();
    phase = 'title';
    void ctx.resume();
    show('title');
  };
  platform.onPause(() => pause());
  platform.onContinue(() => {
    if (phase !== 'ended' || wonLast || !HAS_COIN || !game.resume) return;
    input.releaseAll();
    game.resume();
    phase = 'playing';
    show(null);
    void ctx.resume();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Enter' || e.repeat) return;
    if (screen !== 'title' && screen !== 'ended' && screen !== 'pause') return;
    e.preventDefault(); // or the focused button would be clicked as well
    if (screen === 'pause') unpause(); else startRun();
  });

  // ---- screens -------------------------------------------------------------
  // A framed game may only take focus after the player has touched it.
  // Without scrolling to it: a screen taller than the view opens at its top, not at its first button.
  const focus = (target: HTMLElement | null) => { if (target && (window.parent === window || navigator.userActivation?.hasBeenActive)) target.focus({ preventScroll: true }); };
  let screen: Screen = null;
  // The touch controls belong to play. Left up under a menu they showed through its panel, on top of
  // its buttons (the end screen's Continue sat under an action button on a phone).
  let touchSeen = false;
  function placeTouch(): void {
    const on = touchSeen && screen === null;
    if (touchButtons.hidden === on) { layoutNow = null; layoutTurned = true; }
    touchButtons.hidden = !on;
    pauseButton.hidden = !on;
  }
  let backTo: Screen = 'title';
  const button = (id: string, label: string, onclick: () => void, primary = false) =>
    h('button', { id, type: 'button', class: primary ? 'toki-button toki-primary' : 'toki-button', text: label, onclick });
  const segmented = (label: string, choices: Array<{ id: string; label: string }>, current: () => string, pick: (id: string) => void) =>
    h('div', { class: 'toki-field' }, [
      h('span', { class: 'toki-label', text: label }),
      h('div', { class: 'toki-segmented', role: 'group', 'aria-label': label }, choices.map((choice) =>
        h('button', { type: 'button', class: 'toki-segment', 'aria-pressed': String(current() === choice.id), text: choice.label, onclick: () => { pick(choice.id); show(screen); } }))),
    ]);
  const slider = (label: string, min: number, max: number, step: number, value: number, change: (v: number) => void) => {
    const inputEl = h('input', { type: 'range', min, max, step, value, 'aria-label': label, oninput: () => { change(Number(inputEl.value)); persist(); } });
    return h('label', { class: 'toki-field' }, [h('span', { class: 'toki-label', text: label }), inputEl]);
  };
  const toggle = (label: string, value: boolean, change: (v: boolean) => void) => {
    const inputEl = h('input', { type: 'checkbox', 'aria-label': label, oninput: () => { change(inputEl.checked); persist(); } });
    inputEl.checked = value;
    return h('label', { class: 'toki-field toki-toggle' }, [h('span', { class: 'toki-label', text: label }), inputEl]);
  };

  // The store belongs to the host page, which draws it over the game and takes
  // every payment. The kit only asks for it to be opened.
  // A build that lists no items has nothing to sell, so it has no Store entry in any menu.
  const storeButton = () => (ITEMS.length > 0 && platform.hasStore() ? button('toki-store', 'Store', () => platform.openStore()) : null);

  function show(next: Screen): void {
    screen = next;
    placeTouch();
    screenEl.hidden = next === null;
    screenEl.dataset.screen = next ?? '';
    hudEl.hidden = phase !== 'playing' && phase !== 'paused';
    layoutNow = null;
    if (next === null) { screenEl.replaceChildren(); focus(view); return; }
    let panel: HTMLElement;
    if (next === 'title') {
      panel = h('div', { class: 'toki-panel toki-title' }, [
        h('h1', { text: note(definition.title) }),
        h('p', { class: 'toki-tagline', text: note(definition.tagline) }),
        h('p', { class: 'toki-briefing', text: note(definition.briefing) }),
        ...(definition.options || []).map((option) => segmented(note(option.label), option.choices.map((c) => ({ id: c.id, label: note(c.label) })), () => options[option.id], (id) => { options[option.id] = id; })),
        h('div', { class: 'toki-row' }, [
          button('toki-play', 'Play', startRun, true),
          storeButton(),
          button('toki-settings', 'Settings', () => { backTo = 'title'; show('settings'); }),
          button('toki-controls', 'Controls', () => { backTo = 'title'; show('controls'); }),
        ]),
      ]);
    } else if (next === 'pause') {
      panel = h('div', { class: 'toki-panel' }, [
        h('h2', { text: 'Paused' }),
        h('div', { class: 'toki-column' }, [
          button('toki-resume', 'Resume', unpause, true),
          storeButton(),
          button('toki-settings', 'Settings', () => { backTo = 'pause'; show('settings'); }),
          button('toki-controls', 'Controls', () => { backTo = 'pause'; show('controls'); }),
          button('toki-restart', 'Restart', startRun),
          button('toki-title', 'Quit to title', toTitle),
        ]),
      ]);
    } else if (next === 'ended') {
      // After a paid continue the same run ends again, so the score is read fresh.
      const score = Math.max(0, Math.floor(game.snapshot().score || 0));
      const number = (n: number) => n.toLocaleString('en-US');
      panel = h('div', { class: `toki-panel toki-ended ${wonLast ? 'toki-won' : 'toki-lost'}` }, [
        h('p', { class: 'toki-tagline', text: wonLast ? 'Run complete' : 'Run over' }),
        h('h2', { text: note(lastResult.title) || (wonLast ? 'You made it' : 'Not this time') }),
        lastResult.reason ? h('p', { class: 'toki-briefing', text: note(lastResult.reason) }) : null,
        h('div', { class: 'toki-scoreline' }, [
          h('div', { class: 'toki-score' }, [h('span', { class: 'toki-label', text: 'Score' }), h('strong', { text: number(score) })]),
          h('div', { class: 'toki-score toki-best' }, [h('span', { class: 'toki-label', text: lastResult.newBest ? 'New best' : 'Best' }), h('strong', { text: number(Math.max(best, score)) })]),
        ]),
        lastResult.results.length
          ? h('dl', { class: 'toki-results' }, lastResult.results.flatMap((line) => [h('dt', { text: note(line.label) }), h('dd', { text: note(line.value) })]))
          : null,
        h('div', { class: 'toki-row' }, [
          button('toki-again', 'Play again', startRun, true),
          !wonLast && HAS_COIN && !!game.resume && platform.hasContinue() ? button('toki-continue', 'Continue', () => platform.offerContinue()) : null,
          storeButton(),
          button('toki-title', 'Title', toTitle),
        ]),
      ]);
    } else if (next === 'settings') {
      panel = h('div', { class: 'toki-panel' }, [
        h('h2', { text: 'Settings' }),
        slider('Volume', 0, 1, 0.05, settings.volume, (v) => { settings.volume = v; master.gain.value = v; }),
        slider('Look sensitivity', 0.2, 3, 0.1, settings.sensitivity, (v) => { settings.sensitivity = v; }),
        toggle('Invert look up and down', settings.invertY, (v) => { settings.invertY = v; }),
        segmented('Quality', [{ id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }], () => settings.quality, (id) => {
          settings.quality = id as Quality;
          renderer.shadowMap.enabled = id !== 'low';
          resolutionScale = 1;
          rateHeld = false;
          rateBeforeCut = 0;
          applyPixelRatio();
          persist();
        }),
        toggle('Reduce motion', settings.reducedMotion, (v) => { settings.reducedMotion = v; }),
        h('div', { class: 'toki-row' }, [button('toki-back', 'Back', () => show(backTo), true)]),
      ]);
    } else {
      const rows: Array<[string, string, string]> = [
        ['Move', KEYBOARD_HELP[0][1], 'Left stick'],
        ['Look', KEYBOARD_HELP[1][1], 'Right stick'],
        ...declared.map((a): [string, string, string] => [definition.actions[a] as string, ACTION_KEYS[a].keyboard, ACTION_KEYS[a].controller]),
        ['Pause', 'Esc or P', 'Start'],
      ];
      panel = h('div', { class: 'toki-panel' }, [
        h('h2', { text: 'Controls' }),
        h('table', { class: 'toki-table' }, [
          h('thead', {}, [h('tr', {}, [h('th', { text: '' }), h('th', { text: 'Keyboard and mouse' }), h('th', { text: 'Controller' })])]),
          h('tbody', {}, rows.map(([name, keys, pad]) => h('tr', {}, [h('th', { text: name }), h('td', { text: keys }), h('td', { text: pad })]))),
        ]),
        h('p', { class: 'toki-hint', text: 'Touch: drag the left side of the screen to move and the right side to look. Buttons for the actions appear on the right.' }),
        h('p', { class: 'toki-hint', text: 'If the mouse is not captured, hold a mouse button and drag to look.' }),
        h('div', { class: 'toki-row' }, [button('toki-back', 'Back', () => show(backTo), true)]),
      ]);
    }
    screenEl.replaceChildren(panel);
    screenEl.scrollTop = 0;
    focus(panel.querySelector('.toki-primary') as HTMLElement | null);
  }

  // ---- size ----------------------------------------------------------------
  const fit = () => {
    const width = root.clientWidth || 1;
    const height = root.clientHeight || 1;
    applyPixelRatio();
    renderer.setSize(width, height, false);
    game.camera.aspect = width / height;
    game.camera.updateProjectionMatrix();
    hudCanvas.width = width;
    hudCanvas.height = height;
    layoutNow = null;
    layoutTurned = true;
    game.resize?.(width, height);
  };
  new ResizeObserver(fit).observe(root);
  fit();

  // ---- the frame loop ------------------------------------------------------
  const direction = new THREE.Vector3();
  const position = new THREE.Vector3();
  const frameTimes: number[] = [];
  let last = performance.now();
  let slowFor = 0;
  let frame = 0;
  const loop = (now: number) => {
    const elapsed = (now - last) / 1000;
    last = now;
    const dt = Math.min(Math.max(elapsed, 0), 1 / 20);
    frame += 1;

    if (layoutTurned) {
      layoutTurned = false;
      const now = hud.layout();
      for (const tell of layoutListeners) tell(now);
    }
    if (phase === 'playing') {
      input.beginFrame(dt);
      game.update(dt, input);
      tick += 1;
      runSeconds += dt;
    } else if (phase === 'title' || phase === 'ended') {
      game.idle?.(dt);
    }

    renderer.info.reset();
    if (game.render) game.render(renderer);
    else renderer.render(game.scene, game.camera);

    // Measurements the platform's checks read.
    // A long gap is a hidden tab or a stall, not the frame rate.
    const stalled = elapsed > 0.25;
    if (phase !== 'paused' && !stalled) {
      frameTimes.push(elapsed);
      if (frameTimes.length > 90) frameTimes.shift();
    }
    const mean = frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length);
    const fps = mean > 0 ? 1 / mean : 0;
    if (frame % 6 === 0 && ctx.state === 'running') {
      analyser.getFloatTimeDomainData(wave);
      let sum = 0;
      for (let i = 0; i < wave.length; i += 1) sum += wave[i] * wave[i];
      audioPeak = Math.max(audioPeak, Math.sqrt(sum / wave.length));
    }
    // Hold the frame rate: if it stays low, draw fewer pixels. Watched on the
    // title and end screens too, where the world is still being drawn.
    //
    // Unless fewer pixels buy no frames. A browser may hold the rate itself: an iPhone in Low Power
    // Mode draws 30 frames a second however little there is to draw, and Safari gives a frame the
    // player has not touched yet 30. So the first cut is a large one (half the pixels) and is judged:
    // if the rate did not rise, the picture is put back and left alone for the rest of the run.
    // Without this, every game on such a phone went to half resolution within fifteen seconds.
    if (stalled) slowFor = 0;
    else if (phase !== 'paused' && frameTimes.length >= 45 && !rateHeld) {
      if (rateBeforeCut > 0) {
        if (fps < rateBeforeCut * 1.1) { rateHeld = true; resolutionScale = 1; applyPixelRatio(); frameTimes.length = 0; }
        rateBeforeCut = 0;
        slowFor = 0;
      } else {
        slowFor = fps < 50 ? slowFor + elapsed : 0;
        if (slowFor > 1.5 && resolutionScale > 0.5) {
          const first = resolutionScale === 1;
          if (first) rateBeforeCut = fps;
          resolutionScale = Math.max(0.5, resolutionScale * (first ? 0.7 : 0.85));
          applyPixelRatio();
          slowFor = 0;
          frameTimes.length = 0;
        }
      }
    }

    const run = game.snapshot();
    game.camera.getWorldPosition(position);
    game.camera.getWorldDirection(direction);
    const report: GameSnapshot = {
      phase,
      score: Math.max(0, Math.floor(run.score || 0)),
      progress: Math.min(1, Math.max(0, run.progress || 0)),
      health: Math.min(1, Math.max(0, run.health ?? 1)),
      stats: run.stats || {},
      tick,
      runSeconds,
      fps,
      triangles: renderer.info.render.triangles,
      drawCalls: renderer.info.render.calls,
      shadows: renderer.shadowMap.enabled,
      audioPeak,
      camera: [position.x, position.y, position.z],
      yaw: Math.atan2(direction.x, direction.z),
      pitch: Math.asin(Math.max(-1, Math.min(1, direction.y))),
      device: input.device,
    };
    platform.report(report);
    if (frame === 2) platform.ready();
    window.requestAnimationFrame(loop);
  };
  show('title');
  window.requestAnimationFrame(loop);
}

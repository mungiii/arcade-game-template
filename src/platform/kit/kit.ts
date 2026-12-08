// PROTECTED FILE. The platform kit: runs the game the definition in src/game
// describes. See ./types.ts for what the game provides and what it gets.
import * as THREE from 'three';
import { platform, connect, type GameSnapshot, type Phase } from '../sdk';
import { Input, ACTIONS, ACTION_KEYS, KEYBOARD_HELP } from './input';
import type { Action, Game, GameDefinition, Hud, Kit, RunOptions } from './types';

type Quality = 'low' | 'medium' | 'high';
type Settings = { volume: number; sensitivity: number; invertY: boolean; quality: Quality; reducedMotion: boolean };
type Screen = 'title' | 'pause' | 'ended' | 'settings' | 'controls' | null;

const DEFAULTS: Settings = { volume: 0.8, sensitivity: 1, invertY: false, quality: 'high', reducedMotion: false };
const PIXEL_RATIO: Record<Quality, number> = { low: 1, medium: 1.5, high: 2 };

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
    }
  } catch { /* first visit or unreadable: defaults */ }
  const persist = () => platform.save(JSON.stringify({ settings, store }));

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
  const hudEl = h('div', { id: 'toki-hud' }, [objectiveEl, metersEl, countersEl, sayEl, crosshairEl]);
  const stickEl = h('div', { class: 'toki-stick', hidden: true }, [h('div', { class: 'toki-knob' })]);
  const touchButtons = h('div', { class: 'toki-touch-buttons', hidden: true });
  const pauseButton = h('button', { id: 'toki-pause-button', type: 'button', 'aria-label': 'Pause', text: 'II', hidden: true, onclick: () => pause() });
  const screenEl = h('div', { id: 'toki-screen', hidden: true });
  const shell = h('div', { id: 'toki-shell' }, [view, hudCanvas, hudEl, stickEl, touchButtons, pauseButton, screenEl]);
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
  const applyPixelRatio = () => renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_RATIO[settings.quality]) * resolutionScale);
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
  const hud: Hud = {
    objective(text) { objectiveEl.textContent = note(text); objectiveEl.hidden = !text; },
    meter(id, label, value) {
      let m = meters.get(id);
      if (value === null) { m?.row.remove(); meters.delete(id); return; }
      if (!m) {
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
      if (value === null) { c?.row.remove(); counters.delete(id); return; }
      if (!c) {
        const valueEl = h('strong');
        const row = h('div', { class: 'toki-counter' }, [h('span', { text: note(label) }), valueEl]);
        countersEl.append(row);
        c = { row, value: valueEl };
        counters.set(id, c);
      }
      if (c.value.textContent !== value) c.value.textContent = note(value);
    },
    say(text, seconds = 4) {
      sayEl.textContent = note(text);
      sayEl.hidden = !text;
      window.clearTimeout(sayTimer);
      if (text) sayTimer = window.setTimeout(() => { sayEl.hidden = true; }, seconds * 1000);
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
  const kit: Kit = {
    renderer,
    audio: { ctx, out: master },
    hud,
    owns: (id) => platform.owns(id),
    get quality() { return settings.quality; },
    get reducedMotion() { return settings.reducedMotion; },
    canvas2d(width, height) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.min(4096, Math.floor(width)));
      canvas.height = Math.max(1, Math.min(4096, Math.floor(height)));
      return canvas;
    },
    end({ won }) {
      if (phase !== 'playing') return;
      phase = 'ended';
      wonLast = !!won;
      input.releaseAll();
      releasePointer();
      const score = Math.max(0, Math.floor(game.snapshot().score || 0));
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
    const subject = definition.preview(kit, owned);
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
    onTouch: () => {
      touchButtons.hidden = false;
      pauseButton.hidden = false;
    },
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
  platform.onContinue(() => {
    if (phase !== 'ended' || wonLast) return;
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
  const focus = (target: HTMLElement | null) => { if (target && (window.parent === window || navigator.userActivation?.hasBeenActive)) target.focus(); };
  let screen: Screen = null;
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

  function show(next: Screen): void {
    screen = next;
    screenEl.hidden = next === null;
    screenEl.dataset.screen = next ?? '';
    hudEl.hidden = phase !== 'playing' && phase !== 'paused';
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
          button('toki-settings', 'Settings', () => { backTo = 'title'; show('settings'); }),
          button('toki-controls', 'Controls', () => { backTo = 'title'; show('controls'); }),
        ]),
      ]);
    } else if (next === 'pause') {
      panel = h('div', { class: 'toki-panel' }, [
        h('h2', { text: 'Paused' }),
        h('div', { class: 'toki-column' }, [
          button('toki-resume', 'Resume', unpause, true),
          button('toki-settings', 'Settings', () => { backTo = 'pause'; show('settings'); }),
          button('toki-controls', 'Controls', () => { backTo = 'pause'; show('controls'); }),
          button('toki-restart', 'Restart', startRun),
          button('toki-title', 'Quit to title', toTitle),
        ]),
      ]);
    } else if (next === 'ended') {
      const snapshot = game.snapshot();
      panel = h('div', { class: 'toki-panel' }, [
        h('h2', { text: wonLast ? 'Run complete' : 'Run over' }),
        h('p', { class: 'toki-score', text: `Score ${Math.max(0, Math.floor(snapshot.score || 0)).toLocaleString('en-US')}` }),
        h('div', { class: 'toki-row' }, [
          button('toki-again', 'Play again', startRun, true),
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
    focus(panel.querySelector('.toki-primary') as HTMLElement | null);
  }

  // ---- size ----------------------------------------------------------------
  const fit = () => {
    const width = root.clientWidth || 1;
    const height = root.clientHeight || 1;
    renderer.setSize(width, height, false);
    game.camera.aspect = width / height;
    game.camera.updateProjectionMatrix();
    hudCanvas.width = width;
    hudCanvas.height = height;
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
    if (phase !== 'paused') {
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
    // Hold the frame rate: if it stays low, render fewer pixels.
    if (phase === 'playing' && frameTimes.length >= 60) {
      slowFor = fps < 40 ? slowFor + elapsed : 0;
      if (slowFor > 3 && resolutionScale > 0.5) { resolutionScale -= 0.15; applyPixelRatio(); slowFor = 0; frameTimes.length = 0; }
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

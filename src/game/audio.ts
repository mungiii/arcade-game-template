// Every sound is made here from oscillators and noise: wind, a slow pad that
// warms as braziers are lit, fire, the robot's motor, and each effect.
// Everything connects to the kit's output, so volume and pause just work.
import type { Kit } from '../platform/kit/types';

export type SoundName = 'pulse' | 'empty' | 'dash' | 'ignite' | 'hiss' | 'die' | 'bite' | 'bell' | 'slam' | 'rumble' | 'wound' | 'win' | 'lose' | 'gate' | 'ready';

export interface SoundState {
  /** 0 to 1: how many braziers burn. */
  warmth: number;
  /** 0 to 1: how fast the robot is rolling. */
  speed: number;
  /** 0 to 1: how close the nearest burning brazier is. */
  fire: number;
  /** 0 to 1: how close the nearest wisp is. */
  danger: number;
}

export interface Sound {
  update(dt: number, state: SoundState): void;
  play(name: SoundName): void;
  /** The rising tone while a brazier is being lit. 0 stops it. */
  channel(progress: number): void;
}

const D = 146.83;
const semitone = (n: number): number => D * Math.pow(2, n / 12);
// Four slow chords over D: bare and cold. The warm notes are added as the garden lights up.
const CHORDS: number[][] = [[-12, -5, 0, 3], [-16, -9, -4, 3], [-14, -7, -2, 5], [-17, -10, -5, 2]];
const BRIGHT: number[][] = [[12, 15, 19, 24], [8, 12, 15, 20], [10, 14, 17, 22], [7, 11, 14, 19]];

export function createSound(kit: Kit): Sound {
  const { ctx, out } = kit.audio;
  const dry = ctx.createGain();
  dry.gain.value = 1;
  dry.connect(out);

  // A generated room: decaying noise.
  const seconds = 2.6;
  const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      const t = i / data.length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2);
    }
  }
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.32;
  reverb.connect(wet).connect(out);
  const send = ctx.createGain();
  send.gain.value = 1;
  send.connect(reverb);

  const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i += 1) noiseData[i] = Math.random() * 2 - 1;
  const noiseLoop = (): AudioBufferSourceNode => {
    const node = ctx.createBufferSource();
    node.buffer = noiseBuffer;
    node.loop = true;
    node.start();
    return node;
  };

  // Wind: two bands of noise that swell and shift.
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 420;
  windFilter.Q.value = 0.7;
  const windGain = ctx.createGain();
  windGain.gain.value = 0.12;
  noiseLoop().connect(windFilter).connect(windGain).connect(dry);
  windGain.connect(send);
  const lowFilter = ctx.createBiquadFilter();
  lowFilter.type = 'lowpass';
  lowFilter.frequency.value = 110;
  const lowGain = ctx.createGain();
  lowGain.gain.value = 0.22;
  noiseLoop().connect(lowFilter).connect(lowGain).connect(dry);

  // Pad: four voices, two detuned saws each, through one filter that opens with warmth.
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.value = 320;
  padFilter.Q.value = 0.8;
  const padGain = ctx.createGain();
  padGain.gain.value = 0.0;
  padFilter.connect(padGain).connect(dry);
  padGain.connect(send);
  const voices: OscillatorNode[][] = CHORDS[0].map((note) => [-5, 6].map((cents) => {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = semitone(note);
    osc.detune.value = cents;
    osc.connect(padFilter);
    osc.start();
    return osc;
  }));

  // Fire bed and the motor.
  const fireFilter = ctx.createBiquadFilter();
  fireFilter.type = 'bandpass';
  fireFilter.frequency.value = 900;
  fireFilter.Q.value = 0.4;
  const fireGain = ctx.createGain();
  fireGain.gain.value = 0;
  noiseLoop().connect(fireFilter).connect(fireGain).connect(dry);
  const motor = ctx.createOscillator();
  motor.type = 'sawtooth';
  motor.frequency.value = 52;
  const motorFilter = ctx.createBiquadFilter();
  motorFilter.type = 'lowpass';
  motorFilter.frequency.value = 340;
  const motorGain = ctx.createGain();
  motorGain.gain.value = 0;
  motor.connect(motorFilter).connect(motorGain).connect(dry);
  motor.start();

  // The lighting tone.
  const lightTone = ctx.createOscillator();
  lightTone.type = 'triangle';
  const lightGain = ctx.createGain();
  lightGain.gain.value = 0;
  lightTone.connect(lightGain).connect(dry);
  lightGain.connect(send);
  lightTone.start();

  // Heartbeat-like throb when something is close.
  const dread = ctx.createOscillator();
  dread.type = 'sine';
  dread.frequency.value = 49;
  const dreadGain = ctx.createGain();
  dreadGain.gain.value = 0;
  dread.connect(dreadGain).connect(dry);
  dread.start();

  const tone = (type: OscillatorType, from: number, to: number, start: number, length: number, peak: number, echo = 0.3, attack = 0.008) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(dry);
    if (echo > 0) { const e = ctx.createGain(); e.gain.value = echo; gain.connect(e).connect(send); }
    osc.start(start);
    osc.stop(start + length + 0.05);
  };
  const hush = (kind: BiquadFilterType, from: number, to: number, start: number, length: number, peak: number, echo = 0.2, attack = 0.01, q = 0.8) => {
    const node = ctx.createBufferSource();
    node.buffer = noiseBuffer;
    node.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = kind;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, start);
    if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, start + length);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    node.connect(filter).connect(gain).connect(dry);
    if (echo > 0) { const e = ctx.createGain(); e.gain.value = echo; gain.connect(e).connect(send); }
    node.start(start, Math.random());
    node.stop(start + length + 0.05);
  };

  let chord = 0;
  let chordAt = 0;
  let beatAt = 0;
  let crackleAt = 0;
  let clock = 0;
  let last: SoundState = { warmth: 0, speed: 0, fire: 0, danger: 0 };

  return {
    update(dt, state) {
      last = state;
      clock += dt;
      const now = ctx.currentTime;
      windFilter.frequency.setTargetAtTime(380 + Math.sin(clock * 0.11) * 160 + Math.sin(clock * 0.37) * 90, now, 0.4);
      windGain.gain.setTargetAtTime(0.1 + Math.sin(clock * 0.19) * 0.045 + Math.sin(clock * 0.53) * 0.02 - state.warmth * 0.03, now, 0.4);
      padFilter.frequency.setTargetAtTime(300 + state.warmth * 1500, now, 1.2);
      padGain.gain.setTargetAtTime(0.05 + state.warmth * 0.035, now, 1.5);
      fireGain.gain.setTargetAtTime(state.fire * 0.16, now, 0.3);
      motorGain.gain.setTargetAtTime(state.speed * 0.05, now, 0.08);
      motor.frequency.setTargetAtTime(50 + state.speed * 46, now, 0.1);
      dreadGain.gain.setTargetAtTime(state.danger * 0.22 * (0.55 + 0.45 * Math.sin(clock * 7.5)), now, 0.05);

      if (now >= chordAt) {
        chordAt = now + 9;
        chord = (chord + 1) % CHORDS.length;
        voices.forEach((pair, v) => pair.forEach((osc) => osc.frequency.setTargetAtTime(semitone(CHORDS[chord][v]), now, 1.4)));
      }
      // Plucked notes over the pad, more of them as the garden warms.
      if (beatAt < now - 1) beatAt = now;
      while (beatAt < now + 0.15) {
        if (Math.random() < 0.12 + last.warmth * 0.7) {
          const notes = BRIGHT[chord];
          const pick = notes[Math.floor(Math.random() * notes.length)] - (Math.random() < 0.3 ? 12 : 0);
          tone('triangle', semitone(pick), semitone(pick), beatAt, 1.6, 0.035 + last.warmth * 0.03, 0.9, 0.01);
        }
        beatAt += 0.6;
      }
      if (crackleAt < now - 1) crackleAt = now;
      while (crackleAt < now + 0.1) {
        if (last.fire > 0.05) hush('highpass', 1800 + Math.random() * 2500, 1800, crackleAt, 0.03 + Math.random() * 0.04, last.fire * (0.05 + Math.random() * 0.12), 0, 0.002);
        crackleAt += 0.04 + Math.random() * 0.22;
      }
    },
    channel(progress) {
      const now = ctx.currentTime;
      lightGain.gain.setTargetAtTime(progress > 0 ? 0.07 : 0, now, 0.04);
      lightTone.frequency.setTargetAtTime(semitone(12) * (1 + progress), now, 0.05);
    },
    play(name) {
      const now = ctx.currentTime + 0.005;
      if (name === 'pulse') {
        tone('sine', 190, 760, now, 0.5, 0.3, 0.6);
        tone('sine', 90, 40, now, 0.45, 0.4, 0.1);
        hush('bandpass', 900, 5200, now, 0.4, 0.22, 0.5);
      } else if (name === 'empty') {
        tone('square', 130, 100, now, 0.12, 0.05, 0);
      } else if (name === 'dash') {
        hush('bandpass', 500, 2600, now, 0.24, 0.3, 0.2, 0.02, 1.4);
      } else if (name === 'ignite') {
        hush('lowpass', 900, 160, now, 0.9, 0.6, 0.5, 0.03);
        tone('sine', 70, 45, now, 0.6, 0.45, 0.1);
        [0, 4, 7, 12, 16].forEach((n, i) => tone('triangle', semitone(n + 12), semitone(n + 12), now + 0.08 + i * 0.09, 1.8, 0.07, 1));
      } else if (name === 'hiss') {
        hush('highpass', 2400, 5200, now, 0.75, 0.16, 0.3, 0.5);
      } else if (name === 'die') {
        tone('sine', 640, 80, now, 0.42, 0.16, 0.6);
        hush('bandpass', 2400, 500, now, 0.35, 0.12, 0.4);
      } else if (name === 'bite') {
        tone('square', 120, 48, now, 0.26, 0.24, 0.2);
        hush('lowpass', 500, 120, now, 0.3, 0.5, 0.2);
      } else if (name === 'bell') {
        const partials: Array<[number, number, number]> = [[0.5, 0.3, 7], [1, 0.34, 6], [2, 0.2, 4.4], [2.76, 0.13, 3], [5.4, 0.07, 1.8], [8.9, 0.04, 1]];
        for (const [ratio, peak, length] of partials) tone('sine', D * ratio, D * ratio, now, length, peak, 0.7, 0.004);
        hush('bandpass', 2600, 2600, now, 0.08, 0.2, 0.4, 0.002);
      } else if (name === 'slam') {
        tone('sine', 82, 28, now, 0.9, 0.7, 0.3);
        hush('lowpass', 420, 80, now, 0.8, 0.7, 0.5);
      } else if (name === 'rumble') {
        tone('sawtooth', 36, 62, now, 1.4, 0.16, 0.3, 1.1);
      } else if (name === 'wound') {
        tone('sawtooth', 220, 60, now, 0.7, 0.14, 0.7);
        tone('sawtooth', 233, 55, now, 0.7, 0.12, 0.7);
        hush('bandpass', 1500, 300, now, 0.6, 0.2, 0.6);
      } else if (name === 'win') {
        [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => tone('triangle', semitone(n), semitone(n), now + i * 0.15, 2.4, 0.13, 1));
      } else if (name === 'lose') {
        [7, 3, 0, -5].forEach((n, i) => tone('triangle', semitone(n - 12), semitone(n - 12.4), now + i * 0.34, 1.8, 0.16, 0.9, 0.03));
      } else if (name === 'gate') {
        hush('lowpass', 150, 240, now, 2.8, 0.5, 0.4, 0.3);
        tone('sawtooth', 44, 58, now, 2.8, 0.1, 0.3, 0.4);
      } else if (name === 'ready') {
        tone('sine', semitone(19), semitone(19), now, 0.25, 0.04, 0.5);
      }
    },
  };
}

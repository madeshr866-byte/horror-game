import type { SoundId } from '@escape/shared';
import type { SoundBankEntry } from './types.js';

/**
 * Central SoundBank mapping every SoundId to bus, distance rolloff, and optional asset URL.
 * To replace any procedural sound with a real file later, add `url: '/audio/<file>.ogg'`.
 */
function sfx(
  id: SoundId,
  baseGain: number,
  maxDistance = 24,
  refDistance = 2.0,
  rolloffFactor = 1.2,
): SoundBankEntry {
  return { id, bus: 'sfx', baseGain, refDistance, maxDistance, rolloffFactor };
}

export const SOUND_BANK: Readonly<Record<SoundId, SoundBankEntry>> = {
  footstep_wood_walk: sfx('footstep_wood_walk', 0.28, 16, 1.5, 1.4),
  footstep_wood_sprint: sfx('footstep_wood_sprint', 0.48, 22, 2.0, 1.2),
  footstep_wood_crouch: sfx('footstep_wood_crouch', 0.08, 7, 1.0, 1.8),
  footstep_concrete_walk: sfx('footstep_concrete_walk', 0.26, 16, 1.5, 1.4),
  footstep_concrete_sprint: sfx('footstep_concrete_sprint', 0.46, 22, 2.0, 1.2),
  footstep_concrete_crouch: sfx('footstep_concrete_crouch', 0.07, 7, 1.0, 1.8),
  footstep_grass_walk: sfx('footstep_grass_walk', 0.22, 14, 1.5, 1.5),
  footstep_grass_sprint: sfx('footstep_grass_sprint', 0.4, 20, 2.0, 1.25),
  footstep_grass_crouch: sfx('footstep_grass_crouch', 0.06, 6, 1.0, 1.8),
  footstep_carpet_walk: sfx('footstep_carpet_walk', 0.16, 11, 1.2, 1.6),
  footstep_carpet_sprint: sfx('footstep_carpet_sprint', 0.3, 16, 1.8, 1.35),
  footstep_carpet_crouch: sfx('footstep_carpet_crouch', 0.04, 5, 1.0, 2.0),
  footstep_dirt_walk: sfx('footstep_dirt_walk', 0.25, 16, 1.5, 1.45),
  footstep_dirt_sprint: sfx('footstep_dirt_sprint', 0.44, 22, 2.0, 1.2),
  footstep_dirt_crouch: sfx('footstep_dirt_crouch', 0.07, 6, 1.0, 1.8),
  footstep_stone_walk: sfx('footstep_stone_walk', 0.3, 18, 1.6, 1.35),
  footstep_stone_sprint: sfx('footstep_stone_sprint', 0.5, 24, 2.1, 1.15),
  footstep_stone_crouch: sfx('footstep_stone_crouch', 0.08, 7, 1.0, 1.75),
  footstep_tile_walk: sfx('footstep_tile_walk', 0.27, 17, 1.5, 1.4),
  footstep_tile_sprint: sfx('footstep_tile_sprint', 0.47, 23, 2.0, 1.2),
  footstep_tile_crouch: sfx('footstep_tile_crouch', 0.07, 7, 1.0, 1.8),
  footstep_metal_walk: sfx('footstep_metal_walk', 0.34, 20, 1.7, 1.3),
  footstep_metal_sprint: sfx('footstep_metal_sprint', 0.56, 27, 2.2, 1.1),
  footstep_metal_crouch: sfx('footstep_metal_crouch', 0.1, 8, 1.1, 1.7),
  footstep_granny: sfx('footstep_granny', 0.72, 32, 3.0, 1.05),

  door_open: sfx('door_open', 0.48, 20, 2.0, 1.2),
  door_close: sfx('door_close', 0.45, 18, 2.0, 1.2),
  door_slam: sfx('door_slam', 0.85, 34, 3.0, 0.95),
  door_locked: sfx('door_locked', 0.42, 14, 1.5, 1.4),

  key_pickup: sfx('key_pickup', 0.45, 12, 1.5, 1.4),
  item_pickup: sfx('item_pickup', 0.38, 12, 1.5, 1.4),
  item_drop: sfx('item_drop', 0.78, 32, 2.5, 1.0),

  hide_enter: sfx('hide_enter', 0.34, 10, 1.5, 1.5),
  hide_exit: sfx('hide_exit', 0.32, 10, 1.5, 1.5),
  fuse_activate: sfx('fuse_activate', 0.65, 22, 2.0, 1.1),
  generator_start: sfx('generator_start', 0.72, 30, 3.0, 1.0),
  exit_unlock: sfx('exit_unlock', 0.7, 26, 2.5, 1.0),
  flashlight_toggle: sfx('flashlight_toggle', 0.28, 9, 1.2, 1.5),

  granny_mutter: sfx('granny_mutter', 0.45, 22, 2.2, 1.1),
  granny_hum: sfx('granny_hum', 0.42, 24, 2.5, 1.05),
  granny_screech: sfx('granny_screech', 0.92, 40, 4.0, 0.85),

  caught_hit: sfx('caught_hit', 0.98, 26, 3.0, 0.9),
  eliminated: sfx('eliminated', 0.85, 40, 6.0, 0.5),
  escape_success: sfx('escape_success', 0.72, 40, 6.0, 0.5),
  match_survivors_win: sfx('match_survivors_win', 0.68, 40, 10.0, 0.2),
  match_granny_win: sfx('match_granny_win', 0.72, 40, 10.0, 0.2),

  scent_pulse: sfx('scent_pulse', 0.62, 24, 3.0, 0.8),
  lunge: sfx('lunge', 0.74, 24, 2.5, 1.0),
  trap_place: sfx('trap_place', 0.56, 16, 2.0, 1.3),
  trap_trigger: sfx('trap_trigger', 0.88, 34, 3.0, 0.9),
  trap_disarm: sfx('trap_disarm', 0.44, 14, 1.8, 1.4),
  door_lock_cast: sfx('door_lock_cast', 0.64, 22, 2.0, 1.2),
  noise_maker_throw: sfx('noise_maker_throw', 0.48, 18, 2.0, 1.3),
  noise_maker_pop: sfx('noise_maker_pop', 0.9, 36, 3.5, 0.85),
  revive_done: sfx('revive_done', 0.64, 18, 2.0, 1.1),
};

export function createNoiseBuffer(ctx: BaseAudioContext, durationSec = 1.0): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function playNoiseBurst(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer,
  dest: AudioNode,
  startTime: number,
  duration: number,
  filterType: BiquadFilterType,
  freq: number,
  q: number,
  peakGain: number,
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, startTime);
  filter.Q.setValueAtTime(q, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.015, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter).connect(gain).connect(dest);
  src.start(startTime);
  src.stop(startTime + duration + 0.02);
}

function playTone(
  ctx: AudioContext,
  dest: AudioNode,
  startTime: number,
  duration: number,
  type: OscillatorType,
  startFreq: number,
  endFreq: number,
  peakGain: number,
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, startTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + Math.min(0.02, duration * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain).connect(dest);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.03);
}

export function synthesizeProceduralSound(
  ctx: AudioContext,
  noiseBuffer: AudioBuffer,
  soundId: SoundId,
  dest: AudioNode,
): void {
  const t = ctx.currentTime;
  const jitter = 0.92 + Math.random() * 0.16;

  if (soundId === 'footstep_granny') {
    playTone(ctx, dest, t, 0.22, 'sine', 96 * jitter, 38, 0.95);
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.14, 'lowpass', 360, 1.4, 0.55);
    return;
  }

  if (soundId.startsWith('footstep_wood_')) {
    playTone(ctx, dest, t, 0.09, 'triangle', 140 * jitter, 65, 0.55);
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.08, 'bandpass', 620 * jitter, 2.2, 0.35);
    return;
  }

  if (soundId.startsWith('footstep_concrete_')) {
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.06, 'highpass', 950 * jitter, 0.9, 0.45);
    playTone(ctx, dest, t, 0.05, 'sine', 110 * jitter, 52, 0.3);
    return;
  }

  if (soundId.startsWith('footstep_grass_')) {
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.14, 'bandpass', 1800 * jitter, 1.1, 0.42);
    return;
  }

  if (soundId.startsWith('footstep_carpet_')) {
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.11, 'lowpass', 420 * jitter, 0.8, 0.5);
    return;
  }

  if (soundId.startsWith('footstep_dirt_')) {
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.12, 'bandpass', 1100 * jitter, 1.4, 0.48);
    playTone(ctx, dest, t, 0.06, 'triangle', 95 * jitter, 46, 0.24);
    return;
  }

  if (soundId.startsWith('footstep_stone_')) {
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.055, 'highpass', 1400 * jitter, 1.2, 0.52);
    playTone(ctx, dest, t, 0.065, 'sine', 160 * jitter, 72, 0.34);
    return;
  }

  if (soundId.startsWith('footstep_tile_')) {
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.05, 'highpass', 1650 * jitter, 1.5, 0.48);
    playTone(ctx, dest, t, 0.045, 'triangle', 190 * jitter, 88, 0.28);
    return;
  }

  if (soundId.startsWith('footstep_metal_')) {
    // Hollow raised server-floor clang
    playTone(ctx, dest, t, 0.14, 'square', 235 * jitter, 118, 0.22);
    playTone(ctx, dest, t, 0.18, 'triangle', 340 * jitter, 165, 0.28);
    playNoiseBurst(ctx, noiseBuffer, dest, t, 0.06, 'bandpass', 2200 * jitter, 3.0, 0.36);
    return;
  }

  switch (soundId) {
    case 'door_open':
      playTone(ctx, dest, t, 0.42, 'sawtooth', 190 * jitter, 290, 0.14);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.22, 'bandpass', 780, 3.0, 0.25);
      break;
    case 'door_close':
      playTone(ctx, dest, t, 0.16, 'triangle', 125, 48, 0.65);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.1, 'lowpass', 520, 1.2, 0.45);
      break;
    case 'door_slam':
      playTone(ctx, dest, t, 0.32, 'square', 110, 28, 0.82);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.28, 'lowpass', 900, 0.7, 0.95);
      break;
    case 'door_locked':
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.07, 'bandpass', 1200, 4.0, 0.55);
      playNoiseBurst(ctx, noiseBuffer, dest, t + 0.1, 0.08, 'bandpass', 1050, 4.0, 0.48);
      break;
    case 'key_pickup':
      playTone(ctx, dest, t, 0.16, 'sine', 1480, 2120, 0.35);
      playTone(ctx, dest, t + 0.06, 0.22, 'triangle', 2280, 1980, 0.28);
      break;
    case 'item_pickup':
      playTone(ctx, dest, t, 0.12, 'triangle', 420, 680, 0.35);
      break;
    case 'item_drop':
      playTone(ctx, dest, t, 0.22, 'sawtooth', 260, 72, 0.55);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.2, 'bandpass', 1100, 1.5, 0.62);
      break;
    case 'hide_enter':
    case 'hide_exit':
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.22, 'bandpass', 640, 1.6, 0.38);
      playTone(ctx, dest, t, 0.16, 'sine', soundId === 'hide_enter' ? 180 : 120, soundId === 'hide_enter' ? 95 : 185, 0.25);
      break;
    case 'fuse_activate':
      playTone(ctx, dest, t, 0.38, 'sawtooth', 120, 360, 0.32);
      playTone(ctx, dest, t + 0.12, 0.32, 'sine', 520, 780, 0.28);
      break;
    case 'generator_start':
      playTone(ctx, dest, t, 0.9, 'sawtooth', 52, 118, 0.48);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.75, 'lowpass', 680, 1.2, 0.52);
      break;
    case 'exit_unlock':
      playTone(ctx, dest, t, 0.18, 'square', 380, 260, 0.35);
      playTone(ctx, dest, t + 0.14, 0.42, 'triangle', 523, 659, 0.4);
      break;
    case 'flashlight_toggle':
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.035, 'highpass', 2400, 1.0, 0.45);
      playTone(ctx, dest, t, 0.03, 'square', 920, 480, 0.22);
      break;
    case 'granny_mutter':
      playTone(ctx, dest, t, 0.55, 'sawtooth', 175 * jitter, 128 * jitter, 0.22);
      playTone(ctx, dest, t + 0.18, 0.45, 'triangle', 152 * jitter, 110, 0.18);
      break;
    case 'granny_hum':
      playTone(ctx, dest, t, 0.95, 'sine', 290 * jitter, 255 * jitter, 0.24);
      playTone(ctx, dest, t + 0.45, 0.85, 'triangle', 260 * jitter, 210, 0.16);
      break;
    case 'granny_screech':
      playTone(ctx, dest, t, 0.95, 'sawtooth', 620, 1180, 0.42);
      playTone(ctx, dest, t, 0.95, 'square', 655, 420, 0.3);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.78, 'bandpass', 1950, 2.8, 0.55);
      break;
    case 'caught_hit':
      playTone(ctx, dest, t, 0.75, 'sawtooth', 190, 42, 0.85);
      playTone(ctx, dest, t, 0.55, 'square', 890, 240, 0.45);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.45, 'bandpass', 1350, 1.1, 0.85);
      break;
    case 'eliminated':
      playTone(ctx, dest, t, 1.8, 'sawtooth', 135, 36, 0.65);
      playTone(ctx, dest, t + 0.08, 1.9, 'sine', 202, 52, 0.55);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 1.4, 'lowpass', 420, 1.6, 0.45);
      break;
    case 'escape_success':
      playTone(ctx, dest, t, 0.45, 'triangle', 440, 554, 0.35);
      playTone(ctx, dest, t + 0.18, 0.65, 'triangle', 554, 659, 0.35);
      playTone(ctx, dest, t + 0.34, 0.85, 'sine', 659, 880, 0.38);
      break;
    case 'match_survivors_win':
      playTone(ctx, dest, t, 1.2, 'triangle', 262, 330, 0.35);
      playTone(ctx, dest, t + 0.25, 1.2, 'triangle', 330, 392, 0.35);
      playTone(ctx, dest, t + 0.5, 1.4, 'sine', 523, 523, 0.38);
      break;
    case 'match_granny_win':
      playTone(ctx, dest, t, 1.5, 'sawtooth', 146, 98, 0.42);
      playTone(ctx, dest, t + 0.2, 1.5, 'triangle', 155, 73, 0.4);
      break;
    case 'scent_pulse':
      playTone(ctx, dest, t, 0.95, 'sine', 160, 420, 0.3);
      playTone(ctx, dest, t + 0.12, 1.1, 'triangle', 320, 140, 0.22);
      break;
    case 'lunge':
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.42, 'bandpass', 540, 1.4, 0.62);
      playTone(ctx, dest, t, 0.45, 'sawtooth', 180, 410, 0.32);
      break;
    case 'trap_place':
      playTone(ctx, dest, t, 0.11, 'square', 220, 95, 0.42);
      playNoiseBurst(ctx, noiseBuffer, dest, t + 0.04, 0.12, 'bandpass', 1800, 3.0, 0.4);
      break;
    case 'trap_trigger':
      playTone(ctx, dest, t, 0.18, 'sawtooth', 520, 88, 0.72);
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.22, 'highpass', 1600, 2.5, 0.78);
      break;
    case 'trap_disarm':
      playTone(ctx, dest, t, 0.09, 'triangle', 760, 420, 0.34);
      playTone(ctx, dest, t + 0.08, 0.09, 'triangle', 520, 680, 0.28);
      break;
    case 'door_lock_cast':
      playTone(ctx, dest, t, 0.24, 'square', 280, 140, 0.35);
      playTone(ctx, dest, t + 0.12, 0.26, 'sawtooth', 190, 90, 0.3);
      break;
    case 'noise_maker_throw':
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.18, 'bandpass', 950, 1.5, 0.4);
      break;
    case 'noise_maker_pop':
      playNoiseBurst(ctx, noiseBuffer, dest, t, 0.38, 'bandpass', 1700, 1.0, 0.85);
      playTone(ctx, dest, t, 0.32, 'square', 1100, 380, 0.45);
      playTone(ctx, dest, t + 0.08, 0.28, 'sawtooth', 880, 220, 0.38);
      break;
    case 'revive_done':
      playTone(ctx, dest, t, 0.22, 'triangle', 392, 523, 0.32);
      playTone(ctx, dest, t + 0.16, 0.36, 'sine', 523, 659, 0.35);
      break;
    default:
      break;
  }
}

export function playHeartbeatPulse(
  ctx: AudioContext,
  dest: AudioNode,
  volume: number,
): void {
  const t = ctx.currentTime;
  playTone(ctx, dest, t, 0.13, 'sine', 68, 34, volume * 0.9);
  playTone(ctx, dest, t + 0.16, 0.11, 'sine', 58, 30, volume * 0.62);
}

import type { SoundId } from '@escape/shared';

export type AudioBus = 'sfx' | 'music' | 'ambience';

export interface SoundBankEntry {
  id: SoundId;
  /** Optional asset path (e.g. '/audio/door_slam.ogg') to swap procedural audio later. */
  url?: string;
  bus: AudioBus;
  baseGain: number;
  refDistance: number;
  maxDistance: number;
  rolloffFactor: number;
}

export interface AudioBusVolumes {
  master: number;
  sfx: number;
  music: number;
  ambience: number;
}

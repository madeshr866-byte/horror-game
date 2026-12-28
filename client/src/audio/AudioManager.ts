import {
  type BlockoutBoxConfig,
  type GrannyAiState,
  MAX_ACTIVE_AUDIO_VOICES_DESKTOP,
  MAX_ACTIVE_AUDIO_VOICES_MOBILE,
  type MapId,
  type SoundId,
  type Vec2,
  computeHeartbeatParams,
  computeMusicLayerWeights,
  computeOcclusionAndAttenuation,
} from '@escape/shared';
import { DynamicMusicAndAmbience } from './ambienceAndMusic.js';
import {
  SOUND_BANK,
  createNoiseBuffer,
  playHeartbeatPulse,
  synthesizeProceduralSound,
} from './soundBank.js';
import type { AudioBusVolumes } from './types.js';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicAndAmbience: DynamicMusicAndAmbience | null = null;
  private readonly loadedBuffers = new Map<SoundId, AudioBuffer>();
  private maxVoices = MAX_ACTIVE_AUDIO_VOICES_DESKTOP;
  private activeVoices = 0;

  private volumes: AudioBusVolumes = {
    master: 0.8,
    sfx: 0.9,
    music: 0.65,
    ambience: 0.7,
  };

  private nextHeartbeatMs = 0;
  private currentMapId: MapId | null = null;

  setMobileMode(enabled: boolean): void {
    this.maxVoices = enabled
      ? MAX_ACTIVE_AUDIO_VOICES_MOBILE
      : MAX_ACTIVE_AUDIO_VOICES_DESKTOP;
  }

  private reserveVoice(durationMs = 550): boolean {
    if (this.activeVoices >= this.maxVoices) return false;
    this.activeVoices += 1;
    window.setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, durationMs);
    return true;
  }

  suspendForBackground(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  resumeFromBackground(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.masterGain = ctx.createGain();
      this.sfxGain = ctx.createGain();
      this.musicGain = ctx.createGain();
      this.ambienceGain = ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.ambienceGain.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      this.noiseBuffer = createNoiseBuffer(ctx, 1.4);
      this.musicAndAmbience = new DynamicMusicAndAmbience(
        ctx,
        this.musicGain,
        this.ambienceGain,
        this.noiseBuffer,
      );
      this.applyVolumes();
      this.musicAndAmbience.startMusicLayers();

      if (this.currentMapId) {
        this.musicAndAmbience.startMapAmbience(this.currentMapId);
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore resume rejection if triggered outside user gesture.
      });
    }
  }

  isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  setVolumes(volumes: AudioBusVolumes): void {
    this.volumes = { ...volumes };
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain || !this.ambienceGain) {
      return;
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.volumes.master, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.volumes.sfx, now, 0.04);
    this.musicGain.gain.setTargetAtTime(this.volumes.music, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(this.volumes.ambience, now, 0.04);
  }

  enterMatch(mapId: MapId): void {
    this.currentMapId = mapId;
    this.musicAndAmbience?.startMusicLayers();
    this.musicAndAmbience?.startMapAmbience(mapId);
  }

  setActiveRoom(roomId: string): void {
    this.musicAndAmbience?.setRoomAmbienceTint(roomId);
  }

  leaveMatch(): void {
    this.currentMapId = null;
    this.musicAndAmbience?.stopMapAmbience();
    this.musicAndAmbience?.updateMusicWeights({ ambient: 0.25, tension: 0, chase: 0 });
  }

  updateListener(
    posX: number,
    posY: number,
    posZ: number,
    forwardX: number,
    forwardY: number,
    forwardZ: number,
  ): void {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    if (listener.positionX) {
      const t = this.ctx.currentTime;
      listener.positionX.setValueAtTime(posX, t);
      listener.positionY.setValueAtTime(posY, t);
      listener.positionZ.setValueAtTime(posZ, t);
      listener.forwardX.setValueAtTime(forwardX, t);
      listener.forwardY.setValueAtTime(forwardY, t);
      listener.forwardZ.setValueAtTime(forwardZ, t);
      listener.upX.setValueAtTime(0, t);
      listener.upY.setValueAtTime(1, t);
      listener.upZ.setValueAtTime(0, t);
    }
  }

  updateFearAudio(
    nowMs: number,
    grannyDistance: number,
    aiState: GrannyAiState | 'player',
    isSurvivorAlive: boolean,
    isMatchActive: boolean,
  ): number {
    if (!this.ctx || !this.sfxGain) return 0;

    const music = computeMusicLayerWeights(grannyDistance, aiState, isMatchActive);
    this.musicAndAmbience?.updateMusicWeights(music);

    const hb = computeHeartbeatParams(grannyDistance, aiState, isSurvivorAlive);
    if (hb.active && nowMs >= this.nextHeartbeatMs) {
      playHeartbeatPulse(this.ctx, this.sfxGain, hb.volume * 0.55);
      const intervalMs = (60 / Math.max(40, hb.bpm)) * 1000;
      this.nextHeartbeatMs = nowMs + intervalMs;
    }

    return hb.active ? hb.volume : 0;
  }

  playGlobal(soundId: SoundId, volumeScale = 1): void {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;

    const entry = SOUND_BANK[soundId];
    const bus =
      entry.bus === 'music'
        ? this.musicGain
        : entry.bus === 'ambience'
          ? this.ambienceGain
          : this.sfxGain;
    if (!bus) return;

    const gain = this.ctx.createGain();
    gain.gain.value = entry.baseGain * volumeScale;
    gain.connect(bus);

    const customBuffer = this.loadedBuffers.get(soundId);
    if (customBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = customBuffer;
      src.connect(gain);
      src.start();
      return;
    }

    synthesizeProceduralSound(this.ctx, this.noiseBuffer, soundId, gain);
  }

  playPositional(
    soundId: SoundId,
    sourcePos: Vec2,
    sourceY: number,
    listenerPos: Vec2,
    colliders: readonly BlockoutBoxConfig[],
    volumeScale = 1,
  ): void {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;

    const entry = SOUND_BANK[soundId];
    const occ = computeOcclusionAndAttenuation(
      sourcePos,
      listenerPos,
      colliders,
      entry.maxDistance,
    );
    if (occ.gainFactor <= 0.01) return;

    if (!this.reserveVoice(450)) return;

    const panner = this.ctx.createPanner();
    panner.panningModel = this.maxVoices <= MAX_ACTIVE_AUDIO_VOICES_MOBILE ? 'equalpower' : 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = entry.refDistance;
    panner.maxDistance = entry.maxDistance;
    panner.rolloffFactor = entry.rolloffFactor;
    panner.positionX.value = sourcePos.x;
    panner.positionY.value = sourceY;
    panner.positionZ.value = sourcePos.z;

    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = occ.lowpassCutoffHz;

    const gain = this.ctx.createGain();
    gain.gain.value = entry.baseGain * occ.gainFactor * volumeScale;

    panner.connect(lowpass).connect(gain).connect(this.sfxGain);

    const customBuffer = this.loadedBuffers.get(soundId);
    if (customBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = customBuffer;
      src.connect(panner);
      src.start();
      return;
    }

    synthesizeProceduralSound(this.ctx, this.noiseBuffer, soundId, panner);
  }

  /**
   * Optional preloader for swapping any SoundBank entry to a real .mp3/.ogg asset.
   */
  async loadCustomAssets(): Promise<void> {
    if (!this.ctx) return;
    for (const entry of Object.values(SOUND_BANK)) {
      if (!entry.url) continue;
      try {
        const res = await fetch(entry.url);
        const buf = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(buf);
        this.loadedBuffers.set(entry.id, decoded);
      } catch {
        // Silently fall back to procedural sound if asset fails to load.
      }
    }
  }

  dispose(): void {
    this.musicAndAmbience?.dispose();
    this.musicAndAmbience = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

import type { MapId, MusicLayerWeights } from '@escape/shared';

interface ActiveAmbience {
  nodes: AudioNode[];
  timers: number[];
}

export class DynamicMusicAndAmbience {
  private readonly ctx: AudioContext;
  private readonly musicBus: AudioNode;
  private readonly ambienceBus: AudioNode;
  private readonly noiseBuffer: AudioBuffer;

  private ambientGain: GainNode | null = null;
  private tensionGain: GainNode | null = null;
  private chaseGain: GainNode | null = null;
  private musicNodes: AudioNode[] = [];
  private activeAmbience: ActiveAmbience | null = null;
  private pulseTimer: number | null = null;
  private readonly roomFilter: BiquadFilterNode;
  private readonly roomGain: GainNode;
  private lastRoomId = '';

  constructor(
    ctx: AudioContext,
    musicBus: AudioNode,
    ambienceBus: AudioNode,
    noiseBuffer: AudioBuffer,
  ) {
    this.ctx = ctx;
    this.musicBus = musicBus;
    this.ambienceBus = ambienceBus;
    this.noiseBuffer = noiseBuffer;
    this.roomFilter = ctx.createBiquadFilter();
    this.roomFilter.type = 'lowpass';
    this.roomFilter.frequency.value = 1200;
    this.roomGain = ctx.createGain();
    this.roomGain.gain.value = 1.0;
    this.roomFilter.connect(this.roomGain).connect(this.ambienceBus);
  }

  setRoomAmbienceTint(roomId: string): void {
    if (roomId === this.lastRoomId) return;
    this.lastRoomId = roomId;
    const now = this.ctx.currentTime;
    let freq = 1200;
    let gainVal = 1.0;
    if (roomId === 'front_porch' || roomId === 'back_door') {
      freq = 2200;
      gainVal = 1.15;
    } else if (roomId === 'garage') {
      freq = 480;
      gainVal = 1.1;
    } else if (roomId === 'laundry') {
      freq = 640;
      gainVal = 1.05;
    } else if (roomId === 'bathroom') {
      freq = 1650;
      gainVal = 0.88;
    } else if (roomId === 'bedroom_1' || roomId === 'bedroom_2') {
      freq = 860;
      gainVal = 0.85;
    } else if (roomId === 'forest_shack') {
      freq = 780;
      gainVal = 0.72;
    } else if (roomId.startsWith('forest_')) {
      freq = 2800;
      gainVal = 1.05;
    } else if (roomId === 'office_server') {
      freq = 2600;
      gainVal = 1.35;
    } else if (roomId === 'office_restrooms' || roomId === 'office_copier') {
      freq = 1750;
      gainVal = 0.95;
    } else if (roomId.startsWith('office_')) {
      freq = 1350;
      gainVal = 1.0;
    }
    this.roomFilter.frequency.setTargetAtTime(freq, now, 0.35);
    this.roomGain.gain.setTargetAtTime(gainVal, now, 0.35);
  }

  startMusicLayers(): void {
    if (this.musicNodes.length > 0) return;

    this.ambientGain = this.ctx.createGain();
    this.tensionGain = this.ctx.createGain();
    this.chaseGain = this.ctx.createGain();
    this.ambientGain.gain.value = 0.0001;
    this.tensionGain.gain.value = 0.0001;
    this.chaseGain.gain.value = 0.0001;

    this.ambientGain.connect(this.musicBus);
    this.tensionGain.connect(this.musicBus);
    this.chaseGain.connect(this.musicBus);

    // Ambient drone bed
    const ambOsc1 = this.ctx.createOscillator();
    ambOsc1.type = 'sine';
    ambOsc1.frequency.value = 55;
    const ambOsc2 = this.ctx.createOscillator();
    ambOsc2.type = 'triangle';
    ambOsc2.frequency.value = 82.4;
    const ambFilter = this.ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 180;
    ambOsc1.connect(ambFilter);
    ambOsc2.connect(ambFilter);
    ambFilter.connect(this.ambientGain);
    ambOsc1.start();
    ambOsc2.start();

    // Tension dissonant bowed layer
    const tenOsc1 = this.ctx.createOscillator();
    tenOsc1.type = 'sawtooth';
    tenOsc1.frequency.value = 110;
    const tenOsc2 = this.ctx.createOscillator();
    tenOsc2.type = 'sawtooth';
    tenOsc2.frequency.value = 116.5; // minor second tension
    const tenFilter = this.ctx.createBiquadFilter();
    tenFilter.type = 'lowpass';
    tenFilter.frequency.value = 340;
    tenOsc1.connect(tenFilter);
    tenOsc2.connect(tenFilter);
    tenFilter.connect(this.tensionGain);
    tenOsc1.start();
    tenOsc2.start();

    // Chase frantic tremolo pulse layer
    const chaseOsc = this.ctx.createOscillator();
    chaseOsc.type = 'sawtooth';
    chaseOsc.frequency.value = 146.8;
    const chaseFilter = this.ctx.createBiquadFilter();
    chaseFilter.type = 'bandpass';
    chaseFilter.frequency.value = 620;
    const chaseLfo = this.ctx.createOscillator();
    chaseLfo.frequency.value = 6.5;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.28;
    const chaseModGain = this.ctx.createGain();
    chaseModGain.gain.value = 0.36;
    chaseLfo.connect(lfoGain).connect(chaseModGain.gain);
    chaseOsc.connect(chaseFilter).connect(chaseModGain).connect(this.chaseGain);
    chaseOsc.start();
    chaseLfo.start();

    this.musicNodes.push(ambOsc1, ambOsc2, tenOsc1, tenOsc2, chaseOsc, chaseLfo);
  }

  updateMusicWeights(weights: MusicLayerWeights): void {
    const now = this.ctx.currentTime;
    this.ambientGain?.gain.setTargetAtTime(weights.ambient * 0.22, now, 0.45);
    this.tensionGain?.gain.setTargetAtTime(weights.tension * 0.14, now, 0.38);
    this.chaseGain?.gain.setTargetAtTime(weights.chase * 0.24, now, 0.22);
  }

  startMapAmbience(mapId: MapId): void {
    this.stopMapAmbience();

    const nodes: AudioNode[] = [];
    const timers: number[] = [];

    const startNoiseLoop = (filterType: BiquadFilterType, freq: number, q: number, gainVal: number): void => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = this.ctx.createGain();
      gain.gain.value = gainVal;
      src.connect(filter).connect(gain).connect(this.roomFilter);
      src.start();
      nodes.push(src);
    };

    const startHum = (freq: number, gainVal: number, type: OscillatorType = 'sine'): void => {
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      gain.gain.value = gainVal;
      osc.connect(gain).connect(this.roomFilter);
      osc.start();
      nodes.push(osc);
    };

    const triggerShortTone = (freq: number, endFreq: number, dur: number, gainVal: number, type: OscillatorType = 'sine'): void => {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(gainVal, t + Math.min(0.02, dur * 0.2));
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.roomFilter);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };

    if (mapId === 'apartment') {
      // Hum, distant TV static, occasional pipe knock
      startHum(60, 0.06, 'sine');
      startNoiseLoop('bandpass', 420, 1.5, 0.045);
      timers.push(
        window.setInterval(() => {
          triggerShortTone(180 + Math.random() * 60, 90, 0.14, 0.08, 'triangle');
        }, 4800),
      );
    } else if (mapId === 'house') {
      // Steady grandfather clock tick-tock and occasional wood creaks
      let tickFlip = false;
      timers.push(
        window.setInterval(() => {
          tickFlip = !tickFlip;
          triggerShortTone(tickFlip ? 820 : 660, 320, 0.035, 0.045, 'triangle');
        }, 1000),
        window.setInterval(() => {
          triggerShortTone(190, 115, 0.45, 0.07, 'sawtooth');
        }, 6200),
      );
      startNoiseLoop('lowpass', 240, 0.9, 0.028);
    } else if (mapId === 'forest') {
      // Wind bed, rhythmic crickets, occasional owl hoot, and distant branch snaps
      startNoiseLoop('bandpass', 520, 0.6, 0.085);
      timers.push(
        window.setInterval(() => {
          triggerShortTone(4150, 3980, 0.055, 0.018, 'sine');
          window.setTimeout(() => {
            triggerShortTone(4220, 4050, 0.055, 0.016, 'sine');
          }, 90);
        }, 2100),
        window.setInterval(() => {
          triggerShortTone(420, 340, 0.42, 0.045, 'sine');
          window.setTimeout(() => {
            triggerShortTone(360, 290, 0.52, 0.04, 'sine');
          }, 480);
        }, 9000),
        window.setInterval(() => {
          // Distant woody branch snap (double crack burst)
          if (Math.random() < 0.35) return;
          triggerShortTone(1450 + Math.random() * 450, 320, 0.055, 0.042, 'square');
          window.setTimeout(() => {
            triggerShortTone(920 + Math.random() * 280, 190, 0.075, 0.028, 'sawtooth');
          }, 55 + Math.floor(Math.random() * 70));
        }, 7400),
      );
    } else {
      // Office: fluorescent 120 Hz buzz + HVAC air bed + distant printer + faint elevator chime
      startHum(120, 0.032, 'sawtooth');
      startNoiseLoop('lowpass', 360, 0.7, 0.068);
      timers.push(
        window.setInterval(() => {
          // Distant dot-matrix / laser printer feed sweeps
          if (Math.random() < 0.3) return;
          triggerShortTone(940 + Math.random() * 140, 880, 0.22, 0.018, 'sawtooth');
          window.setTimeout(() => {
            triggerShortTone(1120, 960, 0.16, 0.015, 'triangle');
          }, 260);
        }, 8500),
        window.setInterval(() => {
          // Faint distant service-elevator ding
          if (Math.random() < 0.5) return;
          triggerShortTone(1046, 1040, 0.55, 0.016, 'sine');
          window.setTimeout(() => {
            triggerShortTone(784, 780, 0.75, 0.014, 'sine');
          }, 420);
        }, 16000),
      );
    }

    this.activeAmbience = { nodes, timers };
  }

  stopMapAmbience(): void {
    if (!this.activeAmbience) return;
    for (const timer of this.activeAmbience.timers) {
      window.clearInterval(timer);
    }
    for (const node of this.activeAmbience.nodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped audio nodes.
      }
    }
    this.activeAmbience = null;
  }

  dispose(): void {
    this.stopMapAmbience();
    if (this.pulseTimer !== null) {
      window.clearInterval(this.pulseTimer);
      this.pulseTimer = null;
    }
    for (const node of this.musicNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped audio nodes.
      }
    }
    this.musicNodes = [];
    this.ambientGain?.disconnect();
    this.tensionGain?.disconnect();
    this.chaseGain?.disconnect();
  }
}

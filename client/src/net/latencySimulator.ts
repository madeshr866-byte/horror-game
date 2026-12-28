export interface LatencySimConfig {
  enabled: boolean;
  delayMs: number;
  jitterMs: number;
  lossRate: number;
}

const DEFAULT_CONFIG: LatencySimConfig = {
  enabled: false,
  delayMs: 150,
  jitterMs: 25,
  lossRate: 0.05,
};

/**
 * Dev-only artificial latency, jitter, and packet-loss simulator.
 * In production builds (import.meta.env.DEV === false), every method is a no-op
 * and send callbacks execute synchronously without delay or drop.
 */
class LatencySimulator {
  private config: LatencySimConfig = { ...DEFAULT_CONFIG };
  private droppedOutbound = 0;

  getConfig(): LatencySimConfig {
    return { ...this.config };
  }

  getDroppedOutbound(): number {
    return this.droppedOutbound;
  }

  setConfig(partial: Partial<LatencySimConfig>): void {
    if (!import.meta.env.DEV) return;
    this.config = {
      enabled: partial.enabled ?? this.config.enabled,
      delayMs: Math.max(0, Math.min(1000, partial.delayMs ?? this.config.delayMs)),
      jitterMs: Math.max(0, Math.min(300, partial.jitterMs ?? this.config.jitterMs)),
      lossRate: Math.max(0, Math.min(0.8, partial.lossRate ?? this.config.lossRate)),
    };
  }

  togglePreset150Loss5(): LatencySimConfig {
    if (!import.meta.env.DEV) return { ...DEFAULT_CONFIG, enabled: false };
    this.config = {
      enabled: !this.config.enabled,
      delayMs: 150,
      jitterMs: 25,
      lossRate: 0.05,
    };
    return this.getConfig();
  }

  scheduleSend(sendFn: () => void, allowDrop = true): void {
    if (!import.meta.env.DEV || !this.config.enabled) {
      sendFn();
      return;
    }
    if (allowDrop && Math.random() < this.config.lossRate) {
      this.droppedOutbound += 1;
      return;
    }
    const jitter = (Math.random() * 2 - 1) * this.config.jitterMs;
    const waitMs = Math.max(0, Math.round(this.config.delayMs + jitter));
    if (waitMs <= 0) {
      sendFn();
      return;
    }
    window.setTimeout(sendFn, waitMs);
  }

  shouldDropInbound(): boolean {
    if (!import.meta.env.DEV || !this.config.enabled) {
      return false;
    }
    return Math.random() < this.config.lossRate;
  }
}

export const latencySimulator = new LatencySimulator();

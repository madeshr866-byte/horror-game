import {
  INTERPOLATION_DELAY_MS,
  MAX_SNAPSHOT_BUFFER_SIZE,
  lerp,
  lerpAngle,
} from '@escape/shared';

export interface EntityPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

interface TimedSnapshot extends EntityPose {
  localTimeMs: number;
}

const SNAP_TELEPORT_DISTANCE = 4.0;

export interface SnapshotBufferStats {
  bufferSize: number;
  snapshotAgeMs: number;
  interpolationDelayMs: number;
}

/**
 * Timestamped snapshot buffer for smooth remote entity interpolation.
 * Renders remote entities slightly behind real time so movement stays fluid at 20 Hz.
 */
export class SnapshotBuffer {
  private readonly tracks = new Map<string, TimedSnapshot[]>();
  private interpolationDelayMs: number;
  private lastPushTimeMs = 0;

  constructor(interpolationDelayMs: number = INTERPOLATION_DELAY_MS) {
    this.interpolationDelayMs = Math.max(0, interpolationDelayMs);
  }

  setInterpolationDelayMs(delayMs: number): void {
    this.interpolationDelayMs = Math.max(0, delayMs);
  }

  getInterpolationDelayMs(): number {
    return this.interpolationDelayMs;
  }

  push(entityId: string, pose: EntityPose, localTimeMs: number): void {
    if (localTimeMs > this.lastPushTimeMs) {
      this.lastPushTimeMs = localTimeMs;
    }
    let list = this.tracks.get(entityId);
    if (!list) {
      list = [];
      this.tracks.set(entityId, list);
    }

    const last = list[list.length - 1];
    if (last && localTimeMs <= last.localTimeMs) {
      last.x = pose.x;
      last.y = pose.y;
      last.z = pose.z;
      last.yaw = pose.yaw;
      last.pitch = pose.pitch;
      return;
    }

    list.push({
      x: pose.x,
      y: pose.y,
      z: pose.z,
      yaw: pose.yaw,
      pitch: pose.pitch,
      localTimeMs,
    });

    if (list.length > MAX_SNAPSHOT_BUFFER_SIZE) {
      list.shift();
    }
  }

  sample(entityId: string, nowMs: number): EntityPose | null {
    const list = this.tracks.get(entityId);
    if (!list || list.length === 0) return null;

    const latest = list[list.length - 1]!;
    if (list.length === 1) {
      return {
        x: latest.x,
        y: latest.y,
        z: latest.z,
        yaw: latest.yaw,
        pitch: latest.pitch,
      };
    }

    const renderTime = nowMs - this.interpolationDelayMs;
    const oldest = list[0]!;

    if (renderTime <= oldest.localTimeMs) {
      return {
        x: oldest.x,
        y: oldest.y,
        z: oldest.z,
        yaw: oldest.yaw,
        pitch: oldest.pitch,
      };
    }

    if (renderTime >= latest.localTimeMs) {
      return {
        x: latest.x,
        y: latest.y,
        z: latest.z,
        yaw: latest.yaw,
        pitch: latest.pitch,
      };
    }

    for (let i = list.length - 2; i >= 0; i -= 1) {
      const a = list[i]!;
      const b = list[i + 1]!;
      if (renderTime >= a.localTimeMs && renderTime <= b.localTimeMs) {
        const dist = Math.hypot(b.x - a.x, b.z - a.z);
        if (dist > SNAP_TELEPORT_DISTANCE) {
          return {
            x: b.x,
            y: b.y,
            z: b.z,
            yaw: b.yaw,
            pitch: b.pitch,
          };
        }

        const span = Math.max(1, b.localTimeMs - a.localTimeMs);
        const t = (renderTime - a.localTimeMs) / span;
        return {
          x: lerp(a.x, b.x, t),
          y: lerp(a.y, b.y, t),
          z: lerp(a.z, b.z, t),
          yaw: lerpAngle(a.yaw, b.yaw, t),
          pitch: lerp(a.pitch, b.pitch, t),
        };
      }
    }

    return {
      x: latest.x,
      y: latest.y,
      z: latest.z,
      yaw: latest.yaw,
      pitch: latest.pitch,
    };
  }

  getStats(nowMs: number): SnapshotBufferStats {
    let maxLen = 0;
    for (const list of this.tracks.values()) {
      if (list.length > maxLen) maxLen = list.length;
    }
    const snapshotAgeMs =
      this.lastPushTimeMs > 0 ? Math.max(0, Math.round(nowMs - this.lastPushTimeMs)) : 0;
    return {
      bufferSize: maxLen,
      snapshotAgeMs,
      interpolationDelayMs: this.interpolationDelayMs,
    };
  }

  pruneExcept(activeIds: ReadonlySet<string>): void {
    for (const key of this.tracks.keys()) {
      if (!activeIds.has(key)) {
        this.tracks.delete(key);
      }
    }
  }

  clear(): void {
    this.tracks.clear();
    this.lastPushTimeMs = 0;
  }
}

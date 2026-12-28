import {
  type BlockoutBoxConfig,
  type MapConfig,
  NOISE_LOUDNESS,
  NOISE_MAX_ACTIVE_COUNT,
  NOISE_MIN_WALL_FACTOR,
  NOISE_VISUAL_TTL_MS,
  NOISE_WALL_ATTENUATION_PER_WALL,
  type NoiseEvent,
  type NoiseSource,
  ROLE_RULES,
  type SpatialColliderHash,
  type Vec2,
  type Vec3,
  sumSoundAttenuation,
} from '@escape/shared';

export interface HearingResult {
  heard: boolean;
  effectiveRange: number;
  distance: number;
  wallsCrossed: number;
}

export function evaluateNoiseHearing(
  event: NoiseEvent,
  listenerPos: Vec2,
  map: MapConfig,
  colliders?: readonly BlockoutBoxConfig[],
  baseHearingRadius = ROLE_RULES.granny.hearingRadius,
  spatialHash?: SpatialColliderHash,
): HearingResult {
  const wallsCrossed = sumSoundAttenuation(
    event.position,
    listenerPos,
    colliders ?? map.boxes,
    undefined,
    spatialHash,
  );
  const wallFactor = Math.max(
    NOISE_MIN_WALL_FACTOR,
    1 - wallsCrossed * NOISE_WALL_ATTENUATION_PER_WALL,
  );
  const effectiveRange = baseHearingRadius * event.loudness * wallFactor;
  const distance = Math.hypot(
    event.position.x - listenerPos.x,
    event.position.z - listenerPos.z,
  );
  return {
    heard: distance <= effectiveRange,
    effectiveRange,
    distance,
    wallsCrossed,
  };
}

export class NoiseSystem {
  private nextId = 1;
  private events: NoiseEvent[] = [];

  emit(
    position: Vec3,
    source: NoiseSource,
    emitterId: string,
    nowMs: number,
    baseHearingRadius = ROLE_RULES.granny.hearingRadius,
  ): NoiseEvent {
    const loudness = NOISE_LOUDNESS[source];
    const event: NoiseEvent = {
      id: this.nextId,
      position: { x: position.x, y: position.y, z: position.z },
      loudness,
      radius: baseHearingRadius * loudness,
      source,
      emitterId,
      time: nowMs,
    };
    this.nextId += 1;

    this.events.push(event);
    if (this.events.length > NOISE_MAX_ACTIVE_COUNT) {
      this.events.shift();
    }
    return event;
  }

  prune(nowMs: number): void {
    const cutoff = nowMs - NOISE_VISUAL_TTL_MS;
    if (this.events.length === 0) return;
    if (this.events[0]!.time >= cutoff) return;
    this.events = this.events.filter((event) => event.time >= cutoff);
  }

  getActiveEvents(): readonly NoiseEvent[] {
    return this.events;
  }

  clear(): void {
    this.events = [];
  }
}

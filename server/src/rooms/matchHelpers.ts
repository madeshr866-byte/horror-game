import {
  type BlockoutBoxConfig,
  GRANNY_ABILITIES,
  type GrannyAbilityId,
  INTERACT_RANGE,
  type MapConfig,
  type MatchSettings,
  SURVIVOR_COUNTERPLAY,
  type ScentPulseMessage,
  type SoundId,
  type SpatialColliderHash,
  type TrapRecord,
  type Vec2,
  clamp,
  hasLineOfSight,
} from '@escape/shared';
import type { GrannyActor } from '../game/GrannyActor.js';
import type {
  GameState,
  GrannyAbilityStatusSchema,
  MatchSettingsSchema,
} from '../state/GameState.js';

export function checkRateLimit(
  bucket: Map<string, number>,
  key: string,
  nowMs: number,
  minIntervalMs: number,
): boolean {
  const last = bucket.get(key) ?? -Infinity;
  if (nowMs - last < minIntervalMs) {
    return false;
  }
  bucket.set(key, nowMs);
  return true;
}

export function syncMatchSettingsToSchema(
  settings: MatchSettings,
  schema: MatchSettingsSchema,
): void {
  schema.preset = settings.preset;
  schema.grannySpeedMultiplier = settings.grannySpeedMultiplier;
  schema.hearingRadius = settings.hearingRadius;
  schema.survivorLives = settings.survivorLives;
  schema.objectiveItemCount = settings.objectiveItemCount;
  schema.scentPulseEnabled = settings.abilitiesEnabled.scentPulse;
  schema.lungeEnabled = settings.abilitiesEnabled.lunge;
  schema.bearTrapEnabled = settings.abilitiesEnabled.bearTrap;
  schema.doorLockEnabled = settings.abilitiesEnabled.doorLock;
  schema.flashlightDrainMultiplier = settings.flashlightDrainMultiplier;
  schema.matchTimerSec = settings.matchTimerSec;
}

export function syncGrannyAbilitiesToSchema(
  actor: GrannyActor,
  activeTrapCount: number,
  schema: GrannyAbilityStatusSchema,
): void {
  const ab = actor.abilityState;
  schema.scentPulseReadyAt = ab.scentPulseReadyAtMs;
  schema.scentPulseActiveUntil = ab.scentPulseActiveUntilMs;
  schema.lungeReadyAt = ab.lungeReadyAtMs;
  schema.lungeBoostUntil = ab.lungeBoostUntilMs;
  schema.lungeSlowUntil = ab.lungeSlowUntilMs;
  schema.trapCharges = ab.trapCharges;
  schema.trapNextChargeAt = ab.trapNextChargeAtMs;
  schema.activeTrapCount = activeTrapCount;
  schema.doorLockReadyAt = ab.doorLockReadyAtMs;
  schema.stunnedUntil = actor.getStunnedUntilMs();
}

export function isAbilityEnabled(
  settings: MatchSettings,
  abilityId: GrannyAbilityId,
): boolean {
  switch (abilityId) {
    case 'scent_pulse':
      return settings.abilitiesEnabled.scentPulse;
    case 'lunge':
      return settings.abilitiesEnabled.lunge;
    case 'bear_trap':
      return settings.abilitiesEnabled.bearTrap;
    case 'door_lock':
      return settings.abilitiesEnabled.doorLock;
  }
}

/**
 * Computes the rough direction and fuzzy target point for Scent Pulse.
 * Hidden, downed, eliminated, and escaped survivors are NOT revealed.
 */
export function computeScentPulseResult(
  grannyPos: Vec2,
  state: GameState,
): ScentPulseMessage {
  let nearestDist = Number.POSITIVE_INFINITY;
  let nearestPos: Vec2 | null = null;

  state.players.forEach((p) => {
    if (p.role !== 'survivor') return;
    if (p.status !== 'alive') return;
    if (p.hidingSpotId !== '') return;
    const dist = Math.hypot(p.x - grannyPos.x, p.z - grannyPos.z);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestPos = { x: p.x, z: p.z };
    }
  });

  if (!nearestPos) {
    return {
      dirX: 0,
      dirZ: 0,
      approxX: grannyPos.x,
      approxZ: grannyPos.z,
      durationMs: GRANNY_ABILITIES.scentPulse.durationMs,
      found: false,
    };
  }

  const target = nearestPos as Vec2;
  const fuzzyAngle = Math.random() * Math.PI * 2;
  const fuzzyMag = Math.random() * GRANNY_ABILITIES.scentPulse.fuzzyOffsetRadius;
  const approxX = target.x + Math.cos(fuzzyAngle) * fuzzyMag;
  const approxZ = target.z + Math.sin(fuzzyAngle) * fuzzyMag;

  const dx = approxX - grannyPos.x;
  const dz = approxZ - grannyPos.z;
  const len = Math.hypot(dx, dz);
  return {
    dirX: len > 1e-4 ? dx / len : 0,
    dirZ: len > 1e-4 ? dz / len : -1,
    approxX,
    approxZ,
    durationMs: GRANNY_ABILITIES.scentPulse.durationMs,
    found: true,
  };
}

/**
 * Ray-marches a thrown noise maker along aim yaw/pitch, stopping just before walls or bounds.
 */
export function computeThrowLandingPoint(
  originX: number,
  originZ: number,
  yaw: number,
  pitch: number,
  map: MapConfig,
  colliders: readonly BlockoutBoxConfig[],
  spatialHash?: SpatialColliderHash,
): Vec2 {
  const pitchFactor = clamp(Math.cos(pitch), 0.35, 1.0);
  const maxDist = SURVIVOR_COUNTERPLAY.noiseMakerThrowRange * pitchFactor;
  const dirX = -Math.sin(yaw);
  const dirZ = -Math.cos(yaw);
  const step = 0.4;

  let lastSafeX = originX;
  let lastSafeZ = originZ;

  for (let d = step; d <= maxDist; d += step) {
    const cx = clamp(originX + dirX * d, map.bounds.minX + 0.6, map.bounds.maxX - 0.6);
    const cz = clamp(originZ + dirZ * d, map.bounds.minZ + 0.6, map.bounds.maxZ - 0.6);
    if (!hasLineOfSight({ x: originX, z: originZ }, { x: cx, z: cz }, colliders, undefined, spatialHash)) {
      break;
    }
    lastSafeX = cx;
    lastSafeZ = cz;
  }

  return { x: lastSafeX, z: lastSafeZ };
}

export interface AbilityExecDeps {
  state: GameState;
  map: MapConfig;
  grannyActor: GrannyActor;
  traps: Map<string, TrapRecord>;
  nextTrapId: () => string;
  matchSettings: MatchSettings;
  emitAudioCue: (soundId: SoundId, x: number, z: number, sourceId: string, volume?: number) => void;
  sendGrannyScentPulse: (msg: ScentPulseMessage) => void;
  broadcastDoorUpdated: (doorId: string, state: 'open' | 'closed' | 'locked', bySessionId: string, slammed: boolean) => void;
  sendFeedback?: (message: string, isError: boolean) => void;
}

export function executeGrannyAbility(
  deps: AbilityExecDeps,
  abilityId: GrannyAbilityId,
  nowMs: number,
  targetDoorId?: string,
): boolean {
  const enabled = isAbilityEnabled(deps.matchSettings, abilityId);
  if (!enabled) {
    deps.sendFeedback?.('Ability disabled in match settings.', true);
    return false;
  }

  const pos = deps.grannyActor.state;

  if (abilityId === 'door_lock') {
    const doorCfg = targetDoorId
      ? deps.map.doors.find((d) => d.id === targetDoorId)
      : deps.map.doors.find(
          (d) =>
            deps.state.doors.get(d.id)?.state === 'closed' &&
            Math.hypot(d.position.x - pos.x, d.position.z - pos.z) <= INTERACT_RANGE + 1.0,
        );
    if (!doorCfg) {
      deps.sendFeedback?.('Aim near a closed unlocked door to lock it.', true);
      return false;
    }
    const doorSchema = deps.state.doors.get(doorCfg.id);
    if (!doorSchema || doorSchema.state !== 'closed') {
      deps.sendFeedback?.('Door must be closed and unlocked to lock.', true);
      return false;
    }
    if (
      Math.hypot(doorCfg.position.x - pos.x, doorCfg.position.z - pos.z) >
      INTERACT_RANGE + Math.max(doorCfg.size.x, doorCfg.size.z) * 0.5
    ) {
      deps.sendFeedback?.('Move closer to the door.', true);
      return false;
    }
    if (!deps.grannyActor.tryUseAbility('door_lock', nowMs, enabled, deps.traps.size)) {
      return false;
    }
    doorSchema.lockedByGrannyUntil = nowMs + GRANNY_ABILITIES.doorLock.durationMs;
    deps.emitAudioCue('door_lock_cast', doorCfg.position.x, doorCfg.position.z, deps.grannyActor.id, 0.9);
    deps.broadcastDoorUpdated(doorCfg.id, 'locked', deps.grannyActor.id, false);
    deps.sendFeedback?.(`Locked ${doorCfg.label} for ${GRANNY_ABILITIES.doorLock.durationMs / 1000}s.`, false);
    return true;
  }

  if (abilityId === 'bear_trap') {
    const tooClose = Array.from(deps.traps.values()).some(
      (t) => Math.hypot(t.x - pos.x, t.z - pos.z) < 1.1,
    );
    if (tooClose) {
      deps.sendFeedback?.('Too close to an existing trap.', true);
      return false;
    }
    if (!deps.grannyActor.tryUseAbility('bear_trap', nowMs, enabled, deps.traps.size)) {
      deps.sendFeedback?.('Bear Trap unavailable (cooldown or max 2 active).', true);
      return false;
    }
    const id = deps.nextTrapId();
    deps.traps.set(id, {
      id,
      x: pos.x,
      z: pos.z,
      placedAtMs: nowMs,
      ownerCleared: false,
      consumed: false,
    });
    deps.emitAudioCue('trap_place', pos.x, pos.z, deps.grannyActor.id, 0.85);
    deps.sendFeedback?.('Bear Trap placed.', false);
    return true;
  }

  if (!deps.grannyActor.tryUseAbility(abilityId, nowMs, enabled, deps.traps.size)) {
    return false;
  }

  if (abilityId === 'scent_pulse') {
    const result = computeScentPulseResult({ x: pos.x, z: pos.z }, deps.state);
    deps.emitAudioCue('scent_pulse', pos.x, pos.z, deps.grannyActor.id, 0.75);
    deps.grannyActor.notifyScentPulseResult(result);
    deps.sendGrannyScentPulse(result);
    if (!result.found) {
      deps.sendFeedback?.('No exposed survivor sensed.', false);
    }
    return true;
  }

  if (abilityId === 'lunge') {
    deps.emitAudioCue('lunge', pos.x, pos.z, deps.grannyActor.id, 0.9);
    return true;
  }

  return false;
}

import {
  type BlockoutBoxConfig,
  type ControlInput,
  type DoorRuntimeEntry,
  GRANNY_ABILITIES,
  GRANNY_AI_CONFIG,
  type GrannyAbilityId,
  type GrannyAbilityState,
  HIDE_REVEAL_DURATION_SEC,
  HIDE_REVEAL_FACING_DOT_MIN,
  HIDE_REVEAL_RANGE,
  type HidingSpotConfig,
  type MapConfig,
  type MatchSettings,
  type NoiseEvent,
  ROLE_RULES,
  type RoleRules,
  type ScentPulseMessage,
  type SpatialColliderHash,
  type TrapRecord,
  type Vec3,
  canUseAbility,
  clamp,
  consumeAbility,
  createInitialAbilityState,
  getLungeSpeedMultiplier,
  hasLineOfSight,
  refreshTrapCharges,
} from '@escape/shared';
import type {
  GrannyAbilityRequest,
  GrannyController,
  GrannyDebugInfo,
  GrannyTarget,
} from './GrannyController.js';
import { type MovableEntityState, stepEntityMovement } from './movement.js';

export interface GrannyStepResult {
  input: ControlInput;
  hitTarget: GrannyTarget | null;
  openDoorId: string | null;
  abilityRequests: ReadonlyArray<GrannyAbilityRequest>;
  audioCues: ReadonlyArray<'granny_mutter' | 'granny_hum' | 'granny_screech'>;
  actualSpeed: number;
  stunned: boolean;
}

const ZERO_CONTROL: ControlInput = {
  moveForward: 0,
  moveRight: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  crouch: false,
  attack: false,
};

/**
 * Unified Granny entity used in both AI and Player Granny modes.
 * Shares speed caps, hearing, lunge/abilities, stun, attack validation, and hiding-spot reveal checks.
 */
export class GrannyActor {
  readonly id: string;
  readonly rules: RoleRules = ROLE_RULES.granny;
  readonly state: MovableEntityState;
  readonly abilityState: GrannyAbilityState = createInitialAbilityState();
  private controller: GrannyController;
  private lastAttackTimeMs = -Infinity;
  private stunnedUntilMs = 0;
  private speedMultiplier = 1.0;
  private hearingRadius: number = ROLE_RULES.granny.hearingRadius;
  private readonly hideRevealTimers = new Map<string, number>();

  constructor(
    id: string,
    spawn: Vec3,
    controller: GrannyController,
  ) {
    this.id = id;
    this.controller = controller;
    this.state = {
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: 0,
      pitch: 0,
    };
  }

  configureFromMatchSettings(settings: MatchSettings): void {
    this.speedMultiplier = settings.grannySpeedMultiplier;
    this.hearingRadius = settings.hearingRadius;
  }

  getHearingRadius(): number {
    return this.hearingRadius;
  }

  getStunnedUntilMs(): number {
    return this.stunnedUntilMs;
  }

  isStunned(nowMs: number): boolean {
    return nowMs < this.stunnedUntilMs;
  }

  stun(nowMs: number, durationMs: number): void {
    this.stunnedUntilMs = Math.max(this.stunnedUntilMs, nowMs + Math.max(0, durationMs));
    this.hideRevealTimers.clear();
  }

  tryUseAbility(
    abilityId: GrannyAbilityId,
    nowMs: number,
    enabled: boolean,
    activeTrapCount = 0,
  ): boolean {
    if (this.isStunned(nowMs)) return false;
    if (!canUseAbility(this.abilityState, abilityId, nowMs, enabled, activeTrapCount)) {
      return false;
    }
    consumeAbility(this.abilityState, abilityId, nowMs);
    return true;
  }

  resetAbilities(): void {
    const fresh = createInitialAbilityState();
    this.abilityState.scentPulseReadyAtMs = fresh.scentPulseReadyAtMs;
    this.abilityState.scentPulseActiveUntilMs = fresh.scentPulseActiveUntilMs;
    this.abilityState.lungeReadyAtMs = fresh.lungeReadyAtMs;
    this.abilityState.lungeBoostUntilMs = fresh.lungeBoostUntilMs;
    this.abilityState.lungeSlowUntilMs = fresh.lungeSlowUntilMs;
    this.abilityState.trapCharges = fresh.trapCharges;
    this.abilityState.trapNextChargeAtMs = fresh.trapNextChargeAtMs;
    this.abilityState.doorLockReadyAtMs = fresh.doorLockReadyAtMs;
    this.stunnedUntilMs = 0;
  }

  getController(): GrannyController {
    return this.controller;
  }

  setController(controller: GrannyController): void {
    this.controller = controller;
    this.lastAttackTimeMs = -Infinity;
    this.hideRevealTimers.clear();
    this.resetAbilities();
    this.controller.reset();
  }

  teleport(position: Vec3, yaw = 0): void {
    this.state.x = position.x;
    this.state.y = position.y;
    this.state.z = position.z;
    this.state.yaw = yaw;
    this.state.pitch = 0;
    this.hideRevealTimers.clear();
    this.controller.reset();
  }

  notifyNoise(
    event: NoiseEvent,
    map: MapConfig,
    colliders: readonly BlockoutBoxConfig[],
    spatialHash?: SpatialColliderHash,
  ): void {
    this.controller.onNoiseHeard?.(
      event,
      this.state,
      map,
      colliders,
      this.hearingRadius,
      spatialHash,
    );
  }

  notifySurvivorHid(spot: HidingSpotConfig, sawPlayerEnter: boolean): void {
    this.controller.onSurvivorHid?.(spot, sawPlayerEnter);
  }

  notifyScentPulseResult(result: ScentPulseMessage): void {
    this.controller.onScentPulseResult?.(result);
  }

  getDebugInfo(): GrannyDebugInfo {
    if (this.controller.getDebugInfo) {
      return this.controller.getDebugInfo();
    }
    return {
      aiState: 'patrol',
      path: [],
    };
  }

  step(
    dt: number,
    nowMs: number,
    map: MapConfig,
    targets: readonly GrannyTarget[],
    doors: readonly DoorRuntimeEntry[],
    colliders: readonly BlockoutBoxConfig[],
    activeTraps: readonly TrapRecord[] = [],
    matchSettings?: MatchSettings,
    spatialHash?: SpatialColliderHash,
  ): GrannyStepResult {
    refreshTrapCharges(this.abilityState, nowMs);

    if (this.isStunned(nowMs)) {
      this.controller.consumeAbilityRequests?.();
      return {
        input: { ...ZERO_CONTROL, yaw: this.state.yaw },
        hitTarget: null,
        openDoorId: null,
        abilityRequests: [],
        audioCues: [],
        actualSpeed: 0,
        stunned: true,
      };
    }

    const input = this.controller.getInput({
      position: { x: this.state.x, y: this.state.y, z: this.state.z },
      yaw: this.state.yaw,
      dt,
      nowMs,
      map,
      targets,
      doors,
      colliders,
      spatialHash,
      activeTraps,
      abilityState: this.abilityState,
      matchSettings,
    });

    const lungeMult = getLungeSpeedMultiplier(this.abilityState, nowMs);
    const maxBase = Math.max(this.rules.moveSpeed, GRANNY_AI_CONFIG.chaseSpeed);
    const baseSpeed = clamp(input.speedOverride ?? this.rules.moveSpeed, 0, maxBase);
    const effectiveSpeed = baseSpeed * this.speedMultiplier * lungeMult;
    const maxCap = maxBase * this.speedMultiplier * GRANNY_ABILITIES.lunge.speedBoostMultiplier;
    const clampedSpeed = clamp(effectiveSpeed, 0, maxCap);

    const prevX = this.state.x;
    const prevZ = this.state.z;
    stepEntityMovement(
      this.state,
      input,
      dt,
      this.rules,
      map,
      clampedSpeed,
      colliders,
      spatialHash,
    );
    const moved = Math.hypot(this.state.x - prevX, this.state.z - prevZ);
    const actualSpeed = dt > 1e-5 ? moved / dt : 0;

    const openDoorId = this.controller.consumeOpenDoorRequest?.() ?? null;
    const abilityRequests = this.controller.consumeAbilityRequests?.() ?? [];
    const audioCues = this.controller.consumeAudioCues?.() ?? [];

    let hitTarget: GrannyTarget | null = null;
    if (input.attack) {
      hitTarget = this.tryAttack(targets, colliders, nowMs, spatialHash);
      if (hitTarget) {
        this.controller.onAttackLanded?.(hitTarget.sessionId);
      }
    }

    return {
      input,
      hitTarget,
      openDoorId,
      abilityRequests,
      audioCues,
      actualSpeed,
      stunned: false,
    };
  }

  /**
   * Shared server-validated attack check used by both AI and Player Granny.
   * Hidden survivors are excluded here and revealed via checkHidingSpotReveals().
   */
  tryAttack(
    targets: readonly GrannyTarget[],
    colliders: readonly BlockoutBoxConfig[],
    nowMs: number,
    spatialHash?: SpatialColliderHash,
  ): GrannyTarget | null {
    if (this.isStunned(nowMs)) return null;
    if (nowMs - this.lastAttackTimeMs < this.rules.attackCooldownMs) {
      return null;
    }

    this.lastAttackTimeMs = nowMs;

    const forwardX = -Math.sin(this.state.yaw);
    const forwardZ = -Math.cos(this.state.yaw);

    let best: GrannyTarget | null = null;
    let bestDist = this.rules.attackRange;

    for (const target of targets) {
      if (target.status !== 'alive' || target.hidingSpotId !== '') continue;
      if (nowMs < target.invulnerableUntilMs) continue;

      const dx = target.x - this.state.x;
      const dz = target.z - this.state.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) continue;

      if (dist > 1e-4) {
        const dot = (dx / dist) * forwardX + (dz / dist) * forwardZ;
        if (dot < GRANNY_AI_CONFIG.attackFacingDotMin) continue;
      }

      if (
        !hasLineOfSight(
          { x: this.state.x, z: this.state.z },
          { x: target.x, z: target.z },
          colliders,
          undefined,
          spatialHash,
        )
      ) {
        continue;
      }

      best = target;
      bestDist = dist;
    }

    return best;
  }

  /**
   * Checks if Granny is within HIDE_REVEAL_RANGE (1.5 m) and directly facing an occupied hiding spot
   * for HIDE_REVEAL_DURATION_SEC (2.0 s). Returns any revealed hiding spot IDs.
   */
  checkHidingSpotReveals(
    spots: readonly HidingSpotConfig[],
    occupiedSpotIds: ReadonlySet<string>,
    dt: number,
    nowMs = Date.now(),
  ): string[] {
    if (this.isStunned(nowMs)) return [];
    const revealed: string[] = [];
    const forwardX = -Math.sin(this.state.yaw);
    const forwardZ = -Math.cos(this.state.yaw);

    for (const spot of spots) {
      if (!occupiedSpotIds.has(spot.id)) {
        this.hideRevealTimers.delete(spot.id);
        continue;
      }

      const distToEntry = Math.hypot(
        spot.entryPosition.x - this.state.x,
        spot.entryPosition.z - this.state.z,
      );
      const dx = spot.hiddenPosition.x - this.state.x;
      const dz = spot.hiddenPosition.z - this.state.z;
      const distToSpot = Math.hypot(dx, dz);
      const dot =
        distToSpot > 1e-4
          ? (dx / distToSpot) * forwardX + (dz / distToSpot) * forwardZ
          : 1;

      if (distToEntry <= HIDE_REVEAL_RANGE && dot >= HIDE_REVEAL_FACING_DOT_MIN) {
        const next = (this.hideRevealTimers.get(spot.id) ?? 0) + dt;
        this.hideRevealTimers.set(spot.id, next);
        if (next >= HIDE_REVEAL_DURATION_SEC) {
          this.hideRevealTimers.delete(spot.id);
          revealed.push(spot.id);
        }
      } else {
        this.hideRevealTimers.delete(spot.id);
      }
    }

    return revealed;
  }
}

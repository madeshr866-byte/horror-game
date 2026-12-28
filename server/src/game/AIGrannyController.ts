import {
  type BlockoutBoxConfig,
  COARSE_NAV_MIN_DIST,
  type ControlInput,
  type DoorRuntimeEntry,
  GRANNY_ABILITIES,
  GRANNY_AI_ABILITY_RULES,
  GRANNY_AI_CONFIG,
  GRANNY_CUE_INTERVAL_MAX_SEC,
  GRANNY_CUE_INTERVAL_MIN_SEC,
  GRANNY_DOOR_OPEN_DELAY_SEC,
  GRANNY_DOOR_OPEN_RANGE,
  type GrannyAiState,
  type HidingSpotConfig,
  type MapConfig,
  NOISE_CHASE_LOUDNESS_THRESHOLD,
  type NoiseEvent,
  ROLE_RULES,
  type ScentPulseMessage,
  type SpatialColliderHash,
  type Vec2,
  type Vec3,
  applyDoorsToNavGrid,
  canUseAbility,
  cellToWorld,
  clamp,
  findNearestWalkableCell,
  findPath,
  getEffectiveViewRange,
  getMapCoarseNavGrid,
  getMapNavGrid,
  hasLineOfSight,
  normalizeAngle,
} from '@escape/shared';
import type {
  GrannyAbilityRequest,
  GrannyController,
  GrannyControllerContext,
  GrannyDebugInfo,
  GrannyTarget,
} from './GrannyController.js';
import { evaluateNoiseHearing } from './noiseSystem.js';

function turnToward(currentYaw: number, targetYaw: number, maxStepRad: number): number {
  const delta = normalizeAngle(targetYaw - currentYaw);
  return normalizeAngle(currentYaw + clamp(delta, -maxStepRad, maxStepRad));
}

function yawToTarget(from: Vec2, to: Vec2): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

/**
 * Server-controlled AI Granny state machine:
 * PATROL -> INVESTIGATE -> CHASE -> SEARCH -> PATROL
 * Supports door-aware A*, hiding spot searches, Lunge during chase,
 * Bear Trap placement near doors/hiding spots during patrol, and Scent Pulse during long searches.
 */
export class AIGrannyController implements GrannyController {
  readonly kind = 'ai' as const;

  private aiState: GrannyAiState = 'patrol';
  private waypointIndex = 0;
  private pauseRemainingSec = 0.4;

  private investigateTarget: Vec2 | null = null;
  private investigateTimerSec = 0;

  private chaseTargetSessionId: string | null = null;
  private lastSeenPosition: Vec2 | null = null;
  private loseSightTimerSec = 0;

  private searchTimerSec = 0;
  private searchElapsedSec = 0;
  private searchSweepPoint: Vec2 | null = null;
  private searchHeadingBaseYaw = 0;
  private searchReachedAnchor = false;
  private searchSweepAngleIndex = 0;
  private priorityHidingSpot: HidingSpotConfig | null = null;

  private pendingDoorId: string | null = null;
  private doorDelayRemainingSec = 0;
  private readyToOpenDoorId: string | null = null;

  private pendingAbilities: GrannyAbilityRequest[] = [];
  private lastTrapDecisionMs = -Infinity;
  private pendingAudioCues: Array<'granny_mutter' | 'granny_hum' | 'granny_screech'> = [];
  private vocalCueTimerSec = GRANNY_CUE_INTERVAL_MIN_SEC;

  private currentPath: Vec2[] = [];
  private pathGoal: Vec2 | null = null;
  private repathCooldownSec = 0;
  private elapsedSec = 0;
  private lastProgressPos: Vec2 | null = null;
  private stuckTimerSec = 0;
  private investigateTravelSec = 0;
  private lastPathUnreachable = false;

  onNoiseHeard(
    event: NoiseEvent,
    grannyPos: Vec3,
    map: MapConfig,
    colliders: readonly BlockoutBoxConfig[],
    hearingRadius: number = ROLE_RULES.granny.hearingRadius,
    spatialHash?: SpatialColliderHash,
  ): void {
    const hearing = evaluateNoiseHearing(
      event,
      grannyPos,
      map,
      colliders,
      hearingRadius,
      spatialHash,
    );
    if (!hearing.heard) return;

    const noisePos: Vec2 = { x: event.position.x, z: event.position.z };

    // Thrown noise makers always lure Granny to investigate the distraction point.
    if (event.source === 'noise_maker') {
      this.investigateTarget = noisePos;
      this.investigateTimerSec = GRANNY_AI_CONFIG.investigateDurationSec;
      this.priorityHidingSpot = null;
      this.chaseTargetSessionId = null;
      this.transitionTo('investigate');
      return;
    }

    if (event.loudness >= NOISE_CHASE_LOUDNESS_THRESHOLD) {
      this.chaseTargetSessionId = event.emitterId;
      this.lastSeenPosition = noisePos;
      this.loseSightTimerSec = 0;
      this.priorityHidingSpot = null;
      if (this.aiState !== 'chase') {
        this.transitionTo('chase');
      } else {
        this.pathGoal = noisePos;
      }
      return;
    }

    if (this.aiState === 'chase') {
      if (this.loseSightTimerSec > 0) {
        this.lastSeenPosition = noisePos;
      }
      return;
    }

    this.investigateTarget = noisePos;
    this.investigateTimerSec = GRANNY_AI_CONFIG.investigateDurationSec;
    this.priorityHidingSpot = null;
    this.transitionTo('investigate');
  }

  onScentPulseResult(result: ScentPulseMessage): void {
    if (!result.found) return;
    if (this.aiState === 'search' || this.aiState === 'patrol') {
      this.investigateTarget = { x: result.approxX, z: result.approxZ };
      this.investigateTimerSec = GRANNY_AI_CONFIG.investigateDurationSec;
      this.priorityHidingSpot = null;
      this.transitionTo('investigate');
    }
  }

  onSurvivorHid(spot: HidingSpotConfig, sawPlayerEnter: boolean): void {
    if (!sawPlayerEnter) return;
    this.chaseTargetSessionId = null;
    this.priorityHidingSpot = spot;
    this.lastSeenPosition = { x: spot.entryPosition.x, z: spot.entryPosition.z };
    this.searchReachedAnchor = false;
    this.searchSweepPoint = null;
    this.searchTimerSec = GRANNY_AI_CONFIG.searchDurationSec;
    this.searchElapsedSec = 0;
    this.transitionTo('search');
  }

  onAttackLanded(): void {
    this.chaseTargetSessionId = null;
    this.lastSeenPosition = null;
    this.priorityHidingSpot = null;
    this.loseSightTimerSec = 0;
    this.pauseRemainingSec = 1.1;
    this.transitionTo('patrol');
  }

  consumeOpenDoorRequest(): string | null {
    const doorId = this.readyToOpenDoorId;
    this.readyToOpenDoorId = null;
    return doorId;
  }

  consumeAbilityRequests(): ReadonlyArray<GrannyAbilityRequest> {
    if (this.pendingAbilities.length === 0) return [];
    const copy = this.pendingAbilities.slice();
    this.pendingAbilities = [];
    return copy;
  }

  consumeAudioCues(): ReadonlyArray<'granny_mutter' | 'granny_hum' | 'granny_screech'> {
    if (this.pendingAudioCues.length === 0) return [];
    const copy = this.pendingAudioCues.slice();
    this.pendingAudioCues = [];
    return copy;
  }

  getDebugInfo(): GrannyDebugInfo {
    return {
      aiState: this.aiState,
      path: this.currentPath,
    };
  }

  /**
   * Used by the room to verify whether Granny currently sees a point or survivor.
   */
  canSeePoint(
    grannyPos: Vec2,
    grannyYaw: number,
    point: Vec2,
    colliders: readonly BlockoutBoxConfig[],
    maxRange: number = GRANNY_AI_CONFIG.viewRange,
    spatialHash?: SpatialColliderHash,
  ): boolean {
    const halfConeRad = ((GRANNY_AI_CONFIG.viewAngleDeg * 0.5) * Math.PI) / 180;
    const minDot = Math.cos(halfConeRad);
    const dx = point.x - grannyPos.x;
    const dz = point.z - grannyPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxRange || dist < 1e-4) return false;
    const forwardX = -Math.sin(grannyYaw);
    const forwardZ = -Math.cos(grannyYaw);
    const dot = (dx / dist) * forwardX + (dz / dist) * forwardZ;
    if (dot < minDot) return false;
    return hasLineOfSight(grannyPos, point, colliders, undefined, spatialHash);
  }

  getInput(context: GrannyControllerContext): ControlInput {
    this.elapsedSec += context.dt;
    this.repathCooldownSec = Math.max(0, this.repathCooldownSec - context.dt);

    // Occasional procedural mutters/humming when not actively screaming in chase.
    if (this.aiState !== 'chase') {
      this.vocalCueTimerSec -= context.dt;
      if (this.vocalCueTimerSec <= 0) {
        this.pendingAudioCues.push(
          Math.random() < 0.5 ? 'granny_mutter' : 'granny_hum',
        );
        const span = GRANNY_CUE_INTERVAL_MAX_SEC - GRANNY_CUE_INTERVAL_MIN_SEC;
        this.vocalCueTimerSec = GRANNY_CUE_INTERVAL_MIN_SEC + Math.random() * span;
      }
    }

    const pos2D: Vec2 = { x: context.position.x, z: context.position.z };

    // Handle active door-opening delay before stepping through a closed unlocked door.
    if (this.pendingDoorId) {
      const doorEntry = context.doors.find((d) => d.door.id === this.pendingDoorId);
      if (!doorEntry || doorEntry.state !== 'closed') {
        this.pendingDoorId = null;
        this.doorDelayRemainingSec = 0;
      } else {
        this.doorDelayRemainingSec -= context.dt;
        const doorYaw = yawToTarget(pos2D, {
          x: doorEntry.door.position.x,
          z: doorEntry.door.position.z,
        });
        if (this.doorDelayRemainingSec <= 0) {
          this.readyToOpenDoorId = doorEntry.door.id;
          this.pendingDoorId = null;
          this.doorDelayRemainingSec = 0;
        }
        return {
          moveForward: 0,
          moveRight: 0,
          yaw: turnToward(context.yaw, doorYaw, GRANNY_AI_CONFIG.turnSpeedRad * context.dt),
          pitch: 0,
          sprint: false,
          crouch: false,
          attack: false,
          speedOverride: GRANNY_AI_CONFIG.patrolSpeed,
        };
      }
    }

    const visibleTarget = this.findVisibleTarget(
      pos2D,
      context.yaw,
      context.targets,
      context.colliders,
      context.spatialHash,
    );

    if (visibleTarget) {
      this.chaseTargetSessionId = visibleTarget.sessionId;
      this.lastSeenPosition = { x: visibleTarget.x, z: visibleTarget.z };
      this.priorityHidingSpot = null;
      this.loseSightTimerSec = 0;
      if (this.aiState !== 'chase') {
        this.transitionTo('chase');
      }
    } else if (this.aiState === 'chase') {
      const trackedAlive = context.targets.find(
        (t) =>
          t.sessionId === this.chaseTargetSessionId &&
          t.status === 'alive' &&
          t.hidingSpotId === '',
      );
      if (!trackedAlive && !this.lastSeenPosition) {
        this.transitionTo('patrol');
      } else {
        this.loseSightTimerSec += context.dt;
        if (
          this.loseSightTimerSec >= GRANNY_AI_CONFIG.loseSightGraceSec &&
          this.lastSeenPosition
        ) {
          const distToLast = Math.hypot(
            this.lastSeenPosition.x - pos2D.x,
            this.lastSeenPosition.z - pos2D.z,
          );
          if (distToLast <= 0.85 || this.loseSightTimerSec >= 1.25) {
            this.searchHeadingBaseYaw = context.yaw;
            this.searchReachedAnchor = false;
            this.searchSweepPoint = null;
            this.searchTimerSec = GRANNY_AI_CONFIG.searchDurationSec;
            this.searchElapsedSec = 0;
            this.transitionTo('search');
          }
        }
      }
    }

    switch (this.aiState) {
      case 'chase':
        return this.stepChase(pos2D, visibleTarget, context);
      case 'investigate':
        return this.stepInvestigate(pos2D, context);
      case 'search':
        return this.stepSearch(pos2D, context);
      case 'patrol':
      default:
        return this.stepPatrol(pos2D, context);
    }
  }

  private transitionTo(nextState: GrannyAiState): void {
    if (nextState === 'chase' && this.aiState !== 'chase') {
      this.pendingAudioCues.push('granny_screech');
    }
    this.aiState = nextState;
    this.currentPath = [];
    this.pathGoal = null;
    this.stuckTimerSec = 0;
    this.lastProgressPos = null;
    this.lastPathUnreachable = false;
    if (nextState === 'investigate') {
      this.investigateTravelSec = 0;
    }
  }

  private findVisibleTarget(
    grannyPos: Vec2,
    grannyYaw: number,
    targets: readonly GrannyTarget[],
    colliders: readonly BlockoutBoxConfig[],
    spatialHash?: SpatialColliderHash,
  ): GrannyTarget | null {
    let closest: GrannyTarget | null = null;
    let closestDist: number = Number.POSITIVE_INFINITY;

    for (const target of targets) {
      // Hidden survivors are excluded from normal vision checks.
      if (target.status !== 'alive' || target.hidingSpotId !== '') continue;
      const effectiveRange = getEffectiveViewRange(
        GRANNY_AI_CONFIG.viewRange,
        target.flashlightOn,
      );
      const dist = Math.hypot(target.x - grannyPos.x, target.z - grannyPos.z);
      if (dist > effectiveRange || dist > closestDist) continue;
      if (!this.canSeePoint(grannyPos, grannyYaw, target, colliders, effectiveRange, spatialHash)) {
        continue;
      }

      closest = target;
      closestDist = dist;
    }

    return closest;
  }

  private checkClosedUnlockedDoorAhead(
    pos2D: Vec2,
    steerTarget: Vec2,
    doors: readonly DoorRuntimeEntry[],
  ): string | null {
    const dirX = steerTarget.x - pos2D.x;
    const dirZ = steerTarget.z - pos2D.z;
    const dirLen = Math.hypot(dirX, dirZ);
    if (dirLen < 1e-4) return null;

    for (const entry of doors) {
      if (entry.state !== 'closed') continue;
      const dx = entry.door.position.x - pos2D.x;
      const dz = entry.door.position.z - pos2D.z;
      const dist = Math.hypot(dx, dz);
      if (dist > GRANNY_DOOR_OPEN_RANGE) continue;

      const dot = (dx / Math.max(0.01, dist)) * (dirX / dirLen) + (dz / Math.max(0.01, dist)) * (dirZ / dirLen);
      if (dot > 0.35 || dist < 0.85) {
        return entry.door.id;
      }
    }
    return null;
  }

  private followPathToward(
    pos2D: Vec2,
    goal: Vec2,
    speed: number,
    context: GrannyControllerContext,
  ): { input: ControlInput; arrived: boolean; unreachable: boolean; stuck: boolean } {
    const distToGoal = Math.hypot(goal.x - pos2D.x, goal.z - pos2D.z);
    if (distToGoal <= GRANNY_AI_CONFIG.waypointReachRadius) {
      this.currentPath = [];
      this.stuckTimerSec = 0;
      this.lastProgressPos = null;
      this.lastPathUnreachable = false;
      return {
        arrived: true,
        unreachable: false,
        stuck: false,
        input: {
          moveForward: 0,
          moveRight: 0,
          yaw: context.yaw,
          pitch: 0,
          sprint: this.aiState === 'chase',
          crouch: false,
          attack: false,
          speedOverride: speed,
        },
      };
    }

    const goalMoved =
      !this.pathGoal ||
      Math.hypot(this.pathGoal.x - goal.x, this.pathGoal.z - goal.z) > 0.65;

    if (this.repathCooldownSec <= 0 && (this.currentPath.length === 0 || goalMoved)) {
      const fineGrid = getMapNavGrid(context.map.id);
      const useCoarse =
        fineGrid.cols * fineGrid.rows >= 16000 && distToGoal > COARSE_NAV_MIN_DIST;
      const baseGrid = useCoarse ? getMapCoarseNavGrid(context.map.id) : fineGrid;
      const grannyGrid = applyDoorsToNavGrid(baseGrid, context.doors, 'granny');
      let path = findPath(grannyGrid, pos2D, goal, true, { allowPartialOnLimit: true });
      if (path.length === 0 && !useCoarse && fineGrid.cols * fineGrid.rows >= 16000) {
        const coarseGrid = applyDoorsToNavGrid(
          getMapCoarseNavGrid(context.map.id),
          context.doors,
          'granny',
        );
        path = findPath(coarseGrid, pos2D, goal, true, { allowPartialOnLimit: true });
      }
      this.currentPath = path;
      this.lastPathUnreachable = path.length === 0;
      this.pathGoal = { x: goal.x, z: goal.z };
      this.repathCooldownSec = GRANNY_AI_CONFIG.repathIntervalSec;
    }

    // Track actual world movement to detect stuck/wedged states.
    if (!this.lastProgressPos) {
      this.lastProgressPos = { x: pos2D.x, z: pos2D.z };
      this.stuckTimerSec = 0;
    } else if (Math.hypot(pos2D.x - this.lastProgressPos.x, pos2D.z - this.lastProgressPos.z) >= 0.25) {
      this.lastProgressPos = { x: pos2D.x, z: pos2D.z };
      this.stuckTimerSec = 0;
    } else {
      this.stuckTimerSec += context.dt;
    }

    while (this.currentPath.length > 0) {
      const head = this.currentPath[0]!;
      const headDist = Math.hypot(head.x - pos2D.x, head.z - pos2D.z);
      if (headDist <= 0.45 && this.currentPath.length > 1) {
        this.currentPath.shift();
      } else {
        break;
      }
    }

    const steerTarget = this.currentPath[0] ?? goal;

    // Pause briefly and open closed unlocked doors in Granny's path.
    const doorToOpen = this.checkClosedUnlockedDoorAhead(pos2D, steerTarget, context.doors);
    if (doorToOpen) {
      this.pendingDoorId = doorToOpen;
      this.doorDelayRemainingSec = GRANNY_DOOR_OPEN_DELAY_SEC;
      this.stuckTimerSec = 0;
      return {
        arrived: false,
        unreachable: false,
        stuck: false,
        input: {
          moveForward: 0,
          moveRight: 0,
          yaw: context.yaw,
          pitch: 0,
          sprint: false,
          crouch: false,
          attack: false,
          speedOverride: speed,
        },
      };
    }

    const desiredYaw = yawToTarget(pos2D, steerTarget);
    const nextYaw = turnToward(
      context.yaw,
      desiredYaw,
      GRANNY_AI_CONFIG.turnSpeedRad * context.dt,
    );

    const yawError = Math.abs(normalizeAngle(desiredYaw - nextYaw));
    const moveFactor = yawError > 1.2 ? 0.35 : 1;

    return {
      arrived: false,
      unreachable: this.lastPathUnreachable,
      stuck: this.stuckTimerSec >= 2.2,
      input: {
        moveForward: moveFactor,
        moveRight: 0,
        yaw: nextYaw,
        pitch: 0,
        sprint: this.aiState === 'chase',
        crouch: false,
        attack: false,
        speedOverride: speed,
      },
    };
  }

  private stepPatrol(pos2D: Vec2, context: GrannyControllerContext): ControlInput {
    const waypoints = context.map.grannyWaypoints;
    if (waypoints.length === 0) {
      return {
        moveForward: 0,
        moveRight: 0,
        yaw: context.yaw,
        pitch: 0,
        sprint: false,
        crouch: false,
        attack: false,
        speedOverride: GRANNY_AI_CONFIG.patrolSpeed,
      };
    }

    if (this.pauseRemainingSec > 0) {
      this.pauseRemainingSec = Math.max(0, this.pauseRemainingSec - context.dt);
      const nextWp = waypoints[this.waypointIndex % waypoints.length]!;
      const lookYaw = yawToTarget(pos2D, nextWp);
      return {
        moveForward: 0,
        moveRight: 0,
        yaw: turnToward(context.yaw, lookYaw, GRANNY_AI_CONFIG.turnSpeedRad * 0.65 * context.dt),
        pitch: 0,
        sprint: false,
        crouch: false,
        attack: false,
        speedOverride: GRANNY_AI_CONFIG.patrolSpeed,
      };
    }

    const wp = waypoints[this.waypointIndex % waypoints.length]!;
    const result = this.followPathToward(pos2D, wp, GRANNY_AI_CONFIG.patrolSpeed, context);

    if (result.arrived || result.unreachable || result.stuck) {
      this.waypointIndex = (this.waypointIndex + 1) % waypoints.length;
      this.pauseRemainingSec = result.arrived ? GRANNY_AI_CONFIG.waypointPauseSec : 0.2;
      if (!result.arrived) {
        this.currentPath = [];
        this.pathGoal = null;
        this.stuckTimerSec = 0;
        this.lastProgressPos = null;
        this.lastPathUnreachable = false;
      }
    }

    this.maybeQueuePatrolTrap(pos2D, context);

    return result.input;
  }

  private maybeQueuePatrolTrap(pos2D: Vec2, context: GrannyControllerContext): void {
    const abState = context.abilityState;
    const enabled = context.matchSettings?.abilitiesEnabled.bearTrap ?? true;
    const activeTraps = context.activeTraps ?? [];
    if (!abState || !enabled) return;
    if (context.nowMs - this.lastTrapDecisionMs < 4000) return;
    if (!canUseAbility(abState, 'bear_trap', context.nowMs, enabled, activeTraps.length)) {
      return;
    }

    const tooCloseToExisting = activeTraps.some(
      (t) => Math.hypot(t.x - pos2D.x, t.z - pos2D.z) < GRANNY_ABILITIES.bearTrap.minPlaceSpacing,
    );
    if (tooCloseToExisting) return;

    const nearDoor = context.doors.some(
      (d) =>
        d.state !== 'locked' &&
        Math.hypot(d.door.position.x - pos2D.x, d.door.position.z - pos2D.z) <=
          GRANNY_AI_ABILITY_RULES.trapNearTargetDist,
    );
    const nearSpot = context.map.hidingSpots.some(
      (s) =>
        Math.hypot(s.entryPosition.x - pos2D.x, s.entryPosition.z - pos2D.z) <=
        GRANNY_AI_ABILITY_RULES.trapNearTargetDist,
    );

    if (nearDoor || nearSpot) {
      this.lastTrapDecisionMs = context.nowMs;
      this.pendingAbilities.push({ abilityId: 'bear_trap' });
    }
  }

  private stepInvestigate(pos2D: Vec2, context: GrannyControllerContext): ControlInput {
    if (!this.investigateTarget) {
      this.transitionTo('patrol');
      return this.stepPatrol(pos2D, context);
    }

    this.investigateTravelSec += context.dt;
    const result = this.followPathToward(
      pos2D,
      this.investigateTarget,
      GRANNY_AI_CONFIG.investigateSpeed,
      context,
    );

    if (!result.arrived) {
      // Avoid getting permanently stuck if a noise originated behind a locked door or unreachable room.
      if (result.unreachable || result.stuck || this.investigateTravelSec >= 14) {
        this.investigateTarget = null;
        this.transitionTo('patrol');
        return this.stepPatrol(pos2D, context);
      }
      return result.input;
    }

    this.investigateTimerSec -= context.dt;
    if (this.investigateTimerSec <= 0) {
      this.investigateTarget = null;
      this.transitionTo('patrol');
      return this.stepPatrol(pos2D, context);
    }

    const sweepYaw = normalizeAngle(
      context.yaw + Math.sin(this.elapsedSec * 2.4) * GRANNY_AI_CONFIG.turnSpeedRad * 0.55 * context.dt,
    );
    return {
      moveForward: 0,
      moveRight: 0,
      yaw: sweepYaw,
      pitch: 0,
      sprint: false,
      crouch: false,
      attack: false,
      speedOverride: GRANNY_AI_CONFIG.investigateSpeed,
    };
  }

  private stepChase(
    pos2D: Vec2,
    visibleTarget: GrannyTarget | null,
    context: GrannyControllerContext,
  ): ControlInput {
    const goal = visibleTarget
      ? { x: visibleTarget.x, z: visibleTarget.z }
      : this.lastSeenPosition;

    if (!goal) {
      this.transitionTo('patrol');
      return this.stepPatrol(pos2D, context);
    }

    if (visibleTarget) {
      const dist = Math.hypot(visibleTarget.x - pos2D.x, visibleTarget.z - pos2D.z);
      if (
        dist >= GRANNY_AI_ABILITY_RULES.lungeMinDist &&
        dist <= GRANNY_AI_ABILITY_RULES.lungeMaxDist &&
        context.abilityState &&
        (context.matchSettings?.abilitiesEnabled.lunge ?? true) &&
        canUseAbility(context.abilityState, 'lunge', context.nowMs, true)
      ) {
        this.pendingAbilities.push({ abilityId: 'lunge' });
      }
      if (dist <= ROLE_RULES.granny.attackRange) {
        const faceYaw = yawToTarget(pos2D, visibleTarget);
        return {
          moveForward: 0,
          moveRight: 0,
          yaw: turnToward(context.yaw, faceYaw, GRANNY_AI_CONFIG.turnSpeedRad * 1.4 * context.dt),
          pitch: 0,
          sprint: true,
          crouch: false,
          attack: true,
          speedOverride: GRANNY_AI_CONFIG.chaseSpeed,
        };
      }
    }

    const result = this.followPathToward(pos2D, goal, GRANNY_AI_CONFIG.chaseSpeed, context);

    if (result.arrived && !visibleTarget) {
      this.searchHeadingBaseYaw = context.yaw;
      this.searchReachedAnchor = true;
      this.searchSweepPoint = null;
      this.searchTimerSec = GRANNY_AI_CONFIG.searchDurationSec;
      this.searchElapsedSec = 0;
      this.transitionTo('search');
      return this.stepSearch(pos2D, context);
    }

    return result.input;
  }

  private stepSearch(pos2D: Vec2, context: GrannyControllerContext): ControlInput {
    this.searchTimerSec -= context.dt;
    this.searchElapsedSec += context.dt;

    // Use Scent Pulse after searching for a while without finding anyone.
    if (
      this.searchElapsedSec >= GRANNY_AI_ABILITY_RULES.scentSearchElapsedSec &&
      context.abilityState &&
      (context.matchSettings?.abilitiesEnabled.scentPulse ?? true) &&
      canUseAbility(context.abilityState, 'scent_pulse', context.nowMs, true)
    ) {
      this.pendingAbilities.push({ abilityId: 'scent_pulse' });
    }

    if (this.searchTimerSec <= 0 || !this.lastSeenPosition) {
      this.chaseTargetSessionId = null;
      this.lastSeenPosition = null;
      this.priorityHidingSpot = null;
      this.searchSweepPoint = null;
      this.transitionTo('patrol');
      return this.stepPatrol(pos2D, context);
    }

    if (!this.searchReachedAnchor) {
      const anchorResult = this.followPathToward(
        pos2D,
        this.lastSeenPosition,
        GRANNY_AI_CONFIG.searchSpeed,
        context,
      );
      if (!anchorResult.arrived) {
        return anchorResult.input;
      }
      this.searchReachedAnchor = true;
      this.searchHeadingBaseYaw = context.yaw;
    }

    // If Granny saw a survivor enter this hiding spot, stare directly into it to trigger the 2s reveal!
    if (this.priorityHidingSpot) {
      const stareYaw = yawToTarget(pos2D, {
        x: this.priorityHidingSpot.hiddenPosition.x,
        z: this.priorityHidingSpot.hiddenPosition.z,
      });
      return {
        moveForward: 0,
        moveRight: 0,
        yaw: turnToward(context.yaw, stareYaw, GRANNY_AI_CONFIG.turnSpeedRad * 1.4 * context.dt),
        pitch: 0,
        sprint: false,
        crouch: false,
        attack: false,
        speedOverride: GRANNY_AI_CONFIG.searchSpeed,
      };
    }

    if (!this.searchSweepPoint) {
      this.searchSweepPoint = this.pickSearchPoint(this.lastSeenPosition, context.map, context.doors);
    }

    if (this.searchSweepPoint) {
      const sweepResult = this.followPathToward(
        pos2D,
        this.searchSweepPoint,
        GRANNY_AI_CONFIG.searchSpeed,
        context,
      );
      if (!sweepResult.arrived) {
        return sweepResult.input;
      }
      this.searchSweepPoint = this.pickSearchPoint(this.lastSeenPosition, context.map, context.doors);
    }

    const sweepYaw = normalizeAngle(
      this.searchHeadingBaseYaw + Math.sin(this.elapsedSec * 2.1) * 1.15,
    );
    return {
      moveForward: 0,
      moveRight: 0,
      yaw: turnToward(context.yaw, sweepYaw, GRANNY_AI_CONFIG.turnSpeedRad * 0.7 * context.dt),
      pitch: 0,
      sprint: false,
      crouch: false,
      attack: false,
      speedOverride: GRANNY_AI_CONFIG.searchSpeed,
    };
  }

  private pickSearchPoint(
    anchor: Vec2,
    map: MapConfig,
    doors: readonly DoorRuntimeEntry[],
  ): Vec2 | null {
    const baseGrid = getMapNavGrid(map.id);
    const grannyGrid = applyDoorsToNavGrid(baseGrid, doors, 'granny');
    const angles = [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5, Math.PI * 0.25, -Math.PI * 0.75];
    const angle = angles[this.searchSweepAngleIndex % angles.length] ?? 0;
    this.searchSweepAngleIndex += 1;
    const candidateX = anchor.x + Math.cos(angle) * GRANNY_AI_CONFIG.searchSweepRadius;
    const candidateZ = anchor.z + Math.sin(angle) * GRANNY_AI_CONFIG.searchSweepRadius;
    const cell = findNearestWalkableCell(grannyGrid, candidateX, candidateZ, 8);
    return cell ? cellToWorld(grannyGrid, cell.cx, cell.cz) : null;
  }

  reset(): void {
    this.aiState = 'patrol';
    this.waypointIndex = 0;
    this.pauseRemainingSec = 0.4;
    this.investigateTarget = null;
    this.investigateTimerSec = 0;
    this.chaseTargetSessionId = null;
    this.lastSeenPosition = null;
    this.loseSightTimerSec = 0;
    this.searchTimerSec = 0;
    this.searchElapsedSec = 0;
    this.searchSweepPoint = null;
    this.searchReachedAnchor = false;
    this.searchSweepAngleIndex = 0;
    this.priorityHidingSpot = null;
    this.pendingDoorId = null;
    this.doorDelayRemainingSec = 0;
    this.readyToOpenDoorId = null;
    this.pendingAbilities = [];
    this.lastTrapDecisionMs = -Infinity;
    this.pendingAudioCues = [];
    this.vocalCueTimerSec = GRANNY_CUE_INTERVAL_MIN_SEC;
    this.currentPath = [];
    this.pathGoal = null;
    this.repathCooldownSec = 0;
    this.elapsedSec = 0;
    this.lastProgressPos = null;
    this.stuckTimerSec = 0;
    this.investigateTravelSec = 0;
    this.lastPathUnreachable = false;
  }
}

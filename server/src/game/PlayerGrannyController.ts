import {
  type ControlInput,
  MAX_PITCH_RADIANS,
  ROLE_RULES,
  clamp,
  normalizeAngle,
} from '@escape/shared';
import type { GrannyAbilityRequest, GrannyController } from './GrannyController.js';

/**
 * Human player input adapter implementing GrannyController.
 * Consumes validated input messages, attack triggers, and ability requests sent by the assigned player.
 */
export class PlayerGrannyController implements GrannyController {
  readonly kind = 'player' as const;
  private attackQueued = false;
  private pendingAbilities: GrannyAbilityRequest[] = [];
  private latestInput: ControlInput = {
    moveForward: 0,
    moveRight: 0,
    yaw: 0,
    pitch: 0,
    sprint: false,
    crouch: false,
    attack: false,
  };

  setInput(input: Omit<ControlInput, 'attack' | 'speedOverride'>): void {
    this.latestInput = {
      moveForward: clamp(input.moveForward, -1, 1),
      moveRight: clamp(input.moveRight, -1, 1),
      yaw: normalizeAngle(input.yaw),
      pitch: clamp(input.pitch, -MAX_PITCH_RADIANS, MAX_PITCH_RADIANS),
      sprint: input.sprint,
      crouch: false,
      attack: false,
      speedOverride: ROLE_RULES.granny.moveSpeed,
    };
  }

  queueAttack(): void {
    this.attackQueued = true;
  }

  queueAbility(req: GrannyAbilityRequest): void {
    this.pendingAbilities.push(req);
  }

  consumeAbilityRequests(): ReadonlyArray<GrannyAbilityRequest> {
    if (this.pendingAbilities.length === 0) return [];
    const copy = this.pendingAbilities.slice();
    this.pendingAbilities = [];
    return copy;
  }

  getInput(): ControlInput {
    const attack = this.attackQueued;
    this.attackQueued = false;
    return {
      ...this.latestInput,
      attack,
    };
  }

  reset(): void {
    this.attackQueued = false;
    this.pendingAbilities = [];
    this.latestInput = {
      moveForward: 0,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: false,
      crouch: false,
      attack: false,
    };
  }
}

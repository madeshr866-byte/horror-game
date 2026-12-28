import { GRANNY_ABILITIES, SURVIVOR_COUNTERPLAY } from './constants.js';
import type { MapConfig, ObjectiveStepConfig } from './mapSchema.js';

export interface TrapRecord {
  id: string;
  x: number;
  z: number;
  placedAtMs: number;
  ownerCleared: boolean;
  consumed: boolean;
}

export function canTrapTriggerForSurvivor(
  trap: TrapRecord,
  px: number,
  pz: number,
): boolean {
  if (trap.consumed) return false;
  return Math.hypot(px - trap.x, pz - trap.z) <= GRANNY_ABILITIES.bearTrap.triggerRadius;
}

export function updateTrapGrannyArming(
  trap: TrapRecord,
  grannyX: number,
  grannyZ: number,
): void {
  if (trap.consumed || trap.ownerCleared) return;
  const dist = Math.hypot(grannyX - trap.x, grannyZ - trap.z);
  if (dist >= GRANNY_ABILITIES.bearTrap.grannyArmClearDist) {
    trap.ownerCleared = true;
  }
}

export function canTrapTriggerForGranny(
  trap: TrapRecord,
  grannyX: number,
  grannyZ: number,
  nowMs: number,
): boolean {
  if (trap.consumed) return false;
  const ageMs = nowMs - trap.placedAtMs;
  if (!trap.ownerCleared && ageMs < GRANNY_ABILITIES.bearTrap.grannyArmDelayMs) {
    return false;
  }
  return Math.hypot(grannyX - trap.x, grannyZ - trap.z) <= GRANNY_ABILITIES.bearTrap.triggerRadius;
}

export interface HoldProgressResult {
  progressSec: number;
  ratio: number;
  complete: boolean;
}

export function stepHoldProgress(
  currentSec: number,
  dtSec: number,
  requiredSec: number,
): HoldProgressResult {
  const safeReq = Math.max(0.05, requiredSec);
  const nextSec = Math.min(safeReq, currentSec + Math.max(0, dtSec));
  return {
    progressSec: nextSec,
    ratio: nextSec / safeReq,
    complete: nextSec >= safeReq,
  };
}

export function shouldEnterDowned(
  remainingLives: number,
  totalSurvivors: number,
  otherNonEliminatedSurvivors: number,
): boolean {
  if (remainingLives > 0) return false;
  // In solo (1 survivor total), skip downed state and eliminate immediately.
  if (totalSurvivors < 2) return false;
  return otherNonEliminatedSurvivors > 0;
}

export function getRequiredCountForStep(
  step: ObjectiveStepConfig,
  configuredObjectiveItemCount?: number,
): number {
  if (step.requiredCount !== undefined && step.requiredCount >= 1) {
    if (
      configuredObjectiveItemCount !== undefined &&
      (step.kind === 'collect_item' || step.kind === 'use_item_at_station') &&
      (step.itemKind === 'fuse' || step.itemKind === 'battery')
    ) {
      return Math.max(1, configuredObjectiveItemCount);
    }
    return step.requiredCount;
  }
  return 1;
}

export function getActiveObjectiveStep(
  map: MapConfig,
  completedIds: ReadonlySet<string>,
): ObjectiveStepConfig | null {
  for (const step of map.objectiveChain) {
    if (completedIds.has(step.id)) continue;
    if (step.requiresStepId && !completedIds.has(step.requiresStepId)) {
      continue;
    }
    return step;
  }
  return null;
}

export function formatObjectiveProgressLabel(
  step: ObjectiveStepConfig,
  currentCount: number,
  requiredCount: number,
): string {
  if (requiredCount > 1) {
    return `${step.label} (${Math.min(currentCount, requiredCount)}/${requiredCount})`;
  }
  return step.label;
}

export function isWithinReviveRange(ax: number, az: number, bx: number, bz: number): boolean {
  return Math.hypot(ax - bx, az - bz) <= SURVIVOR_COUNTERPLAY.reviveRange;
}

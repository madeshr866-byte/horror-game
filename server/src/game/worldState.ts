import {
  type BlockoutBoxConfig,
  type DoorRuntimeEntry,
  type DoorState,
  type MapConfig,
  type SpatialColliderHash,
  buildSpatialColliderHash,
  doorToColliderBox,
  formatObjectiveProgressLabel,
  getActiveObjectiveStep,
  getRequiredCountForStep,
} from '@escape/shared';
import type { GameState } from '../state/GameState.js';

export function getDoorRuntimeEntries(
  map: MapConfig,
  state: GameState,
): DoorRuntimeEntry[] {
  const nowMs = state.serverTime;
  return map.doors.map((door) => {
    const schema = state.doors.get(door.id);
    const grannyLocked = schema !== undefined && schema.lockedByGrannyUntil > nowMs;
    const doorState: DoorState = grannyLocked
      ? 'closed' // Passable for Granny in nav grid; survivor blocking enforced separately.
      : schema?.state === 'open'
        ? 'open'
        : schema?.state === 'locked'
          ? 'locked'
          : 'closed';
    return { door, state: doorState };
  });
}

export function getEffectiveColliders(
  map: MapConfig,
  doorEntries: readonly DoorRuntimeEntry[],
): BlockoutBoxConfig[] {
  const dynamicDoors: BlockoutBoxConfig[] = [];
  for (const entry of doorEntries) {
    if (entry.state !== 'open') {
      dynamicDoors.push(doorToColliderBox(entry.door, entry.state));
    }
  }
  if (dynamicDoors.length === 0) {
    return map.boxes as BlockoutBoxConfig[];
  }
  return [...map.boxes, ...dynamicDoors];
}

export interface ColliderBundle {
  doorKey: string;
  colliders: BlockoutBoxConfig[];
  spatialHash: SpatialColliderHash;
}

export function getCachedColliderBundle(
  map: MapConfig,
  doorEntries: readonly DoorRuntimeEntry[],
  prev: ColliderBundle | null,
): ColliderBundle {
  let doorKey = '';
  for (let i = 0; i < doorEntries.length; i += 1) {
    doorKey += doorEntries[i]!.state[0];
  }
  if (prev && prev.doorKey === doorKey) {
    return prev;
  }
  const colliders = getEffectiveColliders(map, doorEntries);
  return {
    doorKey,
    colliders,
    spatialHash: buildSpatialColliderHash(colliders),
  };
}

export interface ObjectiveStatus {
  label: string;
  current: number;
  required: number;
}

export function computeCurrentObjectiveStatus(
  map: MapConfig,
  completedIds: ReadonlySet<string>,
  stepProgress: ReadonlyMap<string, number>,
  objectiveItemCount: number,
): ObjectiveStatus {
  const activeStep = getActiveObjectiveStep(map, completedIds);
  if (activeStep) {
    const required = getRequiredCountForStep(activeStep, objectiveItemCount);
    const current = stepProgress.get(activeStep.id) ?? 0;
    return {
      label: formatObjectiveProgressLabel(activeStep, current, required),
      current: Math.min(current, required),
      required,
    };
  }
  const fallback =
    map.objectiveChain.length > 0
      ? map.objectiveChain[map.objectiveChain.length - 1]!.label
      : 'Escape';
  return { label: fallback, current: 1, required: 1 };
}

export function computeCurrentObjectiveLabel(
  map: MapConfig,
  completedIds: ReadonlySet<string>,
  stepProgress: ReadonlyMap<string, number> = new Map(),
  objectiveItemCount = 2,
): string {
  return computeCurrentObjectiveStatus(map, completedIds, stepProgress, objectiveItemCount).label;
}

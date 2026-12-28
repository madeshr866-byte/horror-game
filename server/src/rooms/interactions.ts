import { type Client } from '@colyseus/core';
import {
  type BlockoutBoxConfig,
  DOOR_UNLOCK_DEBOUNCE_MS,
  type DoorConfig,
  GRANNY_AI_CONFIG,
  type HidingSpotConfig,
  INTERACT_RANGE,
  ITEM_TYPE_CATALOG,
  type ItemKind,
  MAX_INVENTORY_SIZE,
  type MapConfig,
  type NoiseSource,
  type ObjectiveStationConfig,
  ServerMessage,
  type SoundId,
  getEffectiveViewRange,
  getRequiredCountForStep,
  refillFlashlightBattery,
} from '@escape/shared';
import type { AIGrannyController } from '../game/AIGrannyController.js';
import type { GrannyActor } from '../game/GrannyActor.js';
import {
  type GameState,
  InventoryItemSchema,
  type PlayerSchema,
  WorldItemSchema,
} from '../state/GameState.js';

export interface InteractionContext {
  state: GameState;
  map: MapConfig;
  colliders: readonly BlockoutBoxConfig[];
  grannyActor: GrannyActor | null;
  completedStepIds: Set<string>;
  stepProgress: Map<string, number>;
  stationProgress: Map<string, number>;
  collectedItemIds: Set<string>;
  objectiveItemCount: number;
  /** Keyed by `${sessionId}:${doorId}` -> epoch ms until which toggles are ignored after unlock-and-open. */
  doorUnlockDebounce?: Map<string, number>;
  emitNoise: (x: number, z: number, source: NoiseSource, emitterId: string, nowMs: number) => void;
  emitAudioCue: (soundId: SoundId, x: number, z: number, sourceId: string, volume?: number) => void;
  markStepComplete: (stepId: string) => void;
  syncObjectiveProgress: () => void;
  onHideEnter?: () => void;
  broadcastDoorUpdated: (doorId: string, state: 'open' | 'closed' | 'locked', bySessionId: string, slammed: boolean) => void;
}

function sendFeedback(client: Client, message: string, isError: boolean): void {
  client.send(ServerMessage.InteractionFeedback, { message, isError });
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function handleDoorInteract(
  ctx: InteractionContext,
  client: Client,
  player: PlayerSchema,
  doorCfg: DoorConfig,
  slam: boolean,
  nowMs: number,
): void {
  const doorState = ctx.state.doors.get(doorCfg.id);
  if (!doorState) return;

  const debounceKey = `${player.sessionId}:${doorCfg.id}`;
  const debounceUntil = ctx.doorUnlockDebounce?.get(debounceKey) ?? 0;
  if (nowMs < debounceUntil) {
    return;
  }

  const d = dist2D(player.x, player.z, doorCfg.position.x, doorCfg.position.z);
  const doorHalfSpan = Math.max(doorCfg.size.x, doorCfg.size.z) * 0.5;
  if (d > INTERACT_RANGE + doorHalfSpan * 0.4) {
    sendFeedback(client, 'Too far from door.', true);
    return;
  }

  // Temporary Door Lock placed by Granny blocks survivors only; Granny can pass/open it.
  const lockedByGranny = doorState.lockedByGrannyUntil > nowMs;
  if (lockedByGranny && player.role !== 'granny') {
    const secs = Math.max(1, Math.ceil((doorState.lockedByGrannyUntil - nowMs) / 1000));
    ctx.emitAudioCue('door_locked', doorCfg.position.x, doorCfg.position.z, player.sessionId);
    sendFeedback(client, `${doorCfg.label} is locked by Granny (${secs}s).`, true);
    return;
  }

  if (doorState.state === 'locked') {
    if (player.role === 'granny') {
      ctx.emitAudioCue('door_locked', doorCfg.position.x, doorCfg.position.z, player.sessionId);
      sendFeedback(client, `${doorCfg.label} is locked.`, true);
      return;
    }

    if (doorCfg.requiresStepId && !ctx.completedStepIds.has(doorCfg.requiresStepId)) {
      ctx.emitAudioCue('door_locked', doorCfg.position.x, doorCfg.position.z, player.sessionId);
      const reqStep = ctx.map.objectiveChain.find((s) => s.id === doorCfg.requiresStepId);
      sendFeedback(
        client,
        reqStep ? `Complete first: ${reqStep.label}` : 'Power required first.',
        true,
      );
      return;
    }

    const keyIndex = doorCfg.keyId
      ? findInventoryIndex(player, 'key', doorCfg.keyId)
      : -1;
    if (doorCfg.keyId && keyIndex === -1) {
      ctx.emitAudioCue('door_locked', doorCfg.position.x, doorCfg.position.z, player.sessionId);
      sendFeedback(client, 'Locked — requires matching key.', true);
      return;
    }

    if (keyIndex !== -1) {
      player.inventory.splice(keyIndex, 1);
    }

    doorState.state = 'open';
    doorState.slammed = false;
    doorState.lockedByGrannyUntil = 0;
    ctx.doorUnlockDebounce?.set(debounceKey, nowMs + DOOR_UNLOCK_DEBOUNCE_MS);
    ctx.emitNoise(doorCfg.position.x, doorCfg.position.z, 'door_toggle', player.sessionId, nowMs);
    ctx.emitAudioCue('exit_unlock', doorCfg.position.x, doorCfg.position.z, player.sessionId);
    ctx.broadcastDoorUpdated(doorCfg.id, 'open', player.sessionId, false);

    for (const step of ctx.map.objectiveChain) {
      if (step.kind === 'unlock_door' && step.targetId === doorCfg.id) {
        ctx.markStepComplete(step.id);
      }
    }
    sendFeedback(client, `Unlocked and opened ${doorCfg.label}.`, false);
    return;
  }

  if (doorState.state === 'closed') {
    doorState.state = 'open';
    doorState.slammed = false;
    doorState.lockedByGrannyUntil = 0;
    ctx.emitNoise(doorCfg.position.x, doorCfg.position.z, 'door_toggle', player.sessionId, nowMs);
    ctx.emitAudioCue('door_open', doorCfg.position.x, doorCfg.position.z, player.sessionId);
    ctx.broadcastDoorUpdated(doorCfg.id, 'open', player.sessionId, false);
    return;
  }

  doorState.state = 'closed';
  doorState.slammed = slam;
  ctx.emitNoise(
    doorCfg.position.x,
    doorCfg.position.z,
    slam ? 'door_slam' : 'door_toggle',
    player.sessionId,
    nowMs,
  );
  ctx.emitAudioCue(
    slam ? 'door_slam' : 'door_close',
    doorCfg.position.x,
    doorCfg.position.z,
    player.sessionId,
  );
  ctx.broadcastDoorUpdated(doorCfg.id, 'closed', player.sessionId, slam);
  if (slam) {
    sendFeedback(client, `Slammed ${doorCfg.label}!`, false);
  }
}

function handleHidingSpotInteract(
  ctx: InteractionContext,
  client: Client,
  player: PlayerSchema,
  spotCfg: HidingSpotConfig,
): void {
  if (player.role === 'granny') {
    sendFeedback(client, 'Granny cannot hide.', true);
    return;
  }

  const spotState = ctx.state.hidingSpots.get(spotCfg.id);
  if (!spotState) return;

  if (spotState.occupantSessionId !== '' && spotState.occupantSessionId !== player.sessionId) {
    sendFeedback(client, 'Someone is already hiding here.', true);
    return;
  }

  const d = dist2D(player.x, player.z, spotCfg.entryPosition.x, spotCfg.entryPosition.z);
  if (d > INTERACT_RANGE + 0.5) {
    sendFeedback(client, 'Move closer to hide.', true);
    return;
  }

  let aiSawPlayerEnter = false;
  const controller = ctx.grannyActor?.getController();
  if (ctx.grannyActor && controller?.kind === 'ai') {
    const ai = controller as AIGrannyController;
    const range = getEffectiveViewRange(GRANNY_AI_CONFIG.viewRange, player.flashlightOn);
    aiSawPlayerEnter = ai.canSeePoint(
      { x: ctx.grannyActor.state.x, z: ctx.grannyActor.state.z },
      ctx.grannyActor.state.yaw,
      { x: player.x, z: player.z },
      ctx.colliders,
      range,
    );
  }

  spotState.occupantSessionId = player.sessionId;
  player.hidingSpotId = spotCfg.id;
  player.crouching = false;
  player.sprinting = false;
  player.flashlightOn = false;
  player.x = spotCfg.hiddenPosition.x;
  player.y = spotCfg.hiddenPosition.y;
  player.z = spotCfg.hiddenPosition.z;
  player.yaw = spotCfg.facingYaw;

  ctx.emitAudioCue('hide_enter', spotCfg.entryPosition.x, spotCfg.entryPosition.z, player.sessionId);
  ctx.onHideEnter?.();

  if (aiSawPlayerEnter) {
    ctx.grannyActor?.notifySurvivorHid(spotCfg, true);
  }

  sendFeedback(client, `Hidden in ${spotCfg.label}. Press E to exit.`, false);
}

export function exitHidingSpot(
  ctx: InteractionContext,
  player: PlayerSchema,
): void {
  if (!player.hidingSpotId) return;
  const spotCfg = ctx.map.hidingSpots.find((s) => s.id === player.hidingSpotId);
  const spotState = ctx.state.hidingSpots.get(player.hidingSpotId);
  if (spotState && spotState.occupantSessionId === player.sessionId) {
    spotState.occupantSessionId = '';
  }
  if (spotCfg) {
    player.x = spotCfg.entryPosition.x;
    player.y = spotCfg.entryPosition.y;
    player.z = spotCfg.entryPosition.z;
    ctx.emitAudioCue('hide_exit', spotCfg.entryPosition.x, spotCfg.entryPosition.z, player.sessionId);
  }
  player.hidingSpotId = '';
}

function handleWorldItemInteract(
  ctx: InteractionContext,
  client: Client,
  player: PlayerSchema,
  item: WorldItemSchema,
): void {
  if (player.role === 'granny') {
    sendFeedback(client, 'Granny cannot pick up items.', true);
    return;
  }

  const d = dist2D(player.x, player.z, item.x, item.z);
  if (d > INTERACT_RANGE + 0.3) {
    sendFeedback(client, 'Too far from item.', true);
    return;
  }

  // Flashlight cells consume immediately on pickup to refill the flashlight only.
  if (item.kind === 'cell') {
    player.flashlightBattery = refillFlashlightBattery(player.flashlightBattery);
    if (!ctx.collectedItemIds.has(item.id)) {
      ctx.collectedItemIds.add(item.id);
      player.itemsFound += 1;
    }
    ctx.state.worldItems.delete(item.id);
    ctx.emitAudioCue('item_pickup', item.x, item.z, player.sessionId);
    sendFeedback(client, `Used ${item.name} (+flashlight charge).`, false);
    return;
  }

  if (player.inventory.length >= MAX_INVENTORY_SIZE) {
    sendFeedback(client, `Inventory full (${MAX_INVENTORY_SIZE}/${MAX_INVENTORY_SIZE}). Press G to drop.`, true);
    return;
  }

  const invItem = new InventoryItemSchema();
  invItem.id = item.id;
  invItem.kind = item.kind;
  invItem.name = item.name;
  invItem.keyId = item.keyId;
  invItem.colorHex = item.colorHex;
  player.inventory.push(invItem);

  if (!ctx.collectedItemIds.has(item.id)) {
    player.itemsFound += 1;
  }
  ctx.state.worldItems.delete(item.id);
  ctx.emitAudioCue(
    item.kind === 'key' ? 'key_pickup' : 'item_pickup',
    item.x,
    item.z,
    player.sessionId,
  );

  recordItemCollectedForObjectives(ctx, item.id, item.kind as ItemKind, item.keyId);

  sendFeedback(
    client,
    item.kind === 'noise_maker'
      ? `Picked up ${item.name} (Right-click to throw).`
      : `Picked up ${item.name}.`,
    false,
  );
}

function recordItemCollectedForObjectives(
  ctx: InteractionContext,
  itemId: string,
  itemKind: ItemKind,
  keyId: string,
): void {
  const alreadyCounted = ctx.collectedItemIds.has(itemId);
  if (!alreadyCounted) {
    ctx.collectedItemIds.add(itemId);
  }

  for (const step of ctx.map.objectiveChain) {
    if (step.kind !== 'collect_item') continue;
    const matches =
      step.targetId === itemId ||
      (step.targetIds !== undefined && step.targetIds.includes(itemId)) ||
      (step.itemKind === itemKind && (!step.keyId || step.keyId === keyId));
    if (!matches || alreadyCounted) continue;

    const required = getRequiredCountForStep(step, ctx.objectiveItemCount);
    const next = (ctx.stepProgress.get(step.id) ?? 0) + 1;
    ctx.stepProgress.set(step.id, next);
    ctx.state.stepProgress.set(step.id, next);
    if (next >= required) {
      ctx.markStepComplete(step.id);
    } else {
      ctx.syncObjectiveProgress();
    }
  }
}

function handleStationInteract(
  ctx: InteractionContext,
  client: Client,
  player: PlayerSchema,
  station: ObjectiveStationConfig,
  nowMs: number,
): void {
  if (player.role === 'granny') {
    sendFeedback(client, 'Granny cannot use objective stations.', true);
    return;
  }

  const d = dist2D(player.x, player.z, station.position.x, station.position.z);
  if (d > INTERACT_RANGE + 0.5) {
    sendFeedback(client, 'Move closer to interact.', true);
    return;
  }

  const matchingStep = ctx.map.objectiveChain.find(
    (s) => s.kind === 'use_item_at_station' && s.targetId === station.id,
  );
  if (matchingStep && ctx.completedStepIds.has(matchingStep.id)) {
    sendFeedback(client, `${station.label} is already active.`, false);
    return;
  }

  if (station.requiresStepId && !ctx.completedStepIds.has(station.requiresStepId)) {
    sendFeedback(client, 'Another step must be completed first.', true);
    return;
  }

  const requiredCount = matchingStep
    ? getRequiredCountForStep(matchingStep, ctx.objectiveItemCount)
    : station.requiredCount ?? 1;

  if (station.requiredItemKind) {
    const idx = findInventoryIndex(player, station.requiredItemKind, station.requiredKeyId);
    if (idx === -1) {
      sendFeedback(client, `Requires ${ITEM_TYPE_CATALOG[station.requiredItemKind].defaultName}.`, true);
      return;
    }
    player.inventory.splice(idx, 1);
  }

  const nextStationCount = (ctx.stationProgress.get(station.id) ?? 0) + 1;
  ctx.stationProgress.set(station.id, nextStationCount);
  ctx.state.stationProgress.set(station.id, nextStationCount);

  if (matchingStep) {
    ctx.stepProgress.set(matchingStep.id, nextStationCount);
    ctx.state.stepProgress.set(matchingStep.id, nextStationCount);
  }

  ctx.emitNoise(station.position.x, station.position.z, 'door_toggle', player.sessionId, nowMs);
  ctx.emitAudioCue(
    station.kind === 'generator' ? 'generator_start' : 'fuse_activate',
    station.position.x,
    station.position.z,
    player.sessionId,
  );

  if (nextStationCount >= requiredCount) {
    if (matchingStep) {
      ctx.markStepComplete(matchingStep.id);
    }
    if (station.unlocksDoorId) {
      const door = ctx.state.doors.get(station.unlocksDoorId);
      if (door && door.state === 'locked') {
        door.state = 'closed';
        ctx.broadcastDoorUpdated(station.unlocksDoorId, 'closed', player.sessionId, false);
      }
    }
    sendFeedback(client, `${station.label} activated!`, false);
  } else {
    ctx.syncObjectiveProgress();
    sendFeedback(
      client,
      `${station.label} progress: ${nextStationCount}/${requiredCount}.`,
      false,
    );
  }
}

export function findInventoryIndex(
  player: PlayerSchema,
  kind: ItemKind,
  keyId?: string,
): number {
  for (let i = 0; i < player.inventory.length; i += 1) {
    const item = player.inventory[i];
    if (!item) continue;
    if (item.kind !== kind) continue;
    if (keyId && item.keyId !== keyId) continue;
    return i;
  }
  return -1;
}

export function processInteractRequest(
  ctx: InteractionContext,
  client: Client,
  player: PlayerSchema,
  targetId: string,
  slam: boolean,
  nowMs: number,
): void {
  if (player.status !== 'alive') return;

  if (player.hidingSpotId !== '') {
    exitHidingSpot(ctx, player);
    sendFeedback(client, 'Left hiding spot.', false);
    return;
  }

  const doorCfg = ctx.map.doors.find((d) => d.id === targetId);
  if (doorCfg) {
    handleDoorInteract(ctx, client, player, doorCfg, slam, nowMs);
    return;
  }

  const spotCfg = ctx.map.hidingSpots.find((s) => s.id === targetId);
  if (spotCfg) {
    handleHidingSpotInteract(ctx, client, player, spotCfg);
    return;
  }

  const worldItem = ctx.state.worldItems.get(targetId);
  if (worldItem) {
    handleWorldItemInteract(ctx, client, player, worldItem);
    return;
  }

  const station = ctx.map.objectiveStations.find((st) => st.id === targetId);
  if (station) {
    handleStationInteract(ctx, client, player, station, nowMs);
  }
}

export function dropFirstInventoryItem(
  ctx: InteractionContext,
  player: PlayerSchema,
): WorldItemSchema | null {
  if (player.inventory.length === 0) return null;
  const dropped = player.inventory.splice(0, 1)[0];
  if (!dropped) return null;

  const worldItem = new WorldItemSchema();
  worldItem.id = dropped.id;
  worldItem.kind = dropped.kind;
  worldItem.name = dropped.name;
  worldItem.keyId = dropped.keyId;
  worldItem.colorHex = dropped.colorHex;
  worldItem.slotId = 'dropped';
  worldItem.x = player.x;
  worldItem.y = 0;
  worldItem.z = player.z;
  ctx.state.worldItems.set(worldItem.id, worldItem);
  return worldItem;
}

export function giveDebugItem(
  ctx: InteractionContext,
  player: PlayerSchema,
  kind: ItemKind,
  requestedKeyId?: string,
): InventoryItemSchema {
  if (kind === 'cell') {
    player.flashlightBattery = refillFlashlightBattery(player.flashlightBattery);
    const cellItem = new InventoryItemSchema();
    cellItem.id = `debug-cell-${Date.now()}`;
    cellItem.kind = 'cell';
    cellItem.name = ITEM_TYPE_CATALOG.cell.defaultName;
    cellItem.keyId = '';
    cellItem.colorHex = ITEM_TYPE_CATALOG.cell.colorHex;
    return cellItem;
  }

  if (player.inventory.length >= MAX_INVENTORY_SIZE) {
    player.inventory.splice(0, 1);
  }

  const exitDoor = ctx.map.doors.find((d) => d.isExit && d.keyId);
  const keyId =
    kind === 'key'
      ? requestedKeyId && requestedKeyId.length > 0
        ? requestedKeyId
        : exitDoor?.keyId ?? 'debug-key'
      : '';

  const matchingDef = ctx.map.itemPool.find(
    (def) => def.kind === kind && (!keyId || def.keyId === keyId),
  );
  const catalog = ITEM_TYPE_CATALOG[kind];

  const invItem = new InventoryItemSchema();
  invItem.id = `debug-${kind}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  invItem.kind = kind;
  invItem.name = matchingDef?.name ?? (kind === 'key' ? 'Exit Key' : catalog.defaultName);
  invItem.keyId = keyId;
  invItem.colorHex = matchingDef?.colorHex ?? catalog.colorHex;
  player.inventory.push(invItem);

  recordItemCollectedForObjectives(ctx, invItem.id, kind, keyId);

  return invItem;
}

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DOOR_UNLOCK_DEBOUNCE_MS,
  getMapConfig,
} from '@escape/shared';
import { processInteractRequest } from '../dist/rooms/interactions.js';
import {
  DoorSchema,
  GameState,
  InventoryItemSchema,
  PlayerSchema,
} from '../dist/state/GameState.js';

function makeFakeClient(sessionId) {
  const sent = [];
  return {
    sessionId,
    sent,
    send(type, payload) {
      sent.push({ type, payload });
    },
  };
}

describe('Door unlock-and-open debounce', () => {
  it('ignores a second toggle on the same door from the same player for 1 s after unlock-and-open', () => {
    const map = getMapConfig('house');
    const exitDoor = map.doors.find((d) => d.id === 'house-door-exit');
    assert.ok(exitDoor);

    const state = new GameState();
    const doorSchema = new DoorSchema();
    doorSchema.id = exitDoor.id;
    doorSchema.state = 'locked';
    state.doors.set(exitDoor.id, doorSchema);

    const p1 = new PlayerSchema();
    p1.sessionId = 'p1';
    p1.role = 'survivor';
    p1.status = 'alive';
    p1.x = exitDoor.position.x;
    p1.z = exitDoor.position.z - 0.8;
    const key = new InventoryItemSchema();
    key.id = 'k1';
    key.kind = 'key';
    key.keyId = exitDoor.keyId;
    key.name = 'Front Door Key';
    p1.inventory.push(key);
    state.players.set(p1.sessionId, p1);

    const p2 = new PlayerSchema();
    p2.sessionId = 'p2';
    p2.role = 'survivor';
    p2.status = 'alive';
    p2.x = exitDoor.position.x;
    p2.z = exitDoor.position.z - 0.8;
    state.players.set(p2.sessionId, p2);

    const completedStepIds = new Set(
      exitDoor.requiresStepId ? [exitDoor.requiresStepId] : [],
    );
    const doorUnlockDebounce = new Map();
    const ctx = {
      state,
      map,
      colliders: map.boxes,
      grannyActor: null,
      completedStepIds,
      stepProgress: new Map(),
      stationProgress: new Map(),
      collectedItemIds: new Set(),
      objectiveItemCount: 2,
      doorUnlockDebounce,
      emitNoise() {},
      emitAudioCue() {},
      markStepComplete(id) {
        completedStepIds.add(id);
      },
      syncObjectiveProgress() {},
      broadcastDoorUpdated() {},
    };

    const c1 = makeFakeClient('p1');
    const c2 = makeFakeClient('p2');
    const t0 = 10_000;

    // Unlock + open at t0
    processInteractRequest(ctx, c1, p1, exitDoor.id, false, t0);
    assert.equal(doorSchema.state, 'open');

    // Immediate double-press from same player (200 ms and 999 ms later) must be ignored
    processInteractRequest(ctx, c1, p1, exitDoor.id, false, t0 + 200);
    assert.equal(doorSchema.state, 'open', 'Toggle 200ms after unlock must be ignored');
    processInteractRequest(ctx, c1, p1, exitDoor.id, false, t0 + DOOR_UNLOCK_DEBOUNCE_MS - 1);
    assert.equal(doorSchema.state, 'open', 'Toggle 999ms after unlock must be ignored');

    // After 1 s debounce expires, same player CAN close the door
    processInteractRequest(ctx, c1, p1, exitDoor.id, false, t0 + DOOR_UNLOCK_DEBOUNCE_MS + 5);
    assert.equal(doorSchema.state, 'closed', 'Toggle after 1s debounce must succeed');

    // Another player is NOT blocked by p1's debounce
    doorSchema.state = 'open';
    doorUnlockDebounce.set(`p1:${exitDoor.id}`, t0 + 5000);
    processInteractRequest(ctx, c2, p2, exitDoor.id, false, t0 + 2000);
    assert.equal(doorSchema.state, 'closed', 'Other player must not be blocked by p1 debounce');
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GRANNY_AI_ABILITY_RULES,
  createInitialAbilityState,
  getMapConfig,
} from '@escape/shared';
import { AIGrannyController } from '../dist/game/AIGrannyController.js';

function makeContext(overrides = {}) {
  const map = getMapConfig('forest');
  const doors = map.doors.map((door) => ({ door, state: door.initialState }));
  return {
    map,
    colliders: map.boxes.filter((b) => b.collidable),
    doors,
    position: { x: 0, y: 0, z: -12.5 },
    yaw: Math.PI, // facing south (+Z)
    targets: [],
    dt: 0.1,
    nowMs: 10_000,
    activeTraps: [],
    abilityState: createInitialAbilityState(),
    ...overrides,
  };
}

describe('AI Granny deterministic ability usage', () => {
  it('queues Bear Trap near a door/hiding spot during PATROL', () => {
    const ai = new AIGrannyController();
    const map = getMapConfig('apartment');
    const door = map.doors.find((d) => d.initialState === 'closed');
    assert.ok(door);

    const ctx = makeContext({
      map,
      colliders: map.boxes.filter((b) => b.collidable),
      doors: map.doors.map((d) => ({ door: d, state: d.initialState })),
      position: { x: door.position.x, y: 0, z: door.position.z + 1.4 },
      nowMs: 10_000,
    });
    ai.reset(ctx.position, 0);
    let reqs = [];
    for (let i = 0; i < 6; i += 1) {
      ai.getInput({ ...ctx, nowMs: 10_000 + i * 100 });
      reqs.push(...ai.consumeAbilityRequests());
    }
    assert.ok(
      reqs.some((r) => r.abilityId === 'bear_trap'),
      `Expected bear_trap queued in PATROL near door, got ${JSON.stringify(reqs)}`,
    );
  });

  it('queues Lunge when chasing a visible survivor within [lungeMinDist, lungeMaxDist]', () => {
    const ai = new AIGrannyController();
    ai.reset({ x: 0, y: 0, z: 24 }, 0); // face north (-Z) down the open south trail
    const target = {
      sessionId: 'surv-1',
      x: 0,
      y: 0,
      z: 18, // 6 m north -> clear LOS and inside [2.6, 11.0] m
      status: 'alive',
      hidingSpotId: '',
      flashlightOn: false,
    };
    const ctx = makeContext({
      position: { x: 0, y: 0, z: 24 },
      yaw: 0,
      targets: [target],
      nowMs: 12_000,
    });
    ai.getInput(ctx);
    assert.equal(ai.getDebugInfo().aiState, 'chase');
    const reqs = ai.consumeAbilityRequests();
    assert.ok(
      reqs.some((r) => r.abilityId === 'lunge'),
      `Expected lunge queued in CHASE, got ${JSON.stringify(reqs)}`,
    );
  });

  it('queues Scent Pulse only after searching >= scentSearchElapsedSec (4 s)', () => {
    const ai = new AIGrannyController();
    ai.reset({ x: 0, y: 0, z: 24 }, 0);
    const target = {
      sessionId: 'surv-1',
      x: 0,
      y: 0,
      z: 20, // 4 m away along open south trail
      status: 'alive',
      hidingSpotId: '',
      flashlightOn: false,
    };

    // Enter CHASE first, then survivor disappears (e.g., behind cover / hidden)
    const ab = createInitialAbilityState();
    ab.lungeReadyAtMs = 999_999; // keep lunge on cooldown so only scent_pulse matters
    ai.getInput(makeContext({ position: { x: 0, y: 0, z: 24 }, yaw: 0, targets: [target], abilityState: ab, nowMs: 10_000 }));
    assert.equal(ai.getDebugInfo().aiState, 'chase');
    ai.consumeAbilityRequests();

    // Remove visibility so Granny loses sight and transitions to SEARCH
    let now = 10_100;
    for (let i = 0; i < 20; i += 1) {
      now += 100;
      ai.getInput(makeContext({ position: { x: 0, y: 0, z: 20.0 }, yaw: 0, targets: [], abilityState: ab, nowMs: now }));
      if (ai.getDebugInfo().aiState === 'search') break;
    }
    assert.equal(ai.getDebugInfo().aiState, 'search', 'Expected AI to enter SEARCH after losing target');

    // Step 3.5 s in SEARCH -> must NOT fire Scent Pulse yet
    let earlyFired = false;
    for (let t = 0; t < 3.5; t += 0.1) {
      now += 100;
      ai.getInput(makeContext({ position: { x: 0, y: 0, z: 20.0 }, yaw: 0, targets: [], abilityState: ab, nowMs: now }));
      if (ai.consumeAbilityRequests().some((r) => r.abilityId === 'scent_pulse')) {
        earlyFired = true;
      }
    }
    assert.equal(earlyFired, false, 'Scent Pulse must not fire before 4 s in SEARCH');

    // Step past scentSearchElapsedSec (4.0 s) -> MUST fire Scent Pulse
    let fired = false;
    for (let t = 0; t < GRANNY_AI_ABILITY_RULES.scentSearchElapsedSec; t += 0.1) {
      now += 100;
      ai.getInput(makeContext({ position: { x: -10, y: 0, z: 2.0 }, yaw: 0, targets: [], abilityState: ab, nowMs: now }));
      if (ai.consumeAbilityRequests().some((r) => r.abilityId === 'scent_pulse')) {
        fired = true;
        break;
      }
    }
    assert.equal(fired, true, 'Expected Scent Pulse queued after >= 4 s in SEARCH');
  });
});

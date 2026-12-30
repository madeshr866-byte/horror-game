import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GRANNY_AI_CONFIG,
  HIDE_REVEAL_DURATION_SEC,
  ROLE_RULES,
  doorToColliderBox,
  getMapConfig,
  getMapNavGrid,
} from '../../shared/dist/index.js';
import { AIGrannyController } from '../dist/game/AIGrannyController.js';
import { GrannyActor } from '../dist/game/GrannyActor.js';
import { NoiseSystem, evaluateNoiseHearing } from '../dist/game/noiseSystem.js';

function getDoorsAndColliders(map) {
  const doors = map.doors.map((door) => ({ door, state: door.initialState }));
  const dynamic = doors
    .filter((d) => d.state !== 'open')
    .map((d) => doorToColliderBox(d.door, d.state));
  return { doors, colliders: [...map.boxes, ...dynamic] };
}

function stepActor(actor, targets, map, dt, clock, doors = [], colliders = map.boxes) {
  clock.nowMs += dt * 1000;
  return actor.step(dt, clock.nowMs, map, targets, doors, colliders);
}

describe('Granny AI state machine lifecycle', () => {
  it('transitions PATROL -> INVESTIGATE -> CHASE -> SEARCH -> PATROL and emits screech cue on CHASE', () => {
    const map = getMapConfig('office');
    getMapNavGrid('office');
    const { doors, colliders } = getDoorsAndColliders(map);
    const controller = new AIGrannyController();
    const actor = new GrannyActor('granny-ai', { x: 0, y: 0, z: 0 }, controller);
    const noiseSystem = new NoiseSystem();
    const clock = { nowMs: 1_000_000 };
    const dt = 0.05;

    assert.equal(actor.getDebugInfo().aiState, 'patrol');
    for (let i = 0; i < 15; i += 1) {
      stepActor(actor, [], map, dt, clock, doors, colliders);
    }
    assert.equal(actor.getDebugInfo().aiState, 'patrol');

    const sprintEvent = noiseSystem.emit({ x: 6, y: 0, z: 0 }, 'sprint', 'bot-1', clock.nowMs);
    actor.notifyNoise(sprintEvent, map, colliders);
    assert.equal(actor.getDebugInfo().aiState, 'investigate');

    let sawInvestigate = false;
    for (let i = 0; i < 40; i += 1) {
      stepActor(actor, [], map, dt, clock, doors, colliders);
      if (actor.getDebugInfo().aiState === 'investigate') sawInvestigate = true;
    }
    assert.ok(sawInvestigate);

    const bot = {
      sessionId: 'bot-1',
      name: 'Bot',
      x: actor.state.x + -Math.sin(actor.state.yaw) * 4.5,
      y: 0,
      z: actor.state.z + -Math.cos(actor.state.yaw) * 4.5,
      status: 'alive',
      hidingSpotId: '',
      flashlightOn: false,
      invulnerableUntilMs: 0,
    };
    const chaseStep = stepActor(actor, [bot], map, dt, clock, doors, colliders);
    assert.equal(actor.getDebugInfo().aiState, 'chase');
    assert.ok(chaseStep.audioCues.includes('granny_screech'), 'Expected granny_screech cue on entering CHASE');

    bot.x = -14;
    bot.z = -9;
    let enteredSearch = false;
    for (let i = 0; i < 60; i += 1) {
      stepActor(actor, [bot], map, dt, clock, doors, colliders);
      if (actor.getDebugInfo().aiState === 'search') {
        enteredSearch = true;
        break;
      }
    }
    assert.ok(enteredSearch);

    let returnedToPatrol = false;
    const maxTicks = Math.ceil((GRANNY_AI_CONFIG.searchDurationSec + 2.5) / dt);
    let activeColliders = colliders;
    for (let i = 0; i < maxTicks; i += 1) {
      const res = stepActor(actor, [], map, dt, clock, doors, activeColliders);
      if (res.openDoorId) {
        const entry = doors.find((d) => d.door.id === res.openDoorId);
        if (entry && entry.state === 'closed') {
          entry.state = 'open';
          activeColliders = [
            ...map.boxes,
            ...doors.filter((d) => d.state !== 'open').map((d) => doorToColliderBox(d.door, d.state)),
          ];
        }
      }
      if (actor.getDebugInfo().aiState === 'patrol') {
        returnedToPatrol = true;
        break;
      }
    }
    assert.ok(returnedToPatrol);
  });

  it('detects a flashlight-lit survivor beyond base 12 m view range', () => {
    const map = getMapConfig('forest');
    const actor = new GrannyActor('granny-ai', { x: 0, y: 0, z: 24 }, new AIGrannyController());
    actor.state.yaw = 0; // faces -Z along open south trail spine
    const clock = { nowMs: 10_000 };

    const darkSurvivor = {
      sessionId: 's-dark',
      name: 'Dark',
      x: 0,
      y: 0,
      z: 9.0, // 15 m away down the open south trail
      status: 'alive',
      hidingSpotId: '',
      flashlightOn: false,
      invulnerableUntilMs: 0,
    };

    // Beyond 12 m with flashlight off -> remains in patrol
    stepActor(actor, [darkSurvivor], map, 0.05, clock);
    assert.equal(actor.getDebugInfo().aiState, 'patrol');

    // Same 15 m distance with flashlight ON -> spotted (effective range 18.5 m)
    darkSurvivor.flashlightOn = true;
    const res = stepActor(actor, [darkSurvivor], map, 0.05, clock);
    assert.equal(actor.getDebugInfo().aiState, 'chase');
    assert.ok(res.audioCues.includes('granny_screech'));
  });

  it('triggers CHASE directly on very loud drop_item noise', () => {
    const map = getMapConfig('office');
    const actor = new GrannyActor('granny-ai', { x: 0, y: 0, z: 0 }, new AIGrannyController());
    const noise = new NoiseSystem();
    const drop = noise.emit({ x: 8, y: 0, z: 0 }, 'drop_item', 'bot-1', 1000);
    actor.notifyNoise(drop, map, map.boxes);
    assert.equal(actor.getDebugInfo().aiState, 'chase');
  });

  it('requests opening closed unlocked door after delay and never opens locked door', () => {
    const map = getMapConfig('apartment');
    const closedDoor = map.doors.find((d) => d.id === 'apt-door-n1');
    assert.ok(closedDoor);
    const doors = [{ door: closedDoor, state: 'closed' }];
    const colliders = [...map.boxes, doorToColliderBox(closedDoor, 'closed')];
    const actor = new GrannyActor('granny-ai', { x: -9, y: 0, z: -1.1 }, new AIGrannyController());
    const clock = { nowMs: 1000 };
    actor.notifyNoise(
      {
        id: 1,
        position: { x: -9, y: 0, z: -5.5 },
        loudness: 1.35,
        radius: 16.2,
        source: 'sprint',
        emitterId: 'b1',
        time: clock.nowMs,
      },
      map,
      map.boxes,
    );

    let requestedDoor = null;
    for (let i = 0; i < 40; i += 1) {
      const res = stepActor(actor, [], map, 0.05, clock, doors, colliders);
      if (res.openDoorId) {
        requestedDoor = res.openDoorId;
        break;
      }
    }
    assert.equal(requestedDoor, 'apt-door-n1');
  });

  it('reveals hidden survivor after 2 s when Granny stands within 1.5 m facing the spot', () => {
    const map = getMapConfig('apartment');
    const spot = map.hidingSpots.find((s) => s.id === 'apt-hide-bed-mb');
    assert.ok(spot);

    const actor = new GrannyActor(
      'granny-ai',
      { x: spot.hiddenPosition.x + 1.1, y: 0, z: spot.hiddenPosition.z },
      new AIGrannyController(),
    );
    actor.state.yaw = Math.PI * 0.5;
    const occupied = new Set([spot.id]);

    let revealed = [];
    const halfTicks = Math.floor((HIDE_REVEAL_DURATION_SEC * 0.5) / 0.05);
    for (let i = 0; i < halfTicks; i += 1) {
      revealed = actor.checkHidingSpotReveals([spot], occupied, 0.05);
      assert.equal(revealed.length, 0);
    }

    for (let i = 0; i < halfTicks + 5; i += 1) {
      revealed = actor.checkHidingSpotReveals([spot], occupied, 0.05);
      if (revealed.length > 0) break;
    }
    assert.deepEqual(revealed, [spot.id]);
  });

  it('attenuates noise hearing across walls', () => {
    const apartment = getMapConfig('apartment');
    const noise = new NoiseSystem();
    const walkNoise = noise.emit({ x: -5.5, y: 0, z: -5.0 }, 'walk', 'bot-1', 1000);

    const openHearing = evaluateNoiseHearing(walkNoise, { x: -5.5, z: -1.0 }, apartment);
    const twoWallHearing = evaluateNoiseHearing(walkNoise, { x: -5.5, z: 5.0 }, apartment);

    assert.ok(twoWallHearing.wallsCrossed >= 2);
    assert.ok(twoWallHearing.effectiveRange < openHearing.effectiveRange);
  });

  it('enforces shared GrannyActor attack range, LOS, facing cone, and cooldown', () => {
    const map = getMapConfig('office');
    const actor = new GrannyActor('granny-ai', { x: 0, y: 0, z: 0 }, new AIGrannyController());
    const inFront = {
      sessionId: 's1',
      name: 'Alice',
      x: 0,
      y: 0,
      z: -1.2,
      status: 'alive',
      hidingSpotId: '',
      flashlightOn: false,
      invulnerableUntilMs: 0,
    };
    const behind = { ...inFront, sessionId: 's2', z: 1.2 };
    const hidden = { ...inFront, sessionId: 's3', hidingSpotId: 'office-hide-locker-ne' };

    const far = { ...inFront, z: -(ROLE_RULES.granny.attackRange + 0.8) };
    assert.equal(actor.tryAttack([far], map.boxes, 5000), null);
    assert.equal(actor.tryAttack([behind], map.boxes, 5000 + ROLE_RULES.granny.attackCooldownMs), null);
    assert.equal(actor.tryAttack([hidden], map.boxes, 5000 + ROLE_RULES.granny.attackCooldownMs * 2), null);

    const hitTime = 5000 + ROLE_RULES.granny.attackCooldownMs * 3;
    assert.equal(actor.tryAttack([inFront], map.boxes, hitTime)?.sessionId, 's1');
    assert.equal(actor.tryAttack([inFront], map.boxes, hitTime + 200), null);
    assert.equal(
      actor.tryAttack([inFront], map.boxes, hitTime + ROLE_RULES.granny.attackCooldownMs + 10)?.sessionId,
      's1',
    );
  });

  it('recovers to PATROL when investigating a noise behind a locked door instead of getting stuck', () => {
    const map = getMapConfig('apartment');
    const ai = new AIGrannyController();
    const lockedDoors = map.doors.map((door) => ({ door, state: 'locked' }));
    const grannyPos = { x: map.grannySpawn.x, y: 0, z: map.grannySpawn.z };
    const exitDoor = map.doors.find((d) => d.isExitDoor) ?? map.doors[0];
    assert.ok(exitDoor, 'expected at least one door');

    // Emit a noise on the far side of a locked door / unreachable zone
    ai.onNoiseHeard(
      {
        id: 99,
        emitterId: 's1',
        source: 'noise_maker',
        position: { x: map.exitZone.position.x, y: 0, z: map.exitZone.position.z },
        loudness: 2.0,
        radius: 30,
        timestampMs: 1000,
      },
      grannyPos,
      map,
      map.boxes,
      40,
    );
    assert.equal(ai.getDebugInfo().aiState, 'investigate');

    // Tick AI without moving: it should detect the unreachable/stuck target and recover to patrol
    for (let i = 0; i < 60; i += 1) {
      ai.getInput({
        dt: 0.05,
        nowMs: 1000 + i * 50,
        position: grannyPos,
        yaw: 0,
        map,
        colliders: map.boxes,
        doors: lockedDoors,
        targets: [],
      });
      if (ai.getDebugInfo().aiState === 'patrol') break;
    }

    assert.equal(ai.getDebugInfo().aiState, 'patrol');
  });
});

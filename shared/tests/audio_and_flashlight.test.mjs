import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FLASHLIGHT_MAX_BATTERY,
  FLASHLIGHT_VISIBILITY_RANGE_BONUS,
  GRANNY_AI_CONFIG,
  MAP_LIST,
  canTurnOnFlashlight,
  computeHeartbeatParams,
  computeMusicLayerWeights,
  computeOcclusionAndAttenuation,
  getEffectiveViewRange,
  getSurfaceForMap,
  refillFlashlightBattery,
  stepFlashlightState,
} from '../dist/index.js';

describe('Audio occlusion and attenuation math', () => {
  it('reduces gain with distance and drops lowpass cutoff per wall crossed', () => {
    const apartment = MAP_LIST.find((m) => m.id === 'apartment');
    assert.ok(apartment);

    const openNear = computeOcclusionAndAttenuation({ x: -5, z: 0 }, { x: -1, z: 0 }, apartment.boxes, 30);
    const openFar = computeOcclusionAndAttenuation({ x: -10, z: 0 }, { x: 10, z: 0 }, apartment.boxes, 30);
    const twoWalls = computeOcclusionAndAttenuation({ x: -5.5, z: -6 }, { x: -5.5, z: 6 }, apartment.boxes, 30);

    assert.equal(openNear.wallCount, 0);
    assert.equal(openNear.lowpassCutoffHz, 18000);
    assert.ok(openFar.gainFactor < openNear.gainFactor, 'Farther sound must be quieter');

    assert.equal(twoWalls.wallCount, 2);
    assert.ok(twoWalls.lowpassCutoffHz < 1500, 'Two walls must heavily muffle cutoff frequency');
    assert.ok(twoWalls.gainFactor < openNear.gainFactor, 'Walls must attenuate gain');
  });

  it('resolves distinct footstep surfaces across maps', () => {
    assert.equal(getSurfaceForMap('apartment', 0, 0), 'carpet');
    assert.equal(getSurfaceForMap('apartment', -8, -6), 'concrete');
    assert.equal(getSurfaceForMap('house', 0, 3.5), 'carpet');
    assert.equal(getSurfaceForMap('house', -10, -8), 'wood');
    assert.equal(getSurfaceForMap('forest', 0, 0), 'wood');
    assert.equal(getSurfaceForMap('forest', 12, 12), 'grass');
    assert.equal(getSurfaceForMap('office', 0, 0), 'carpet');
    assert.equal(getSurfaceForMap('office', -18, 0), 'tile');
    assert.equal(getSurfaceForMap('office', 20, 12), 'tile');
    assert.equal(getSurfaceForMap('office', 20, -12), 'metal');
  });
});

describe('Heartbeat curve and music layer crossfade', () => {
  it('stays silent when safe, accelerates when close, and spikes during CHASE', () => {
    const safe = computeHeartbeatParams(25, 'patrol', true);
    assert.equal(safe.active, false);
    assert.equal(safe.volume, 0);

    const dead = computeHeartbeatParams(3, 'chase', false);
    assert.equal(dead.active, false);

    const near = computeHeartbeatParams(6, 'patrol', true);
    assert.equal(near.active, true);
    assert.ok(near.bpm > 80 && near.volume > 0.2);

    const chaseFar = computeHeartbeatParams(14, 'chase', true);
    const chaseClose = computeHeartbeatParams(2, 'chase', true);
    assert.ok(chaseFar.bpm >= 118);
    assert.ok(chaseClose.bpm > chaseFar.bpm);
    assert.ok(chaseClose.volume > chaseFar.volume);
  });

  it('selects ambient, tension (<15m), and chase music weights cleanly', () => {
    const lobby = computeMusicLayerWeights(5, 'patrol', false);
    assert.equal(lobby.tension, 0);
    assert.equal(lobby.chase, 0);

    const safe = computeMusicLayerWeights(24, 'patrol', true);
    assert.ok(safe.ambient > 0.5);
    assert.equal(safe.tension, 0);
    assert.equal(safe.chase, 0);

    const tension = computeMusicLayerWeights(8, 'patrol', true);
    assert.ok(tension.tension > 0.3);
    assert.equal(tension.chase, 0);

    const chase = computeMusicLayerWeights(10, 'chase', true);
    assert.equal(chase.chase, 1.0);
  });
});

describe('Flashlight battery and visibility range', () => {
  it('drains while on, auto-turns off at 0, recharges slowly while off, and refills clamped to max', () => {
    const drained = stepFlashlightState(100, true, 5);
    assert.equal(drained.on, true);
    assert.ok(drained.battery < 100 && drained.battery > 0);

    const depleted = stepFlashlightState(2, true, 5);
    assert.equal(depleted.battery, 0);
    assert.equal(depleted.on, false);
    assert.equal(canTurnOnFlashlight(depleted.battery), false);

    const recharged = stepFlashlightState(20, false, 5);
    assert.equal(recharged.on, false);
    assert.ok(recharged.battery > 20 && recharged.battery < 100);

    const refilled = refillFlashlightBattery(60);
    assert.equal(refilled, FLASHLIGHT_MAX_BATTERY);
  });

  it('extends Granny vision range against flashlight-lit survivors', () => {
    const base = getEffectiveViewRange(GRANNY_AI_CONFIG.viewRange, false);
    const lit = getEffectiveViewRange(GRANNY_AI_CONFIG.viewRange, true);
    assert.equal(base, GRANNY_AI_CONFIG.viewRange);
    assert.equal(lit, GRANNY_AI_CONFIG.viewRange + FLASHLIGHT_VISIBILITY_RANGE_BONUS);
  });
});

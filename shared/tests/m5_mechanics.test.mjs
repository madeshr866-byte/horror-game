import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GRANNY_ABILITIES,
  HEARTBEAT_START_DISTANCE,
  MAP_LIST,
  MATCH_DIFFICULTY_PRESETS,
  SURVIVOR_COUNTERPLAY,
  canTrapTriggerForGranny,
  canTrapTriggerForSurvivor,
  canUseAbility,
  computeGrannyFootstepInterval,
  consumeAbility,
  createDefaultMatchSettings,
  createInitialAbilityState,
  formatObjectiveProgressLabel,
  getAbilityCooldownRemainingMs,
  getActiveObjectiveStep,
  getLungeSpeedMultiplier,
  getRequiredCountForStep,
  isWithinReviveRange,
  placeItemsDeterministically,
  refreshTrapCharges,
  scaleMapItemPool,
  shouldEnterDowned,
  stepFlashlightState,
  stepHoldProgress,
  updateTrapGrannyArming,
  validateMatchSettings,
} from '../dist/index.js';

describe('Granny abilities & cooldown logic', () => {
  it('enforces cooldowns, active windows, and disabled toggles for Scent Pulse, Lunge, and Door Lock', () => {
    const ab = createInitialAbilityState();
    assert.equal(canUseAbility(ab, 'scent_pulse', 1000, false, 0), false);
    assert.equal(canUseAbility(ab, 'scent_pulse', 1000, true, 0), true);

    consumeAbility(ab, 'scent_pulse', 1000);
    assert.equal(canUseAbility(ab, 'scent_pulse', 2000, true, 0), false);
    assert.equal(
      getAbilityCooldownRemainingMs(ab, 'scent_pulse', 1000 + GRANNY_ABILITIES.scentPulse.cooldownMs - 500),
      500,
    );
    assert.equal(
      canUseAbility(ab, 'scent_pulse', 1000 + GRANNY_ABILITIES.scentPulse.cooldownMs, true, 0),
      true,
    );

    consumeAbility(ab, 'lunge', 1000);
    assert.equal(
      getLungeSpeedMultiplier(ab, 1500),
      GRANNY_ABILITIES.lunge.speedBoostMultiplier,
    );
    assert.equal(
      getLungeSpeedMultiplier(ab, 1000 + GRANNY_ABILITIES.lunge.boostDurationMs + 200),
      GRANNY_ABILITIES.lunge.slowMultiplier,
    );
    assert.equal(
      getLungeSpeedMultiplier(
        ab,
        1000 + GRANNY_ABILITIES.lunge.boostDurationMs + GRANNY_ABILITIES.lunge.slowDurationMs + 10,
      ),
      1.0,
    );

    consumeAbility(ab, 'door_lock', 2000);
    assert.equal(canUseAbility(ab, 'door_lock', 10000, true, 0), false);
    assert.equal(
      canUseAbility(ab, 'door_lock', 2000 + GRANNY_ABILITIES.doorLock.cooldownMs, true, 0),
      true,
    );
  });

  it('tracks 2 bear trap charges, max active cap, and recharge intervals', () => {
    const ab = createInitialAbilityState();
    assert.equal(ab.trapCharges, 2);

    assert.equal(canUseAbility(ab, 'bear_trap', 0, true, 0), true);
    consumeAbility(ab, 'bear_trap', 0);
    assert.equal(ab.trapCharges, 1);

    assert.equal(canUseAbility(ab, 'bear_trap', 1000, true, 2), false, 'Cannot exceed max active traps');
    assert.equal(canUseAbility(ab, 'bear_trap', 1000, true, 1), true);
    consumeAbility(ab, 'bear_trap', 1000);
    assert.equal(ab.trapCharges, 0);
    assert.equal(canUseAbility(ab, 'bear_trap', 2000, true, 0), false);

    refreshTrapCharges(ab, GRANNY_ABILITIES.bearTrap.cooldownMs);
    assert.equal(ab.trapCharges, 1);
    refreshTrapCharges(ab, GRANNY_ABILITIES.bearTrap.cooldownMs * 2);
    assert.equal(ab.trapCharges, 2);
  });

  it('scales Granny footstep interval inversely with current movement speed', () => {
    const walk = computeGrannyFootstepInterval(0.75, 2.8, 2.8);
    const fast = computeGrannyFootstepInterval(0.75, 2.8, 4.2);
    const slow = computeGrannyFootstepInterval(0.75, 2.8, 1.8);
    assert.ok(fast < walk);
    assert.ok(slow > walk);
  });
});

describe('Bear trap triggering, Granny arming, and hold progress', () => {
  it('triggers for survivors, protects placing Granny until cleared/delayed, and completes disarm in 2s', () => {
    const trap = {
      id: 't-1',
      x: 5,
      z: 5,
      placedAtMs: 1000,
      ownerCleared: false,
      consumed: false,
    };

    assert.equal(canTrapTriggerForSurvivor(trap, 5.2, 5.1), true);
    assert.equal(canTrapTriggerForSurvivor(trap, 7.0, 5.0), false);

    // Immediately after placing, Granny is safe.
    assert.equal(canTrapTriggerForGranny(trap, 5.0, 5.0, 1500), false);
    // Once delay passes OR owner steps clear and returns, Granny can be stunned.
    assert.equal(
      canTrapTriggerForGranny(trap, 5.0, 5.0, 1000 + GRANNY_ABILITIES.bearTrap.grannyArmDelayMs + 50),
      true,
    );
    updateTrapGrannyArming(trap, 7.0, 5.0);
    assert.equal(trap.ownerCleared, true);
    assert.equal(canTrapTriggerForGranny(trap, 5.1, 5.0, 1200), true);

    trap.consumed = true;
    assert.equal(canTrapTriggerForSurvivor(trap, 5.0, 5.0), false);
    assert.equal(canTrapTriggerForGranny(trap, 5.0, 5.0, 99999), false);

    let progress = stepHoldProgress(0, 1.0, GRANNY_ABILITIES.bearTrap.disarmHoldSec);
    assert.equal(progress.complete, false);
    progress = stepHoldProgress(progress.progressSec, 1.0, GRANNY_ABILITIES.bearTrap.disarmHoldSec);
    assert.equal(progress.complete, true);
    assert.equal(progress.ratio, 1);
  });
});

describe('Downed and revive timing rules', () => {
  it('skips downed in solo, enters downed in co-op, checks range, and completes revive in 4s', () => {
    assert.equal(shouldEnterDowned(1, 2, 1), false);
    assert.equal(shouldEnterDowned(0, 1, 0), false, 'Solo must skip downed');
    assert.equal(shouldEnterDowned(0, 2, 0), false, 'No other revivers left');
    assert.equal(shouldEnterDowned(0, 2, 1), true, 'Co-op with teammate enters downed');

    assert.equal(isWithinReviveRange(0, 0, 1.5, 0), true);
    assert.equal(isWithinReviveRange(0, 0, 4.0, 0), false);

    let rev = stepHoldProgress(0, 2.0, SURVIVOR_COUNTERPLAY.reviveHoldSec);
    assert.equal(rev.complete, false);
    rev = stepHoldProgress(rev.progressSec, 2.0, SURVIVOR_COUNTERPLAY.reviveHoldSec);
    assert.equal(rev.complete, true);
  });
});

describe('N-item objectives, item pool scaling, cells, and noise makers', () => {
  it('gives all 4 maps >=2 primary items, an extra station, cells, noise_maker, and scales cleanly 1..4', () => {
    for (const map of MAP_LIST) {
      const cells = map.itemPool.filter((i) => i.kind === 'cell');
      const noiseMakers = map.itemPool.filter((i) => i.kind === 'noise_maker');
      const primaries = map.itemPool.filter((i) => i.kind === 'fuse' || i.kind === 'battery');

      assert.ok(cells.length >= 1, `${map.id} must include flashlight cell`);
      assert.equal(noiseMakers.length, 1, `${map.id} must include 1 noise maker`);
      assert.ok(primaries.length >= 2, `${map.id} must require at least 2 primary items`);
      assert.ok(map.objectiveStations.length >= 2, `${map.id} must have >=2 objective stations`);
      assert.ok(map.objectiveChain.length >= 5, `${map.id} must include extra station step`);

      const firstStep = getActiveObjectiveStep(map, new Set());
      assert.ok(firstStep);
      const req = getRequiredCountForStep(firstStep, 3);
      assert.equal(req, 3);
      assert.equal(formatObjectiveProgressLabel(firstStep, 1, req), `${firstStep.label} (1/3)`);

      for (const count of [1, 2, 3, 4]) {
        const scaled = scaleMapItemPool(map, count);
        const placed = placeItemsDeterministically({ itemSlots: map.itemSlots, itemPool: scaled }, 42);
        assert.equal(
          placed.length,
          scaled.length,
          `${map.id}: all scaled items (count=${count}) must fit in itemSlots`,
        );
        const scaledPrimaries = scaled.filter((i) => i.kind === 'fuse' || i.kind === 'battery');
        assert.equal(scaledPrimaries.length, count, `${map.id}: scaled primary count mismatch`);
      }
    }
  });

  it('scales flashlight drain rate with multiplier and starts heartbeat at 20m', () => {
    assert.equal(HEARTBEAT_START_DISTANCE, 20.0);
    const normal = stepFlashlightState(100, true, 4, 1.0);
    const doubleDrain = stepFlashlightState(100, true, 4, 2.0);
    assert.ok(doubleDrain.battery < normal.battery);
  });
});

describe('Match settings validation', () => {
  it('accepts presets and valid custom configs', () => {
    assert.equal(validateMatchSettings(createDefaultMatchSettings()).ok, true);
    assert.equal(validateMatchSettings(MATCH_DIFFICULTY_PRESETS.easy).ok, true);
    assert.equal(validateMatchSettings(MATCH_DIFFICULTY_PRESETS.hard).ok, true);

    const custom = validateMatchSettings({
      preset: 'custom',
      grannySpeedMultiplier: 1.25,
      hearingRadius: 16,
      survivorLives: 4,
      objectiveItemCount: 3,
      abilitiesEnabled: {
        scentPulse: true,
        lunge: false,
        bearTrap: true,
        doorLock: false,
      },
      flashlightDrainMultiplier: 0.5,
      matchTimerSec: 180,
    });
    assert.equal(custom.ok, true);
  });

  it('rejects out-of-range and malformed values', () => {
    const base = { ...createDefaultMatchSettings(), preset: 'custom' };
    const normal = createDefaultMatchSettings();
    const invalidCases = [
      null,
      'normal',
      { ...base, preset: 'nightmare' },
      { ...base, grannySpeedMultiplier: 0.5 },
      { ...base, grannySpeedMultiplier: 2.0 },
      { ...base, hearingRadius: 3 },
      { ...base, hearingRadius: 25 },
      { ...base, survivorLives: 0 },
      { ...base, survivorLives: 9 },
      { ...base, objectiveItemCount: 0 },
      { ...base, objectiveItemCount: 5 },
      { ...base, flashlightDrainMultiplier: 0.1 },
      { ...base, flashlightDrainMultiplier: 4.0 },
      { ...base, matchTimerSec: 5 },
      { ...base, matchTimerSec: 9999 },
      { ...normal, matchTimerSec: 5 },
      { ...normal, matchTimerSec: 9999 },
      { ...base, abilitiesEnabled: { ...base.abilitiesEnabled, lunge: 'yes' } },
    ];
    for (const candidate of invalidCases) {
      const res = validateMatchSettings(candidate);
      assert.equal(res.ok, false, `Expected rejection for ${JSON.stringify(candidate)}`);
    }
  });
});

import {
  FLASHLIGHT_BATTERY_PICKUP_REFILL,
  FLASHLIGHT_DRAIN_PER_SEC,
  FLASHLIGHT_MAX_BATTERY,
  FLASHLIGHT_MIN_TO_TURN_ON,
  FLASHLIGHT_RECHARGE_PER_SEC,
  FLASHLIGHT_VISIBILITY_RANGE_BONUS,
} from './constants.js';
import { clamp } from './math.js';

export interface FlashlightStepResult {
  battery: number;
  on: boolean;
}

/**
 * Steps flashlight battery drain (when on) or slow recharge (when off).
 * Automatically turns off when battery reaches 0.
 */
export function stepFlashlightState(
  battery: number,
  on: boolean,
  dt: number,
  drainMultiplier = 1.0,
): FlashlightStepResult {
  const safeDt = Math.max(0, dt);
  if (on) {
    const safeMult = Math.max(0, drainMultiplier);
    const nextBattery = clamp(
      battery - FLASHLIGHT_DRAIN_PER_SEC * safeMult * safeDt,
      0,
      FLASHLIGHT_MAX_BATTERY,
    );
    if (nextBattery <= 0.01) {
      return { battery: 0, on: false };
    }
    return { battery: nextBattery, on: true };
  }

  return {
    battery: clamp(
      battery + FLASHLIGHT_RECHARGE_PER_SEC * safeDt,
      0,
      FLASHLIGHT_MAX_BATTERY,
    ),
    on: false,
  };
}

export function canTurnOnFlashlight(battery: number): boolean {
  return battery >= FLASHLIGHT_MIN_TO_TURN_ON;
}

export function refillFlashlightBattery(
  currentBattery: number,
  amount = FLASHLIGHT_BATTERY_PICKUP_REFILL,
): number {
  return clamp(currentBattery + amount, 0, FLASHLIGHT_MAX_BATTERY);
}

/**
 * A lit flashlight extends Granny's vision range against that survivor.
 */
export function getEffectiveViewRange(
  baseViewRange: number,
  targetFlashlightOn: boolean,
): number {
  return targetFlashlightOn
    ? baseViewRange + FLASHLIGHT_VISIBILITY_RANGE_BONUS
    : baseViewRange;
}

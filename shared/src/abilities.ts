import { GRANNY_ABILITIES } from './constants.js';
import type { GrannyAbilityId } from './types.js';

export interface GrannyAbilityState {
  scentPulseReadyAtMs: number;
  scentPulseActiveUntilMs: number;
  lungeReadyAtMs: number;
  lungeBoostUntilMs: number;
  lungeSlowUntilMs: number;
  trapCharges: number;
  trapNextChargeAtMs: number;
  doorLockReadyAtMs: number;
}

export function createInitialAbilityState(): GrannyAbilityState {
  return {
    scentPulseReadyAtMs: 0,
    scentPulseActiveUntilMs: 0,
    lungeReadyAtMs: 0,
    lungeBoostUntilMs: 0,
    lungeSlowUntilMs: 0,
    trapCharges: GRANNY_ABILITIES.bearTrap.maxActive,
    trapNextChargeAtMs: 0,
    doorLockReadyAtMs: 0,
  };
}

export function refreshTrapCharges(state: GrannyAbilityState, nowMs: number): void {
  const { maxActive, cooldownMs } = GRANNY_ABILITIES.bearTrap;
  if (state.trapCharges >= maxActive) {
    state.trapCharges = maxActive;
    state.trapNextChargeAtMs = 0;
    return;
  }
  if (state.trapNextChargeAtMs === 0) {
    state.trapNextChargeAtMs = nowMs + cooldownMs;
    return;
  }
  while (state.trapCharges < maxActive && nowMs >= state.trapNextChargeAtMs) {
    state.trapCharges += 1;
    state.trapNextChargeAtMs =
      state.trapCharges < maxActive ? state.trapNextChargeAtMs + cooldownMs : 0;
  }
}

export function getAbilityCooldownRemainingMs(
  state: GrannyAbilityState,
  abilityId: GrannyAbilityId,
  nowMs: number,
): number {
  refreshTrapCharges(state, nowMs);
  switch (abilityId) {
    case 'scent_pulse':
      return Math.max(0, state.scentPulseReadyAtMs - nowMs);
    case 'lunge':
      return Math.max(0, state.lungeReadyAtMs - nowMs);
    case 'bear_trap':
      return state.trapCharges > 0 ? 0 : Math.max(0, state.trapNextChargeAtMs - nowMs);
    case 'door_lock':
      return Math.max(0, state.doorLockReadyAtMs - nowMs);
  }
}

export function canUseAbility(
  state: GrannyAbilityState,
  abilityId: GrannyAbilityId,
  nowMs: number,
  enabled: boolean,
  activeTrapCount = 0,
): boolean {
  if (!enabled) return false;
  refreshTrapCharges(state, nowMs);
  if (abilityId === 'bear_trap') {
    return state.trapCharges > 0 && activeTrapCount < GRANNY_ABILITIES.bearTrap.maxActive;
  }
  return getAbilityCooldownRemainingMs(state, abilityId, nowMs) <= 0;
}

export function consumeAbility(
  state: GrannyAbilityState,
  abilityId: GrannyAbilityId,
  nowMs: number,
): void {
  refreshTrapCharges(state, nowMs);
  switch (abilityId) {
    case 'scent_pulse':
      state.scentPulseActiveUntilMs = nowMs + GRANNY_ABILITIES.scentPulse.durationMs;
      state.scentPulseReadyAtMs = nowMs + GRANNY_ABILITIES.scentPulse.cooldownMs;
      break;
    case 'lunge':
      state.lungeBoostUntilMs = nowMs + GRANNY_ABILITIES.lunge.boostDurationMs;
      state.lungeSlowUntilMs =
        state.lungeBoostUntilMs + GRANNY_ABILITIES.lunge.slowDurationMs;
      state.lungeReadyAtMs = nowMs + GRANNY_ABILITIES.lunge.cooldownMs;
      break;
    case 'bear_trap':
      state.trapCharges = Math.max(0, state.trapCharges - 1);
      if (state.trapNextChargeAtMs === 0) {
        state.trapNextChargeAtMs = nowMs + GRANNY_ABILITIES.bearTrap.cooldownMs;
      }
      break;
    case 'door_lock':
      state.doorLockReadyAtMs = nowMs + GRANNY_ABILITIES.doorLock.cooldownMs;
      break;
  }
}

export function getLungeSpeedMultiplier(
  state: GrannyAbilityState,
  nowMs: number,
): number {
  if (nowMs < state.lungeBoostUntilMs) {
    return GRANNY_ABILITIES.lunge.speedBoostMultiplier;
  }
  if (nowMs < state.lungeSlowUntilMs) {
    return GRANNY_ABILITIES.lunge.slowMultiplier;
  }
  return 1.0;
}

export function computeGrannyFootstepInterval(
  baseIntervalSec: number,
  baseSpeed: number,
  actualSpeed: number,
): number {
  const safeSpeed = Math.max(0.5, actualSpeed);
  const scaled = baseIntervalSec * (baseSpeed / safeSpeed);
  return Math.max(0.28, Math.min(1.4, scaled));
}

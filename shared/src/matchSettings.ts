import type { MatchDifficultyPreset } from './types.js';

export interface GrannyAbilityToggles {
  scentPulse: boolean;
  lunge: boolean;
  bearTrap: boolean;
  doorLock: boolean;
}

export interface MatchSettings {
  preset: MatchDifficultyPreset;
  grannySpeedMultiplier: number;
  hearingRadius: number;
  survivorLives: number;
  objectiveItemCount: number;
  abilitiesEnabled: GrannyAbilityToggles;
  flashlightDrainMultiplier: number;
  /** 0 = disabled (default); otherwise seconds in [10, 1800]. */
  matchTimerSec: number;
}

export const MATCH_SETTINGS_LIMITS = {
  grannySpeedMultiplier: { min: 0.7, max: 1.4 },
  hearingRadius: { min: 6, max: 20 },
  survivorLives: { min: 1, max: 5 },
  objectiveItemCount: { min: 1, max: 4 },
  flashlightDrainMultiplier: { min: 0.25, max: 2.5 },
  matchTimerSec: { minEnabled: 10, max: 1800 },
} as const;

export const MATCH_DIFFICULTY_PRESETS: Readonly<
  Record<Exclude<MatchDifficultyPreset, 'custom'>, MatchSettings>
> = {
  easy: {
    preset: 'easy',
    grannySpeedMultiplier: 0.85,
    hearingRadius: 9,
    survivorLives: 4,
    objectiveItemCount: 2,
    abilitiesEnabled: {
      scentPulse: true,
      lunge: true,
      bearTrap: false,
      doorLock: false,
    },
    flashlightDrainMultiplier: 0.6,
    matchTimerSec: 0,
  },
  normal: {
    preset: 'normal',
    grannySpeedMultiplier: 1.0,
    hearingRadius: 12,
    survivorLives: 3,
    objectiveItemCount: 2,
    abilitiesEnabled: {
      scentPulse: true,
      lunge: true,
      bearTrap: true,
      doorLock: true,
    },
    flashlightDrainMultiplier: 1.0,
    matchTimerSec: 0,
  },
  hard: {
    preset: 'hard',
    grannySpeedMultiplier: 1.18,
    hearingRadius: 15,
    survivorLives: 2,
    objectiveItemCount: 3,
    abilitiesEnabled: {
      scentPulse: true,
      lunge: true,
      bearTrap: true,
      doorLock: true,
    },
    flashlightDrainMultiplier: 1.5,
    matchTimerSec: 0,
  },
};

export function createDefaultMatchSettings(): MatchSettings {
  return cloneMatchSettings(MATCH_DIFFICULTY_PRESETS.normal);
}

export function cloneMatchSettings(settings: MatchSettings): MatchSettings {
  return {
    preset: settings.preset,
    grannySpeedMultiplier: settings.grannySpeedMultiplier,
    hearingRadius: settings.hearingRadius,
    survivorLives: settings.survivorLives,
    objectiveItemCount: settings.objectiveItemCount,
    abilitiesEnabled: { ...settings.abilitiesEnabled },
    flashlightDrainMultiplier: settings.flashlightDrainMultiplier,
    matchTimerSec: settings.matchTimerSec,
  };
}

export type MatchSettingsValidationResult =
  | { ok: true; value: MatchSettings }
  | { ok: false; error: string };

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isInRange(v: number, min: number, max: number): boolean {
  return v >= min && v <= max;
}

/**
 * Strictly validates match settings payloads, rejecting any out-of-range or malformed field.
 */
export function validateMatchSettings(raw: unknown): MatchSettingsValidationResult {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: 'Match settings must be an object.' };
  }

  const r = raw as Record<string, unknown>;
  const preset = r.preset;
  if (preset !== 'easy' && preset !== 'normal' && preset !== 'hard' && preset !== 'custom') {
    return { ok: false, error: 'Invalid difficulty preset.' };
  }

  if (preset !== 'custom') {
    const presetBase = cloneMatchSettings(MATCH_DIFFICULTY_PRESETS[preset]);
    if (r.matchTimerSec !== undefined) {
      if (!isFiniteNum(r.matchTimerSec)) {
        return { ok: false, error: 'matchTimerSec must be a finite number.' };
      }
      const timer = Math.floor(r.matchTimerSec);
      if (
        timer !== 0 &&
        !isInRange(
          timer,
          MATCH_SETTINGS_LIMITS.matchTimerSec.minEnabled,
          MATCH_SETTINGS_LIMITS.matchTimerSec.max,
        )
      ) {
        return { ok: false, error: 'matchTimerSec must be 0 (off) or between 10 and 1800 s.' };
      }
      presetBase.matchTimerSec = timer;
    }
    return { ok: true, value: presetBase };
  }

  if (
    !isFiniteNum(r.grannySpeedMultiplier) ||
    !isInRange(
      r.grannySpeedMultiplier,
      MATCH_SETTINGS_LIMITS.grannySpeedMultiplier.min,
      MATCH_SETTINGS_LIMITS.grannySpeedMultiplier.max,
    )
  ) {
    return {
      ok: false,
      error: `grannySpeedMultiplier must be between ${MATCH_SETTINGS_LIMITS.grannySpeedMultiplier.min} and ${MATCH_SETTINGS_LIMITS.grannySpeedMultiplier.max}.`,
    };
  }

  if (
    !isFiniteNum(r.hearingRadius) ||
    !isInRange(
      r.hearingRadius,
      MATCH_SETTINGS_LIMITS.hearingRadius.min,
      MATCH_SETTINGS_LIMITS.hearingRadius.max,
    )
  ) {
    return {
      ok: false,
      error: `hearingRadius must be between ${MATCH_SETTINGS_LIMITS.hearingRadius.min} and ${MATCH_SETTINGS_LIMITS.hearingRadius.max}.`,
    };
  }

  if (
    !isFiniteNum(r.survivorLives) ||
    !Number.isInteger(r.survivorLives) ||
    !isInRange(
      r.survivorLives,
      MATCH_SETTINGS_LIMITS.survivorLives.min,
      MATCH_SETTINGS_LIMITS.survivorLives.max,
    )
  ) {
    return {
      ok: false,
      error: `survivorLives must be an integer between ${MATCH_SETTINGS_LIMITS.survivorLives.min} and ${MATCH_SETTINGS_LIMITS.survivorLives.max}.`,
    };
  }

  if (
    !isFiniteNum(r.objectiveItemCount) ||
    !Number.isInteger(r.objectiveItemCount) ||
    !isInRange(
      r.objectiveItemCount,
      MATCH_SETTINGS_LIMITS.objectiveItemCount.min,
      MATCH_SETTINGS_LIMITS.objectiveItemCount.max,
    )
  ) {
    return {
      ok: false,
      error: `objectiveItemCount must be an integer between ${MATCH_SETTINGS_LIMITS.objectiveItemCount.min} and ${MATCH_SETTINGS_LIMITS.objectiveItemCount.max}.`,
    };
  }

  if (
    !isFiniteNum(r.flashlightDrainMultiplier) ||
    !isInRange(
      r.flashlightDrainMultiplier,
      MATCH_SETTINGS_LIMITS.flashlightDrainMultiplier.min,
      MATCH_SETTINGS_LIMITS.flashlightDrainMultiplier.max,
    )
  ) {
    return {
      ok: false,
      error: `flashlightDrainMultiplier must be between ${MATCH_SETTINGS_LIMITS.flashlightDrainMultiplier.min} and ${MATCH_SETTINGS_LIMITS.flashlightDrainMultiplier.max}.`,
    };
  }

  if (
    !isFiniteNum(r.matchTimerSec) ||
    (r.matchTimerSec !== 0 &&
      !isInRange(
        Math.floor(r.matchTimerSec),
        MATCH_SETTINGS_LIMITS.matchTimerSec.minEnabled,
        MATCH_SETTINGS_LIMITS.matchTimerSec.max,
      ))
  ) {
    return {
      ok: false,
      error: 'matchTimerSec must be 0 (off) or between 10 and 1800 s.',
    };
  }

  const ab = r.abilitiesEnabled;
  if (typeof ab !== 'object' || ab === null) {
    return { ok: false, error: 'abilitiesEnabled must be an object.' };
  }
  const abRec = ab as Record<string, unknown>;
  if (
    typeof abRec.scentPulse !== 'boolean' ||
    typeof abRec.lunge !== 'boolean' ||
    typeof abRec.bearTrap !== 'boolean' ||
    typeof abRec.doorLock !== 'boolean'
  ) {
    return { ok: false, error: 'All ability toggles must be booleans.' };
  }

  return {
    ok: true,
    value: {
      preset: 'custom',
      grannySpeedMultiplier: Math.round(r.grannySpeedMultiplier * 100) / 100,
      hearingRadius: Math.round(r.hearingRadius * 10) / 10,
      survivorLives: r.survivorLives,
      objectiveItemCount: r.objectiveItemCount,
      abilitiesEnabled: {
        scentPulse: abRec.scentPulse,
        lunge: abRec.lunge,
        bearTrap: abRec.bearTrap,
        doorLock: abRec.doorLock,
      },
      flashlightDrainMultiplier: Math.round(r.flashlightDrainMultiplier * 100) / 100,
      matchTimerSec: Math.floor(r.matchTimerSec),
    },
  };
}

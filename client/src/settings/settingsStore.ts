import { type DeviceQualityTier, clamp } from '@escape/shared';
import { detectDefaultGraphicsQuality } from '../mobile/device.js';

export type FlashlightMode = 'toggle' | 'hold';
export type GraphicsQuality = DeviceQualityTier;
export type TouchButtonSize = 'small' | 'medium' | 'large';

export interface GameSettings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  ambienceVolume: number;
  brightness: number;
  mouseSensitivity: number;
  touchSensitivity: number;
  touchButtonSize: TouchButtonSize;
  touchLeftHanded: boolean;
  hapticsEnabled: boolean;
  fpsCap30: boolean;
  showFpsCounter: boolean;
  jumpScaresEnabled: boolean;
  flashlightMode: FlashlightMode;
  graphicsQuality: GraphicsQuality;
}

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.8,
  sfxVolume: 0.9,
  musicVolume: 0.65,
  ambienceVolume: 0.7,
  brightness: 1.0,
  mouseSensitivity: 1.0,
  touchSensitivity: 1.0,
  touchButtonSize: 'medium',
  touchLeftHanded: false,
  hapticsEnabled: true,
  fpsCap30: false,
  showFpsCounter: false,
  jumpScaresEnabled: true,
  flashlightMode: 'toggle',
  graphicsQuality: 'high',
};

const STORAGE_KEY = 'granny_escape_settings_v1';

function isValidQuality(value: unknown): value is GraphicsQuality {
  return value === 'mobile' || value === 'low' || value === 'medium' || value === 'high';
}

function isValidButtonSize(value: unknown): value is TouchButtonSize {
  return value === 'small' || value === 'medium' || value === 'large';
}

export function hasSavedSettings(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function loadSettings(): GameSettings {
  const autoTier =
    typeof window !== 'undefined' ? detectDefaultGraphicsQuality() : DEFAULT_SETTINGS.graphicsQuality;
  const fallback: GameSettings = {
    ...DEFAULT_SETTINGS,
    graphicsQuality: autoTier,
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Record<keyof GameSettings, unknown>>;

    return {
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? clamp(parsed.masterVolume, 0, 1)
          : fallback.masterVolume,
      sfxVolume:
        typeof parsed.sfxVolume === 'number'
          ? clamp(parsed.sfxVolume, 0, 1)
          : fallback.sfxVolume,
      musicVolume:
        typeof parsed.musicVolume === 'number'
          ? clamp(parsed.musicVolume, 0, 1)
          : fallback.musicVolume,
      ambienceVolume:
        typeof parsed.ambienceVolume === 'number'
          ? clamp(parsed.ambienceVolume, 0, 1)
          : fallback.ambienceVolume,
      brightness:
        typeof parsed.brightness === 'number'
          ? clamp(parsed.brightness, 0.5, 1.8)
          : fallback.brightness,
      mouseSensitivity:
        typeof parsed.mouseSensitivity === 'number'
          ? clamp(parsed.mouseSensitivity, 0.4, 2.0)
          : fallback.mouseSensitivity,
      touchSensitivity:
        typeof parsed.touchSensitivity === 'number'
          ? clamp(parsed.touchSensitivity, 0.4, 2.0)
          : fallback.touchSensitivity,
      touchButtonSize: isValidButtonSize(parsed.touchButtonSize)
        ? parsed.touchButtonSize
        : fallback.touchButtonSize,
      touchLeftHanded:
        typeof parsed.touchLeftHanded === 'boolean'
          ? parsed.touchLeftHanded
          : fallback.touchLeftHanded,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean'
          ? parsed.hapticsEnabled
          : fallback.hapticsEnabled,
      fpsCap30:
        typeof parsed.fpsCap30 === 'boolean' ? parsed.fpsCap30 : fallback.fpsCap30,
      showFpsCounter:
        typeof parsed.showFpsCounter === 'boolean'
          ? parsed.showFpsCounter
          : fallback.showFpsCounter,
      jumpScaresEnabled:
        typeof parsed.jumpScaresEnabled === 'boolean'
          ? parsed.jumpScaresEnabled
          : fallback.jumpScaresEnabled,
      flashlightMode:
        parsed.flashlightMode === 'hold' || parsed.flashlightMode === 'toggle'
          ? parsed.flashlightMode
          : fallback.flashlightMode,
      graphicsQuality: isValidQuality(parsed.graphicsQuality)
        ? parsed.graphicsQuality
        : fallback.graphicsQuality,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota/access errors.
  }
}

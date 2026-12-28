import {
  type InputMessage,
  KEYBOARD_LOOK_SPEED_RAD,
  MAX_PITCH_RADIANS,
  MOUSE_SENSITIVITY,
  clamp,
  mapTouchToInputState,
  normalizeAngle,
} from '@escape/shared';
import { isTouchDevice } from '../mobile/device.js';
import type { TouchRawSnapshot } from '../mobile/TouchControls.js';
import type { FlashlightMode } from '../settings/settingsStore.js';

export interface LocalLookAndMove {
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
}

export interface InputControllerCallbacks {
  onLockChange: (locked: boolean) => void;
  onAttack: () => void;
  onInteract: (slam: boolean) => void;
  onHoldInteractChange: (holding: boolean) => void;
  onUseAbility: (abilityId: 'scent_pulse' | 'lunge' | 'bear_trap' | 'door_lock') => void;
  onThrowNoiseMaker: () => void;
  onFlashlightToggle: (explicitOn?: boolean) => void;
  onDropItemNoise: () => void;
  onToggleDebug: () => void;
  onTogglePause?: () => void;
  onDebugGiveCycle: () => void;
  onCycleSpectate: (delta: number) => void;
  isSettingsOpen: () => boolean;
  isLocalGranny: () => boolean;
}

export class InputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly callbacks: InputControllerCallbacks;
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private seq = 0;
  private crouching = false;
  private isPointerLocked = false;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private sensitivityMultiplier = 1.0;
  private touchSensitivityMultiplier = 1.0;
  private readonly touchEnabled = isTouchDevice();
  private flashlightMode: FlashlightMode = 'toggle';

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target.isContentEditable)
    ) {
      return;
    }

    const isF3 = event.code === 'F3' || event.key === 'F3';
    const isBackquote = event.code === 'Backquote' || event.key === '`';
    const isF4 = event.code === 'F4' || event.key === 'F4';

    if (
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight' ||
      event.code === 'Space' ||
      isF3 ||
      isF4
    ) {
      event.preventDefault();
    }

    // F3 and backtick (`) toggle debug overlay reliably regardless of focus/pointer lock.
    if ((isF3 || isBackquote) && !event.repeat) {
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onToggleDebug();
      return;
    }

    // P toggles Pause / Settings mid-match without freezing the server.
    if (event.code === 'KeyP' && !event.repeat && this.callbacks.onTogglePause) {
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onTogglePause();
      return;
    }

    if (this.callbacks.isSettingsOpen()) {
      return;
    }

    const isGranny = this.callbacks.isLocalGranny();

    if (!event.repeat) {
      if (isGranny) {
        if (event.code === 'KeyQ') {
          this.callbacks.onUseAbility('scent_pulse');
        } else if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
          this.callbacks.onUseAbility('lunge');
        } else if (event.code === 'KeyR') {
          this.callbacks.onUseAbility('bear_trap');
        } else if (event.code === 'KeyT') {
          this.callbacks.onUseAbility('door_lock');
        } else if (event.code === 'KeyF') {
          // Player Granny fallback attack key uses F since Granny has no flashlight.
          this.callbacks.onAttack();
        } else if (event.code === 'KeyE') {
          this.callbacks.onInteract(event.shiftKey);
        }
      } else {
        if (event.code === 'KeyC') {
          this.crouching = !this.crouching;
        } else if (event.code === 'KeyG') {
          this.callbacks.onDropItemNoise();
        } else if (event.code === 'KeyF') {
          if (this.flashlightMode === 'hold') {
            this.callbacks.onFlashlightToggle(true);
          } else {
            this.callbacks.onFlashlightToggle();
          }
        } else if (event.code === 'KeyE') {
          this.callbacks.onInteract(event.shiftKey);
          this.callbacks.onHoldInteractChange(true);
          this.callbacks.onCycleSpectate(1);
        } else if (event.code === 'KeyQ') {
          this.callbacks.onCycleSpectate(-1);
        } else if (isF4 && import.meta.env.DEV) {
          this.callbacks.onDebugGiveCycle();
        }
      }
    }

    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
      this.crouching = false;
    }

    this.keys.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
    if (event.code === 'KeyF' && !this.callbacks.isLocalGranny() && this.flashlightMode === 'hold') {
      this.callbacks.onFlashlightToggle(false);
    }
    if (event.code === 'KeyE' && !this.callbacks.isLocalGranny()) {
      this.callbacks.onHoldInteractChange(false);
    }
  };

  private readonly handleBlur = (): void => {
    this.keys.clear();
    this.isDragging = false;
    this.callbacks.onHoldInteractChange(false);
  };

  private readonly handlePointerLockChange = (): void => {
    this.isPointerLocked = document.pointerLockElement === this.canvas;
    this.callbacks.onLockChange(this.isPointerLocked);
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    if (this.callbacks.isSettingsOpen()) return;
    const sens = MOUSE_SENSITIVITY * this.sensitivityMultiplier;

    if (this.isPointerLocked) {
      this.yaw = normalizeAngle(this.yaw - event.movementX * sens);
      this.pitch = clamp(
        this.pitch - event.movementY * sens,
        -MAX_PITCH_RADIANS,
        MAX_PITCH_RADIANS,
      );
      return;
    }

    if (this.isDragging) {
      const dx = event.clientX - this.lastPointerX;
      const dy = event.clientY - this.lastPointerY;
      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;
      this.yaw = normalizeAngle(this.yaw - dx * sens * 1.4);
      this.pitch = clamp(
        this.pitch - dy * sens * 1.4,
        -MAX_PITCH_RADIANS,
        MAX_PITCH_RADIANS,
      );
    }
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (this.callbacks.isSettingsOpen()) return;
    if (event.button === 0 && this.isPointerLocked && this.callbacks.isLocalGranny()) {
      this.callbacks.onAttack();
    } else if (event.button === 2 && !this.callbacks.isLocalGranny()) {
      this.callbacks.onThrowNoiseMaker();
    }
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    if (event.target !== this.canvas || this.callbacks.isSettingsOpen()) return;
    if (event.button !== 0) return;
    this.isDragging = true;
    this.lastPointerX = event.clientX;
    this.lastPointerY = event.clientY;
  };

  private readonly handlePointerUp = (): void => {
    this.isDragging = false;
  };

  constructor(canvas: HTMLCanvasElement, callbacks: InputControllerCallbacks) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    // Register keydown in capture phase so F3 and backtick (`) work regardless of focus.
    window.addEventListener('keydown', this.handleKeyDown, { capture: true });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  setSettings(
    sensitivityMultiplier: number,
    flashlightMode: FlashlightMode,
    touchSensitivityMultiplier = this.touchSensitivityMultiplier,
  ): void {
    this.sensitivityMultiplier = clamp(sensitivityMultiplier, 0.4, 2.0);
    this.touchSensitivityMultiplier = clamp(touchSensitivityMultiplier, 0.4, 2.0);
    this.flashlightMode = flashlightMode;
  }

  requestPointerLock(): void {
    if (this.touchEnabled || this.isPointerLocked || this.callbacks.isSettingsOpen()) return;
    try {
      const maybePromise = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Ignore pointer lock rejection in restricted environments.
    }
  }

  setOrientation(yaw: number, pitch: number): void {
    this.yaw = normalizeAngle(yaw);
    this.pitch = clamp(pitch, -MAX_PITCH_RADIANS, MAX_PITCH_RADIANS);
  }

  clearHeldKeys(): void {
    this.keys.clear();
    this.isDragging = false;
  }

  update(dt: number, touch?: TouchRawSnapshot): LocalLookAndMove {
    if (this.callbacks.isSettingsOpen()) {
      return {
        moveForward: 0,
        moveRight: 0,
        yaw: this.yaw,
        pitch: this.pitch,
        sprint: false,
        crouch: this.crouching,
      };
    }

    if (touch) {
      const mapped = mapTouchToInputState({
        joyX: touch.joyX,
        joyY: touch.joyY,
        lookDx: touch.lookDx,
        lookDy: touch.lookDy,
        currentYaw: this.yaw,
        currentPitch: this.pitch,
        sprint: touch.sprint,
        crouch: touch.crouch,
        sensitivityMultiplier: this.touchSensitivityMultiplier,
      });
      this.yaw = mapped.yaw;
      this.pitch = mapped.pitch;
      this.crouching = mapped.crouch;
      if (
        Math.abs(mapped.moveForward) > 0.01 ||
        Math.abs(mapped.moveRight) > 0.01 ||
        touch.sprint ||
        touch.crouch
      ) {
        this.crouching = mapped.crouch;
        return mapped;
      }
    }

    if (this.keys.has('ArrowLeft')) {
      this.yaw = normalizeAngle(this.yaw + KEYBOARD_LOOK_SPEED_RAD * dt);
    }
    if (this.keys.has('ArrowRight')) {
      this.yaw = normalizeAngle(this.yaw - KEYBOARD_LOOK_SPEED_RAD * dt);
    }
    if (this.keys.has('ArrowUp')) {
      this.pitch = clamp(
        this.pitch + KEYBOARD_LOOK_SPEED_RAD * 0.65 * dt,
        -MAX_PITCH_RADIANS,
        MAX_PITCH_RADIANS,
      );
    }
    if (this.keys.has('ArrowDown')) {
      this.pitch = clamp(
        this.pitch - KEYBOARD_LOOK_SPEED_RAD * 0.65 * dt,
        -MAX_PITCH_RADIANS,
        MAX_PITCH_RADIANS,
      );
    }

    const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const right = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    return {
      moveForward: forward,
      moveRight: right,
      yaw: this.yaw,
      pitch: this.pitch,
      sprint,
      crouch: this.crouching,
    };
  }

  buildInputMessage(lookAndMove: LocalLookAndMove): InputMessage {
    this.seq += 1;
    return {
      seq: this.seq,
      moveForward: lookAndMove.moveForward,
      moveRight: lookAndMove.moveRight,
      yaw: lookAndMove.yaw,
      pitch: lookAndMove.pitch,
      sprint: lookAndMove.sprint,
      crouch: lookAndMove.crouch,
    };
  }

  dispose(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
    window.removeEventListener('keydown', this.handleKeyDown, { capture: true });
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
  }
}

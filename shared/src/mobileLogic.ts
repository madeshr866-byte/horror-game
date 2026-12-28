import {
  MAX_PITCH_RADIANS,
  MIN_PLAYERS,
  RECONNECT_GRACE_SEC,
  TOUCH_JOYSTICK_DEADZONE,
  TOUCH_LOOK_SENSITIVITY,
} from './constants.js';
import { clamp, normalizeAngle } from './math.js';

export type DeviceQualityTier = 'mobile' | 'low' | 'medium' | 'high';

export interface TouchInputSample {
  /** Joystick X in [-1, 1] (+1 right, -1 left). */
  joyX: number;
  /** Joystick Y in [-1, 1] (+1 down, -1 up). */
  joyY: number;
  /** Accumulated look drag delta in CSS pixels since last step. */
  lookDx: number;
  /** Accumulated look drag delta in CSS pixels since last step. */
  lookDy: number;
  currentYaw: number;
  currentPitch: number;
  sprint: boolean;
  crouch: boolean;
  sensitivityMultiplier: number;
  deadzone?: number;
}

export interface MappedTouchInput {
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
}

/**
 * Pure conversion from virtual joystick & right-side drag deltas into server InputMessage fields.
 * Applies deadzone, radial clamping, pitch limits, and angle normalization so server validation matches desktop.
 */
export function mapTouchToInputState(sample: TouchInputSample): MappedTouchInput {
  const deadzone = clamp(sample.deadzone ?? TOUCH_JOYSTICK_DEADZONE, 0, 0.5);
  const mag = Math.hypot(sample.joyX, sample.joyY);

  let moveRight = 0;
  let moveForward = 0;
  if (mag > deadzone) {
    const clampedMag = Math.min(1, mag);
    const scaled = (clampedMag - deadzone) / Math.max(0.001, 1 - deadzone);
    moveRight = clamp((sample.joyX / mag) * scaled, -1, 1);
    moveForward = clamp((-sample.joyY / mag) * scaled, -1, 1);
  }

  const sens = TOUCH_LOOK_SENSITIVITY * clamp(sample.sensitivityMultiplier, 0.4, 2.0);
  const yaw = normalizeAngle(sample.currentYaw - sample.lookDx * sens);
  const pitch = clamp(
    sample.currentPitch - sample.lookDy * sens,
    -MAX_PITCH_RADIANS,
    MAX_PITCH_RADIANS,
  );

  // Moving backward disables sprint just like desktop expectations.
  const sprint = sample.sprint && moveForward > 0.15;
  const crouch = sprint ? false : sample.crouch;

  return {
    moveForward: Math.round(moveForward * 1000) / 1000,
    moveRight: Math.round(moveRight * 1000) / 1000,
    yaw,
    pitch,
    sprint,
    crouch,
  };
}

export interface DeviceTierInput {
  isTouch: boolean;
  userAgent: string;
  screenMinDim: number;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  gpuRenderer?: string;
  /** Optional short frame-time probe average in ms. */
  probeAvgFrameMs?: number;
}

const MOBILE_UA_RE = /android|iphone|ipad|ipod|mobile|silk|blackberry|opera mini/i;
const LOW_GPU_RE = /swiftshader|llvmpipe|software|mali-4|mali-t|adreno\s*[2345]|powervr|intel\s*hd\s*(2|3|4|5)/i;
const HIGH_GPU_RE = /rtx|radeon\s*rx|apple\s*m[1-9]|gtx\s*1[0678]|gtx\s*9[78]|arc\s*a[57]/i;

/**
 * Classifies hardware into a default graphics tier. Phones/touch handhelds default to `'mobile'`.
 */
export function detectDeviceTier(input: DeviceTierInput): DeviceQualityTier {
  const uaMobile = MOBILE_UA_RE.test(input.userAgent);
  const compactTouch = input.isTouch && input.screenMinDim <= 900;
  if (uaMobile || compactTouch) {
    return 'mobile';
  }

  const renderer = (input.gpuRenderer ?? '').toLowerCase();
  const cores = input.hardwareConcurrency ?? 4;
  const mem = input.deviceMemoryGb ?? 4;
  const probe = input.probeAvgFrameMs;

  if (
    LOW_GPU_RE.test(renderer) ||
    mem <= 2 ||
    cores <= 2 ||
    (probe !== undefined && probe > 32)
  ) {
    return 'low';
  }

  if (
    input.isTouch ||
    mem <= 4 ||
    cores <= 4 ||
    (probe !== undefined && probe > 20)
  ) {
    return 'medium';
  }

  if (HIGH_GPU_RE.test(renderer) || (cores >= 8 && mem >= 8)) {
    return 'high';
  }

  return 'medium';
}

export interface AdaptiveResConfig {
  minScale: number;
  maxScale: number;
  initialScale: number;
  stepDown: number;
  stepUp: number;
  overBudgetHoldSec: number;
  headroomHoldSec: number;
  targetFps: number;
}

export const ADAPTIVE_RES_PRESETS: Readonly<Record<DeviceQualityTier, AdaptiveResConfig>> = {
  mobile: {
    minScale: 0.55,
    maxScale: 0.85,
    initialScale: 0.75,
    stepDown: 0.08,
    stepUp: 0.05,
    overBudgetHoldSec: 3.0,
    headroomHoldSec: 4.0,
    targetFps: 60,
  },
  low: {
    minScale: 0.55,
    maxScale: 0.85,
    initialScale: 0.75,
    stepDown: 0.08,
    stepUp: 0.05,
    overBudgetHoldSec: 3.0,
    headroomHoldSec: 4.0,
    targetFps: 60,
  },
  medium: {
    minScale: 0.65,
    maxScale: 1.0,
    initialScale: 1.0,
    stepDown: 0.1,
    stepUp: 0.05,
    overBudgetHoldSec: 3.0,
    headroomHoldSec: 4.0,
    targetFps: 60,
  },
  high: {
    minScale: 0.75,
    maxScale: 1.5,
    initialScale: 1.5,
    stepDown: 0.12,
    stepUp: 0.08,
    overBudgetHoldSec: 3.0,
    headroomHoldSec: 4.0,
    targetFps: 60,
  },
};

/**
 * Steps render scale down when average frame time stays above budget for 3 s,
 * and back up when average frame time has clear headroom for 4 s.
 */
export class AdaptiveResolutionController {
  private scale: number;
  private config: AdaptiveResConfig;
  private readonly samplesMs: number[] = [];
  private overBudgetSec = 0;
  private headroomSec = 0;

  constructor(config: AdaptiveResConfig) {
    this.config = { ...config };
    this.scale = clamp(config.initialScale, config.minScale, config.maxScale);
  }

  setConfig(config: AdaptiveResConfig): void {
    this.config = { ...config };
    this.scale = clamp(config.initialScale, config.minScale, config.maxScale);
    this.samplesMs.length = 0;
    this.overBudgetSec = 0;
    this.headroomSec = 0;
  }

  getScale(): number {
    return this.scale;
  }

  getTargetBudgetMs(): number {
    return 1000 / Math.max(15, this.config.targetFps);
  }

  recordFrame(frameDurationMs: number): { scale: number; changed: boolean } {
    const safeMs = clamp(frameDurationMs, 1, 250);
    this.samplesMs.push(safeMs);
    if (this.samplesMs.length > 30) {
      this.samplesMs.shift();
    }

    const dtSec = safeMs / 1000;
    const avgMs =
      this.samplesMs.reduce((sum, n) => sum + n, 0) / Math.max(1, this.samplesMs.length);
    const budgetMs = this.getTargetBudgetMs();

    if (avgMs > budgetMs * 1.15) {
      this.overBudgetSec += dtSec;
      this.headroomSec = 0;
      if (this.overBudgetSec >= this.config.overBudgetHoldSec) {
        this.overBudgetSec = 0;
        const next = Math.max(
          this.config.minScale,
          Math.round((this.scale - this.config.stepDown) * 100) / 100,
        );
        if (next !== this.scale) {
          this.scale = next;
          return { scale: this.scale, changed: true };
        }
      }
      return { scale: this.scale, changed: false };
    }

    if (avgMs < budgetMs * 0.72) {
      this.headroomSec += dtSec;
      this.overBudgetSec = 0;
      if (this.headroomSec >= this.config.headroomHoldSec) {
        this.headroomSec = 0;
        const next = Math.min(
          this.config.maxScale,
          Math.round((this.scale + this.config.stepUp) * 100) / 100,
        );
        if (next !== this.scale) {
          this.scale = next;
          return { scale: this.scale, changed: true };
        }
      }
      return { scale: this.scale, changed: false };
    }

    this.overBudgetSec = 0;
    this.headroomSec = 0;
    return { scale: this.scale, changed: false };
  }
}

export type ConnectionLifecycleState =
  | 'connected'
  | 'backgrounded'
  | 'reconnecting'
  | 'expired'
  | 'fatal';

export interface ReconnectTransitionResult {
  state: ConnectionLifecycleState;
  pauseRender: boolean;
  notifyBackground: boolean | null;
  shouldReconnect: boolean;
  remainingSec: number;
  message?: string;
}

/**
 * Pure state machine coordinating visibilitychange/pagehide, network switches,
 * and the 30 s Colyseus reconnection grace window.
 */
export class BackgroundReconnectStateMachine {
  private state: ConnectionLifecycleState = 'connected';
  private graceDeadlineMs = 0;
  private readonly graceMs: number;

  constructor(graceSec: number = RECONNECT_GRACE_SEC) {
    this.graceMs = Math.max(1000, graceSec * 1000);
  }

  getState(): ConnectionLifecycleState {
    return this.state;
  }

  getDeadlineMs(): number {
    return this.graceDeadlineMs;
  }

  onBackground(nowMs: number): ReconnectTransitionResult {
    if (this.state === 'fatal' || this.state === 'expired') {
      return this.result(true, null, false, nowMs);
    }
    if (this.state === 'connected') {
      this.state = 'backgrounded';
      this.graceDeadlineMs = nowMs + this.graceMs;
    }
    return this.result(true, true, false, nowMs);
  }

  onForeground(nowMs: number, socketAlive: boolean): ReconnectTransitionResult {
    if (this.state === 'fatal' || this.state === 'expired') {
      return this.result(false, null, false, nowMs);
    }

    if (this.state === 'backgrounded' && nowMs >= this.graceDeadlineMs) {
      this.state = 'expired';
      return {
        ...this.result(false, false, false, nowMs),
        message: 'Away too long — your seat expired. Please rejoin.',
      };
    }

    if (socketAlive && this.state === 'backgrounded') {
      this.state = 'connected';
      this.graceDeadlineMs = 0;
      return this.result(false, false, false, nowMs);
    }

    if (!socketAlive) {
      if (!this.graceDeadlineMs) {
        this.graceDeadlineMs = nowMs + this.graceMs;
      }
      if (nowMs >= this.graceDeadlineMs) {
        this.state = 'expired';
        return {
          ...this.result(false, null, false, nowMs),
          message: 'Connection lost while backgrounded — reconnection timed out.',
        };
      }
      this.state = 'reconnecting';
      return this.result(false, false, true, nowMs);
    }

    return this.result(false, false, false, nowMs);
  }

  onSocketDrop(nowMs: number, recoverable: boolean): ReconnectTransitionResult {
    if (!recoverable) {
      this.state = 'fatal';
      this.graceDeadlineMs = 0;
      return this.result(false, null, false, nowMs);
    }
    if (this.state === 'backgrounded') {
      // Keep original background deadline while hidden, wait until foreground to reconnect
      return this.result(true, null, false, nowMs);
    }
    if (!this.graceDeadlineMs || this.state === 'connected') {
      this.graceDeadlineMs = nowMs + this.graceMs;
    }
    if (nowMs >= this.graceDeadlineMs) {
      this.state = 'expired';
      return {
        ...this.result(false, null, false, nowMs),
        message: 'Connection lost — reconnection timed out.',
      };
    }
    this.state = 'reconnecting';
    return this.result(false, null, true, nowMs);
  }

  onNetworkOffline(nowMs: number): ReconnectTransitionResult {
    if (this.state === 'fatal' || this.state === 'expired') {
      return this.result(false, null, false, nowMs);
    }
    if (!this.graceDeadlineMs || this.state === 'connected') {
      this.graceDeadlineMs = nowMs + this.graceMs;
    }
    this.state = 'reconnecting';
    return this.result(false, null, false, nowMs);
  }

  onNetworkOnline(nowMs: number, socketAlive: boolean): ReconnectTransitionResult {
    if (this.state === 'fatal' || this.state === 'expired') {
      return this.result(false, null, false, nowMs);
    }
    if (socketAlive && this.state === 'connected') {
      return this.result(false, null, false, nowMs);
    }
    if (this.graceDeadlineMs && nowMs >= this.graceDeadlineMs) {
      this.state = 'expired';
      return {
        ...this.result(false, null, false, nowMs),
        message: 'Network switched after grace period expired. Please rejoin.',
      };
    }
    this.state = 'reconnecting';
    return this.result(false, false, true, nowMs);
  }

  onReconnectSuccess(): ReconnectTransitionResult {
    this.state = 'connected';
    this.graceDeadlineMs = 0;
    return this.result(false, false, false, 0);
  }

  tick(nowMs: number): ReconnectTransitionResult {
    if (
      (this.state === 'reconnecting' || this.state === 'backgrounded') &&
      this.graceDeadlineMs > 0 &&
      nowMs >= this.graceDeadlineMs
    ) {
      this.state = 'expired';
      return {
        ...this.result(false, null, false, nowMs),
        message: 'Connection lost — reconnection timed out.',
      };
    }
    return this.result(this.state === 'backgrounded', null, this.state === 'reconnecting', nowMs);
  }

  private result(
    pauseRender: boolean,
    notifyBackground: boolean | null,
    shouldReconnect: boolean,
    nowMs: number,
  ): ReconnectTransitionResult {
    const remainingSec =
      this.graceDeadlineMs > 0 ? Math.max(0, (this.graceDeadlineMs - nowMs) / 1000) : 0;
    return {
      state: this.state,
      pauseRender,
      notifyBackground,
      shouldReconnect,
      remainingSec,
    };
  }
}

export function canStartMatch(playerCount: number, isSolo: boolean): boolean {
  return isSolo ? playerCount >= 1 : playerCount >= MIN_PLAYERS;
}

export function evaluateSoloMatchOutcome(
  status: string,
  timerExpired: boolean,
): 'survivors' | 'granny' | null {
  if (status === 'escaped') return 'survivors';
  if (status === 'eliminated' || timerExpired) return 'granny';
  return null;
}

export function isSoloRoomExcludedFromStats(isSolo: boolean): boolean {
  return isSolo;
}

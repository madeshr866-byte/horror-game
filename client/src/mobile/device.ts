import {
  type DeviceQualityTier,
  type DeviceTierInput,
  detectDeviceTier,
} from '@escape/shared';

export type HapticEvent = 'caught' | 'trap' | 'interact';

export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return Boolean(coarse || hasTouch);
}

export function getWebGlRendererString(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl || !(gl instanceof WebGLRenderingContext)) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return '';
    const info = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    return typeof info === 'string' ? info : '';
  } catch {
    return '';
  }
}

export function collectDeviceTierInput(probeAvgFrameMs?: number): DeviceTierInput {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    isTouch: isTouchDevice(),
    userAgent: nav.userAgent ?? '',
    screenMinDim: Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight),
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    hardwareConcurrency: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined,
    gpuRenderer: getWebGlRendererString(),
    probeAvgFrameMs,
  };
}

/**
 * Runs a lightweight (~6 frames) requestAnimationFrame probe to refine device tier detection.
 */
export function runFrameTimeProbe(frames = 6): Promise<number> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof performance === 'undefined') {
      resolve(16.7);
      return;
    }
    const deltas: number[] = [];
    let last = performance.now();
    let count = 0;

    const step = (now: number): void => {
      const dt = now - last;
      last = now;
      if (count > 0) deltas.push(dt);
      count += 1;
      if (deltas.length >= frames || count > frames + 4) {
        const avg =
          deltas.length > 0 ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 16.7;
        resolve(avg);
        return;
      }
      window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  });
}

export function detectDefaultGraphicsQuality(): DeviceQualityTier {
  return detectDeviceTier(collectDeviceTierInput());
}

export function triggerHaptic(event: HapticEvent, enabled: boolean): void {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    if (event === 'caught') {
      navigator.vibrate([120, 60, 180]);
    } else if (event === 'trap') {
      navigator.vibrate([90, 45, 90]);
    } else {
      navigator.vibrate(22);
    }
  } catch {
    // Ignore vibration denial on unsupported browsers (e.g. iOS Safari).
  }
}

export function canUseFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  return Boolean(document.fullscreenEnabled || el.webkitRequestFullscreen);
}

export async function toggleFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };
  const root = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (active) {
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
      return false;
    }
    if (root.requestFullscreen) {
      await root.requestFullscreen();
      try {
        const ori = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        await ori.lock?.('landscape');
      } catch {
        // Orientation lock unsupported on iOS/some browsers.
      }
      return true;
    }
    if (root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // User gesture or browser policy denied fullscreen.
  }
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

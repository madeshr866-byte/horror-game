import {
  DEFAULT_SERVER_PORT,
  NETWORK_TICK_RATE_HZ,
  RECONNECT_GRACE_SEC as DEFAULT_RECONNECT_GRACE_SEC,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  sanitizePlayerName as sharedSanitizePlayerName,
} from '@escape/shared';

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export const SERVER_PORT = parsePositiveInt(process.env.PORT, DEFAULT_SERVER_PORT);
export const IS_PRODUCTION = process.env.NODE_ENV === 'production';
export const CLIENT_URL = (process.env.CLIENT_URL ?? '').trim().replace(/\/$/, '');
export const METRICS_TOKEN = (process.env.METRICS_TOKEN ?? '').trim();

const rawAllowed = process.env.ALLOWED_ORIGINS ?? '';
const parsedOrigins = rawAllowed
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter((s) => s.length > 0);

if (CLIENT_URL && !parsedOrigins.includes(CLIENT_URL)) {
  parsedOrigins.push(CLIENT_URL);
}

export const ALLOWED_ORIGINS: readonly string[] = parsedOrigins;

export const SNAPSHOT_RATE_HZ = parsePositiveInt(
  process.env.SNAPSHOT_RATE_HZ,
  NETWORK_TICK_RATE_HZ,
);
export const EFFECTIVE_PATCH_RATE_MS = 1000 / SNAPSHOT_RATE_HZ;
export const EFFECTIVE_RECONNECT_GRACE_SEC = parsePositiveInt(
  process.env.RECONNECT_GRACE_SEC,
  DEFAULT_RECONNECT_GRACE_SEC,
);

export const MAX_ROOMS = parsePositiveInt(process.env.MAX_ROOMS, 60);
export const MAX_ROOMS_PER_IP = parsePositiveInt(process.env.MAX_ROOMS_PER_IP, 8);
export const LOOKUP_RATE_LIMIT_PER_MIN = parsePositiveInt(
  process.env.LOOKUP_RATE_LIMIT_PER_MIN,
  40,
);
export const IDLE_LOBBY_TIMEOUT_MS = parsePositiveInt(
  process.env.IDLE_LOBBY_TIMEOUT_MS,
  10 * 60_000,
);
export const IDLE_MATCH_TIMEOUT_MS = parsePositiveInt(
  process.env.IDLE_MATCH_TIMEOUT_MS,
  5 * 60_000,
);

export function parseTrustProxy(raw: string | undefined): boolean | number {
  const normalized = (raw ?? '').trim().toLowerCase();
  if (!normalized || normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false;
  }
  if (normalized === 'true' || normalized === 'yes') {
    return true;
  }
  const hops = Number(normalized);
  if (Number.isFinite(hops) && hops > 0) {
    return Math.floor(hops);
  }
  return false;
}

export const TRUST_PROXY: boolean | number = parseTrustProxy(process.env.TRUST_PROXY);

/**
 * Resolves the client IP safely. Only honors X-Forwarded-For / X-Real-IP when
 * TRUST_PROXY is enabled, preventing header spoofing on directly exposed servers.
 */
export function resolveClientIpFromHeaders(
  headers: Record<string, string | string[] | undefined> | undefined,
  remoteAddress: string | undefined,
  trustProxy: boolean | number = TRUST_PROXY,
): string {
  if (trustProxy !== false && headers) {
    const xffRaw = headers['x-forwarded-for'];
    const xffStr = Array.isArray(xffRaw) ? xffRaw.join(',') : xffRaw;
    if (typeof xffStr === 'string' && xffStr.trim().length > 0) {
      const parts = xffStr
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (parts.length > 0) {
        if (typeof trustProxy === 'number') {
          const idx = Math.max(0, parts.length - trustProxy);
          return parts[idx]!;
        }
        return parts[0]!;
      }
    }
    const realIp = headers['x-real-ip'];
    const realIpStr = Array.isArray(realIp) ? realIp[0] : realIp;
    if (typeof realIpStr === 'string' && realIpStr.trim().length > 0) {
      return realIpStr.trim();
    }
  }
  return remoteAddress && remoteAddress.length > 0 ? remoteAddress : 'unknown';
}

export function isOriginAllowed(origin: string | undefined): boolean {
  // Requests with no Origin header (e.g. curl, server-to-server, Node load test) are allowed
  // unless strictly disallowed by a future policy; browser requests always send Origin.
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/$/, '');
  if (ALLOWED_ORIGINS.length > 0) {
    return ALLOWED_ORIGINS.includes(normalized);
  }
  if (!IS_PRODUCTION) {
    try {
      const url = new URL(normalized);
      return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    } catch {
      return false;
    }
  }
  // In production with no ALLOWED_ORIGINS configured, reject cross-origin browsers explicitly.
  return false;
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const index = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET.charAt(index);
  }
  return code;
}

export function sanitizePlayerName(raw: unknown, fallback: string): string {
  return sharedSanitizePlayerName(raw, fallback);
}

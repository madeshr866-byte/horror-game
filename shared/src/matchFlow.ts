import { MAP_LIST } from './maps/index.js';
import { PROFANITY_PLACEHOLDER_LIST } from './security.js';
import type { MapId, MapSelectionMode } from './types.js';

export const PREMATCH_COUNTDOWN_SEC = 3;

export const LOBBY_CHAT_MAX_LENGTH = 160;
export const LOBBY_CHAT_MAX_HISTORY = 40;
export const LOBBY_CHAT_RATE_MAX = 5;
export const LOBBY_CHAT_RATE_WINDOW_MS = 4000;

export const FIRST_RUN_HINT_STORAGE_KEY = 'granny_escape_first_run_dismissed';

export const LOADING_TIPS: readonly string[] = [
  'Hold C to crouch silently — footsteps make zero noise while crouched.',
  'Sprinting outruns Granny, but drains stamina and draws her from across the floor.',
  'Your flashlight extends how far Granny can spot you. Flip it off (F) before hiding.',
  'Granny checks hiding spots only if she saw you enter or stares straight in from 1.5 m for 2 s.',
  'Throw a Noise Maker with right-click to lure Granny away from locked doors or generators.',
  'Flashlight Cells refill your light automatically on pickup and never take an inventory slot.',
  'In co-op, running out of lives downs you for 20 s — teammates can hold E to revive you.',
  'Lure Granny into her own Bear Trap to stun her for 2 seconds and break the chase.',
];

export interface MapVoteResolution {
  mapId: MapId;
  counts: Record<MapId, number>;
  tied: boolean;
  tiedMaps: MapId[];
  totalVotes: number;
}

export function isValidMapSelectionMode(value: unknown): value is MapSelectionMode {
  return value === 'fixed' || value === 'random' || value === 'vote';
}

export function pickRandomMapId(rng: () => number = Math.random): MapId {
  const idx = Math.floor(rng() * MAP_LIST.length);
  const clamped = Math.max(0, Math.min(MAP_LIST.length - 1, idx));
  return MAP_LIST[clamped]!.id;
}

/**
 * Resolves a lobby map vote strictly across currently connected players.
 * Disconnected voters are ignored, highest vote count wins, and ties break randomly via rng().
 */
export function resolveMapVote(
  votes: ReadonlyMap<string, MapId>,
  connectedSessionIds: ReadonlySet<string>,
  fallbackMapId: MapId,
  rng: () => number = Math.random,
): MapVoteResolution {
  const counts: Record<MapId, number> = {
    apartment: 0,
    house: 0,
    forest: 0,
    office: 0,
  };
  let totalVotes = 0;

  for (const [sessionId, mapId] of votes.entries()) {
    if (!connectedSessionIds.has(sessionId)) continue;
    if (!(mapId in counts)) continue;
    counts[mapId] += 1;
    totalVotes += 1;
  }

  if (totalVotes === 0) {
    return {
      mapId: fallbackMapId,
      counts,
      tied: false,
      tiedMaps: [],
      totalVotes: 0,
    };
  }

  let bestCount = -1;
  const tiedMaps: MapId[] = [];
  for (const map of MAP_LIST) {
    const c = counts[map.id];
    if (c > bestCount) {
      bestCount = c;
      tiedMaps.length = 0;
      tiedMaps.push(map.id);
    } else if (c === bestCount) {
      tiedMaps.push(map.id);
    }
  }

  const tied = tiedMaps.length > 1;
  const pickedIdx = tied
    ? Math.max(0, Math.min(tiedMaps.length - 1, Math.floor(rng() * tiedMaps.length)))
    : 0;
  return {
    mapId: tiedMaps[pickedIdx] ?? fallbackMapId,
    counts,
    tied,
    tiedMaps,
    totalVotes,
  };
}

/**
 * Rotates the Player Granny role cleanly across connected players on Rematch.
 */
export function pickRotatedGrannySessionId(
  playerSessionIds: readonly string[],
  previousGrannySessionId: string,
): string {
  if (playerSessionIds.length === 0) return '';
  if (playerSessionIds.length === 1) return playerSessionIds[0]!;
  const prevIdx = playerSessionIds.indexOf(previousGrannySessionId);
  if (prevIdx === -1) {
    return playerSessionIds[0]!;
  }
  return playerSessionIds[(prevIdx + 1) % playerSessionIds.length]!;
}

/**
 * Sanitizes lobby text chat: strips HTML tags & control characters, collapses whitespace,
 * applies the placeholder profanity filter, and enforces max length. Returns null if empty.
 */
export function sanitizeChatMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/<[^>]*>/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (cleaned.length === 0) return null;

  let filtered = cleaned;
  for (const word of PROFANITY_PLACEHOLDER_LIST) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    filtered = filtered.replace(regex, '*'.repeat(word.length));
  }

  const capped = filtered.slice(0, LOBBY_CHAT_MAX_LENGTH).trim();
  return capped.length > 0 ? capped : null;
}

import {
  type BackgroundStateMessage,
  type CreateRoomOptions,
  type DebugGiveItemMessage,
  type GrannyAbilityId,
  type GrannyMode,
  type HoldInteractMessage,
  ITEM_KINDS,
  type InputMessage,
  type InteractMessage,
  type ItemKind,
  type KickPlayerMessage,
  type LobbyChatMessage,
  MAX_PITCH_RADIANS,
  MAX_PLAYERS_HARD_LIMIT,
  MIN_PLAYERS,
  type MapId,
  type MapSelectionMode,
  type MatchSettings,
  type PingMessage,
  type ReportProblemMessage,
  type SetGrannySelectionMessage,
  type SetMapSelectionMessage,
  type SetMatchSettingsMessage,
  type SetReadyMessage,
  type ThrowNoiseMakerMessage,
  type UseAbilityMessage,
  clamp,
  isValidMapId,
  isValidMapSelectionMode,
  normalizeAngle,
  sanitizeChatMessage,
  validateMatchSettings,
} from '@escape/shared';
import { sanitizePlayerName } from '../config.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isValidGrannyMode(value: unknown): value is GrannyMode {
  return value === 'ai' || value === 'player';
}

export function parseCreateRoomOptions(raw: unknown): CreateRoomOptions {
  const data = isRecord(raw) ? raw : {};

  const mapIdRaw = typeof data.mapId === 'string' ? data.mapId : 'apartment';
  const mapId: MapId = isValidMapId(mapIdRaw) ? mapIdRaw : 'apartment';

  const solo = data.solo === true;
  const mapSelectionMode: MapSelectionMode = solo
    ? 'fixed'
    : isValidMapSelectionMode(data.mapSelectionMode)
      ? data.mapSelectionMode
      : 'fixed';

  const grannyMode: GrannyMode = solo
    ? 'ai'
    : isValidGrannyMode(data.grannyMode)
      ? data.grannyMode
      : 'ai';

  const maxPlayersRaw = isFiniteNumber(data.maxPlayers)
    ? Math.round(data.maxPlayers)
    : 4;
  const maxPlayers = solo ? 1 : clamp(maxPlayersRaw, MIN_PLAYERS, MAX_PLAYERS_HARD_LIMIT);

  const playerName = sanitizePlayerName(data.playerName, 'Host');
  const seed = isFiniteNumber(data.seed) ? Math.floor(data.seed) : undefined;

  let matchSettings: MatchSettings | undefined;
  if (data.matchSettings !== undefined) {
    const validated = validateMatchSettings(data.matchSettings);
    if (validated.ok) {
      matchSettings = validated.value;
    }
  }

  return {
    mapId,
    mapSelectionMode,
    grannyMode,
    maxPlayers,
    playerName,
    ...(solo ? { solo: true } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(matchSettings !== undefined ? { matchSettings } : {}),
  };
}

export function parseSetReadyMessage(raw: unknown): SetReadyMessage | null {
  if (!isRecord(raw) || typeof raw.ready !== 'boolean') {
    return null;
  }
  return { ready: raw.ready };
}

export function parseSetGrannySelectionMessage(
  raw: unknown,
): SetGrannySelectionMessage | null {
  if (!isRecord(raw)) return null;
  const mode = raw.mode;
  const targetSessionId = raw.targetSessionId;
  if ((mode !== 'host' && mode !== 'random') || typeof targetSessionId !== 'string') {
    return null;
  }
  return { mode, targetSessionId };
}

export function parseSetMapSelectionMessage(
  raw: unknown,
): SetMapSelectionMessage | null {
  if (!isRecord(raw) || !isValidMapSelectionMode(raw.mode)) return null;
  if (raw.mapId !== undefined) {
    if (typeof raw.mapId !== 'string' || !isValidMapId(raw.mapId)) return null;
    return { mode: raw.mode, mapId: raw.mapId };
  }
  return { mode: raw.mode };
}

export function parseVoteMapMessage(raw: unknown): { mapId: MapId } | null {
  if (!isRecord(raw) || typeof raw.mapId !== 'string' || !isValidMapId(raw.mapId)) {
    return null;
  }
  return { mapId: raw.mapId };
}

export function parseLobbyChatMessage(raw: unknown): LobbyChatMessage | null {
  if (!isRecord(raw)) return null;
  const cleaned = sanitizeChatMessage(raw.text);
  if (!cleaned) return null;
  return { text: cleaned };
}

export function parseSetMatchSettingsMessage(
  raw: unknown,
): { ok: true; value: SetMatchSettingsMessage } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Invalid settings message.' };
  }
  const validated = validateMatchSettings(raw.settings);
  if (!validated.ok) {
    return validated;
  }
  return { ok: true, value: { settings: validated.value } };
}

export function parseInputMessage(raw: unknown): InputMessage | null {
  if (!isRecord(raw)) return null;
  if (
    !isFiniteNumber(raw.seq) ||
    !isFiniteNumber(raw.moveForward) ||
    !isFiniteNumber(raw.moveRight) ||
    !isFiniteNumber(raw.yaw) ||
    !isFiniteNumber(raw.pitch)
  ) {
    return null;
  }

  return {
    seq: Math.max(0, Math.floor(raw.seq)),
    moveForward: clamp(raw.moveForward, -1, 1),
    moveRight: clamp(raw.moveRight, -1, 1),
    yaw: normalizeAngle(raw.yaw),
    pitch: clamp(raw.pitch, -MAX_PITCH_RADIANS, MAX_PITCH_RADIANS),
    sprint: typeof raw.sprint === 'boolean' ? raw.sprint : false,
    crouch: typeof raw.crouch === 'boolean' ? raw.crouch : false,
  };
}

export function parseInteractMessage(raw: unknown): InteractMessage | null {
  if (
    !isRecord(raw) ||
    typeof raw.targetId !== 'string' ||
    raw.targetId.length === 0 ||
    raw.targetId.length > 64
  ) {
    return null;
  }
  return {
    targetId: raw.targetId,
    slam: typeof raw.slam === 'boolean' ? raw.slam : false,
  };
}

export function parseKickPlayerMessage(raw: unknown): KickPlayerMessage | null {
  if (
    !isRecord(raw) ||
    typeof raw.targetSessionId !== 'string' ||
    raw.targetSessionId.length === 0 ||
    raw.targetSessionId.length > 64
  ) {
    return null;
  }
  return { targetSessionId: raw.targetSessionId };
}

export function parsePingMessage(raw: unknown): PingMessage | null {
  if (!isRecord(raw) || !isFiniteNumber(raw.clientTimeMs) || !isFiniteNumber(raw.seq)) {
    return null;
  }
  const lastPingMs =
    isFiniteNumber(raw.lastPingMs) ? clamp(Math.round(raw.lastPingMs), 0, 2000) : undefined;
  return {
    clientTimeMs: raw.clientTimeMs,
    seq: Math.max(0, Math.floor(raw.seq)),
    lastPingMs,
  };
}

export function parseHoldInteractMessage(raw: unknown): HoldInteractMessage | null {
  if (!isRecord(raw) || typeof raw.active !== 'boolean') return null;
  if (!raw.active) {
    return { active: false };
  }
  if (raw.targetKind !== 'trap' && raw.targetKind !== 'revive') return null;
  if (typeof raw.targetId !== 'string' || raw.targetId.length === 0 || raw.targetId.length > 64) {
    return null;
  }
  return {
    active: true,
    targetKind: raw.targetKind,
    targetId: raw.targetId,
  };
}

const VALID_ABILITIES: readonly GrannyAbilityId[] = [
  'scent_pulse',
  'lunge',
  'bear_trap',
  'door_lock',
];

export function parseUseAbilityMessage(raw: unknown): UseAbilityMessage | null {
  if (!isRecord(raw) || typeof raw.abilityId !== 'string') return null;
  if (!VALID_ABILITIES.includes(raw.abilityId as GrannyAbilityId)) return null;
  const targetDoorId =
    typeof raw.targetDoorId === 'string' && raw.targetDoorId.length <= 64
      ? raw.targetDoorId
      : undefined;
  return {
    abilityId: raw.abilityId as GrannyAbilityId,
    targetDoorId,
  };
}

export function parseThrowNoiseMakerMessage(raw: unknown): ThrowNoiseMakerMessage | null {
  if (!isRecord(raw) || !isFiniteNumber(raw.yaw) || !isFiniteNumber(raw.pitch)) {
    return null;
  }
  return {
    yaw: normalizeAngle(raw.yaw),
    pitch: clamp(raw.pitch, -MAX_PITCH_RADIANS, MAX_PITCH_RADIANS),
  };
}

export function parseToggleFlashlightMessage(raw: unknown): { on?: boolean } {
  if (!isRecord(raw)) return {};
  return typeof raw.on === 'boolean' ? { on: raw.on } : {};
}

export function parseDebugGiveItemMessage(raw: unknown): DebugGiveItemMessage | null {
  if (!isRecord(raw) || typeof raw.kind !== 'string') return null;
  if (!ITEM_KINDS.includes(raw.kind as ItemKind)) return null;
  const keyId =
    typeof raw.keyId === 'string' && raw.keyId.length <= 64 ? raw.keyId : undefined;
  return {
    kind: raw.kind as ItemKind,
    keyId,
  };
}

export function parseReportProblemMessage(raw: unknown): ReportProblemMessage | null {
  if (!isRecord(raw) || typeof raw.note !== 'string') return null;
  const cleaned = raw.note
    .replace(/<[^>]*>/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  if (cleaned.length === 0) return null;
  return {
    note: cleaned,
    pingMs: isFiniteNumber(raw.pingMs) ? clamp(Math.round(raw.pingMs), 0, 10000) : 0,
    lossPct: isFiniteNumber(raw.lossPct) ? clamp(Math.round(raw.lossPct), 0, 100) : 0,
    snapAgeMs: isFiniteNumber(raw.snapAgeMs) ? clamp(Math.round(raw.snapAgeMs), 0, 60000) : 0,
    bufferSize: isFiniteNumber(raw.bufferSize) ? clamp(Math.round(raw.bufferSize), 0, 200) : 0,
  };
}

export function parseBackgroundStateMessage(raw: unknown): BackgroundStateMessage | null {
  if (!isRecord(raw) || typeof raw.backgrounded !== 'boolean') return null;
  return { backgrounded: raw.backgrounded };
}

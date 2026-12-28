import type { MatchSettings } from './matchSettings.js';
import type {
  DoorState,
  GrannyAbilityId,
  GrannyMode,
  GrannySelectionMode,
  ItemKind,
  MapId,
  MapSelectionMode,
  MatchWinner,
  RoomPhase,
  SoundId,
} from './types.js';

export interface CreateRoomOptions {
  mapId: MapId;
  mapSelectionMode?: MapSelectionMode;
  grannyMode: GrannyMode;
  maxPlayers: number;
  playerName: string;
  seed?: number;
  protocolVersion?: string;
  matchSettings?: Partial<MatchSettings> | MatchSettings;
  solo?: boolean;
}

export interface JoinRoomOptions {
  playerName: string;
  protocolVersion?: string;
}

export interface RoomMetadata {
  roomCode: string;
  mapId: MapId;
  grannyMode: GrannyMode;
  maxPlayers: number;
  playerCount: number;
  phase: RoomPhase;
  solo?: boolean;
}

export interface RoomLookupResponse {
  roomId: string;
  roomCode: string;
  mapId: MapId;
  grannyMode: GrannyMode;
  maxPlayers: number;
  playerCount: number;
  phase: RoomPhase;
  solo?: boolean;
}

export interface RoomLookupError {
  error: string;
  code?: string;
}

export const ClientMessage = {
  SetReady: 'lobby:setReady',
  SetGrannySelection: 'lobby:setGrannySelection',
  SetMapSelection: 'lobby:setMapSelection',
  VoteMap: 'lobby:voteMap',
  LobbyChat: 'lobby:chat',
  SetMatchSettings: 'lobby:setMatchSettings',
  KickPlayer: 'lobby:kickPlayer',
  StartGame: 'lobby:startGame',
  Rematch: 'lobby:rematch',
  ReturnToLobby: 'lobby:returnToLobby',
  Ping: 'net:ping',
  Input: 'game:input',
  Attack: 'game:attack',
  Interact: 'game:interact',
  HoldInteract: 'game:holdInteract',
  UseAbility: 'game:useAbility',
  ThrowNoiseMaker: 'game:throwNoiseMaker',
  ToggleFlashlight: 'game:toggleFlashlight',
  DropItemNoise: 'game:dropItemNoise',
  BackgroundState: 'game:backgroundState',
  ReportProblem: 'game:reportProblem',
  DebugGiveItem: 'debug:giveItem',
} as const;

export type ClientMessageType =
  (typeof ClientMessage)[keyof typeof ClientMessage];

export interface SetReadyMessage {
  ready: boolean;
}

export interface SetGrannySelectionMessage {
  mode: GrannySelectionMode;
  targetSessionId: string;
}

export interface SetMapSelectionMessage {
  mode: MapSelectionMode;
  mapId?: MapId;
}

export interface VoteMapMessage {
  mapId: MapId;
}

export interface LobbyChatMessage {
  text: string;
}

export interface SetMatchSettingsMessage {
  settings: MatchSettings;
}

export interface KickPlayerMessage {
  targetSessionId: string;
}

export interface PingMessage {
  clientTimeMs: number;
  seq: number;
  lastPingMs?: number;
}

export interface InputMessage {
  seq: number;
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
}

export interface InteractMessage {
  targetId: string;
  slam?: boolean;
}

export interface HoldInteractMessage {
  active: boolean;
  targetKind?: 'trap' | 'revive';
  targetId?: string;
}

export interface UseAbilityMessage {
  abilityId: GrannyAbilityId;
  targetDoorId?: string;
}

export interface ThrowNoiseMakerMessage {
  yaw: number;
  pitch: number;
}

export interface ToggleFlashlightMessage {
  on?: boolean;
}

export interface BackgroundStateMessage {
  backgrounded: boolean;
}

export interface ReportProblemMessage {
  note: string;
  pingMs: number;
  lossPct: number;
  snapAgeMs: number;
  bufferSize: number;
}

export interface DebugGiveItemMessage {
  kind: ItemKind;
  keyId?: string;
}

export const ServerMessage = {
  RoomError: 'room:error',
  Kicked: 'room:kicked',
  Pong: 'net:pong',
  LobbyChatBroadcast: 'lobby:chatMessage',
  MatchCountdownStarted: 'game:countdown',
  GameStarted: 'game:started',
  ReturnedToLobby: 'game:returnedToLobby',
  PlayerCaught: 'game:playerCaught',
  PlayerDowned: 'game:playerDowned',
  PlayerRevived: 'game:playerRevived',
  PlayerEscaped: 'game:playerEscaped',
  DoorUpdated: 'game:doorUpdated',
  InteractionFeedback: 'game:interactionFeedback',
  AudioCue: 'game:audioCue',
  ScentPulse: 'game:scentPulse',
  MatchEnded: 'game:matchEnded',
} as const;

export type ServerMessageType =
  (typeof ServerMessage)[keyof typeof ServerMessage];

export interface RoomErrorMessage {
  code: string;
  message: string;
}

export interface KickedMessage {
  reason: string;
}

export interface PongMessage {
  clientTimeMs: number;
  serverTimeMs: number;
  seq: number;
}

export interface LobbyChatBroadcastMessage {
  id: string;
  sessionId: string;
  senderName: string;
  text: string;
  timeMs: number;
}

export interface MatchCountdownStartedMessage {
  mapId: MapId;
  grannyMode: GrannyMode;
  grannySessionId: string;
  endsAtMs: number;
}

export interface GameStartedMessage {
  mapId: MapId;
  grannyMode: GrannyMode;
  grannySessionId: string;
  seed: number;
}

export interface ReturnedToLobbyMessage {
  reason: string;
}

export interface PlayerCaughtMessage {
  victimSessionId: string;
  victimName: string;
  attackerId: string;
  livesRemaining: number;
  eliminated: boolean;
  downed?: boolean;
  stunDurationMs: number;
  fromHidingSpotId?: string;
}

export interface PlayerDownedMessage {
  victimSessionId: string;
  victimName: string;
  downedDurationMs: number;
}

export interface PlayerRevivedMessage {
  victimSessionId: string;
  victimName: string;
  reviverName: string;
  livesGranted: number;
}

export interface PlayerEscapedMessage {
  sessionId: string;
  playerName: string;
}

export interface DoorUpdatedMessage {
  doorId: string;
  state: DoorState;
  bySessionId: string;
  slammed: boolean;
}

export interface InteractionFeedbackMessage {
  message: string;
  isError: boolean;
}

export interface AudioCueMessage {
  soundId: SoundId;
  x: number;
  y: number;
  z: number;
  sourceId: string;
  volume?: number;
}

export interface ScentPulseMessage {
  dirX: number;
  dirZ: number;
  approxX: number;
  approxZ: number;
  durationMs: number;
  found: boolean;
}

export interface MatchEndedMessage {
  winner: MatchWinner;
  reason: string;
}

export interface ClientToServerMessages {
  [ClientMessage.SetReady]: SetReadyMessage;
  [ClientMessage.SetGrannySelection]: SetGrannySelectionMessage;
  [ClientMessage.SetMapSelection]: SetMapSelectionMessage;
  [ClientMessage.VoteMap]: VoteMapMessage;
  [ClientMessage.LobbyChat]: LobbyChatMessage;
  [ClientMessage.SetMatchSettings]: SetMatchSettingsMessage;
  [ClientMessage.KickPlayer]: KickPlayerMessage;
  [ClientMessage.StartGame]: Record<string, never>;
  [ClientMessage.Rematch]: Record<string, never>;
  [ClientMessage.ReturnToLobby]: Record<string, never>;
  [ClientMessage.Ping]: PingMessage;
  [ClientMessage.Input]: InputMessage;
  [ClientMessage.Attack]: Record<string, never>;
  [ClientMessage.Interact]: InteractMessage;
  [ClientMessage.HoldInteract]: HoldInteractMessage;
  [ClientMessage.UseAbility]: UseAbilityMessage;
  [ClientMessage.ThrowNoiseMaker]: ThrowNoiseMakerMessage;
  [ClientMessage.ToggleFlashlight]: ToggleFlashlightMessage;
  [ClientMessage.DropItemNoise]: Record<string, never>;
  [ClientMessage.BackgroundState]: BackgroundStateMessage;
  [ClientMessage.ReportProblem]: ReportProblemMessage;
  [ClientMessage.DebugGiveItem]: DebugGiveItemMessage;
}

export interface ServerToClientMessages {
  [ServerMessage.RoomError]: RoomErrorMessage;
  [ServerMessage.Kicked]: KickedMessage;
  [ServerMessage.Pong]: PongMessage;
  [ServerMessage.LobbyChatBroadcast]: LobbyChatBroadcastMessage;
  [ServerMessage.MatchCountdownStarted]: MatchCountdownStartedMessage;
  [ServerMessage.GameStarted]: GameStartedMessage;
  [ServerMessage.ReturnedToLobby]: ReturnedToLobbyMessage;
  [ServerMessage.PlayerCaught]: PlayerCaughtMessage;
  [ServerMessage.PlayerDowned]: PlayerDownedMessage;
  [ServerMessage.PlayerRevived]: PlayerRevivedMessage;
  [ServerMessage.PlayerEscaped]: PlayerEscapedMessage;
  [ServerMessage.DoorUpdated]: DoorUpdatedMessage;
  [ServerMessage.InteractionFeedback]: InteractionFeedbackMessage;
  [ServerMessage.AudioCue]: AudioCueMessage;
  [ServerMessage.ScentPulse]: ScentPulseMessage;
  [ServerMessage.MatchEnded]: MatchEndedMessage;
}

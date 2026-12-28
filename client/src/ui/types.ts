import type {
  EntityRole,
  GrannyMode,
  GrannySelectionMode,
  HidingSpotKind,
  LobbyChatBroadcastMessage,
  MapId,
  MapSelectionMode,
  MatchSettings,
} from '@escape/shared';
import type { GrannyAbilityHudView, InventoryItemView } from '../game/GameScene.js';

export interface LobbyMenuDraft {
  playerName: string;
  mapId: MapId;
  mapSelectionMode: MapSelectionMode;
  grannyMode: GrannyMode;
  maxPlayers: number;
  joinCode: string;
}

export interface RoomPlayerView {
  sessionId: string;
  name: string;
  isHost: boolean;
  ready: boolean;
  role: EntityRole;
  colorHex: number;
  pingMs: number;
  reconnecting: boolean;
}

export interface RoomLobbyView {
  roomCode: string;
  mapId: MapId;
  resolvedMapId: MapId;
  mapSelectionMode: MapSelectionMode;
  mapVotes: Record<string, MapId>;
  grannyMode: GrannyMode;
  grannySelectionMode: GrannySelectionMode;
  selectedGrannySessionId: string;
  maxPlayers: number;
  localSessionId: string;
  isHost: boolean;
  players: RoomPlayerView[];
  matchSettings: MatchSettings;
  chatMessages: LobbyChatBroadcastMessage[];
}

export interface MatchSummaryPlayer {
  name: string;
  role: EntityRole;
  lives: number;
  status: string;
  timeSurvivedSec: number;
  itemsFound: number;
  timesCaught: number;
  escapes: number;
}

export interface HudView {
  roomCode: string;
  mapName: string;
  mapTheme: string;
  mapSizeLabel: string;
  role: EntityRole;
  grannyMode: GrannyMode;
  playerCount: number;
  isHost: boolean;
  pointerLocked: boolean;
  countdownRemainingSec: number;
  lives: number;
  stamina: number;
  flashlightOn: boolean;
  flashlightBattery: number;
  fearIntensity: number;
  status: string;
  crouching: boolean;
  sprinting: boolean;
  rooted: boolean;
  downedRemainingSec: number;
  holdProgress: number;
  holdLabel: string;
  hidingSpotId: string;
  hidingSpotKind: HidingSpotKind | '';
  interactPrompt: string;
  inventory: InventoryItemView[];
  objectiveLabel: string;
  objectiveCurrent: number;
  objectiveRequired: number;
  matchTimerRemainingSec: number;
  grannyAbilities: GrannyAbilityHudView | null;
  spectatingName: string;
  spectatingRole: EntityRole | '';
  debugEnabled: boolean;
  debugAiState: string;
  debugGridInfo: string;
  debugPathNodes: number;
  debugActiveNoises: number;
  debugDoors: string;
  debugSpots: string;
  debugItems: string;
  debugCoords: string;
  debugFps: number;
  debugDrawCalls: number;
  debugTriangles: number;
  debugRooms: string;
  debugActiveLights: number;
  debugTotalLights: number;
  debugQualityLabel: string;
  showFpsCounter: boolean;
  solo?: boolean;
  netPingMs: number;
  netLossPct: number;
  netSnapAgeMs: number;
  netBufferSize: number;
  latencySimEnabled: boolean;
  phase: string;
  winner: string;
  endReason: string;
  matchNumber: number;
  matchPlayers: MatchSummaryPlayer[];
}

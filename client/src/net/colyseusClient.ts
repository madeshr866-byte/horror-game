import {
  ClientMessage,
  type CreateRoomOptions,
  type GrannyAbilityId,
  type GrannySelectionMode,
  type InputMessage,
  type ItemKind,
  type MapId,
  type MapSelectionMode,
  type MatchSettings,
  PROTOCOL_VERSION,
  ROOM_NAME,
  type RoomLookupError,
  type RoomLookupResponse,
} from '@escape/shared';
import { Client, type Room } from 'colyseus.js';
import { latencySimulator } from './latencySimulator.js';

export interface ClientInventoryItemState {
  id: string;
  kind: string;
  name: string;
  keyId: string;
  colorHex: number;
}

export interface ClientDoorState {
  id: string;
  state: string;
  slammed: boolean;
  lockedByGrannyUntil: number;
}

export interface ClientHidingSpotState {
  id: string;
  occupantSessionId: string;
}

export interface ClientWorldItemState {
  id: string;
  kind: string;
  name: string;
  keyId: string;
  colorHex: number;
  slotId: string;
  x: number;
  y: number;
  z: number;
}

export interface ClientBearTrapState {
  id: string;
  x: number;
  z: number;
  placedAtMs: number;
  ownerCleared: boolean;
}

export interface ClientThrownNoiseMakerState {
  id: string;
  x: number;
  y: number;
  z: number;
  detonateAtMs: number;
}

export interface ClientGrannyAbilitiesState {
  scentPulseReadyAt: number;
  scentPulseActiveUntil: number;
  lungeReadyAt: number;
  lungeBoostUntil: number;
  lungeSlowUntil: number;
  trapCharges: number;
  trapNextChargeAt: number;
  activeTrapCount: number;
  doorLockReadyAt: number;
  stunnedUntil: number;
}

export interface ClientMatchSettingsState {
  preset: string;
  grannySpeedMultiplier: number;
  hearingRadius: number;
  survivorLives: number;
  objectiveItemCount: number;
  scentPulseEnabled: boolean;
  lungeEnabled: boolean;
  bearTrapEnabled: boolean;
  doorLockEnabled: boolean;
  flashlightDrainMultiplier: number;
  matchTimerSec: number;
}

export interface ClientPlayerState {
  sessionId: string;
  name: string;
  isHost: boolean;
  ready: boolean;
  role: string;
  status: string;
  lives: number;
  stamina: number;
  crouching: boolean;
  sprinting: boolean;
  caughtUntil: number;
  downedUntil: number;
  rootedUntil: number;
  holdProgress: number;
  holdLabel: string;
  hidingSpotId: string;
  flashlightOn: boolean;
  flashlightBattery: number;
  inventory: SchemaArrayLike<ClientInventoryItemState>;
  colorHex: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  lastProcessedSeq: number;
  pingMs: number;
  reconnecting: boolean;
  backgrounded?: boolean;
  timeSurvivedSec: number;
  itemsFound: number;
  timesCaught: number;
  escapes: number;
}

export interface ClientAiGrannyState {
  active: boolean;
  id: string;
  name: string;
  aiState: string;
  debugPathJson: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  colorHex: number;
}

export interface ClientNoiseEventState {
  id: number;
  x: number;
  y: number;
  z: number;
  loudness: number;
  radius: number;
  source: string;
  time: number;
}

export interface SchemaMapLike<T> {
  size: number;
  get(key: string): T | undefined;
  forEach(callback: (value: T, key: string) => void): void;
  values(): IterableIterator<T>;
}

export interface SchemaArrayLike<T> {
  length: number;
  forEach(callback: (value: T, index: number) => void): void;
  [index: number]: T | undefined;
}

export interface ClientGameState {
  phase: string;
  winner: string;
  endReason: string;
  seed: number;
  roomCode: string;
  mapId: string;
  mapSelectionMode: string;
  resolvedMapId: string;
  mapVotes: SchemaMapLike<string>;
  grannyMode: string;
  grannySelectionMode: string;
  selectedGrannySessionId: string;
  grannySessionId: string;
  lastGrannySessionId: string;
  hostSessionId: string;
  maxPlayers: number;
  solo?: boolean;
  serverTick: number;
  serverTime: number;
  countdownEndsAtMs: number;
  matchStartedAtMs: number;
  matchEndsAtMs: number;
  matchNumber: number;
  currentObjectiveLabel: string;
  objectiveCurrentCount: number;
  objectiveRequiredCount: number;
  completedStepIds: SchemaArrayLike<string>;
  stepProgress: SchemaMapLike<number>;
  stationProgress: SchemaMapLike<number>;
  doors: SchemaMapLike<ClientDoorState>;
  hidingSpots: SchemaMapLike<ClientHidingSpotState>;
  worldItems: SchemaMapLike<ClientWorldItemState>;
  traps: SchemaMapLike<ClientBearTrapState>;
  thrownItems: SchemaArrayLike<ClientThrownNoiseMakerState>;
  players: SchemaMapLike<ClientPlayerState>;
  aiGranny: ClientAiGrannyState;
  grannyAbilities: ClientGrannyAbilitiesState;
  matchSettings: ClientMatchSettingsState;
  noises: SchemaArrayLike<ClientNoiseEventState>;
}

function getDefaultServerBaseUrl(): string {
  const configured = import.meta.env.VITE_SERVER_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/$/, '');
  }
  const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
  const host = window.location.hostname || 'localhost';
  return `${protocol}//${host}:2567`;
}

export class GameNetworkClient {
  readonly serverBaseUrl: string;
  private readonly client: Client;
  private room: Room<ClientGameState> | null = null;
  private lastReconnectionToken: string | null = null;

  constructor() {
    this.serverBaseUrl = getDefaultServerBaseUrl();
    const wsUrl = this.serverBaseUrl.replace(/^http/i, 'ws');
    this.client = new Client(wsUrl);
  }

  getRoom(): Room<ClientGameState> | null {
    return this.room;
  }

  getReconnectionToken(): string | null {
    return this.room?.reconnectionToken ?? this.lastReconnectionToken;
  }

  clearReconnectionToken(): void {
    this.lastReconnectionToken = null;
  }

  async createRoom(options: CreateRoomOptions): Promise<Room<ClientGameState>> {
    const room = await this.client.create<ClientGameState>(ROOM_NAME, {
      ...options,
      protocolVersion: PROTOCOL_VERSION,
    });
    this.room = room;
    this.lastReconnectionToken = room.reconnectionToken ?? null;
    return room;
  }

  async lookupRoomByCode(code: string): Promise<RoomLookupResponse> {
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      throw new Error('Please enter a 6-character room code.');
    }
    let response: Response;
    try {
      response = await fetch(
        `${this.serverBaseUrl}/api/rooms/by-code/${encodeURIComponent(cleaned)}`,
      );
    } catch {
      throw new Error('Cannot reach the game server. Check your connection and try again.');
    }
    if (!response.ok) {
      let message = 'Unable to join room.';
      try {
        const body = (await response.json()) as RoomLookupError;
        if (typeof body.error === 'string' && body.error.length > 0) {
          message = body.error;
        }
      } catch {
        // Keep fallback error message.
      }
      throw new Error(message);
    }
    return (await response.json()) as RoomLookupResponse;
  }

  async joinRoomByCode(
    code: string,
    playerName: string,
  ): Promise<Room<ClientGameState>> {
    const lookup = await this.lookupRoomByCode(code);
    const room = await this.client.joinById<ClientGameState>(lookup.roomId, {
      playerName,
      protocolVersion: PROTOCOL_VERSION,
    });
    this.room = room;
    this.lastReconnectionToken = room.reconnectionToken ?? null;
    return room;
  }

  async reconnect(token?: string): Promise<Room<ClientGameState>> {
    const useToken = token ?? this.lastReconnectionToken;
    if (!useToken) {
      throw new Error('No reconnection token available.');
    }
    const room = await this.client.reconnect<ClientGameState>(useToken);
    this.room = room;
    this.lastReconnectionToken = room.reconnectionToken ?? useToken;
    return room;
  }

  async leaveRoom(): Promise<void> {
    const current = this.room;
    this.room = null;
    this.lastReconnectionToken = null;
    if (current) {
      try {
        await current.leave();
      } catch {
        // Ignore errors when socket already closed.
      }
    }
  }

  sendReady(ready: boolean): void {
    this.room?.send(ClientMessage.SetReady, { ready });
  }

  sendGrannySelection(mode: GrannySelectionMode, targetSessionId: string): void {
    this.room?.send(ClientMessage.SetGrannySelection, { mode, targetSessionId });
  }

  sendSetMapSelection(mode: MapSelectionMode, mapId?: MapId): void {
    this.room?.send(ClientMessage.SetMapSelection, mapId ? { mode, mapId } : { mode });
  }

  sendVoteMap(mapId: MapId): void {
    this.room?.send(ClientMessage.VoteMap, { mapId });
  }

  sendLobbyChat(text: string): void {
    this.room?.send(ClientMessage.LobbyChat, { text });
  }

  sendMatchSettings(settings: MatchSettings): void {
    this.room?.send(ClientMessage.SetMatchSettings, { settings });
  }

  sendKickPlayer(targetSessionId: string): void {
    this.room?.send(ClientMessage.KickPlayer, { targetSessionId });
  }

  sendPing(seq: number, clientTimeMs: number, lastPingMs?: number): void {
    const room = this.room;
    if (!room) return;
    const payload =
      lastPingMs !== undefined ? { seq, clientTimeMs, lastPingMs } : { seq, clientTimeMs };
    if (import.meta.env.DEV) {
      latencySimulator.scheduleSend(() => {
        if (this.room === room) {
          room.send(ClientMessage.Ping, payload);
        }
      }, true);
      return;
    }
    room.send(ClientMessage.Ping, payload);
  }

  sendStartGame(): void {
    this.room?.send(ClientMessage.StartGame, {});
  }

  sendRematch(): void {
    this.room?.send(ClientMessage.Rematch, {});
  }

  sendReturnToLobby(): void {
    this.room?.send(ClientMessage.ReturnToLobby, {});
  }

  sendInput(input: InputMessage): void {
    const room = this.room;
    if (!room) return;
    if (import.meta.env.DEV) {
      latencySimulator.scheduleSend(() => {
        if (this.room === room) {
          room.send(ClientMessage.Input, input);
        }
      }, true);
      return;
    }
    room.send(ClientMessage.Input, input);
  }

  sendAttack(): void {
    this.room?.send(ClientMessage.Attack, {});
  }

  sendUseAbility(abilityId: GrannyAbilityId, targetDoorId?: string): void {
    this.room?.send(
      ClientMessage.UseAbility,
      targetDoorId ? { abilityId, targetDoorId } : { abilityId },
    );
  }

  sendInteract(targetId: string, slam = false): void {
    this.room?.send(ClientMessage.Interact, { targetId, slam });
  }

  sendHoldInteract(active: boolean, targetKind?: 'trap' | 'revive', targetId?: string): void {
    if (!active) {
      this.room?.send(ClientMessage.HoldInteract, { active: false });
      return;
    }
    this.room?.send(ClientMessage.HoldInteract, { active: true, targetKind, targetId });
  }

  sendThrowNoiseMaker(yaw: number, pitch: number): void {
    this.room?.send(ClientMessage.ThrowNoiseMaker, { yaw, pitch });
  }

  sendDropItemNoise(): void {
    this.room?.send(ClientMessage.DropItemNoise, {});
  }

  sendBackgroundState(backgrounded: boolean): void {
    try {
      this.room?.send(ClientMessage.BackgroundState, { backgrounded });
    } catch {
      // Ignore send failure when socket is already torn down during app switch.
    }
  }

  isSocketOpen(): boolean {
    const ws = (this.room?.connection?.transport as { ws?: { readyState?: number } } | undefined)?.ws;
    return Boolean(ws && ws.readyState === 1);
  }

  sendReportProblem(payload: {
    note: string;
    pingMs: number;
    lossPct: number;
    snapAgeMs: number;
    bufferSize: number;
  }): void {
    this.room?.send(ClientMessage.ReportProblem, payload);
  }

  sendToggleFlashlight(on?: boolean): void {
    this.room?.send(ClientMessage.ToggleFlashlight, on !== undefined ? { on } : {});
  }

  sendDebugGiveItem(kind: ItemKind, keyId?: string): void {
    if (!import.meta.env.DEV) return;
    this.room?.send(ClientMessage.DebugGiveItem, keyId ? { kind, keyId } : { kind });
  }
}

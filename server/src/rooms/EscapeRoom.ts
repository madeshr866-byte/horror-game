import { type AuthContext, type Client, Room, ServerError } from '@colyseus/core';
import {
  type BlockoutBoxConfig,
  ClientMessage,
  type ControlInput,
  DEFAULT_GRANNY_NAME,
  DROP_ITEM_COOLDOWN_MS,
  FLASHLIGHT_MAX_BATTERY,
  FOOTSTEP_INTERVAL_CROUCH_SEC,
  FOOTSTEP_INTERVAL_GRANNY_SEC,
  FOOTSTEP_INTERVAL_SPRINT_SEC,
  FOOTSTEP_INTERVAL_WALK_SEC,
  GRANNY_ABILITIES,
  GRANNY_AI_CONFIG,
  GRANNY_AI_ENTITY_ID,
  LOBBY_CHAT_RATE_MAX,
  LOBBY_CHAT_RATE_WINDOW_MS,
  MAX_MALFORMED_MESSAGES,
  MAX_SIMULATION_DT_SEC,
  MIN_PLAYERS,
  type MapConfig,
  type MapId,
  type MatchSettings,
  type MatchSummaryCounters,
  type MatchSummaryPlayerRecord,
  type MatchSummaryRecord,
  type NoiseSource,
  PREMATCH_COUNTDOWN_SEC,
  PROTOCOL_VERSION,
  type PlayerLifeState,
  ROLE_RULES,
  type RoomMetadata,
  SIMULATION_STEP_MS,
  SOLO_IDLE_TIMEOUT_MS,
  STAMINA_DRAIN_PER_SEC,
  STAMINA_EXHAUST_DELAY_SEC,
  STAMINA_MIN_TO_RESUME_SPRINT,
  STAMINA_REGEN_PER_SEC,
  SURVIVOR_CAUGHT_STUN_MS,
  SURVIVOR_COUNTERPLAY,
  SURVIVOR_CROUCH_SPEED,
  SURVIVOR_MAX_STAMINA,
  SURVIVOR_RESPAWN_INVULN_MS,
  SURVIVOR_SPRINT_SPEED,
  SURVIVOR_SWATCHES,
  SURVIVOR_WALK_SPEED,
  ServerMessage,
  type SoundId,
  type SpatialColliderHash,
  type TrapRecord,
  type Vec2,
  canStartMatch,
  canTrapTriggerForGranny,
  canTrapTriggerForSurvivor,
  canTurnOnFlashlight,
  cloneMatchSettings,
  computeGrannyFootstepInterval,
  createDefaultMatchSettings,
  getMapConfig,
  getMapNavGrid,
  getSurfaceForMap,
  isSoloRoomExcludedFromStats,
  isValidMapId,
  isWithinReviveRange,
  pickFarthestSpawnPoint,
  pickRandomMapId,
  pickRotatedGrannySessionId,
  placeItemsDeterministically,
  resolveMapVote,
  scaleMapItemPool,
  shouldEnterDowned,
  stepFlashlightState,
  stepHoldProgress,
  updateTrapGrannyArming,
} from '@escape/shared';
import {
  EFFECTIVE_PATCH_RATE_MS,
  EFFECTIVE_RECONNECT_GRACE_SEC,
  IDLE_LOBBY_TIMEOUT_MS,
  IDLE_MATCH_TIMEOUT_MS,
  IS_PRODUCTION,
  MAX_ROOMS,
  MAX_ROOMS_PER_IP,
  resolveClientIpFromHeaders,
  sanitizePlayerName,
} from '../config.js';
import { AIGrannyController } from '../game/AIGrannyController.js';
import { GrannyActor } from '../game/GrannyActor.js';
import type { GrannyTarget } from '../game/GrannyController.js';
import { PlayerGrannyController } from '../game/PlayerGrannyController.js';
import { stepEntityMovement } from '../game/movement.js';
import { NoiseSystem } from '../game/noiseSystem.js';
import { roomCodeStore } from '../game/roomCodeStore.js';
import {
  type ColliderBundle,
  computeCurrentObjectiveStatus,
  getCachedColliderBundle,
  getDoorRuntimeEntries,
} from '../game/worldState.js';
import { logger } from '../monitoring/logger.js';
import { matchHistory } from '../monitoring/matchHistory.js';
import { serverMetrics } from '../monitoring/metrics.js';
import { SlidingWindowRateLimiter } from '../security/rateLimiter.js';
import {
  BearTrapSchema,
  DoorSchema,
  GameState,
  HidingSpotSchema,
  NoiseEventSchema,
  PlayerSchema,
  ThrownNoiseMakerSchema,
  WorldItemSchema,
} from '../state/GameState.js';
import {
  parseBackgroundStateMessage,
  parseCreateRoomOptions,
  parseDebugGiveItemMessage,
  parseHoldInteractMessage,
  parseInputMessage,
  parseInteractMessage,
  parseKickPlayerMessage,
  parseLobbyChatMessage,
  parsePingMessage,
  parseReportProblemMessage,
  parseSetGrannySelectionMessage,
  parseSetMapSelectionMessage,
  parseSetMatchSettingsMessage,
  parseSetReadyMessage,
  parseThrowNoiseMakerMessage,
  parseToggleFlashlightMessage,
  parseUseAbilityMessage,
  parseVoteMapMessage,
} from './handlers.js';
import {
  type InteractionContext,
  dropFirstInventoryItem,
  exitHidingSpot,
  findInventoryIndex,
  giveDebugItem,
  processInteractRequest,
} from './interactions.js';
import {
  checkRateLimit,
  computeThrowLandingPoint,
  executeGrannyAbility,
  syncGrannyAbilitiesToSchema,
  syncMatchSettingsToSchema,
} from './matchHelpers.js';

function createEmptyMatchCounters(): MatchSummaryCounters {
  return {
    catches: 0,
    escapes: 0,
    abilitiesUsed: 0,
    doorEvents: 0,
    trapTriggers: 0,
    trapDisarms: 0,
    hideEnters: 0,
    hideReveals: 0,
    disconnects: 0,
  };
}

const ZERO_INPUT: ControlInput = {
  moveForward: 0,
  moveRight: 0,
  yaw: 0,
  pitch: 0,
  sprint: false,
  crouch: false,
  attack: false,
};

interface SurvivorRuntime {
  spawnIndex: number;
  footstepTimerSec: number;
  exhaustedCooldownSec: number;
  invulnerableUntilMs: number;
  lastDropNoiseMs: number;
  lastThrowMs: number;
  holdTargetKind: 'trap' | 'revive' | null;
  holdTargetId: string;
  holdElapsedSec: number;
}

interface ThrownNoiseMakerRuntime {
  id: string;
  x: number;
  z: number;
  detonateAtMs: number;
  emitterId: string;
}

function isDebugGiveItemAllowed(): boolean {
  return !IS_PRODUCTION;
}

function extractClientIp(context: AuthContext): string {
  const remoteAddress =
    context.req?.socket?.remoteAddress ??
    (typeof context.ip === 'string' ? context.ip : undefined);
  return resolveClientIpFromHeaders(context.headers, remoteAddress);
}

function serializeDebugPath(path: readonly Vec2[]): string {
  if (path.length === 0) return '[]';
  const capped = path.slice(0, GRANNY_AI_CONFIG.debugPathMaxPoints);
  const compact = capped.map((p) => [
    Math.round(p.x * 100) / 100,
    Math.round(p.z * 100) / 100,
  ]);
  return JSON.stringify(compact);
}

export class EscapeRoom extends Room<GameState> {
  private mapConfig: MapConfig = getMapConfig('apartment');
  private matchSettings: MatchSettings = createDefaultMatchSettings();
  private readonly playerInputs = new Map<string, ControlInput>();
  private readonly survivorRuntime = new Map<string, SurvivorRuntime>();
  private readonly noiseSystem = new NoiseSystem();
  private readonly completedStepIds = new Set<string>();
  private readonly stepProgress = new Map<string, number>();
  private readonly stationProgress = new Map<string, number>();
  private readonly collectedItemIds = new Set<string>();
  private readonly traps = new Map<string, TrapRecord>();
  private thrownItems: ThrownNoiseMakerRuntime[] = [];
  private readonly interactRateLimits = new Map<string, number>();
  private readonly abilityRateLimits = new Map<string, number>();
  private readonly doorUnlockDebounce = new Map<string, number>();
  private colliderBundle: ColliderBundle | null = null;
  private readonly inputRateLimiter = new SlidingWindowRateLimiter(40, 1000);
  private readonly lobbyRateLimiter = new SlidingWindowRateLimiter(12, 1000);
  private readonly chatRateLimiter = new SlidingWindowRateLimiter(
    LOBBY_CHAT_RATE_MAX,
    LOBBY_CHAT_RATE_WINDOW_MS,
  );
  private readonly reportRateLimiter = new SlidingWindowRateLimiter(3, 60_000);
  private readonly interactBurstLimiter = new SlidingWindowRateLimiter(12, 1000);
  private readonly holdRateLimiter = new SlidingWindowRateLimiter(12, 1000);
  private readonly abilityBurstLimiter = new SlidingWindowRateLimiter(10, 1000);
  private readonly attackRateLimiter = new SlidingWindowRateLimiter(10, 1000);
  private readonly flashlightRateLimiter = new SlidingWindowRateLimiter(8, 1000);
  private readonly throwRateLimiter = new SlidingWindowRateLimiter(6, 1000);
  private readonly dropRateLimiter = new SlidingWindowRateLimiter(6, 1000);
  private readonly pingRateLimiter = new SlidingWindowRateLimiter(5, 1000);
  private readonly malformedCounts = new Map<string, number>();
  private readonly kickedSessionIds = new Set<string>();
  private creatorIp = '';
  private lastActivityMs = Date.now();
  private chatSeq = 1;
  private matchCounters: MatchSummaryCounters = createEmptyMatchCounters();
  private matchPlayerCountAtStart = 0;
  private nextTrapSeq = 1;
  private nextThrownSeq = 1;
  private grannyActor: GrannyActor | null = null;
  private playerGrannyController: PlayerGrannyController | null = null;
  private grannyFootstepTimerSec = FOOTSTEP_INTERVAL_GRANNY_SEC;
  private roomSeed: number | undefined;
  private lastDebugPathJson = '[]';
  private lastSyncedNoiseIds = '';

  onCreate(rawOptions: unknown): void {
    if (roomCodeStore.listAll().length >= MAX_ROOMS) {
      logger.warn('room_create_rejected_capacity', { maxRooms: MAX_ROOMS });
      throw new ServerError(4029, 'Server is at maximum room capacity.');
    }

    const options = parseCreateRoomOptions(rawOptions);
    this.mapConfig = getMapConfig(options.mapId);
    this.matchSettings = options.matchSettings
      ? cloneMatchSettings(options.matchSettings as MatchSettings)
      : createDefaultMatchSettings();
    this.roomSeed = options.seed;
    this.lastActivityMs = Date.now();
    getMapNavGrid(this.mapConfig.id);
    this.maxClients = options.maxPlayers;

    const state = new GameState();
    state.phase = 'lobby';
    state.winner = '';
    state.endReason = '';
    state.seed = options.seed ?? 0;
    state.mapId = options.mapId;
    state.mapSelectionMode = options.mapSelectionMode ?? 'fixed';
    state.resolvedMapId = options.mapId;
    state.grannyMode = options.grannyMode;
    state.grannySelectionMode = 'random';
    state.selectedGrannySessionId = '';
    state.grannySessionId = options.grannyMode === 'ai' ? GRANNY_AI_ENTITY_ID : '';
    state.maxPlayers = options.maxPlayers;
    state.solo = Boolean(options.solo);
    state.serverTime = Date.now();
    syncMatchSettingsToSchema(this.matchSettings, state.matchSettings);
    this.setState(state);

    if (state.solo) {
      void this.setPrivate(true);
    }

    const roomCode = roomCodeStore.allocate(this.roomId, {
      mapId: options.mapId,
      grannyMode: options.grannyMode,
      maxPlayers: options.maxPlayers,
      playerCount: 0,
      phase: 'lobby',
      ...(state.solo ? { solo: true } : {}),
    });
    state.roomCode = roomCode;
    this.syncMetadata();

    this.registerMessageHandlers();
    this.setPatchRate(EFFECTIVE_PATCH_RATE_MS);
    this.setSimulationInterval(
      (deltaMs) => this.stepSimulation(deltaMs),
      SIMULATION_STEP_MS,
    );

    logger.info('room_created', {
      roomId: this.roomId,
      roomCode,
      mapId: options.mapId,
      grannyMode: options.grannyMode,
      maxPlayers: options.maxPlayers,
      solo: state.solo,
    });
  }

  onAuth(_client: Client, rawOptions: unknown, context: AuthContext): boolean {
    const data =
      typeof rawOptions === 'object' && rawOptions !== null
        ? (rawOptions as Record<string, unknown>)
        : {};

    const clientVersion =
      typeof data.protocolVersion === 'string' ? data.protocolVersion.trim() : undefined;
    if (clientVersion !== undefined && clientVersion !== PROTOCOL_VERSION) {
      logger.warn('auth_version_mismatch', {
        roomId: this.roomId,
        clientVersion,
        serverVersion: PROTOCOL_VERSION,
      });
      throw new ServerError(
        4003,
        `Version mismatch (client ${clientVersion}, server ${PROTOCOL_VERSION}). Please refresh.`,
      );
    }
    if (IS_PRODUCTION && clientVersion === undefined) {
      throw new ServerError(
        4003,
        `Protocol version required (expected ${PROTOCOL_VERSION}). Please refresh.`,
      );
    }

    if (this.state.phase !== 'lobby') {
      throw new ServerError(4009, 'That match has already started.');
    }

    if (this.state.players.size >= this.maxClients) {
      throw new ServerError(4009, 'That room is already full.');
    }

    if (!this.creatorIp) {
      const ip = extractClientIp(context);
      if (serverMetrics.getActiveRoomsForIp(ip) >= MAX_ROOMS_PER_IP) {
        logger.warn('room_create_rejected_ip_limit', {
          roomId: this.roomId,
          ip,
          maxRoomsPerIp: MAX_ROOMS_PER_IP,
        });
        throw new ServerError(4029, 'Too many active rooms from your network.');
      }
      this.creatorIp = ip;
      serverMetrics.trackRoomCreated(ip);
    }

    return true;
  }

  onJoin(client: Client, rawOptions: unknown): void {
    const optionsRecord =
      typeof rawOptions === 'object' && rawOptions !== null
        ? (rawOptions as Record<string, unknown>)
        : {};
    const fallbackName = `Player ${this.state.players.size + 1}`;
    const playerName = sanitizePlayerName(optionsRecord.playerName, fallbackName);
    this.lastActivityMs = Date.now();

    const spawnIndex = this.state.players.size;
    const player = new PlayerSchema();
    player.sessionId = client.sessionId;
    player.name = playerName;
    player.isHost = this.state.players.size === 0 || !this.state.hostSessionId;
    player.ready = this.state.solo;
    player.role = 'survivor';
    player.status = 'alive';
    player.lives = this.matchSettings.survivorLives;
    player.stamina = SURVIVOR_MAX_STAMINA;
    player.crouching = false;
    player.sprinting = false;
    player.caughtUntil = 0;
    player.downedUntil = 0;
    player.rootedUntil = 0;
    player.holdProgress = 0;
    player.holdLabel = '';
    player.hidingSpotId = '';
    player.flashlightOn = false;
    player.flashlightBattery = FLASHLIGHT_MAX_BATTERY;
    player.pingMs = 0;
    player.reconnecting = false;
    player.backgrounded = false;
    player.colorHex = this.pickSurvivorColor(spawnIndex);

    const spawn = this.getSurvivorSpawn(spawnIndex);
    player.x = spawn.x;
    player.y = spawn.y;
    player.z = spawn.z;

    if (player.isHost) {
      this.state.hostSessionId = client.sessionId;
    }

    this.state.players.set(client.sessionId, player);
    this.playerInputs.set(client.sessionId, { ...ZERO_INPUT });
    this.survivorRuntime.set(client.sessionId, this.createSurvivorRuntime(spawnIndex));
    this.syncMetadata();

    logger.info('player_joined', {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
      sessionId: client.sessionId,
      playerName,
      playerCount: this.state.players.size,
    });
  }

  private createSurvivorRuntime(spawnIndex: number): SurvivorRuntime {
    return {
      spawnIndex,
      footstepTimerSec: 0,
      exhaustedCooldownSec: 0,
      invulnerableUntilMs: 0,
      lastDropNoiseMs: -Infinity,
      lastThrowMs: -Infinity,
      holdTargetKind: null,
      holdTargetId: '',
      holdElapsedSec: 0,
    };
  }

  async onLeave(client: Client, consented = false): Promise<void> {
    const leavingPlayer = this.state.players.get(client.sessionId);
    const wasKicked = this.kickedSessionIds.delete(client.sessionId);

    if (!consented && !wasKicked && leavingPlayer) {
      leavingPlayer.reconnecting = true;
      this.playerInputs.set(client.sessionId, { ...ZERO_INPUT });
      logger.info('player_disconnected_grace', {
        roomId: this.roomId,
        roomCode: this.state.roomCode,
        sessionId: client.sessionId,
        role: leavingPlayer.role,
        graceSec: EFFECTIVE_RECONNECT_GRACE_SEC,
      });
      try {
        await this.allowReconnection(client, EFFECTIVE_RECONNECT_GRACE_SEC);
        const restored = this.state.players.get(client.sessionId);
        if (restored) {
          restored.reconnecting = false;
          restored.backgrounded = false;
        }
        this.lastActivityMs = Date.now();
        logger.info('player_reconnected', {
          roomId: this.roomId,
          roomCode: this.state.roomCode,
          sessionId: client.sessionId,
          role: restored?.role ?? 'survivor',
        });
        return;
      } catch {
        logger.info('player_reconnect_expired', {
          roomId: this.roomId,
          roomCode: this.state.roomCode,
          sessionId: client.sessionId,
        });
      }
    }

    this.finalizePlayerRemoval(client.sessionId, wasKicked ? 'kicked' : 'left');
  }

  private finalizePlayerRemoval(sessionId: string, reason: 'left' | 'kicked'): void {
    const leavingPlayer = this.state.players.get(sessionId);
    if (leavingPlayer?.hidingSpotId) {
      const spot = this.state.hidingSpots.get(leavingPlayer.hidingSpotId);
      if (spot && spot.occupantSessionId === sessionId) {
        spot.occupantSessionId = '';
      }
    }

    const wasGrannyPlayer =
      (this.state.phase === 'countdown' ||
        this.state.phase === 'playing' ||
        this.state.phase === 'ended') &&
      this.state.grannyMode === 'player' &&
      this.state.grannySessionId === sessionId;

    if (this.state.phase === 'countdown' || this.state.phase === 'playing') {
      this.matchCounters.disconnects += 1;
    }

    this.state.players.delete(sessionId);
    this.state.mapVotes.delete(sessionId);
    this.playerInputs.delete(sessionId);
    this.survivorRuntime.delete(sessionId);
    this.interactRateLimits.delete(sessionId);
    this.abilityRateLimits.delete(sessionId);
    for (const key of this.doorUnlockDebounce.keys()) {
      if (key.startsWith(`${sessionId}:`)) {
        this.doorUnlockDebounce.delete(key);
      }
    }
    this.clearClientLimiters(sessionId);
    this.malformedCounts.delete(sessionId);

    if (this.state.selectedGrannySessionId === sessionId) {
      this.state.selectedGrannySessionId = '';
      this.state.grannySelectionMode = 'random';
    }

    if (leavingPlayer?.isHost) {
      this.assignNextHost();
    }

    if (wasGrannyPlayer && this.state.phase === 'playing') {
      let hasActiveSurvivors = false;
      this.state.players.forEach((p) => {
        if (p.role === 'survivor' && p.status !== 'eliminated' && p.status !== 'escaped') {
          hasActiveSurvivors = true;
        }
      });
      if (hasActiveSurvivors) {
        this.fallbackGrannyToAi();
      } else {
        this.returnToLobby('The Granny player left the match.');
      }
    } else if (wasGrannyPlayer) {
      this.returnToLobby('The Granny player left the match.');
    } else if (this.state.phase === 'playing') {
      this.checkMatchEnd();
    }

    this.syncMetadata();
    logger.info('player_removed', {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
      sessionId,
      reason,
      remainingPlayers: this.state.players.size,
    });
  }

  private fallbackGrannyToAi(): void {
    const aiController = new AIGrannyController();
    this.playerGrannyController = null;
    if (this.grannyActor) {
      this.grannyActor.setController(aiController);
    } else {
      this.grannyActor = new GrannyActor(
        GRANNY_AI_ENTITY_ID,
        this.mapConfig.grannySpawn,
        aiController,
      );
      this.grannyActor.configureFromMatchSettings(this.matchSettings);
    }
    this.state.grannyMode = 'ai';
    this.state.grannySessionId = GRANNY_AI_ENTITY_ID;
    this.state.aiGranny.active = true;
    this.state.aiGranny.id = GRANNY_AI_ENTITY_ID;
    this.state.aiGranny.name = DEFAULT_GRANNY_NAME;
    this.state.aiGranny.aiState = 'patrol';
    this.state.aiGranny.debugPathJson = '[]';
    this.state.aiGranny.colorHex = ROLE_RULES.granny.capsuleColorHex;
    this.syncAiGrannySchema();
    syncGrannyAbilitiesToSchema(this.grannyActor, this.traps.size, this.state.grannyAbilities);
    this.broadcast(ServerMessage.InteractionFeedback, {
      message: 'Granny disconnected — AI Granny took over!',
      isError: false,
    });
    logger.info('granny_fallback_to_ai', {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
      x: this.grannyActor.state.x,
      z: this.grannyActor.state.z,
    });
  }

  private clearClientLimiters(sessionId: string): void {
    this.inputRateLimiter.clearKey(sessionId);
    this.lobbyRateLimiter.clearKey(sessionId);
    this.chatRateLimiter.clearKey(sessionId);
    this.reportRateLimiter.clearKey(sessionId);
    this.interactBurstLimiter.clearKey(sessionId);
    this.holdRateLimiter.clearKey(sessionId);
    this.abilityBurstLimiter.clearKey(sessionId);
    this.attackRateLimiter.clearKey(sessionId);
    this.flashlightRateLimiter.clearKey(sessionId);
    this.throwRateLimiter.clearKey(sessionId);
    this.dropRateLimiter.clearKey(sessionId);
    this.pingRateLimiter.clearKey(sessionId);
  }

  private recordMalformed(client: Client, messageType: string): void {
    const next = (this.malformedCounts.get(client.sessionId) ?? 0) + 1;
    this.malformedCounts.set(client.sessionId, next);
    logger.warn('malformed_message', {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
      sessionId: client.sessionId,
      messageType,
      count: next,
    });
    if (next >= MAX_MALFORMED_MESSAGES) {
      logger.warn('client_kicked_malformed', {
        roomId: this.roomId,
        roomCode: this.state.roomCode,
        sessionId: client.sessionId,
        count: next,
      });
      this.kickedSessionIds.add(client.sessionId);
      client.send(ServerMessage.Kicked, {
        reason: 'Disconnected due to repeated malformed messages.',
      });
      client.leave(4002);
    }
  }

  onDispose(): void {
    if (this.creatorIp) {
      serverMetrics.trackRoomDisposed(this.creatorIp);
      this.creatorIp = '';
    }
    roomCodeStore.remove(this.roomId);
    logger.info('room_disposed', {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
    });
  }

  private emitAudioCue(
    soundId: SoundId,
    x: number,
    z: number,
    sourceId: string,
    volume?: number,
  ): void {
    this.broadcast(ServerMessage.AudioCue, {
      soundId,
      x,
      y: 0,
      z,
      sourceId,
      volume,
    });
  }

  private getColliderBundle(doorEntries = getDoorRuntimeEntries(this.mapConfig, this.state)): ColliderBundle {
    this.colliderBundle = getCachedColliderBundle(this.mapConfig, doorEntries, this.colliderBundle);
    return this.colliderBundle;
  }

  private buildInteractionContext(): InteractionContext {
    const bundle = this.getColliderBundle();

    return {
      state: this.state,
      map: this.mapConfig,
      colliders: bundle.colliders,
      grannyActor: this.grannyActor,
      completedStepIds: this.completedStepIds,
      stepProgress: this.stepProgress,
      stationProgress: this.stationProgress,
      collectedItemIds: this.collectedItemIds,
      objectiveItemCount: this.matchSettings.objectiveItemCount,
      doorUnlockDebounce: this.doorUnlockDebounce,
      emitNoise: (x, z, source, emitterId, nowMs) => {
        this.emitNoiseAt(x, z, source, emitterId, nowMs);
      },
      emitAudioCue: (soundId, x, z, sourceId, volume) => {
        this.emitAudioCue(soundId, x, z, sourceId, volume);
      },
      markStepComplete: (stepId) => {
        this.markStepComplete(stepId);
      },
      syncObjectiveProgress: () => {
        this.syncObjectiveProgress();
      },
      onHideEnter: () => {
        this.matchCounters.hideEnters += 1;
      },
      broadcastDoorUpdated: (doorId, doorState, bySessionId, slammed) => {
        this.matchCounters.doorEvents += 1;
        this.broadcast(ServerMessage.DoorUpdated, {
          doorId,
          state: doorState,
          bySessionId,
          slammed,
        });
      },
    };
  }

  private registerMessageHandlers(): void {
    this.onMessage(ClientMessage.Ping, (client, raw) => {
      if (!this.pingRateLimiter.allow(client.sessionId)) return;
      const msg = parsePingMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.Ping);
        return;
      }
      const player = this.state.players.get(client.sessionId);
      if (player && msg.lastPingMs !== undefined) {
        player.pingMs = msg.lastPingMs;
      }
      client.send(ServerMessage.Pong, {
        clientTimeMs: msg.clientTimeMs,
        serverTimeMs: Date.now(),
        seq: msg.seq,
      });
    });

    this.onMessage(ClientMessage.SetReady, (client, raw) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'lobby') return;
      const msg = parseSetReadyMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.SetReady);
        return;
      }
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      player.ready = msg.ready;
      this.lastActivityMs = Date.now();
    });

    this.onMessage(ClientMessage.SetGrannySelection, (client, raw) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'lobby') return;
      if (this.state.grannyMode !== 'player') return;
      if (client.sessionId !== this.state.hostSessionId) {
        this.sendError(client, 'NOT_HOST', 'Only the host can choose Granny.');
        return;
      }

      const msg = parseSetGrannySelectionMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.SetGrannySelection);
        return;
      }

      if (msg.mode === 'random') {
        this.state.grannySelectionMode = 'random';
        this.state.selectedGrannySessionId = '';
        this.lastActivityMs = Date.now();
        return;
      }

      if (!this.state.players.has(msg.targetSessionId)) {
        this.sendError(client, 'INVALID_TARGET', 'Selected player is not in the room.');
        return;
      }

      this.state.grannySelectionMode = 'host';
      this.state.selectedGrannySessionId = msg.targetSessionId;
      this.lastActivityMs = Date.now();
    });

    this.onMessage(ClientMessage.SetMatchSettings, (client, raw) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'lobby') return;
      if (client.sessionId !== this.state.hostSessionId) {
        this.sendError(client, 'NOT_HOST', 'Only the host can change match settings.');
        return;
      }
      const parsed = parseSetMatchSettingsMessage(raw);
      if (!parsed.ok) {
        this.recordMalformed(client, ClientMessage.SetMatchSettings);
        this.sendError(client, 'INVALID_SETTINGS', parsed.error);
        return;
      }
      this.matchSettings = cloneMatchSettings(parsed.value.settings);
      syncMatchSettingsToSchema(this.matchSettings, this.state.matchSettings);
      this.state.players.forEach((p) => {
        p.lives = this.matchSettings.survivorLives;
      });
      this.lastActivityMs = Date.now();
    });

    this.onMessage(ClientMessage.KickPlayer, (client, raw) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (client.sessionId !== this.state.hostSessionId) {
        this.sendError(client, 'NOT_HOST', 'Only the host can kick players.');
        return;
      }
      const msg = parseKickPlayerMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.KickPlayer);
        return;
      }
      if (msg.targetSessionId === client.sessionId) {
        this.sendError(client, 'INVALID_TARGET', 'You cannot kick yourself.');
        return;
      }
      const target = this.clients.find((c) => c.sessionId === msg.targetSessionId);
      if (!target) {
        this.sendError(client, 'INVALID_TARGET', 'Player not found in this room.');
        return;
      }
      this.kickedSessionIds.add(target.sessionId);
      target.send(ServerMessage.Kicked, { reason: 'You were kicked by the host.' });
      target.leave(4004);
      this.lastActivityMs = Date.now();
      logger.info('player_kicked', {
        roomId: this.roomId,
        roomCode: this.state.roomCode,
        bySessionId: client.sessionId,
        targetSessionId: target.sessionId,
      });
    });

    this.onMessage(ClientMessage.SetMapSelection, (client, raw) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'lobby') return;
      if (client.sessionId !== this.state.hostSessionId) {
        this.sendError(client, 'NOT_HOST', 'Only the host can change map selection.');
        return;
      }
      const msg = parseSetMapSelectionMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.SetMapSelection);
        return;
      }
      const modeChanged = this.state.mapSelectionMode !== msg.mode;
      this.state.mapSelectionMode = msg.mode;
      if (msg.mapId) {
        this.state.mapId = msg.mapId;
        this.state.resolvedMapId = msg.mapId;
        this.mapConfig = getMapConfig(msg.mapId);
        this.colliderBundle = null;
      }
      if (modeChanged && msg.mode !== 'vote') {
        this.state.mapVotes.clear();
      }
      this.lastActivityMs = Date.now();
      this.syncMetadata();
    });

    this.onMessage(ClientMessage.VoteMap, (client, raw) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'lobby') return;
      if (this.state.mapSelectionMode !== 'vote') {
        this.sendError(client, 'VOTE_DISABLED', 'Map voting is not active for this room.');
        return;
      }
      const msg = parseVoteMapMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.VoteMap);
        return;
      }
      this.state.mapVotes.set(client.sessionId, msg.mapId);
      this.lastActivityMs = Date.now();
    });

    this.onMessage(ClientMessage.LobbyChat, (client, raw) => {
      if (this.state.phase !== 'lobby') {
        this.sendError(client, 'CHAT_LOBBY_ONLY', 'Text chat is available in the lobby only.');
        return;
      }
      if (!this.chatRateLimiter.allow(client.sessionId)) {
        this.sendError(client, 'CHAT_RATE_LIMIT', 'Slow down — too many chat messages.');
        return;
      }
      const msg = parseLobbyChatMessage(raw);
      if (!msg) {
        if (typeof raw !== 'object' || raw === null || typeof (raw as Record<string, unknown>).text !== 'string') {
          this.recordMalformed(client, ClientMessage.LobbyChat);
        }
        return;
      }
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.lastActivityMs = Date.now();
      this.broadcast(ServerMessage.LobbyChatBroadcast, {
        id: `chat-${this.chatSeq++}`,
        sessionId: client.sessionId,
        senderName: player.name,
        text: msg.text,
        timeMs: Date.now(),
      });
    });

    this.onMessage(ClientMessage.StartGame, (client) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      this.lastActivityMs = Date.now();
      this.handleStartGame(client);
    });

    this.onMessage(ClientMessage.Rematch, (client) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      this.lastActivityMs = Date.now();
      this.handleRematch(client);
    });

    this.onMessage(ClientMessage.ReturnToLobby, (client) => {
      if (!this.lobbyRateLimiter.allow(client.sessionId)) return;
      if (client.sessionId !== this.state.hostSessionId) {
        this.sendError(client, 'NOT_HOST', 'Only the host can return to the lobby.');
        return;
      }
      if (
        this.state.phase === 'countdown' ||
        this.state.phase === 'playing' ||
        this.state.phase === 'ended'
      ) {
        this.lastActivityMs = Date.now();
        this.returnToLobby('Host returned the room to the lobby.');
      }
    });

    this.onMessage(ClientMessage.Input, (client, raw) => {
      if (!this.inputRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      const msg = parseInputMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.Input);
        return;
      }

      const player = this.state.players.get(client.sessionId);
      if (!player || player.backgrounded) return;
      if (msg.seq <= player.lastProcessedSeq && msg.seq !== 0) return;

      player.lastProcessedSeq = msg.seq;
      const input: ControlInput = {
        moveForward: msg.moveForward,
        moveRight: msg.moveRight,
        yaw: msg.yaw,
        pitch: msg.pitch,
        sprint: msg.sprint,
        crouch: msg.crouch,
        attack: false,
      };
      this.playerInputs.set(client.sessionId, input);
      if (Math.abs(input.moveForward) > 0.01 || Math.abs(input.moveRight) > 0.01) {
        this.lastActivityMs = Date.now();
      }

      if (
        this.state.grannyMode === 'player' &&
        this.state.grannySessionId === client.sessionId &&
        this.playerGrannyController
      ) {
        this.playerGrannyController.setInput({
          moveForward: input.moveForward,
          moveRight: input.moveRight,
          yaw: input.yaw,
          pitch: input.pitch,
          sprint: input.sprint,
          crouch: false,
        });
      }
    });

    this.onMessage(ClientMessage.ToggleFlashlight, (client, raw) => {
      if (!this.flashlightRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      const player = this.state.players.get(client.sessionId);
      if (!player || player.role !== 'survivor' || player.status !== 'alive') return;
      if (player.hidingSpotId !== '') return;

      const msg = parseToggleFlashlightMessage(raw);
      const nextOn = msg.on !== undefined ? msg.on : !player.flashlightOn;
      if (nextOn && !canTurnOnFlashlight(player.flashlightBattery)) {
        player.flashlightOn = false;
        return;
      }

      if (nextOn !== player.flashlightOn) {
        player.flashlightOn = nextOn;
        this.lastActivityMs = Date.now();
        this.emitAudioCue('flashlight_toggle', player.x, player.z, player.sessionId, 0.55);
      }
    });

    this.onMessage(ClientMessage.Attack, (client) => {
      if (!this.attackRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      if (this.state.grannyMode !== 'player') return;
      if (client.sessionId !== this.state.grannySessionId) return;
      this.lastActivityMs = Date.now();
      this.playerGrannyController?.queueAttack();
    });

    this.onMessage(ClientMessage.UseAbility, (client, raw) => {
      if (!this.abilityBurstLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      if (this.state.grannyMode !== 'player') return;
      if (client.sessionId !== this.state.grannySessionId) return;
      const nowMs = Date.now();
      if (
        !checkRateLimit(
          this.abilityRateLimits,
          client.sessionId,
          nowMs,
          SURVIVOR_COUNTERPLAY.abilityRateLimitMs,
        )
      ) {
        return;
      }
      const msg = parseUseAbilityMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.UseAbility);
        return;
      }
      if (!this.grannyActor) return;
      this.lastActivityMs = nowMs;

      const used = executeGrannyAbility(
        {
          state: this.state,
          map: this.mapConfig,
          grannyActor: this.grannyActor,
          traps: this.traps,
          nextTrapId: () => `trap-${this.nextTrapSeq++}`,
          matchSettings: this.matchSettings,
          emitAudioCue: (soundId, x, z, sourceId, volume) =>
            this.emitAudioCue(soundId, x, z, sourceId, volume),
          sendGrannyScentPulse: (pulse) => {
            client.send(ServerMessage.ScentPulse, pulse);
          },
          broadcastDoorUpdated: (doorId, doorState, bySessionId, slammed) => {
            this.matchCounters.doorEvents += 1;
            this.broadcast(ServerMessage.DoorUpdated, {
              doorId,
              state: doorState,
              bySessionId,
              slammed,
            });
          },
          sendFeedback: (message, isError) => {
            client.send(ServerMessage.InteractionFeedback, { message, isError });
          },
        },
        msg.abilityId,
        nowMs,
        msg.targetDoorId,
      );
      if (used) this.matchCounters.abilitiesUsed += 1;
      this.syncTrapsSchema();
    });

    this.onMessage(ClientMessage.BackgroundState, (client, raw) => {
      const msg = parseBackgroundStateMessage(raw);
      if (!msg) return;
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      player.backgrounded = msg.backgrounded;
      this.lastActivityMs = Date.now();
      if (msg.backgrounded) {
        // Keep survivor stationary and visible while backgrounded; never kick during grace.
        this.playerInputs.set(client.sessionId, { ...ZERO_INPUT });
        player.sprinting = false;
      }
      logger.info('player_background_state', {
        roomId: this.roomId,
        roomCode: this.state.roomCode,
        sessionId: client.sessionId,
        backgrounded: msg.backgrounded,
      });
    });

    this.onMessage(ClientMessage.ReportProblem, (client, raw) => {
      if (!this.reportRateLimiter.allow(client.sessionId)) {
        this.sendError(client, 'REPORT_RATE_LIMIT', 'Please wait before sending another report.');
        return;
      }
      const msg = parseReportProblemMessage(raw);
      if (!msg) {
        this.sendError(client, 'INVALID_REPORT', 'Please enter a short description of the problem.');
        return;
      }
      const player = this.state.players.get(client.sessionId);
      logger.warn('player_problem_report', {
        roomId: this.roomId,
        roomCode: this.state.roomCode,
        mapId: this.mapConfig.id,
        matchNumber: this.state.matchNumber,
        phase: this.state.phase,
        sessionId: client.sessionId,
        playerName: player?.name ?? 'unknown',
        role: player?.role ?? 'unknown',
        note: msg.note,
        net: {
          pingMs: msg.pingMs,
          lossPct: msg.lossPct,
          snapAgeMs: msg.snapAgeMs,
          bufferSize: msg.bufferSize,
        },
      });
      client.send(ServerMessage.InteractionFeedback, {
        message: 'Problem report logged. Thank you!',
        isError: false,
      });
    });

    this.onMessage(ClientMessage.Interact, (client, raw) => {
      if (!this.interactBurstLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      const nowMs = Date.now();
      if (
        !checkRateLimit(
          this.interactRateLimits,
          client.sessionId,
          nowMs,
          SURVIVOR_COUNTERPLAY.interactRateLimitMs,
        )
      ) {
        return;
      }
      const msg = parseInteractMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.Interact);
        return;
      }
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      this.lastActivityMs = nowMs;

      const ctx = this.buildInteractionContext();
      processInteractRequest(ctx, client, player, msg.targetId, msg.slam ?? false, nowMs);
    });

    this.onMessage(ClientMessage.HoldInteract, (client, raw) => {
      if (!this.holdRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      const player = this.state.players.get(client.sessionId);
      const runtime = this.survivorRuntime.get(client.sessionId);
      if (!player || !runtime || player.role !== 'survivor' || player.status !== 'alive') {
        return;
      }
      const msg = parseHoldInteractMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.HoldInteract);
        return;
      }
      this.lastActivityMs = Date.now();

      if (!msg.active) {
        runtime.holdTargetKind = null;
        runtime.holdTargetId = '';
        runtime.holdElapsedSec = 0;
        player.holdProgress = 0;
        player.holdLabel = '';
        return;
      }

      if (
        runtime.holdTargetKind !== msg.targetKind ||
        runtime.holdTargetId !== msg.targetId
      ) {
        runtime.holdTargetKind = msg.targetKind ?? null;
        runtime.holdTargetId = msg.targetId ?? '';
        runtime.holdElapsedSec = 0;
        player.holdProgress = 0;
      }
    });

    this.onMessage(ClientMessage.ThrowNoiseMaker, (client, raw) => {
      if (!this.throwRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      const player = this.state.players.get(client.sessionId);
      const runtime = this.survivorRuntime.get(client.sessionId);
      if (!player || !runtime || player.role !== 'survivor' || player.status !== 'alive') {
        return;
      }
      if (player.hidingSpotId !== '') return;
      const nowMs = Date.now();
      if (nowMs - runtime.lastThrowMs < SURVIVOR_COUNTERPLAY.noiseMakerCooldownMs) return;

      const msg = parseThrowNoiseMakerMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.ThrowNoiseMaker);
        return;
      }

      const idx = findInventoryIndex(player, 'noise_maker');
      if (idx === -1) return;

      runtime.lastThrowMs = nowMs;
      this.lastActivityMs = nowMs;
      player.inventory.splice(idx, 1);

      const bundle = this.getColliderBundle();
      const landing = computeThrowLandingPoint(
        player.x,
        player.z,
        msg.yaw,
        msg.pitch,
        this.mapConfig,
        bundle.colliders,
        bundle.spatialHash,
      );
      const id = `nm-${this.nextThrownSeq++}`;
      this.thrownItems.push({
        id,
        x: landing.x,
        z: landing.z,
        detonateAtMs: nowMs + SURVIVOR_COUNTERPLAY.noiseMakerDelayMs,
        emitterId: player.sessionId,
      });
      this.syncThrownItemsSchema();
      this.emitAudioCue('noise_maker_throw', player.x, player.z, player.sessionId, 0.75);
      client.send(ServerMessage.InteractionFeedback, {
        message: 'Threw Noise Maker!',
        isError: false,
      });
    });

    this.onMessage(ClientMessage.DropItemNoise, (client) => {
      if (!this.dropRateLimiter.allow(client.sessionId)) return;
      if (this.state.phase !== 'playing') return;
      const player = this.state.players.get(client.sessionId);
      if (!player || player.role !== 'survivor' || player.status !== 'alive') return;
      if (player.hidingSpotId !== '') return;
      const runtime = this.survivorRuntime.get(client.sessionId);
      if (!runtime) return;

      const nowMs = Date.now();
      if (nowMs - runtime.lastDropNoiseMs < DROP_ITEM_COOLDOWN_MS) return;
      runtime.lastDropNoiseMs = nowMs;
      this.lastActivityMs = nowMs;

      const ctx = this.buildInteractionContext();
      const dropped = dropFirstInventoryItem(ctx, player);
      this.emitNoiseAt(player.x, player.z, 'drop_item', player.sessionId, nowMs);
      this.emitAudioCue('item_drop', player.x, player.z, player.sessionId);
      if (dropped) {
        client.send(ServerMessage.InteractionFeedback, {
          message: `Dropped ${dropped.name}.`,
          isError: false,
        });
      }
    });

    this.onMessage(ClientMessage.DebugGiveItem, (client, raw) => {
      // Strictly gated to non-production builds on the server.
      if (!isDebugGiveItemAllowed()) {
        this.sendError(client, 'DEBUG_DISABLED', 'Debug item grant is disabled in production.');
        return;
      }
      if (this.state.phase !== 'playing') return;
      const msg = parseDebugGiveItemMessage(raw);
      if (!msg) {
        this.recordMalformed(client, ClientMessage.DebugGiveItem);
        return;
      }
      const player = this.state.players.get(client.sessionId);
      if (!player || player.role !== 'survivor' || player.status !== 'alive') return;

      const ctx = this.buildInteractionContext();
      const item = giveDebugItem(ctx, player, msg.kind, msg.keyId);
      client.send(ServerMessage.InteractionFeedback, {
        message: `[DEBUG] Granted ${item.name}.`,
        isError: false,
      });
    });
  }

  private handleStartGame(client: Client): void {
    if (this.state.phase !== 'lobby') return;

    if (client.sessionId !== this.state.hostSessionId) {
      this.sendError(client, 'NOT_HOST', 'Only the host can start the game.');
      return;
    }

    const playerList = Array.from(this.state.players.values());
    if (!canStartMatch(playerList.length, this.state.solo)) {
      this.sendError(
        client,
        'MIN_PLAYERS',
        `At least ${MIN_PLAYERS} players are required to start.`,
      );
      return;
    }

    const notReady = playerList.some((p) => !p.ready);
    if (notReady) {
      this.sendError(client, 'NOT_READY', 'All players must be ready before starting.');
      return;
    }

    this.beginMatch(playerList, false);
  }

  private handleRematch(client: Client): void {
    if (this.state.phase !== 'ended') return;
    if (client.sessionId !== this.state.hostSessionId) {
      this.sendError(client, 'NOT_HOST', 'Only the host can start a rematch.');
      return;
    }
    const playerList = Array.from(this.state.players.values());
    if (!canStartMatch(playerList.length, this.state.solo)) {
      this.returnToLobby(`Need at least ${MIN_PLAYERS} players for a rematch.`);
      return;
    }
    this.beginMatch(playerList, true);
  }

  private resolveMapForMatch(): MapId {
    const mode = this.state.mapSelectionMode;
    const fallback: MapId = isValidMapId(this.state.mapId) ? this.state.mapId : 'apartment';
    if (mode === 'random') {
      return pickRandomMapId();
    }
    if (mode === 'vote') {
      const votes = new Map<string, MapId>();
      this.state.mapVotes.forEach((v, sid) => {
        if (isValidMapId(v)) votes.set(sid, v);
      });
      const connectedIds = new Set<string>(this.state.players.keys());
      return resolveMapVote(votes, connectedIds, fallback).mapId;
    }
    return fallback;
  }

  private beginMatch(playerList: PlayerSchema[], isRematch: boolean): void {
    const chosenMapId = this.resolveMapForMatch();
    this.mapConfig = getMapConfig(chosenMapId);
    this.colliderBundle = null;
    getMapNavGrid(chosenMapId);
    this.state.mapId = chosenMapId;
    this.state.resolvedMapId = chosenMapId;

    const seed =
      this.roomSeed !== undefined
        ? this.roomSeed + (isRematch ? this.state.matchNumber : 0)
        : Math.floor((Date.now() + this.state.matchNumber * 7919) & 0x7fffffff);
    this.state.seed = seed;
    this.state.matchNumber += 1;
    this.matchPlayerCountAtStart = playerList.length;
    this.matchCounters = createEmptyMatchCounters();
    this.resetWorldStateForMatch(seed);
    this.setupMatchRolesAndEntities(playerList, isRematch);

    const nowMs = Date.now();
    const countdownEndsAtMs = nowMs + PREMATCH_COUNTDOWN_SEC * 1000;
    this.state.phase = 'countdown';
    this.state.countdownEndsAtMs = countdownEndsAtMs;
    this.state.matchStartedAtMs = 0;
    this.state.matchEndsAtMs = 0;
    this.state.serverTick = 0;
    this.state.serverTime = nowMs;
    this.syncMetadata();

    this.broadcast(ServerMessage.MatchCountdownStarted, {
      mapId: chosenMapId,
      grannyMode: this.state.grannyMode === 'player' ? 'player' : 'ai',
      grannySessionId: this.state.grannySessionId,
      endsAtMs: countdownEndsAtMs,
    });
    logger.info('match_countdown_started', {
      roomId: this.roomId,
      roomCode: this.state.roomCode,
      mapId: chosenMapId,
      selectionMode: this.state.mapSelectionMode,
      isRematch,
      matchNumber: this.state.matchNumber,
      grannySessionId: this.state.grannySessionId,
    });
  }

  private resetWorldStateForMatch(seed: number): void {
    this.noiseSystem.clear();
    this.lastSyncedNoiseIds = '';
    this.state.noises.clear();
    this.state.winner = '';
    this.state.endReason = '';
    this.lastDebugPathJson = '[]';
    this.grannyFootstepTimerSec = FOOTSTEP_INTERVAL_GRANNY_SEC;

    this.completedStepIds.clear();
    this.stepProgress.clear();
    this.stationProgress.clear();
    this.collectedItemIds.clear();
    this.traps.clear();
    this.thrownItems = [];
    this.state.completedStepIds.clear();
    this.state.stepProgress.clear();
    this.state.stationProgress.clear();
    this.state.traps.clear();
    this.state.thrownItems.clear();
    this.syncObjectiveProgress();

    this.state.doors.clear();
    for (const door of this.mapConfig.doors) {
      const schema = new DoorSchema();
      schema.id = door.id;
      schema.state = door.initialState;
      schema.slammed = false;
      schema.lockedByGrannyUntil = 0;
      this.state.doors.set(door.id, schema);
    }

    this.state.hidingSpots.clear();
    for (const spot of this.mapConfig.hidingSpots) {
      const schema = new HidingSpotSchema();
      schema.id = spot.id;
      schema.occupantSessionId = '';
      this.state.hidingSpots.set(spot.id, schema);
    }

    this.state.worldItems.clear();
    const scaledPool = scaleMapItemPool(
      this.mapConfig,
      this.matchSettings.objectiveItemCount,
    );
    const placedItems = placeItemsDeterministically(
      { itemSlots: this.mapConfig.itemSlots, itemPool: scaledPool },
      seed,
    );
    for (const item of placedItems) {
      const schema = new WorldItemSchema();
      schema.id = item.id;
      schema.kind = item.kind;
      schema.name = item.name;
      schema.keyId = item.keyId;
      schema.colorHex = item.colorHex;
      schema.slotId = item.slotId;
      schema.x = item.position.x;
      schema.y = item.position.y;
      schema.z = item.position.z;
      this.state.worldItems.set(item.id, schema);
    }
  }

  private setupMatchRolesAndEntities(players: PlayerSchema[], isRematch: boolean): void {
    let assignedGrannySessionId = GRANNY_AI_ENTITY_ID;

    if (this.state.grannyMode === 'player') {
      if (isRematch) {
        const orderedIds = players.map((p) => p.sessionId);
        const prev = this.state.lastGrannySessionId || this.state.grannySessionId;
        assignedGrannySessionId = pickRotatedGrannySessionId(orderedIds, prev);
      } else {
        const hostPickedValid =
          this.state.grannySelectionMode === 'host' &&
          this.state.selectedGrannySessionId !== '' &&
          this.state.players.has(this.state.selectedGrannySessionId);

        if (hostPickedValid) {
          assignedGrannySessionId = this.state.selectedGrannySessionId;
        } else {
          const randomIndex = Math.floor(Math.random() * players.length);
          const chosen = players[randomIndex];
          assignedGrannySessionId = chosen ? chosen.sessionId : players[0]!.sessionId;
        }
      }
      this.state.lastGrannySessionId = assignedGrannySessionId;
    }

    this.state.grannySessionId = assignedGrannySessionId;

    let survivorIndex = 0;
    for (const player of players) {
      player.lastProcessedSeq = 0;
      player.status = 'alive';
      player.lives = this.matchSettings.survivorLives;
      player.stamina = SURVIVOR_MAX_STAMINA;
      player.crouching = false;
      player.sprinting = false;
      player.caughtUntil = 0;
      player.downedUntil = 0;
      player.rootedUntil = 0;
      player.holdProgress = 0;
      player.holdLabel = '';
      player.hidingSpotId = '';
      player.flashlightOn = false;
      player.flashlightBattery = FLASHLIGHT_MAX_BATTERY;
      player.timeSurvivedSec = 0;
      player.itemsFound = 0;
      player.timesCaught = 0;
      if (!isRematch) {
        player.escapes = 0;
      }
      player.inventory.clear();
      this.playerInputs.set(player.sessionId, { ...ZERO_INPUT });

      if (player.sessionId === assignedGrannySessionId) {
        player.role = 'granny';
        player.colorHex = ROLE_RULES.granny.capsuleColorHex;
        player.x = this.mapConfig.grannySpawn.x;
        player.y = this.mapConfig.grannySpawn.y;
        player.z = this.mapConfig.grannySpawn.z;
        player.yaw = 0;
        player.pitch = 0;
        this.survivorRuntime.set(player.sessionId, this.createSurvivorRuntime(0));
      } else {
        const spawn = this.getSurvivorSpawn(survivorIndex);
        player.role = 'survivor';
        player.colorHex = this.pickSurvivorColor(survivorIndex);
        player.x = spawn.x;
        player.y = spawn.y;
        player.z = spawn.z;
        player.yaw = 0;
        player.pitch = 0;
        this.survivorRuntime.set(player.sessionId, this.createSurvivorRuntime(survivorIndex));
        survivorIndex += 1;
      }
    }

    if (this.state.grannyMode === 'ai') {
      this.playerGrannyController = null;
      const aiController = new AIGrannyController();
      this.grannyActor = new GrannyActor(
        GRANNY_AI_ENTITY_ID,
        this.mapConfig.grannySpawn,
        aiController,
      );
      this.grannyActor.configureFromMatchSettings(this.matchSettings);
      this.state.aiGranny.active = true;
      this.state.aiGranny.id = GRANNY_AI_ENTITY_ID;
      this.state.aiGranny.name = DEFAULT_GRANNY_NAME;
      this.state.aiGranny.aiState = 'patrol';
      this.state.aiGranny.debugPathJson = '[]';
      this.state.aiGranny.colorHex = ROLE_RULES.granny.capsuleColorHex;
      this.syncAiGrannySchema();
    } else {
      const playerController = new PlayerGrannyController();
      this.playerGrannyController = playerController;
      this.grannyActor = new GrannyActor(
        assignedGrannySessionId,
        this.mapConfig.grannySpawn,
        playerController,
      );
      this.grannyActor.configureFromMatchSettings(this.matchSettings);
      this.state.aiGranny.active = false;
      this.state.aiGranny.aiState = 'patrol';
      this.state.aiGranny.debugPathJson = '[]';
    }
    syncGrannyAbilitiesToSchema(this.grannyActor, this.traps.size, this.state.grannyAbilities);
  }

  private isDisconnectingForIdle = false;

  private stepSimulation(deltaMs: number): void {
    const tickStart = performance.now();
    const nowMs = Date.now();
    this.state.serverTime = nowMs;

    if (!this.isDisconnectingForIdle) {
      const idleMs = nowMs - this.lastActivityMs;
      const limitMs = this.state.solo
        ? SOLO_IDLE_TIMEOUT_MS
        : this.state.phase === 'lobby'
          ? IDLE_LOBBY_TIMEOUT_MS
          : IDLE_MATCH_TIMEOUT_MS;
      if (idleMs >= limitMs) {
        this.isDisconnectingForIdle = true;
        logger.info('room_idle_cleanup', {
          roomId: this.roomId,
          roomCode: this.state.roomCode,
          phase: this.state.phase,
          idleMs,
        });
        void this.disconnect();
        return;
      }
    }

    if (this.state.phase === 'countdown') {
      if (this.state.countdownEndsAtMs > 0 && nowMs >= this.state.countdownEndsAtMs) {
        this.state.phase = 'playing';
        this.state.countdownEndsAtMs = 0;
        this.state.serverTick = 0;
        this.state.matchStartedAtMs = nowMs;
        this.state.matchEndsAtMs =
          this.matchSettings.matchTimerSec > 0
            ? nowMs + this.matchSettings.matchTimerSec * 1000
            : 0;
        this.lastActivityMs = nowMs;
        this.syncMetadata();
        this.broadcast(ServerMessage.GameStarted, {
          mapId: this.mapConfig.id,
          grannyMode: this.state.grannyMode === 'player' ? 'player' : 'ai',
          grannySessionId: this.state.grannySessionId,
          seed: this.state.seed,
        });
      }
      return;
    }

    if (this.state.phase !== 'playing') return;

    try {
      this.stepPlayingSimulation(deltaMs, nowMs);
    } finally {
      serverMetrics.recordTick(
        this.roomId,
        this.state.roomCode,
        performance.now() - tickStart,
      );
    }
  }

  private stepPlayingSimulation(deltaMs: number, nowMs: number): void {
    const dt = Math.min(deltaMs / 1000, MAX_SIMULATION_DT_SEC);

    this.state.serverTick += 1;
    if (this.state.serverTick % 20 === 0) {
      this.updateElapsedSurvivalStats(nowMs);
    }

    // Optional match timer expiration -> Granny wins.
    if (this.state.matchEndsAtMs > 0 && nowMs >= this.state.matchEndsAtMs) {
      this.endMatch('granny', 'Time ran out — Granny wins.');
      return;
    }

    // Expire temporary Granny Door Locks automatically.
    this.state.doors.forEach((doorSchema) => {
      if (doorSchema.lockedByGrannyUntil > 0 && nowMs >= doorSchema.lockedByGrannyUntil) {
        doorSchema.lockedByGrannyUntil = 0;
        if (doorSchema.state === 'closed') {
          this.broadcast(ServerMessage.DoorUpdated, {
            doorId: doorSchema.id,
            state: 'closed',
            bySessionId: 'system',
            slammed: false,
          });
        }
      }
    });

    // Detonate thrown noise makers after delay.
    if (this.thrownItems.length > 0) {
      let changed = false;
      const remaining: ThrownNoiseMakerRuntime[] = [];
      for (const nm of this.thrownItems) {
        if (nowMs >= nm.detonateAtMs) {
          this.emitNoiseAt(nm.x, nm.z, 'noise_maker', nm.emitterId, nowMs);
          this.emitAudioCue('noise_maker_pop', nm.x, nm.z, nm.emitterId, 1.0);
          changed = true;
        } else {
          remaining.push(nm);
        }
      }
      if (changed) {
        this.thrownItems = remaining;
        this.syncThrownItemsSchema();
      }
    }

    const doorEntries = getDoorRuntimeEntries(this.mapConfig, this.state);
    const bundle = this.getColliderBundle(doorEntries);

    this.state.players.forEach((player, sessionId) => {
      if (player.role === 'granny') return;
      this.stepSurvivor(player, sessionId, dt, nowMs, bundle.colliders, bundle.spatialHash);
    });

    const targets = this.collectSurvivorTargets();
    if (this.grannyActor) {
      const activeTrapList = Array.from(this.traps.values());
      const stepResult = this.grannyActor.step(
        dt,
        nowMs,
        this.mapConfig,
        targets,
        doorEntries,
        bundle.colliders,
        activeTrapList,
        this.matchSettings,
        bundle.spatialHash,
      );

      // Process AI ability requests (Player Granny uses ClientMessage.UseAbility).
      if (stepResult.abilityRequests.length > 0) {
        for (const req of stepResult.abilityRequests) {
          const used = executeGrannyAbility(
            {
              state: this.state,
              map: this.mapConfig,
              grannyActor: this.grannyActor,
              traps: this.traps,
              nextTrapId: () => `trap-${this.nextTrapSeq++}`,
              matchSettings: this.matchSettings,
              emitAudioCue: (soundId, x, z, sourceId, volume) =>
                this.emitAudioCue(soundId, x, z, sourceId, volume),
              sendGrannyScentPulse: () => {},
              broadcastDoorUpdated: (doorId, doorState, bySessionId, slammed) => {
                this.matchCounters.doorEvents += 1;
                this.broadcast(ServerMessage.DoorUpdated, {
                  doorId,
                  state: doorState,
                  bySessionId,
                  slammed,
                });
              },
            },
            req.abilityId,
            nowMs,
            req.targetDoorId,
          );
          if (used) this.matchCounters.abilitiesUsed += 1;
        }
        this.syncTrapsSchema();
      }

      // Check armed traps against Granny (can be lured back into her own trap!).
      let trapsDirty = false;
      for (const [trapId, trap] of this.traps.entries()) {
        const wasCleared = trap.ownerCleared;
        updateTrapGrannyArming(trap, this.grannyActor.state.x, this.grannyActor.state.z);
        if (!wasCleared && trap.ownerCleared) {
          trapsDirty = true;
        }
        if (
          !stepResult.stunned &&
          canTrapTriggerForGranny(trap, this.grannyActor.state.x, this.grannyActor.state.z, nowMs)
        ) {
          trap.consumed = true;
          this.traps.delete(trapId);
          trapsDirty = true;
          this.grannyActor.stun(nowMs, GRANNY_ABILITIES.bearTrap.grannyStunMs);
          this.emitNoiseAt(trap.x, trap.z, 'trap_trigger', this.grannyActor.id, nowMs);
          this.emitAudioCue('trap_trigger', trap.x, trap.z, this.grannyActor.id, 1.0);
          this.matchCounters.trapTriggers += 1;
        }
      }
      if (trapsDirty) {
        this.syncTrapsSchema();
      }

      // Broadcast Granny vocal cues (periodic mutters/hums and chase screech).
      for (const cue of stepResult.audioCues) {
        this.emitAudioCue(
          cue,
          this.grannyActor.state.x,
          this.grannyActor.state.z,
          this.grannyActor.id,
          cue === 'granny_screech' ? 1.0 : 0.72,
        );
      }

      // Scale Granny footstep interval dynamically with her actual movement speed.
      if (stepResult.actualSpeed > 0.45 && !stepResult.stunned) {
        this.grannyFootstepTimerSec -= dt;
        if (this.grannyFootstepTimerSec <= 0) {
          this.emitAudioCue(
            'footstep_granny',
            this.grannyActor.state.x,
            this.grannyActor.state.z,
            this.grannyActor.id,
            1.0,
          );
          this.grannyFootstepTimerSec = computeGrannyFootstepInterval(
            FOOTSTEP_INTERVAL_GRANNY_SEC,
            ROLE_RULES.granny.moveSpeed,
            stepResult.actualSpeed,
          );
        }
      }

      if (stepResult.openDoorId) {
        const doorSchema = this.state.doors.get(stepResult.openDoorId);
        const doorCfg = this.mapConfig.doors.find((d) => d.id === stepResult.openDoorId);
        if (doorSchema && doorSchema.state === 'closed' && doorCfg) {
          doorSchema.state = 'open';
          doorSchema.slammed = false;
          doorSchema.lockedByGrannyUntil = 0;
          this.matchCounters.doorEvents += 1;
          this.emitNoiseAt(
            doorCfg.position.x,
            doorCfg.position.z,
            'door_toggle',
            this.grannyActor.id,
            nowMs,
          );
          this.emitAudioCue(
            'door_open',
            doorCfg.position.x,
            doorCfg.position.z,
            this.grannyActor.id,
          );
          this.broadcast(ServerMessage.DoorUpdated, {
            doorId: doorCfg.id,
            state: 'open',
            bySessionId: this.grannyActor.id,
            slammed: false,
          });
        }
      }

      if (this.state.grannyMode === 'ai') {
        this.syncAiGrannySchema();
      } else {
        const grannyPlayer = this.state.players.get(this.state.grannySessionId);
        if (grannyPlayer) {
          grannyPlayer.x = this.grannyActor.state.x;
          grannyPlayer.y = this.grannyActor.state.y;
          grannyPlayer.z = this.grannyActor.state.z;
          grannyPlayer.yaw = this.grannyActor.state.yaw;
          grannyPlayer.pitch = this.grannyActor.state.pitch;
          grannyPlayer.sprinting = nowMs < this.grannyActor.abilityState.lungeBoostUntilMs;
        }
      }

      syncGrannyAbilitiesToSchema(this.grannyActor, this.traps.size, this.state.grannyAbilities);

      if (stepResult.hitTarget) {
        this.handleGrannyHit(stepResult.hitTarget.sessionId, this.grannyActor.id, nowMs);
      }

      const occupiedSpots = new Set<string>();
      this.state.hidingSpots.forEach((spot) => {
        if (spot.occupantSessionId !== '') occupiedSpots.add(spot.id);
      });
      if (occupiedSpots.size > 0) {
        const revealedSpotIds = this.grannyActor.checkHidingSpotReveals(
          this.mapConfig.hidingSpots,
          occupiedSpots,
          dt,
          nowMs,
        );
        for (const spotId of revealedSpotIds) {
          const spotState = this.state.hidingSpots.get(spotId);
          if (!spotState || !spotState.occupantSessionId) continue;
          const victim = this.state.players.get(spotState.occupantSessionId);
          if (!victim) continue;
          const ctx = this.buildInteractionContext();
          exitHidingSpot(ctx, victim);
          this.handleGrannyHit(victim.sessionId, this.grannyActor.id, nowMs, spotId);
          this.grannyActor.getController().onAttackLanded?.(victim.sessionId);
        }
      }
    }

    this.noiseSystem.prune(nowMs);
    this.syncNoiseSchema();
  }

  private stepSurvivor(
    player: PlayerSchema,
    sessionId: string,
    dt: number,
    nowMs: number,
    colliders: readonly BlockoutBoxConfig[],
    spatialHash?: SpatialColliderHash,
  ): void {
    const runtime = this.survivorRuntime.get(sessionId);
    if (!runtime) return;

    if (player.status === 'eliminated' || player.status === 'escaped') {
      player.sprinting = false;
      player.crouching = false;
      player.flashlightOn = false;
      player.holdProgress = 0;
      player.holdLabel = '';
      return;
    }

    // Drain/recharge flashlight battery every tick while alive.
    const nextLight = stepFlashlightState(
      player.flashlightBattery,
      player.flashlightOn,
      dt,
      this.matchSettings.flashlightDrainMultiplier,
    );
    player.flashlightBattery = nextLight.battery;
    player.flashlightOn = nextLight.on;

    if (player.status === 'downed') {
      player.sprinting = false;
      player.crouching = false;
      player.flashlightOn = false;
      player.holdProgress = 0;
      player.holdLabel = '';
      if (nowMs >= player.downedUntil) {
        player.status = 'eliminated';
        if (this.state.matchStartedAtMs > 0) {
          player.timeSurvivedSec = Math.max(0, Math.round((nowMs - this.state.matchStartedAtMs) / 1000));
        }
        player.downedUntil = 0;
        this.emitAudioCue('eliminated', player.x, player.z, player.sessionId, 1.0);
        this.checkMatchEnd();
      }
      return;
    }

    if (player.status === 'caught') {
      player.sprinting = false;
      player.holdProgress = 0;
      player.holdLabel = '';
      if (nowMs >= player.caughtUntil) {
        if (player.lives > 0) {
          const grannyPos = this.grannyActor
            ? { x: this.grannyActor.state.x, z: this.grannyActor.state.z }
            : { x: this.mapConfig.grannySpawn.x, z: this.mapConfig.grannySpawn.z };
          const chosen = pickFarthestSpawnPoint(
            this.mapConfig.spawnPoints,
            grannyPos,
            runtime.spawnIndex,
          );
          runtime.spawnIndex = chosen.index;
          player.status = 'alive';
          player.x = chosen.spawn.x;
          player.y = chosen.spawn.y;
          player.z = chosen.spawn.z;
          player.stamina = SURVIVOR_MAX_STAMINA;
          player.crouching = false;
          player.sprinting = false;
          player.caughtUntil = 0;
          player.rootedUntil = 0;
          runtime.invulnerableUntilMs = nowMs + SURVIVOR_RESPAWN_INVULN_MS;
          runtime.exhaustedCooldownSec = 0;
          this.playerInputs.set(sessionId, { ...ZERO_INPUT });
        } else {
          // Check co-op downed state vs solo instant elimination.
          let totalSurvivors = 0;
          let otherRevivers = 0;
          this.state.players.forEach((p) => {
            if (p.role !== 'survivor') return;
            totalSurvivors += 1;
            if (p.sessionId !== player.sessionId && p.status !== 'eliminated' && p.status !== 'escaped') {
              otherRevivers += 1;
            }
          });
          if (shouldEnterDowned(player.lives, totalSurvivors, otherRevivers)) {
            player.status = 'downed';
            player.caughtUntil = 0;
            player.downedUntil = nowMs + SURVIVOR_COUNTERPLAY.downedDurationMs;
            this.broadcast(ServerMessage.PlayerDowned, {
              victimSessionId: player.sessionId,
              victimName: player.name,
              downedDurationMs: SURVIVOR_COUNTERPLAY.downedDurationMs,
            });
          } else {
            player.status = 'eliminated';
            if (this.state.matchStartedAtMs > 0) {
              player.timeSurvivedSec = Math.max(0, Math.round((nowMs - this.state.matchStartedAtMs) / 1000));
            }
            player.caughtUntil = 0;
            player.flashlightOn = false;
            this.emitAudioCue('eliminated', player.x, player.z, player.sessionId, 1.0);
            this.checkMatchEnd();
          }
        }
      }
      return;
    }

    if (player.hidingSpotId !== '') {
      player.sprinting = false;
      player.crouching = false;
      player.holdProgress = 0;
      player.holdLabel = '';
      player.stamina = Math.min(
        SURVIVOR_MAX_STAMINA,
        player.stamina + STAMINA_REGEN_PER_SEC * dt,
      );
      return;
    }

    // Check active hold interaction (disarm trap or revive teammate).
    if (runtime.holdTargetKind && runtime.holdTargetId) {
      this.stepHoldInteraction(player, runtime, dt, nowMs);
    } else {
      player.holdProgress = 0;
      player.holdLabel = '';
    }

    // Rooted by Bear Trap: cannot move for 3 s.
    const isRooted = nowMs < player.rootedUntil;
    const input = this.playerInputs.get(sessionId) ?? ZERO_INPUT;
    const isMoving = !isRooted && Math.hypot(input.moveForward, input.moveRight) > 0.1;

    if (runtime.exhaustedCooldownSec > 0) {
      runtime.exhaustedCooldownSec = Math.max(0, runtime.exhaustedCooldownSec - dt);
    }

    const wantsSprint = input.sprint && isMoving;
    const canResumeSprint =
      player.sprinting || player.stamina >= STAMINA_MIN_TO_RESUME_SPRINT;
    const isSprinting = wantsSprint && runtime.exhaustedCooldownSec <= 0 && canResumeSprint;
    const isCrouching = !isSprinting && input.crouch;

    player.sprinting = isSprinting;
    player.crouching = isCrouching;

    if (isSprinting) {
      player.stamina = Math.max(0, player.stamina - STAMINA_DRAIN_PER_SEC * dt);
      if (player.stamina <= 0.01) {
        player.sprinting = false;
        runtime.exhaustedCooldownSec = STAMINA_EXHAUST_DELAY_SEC;
      }
    } else if (runtime.exhaustedCooldownSec <= 0) {
      player.stamina = Math.min(
        SURVIVOR_MAX_STAMINA,
        player.stamina + STAMINA_REGEN_PER_SEC * dt,
      );
    }

    if (!isRooted) {
      const speed = isSprinting
        ? SURVIVOR_SPRINT_SPEED
        : isCrouching
          ? SURVIVOR_CROUCH_SPEED
          : SURVIVOR_WALK_SPEED;

      stepEntityMovement(
        player,
        input,
        dt,
        ROLE_RULES.survivor,
        this.mapConfig,
        speed,
        colliders,
        spatialHash,
      );
    }

    // Check armed traps against survivor (ignore if currently disarming that trap? Only if walking over it).
    if (!isRooted) {
      for (const [trapId, trap] of this.traps.entries()) {
        const disarmingThis =
          runtime.holdTargetKind === 'trap' && runtime.holdTargetId === trapId;
        if (disarmingThis) continue;
        if (canTrapTriggerForSurvivor(trap, player.x, player.z)) {
          trap.consumed = true;
          this.traps.delete(trapId);
          this.syncTrapsSchema();
          player.rootedUntil = nowMs + GRANNY_ABILITIES.bearTrap.survivorRootMs;
          player.sprinting = false;
          this.emitNoiseAt(trap.x, trap.z, 'trap_trigger', player.sessionId, nowMs);
          this.emitAudioCue('trap_trigger', trap.x, trap.z, player.sessionId, 1.0);
          this.matchCounters.trapTriggers += 1;
          break;
        }
      }
    }

    if (isMoving) {
      runtime.footstepTimerSec -= dt;
      if (runtime.footstepTimerSec <= 0) {
        const surface = getSurfaceForMap(this.mapConfig.id, player.x, player.z);
        const stance = isSprinting ? 'sprint' : isCrouching ? 'crouch' : 'walk';
        const soundId = `footstep_${surface}_${stance}` as SoundId;
        this.emitAudioCue(
          soundId,
          player.x,
          player.z,
          player.sessionId,
          isCrouching ? 0.14 : isSprinting ? 0.95 : 0.55,
        );

        if (!isCrouching) {
          const source: NoiseSource = isSprinting ? 'sprint' : 'walk';
          this.emitNoiseAt(player.x, player.z, source, player.sessionId, nowMs);
        }

        runtime.footstepTimerSec = isSprinting
          ? FOOTSTEP_INTERVAL_SPRINT_SEC
          : isCrouching
            ? FOOTSTEP_INTERVAL_CROUCH_SEC
            : FOOTSTEP_INTERVAL_WALK_SEC;
      }
    } else {
      runtime.footstepTimerSec = 0.08;
    }

    const exit = this.mapConfig.exitZone;
    const exitDoor = this.state.doors.get(exit.requiredDoorId);
    const reqMet = !exit.requiresStepId || this.completedStepIds.has(exit.requiresStepId);
    if (exitDoor?.state === 'open' && reqMet) {
      const distToExit = Math.hypot(player.x - exit.position.x, player.z - exit.position.z);
      if (distToExit <= exit.radius) {
        player.status = 'escaped';
        player.escapes += 1;
        this.matchCounters.escapes += 1;
        if (this.state.matchStartedAtMs > 0) {
          player.timeSurvivedSec = Math.max(0, Math.round((nowMs - this.state.matchStartedAtMs) / 1000));
        }
        player.sprinting = false;
        player.crouching = false;
        player.flashlightOn = false;
        for (const step of this.mapConfig.objectiveChain) {
          if (step.kind === 'reach_exit') {
            this.markStepComplete(step.id);
          }
        }
        this.emitAudioCue('escape_success', player.x, player.z, player.sessionId, 1.0);
        this.broadcast(ServerMessage.PlayerEscaped, {
          sessionId: player.sessionId,
          playerName: player.name,
        });
        this.checkMatchEnd();
      }
    }
  }

  private stepHoldInteraction(
    player: PlayerSchema,
    runtime: SurvivorRuntime,
    dt: number,
    nowMs: number,
  ): void {
    const clearHold = (): void => {
      runtime.holdTargetKind = null;
      runtime.holdTargetId = '';
      runtime.holdElapsedSec = 0;
      player.holdProgress = 0;
      player.holdLabel = '';
    };

    if (runtime.holdTargetKind === 'trap') {
      const trap = this.traps.get(runtime.holdTargetId);
      if (!trap || trap.consumed) {
        clearHold();
        return;
      }
      if (Math.hypot(player.x - trap.x, player.z - trap.z) > 2.6) {
        clearHold();
        return;
      }
      const next = stepHoldProgress(
        runtime.holdElapsedSec,
        dt,
        GRANNY_ABILITIES.bearTrap.disarmHoldSec,
      );
      runtime.holdElapsedSec = next.progressSec;
      player.holdProgress = next.ratio;
      player.holdLabel = 'Disarming trap...';
      if (next.complete) {
        trap.consumed = true;
        this.traps.delete(trap.id);
        this.syncTrapsSchema();
        this.emitNoiseAt(trap.x, trap.z, 'trap_disarm', player.sessionId, nowMs);
        this.emitAudioCue('trap_disarm', trap.x, trap.z, player.sessionId, 0.8);
        this.matchCounters.trapDisarms += 1;
        clearHold();
      }
      return;
    }

    if (runtime.holdTargetKind === 'revive') {
      const target = this.state.players.get(runtime.holdTargetId);
      if (!target || target.status !== 'downed' || target.sessionId === player.sessionId) {
        clearHold();
        return;
      }
      if (!isWithinReviveRange(player.x, player.z, target.x, target.z)) {
        clearHold();
        return;
      }
      const next = stepHoldProgress(
        runtime.holdElapsedSec,
        dt,
        SURVIVOR_COUNTERPLAY.reviveHoldSec,
      );
      runtime.holdElapsedSec = next.progressSec;
      player.holdProgress = next.ratio;
      player.holdLabel = `Reviving ${target.name}...`;
      if (next.complete) {
        target.status = 'alive';
        target.lives = SURVIVOR_COUNTERPLAY.reviveLivesGranted;
        target.downedUntil = 0;
        target.rootedUntil = 0;
        target.stamina = SURVIVOR_MAX_STAMINA;
        const targetRuntime = this.survivorRuntime.get(target.sessionId);
        if (targetRuntime) {
          targetRuntime.invulnerableUntilMs = nowMs + SURVIVOR_RESPAWN_INVULN_MS;
        }
        this.emitAudioCue('revive_done', target.x, target.z, player.sessionId, 0.9);
        this.broadcast(ServerMessage.PlayerRevived, {
          victimSessionId: target.sessionId,
          victimName: target.name,
          reviverName: player.name,
          livesGranted: SURVIVOR_COUNTERPLAY.reviveLivesGranted,
        });
        clearHold();
      }
    }
  }

  private emitNoiseAt(
    x: number,
    z: number,
    source: NoiseSource,
    emitterId: string,
    nowMs: number,
  ): void {
    const event = this.noiseSystem.emit(
      { x, y: 0, z },
      source,
      emitterId,
      nowMs,
      this.matchSettings.hearingRadius,
    );
    const bundle = this.getColliderBundle();
    this.grannyActor?.notifyNoise(event, this.mapConfig, bundle.colliders, bundle.spatialHash);
  }

  private syncObjectiveProgress(): void {
    const status = computeCurrentObjectiveStatus(
      this.mapConfig,
      this.completedStepIds,
      this.stepProgress,
      this.matchSettings.objectiveItemCount,
    );
    this.state.currentObjectiveLabel = status.label;
    this.state.objectiveCurrentCount = status.current;
    this.state.objectiveRequiredCount = status.required;
  }

  private markStepComplete(stepId: string): void {
    if (this.completedStepIds.has(stepId)) return;
    this.completedStepIds.add(stepId);
    this.state.completedStepIds.push(stepId);
    this.syncObjectiveProgress();
  }

  private collectSurvivorTargets(): GrannyTarget[] {
    const targets: GrannyTarget[] = [];
    this.state.players.forEach((player) => {
      if (player.role !== 'survivor') return;
      const runtime = this.survivorRuntime.get(player.sessionId);
      const status: PlayerLifeState =
        player.status === 'caught'
          ? 'caught'
          : player.status === 'downed'
            ? 'downed'
            : player.status === 'eliminated'
              ? 'eliminated'
              : player.status === 'escaped'
                ? 'escaped'
                : 'alive';

      targets.push({
        sessionId: player.sessionId,
        name: player.name,
        x: player.x,
        y: player.y,
        z: player.z,
        status,
        hidingSpotId: player.hidingSpotId,
        flashlightOn: player.flashlightOn,
        invulnerableUntilMs: runtime?.invulnerableUntilMs ?? 0,
      });
    });
    return targets;
  }

  private handleGrannyHit(
    victimSessionId: string,
    attackerId: string,
    nowMs: number,
    fromHidingSpotId?: string,
  ): void {
    const victim = this.state.players.get(victimSessionId);
    if (!victim || victim.status !== 'alive') return;

    victim.lives = Math.max(0, victim.lives - 1);
    victim.timesCaught += 1;
    this.matchCounters.catches += 1;
    if (fromHidingSpotId) {
      this.matchCounters.hideReveals += 1;
    }
    victim.status = 'caught';
    victim.caughtUntil = nowMs + SURVIVOR_CAUGHT_STUN_MS;
    victim.sprinting = false;
    victim.flashlightOn = false;
    victim.rootedUntil = 0;

    let totalSurvivors = 0;
    let otherRevivers = 0;
    this.state.players.forEach((p) => {
      if (p.role !== 'survivor') return;
      totalSurvivors += 1;
      if (p.sessionId !== victim.sessionId && p.status !== 'eliminated' && p.status !== 'escaped') {
        otherRevivers += 1;
      }
    });
    const willBeDowned = shouldEnterDowned(victim.lives, totalSurvivors, otherRevivers);
    const eliminated = victim.lives === 0 && !willBeDowned;

    this.emitAudioCue('caught_hit', victim.x, victim.z, attackerId, 1.0);
    this.broadcast(ServerMessage.PlayerCaught, {
      victimSessionId: victim.sessionId,
      victimName: victim.name,
      attackerId,
      livesRemaining: victim.lives,
      eliminated,
      downed: willBeDowned,
      stunDurationMs: SURVIVOR_CAUGHT_STUN_MS,
      fromHidingSpotId,
    });
  }

  private updateElapsedSurvivalStats(nowMs: number): void {
    if (this.state.matchStartedAtMs <= 0) return;
    const elapsedSec = Math.max(0, Math.round((nowMs - this.state.matchStartedAtMs) / 1000));
    this.state.players.forEach((p) => {
      if (p.role === 'survivor' && p.status !== 'eliminated' && p.status !== 'escaped') {
        p.timeSurvivedSec = elapsedSec;
      }
    });
  }

  private endMatch(winner: 'survivors' | 'granny', reason: string): void {
    if (this.state.phase !== 'playing') return;
    const nowMs = Date.now();
    this.updateElapsedSurvivalStats(nowMs);
    this.state.phase = 'ended';
    this.state.winner = winner;
    this.state.endReason = reason;

    const durationSec =
      this.state.matchStartedAtMs > 0
        ? Math.max(0, Math.round((nowMs - this.state.matchStartedAtMs) / 1000))
        : 0;
    const players: MatchSummaryPlayerRecord[] = [];
    this.state.players.forEach((p) => {
      players.push({
        name: p.name,
        role: p.role === 'granny' ? 'granny' : 'survivor',
        status: p.status,
        livesRemaining: p.lives,
        timeSurvivedSec: p.timeSurvivedSec,
        itemsFound: p.itemsFound,
        timesCaught: p.timesCaught,
        escapes: p.escapes,
      });
    });
    const summary: MatchSummaryRecord = {
      matchId: `${this.roomId}-${this.state.matchNumber}`,
      endedAt: new Date(nowMs).toISOString(),
      roomCode: this.state.roomCode,
      mapId: this.mapConfig.id,
      grannyMode: this.state.grannyMode === 'player' ? 'player' : 'ai',
      playerCount: this.matchPlayerCountAtStart || players.length,
      settingsPreset: this.matchSettings.preset,
      durationSec,
      winner,
      endReason: reason,
      counts: { ...this.matchCounters },
      players,
      ...(this.state.solo ? { solo: true } : {}),
    };
    if (!isSoloRoomExcludedFromStats(this.state.solo)) {
      matchHistory.record(summary);
    }
    logger.info('match_summary', summary as unknown as Record<string, unknown>);

    this.emitAudioCue(
      winner === 'survivors' ? 'match_survivors_win' : 'match_granny_win',
      0,
      0,
      'match',
      1.0,
    );
    this.syncMetadata();
    this.broadcast(ServerMessage.MatchEnded, { winner, reason });
  }

  private checkMatchEnd(): void {
    if (this.state.phase !== 'playing') return;

    let survivorCount = 0;
    let activeCount = 0;
    let escapedCount = 0;

    this.state.players.forEach((player) => {
      if (player.role !== 'survivor') return;
      survivorCount += 1;
      if (player.status === 'escaped') {
        escapedCount += 1;
      } else if (player.status !== 'eliminated') {
        activeCount += 1;
      }
    });

    if (survivorCount > 0 && activeCount === 0) {
      if (escapedCount > 0) {
        this.endMatch(
          'survivors',
          `${escapedCount} survivor${escapedCount > 1 ? 's' : ''} escaped!`,
        );
      } else {
        this.endMatch('granny', 'All survivors have been eliminated.');
      }
    }
  }

  private syncTrapsSchema(): void {
    this.state.traps.clear();
    for (const trap of this.traps.values()) {
      if (trap.consumed) continue;
      const schema = new BearTrapSchema();
      schema.id = trap.id;
      schema.x = trap.x;
      schema.z = trap.z;
      schema.placedAtMs = trap.placedAtMs;
      schema.ownerCleared = trap.ownerCleared;
      this.state.traps.set(trap.id, schema);
    }
  }

  private syncThrownItemsSchema(): void {
    this.state.thrownItems.clear();
    for (const nm of this.thrownItems) {
      const schema = new ThrownNoiseMakerSchema();
      schema.id = nm.id;
      schema.x = nm.x;
      schema.y = 0.2;
      schema.z = nm.z;
      schema.detonateAtMs = nm.detonateAtMs;
      this.state.thrownItems.push(schema);
    }
  }

  private syncAiGrannySchema(): void {
    if (!this.grannyActor) return;
    this.state.aiGranny.x = this.grannyActor.state.x;
    this.state.aiGranny.y = this.grannyActor.state.y;
    this.state.aiGranny.z = this.grannyActor.state.z;
    this.state.aiGranny.yaw = this.grannyActor.state.yaw;
    this.state.aiGranny.pitch = this.grannyActor.state.pitch;

    const debugInfo = this.grannyActor.getDebugInfo();
    this.state.aiGranny.aiState = debugInfo.aiState;
    const encodedPath = serializeDebugPath(debugInfo.path);
    if (encodedPath !== this.lastDebugPathJson) {
      this.lastDebugPathJson = encodedPath;
      this.state.aiGranny.debugPathJson = encodedPath;
    }
  }

  private syncNoiseSchema(): void {
    const active = this.noiseSystem.getActiveEvents();
    const signature = active.map((e) => e.id).join(',');
    if (signature === this.lastSyncedNoiseIds) return;
    this.lastSyncedNoiseIds = signature;

    this.state.noises.clear();
    for (const event of active) {
      const schema = new NoiseEventSchema();
      schema.id = event.id;
      schema.x = event.position.x;
      schema.y = event.position.y;
      schema.z = event.position.z;
      schema.loudness = event.loudness;
      schema.radius = event.radius;
      schema.source = event.source;
      schema.time = event.time;
      this.state.noises.push(schema);
    }
  }

  private returnToLobby(reason: string): void {
    this.state.phase = 'lobby';
    this.state.winner = '';
    this.state.endReason = '';
    this.state.countdownEndsAtMs = 0;
    this.state.matchStartedAtMs = 0;
    this.state.matchEndsAtMs = 0;
    this.state.mapVotes.clear();
    this.state.currentObjectiveLabel = '';
    this.state.objectiveCurrentCount = 0;
    this.state.objectiveRequiredCount = 1;
    this.completedStepIds.clear();
    this.stepProgress.clear();
    this.stationProgress.clear();
    this.collectedItemIds.clear();
    this.traps.clear();
    this.thrownItems = [];
    this.state.completedStepIds.clear();
    this.state.stepProgress.clear();
    this.state.stationProgress.clear();
    this.state.traps.clear();
    this.state.thrownItems.clear();
    this.grannyActor = null;
    this.playerGrannyController = null;
    this.noiseSystem.clear();
    this.lastSyncedNoiseIds = '';
    this.state.noises.clear();
    this.state.doors.clear();
    this.state.hidingSpots.clear();
    this.state.worldItems.clear();
    this.state.aiGranny.active = false;
    this.state.aiGranny.aiState = 'patrol';
    this.state.aiGranny.debugPathJson = '[]';
    this.lastDebugPathJson = '[]';
    this.state.grannySessionId =
      this.state.grannyMode === 'ai' ? GRANNY_AI_ENTITY_ID : '';

    let index = 0;
    this.state.players.forEach((player) => {
      player.ready = false;
      player.role = 'survivor';
      player.status = 'alive';
      player.lives = this.matchSettings.survivorLives;
      player.stamina = SURVIVOR_MAX_STAMINA;
      player.crouching = false;
      player.sprinting = false;
      player.caughtUntil = 0;
      player.downedUntil = 0;
      player.rootedUntil = 0;
      player.holdProgress = 0;
      player.holdLabel = '';
      player.hidingSpotId = '';
      player.flashlightOn = false;
      player.flashlightBattery = FLASHLIGHT_MAX_BATTERY;
      player.timeSurvivedSec = 0;
      player.itemsFound = 0;
      player.timesCaught = 0;
      player.inventory.clear();
      player.colorHex = this.pickSurvivorColor(index);
      player.lastProcessedSeq = 0;
      this.playerInputs.set(player.sessionId, { ...ZERO_INPUT });
      this.survivorRuntime.set(player.sessionId, this.createSurvivorRuntime(index));
      index += 1;
    });

    this.syncMetadata();
    this.broadcast(ServerMessage.ReturnedToLobby, { reason });
  }

  private assignNextHost(): void {
    const iterator = this.state.players.values();
    const first = iterator.next();
    if (first.done || !first.value) {
      this.state.hostSessionId = '';
      return;
    }

    first.value.isHost = true;
    this.state.hostSessionId = first.value.sessionId;
  }

  private getSurvivorSpawn(index: number) {
    const spawns = this.mapConfig.spawnPoints;
    const spawn = spawns[index % spawns.length];
    return spawn ?? { x: 0, y: 0, z: 0 };
  }

  private pickSurvivorColor(index: number): number {
    return SURVIVOR_SWATCHES[index % SURVIVOR_SWATCHES.length] ?? ROLE_RULES.survivor.capsuleColorHex;
  }

  private sendError(client: Client, code: string, message: string): void {
    client.send(ServerMessage.RoomError, { code, message });
  }

  private syncMetadata(): void {
    const phase =
      this.state.phase === 'countdown'
        ? 'countdown'
        : this.state.phase === 'playing'
          ? 'playing'
          : this.state.phase === 'ended'
            ? 'ended'
            : 'lobby';
    const grannyMode = this.state.grannyMode === 'player' ? 'player' : 'ai';
    const mapId = this.mapConfig.id as MapId;
    const metadata: RoomMetadata = {
      roomCode: this.state.roomCode,
      mapId,
      grannyMode,
      maxPlayers: this.state.maxPlayers,
      playerCount: this.state.players.size,
      phase,
      ...(this.state.solo ? { solo: true } : {}),
    };

    roomCodeStore.update(this.roomId, {
      mapId,
      grannyMode,
      maxPlayers: this.state.maxPlayers,
      playerCount: this.state.players.size,
      phase,
      ...(this.state.solo ? { solo: true } : {}),
    });
    void this.setMetadata(metadata);
  }
}

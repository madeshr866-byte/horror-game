import {
  type AudioCueMessage,
  BackgroundReconnectStateMachine,
  FLASHLIGHT_MAX_BATTERY,
  type InteractionFeedbackMessage,
  type KickedMessage,
  LOBBY_CHAT_MAX_HISTORY,
  type LobbyChatBroadcastMessage,
  MATCH_DIFFICULTY_PRESETS,
  type MapId,
  type MapSelectionMode,
  type MatchDifficultyPreset,
  type MatchEndedMessage,
  type MatchSettings,
  type PlayerCaughtMessage,
  type PlayerDownedMessage,
  type PlayerEscapedMessage,
  type PlayerRevivedMessage,
  type PongMessage,
  RECONNECT_GRACE_SEC,
  ROOM_CODE_LENGTH,
  type RoomErrorMessage,
  SURVIVOR_MAX_STAMINA,
  SURVIVOR_STARTING_LIVES,
  type ScentPulseMessage,
  ServerMessage,
  createDefaultMatchSettings,
  detectDeviceTier,
  getMapConfig,
  getMapSummary,
  isValidMapId,
  isValidMapSelectionMode,
} from '@escape/shared';
import type { Room } from 'colyseus.js';
import { getAssetIdsForMap } from '../assets/assetManifest.js';
import { AudioManager } from '../audio/AudioManager.js';
import type { GameScene, GameTelemetry } from '../game/GameScene.js';
import {
  collectDeviceTierInput,
  isTouchDevice,
  runFrameTimeProbe,
  triggerHaptic,
} from '../mobile/device.js';
import { TouchControls } from '../mobile/TouchControls.js';
import {
  type ClientGameState,
  type ClientMatchSettingsState,
  GameNetworkClient,
} from '../net/colyseusClient.js';
import { latencySimulator } from '../net/latencySimulator.js';
import {
  type GameSettings,
  hasSavedSettings,
  loadSettings,
  saveSettings,
} from '../settings/settingsStore.js';
import { type HudHandle, createHud } from './hud.js';
import { type LoadingOverlayHandle, createLoadingOverlay } from './loadingOverlay.js';
import { renderLobbyMenu } from './lobbyMenu.js';
import { createHowToPlayModal } from './onboarding.js';
import { type ReconnectOverlayHandle, createReconnectOverlay } from './reconnectOverlay.js';
import { renderChatMessageElement, renderRoomLobby } from './roomLobby.js';
import { createSettingsModal } from './settingsModal.js';
import type {
  LobbyMenuDraft,
  MatchSummaryPlayer,
  RoomLobbyView,
  RoomPlayerView,
} from './types.js';

const NAME_STORAGE_KEY = 'granny_escape_player_name';

function isDifficultyPreset(value: string): value is MatchDifficultyPreset {
  return value === 'easy' || value === 'normal' || value === 'hard' || value === 'custom';
}

function readMatchSettings(raw?: ClientMatchSettingsState): MatchSettings {
  if (!raw) return createDefaultMatchSettings();
  return {
    preset: isDifficultyPreset(raw.preset) ? raw.preset : 'normal',
    grannySpeedMultiplier: raw.grannySpeedMultiplier,
    hearingRadius: raw.hearingRadius,
    survivorLives: raw.survivorLives,
    objectiveItemCount: raw.objectiveItemCount,
    abilitiesEnabled: {
      scentPulse: raw.scentPulseEnabled,
      lunge: raw.lungeEnabled,
      bearTrap: raw.bearTrapEnabled,
      doorLock: raw.doorLockEnabled,
    },
    flashlightDrainMultiplier: raw.flashlightDrainMultiplier,
    matchTimerSec: raw.matchTimerSec,
  };
}

const DEFAULT_TELEMETRY: GameTelemetry = {
  role: 'survivor',
  status: 'alive',
  lives: SURVIVOR_STARTING_LIVES,
  stamina: SURVIVOR_MAX_STAMINA,
  flashlightOn: false,
  flashlightBattery: FLASHLIGHT_MAX_BATTERY,
  crouching: false,
  sprinting: false,
  rooted: false,
  downedRemainingSec: 0,
  holdProgress: 0,
  holdLabel: '',
  hidingSpotId: '',
  hidingSpotKind: '',
  interactPrompt: '',
  inventory: [],
  objectiveLabel: '',
  objectiveCurrent: 0,
  objectiveRequired: 1,
  matchTimerRemainingSec: 0,
  grannyAbilities: null,
  spectatingName: '',
  spectatingRole: '',
  fearIntensity: 0,
  debugEnabled: false,
  aiState: 'patrol',
  gridInfo: '-',
  pathNodes: 0,
  activeNoises: 0,
  debugDoors: '',
  debugSpots: '',
  debugItems: '',
  debugFps: 0,
  debugDrawCalls: 0,
  debugTriangles: 0,
  debugRooms: '-',
  debugActiveLights: 0,
  debugTotalLights: 0,
  debugQualityLabel: '-',
  netSnapAgeMs: 0,
  netBufferSize: 0,
  localX: 0,
  localZ: 0,
};

function readInviteRoomCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('room') ?? '';
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return cleaned.length === ROOM_CODE_LENGTH ? cleaned : '';
  } catch {
    return '';
  }
}

export class AppController {
  private readonly root: HTMLElement;
  private readonly network = new GameNetworkClient();
  private readonly audio = new AudioManager();
  private settings: GameSettings = loadSettings();

  private readonly draft: LobbyMenuDraft = {
    playerName: this.loadSavedName(),
    mapId: 'apartment',
    mapSelectionMode: 'fixed',
    grannyMode: 'ai',
    maxPlayers: 4,
    joinCode: readInviteRoomCode(),
  };

  private serverOnline: boolean | null = null;
  private busy = false;
  private createError: string | null = null;
  private joinError: string | null = null;

  private activeMode: 'menu' | 'lobby' | 'game' = 'menu';
  private mountedMapId: MapId | null = null;
  private mountedMatchNumber = -1;
  private lastLobbySignature = '';
  private pointerLocked = false;
  private settingsModalEl: HTMLElement | null = null;
  private guideModalEl: HTMLElement | null = null;
  private loadingOverlay: LoadingOverlayHandle | null = null;
  private reconnectOverlay: ReconnectOverlayHandle | null = null;
  private reconnectCancelRequested = false;
  private reconnectInProgress = false;
  private manualLeave = false;
  private wasKicked = false;
  private pingTimer: number | null = null;
  private countdownTimer: number | null = null;
  private pingSeq = 0;
  private readonly pingSentLog = new Map<number, number>();
  private readonly pingOutcomes: boolean[] = [];
  private netPingMs = 0;
  private netLossPct = 0;
  private assetsPreloading = false;
  private loadedAssetsMapId: MapId | null = null;
  private mountingGameScene = false;
  private readonly lifecycleFsm = new BackgroundReconnectStateMachine(RECONNECT_GRACE_SEC);
  private touchControls: TouchControls | null = null;
  private readonly lobbyChatMessages: LobbyChatBroadcastMessage[] = [];
  private readonly lobbyChatDraft = { value: '' };
  private telemetry: GameTelemetry = { ...DEFAULT_TELEMETRY };
  private gameScene: GameScene | null = null;
  private hud: HudHandle | null = null;
  private toastEl: HTMLElement | null = null;
  private toastTimer: number | null = null;

  private readonly unlockAudioOnGesture = (): void => {
    this.audio.unlock();
    this.applyAudioSettings();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.enterBackground();
    } else {
      this.returnForeground();
    }
  };

  private readonly handlePageHide = (): void => {
    this.enterBackground();
  };

  private readonly handlePageShow = (): void => {
    this.returnForeground();
  };

  private readonly handleNetworkOffline = (): void => {
    if (!this.network.getRoom()) return;
    const res = this.lifecycleFsm.onNetworkOffline(Date.now());
    if (res.state === 'reconnecting') {
      this.showToast('Network lost — waiting to reconnect...', true);
    }
  };

  private readonly handleNetworkOnline = (): void => {
    if (!this.network.getRoom() && !this.network.getReconnectionToken()) return;
    const res = this.lifecycleFsm.onNetworkOnline(Date.now(), this.network.isSocketOpen());
    if (res.message) {
      this.network.clearReconnectionToken();
      this.resetToMenu(res.message);
      return;
    }
    if (res.shouldReconnect) {
      void this.attemptReconnect();
    }
  };

  private readonly handleViewportResize = (): void => {
    const vv = window.visualViewport;
    if (!vv) return;
    document.documentElement.style.setProperty('--app-vh', `${Math.round(vv.height)}px`);
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement &&
      (active.id === 'lobby-chat-input' || active.id === 'pause-report-note-input')
    ) {
      window.setTimeout(() => {
        active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 60);
    }
  };

  constructor(root: HTMLElement) {
    this.root = root;
    // Unlock Web Audio on first click or touch (required for iOS Safari).
    window.addEventListener('touchstart', this.unlockAudioOnGesture, { once: true, passive: true });
    window.addEventListener('pointerdown', this.unlockAudioOnGesture, { once: true });
    window.addEventListener('click', this.unlockAudioOnGesture, { once: true, passive: true });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('pagehide', this.handlePageHide);
    window.addEventListener('pageshow', this.handlePageShow);
    window.addEventListener('offline', this.handleNetworkOffline);
    window.addEventListener('online', this.handleNetworkOnline);
    window.visualViewport?.addEventListener('resize', this.handleViewportResize);
    this.applyAudioSettings();
    this.renderMenu();
    void this.checkServerHealth();
    if (!hasSavedSettings() && this.settings.graphicsQuality !== 'mobile') {
      void runFrameTimeProbe(6).then((avgMs) => {
        if (hasSavedSettings()) return;
        const refined = detectDeviceTier(collectDeviceTierInput(avgMs));
        if (refined !== this.settings.graphicsQuality) {
          this.settings = { ...this.settings, graphicsQuality: refined };
          this.applyAudioSettings();
          this.gameScene?.updateSettings(this.settings);
        }
      });
    }
    if (this.draft.joinCode) {
      window.setTimeout(() => {
        document.getElementById('join-code-input')?.focus();
      }, 60);
    }
  }

  private enterBackground(): void {
    this.audio.suspendForBackground();
    this.gameScene?.setPausedForBackground(true);
    if (!this.network.getRoom()) return;
    const res = this.lifecycleFsm.onBackground(Date.now());
    if (res.notifyBackground === true) {
      this.network.sendBackgroundState(true);
    }
  }

  private returnForeground(): void {
    this.audio.resumeFromBackground();
    const hasSession = Boolean(this.network.getRoom() || this.network.getReconnectionToken());
    if (!hasSession) {
      this.gameScene?.setPausedForBackground(false);
      return;
    }
    const res = this.lifecycleFsm.onForeground(Date.now(), this.network.isSocketOpen());
    if (res.message) {
      this.network.clearReconnectionToken();
      this.resetToMenu(res.message);
      return;
    }
    if (res.notifyBackground === false && this.network.isSocketOpen()) {
      this.network.sendBackgroundState(false);
    }
    if (!res.pauseRender) {
      this.gameScene?.setPausedForBackground(false);
    }
    if (res.shouldReconnect) {
      void this.attemptReconnect();
    }
  }

  private applyAudioSettings(): void {
    this.audio.setMobileMode(this.settings.graphicsQuality === 'mobile');
    this.audio.setVolumes({
      master: this.settings.masterVolume,
      sfx: this.settings.sfxVolume,
      music: this.settings.musicVolume,
      ambience: this.settings.ambienceVolume,
    });
  }

  private togglePauseSettings(): void {
    if (this.guideModalEl) {
      this.closeHowToPlay();
      return;
    }
    if (this.settingsModalEl) {
      this.closeSettings();
    } else {
      this.openSettings();
    }
  }

  private openHowToPlay(): void {
    if (this.guideModalEl) return;
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.guideModalEl = createHowToPlayModal(() => this.closeHowToPlay());
    document.body.appendChild(this.guideModalEl);
  }

  private closeHowToPlay(): void {
    this.guideModalEl?.remove();
    this.guideModalEl = null;
  }

  private openSettings(): void {
    if (this.settingsModalEl) return;
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.audio.unlock();
    const room = this.network.getRoom();
    const inMatch =
      this.activeMode === 'game' &&
      room?.state !== undefined &&
      (room.state.phase === 'playing' || room.state.phase === 'countdown');
    const isHost = room?.state?.hostSessionId === room?.sessionId;
    this.settingsModalEl = createSettingsModal(this.settings, {
      onChange: (next) => {
        this.settings = next;
        saveSettings(next);
        this.applyAudioSettings();
        this.gameScene?.updateSettings(next);
      },
      onClose: () => this.closeSettings(),
      inMatch,
      isHost,
      reportContext:
        inMatch && room?.state
          ? {
              roomCode: room.state.roomCode,
              mapId: room.state.mapId,
              matchNumber: room.state.matchNumber ?? 1,
              pingMs: this.netPingMs,
              lossPct: this.netLossPct,
              snapAgeMs: this.telemetry.netSnapAgeMs,
              bufferSize: this.telemetry.netBufferSize,
            }
          : undefined,
      onReportProblem: (note) => {
        this.network.sendReportProblem({
          note,
          pingMs: this.netPingMs,
          lossPct: this.netLossPct,
          snapAgeMs: this.telemetry.netSnapAgeMs,
          bufferSize: this.telemetry.netBufferSize,
        });
      },
      onOpenHowToPlay: () => this.openHowToPlay(),
      onReturnToLobby: () => this.network.sendReturnToLobby(),
      onLeaveRoom: () => {
        void this.leaveRoom();
      },
    });
    document.body.appendChild(this.settingsModalEl);
    this.gameScene?.updateSettings(this.settings);
  }

  private closeSettings(): void {
    this.settingsModalEl?.remove();
    this.settingsModalEl = null;
    this.gameScene?.updateSettings(this.settings);
  }

  private loadSavedName(): string {
    try {
      const saved = window.localStorage.getItem(NAME_STORAGE_KEY);
      if (saved && saved.trim().length > 0) return saved;
    } catch {
      // Ignore storage access errors.
    }
    return '';
  }

  private saveName(name: string): void {
    try {
      window.localStorage.setItem(NAME_STORAGE_KEY, name);
    } catch {
      // Ignore storage access errors.
    }
  }

  private async checkServerHealth(): Promise<void> {
    try {
      const response = await fetch(`${this.network.serverBaseUrl}/health`);
      this.serverOnline = response.ok;
    } catch {
      this.serverOnline = false;
    }
    if (this.activeMode === 'menu') {
      const indicator = document.getElementById('server-status-indicator');
      if (indicator) {
        indicator.textContent = this.serverOnline
          ? 'Server online · 20 Hz'
          : `Server unreachable (${this.network.serverBaseUrl})`;
      }
    }
  }

  private renderMenu(): void {
    this.teardownGame();
    this.activeMode = 'menu';
    this.lastLobbySignature = '';

    const view = renderLobbyMenu(
      this.draft,
      {
        serverOnline: this.serverOnline,
        serverBaseUrl: this.network.serverBaseUrl,
        busy: this.busy,
        createError: this.createError,
        joinError: this.joinError,
      },
      {
        onCreateRoom: (draft) => {
          this.audio.unlock();
          void this.handleCreateRoom(draft);
        },
        onStartPractice: (draft, preset) => {
          this.audio.unlock();
          void this.handleStartPractice(draft, preset);
        },
        onJoinRoom: (code, playerName) => {
          this.audio.unlock();
          void this.handleJoinRoom(code, playerName);
        },
        onOpenSettings: () => this.openSettings(),
        onOpenHowToPlay: () => this.openHowToPlay(),
      },
    );

    this.root.replaceChildren(view);
  }

  private async handleStartPractice(
    draft: LobbyMenuDraft,
    preset: Exclude<MatchDifficultyPreset, 'custom'>,
  ): Promise<void> {
    this.busy = true;
    this.createError = null;
    this.joinError = null;
    const playerName = draft.playerName.trim() || 'Survivor';
    this.saveName(playerName);
    this.renderMenu();

    try {
      const room = await this.network.createRoom({
        mapId: draft.mapId,
        mapSelectionMode: 'fixed',
        grannyMode: 'ai',
        maxPlayers: 1,
        playerName,
        solo: true,
        matchSettings: MATCH_DIFFICULTY_PRESETS[preset],
      });
      this.lobbyChatMessages.length = 0;
      this.lobbyChatDraft.value = '';
      this.bindRoom(room);
      this.network.sendStartGame();
    } catch (error) {
      this.createError =
        error instanceof Error ? error.message : 'Failed to start practice.';
    } finally {
      this.busy = false;
      if (this.activeMode === 'menu') {
        this.renderMenu();
      }
    }
  }

  private async handleCreateRoom(draft: LobbyMenuDraft): Promise<void> {
    this.busy = true;
    this.createError = null;
    this.joinError = null;
    const playerName = draft.playerName.trim() || 'Host';
    this.saveName(playerName);
    this.renderMenu();

    try {
      const room = await this.network.createRoom({
        mapId: draft.mapId,
        mapSelectionMode: draft.mapSelectionMode,
        grannyMode: draft.grannyMode,
        maxPlayers: draft.maxPlayers,
        playerName,
      });
      this.lobbyChatMessages.length = 0;
      this.lobbyChatDraft.value = '';
      this.bindRoom(room);
    } catch (error) {
      this.createError =
        error instanceof Error ? error.message : 'Failed to create room.';
    } finally {
      this.busy = false;
      if (this.activeMode === 'menu') {
        this.renderMenu();
      }
    }
  }

  private async handleJoinRoom(rawCode: string, rawName: string): Promise<void> {
    const code = rawCode.trim().toUpperCase();
    if (code.length < 4) {
      this.joinError = 'Enter a valid room code.';
      this.renderMenu();
      return;
    }

    this.busy = true;
    this.createError = null;
    this.joinError = null;
    const playerName = rawName.trim() || 'Survivor';
    this.saveName(playerName);
    this.renderMenu();

    try {
      const room = await this.network.joinRoomByCode(code, playerName);
      this.bindRoom(room);
    } catch (error) {
      this.joinError =
        error instanceof Error ? error.message : 'Failed to join room.';
    } finally {
      this.busy = false;
      if (this.activeMode === 'menu') {
        this.renderMenu();
      }
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingSentLog.clear();
    this.pingOutcomes.length = 0;
    this.pingTimer = window.setInterval(() => {
      const nowMs = Date.now();
      // Mark pings older than 1800ms without a Pong as lost for packet loss estimate.
      for (const [seq, sentAt] of this.pingSentLog.entries()) {
        if (nowMs - sentAt > 1800) {
          this.pingSentLog.delete(seq);
          this.recordPingOutcome(false);
        }
      }
      const seq = (this.pingSeq += 1);
      this.pingSentLog.set(seq, nowMs);
      this.network.sendPing(seq, nowMs, this.netPingMs);
    }, 1000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.pingSentLog.clear();
  }

  private recordPingOutcome(ok: boolean): void {
    this.pingOutcomes.push(ok);
    if (this.pingOutcomes.length > 20) {
      this.pingOutcomes.shift();
    }
    const lost = this.pingOutcomes.filter((x) => !x).length;
    this.netLossPct =
      this.pingOutcomes.length > 0
        ? Math.round((lost / this.pingOutcomes.length) * 100)
        : 0;
  }

  private disposeReconnectOverlay(): void {
    this.reconnectOverlay?.dispose();
    this.reconnectOverlay = null;
    this.reconnectInProgress = false;
  }

  private async attemptReconnect(): Promise<void> {
    if (this.reconnectInProgress) return;
    const token = this.network.getReconnectionToken();
    if (!token) {
      this.resetToMenu();
      return;
    }

    this.reconnectInProgress = true;
    this.reconnectCancelRequested = false;
    this.stopPingLoop();
    const deadlineMs = Date.now() + RECONNECT_GRACE_SEC * 1000;
    let attempt = 0;

    this.reconnectOverlay = createReconnectOverlay(() => {
      this.reconnectCancelRequested = true;
      this.network.clearReconnectionToken();
      this.disposeReconnectOverlay();
      this.resetToMenu('Cancelled reconnection.');
    });
    document.body.appendChild(this.reconnectOverlay.element);

    const tickCountdown = window.setInterval(() => {
      const rem = (deadlineMs - Date.now()) / 1000;
      this.reconnectOverlay?.update(rem, Math.max(1, attempt));
    }, 300);

    try {
      while (!this.reconnectCancelRequested && Date.now() < deadlineMs) {
        attempt += 1;
        this.reconnectOverlay?.update((deadlineMs - Date.now()) / 1000, attempt);
        try {
          const restoredRoom = await this.network.reconnect(token);
          if (this.reconnectCancelRequested) {
            void restoredRoom.leave();
            return;
          }
          window.clearInterval(tickCountdown);
          this.lifecycleFsm.onReconnectSuccess();
          this.disposeReconnectOverlay();
          this.showToast('Reconnected! Seat and role restored.', false);
          this.bindRoom(restoredRoom);
          return;
        } catch {
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
        }
      }

      window.clearInterval(tickCountdown);
      if (!this.reconnectCancelRequested) {
        this.network.clearReconnectionToken();
        this.disposeReconnectOverlay();
        this.resetToMenu('Connection lost — reconnection timed out.');
      }
    } finally {
      window.clearInterval(tickCountdown);
    }
  }

  private resetToMenu(toastMessage?: string): void {
    this.stopPingLoop();
    this.disposeReconnectOverlay();
    this.teardownGame();
    this.createError = null;
    this.joinError = null;
    this.activeMode = 'menu';
    this.renderMenu();
    if (toastMessage) {
      this.showToast(toastMessage, true);
    }
  }

  private bindRoom(room: Room<ClientGameState>): void {
    this.manualLeave = false;
    this.wasKicked = false;
    this.activeMode = 'lobby';
    this.lastLobbySignature = '';
    this.startPingLoop();

    room.onStateChange((state) => {
      this.handleStateSnapshot(room, state);
    });

    room.onMessage(ServerMessage.Pong, (payload: PongMessage) => {
      const sentAt = this.pingSentLog.get(payload.seq);
      if (sentAt !== undefined) {
        this.pingSentLog.delete(payload.seq);
      }
      const rtt = Math.max(0, Math.round(Date.now() - payload.clientTimeMs));
      this.netPingMs = rtt;
      this.recordPingOutcome(true);
    });

    room.onMessage(ServerMessage.RoomError, (payload: RoomErrorMessage) => {
      this.showToast(payload.message, true);
    });

    room.onMessage(ServerMessage.Kicked, (payload: KickedMessage) => {
      this.wasKicked = true;
      this.network.clearReconnectionToken();
      this.showToast(payload.reason || 'Disconnected by server.', true);
    });

    room.onMessage(ServerMessage.MatchCountdownStarted, () => {
      this.startCountdownTimer();
    });

    room.onMessage(
      ServerMessage.LobbyChatBroadcast,
      (payload: LobbyChatBroadcastMessage) => {
        this.lobbyChatMessages.push(payload);
        if (this.lobbyChatMessages.length > LOBBY_CHAT_MAX_HISTORY) {
          this.lobbyChatMessages.shift();
        }
        if (this.activeMode === 'lobby') {
          const log = document.getElementById('lobby-chat-log');
          if (log) {
            log.querySelector('.chat-empty')?.remove();
            log.appendChild(renderChatMessageElement(payload));
            log.scrollTop = log.scrollHeight;
          }
        }
      },
    );

    room.onMessage(ServerMessage.GameStarted, () => {
      this.stopCountdownTimer();
    });
    room.onMessage(ServerMessage.DoorUpdated, () => {});

    room.onMessage(ServerMessage.AudioCue, (payload: AudioCueMessage) => {
      if (payload.soundId === 'trap_trigger' && payload.sourceId === room.sessionId) {
        triggerHaptic('trap', this.settings.hapticsEnabled);
      }
      this.gameScene?.playAudioCue(payload);
    });

    room.onMessage(
      ServerMessage.InteractionFeedback,
      (payload: InteractionFeedbackMessage) => {
        this.showToast(payload.message, payload.isError);
      },
    );

    room.onMessage(ServerMessage.PlayerEscaped, (payload: PlayerEscapedMessage) => {
      const msg =
        payload.sessionId === room.sessionId
          ? 'You escaped!'
          : `${payload.playerName} escaped!`;
      this.showToast(msg, false);
    });

    room.onMessage(ServerMessage.PlayerCaught, (payload: PlayerCaughtMessage) => {
      if (payload.victimSessionId === room.sessionId) {
        triggerHaptic('caught', this.settings.hapticsEnabled);
        this.gameScene?.triggerJumpScare(payload.attackerId);
        this.hud?.triggerCaughtFlash(
          payload.livesRemaining,
          payload.eliminated,
          payload.stunDurationMs,
        );
        if (payload.eliminated) {
          this.hud?.triggerEliminationFade();
        }
      } else {
        const prefix = payload.fromHidingSpotId ? 'found hiding and ' : '';
        const msg = payload.eliminated
          ? `${payload.victimName} was ${prefix}eliminated!`
          : payload.downed
            ? `${payload.victimName} is DOWNED — revive them!`
            : `${payload.victimName} was ${prefix}caught (${payload.livesRemaining} lives left).`;
        this.showToast(msg, true);
      }
    });

    room.onMessage(ServerMessage.PlayerDowned, (payload: PlayerDownedMessage) => {
      const msg =
        payload.victimSessionId === room.sessionId
          ? 'You are downed! Wait for a teammate to revive you.'
          : `${payload.victimName} is downed! Hold E near them to revive.`;
      this.showToast(msg, true);
    });

    room.onMessage(ServerMessage.PlayerRevived, (payload: PlayerRevivedMessage) => {
      const msg =
        payload.victimSessionId === room.sessionId
          ? `Revived by ${payload.reviverName}!`
          : `${payload.reviverName} revived ${payload.victimName}!`;
      this.showToast(msg, false);
    });

    room.onMessage(ServerMessage.ScentPulse, (payload: ScentPulseMessage) => {
      this.gameScene?.showScentPulse(payload);
    });

    room.onMessage(ServerMessage.MatchEnded, (payload: MatchEndedMessage) => {
      this.showToast(
        payload.winner === 'survivors'
          ? 'Survivors escaped!'
          : payload.winner === 'granny'
            ? 'Granny wins the match!'
            : payload.reason,
        payload.winner === 'granny',
      );
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
    });

    room.onMessage(
      ServerMessage.ReturnedToLobby,
      (payload: { reason: string }) => {
        if (payload.reason) {
          this.showToast(payload.reason, false);
        }
      },
    );

    room.onLeave((code) => {
      this.stopPingLoop();
      const nonRecoverable =
        this.manualLeave ||
        this.wasKicked ||
        code === 1000 ||
        code === 4002 ||
        code === 4004;
      const transition = this.lifecycleFsm.onSocketDrop(Date.now(), !nonRecoverable);
      if (nonRecoverable) {
        this.network.clearReconnectionToken();
        this.resetToMenu();
        return;
      }
      if (transition.message) {
        this.network.clearReconnectionToken();
        this.resetToMenu(transition.message);
        return;
      }
      if (transition.shouldReconnect) {
        void this.attemptReconnect();
      }
    });

    if (room.state && room.state.players) {
      this.handleStateSnapshot(room, room.state);
    }
  }

  private handleStateSnapshot(
    room: Room<ClientGameState>,
    state: ClientGameState,
  ): void {
    if (
      !state ||
      !state.players ||
      !state.aiGranny ||
      !state.noises ||
      !state.doors ||
      !state.hidingSpots ||
      !state.worldItems ||
      !state.traps ||
      !state.thrownItems ||
      !state.grannyAbilities ||
      !state.matchSettings
    ) {
      return;
    }

    const inMatchFlow =
      state.phase === 'countdown' || state.phase === 'playing' || state.phase === 'ended';

    if (inMatchFlow) {
      const mapId: MapId = isValidMapId(state.mapId) ? state.mapId : 'apartment';
      const needsRemount =
        this.activeMode !== 'game' ||
        this.mountedMapId !== mapId ||
        this.mountedMatchNumber !== (state.matchNumber ?? 1);

      if (needsRemount) {
        if (this.mountingGameScene) return;
        if (this.loadedAssetsMapId !== mapId) {
          if (!this.assetsPreloading) {
            this.assetsPreloading = true;
            this.loadingOverlay = createLoadingOverlay(getMapConfig(mapId).name);
            document.body.appendChild(this.loadingOverlay.element);
            const mapAssetIds = getAssetIdsForMap(mapId);
            void import('../assets/AssetManager.js')
              .then(({ sharedAssetManager }) => {
                if (this.loadedAssetsMapId !== null) {
                  sharedAssetManager.disposeUnused(mapAssetIds);
                }
                return sharedAssetManager.preload((loaded, total, label) => {
                  this.loadingOverlay?.setProgress(loaded, total, label);
                }, mapAssetIds);
              })
              .finally(() => {
                this.loadedAssetsMapId = mapId;
                this.assetsPreloading = false;
                this.loadingOverlay?.hide();
                const latest = this.network.getRoom();
                if (
                  latest?.state &&
                  (latest.state.phase === 'countdown' ||
                    latest.state.phase === 'playing' ||
                    latest.state.phase === 'ended')
                ) {
                  void this.mountGame(latest, latest.state);
                }
                window.setTimeout(() => {
                  this.loadingOverlay?.dispose();
                  this.loadingOverlay = null;
                }, 260);
              });
          }
          return;
        }
        void this.mountGame(room, state);
        return;
      }

      if (state.phase === 'countdown') {
        this.startCountdownTimer();
      } else {
        this.stopCountdownTimer();
      }

      this.gameScene?.ingestServerState(state);
      this.updateHud(room, state);
      return;
    }

    if (this.activeMode === 'game') {
      this.teardownGame();
      this.lastLobbySignature = '';
    }
    this.activeMode = 'lobby';

    const lobbyView = this.buildLobbyView(room, state);
    const sig = JSON.stringify({
      ...lobbyView,
      chatMessages: this.lobbyChatMessages.length,
    });
    if (sig === this.lastLobbySignature) return;
    this.lastLobbySignature = sig;

    const el = renderRoomLobby(
      lobbyView,
      {
        onToggleReady: (nextReady) => this.network.sendReady(nextReady),
        onSelectGranny: (mode, targetSessionId) =>
          this.network.sendGrannySelection(mode, targetSessionId),
        onSetMapSelection: (mode, mapId) =>
          this.network.sendSetMapSelection(mode, mapId),
        onVoteMap: (mapId) => this.network.sendVoteMap(mapId),
        onSendChat: (text) => this.network.sendLobbyChat(text),
        onUpdateMatchSettings: (nextSettings) =>
          this.network.sendMatchSettings(nextSettings),
        onKickPlayer: (targetSessionId) =>
          this.network.sendKickPlayer(targetSessionId),
        onOpenHowToPlay: () => this.openHowToPlay(),
        onOpenSettings: () => this.openSettings(),
        onStartGame: () => {
          this.audio.unlock();
          this.network.sendStartGame();
        },
        onLeaveRoom: () => {
          void this.leaveRoom();
        },
        onCopyCode: (code) => {
          void this.copyRoomCode(code);
        },
        onCopyInviteLink: (code) => {
          void this.copyInviteLink(code);
        },
      },
      this.lobbyChatDraft,
    );
    this.root.replaceChildren(el);
    const chatLog = document.getElementById('lobby-chat-log');
    if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
  }

  private buildLobbyView(
    room: Room<ClientGameState>,
    state: ClientGameState,
  ): RoomLobbyView {
    const players: RoomPlayerView[] = [];
    state.players.forEach((p) => {
      players.push({
        sessionId: p.sessionId,
        name: p.name,
        isHost: p.isHost,
        ready: p.ready,
        role: p.role === 'granny' ? 'granny' : 'survivor',
        colorHex: p.colorHex,
        pingMs: p.pingMs ?? 0,
        reconnecting: Boolean(p.reconnecting),
      });
    });

    players.sort((a, b) => {
      if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const mapVotes: Record<string, MapId> = {};
    state.mapVotes?.forEach((v, sid) => {
      if (isValidMapId(v)) mapVotes[sid] = v;
    });

    const mapId: MapId = isValidMapId(state.mapId) ? state.mapId : 'apartment';
    const resolvedMapId: MapId = isValidMapId(state.resolvedMapId) ? state.resolvedMapId : mapId;
    const mapSelectionMode: MapSelectionMode = isValidMapSelectionMode(state.mapSelectionMode)
      ? state.mapSelectionMode
      : 'fixed';

    return {
      roomCode: state.roomCode,
      mapId,
      resolvedMapId,
      mapSelectionMode,
      mapVotes,
      grannyMode: state.grannyMode === 'player' ? 'player' : 'ai',
      grannySelectionMode:
        state.grannySelectionMode === 'host' ? 'host' : 'random',
      selectedGrannySessionId: state.selectedGrannySessionId,
      maxPlayers: state.maxPlayers,
      localSessionId: room.sessionId,
      isHost: state.hostSessionId === room.sessionId,
      players,
      matchSettings: readMatchSettings(state.matchSettings),
      chatMessages: this.lobbyChatMessages.slice(),
    };
  }

  private async mountGame(room: Room<ClientGameState>, state: ClientGameState): Promise<void> {
    if (this.mountingGameScene) return;
    this.mountingGameScene = true;
    this.teardownGame();
    this.activeMode = 'game';
    this.pointerLocked = false;
    this.telemetry = { ...DEFAULT_TELEMETRY };

    const shell = document.createElement('div');
    shell.className = 'game-shell';
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas';
    canvas.id = 'game-canvas';
    shell.appendChild(canvas);

    const mapId: MapId = isValidMapId(state.mapId) ? state.mapId : 'apartment';
    const mapConfig = getMapConfig(mapId);
    const mapSummary = getMapSummary(mapId);
    const localPlayer = state.players.get(room.sessionId);
    this.mountedMapId = mapId;
    this.mountedMatchNumber = state.matchNumber ?? 1;

    this.hud = createHud(
      {
        roomCode: state.roomCode,
        mapName: mapConfig.name,
        mapTheme: mapSummary.theme,
        mapSizeLabel: mapSummary.sizeLabel,
        role: localPlayer?.role === 'granny' ? 'granny' : 'survivor',
        grannyMode: state.grannyMode === 'player' ? 'player' : 'ai',
        playerCount: state.players.size,
        isHost: state.hostSessionId === room.sessionId,
        pointerLocked: false,
        countdownRemainingSec:
          state.phase === 'countdown' && state.countdownEndsAtMs > 0
            ? Math.max(0, (state.countdownEndsAtMs - Date.now()) / 1000)
            : 0,
        lives: localPlayer?.lives ?? SURVIVOR_STARTING_LIVES,
        stamina: localPlayer?.stamina ?? SURVIVOR_MAX_STAMINA,
        flashlightOn: localPlayer?.flashlightOn ?? false,
        flashlightBattery: localPlayer?.flashlightBattery ?? FLASHLIGHT_MAX_BATTERY,
        fearIntensity: 0,
        status: localPlayer?.status ?? 'alive',
        crouching: localPlayer?.crouching ?? false,
        sprinting: localPlayer?.sprinting ?? false,
        rooted: false,
        downedRemainingSec: 0,
        holdProgress: localPlayer?.holdProgress ?? 0,
        holdLabel: localPlayer?.holdLabel ?? '',
        hidingSpotId: localPlayer?.hidingSpotId ?? '',
        hidingSpotKind: '',
        interactPrompt: '',
        inventory: [],
        objectiveLabel: state.currentObjectiveLabel,
        objectiveCurrent: state.objectiveCurrentCount,
        objectiveRequired: state.objectiveRequiredCount,
        matchTimerRemainingSec:
          state.matchEndsAtMs > 0
            ? Math.max(0, (state.matchEndsAtMs - state.serverTime) / 1000)
            : 0,
        grannyAbilities: null,
        spectatingName: '',
        spectatingRole: '',
        debugEnabled: false,
        debugAiState: state.aiGranny.aiState,
        debugGridInfo: '-',
        debugPathNodes: 0,
        debugActiveNoises: state.noises.length,
        debugDoors: '',
        debugSpots: '',
        debugItems: '',
        debugCoords: '0.0, 0.0',
        debugFps: 0,
        debugDrawCalls: 0,
        debugTriangles: 0,
        debugRooms: '-',
        debugActiveLights: 0,
        debugTotalLights: 0,
        debugQualityLabel: this.settings.graphicsQuality,
        showFpsCounter: this.settings.showFpsCounter,
        solo: Boolean(state.solo),
        netPingMs: this.netPingMs,
        netLossPct: this.netLossPct,
        netSnapAgeMs: 0,
        netBufferSize: 0,
        latencySimEnabled: import.meta.env.DEV ? latencySimulator.getConfig().enabled : false,
        phase: state.phase,
        winner: state.winner,
        endReason: state.endReason,
        matchNumber: state.matchNumber ?? 1,
        matchPlayers: this.buildMatchPlayers(state),
      },
      {
        onRequestLook: () => this.gameScene?.requestPointerLock(),
        onRematch: () => {
          this.audio.unlock();
          this.network.sendRematch();
        },
        onReturnToLobby: () => this.network.sendReturnToLobby(),
        onLeaveRoom: () => {
          void this.leaveRoom();
        },
        onCycleSpectate: (delta) => this.gameScene?.cycleSpectateTarget(delta),
        onToggleDebug: () => this.gameScene?.toggleDebug(),
        onOpenSettings: () => this.togglePauseSettings(),
        onDebugGiveItem: (kind) => this.gameScene?.giveDebugItem(kind),
        onToggleLatencySim: () => {
          if (!import.meta.env.DEV) return;
          const next = latencySimulator.togglePreset150Loss5();
          this.showToast(
            next.enabled
              ? `Latency Simulator ON (${next.delayMs}ms ± ${next.jitterMs}ms, ${Math.round(next.lossRate * 100)}% loss)`
              : 'Latency Simulator OFF',
            false,
          );
          const latestRoom = this.network.getRoom();
          if (latestRoom?.state) {
            this.updateHud(latestRoom, latestRoom.state);
          }
        },
      },
    );

    shell.appendChild(this.hud.element);
    if (isTouchDevice()) {
      this.touchControls = new TouchControls({
        onInteractDown: () => this.gameScene?.triggerTouchInteractDown(),
        onInteractUp: () => this.gameScene?.triggerTouchInteractUp(),
        onFlashlightToggle: () => this.gameScene?.triggerTouchFlashlight(),
        onDropItemNoise: () => this.gameScene?.triggerTouchDrop(),
        onThrowNoiseMaker: () => this.gameScene?.triggerTouchThrow(),
        onAttack: () => this.gameScene?.triggerTouchAttack(),
        onUseAbility: (id) => this.gameScene?.triggerTouchAbility(id),
        onHapticInteract: () => triggerHaptic('interact', this.settings.hapticsEnabled),
      });
      shell.appendChild(this.touchControls.element);
    }
    this.root.replaceChildren(shell);

    try {
      const { GameScene: GameSceneCtor } = await import('../game/GameScene.js');
      if (this.activeMode !== 'game') return;
      this.gameScene = await GameSceneCtor.create(
        canvas,
        state.mapId,
        room.sessionId,
        this.network,
        this.audio,
        this.settings,
        {
          onPointerLockChange: (locked) => {
            this.pointerLocked = locked;
            const latestRoom = this.network.getRoom();
            if (latestRoom?.state) {
              this.updateHud(latestRoom, latestRoom.state);
            }
          },
          onTelemetry: (telemetry) => {
            this.telemetry = telemetry;
            const latestRoom = this.network.getRoom();
            if (latestRoom?.state) {
              this.updateHud(latestRoom, latestRoom.state);
            }
          },
          onTogglePause: () => this.togglePauseSettings(),
          isSettingsOpen: () => this.settingsModalEl !== null || this.guideModalEl !== null,
        },
      );
      if (this.touchControls) {
        this.gameScene.setTouchControls(this.touchControls);
      }

      canvas.addEventListener('click', () => {
        if (this.activeMode === 'game' && !this.settingsModalEl && !this.guideModalEl) {
          this.gameScene?.requestPointerLock();
        }
      });

      const latest = this.network.getRoom();
      if (latest?.state) {
        this.gameScene.ingestServerState(latest.state);
        this.updateHud(latest, latest.state);
        if (latest.state.phase === 'countdown') this.startCountdownTimer();
      }
    } finally {
      this.mountingGameScene = false;
    }
  }

  private buildMatchPlayers(state: ClientGameState): MatchSummaryPlayer[] {
    const out: MatchSummaryPlayer[] = [];
    state.players.forEach((p) => {
      out.push({
        name: p.name,
        role: p.role === 'granny' ? 'granny' : 'survivor',
        lives: p.lives,
        status: p.status,
        timeSurvivedSec: p.timeSurvivedSec ?? 0,
        itemsFound: p.itemsFound ?? 0,
        timesCaught: p.timesCaught ?? 0,
        escapes: p.escapes ?? 0,
      });
    });
    return out;
  }

  private updateHud(room: Room<ClientGameState>, state: ClientGameState): void {
    if (!this.hud || !state || !state.players) return;
    const mapId: MapId = isValidMapId(state.mapId) ? state.mapId : 'apartment';
    const mapConfig = getMapConfig(mapId);
    const mapSummary = getMapSummary(mapId);
    const localPlayer = state.players.get(room.sessionId);
    const countdownRemainingSec =
      state.phase === 'countdown' && state.countdownEndsAtMs > 0
        ? Math.max(0, (state.countdownEndsAtMs - Date.now()) / 1000)
        : 0;

    const hasNoiseMaker = this.telemetry.inventory.some((i) => i.kind === 'noise_maker');
    const localRole = localPlayer?.role === 'granny' ? 'granny' : 'survivor';
    const localStatus = localPlayer?.status ?? this.telemetry.status;

    this.touchControls?.updateView({
      visible:
        state.phase === 'playing' &&
        localStatus === 'alive' &&
        this.settingsModalEl === null &&
        this.guideModalEl === null,
      role: localRole,
      status: localStatus,
      interactPrompt: this.telemetry.interactPrompt,
      flashlightOn: localPlayer?.flashlightOn ?? this.telemetry.flashlightOn,
      hiding: Boolean(localPlayer?.hidingSpotId ?? this.telemetry.hidingSpotId),
      hasNoiseMaker,
      buttonSize: this.settings.touchButtonSize,
      leftHanded: this.settings.touchLeftHanded,
      grannyAbilities: this.telemetry.grannyAbilities,
    });

    this.hud.update({
      roomCode: state.roomCode,
      mapName: mapConfig.name,
      mapTheme: mapSummary.theme,
      mapSizeLabel: mapSummary.sizeLabel,
      role: localRole,
      grannyMode: state.grannyMode === 'player' ? 'player' : 'ai',
      playerCount: state.players.size,
      isHost: state.hostSessionId === room.sessionId,
      pointerLocked: this.pointerLocked,
      countdownRemainingSec,
      lives: localPlayer?.lives ?? this.telemetry.lives,
      stamina: localPlayer?.stamina ?? this.telemetry.stamina,
      flashlightOn: localPlayer?.flashlightOn ?? this.telemetry.flashlightOn,
      flashlightBattery: localPlayer?.flashlightBattery ?? this.telemetry.flashlightBattery,
      fearIntensity: this.telemetry.fearIntensity,
      status: localStatus,
      crouching: localPlayer?.crouching ?? this.telemetry.crouching,
      sprinting: localPlayer?.sprinting ?? this.telemetry.sprinting,
      rooted: this.telemetry.rooted,
      downedRemainingSec: this.telemetry.downedRemainingSec,
      holdProgress: localPlayer?.holdProgress ?? this.telemetry.holdProgress,
      holdLabel: localPlayer?.holdLabel || this.telemetry.holdLabel,
      hidingSpotId: localPlayer?.hidingSpotId ?? this.telemetry.hidingSpotId,
      hidingSpotKind: this.telemetry.hidingSpotKind,
      interactPrompt: this.telemetry.interactPrompt,
      inventory: this.telemetry.inventory,
      objectiveLabel: state.currentObjectiveLabel || this.telemetry.objectiveLabel,
      objectiveCurrent: state.objectiveCurrentCount,
      objectiveRequired: state.objectiveRequiredCount,
      matchTimerRemainingSec: this.telemetry.matchTimerRemainingSec,
      grannyAbilities: this.telemetry.grannyAbilities,
      spectatingName: this.telemetry.spectatingName,
      spectatingRole: this.telemetry.spectatingRole,
      debugEnabled: this.telemetry.debugEnabled,
      debugAiState: this.telemetry.aiState,
      debugGridInfo: this.telemetry.gridInfo,
      debugPathNodes: this.telemetry.pathNodes,
      debugActiveNoises: this.telemetry.activeNoises,
      debugDoors: this.telemetry.debugDoors,
      debugSpots: this.telemetry.debugSpots,
      debugItems: this.telemetry.debugItems,
      debugCoords: `${this.telemetry.localX.toFixed(1)}, ${this.telemetry.localZ.toFixed(1)}`,
      debugFps: this.telemetry.debugFps,
      debugDrawCalls: this.telemetry.debugDrawCalls,
      debugTriangles: this.telemetry.debugTriangles,
      debugRooms: this.telemetry.debugRooms,
      debugActiveLights: this.telemetry.debugActiveLights,
      debugTotalLights: this.telemetry.debugTotalLights,
      debugQualityLabel: this.telemetry.debugQualityLabel,
      showFpsCounter: this.settings.showFpsCounter,
      solo: Boolean(state.solo),
      netPingMs: this.netPingMs,
      netLossPct: this.netLossPct,
      netSnapAgeMs: this.telemetry.netSnapAgeMs,
      netBufferSize: this.telemetry.netBufferSize,
      latencySimEnabled: import.meta.env.DEV ? latencySimulator.getConfig().enabled : false,
      phase: state.phase,
      winner: state.winner,
      endReason: state.endReason,
      matchNumber: state.matchNumber ?? 1,
      matchPlayers: this.buildMatchPlayers(state),
    });
  }

  private stopCountdownTimer(): void {
    if (this.countdownTimer !== null) {
      window.clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private startCountdownTimer(): void {
    this.stopCountdownTimer();
    this.countdownTimer = window.setInterval(() => {
      const latest = this.network.getRoom();
      if (!latest?.state || latest.state.phase !== 'countdown') {
        this.stopCountdownTimer();
        return;
      }
      this.updateHud(latest, latest.state);
    }, 200);
  }

  private teardownGame(): void {
    this.stopCountdownTimer();
    this.closeSettings();
    this.touchControls?.dispose();
    this.touchControls = null;
    this.gameScene?.dispose();
    this.gameScene = null;
    this.hud = null;
    this.mountedMapId = null;
    this.mountedMatchNumber = -1;
    this.pointerLocked = false;
  }

  private async leaveRoom(): Promise<void> {
    this.manualLeave = true;
    this.lobbyChatMessages.length = 0;
    this.lobbyChatDraft.value = '';
    this.stopPingLoop();
    await this.network.leaveRoom();
    this.resetToMenu();
  }

  private async copyRoomCode(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.showToast(`Copied room code ${code}`, false);
    } catch {
      this.showToast(`Room code: ${code}`, false);
    }
  }

  private async copyInviteLink(code: string): Promise<void> {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      this.showToast(`Copied invite link for ${code}`, false);
    } catch {
      this.showToast(url, false);
    }
  }

  private showToast(message: string, isError: boolean): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toastEl?.remove();

    const el = document.createElement('div');
    el.className = isError ? 'toast error' : 'toast';
    el.textContent = message;
    document.body.appendChild(el);
    this.toastEl = el;

    this.toastTimer = window.setTimeout(() => {
      el.remove();
      if (this.toastEl === el) this.toastEl = null;
      this.toastTimer = null;
    }, 3400);
  }
}

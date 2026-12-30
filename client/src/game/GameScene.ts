import {
  ADAPTIVE_RES_PRESETS,
  AdaptiveResolutionController,
  type AudioCueMessage,
  BASE_CAMERA_FOV,
  type BlockoutBoxConfig,
  CHASE_CAMERA_FOV_BOOST,
  CLIENT_INPUT_SEND_RATE_HZ,
  type EntityRole,
  FLASHLIGHT_LOW_FLICKER_THRESHOLD,
  FLASHLIGHT_MAX_BATTERY,
  GRANNY_ABILITIES,
  type GrannyAbilityId,
  GRANNY_PLAYER_AMBIENT_BOOST,
  type HidingSpotKind,
  type ItemKind,
  JUMP_SCARE_DURATION_MS,
  LIGHT_FLICKER_DISTANCE,
  type MapConfig,
  type MapId,
  ROLE_RULES,
  STAMINA_MIN_TO_RESUME_SPRINT,
  SURVIVOR_CROUCH_EYE_HEIGHT,
  SURVIVOR_CROUCH_SPEED,
  SURVIVOR_MAX_STAMINA,
  SURVIVOR_SPRINT_SPEED,
  SURVIVOR_WALK_SPEED,
  type ScentPulseMessage,
  type SpatialColliderHash,
  buildSpatialColliderHash,
  computeDesiredVelocity,
  doorToColliderBox,
  getMapConfig,
  isValidMapId,
  lerp,
  resolveCircleCollisions,
} from '@escape/shared';
import * as THREE from 'three';
import type { AudioManager } from '../audio/AudioManager.js';
import { buildMapSceneAsync } from '../maps/mapRegistry.js';
import type { BuiltMap } from '../maps/types.js';
import type { TouchControls } from '../mobile/TouchControls.js';
import type { ClientGameState, GameNetworkClient } from '../net/colyseusClient.js';
import { SnapshotBuffer } from '../net/snapshotBuffer.js';
import type { GameSettings } from '../settings/settingsStore.js';
import { CharacterEntity } from './CharacterEntity.js';
import { DebugOverlay } from './DebugOverlay.js';
import { InputController } from './InputController.js';
import { type CrosshairTarget, WorldInteractables } from './WorldInteractables.js';

export interface InventoryItemView {
  name: string;
  kind: string;
  colorHex: number;
}

export interface GrannyAbilityHudView {
  scentPulseCooldownMs: number;
  scentPulseEnabled: boolean;
  lungeCooldownMs: number;
  lungeActive: boolean;
  lungeSlowed: boolean;
  lungeEnabled: boolean;
  trapCooldownMs: number;
  trapCharges: number;
  activeTrapCount: number;
  maxTraps: number;
  bearTrapEnabled: boolean;
  doorLockCooldownMs: number;
  doorLockEnabled: boolean;
  stunnedRemainingMs: number;
}

export interface GameTelemetry {
  role: EntityRole;
  status: string;
  lives: number;
  stamina: number;
  flashlightOn: boolean;
  flashlightBattery: number;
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
  fearIntensity: number;
  debugEnabled: boolean;
  aiState: string;
  gridInfo: string;
  pathNodes: number;
  activeNoises: number;
  debugDoors: string;
  debugSpots: string;
  debugItems: string;
  debugFps: number;
  debugDrawCalls: number;
  debugTriangles: number;
  debugRooms: string;
  debugActiveLights: number;
  debugTotalLights: number;
  debugQualityLabel: string;
  netSnapAgeMs: number;
  netBufferSize: number;
  localX: number;
  localZ: number;
}

export interface GameSceneCallbacks {
  onPointerLockChange: (locked: boolean) => void;
  onTelemetry: (telemetry: GameTelemetry) => void;
  onTogglePause?: () => void;
  isSettingsOpen: () => boolean;
}

const INPUT_SEND_INTERVAL_MS = 1000 / CLIENT_INPUT_SEND_RATE_HZ;
const RECONCILE_SNAP_DIST = 2.0;
const RECONCILE_BLEND_ALPHA = 0.24;

export class GameScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly network: GameNetworkClient;
  private readonly audio: AudioManager;
  private readonly localSessionId: string;
  private readonly mapConfig: MapConfig;
  private readonly callbacks: GameSceneCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly flashlight: THREE.SpotLight;
  private readonly flashlightTarget = new THREE.Object3D();
  private readonly grannyPlayerLantern: THREE.PointLight;
  private readonly builtMap: BuiltMap;
  private readonly interactables: WorldInteractables;
  private readonly debugOverlay: DebugOverlay;
  private readonly inputController: InputController;
  private readonly adaptiveRes: AdaptiveResolutionController;
  private touchControls: TouchControls | null = null;
  private pausedForBackground = false;
  private baseFogNear = 4;
  private baseFogFar = 24;
  private baseFogDensity = 0.05;
  private readonly snapshotBuffer = new SnapshotBuffer();
  private readonly remoteEntities = new Map<string, CharacterEntity>();
  private readonly cameraForward = new THREE.Vector3();
  private fpsFrames = 0;
  private fpsAccumSec = 0;
  private currentFps = 0;
  private currentDrawCalls = 0;
  private currentTriangles = 0;
  private currentRoomsLabel = '-';
  private currentActivePointLights = 0;
  private currentTotalPointLights = 0;

  // Scent Pulse through-wall fading rough direction silhouette for Player Granny
  private readonly scentMarkerGeo = new THREE.CapsuleGeometry(0.42, 1.15, 6, 10);
  private readonly scentMarkerMat = new THREE.MeshBasicMaterial({
    color: 0xff5a5a,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
  });
  private readonly scentMarker: THREE.Mesh;
  private scentPulseUntilMs = 0;
  private scentPulseDurationMs: number = GRANNY_ABILITIES.scentPulse.durationMs;

  private settings: GameSettings;
  private latestState: ClientGameState | null = null;
  private localX = 0;
  private localZ = 0;
  private localEyeHeight = ROLE_RULES.survivor.dimensions.eyeHeight;
  private localRole: EntityRole = 'survivor';
  private localStatus = 'alive';
  private localLives = 3;
  private localStamina = SURVIVOR_MAX_STAMINA;
  private localFlashlightOn = false;
  private localFlashlightBattery = FLASHLIGHT_MAX_BATTERY;
  private localCrouching = false;
  private localSprinting = false;
  private localRootedUntil = 0;
  private localDownedUntil = 0;
  private localHoldProgress = 0;
  private localHoldLabel = '';
  private localHidingSpotId = '';
  private isHoldingInteract = false;
  private currentTarget: CrosshairTarget | null = null;
  private hasInitializedLocal = false;

  private fearIntensity = 0;
  private elapsedSec = 0;
  private currentFov = BASE_CAMERA_FOV;
  private jumpScareUntilMs = 0;
  private jumpScareTargetPos = { x: 0, z: 0 };

  private debugGiveIndex = 0;
  private spectateIndex = 0;
  private spectatingName = '';
  private spectatingRole: EntityRole | '' = '';
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private lastInputSendMs = 0;
  private lastTelemetryMs = 0;
  private disposed = false;
  private sortedMapLights: BuiltMap['lights'] = [];
  private lastLightSortX = Number.NaN;
  private lastLightSortZ = Number.NaN;

  private readonly handleResize = (): void => {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  static async create(
    canvas: HTMLCanvasElement,
    mapIdRaw: string,
    localSessionId: string,
    network: GameNetworkClient,
    audio: AudioManager,
    settings: GameSettings,
    callbacks: GameSceneCallbacks,
  ): Promise<GameScene> {
    const mapId: MapId = isValidMapId(mapIdRaw) ? mapIdRaw : 'apartment';
    const scene = new THREE.Scene();
    const builtMap = await buildMapSceneAsync(mapId, scene);
    return new GameScene(
      canvas,
      mapId,
      localSessionId,
      network,
      audio,
      settings,
      callbacks,
      scene,
      builtMap,
    );
  }

  constructor(
    canvas: HTMLCanvasElement,
    mapIdRaw: string,
    localSessionId: string,
    network: GameNetworkClient,
    audio: AudioManager,
    settings: GameSettings,
    callbacks: GameSceneCallbacks,
    prebuiltScene: THREE.Scene,
    prebuiltMap: BuiltMap,
  ) {
    this.canvas = canvas;
    this.localSessionId = localSessionId;
    this.network = network;
    this.audio = audio;
    this.settings = { ...settings };
    this.callbacks = callbacks;

    const mapId: MapId = isValidMapId(mapIdRaw) ? mapIdRaw : 'apartment';
    this.mapConfig = getMapConfig(mapId);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: settings.graphicsQuality !== 'mobile',
      powerPreference: settings.graphicsQuality === 'mobile' ? 'low-power' : 'high-performance',
    });

    const preset = ADAPTIVE_RES_PRESETS[settings.graphicsQuality];
    this.adaptiveRes = new AdaptiveResolutionController({
      ...preset,
      targetFps: settings.fpsCap30 ? 30 : preset.targetFps,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

    this.scene = prebuiltScene;
    if (this.scene.fog instanceof THREE.Fog) {
      this.baseFogNear = this.scene.fog.near;
      this.baseFogFar = this.scene.fog.far;
    } else if (this.scene.fog instanceof THREE.FogExp2) {
      this.baseFogDensity = this.scene.fog.density;
    }
    this.camera = new THREE.PerspectiveCamera(BASE_CAMERA_FOV, 1, 0.08, 120);
    this.camera.rotation.order = 'YXZ';

    // Local survivor SpotLight attached to the FPS camera
    this.flashlight = new THREE.SpotLight(0xfff1cc, 26, 23, Math.PI / 5.5, 0.48, 1.35);
    this.flashlight.position.set(0.12, -0.06, -0.1);
    this.flashlightTarget.position.set(0, -0.06, -7);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;
    this.flashlight.visible = false;

    // Subtle faint dim lantern when local player IS Granny
    this.grannyPlayerLantern = new THREE.PointLight(0xd9734a, 3.6, 8.5);
    this.grannyPlayerLantern.position.set(0, -0.25, -0.35);
    this.grannyPlayerLantern.visible = false;
    this.camera.add(this.grannyPlayerLantern);

    this.scene.add(this.camera);

    this.builtMap = prebuiltMap;
    this.interactables = new WorldInteractables(this.mapConfig);
    this.scene.add(this.interactables.group);
    this.debugOverlay = new DebugOverlay(mapId);
    this.scene.add(this.debugOverlay.group);

    this.scentMarker = new THREE.Mesh(this.scentMarkerGeo, this.scentMarkerMat);
    this.scentMarker.visible = false;
    this.scentMarker.renderOrder = 999;
    this.scene.add(this.scentMarker);

    this.inputController = new InputController(this.canvas, {
      onLockChange: callbacks.onPointerLockChange,
      onAttack: () => {
        if (this.localRole === 'granny' && this.localStatus === 'alive') {
          this.network.sendAttack();
        }
      },
      onInteract: (slam) => {
        if (this.localStatus !== 'alive') return;
        if (this.localHidingSpotId !== '') {
          this.network.sendInteract(this.localHidingSpotId, false);
          return;
        }
        if (this.currentTarget && !this.currentTarget.holdKind) {
          this.network.sendInteract(
            this.currentTarget.id,
            Boolean(slam && this.currentTarget.canSlam),
          );
        }
      },
      onHoldInteractChange: (holding) => {
        if (!holding) {
          if (this.isHoldingInteract) {
            this.isHoldingInteract = false;
            this.network.sendHoldInteract(false);
          }
          return;
        }
        if (
          this.localRole === 'survivor' &&
          this.localStatus === 'alive' &&
          this.currentTarget?.holdKind
        ) {
          this.isHoldingInteract = true;
          this.network.sendHoldInteract(
            true,
            this.currentTarget.holdKind,
            this.currentTarget.id,
          );
        }
      },
      onUseAbility: (abilityId) => {
        if (this.localRole !== 'granny' || this.localStatus !== 'alive') return;
        const targetDoorId =
          abilityId === 'door_lock' && this.currentTarget?.kind === 'door'
            ? this.currentTarget.id
            : undefined;
        this.network.sendUseAbility(abilityId, targetDoorId);
      },
      onThrowNoiseMaker: () => {
        if (
          this.localRole === 'survivor' &&
          this.localStatus === 'alive' &&
          this.localHidingSpotId === ''
        ) {
          const look = this.inputController.update(0.016);
          this.network.sendThrowNoiseMaker(look.yaw, look.pitch);
        }
      },
      onFlashlightToggle: (explicitOn) => {
        if (
          this.localRole === 'survivor' &&
          this.localStatus === 'alive' &&
          this.localHidingSpotId === ''
        ) {
          this.network.sendToggleFlashlight(explicitOn);
        }
      },
      onDropItemNoise: () => {
        if (
          this.localRole === 'survivor' &&
          this.localStatus === 'alive' &&
          this.localHidingSpotId === ''
        ) {
          this.network.sendDropItemNoise();
        }
      },
      onToggleDebug: () => {
        this.toggleDebug();
      },
      onTogglePause: () => {
        this.callbacks.onTogglePause?.();
      },
      onDebugGiveCycle: () => {
        if (import.meta.env.DEV) {
          this.cycleDebugGiveItem();
        }
      },
      onCycleSpectate: (delta) => {
        if (this.localStatus === 'eliminated' || this.localStatus === 'escaped') {
          this.cycleSpectateTarget(delta);
        }
      },
      isSettingsOpen: callbacks.isSettingsOpen,
      isLocalGranny: () => this.localRole === 'granny',
    });
    this.inputController.setSettings(
      this.settings.mouseSensitivity,
      this.settings.flashlightMode,
      this.settings.touchSensitivity,
    );

    this.handleResize();
    this.applyGraphicsQuality();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);

    this.audio.enterMatch(mapId);

    const room = this.network.getRoom();
    if (room?.state) {
      this.ingestServerState(room.state);
    }

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private applyEffectiveRenderScale(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const scale = this.adaptiveRes.getScale();
    const pixelRatio =
      this.settings.graphicsQuality === 'mobile'
        ? Math.max(0.55, Math.min(1.5, dpr * scale))
        : this.settings.graphicsQuality === 'low'
          ? Math.max(0.55, Math.min(1.0, scale))
          : Math.max(0.65, Math.min(1.5, scale));
    this.renderer.setPixelRatio(pixelRatio);
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    this.renderer.setSize(width, height, false);
  }

  private applyGraphicsQuality(): void {
    const q = this.settings.graphicsQuality;
    const isMobile = q === 'mobile';
    this.audio.setMobileMode(isMobile);

    const preset = ADAPTIVE_RES_PRESETS[q];
    this.adaptiveRes.setConfig({
      ...preset,
      targetFps: this.settings.fpsCap30 ? 30 : preset.targetFps,
    });

    if (isMobile || q === 'low') {
      this.renderer.shadowMap.enabled = false;
      this.flashlight.castShadow = false;
    } else if (q === 'medium') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.flashlight.castShadow = false;
    } else {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.flashlight.castShadow = true;
      this.flashlight.shadow.mapSize.set(512, 512);
      this.flashlight.shadow.camera.near = 0.25;
      this.flashlight.shadow.camera.far = 22;
      this.flashlight.shadow.bias = -0.0012;
    }

    this.camera.far = isMobile ? 55 : 120;
    this.camera.updateProjectionMatrix();
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = isMobile ? this.baseFogNear : this.baseFogNear;
      this.scene.fog.far = isMobile ? this.baseFogFar * 0.92 : this.baseFogFar;
    } else if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = isMobile ? this.baseFogDensity * 1.05 : this.baseFogDensity;
    }

    this.applyEffectiveRenderScale();
    this.builtMap.applyQuality?.(q);
    for (const entity of this.remoteEntities.values()) {
      entity.applyQuality(q);
    }
  }

  updateSettings(next: GameSettings): void {
    const gfxChanged =
      next.graphicsQuality !== this.settings.graphicsQuality ||
      next.fpsCap30 !== this.settings.fpsCap30;
    this.settings = { ...next };
    this.inputController.setSettings(
      next.mouseSensitivity,
      next.flashlightMode,
      next.touchSensitivity,
    );
    if (gfxChanged) {
      this.applyGraphicsQuality();
    }
    if (this.callbacks.isSettingsOpen()) {
      this.inputController.clearHeldKeys();
      this.touchControls?.resetTransient();
    }
  }

  setTouchControls(controls: TouchControls | null): void {
    this.touchControls = controls;
  }

  setPausedForBackground(paused: boolean): void {
    if (this.disposed || this.pausedForBackground === paused) return;
    this.pausedForBackground = paused;
    if (paused) {
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.inputController.clearHeldKeys();
      this.touchControls?.resetTransient();
    } else {
      this.lastFrameMs = performance.now();
      this.rafId = window.requestAnimationFrame(this.loop);
    }
  }

  triggerTouchInteractDown(): void {
    if (this.localStatus !== 'alive') return;
    if (this.localHidingSpotId !== '') {
      this.network.sendInteract(this.localHidingSpotId, false);
      return;
    }
    if (this.currentTarget?.holdKind && this.localRole === 'survivor') {
      this.isHoldingInteract = true;
      this.network.sendHoldInteract(true, this.currentTarget.holdKind, this.currentTarget.id);
      return;
    }
    if (this.currentTarget) {
      this.network.sendInteract(this.currentTarget.id, false);
    }
  }

  triggerTouchInteractUp(): void {
    if (this.isHoldingInteract) {
      this.isHoldingInteract = false;
      this.network.sendHoldInteract(false);
    }
  }

  triggerTouchFlashlight(): void {
    if (this.localRole === 'survivor' && this.localStatus === 'alive' && !this.localHidingSpotId) {
      this.network.sendToggleFlashlight();
    }
  }

  triggerTouchDrop(): void {
    if (this.localRole === 'survivor' && this.localStatus === 'alive' && !this.localHidingSpotId) {
      this.network.sendDropItemNoise();
    }
  }

  triggerTouchThrow(): void {
    if (this.localRole === 'survivor' && this.localStatus === 'alive' && !this.localHidingSpotId) {
      const look = this.inputController.update(0.016);
      this.network.sendThrowNoiseMaker(look.yaw, look.pitch);
    }
  }

  triggerTouchAttack(): void {
    if (this.localRole === 'granny' && this.localStatus === 'alive') {
      this.network.sendAttack();
    }
  }

  triggerTouchAbility(abilityId: GrannyAbilityId): void {
    if (this.localRole !== 'granny' || this.localStatus !== 'alive') return;
    const targetDoorId =
      abilityId === 'door_lock' && this.currentTarget?.kind === 'door'
        ? this.currentTarget.id
        : undefined;
    this.network.sendUseAbility(abilityId, targetDoorId);
  }

  requestPointerLock(): void {
    this.inputController.requestPointerLock();
  }

  toggleDebug(): void {
    this.debugOverlay.setVisible(!this.debugOverlay.isVisible());
    this.emitTelemetry();
  }

  giveDebugItem(kind: ItemKind, keyId?: string): void {
    if (!import.meta.env.DEV) return;
    this.network.sendDebugGiveItem(kind, keyId);
  }

  showScentPulse(msg: ScentPulseMessage): void {
    if (!msg.found) {
      this.scentPulseUntilMs = 0;
      this.scentMarker.visible = false;
      return;
    }
    this.scentMarker.position.set(msg.approxX, 1.0, msg.approxZ);
    this.scentMarker.visible = true;
    this.scentPulseDurationMs = Math.max(500, msg.durationMs);
    this.scentPulseUntilMs = performance.now() + this.scentPulseDurationMs;
  }

  triggerJumpScare(attackerId: string): void {
    this.remoteEntities.get(attackerId)?.triggerAttackAnim();
    if (!this.settings.jumpScaresEnabled) return;
    const grannyPos = this.findGrannyPosition(attackerId);
    if (!grannyPos) return;
    this.jumpScareTargetPos = grannyPos;
    this.jumpScareUntilMs = performance.now() + JUMP_SCARE_DURATION_MS;
  }

  playAudioCue(msg: AudioCueMessage): void {
    if (
      msg.soundId === 'caught_hit' ||
      msg.soundId === 'eliminated' ||
      msg.soundId === 'escape_success' ||
      msg.soundId === 'match_survivors_win' ||
      msg.soundId === 'match_granny_win'
    ) {
      this.audio.playGlobal(msg.soundId, msg.volume ?? 1);
      return;
    }

    // Play own flashlight/pickup cues cleanly non-occluded, others positionally with wall muffling.
    if (
      msg.sourceId === this.localSessionId &&
      (msg.soundId === 'flashlight_toggle' ||
        msg.soundId === 'key_pickup' ||
        msg.soundId === 'item_pickup' ||
        msg.soundId === 'hide_enter' ||
        msg.soundId === 'hide_exit')
    ) {
      this.audio.playGlobal(msg.soundId, msg.volume ?? 1);
      return;
    }

    this.audio.playPositional(
      msg.soundId,
      { x: msg.x, z: msg.z },
      msg.y + 1.0,
      { x: this.camera.position.x, z: this.camera.position.z },
      this.getEffectiveColliders(),
      msg.volume ?? 1,
    );
  }

  private findGrannyPosition(preferredId?: string): { x: number; z: number } | null {
    if (!this.latestState) return null;
    if (this.latestState.aiGranny.active) {
      return {
        x: this.latestState.aiGranny.x,
        z: this.latestState.aiGranny.z,
      };
    }
    const id = preferredId || this.latestState.grannySessionId;
    const p = id ? this.latestState.players.get(id) : undefined;
    if (p) return { x: p.x, z: p.z };
    return null;
  }

  private cycleDebugGiveItem(): void {
    const exitDoor = this.mapConfig.doors.find((d) => d.isExit && d.keyId);
    const items: Array<{ kind: ItemKind; keyId?: string }> = [
      { kind: 'fuse' },
      { kind: 'battery' },
      { kind: 'cell' },
      { kind: 'noise_maker' },
      { kind: 'key', keyId: exitDoor?.keyId },
    ];
    const picked = items[this.debugGiveIndex % items.length]!;
    this.debugGiveIndex += 1;
    this.network.sendDebugGiveItem(picked.kind, picked.keyId);
  }

  cycleSpectateTarget(delta: number): void {
    this.spectateIndex += delta;
    this.emitTelemetry();
  }

  ingestServerState(state: ClientGameState): void {
    if (this.disposed || !state || !state.players || !state.aiGranny) return;
    this.latestState = state;

    const nowMs = performance.now();
    const activeIds = new Set<string>();

    state.players.forEach((player) => {
      if (player.sessionId === this.localSessionId) {
        const wasHiding = this.localHidingSpotId !== '';
        this.localRole = player.role === 'granny' ? 'granny' : 'survivor';
        this.localStatus = player.status || 'alive';
        this.localLives = player.lives;
        this.localStamina = player.stamina;
        this.localFlashlightOn = player.flashlightOn;
        this.localFlashlightBattery = player.flashlightBattery;
        this.localCrouching = player.crouching;
        this.localSprinting = player.sprinting;
        this.localRootedUntil = player.rootedUntil || 0;
        this.localDownedUntil = player.downedUntil || 0;
        this.localHoldProgress = player.holdProgress || 0;
        this.localHoldLabel = player.holdLabel || '';
        this.localHidingSpotId = player.hidingSpotId || '';

        if (!this.hasInitializedLocal) {
          this.localX = player.x;
          this.localZ = player.z;
          this.localEyeHeight = ROLE_RULES[this.localRole].dimensions.eyeHeight;
          this.inputController.setOrientation(player.yaw, player.pitch);
          this.hasInitializedLocal = true;
        } else {
          if (!wasHiding && this.localHidingSpotId !== '') {
            this.inputController.setOrientation(player.yaw, 0);
          }
          const drift = Math.hypot(player.x - this.localX, player.z - this.localZ);
          if (
            drift > RECONCILE_SNAP_DIST ||
            this.localStatus !== 'alive' ||
            this.localHidingSpotId !== ''
          ) {
            this.localX = player.x;
            this.localZ = player.z;
          } else if (drift > 0.06) {
            this.localX = lerp(this.localX, player.x, RECONCILE_BLEND_ALPHA);
            this.localZ = lerp(this.localZ, player.z, RECONCILE_BLEND_ALPHA);
          }
        }
        return;
      }

      const role: EntityRole = player.role === 'granny' ? 'granny' : 'survivor';
      activeIds.add(player.sessionId);
      this.snapshotBuffer.push(
        player.sessionId,
        {
          x: player.x,
          y: player.y,
          z: player.z,
          yaw: player.yaw,
          pitch: player.pitch,
        },
        nowMs,
      );

      const entity = this.upsertRemoteEntity(
        player.sessionId,
        player.name,
        role,
        player.colorHex,
      );
      const hidden = (player.hidingSpotId || '') !== '';
      entity.setVisible(
        player.status !== 'eliminated' &&
          player.status !== 'escaped' &&
          !hidden,
      );
      entity.setNameTagVisible(this.localRole === 'survivor' && role === 'survivor');
    });

    if (state.aiGranny.active) {
      const id = state.aiGranny.id;
      activeIds.add(id);
      this.snapshotBuffer.push(
        id,
        {
          x: state.aiGranny.x,
          y: state.aiGranny.y,
          z: state.aiGranny.z,
          yaw: state.aiGranny.yaw,
          pitch: state.aiGranny.pitch,
        },
        nowMs,
      );
      const aiEntity = this.upsertRemoteEntity(
        id,
        state.aiGranny.name,
        'granny',
        state.aiGranny.colorHex,
      );
      aiEntity.setVisible(true);
      aiEntity.setNameTagVisible(false);
    }

    for (const [id, entity] of this.remoteEntities.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entity.group);
        entity.dispose();
        this.remoteEntities.delete(id);
      }
    }
    this.snapshotBuffer.pruneExcept(activeIds);
  }

  private clientColliderKey = '__init__';
  private clientColliders: BlockoutBoxConfig[] = [];
  private clientSpatialHash: SpatialColliderHash | null = null;

  private getEffectiveColliderBundle(): {
    colliders: BlockoutBoxConfig[];
    spatialHash: SpatialColliderHash;
  } {
    if (!this.latestState) {
      if (!this.clientSpatialHash) {
        this.clientColliders = this.mapConfig.boxes as BlockoutBoxConfig[];
        this.clientSpatialHash = buildSpatialColliderHash(this.clientColliders);
      }
      return { colliders: this.clientColliders, spatialHash: this.clientSpatialHash };
    }
    const serverNow = this.latestState.serverTime;
    let key = '';
    for (const door of this.mapConfig.doors) {
      const doorSchema = this.latestState.doors.get(door.id);
      const ds = doorSchema?.state ?? door.initialState;
      const grannyLocked =
        this.localRole !== 'granny' && (doorSchema?.lockedByGrannyUntil ?? 0) > serverNow;
      key += ds === 'open' && !grannyLocked ? 'o' : ds === 'locked' || grannyLocked ? 'l' : 'c';
    }
    if (key === this.clientColliderKey && this.clientSpatialHash) {
      return { colliders: this.clientColliders, spatialHash: this.clientSpatialHash };
    }
    const dynamic: BlockoutBoxConfig[] = [];
    for (const door of this.mapConfig.doors) {
      const doorSchema = this.latestState.doors.get(door.id);
      const ds = doorSchema?.state ?? door.initialState;
      const grannyLocked =
        this.localRole !== 'granny' && (doorSchema?.lockedByGrannyUntil ?? 0) > serverNow;
      if (ds !== 'open' || grannyLocked) {
        dynamic.push(
          doorToColliderBox(door, ds === 'locked' || grannyLocked ? 'locked' : 'closed'),
        );
      }
    }
    this.clientColliderKey = key;
    this.clientColliders =
      dynamic.length > 0
        ? [...this.mapConfig.boxes, ...dynamic]
        : (this.mapConfig.boxes as BlockoutBoxConfig[]);
    this.clientSpatialHash = buildSpatialColliderHash(this.clientColliders);
    return { colliders: this.clientColliders, spatialHash: this.clientSpatialHash };
  }

  private getEffectiveColliders(): BlockoutBoxConfig[] {
    return this.getEffectiveColliderBundle().colliders;
  }

  private upsertRemoteEntity(
    id: string,
    name: string,
    role: EntityRole,
    colorHex: number,
  ): CharacterEntity {
    const existing = this.remoteEntities.get(id);
    if (existing) {
      existing.updateAppearance(name, role, colorHex);
      existing.setNameTagVisible(this.localRole === 'survivor' && role === 'survivor');
      return existing;
    }

    const created = new CharacterEntity(id, name, role, colorHex);
    created.applyQuality(this.settings.graphicsQuality);
    created.setNameTagVisible(this.localRole === 'survivor' && role === 'survivor');
    this.remoteEntities.set(id, created);
    this.scene.add(created.group);
    return created;
  }

  private updateMapLightsAndFlicker(grannyPos: { x: number; z: number } | null): void {
    const brightness = this.settings.brightness;
    const grannyBoost = this.localRole === 'granny' ? GRANNY_PLAYER_AMBIENT_BOOST : 0;
    const maxPointLights =
      this.settings.graphicsQuality === 'mobile' || this.settings.graphicsQuality === 'low'
        ? 4
        : this.settings.graphicsQuality === 'medium'
          ? 6
          : 99;
    const allowPointShadow = this.settings.graphicsQuality === 'high';
    let pointIndex = 0;
    let activeCount = 0;
    let closestPoint: THREE.PointLight | null = null;
    let closestDistSq = Number.POSITIVE_INFINITY;

    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    if (
      this.sortedMapLights.length !== this.builtMap.lights.length ||
      Number.isNaN(this.lastLightSortX) ||
      (camX - this.lastLightSortX) * (camX - this.lastLightSortX) +
        (camZ - this.lastLightSortZ) * (camZ - this.lastLightSortZ) >
        0.25
    ) {
      this.sortedMapLights = this.builtMap.lights.slice();
      this.sortedMapLights.sort((a, b) => {
        const da = (a.position.x - camX) ** 2 + (a.position.z - camZ) ** 2;
        const db = (b.position.x - camX) ** 2 + (b.position.z - camZ) ** 2;
        return da - db;
      });
      this.lastLightSortX = camX;
      this.lastLightSortZ = camZ;
    }

    for (const handle of this.sortedMapLights) {
      if (!handle.isPoint) {
        // Player Granny gets a slight dark-vision ambient boost for fairness.
        handle.light.intensity = (handle.baseIntensity + grannyBoost) * brightness;
        continue;
      }

      const active = pointIndex < maxPointLights;
      pointIndex += 1;
      handle.light.visible = active;
      if (handle.light instanceof THREE.PointLight) {
        handle.light.castShadow = false;
      }
      if (!active) continue;
      activeCount += 1;

      if (allowPointShadow && handle.light instanceof THREE.PointLight) {
        const dx = handle.position.x - this.camera.position.x;
        const dz = handle.position.z - this.camera.position.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < closestDistSq) {
          closestDistSq = distSq;
          closestPoint = handle.light;
        }
      }

      let flicker = 1.0;
      if (handle.ambientFlicker) {
        const baseWave = Math.sin(this.elapsedSec * 9.5 + handle.position.x * 1.7);
        const fastSputter = Math.sin(this.elapsedSec * 37 + handle.position.z * 2.9);
        if (baseWave > 0.72 && fastSputter > 0.35) {
          flicker = 0.28;
        } else {
          flicker = 0.86 + Math.sin(this.elapsedSec * 4.2) * 0.1;
        }
      }
      if (grannyPos) {
        const dist = Math.hypot(
          handle.position.x - grannyPos.x,
          handle.position.z - grannyPos.z,
        );
        if (dist < LIGHT_FLICKER_DISTANCE) {
          const strength = 1 - dist / LIGHT_FLICKER_DISTANCE;
          const wave = Math.sin(this.elapsedSec * 29 + handle.position.x * 3.1);
          const sputter = Math.sin(this.elapsedSec * 67 + handle.position.z * 5.3);
          const dip = wave > 0.65 && sputter > 0.15 ? 0.18 : 0.72 + wave * 0.25;
          flicker = Math.min(flicker, lerp(1.0, dip, strength));
        }
      }

      handle.light.intensity = handle.baseIntensity * brightness * flicker;
    }

    if (closestPoint) {
      closestPoint.castShadow = true;
      if (closestPoint.shadow.mapSize.x !== 256) {
        closestPoint.shadow.mapSize.set(256, 256);
      }
    }

    this.currentActivePointLights = activeCount;
    this.currentTotalPointLights = pointIndex;
    this.builtMap.updateAtmosphere?.(this.elapsedSec);
  }

  private readonly loop = (nowMs: number): void => {
    if (this.disposed || this.pausedForBackground) return;

    const rawDeltaMs = nowMs - this.lastFrameMs;
    if (this.settings.fpsCap30 && rawDeltaMs < 31.5) {
      this.rafId = window.requestAnimationFrame(this.loop);
      return;
    }

    const dt = Math.min(Math.max(0.001, rawDeltaMs / 1000), 0.1);
    this.lastFrameMs = nowMs;
    this.elapsedSec += dt;

    const adaptive = this.adaptiveRes.recordFrame(rawDeltaMs);
    if (adaptive.changed) {
      this.applyEffectiveRenderScale();
    }

    const touchSnap = this.touchControls?.consumeRawSnapshot();
    const lookAndMove = this.inputController.update(dt, touchSnap);
    const rules = ROLE_RULES[this.localRole];
    const matchPlaying = this.latestState?.phase === 'playing';
    const serverNow = this.latestState?.serverTime ?? Date.now();
    const isSpectating =
      this.localStatus === 'eliminated' || this.localStatus === 'escaped';
    const isRooted = this.localRole === 'survivor' && serverNow < this.localRootedUntil;
    const isGrannyStunned =
      this.localRole === 'granny' &&
      serverNow < (this.latestState?.grannyAbilities?.stunnedUntil ?? 0);

    if (
      matchPlaying &&
      this.localStatus === 'alive' &&
      this.localHidingSpotId === '' &&
      !isRooted &&
      !isGrannyStunned
    ) {
      const predictedSpeed = this.computeLocalPredictedSpeed(lookAndMove, serverNow);
      const velocity = computeDesiredVelocity(
        lookAndMove.moveForward,
        lookAndMove.moveRight,
        lookAndMove.yaw,
        predictedSpeed,
      );
      const bundle = this.getEffectiveColliderBundle();
      const nextPos = resolveCircleCollisions(
        {
          x: this.localX + velocity.x * dt,
          z: this.localZ + velocity.z * dt,
        },
        rules.dimensions.radius,
        this.mapConfig.bounds,
        bundle.colliders,
        bundle.spatialHash,
      );
      this.localX = nextPos.x;
      this.localZ = nextPos.z;
    }

    if (matchPlaying && nowMs - this.lastInputSendMs >= INPUT_SEND_INTERVAL_MS) {
      this.lastInputSendMs = nowMs;
      this.network.sendInput(this.inputController.buildInputMessage(lookAndMove));
    }

    if (this.latestState) {
      this.interactables.syncAndAnimate(
        this.latestState,
        dt,
        this.localRole,
        this.localX,
        this.localZ,
      );
    }

    // Fade Scent Pulse through-wall silhouette
    if (this.scentMarker.visible) {
      const remaining = this.scentPulseUntilMs - nowMs;
      if (remaining <= 0) {
        this.scentMarker.visible = false;
      } else {
        const ratio = remaining / this.scentPulseDurationMs;
        this.scentMarkerMat.opacity = Math.min(0.68, ratio * 0.72);
      }
    }

    const debugVisible = this.debugOverlay.isVisible();
    let grannyDebugPose: { x: number; z: number; yaw: number; aiState: string } | null = null;

    for (const [id, entity] of this.remoteEntities.entries()) {
      const pose = this.snapshotBuffer.sample(id, nowMs);
      if (!pose) continue;
      entity.setPose(pose.x, pose.y, pose.z, pose.yaw, dt);

      if (this.latestState?.aiGranny.active && id === this.latestState.aiGranny.id) {
        entity.setDebugAiState(debugVisible ? this.latestState.aiGranny.aiState : null);
        entity.setFlashlight(false, 0, this.settings.graphicsQuality);
        const stunned = serverNow < (this.latestState.grannyAbilities?.stunnedUntil ?? 0);
        entity.updateAnimation(dt, {
          crouching: false,
          sprinting: this.latestState.aiGranny.aiState === 'chase',
          status: 'alive',
          hiding: false,
          stunned,
          aiState: this.latestState.aiGranny.aiState,
        });
        grannyDebugPose = {
          x: pose.x,
          z: pose.z,
          yaw: pose.yaw,
          aiState: this.latestState.aiGranny.aiState,
        };
      } else {
        const player = this.latestState?.players.get(id);
        const isRemoteGranny = player?.role === 'granny';
        entity.updateAnimation(dt, {
          crouching: player?.crouching ?? false,
          sprinting: player?.sprinting ?? false,
          status: player?.status ?? 'alive',
          hiding: Boolean(player?.hidingSpotId),
          stunned:
            isRemoteGranny &&
            serverNow < (this.latestState?.grannyAbilities?.stunnedUntil ?? 0),
        });
        entity.setFlashlight(
          player?.flashlightOn ?? false,
          pose.pitch,
          this.settings.graphicsQuality,
        );
        entity.setDebugAiState(null);
      }
    }

    if (!grannyDebugPose && this.localRole === 'granny') {
      grannyDebugPose = {
        x: this.localX,
        z: this.localZ,
        yaw: lookAndMove.yaw,
        aiState: 'patrol',
      };
    }

    const grannyPos = this.findGrannyPosition();
    this.updateMapLightsAndFlicker(grannyPos);

    // Local flashlight & Granny lantern
    const showLocalLight =
      this.localRole === 'survivor' &&
      this.localFlashlightOn &&
      this.localStatus === 'alive' &&
      this.localHidingSpotId === '';
    this.flashlight.visible = showLocalLight;
    if (showLocalLight) {
      let beamIntensity = 26 * Math.max(0.75, this.settings.brightness);
      if (this.localFlashlightBattery <= FLASHLIGHT_LOW_FLICKER_THRESHOLD) {
        const lowFlicker = Math.sin(this.elapsedSec * 42) > 0.35 ? 0.35 : 1.0;
        beamIntensity *= lowFlicker;
      }
      this.flashlight.intensity = beamIntensity;
    }
    this.grannyPlayerLantern.visible = this.localRole === 'granny' && !isSpectating;

    if (this.latestState) {
      this.debugOverlay.updateFromState(this.latestState, grannyDebugPose);
    }

    // Dynamic audio: heartbeat + music crossfade
    const aiStateRaw = this.latestState?.aiGranny.active
      ? this.latestState.aiGranny.aiState
      : 'player';
    const aiState =
      aiStateRaw === 'chase' ||
      aiStateRaw === 'investigate' ||
      aiStateRaw === 'search' ||
      aiStateRaw === 'patrol'
        ? aiStateRaw
        : 'player';
    const grannyDist = grannyPos
      ? Math.hypot(grannyPos.x - this.localX, grannyPos.z - this.localZ)
      : 999;

    this.fearIntensity = this.audio.updateFearAudio(
      nowMs,
      grannyDist,
      aiState,
      this.localRole === 'survivor' && this.localStatus === 'alive' && matchPlaying,
      matchPlaying,
    );

    // Camera positioning, jump-scare snap, sprint shake, and chase FOV kick
    const inJumpScare = nowMs < this.jumpScareUntilMs;
    if (isSpectating) {
      this.currentTarget = null;
      this.updateSpectatorCamera(lookAndMove.yaw, nowMs);
    } else {
      this.spectatingName = '';
      const hidingSpot = this.localHidingSpotId
        ? this.mapConfig.hidingSpots.find((s) => s.id === this.localHidingSpotId)
        : undefined;
      const targetEye =
        this.localStatus === 'downed'
          ? 0.45
          : hidingSpot
            ? hidingSpot.kind === 'under_bed'
              ? 0.52
              : 1.38
            : this.localRole === 'survivor' && lookAndMove.crouch && !lookAndMove.sprint
              ? SURVIVOR_CROUCH_EYE_HEIGHT
              : rules.dimensions.eyeHeight;

      this.localEyeHeight = lerp(this.localEyeHeight, targetEye, Math.min(1, dt * 12));

      let shakeX = 0;
      let shakeY = 0;
      if (inJumpScare) {
        shakeX = (Math.random() - 0.5) * 0.14;
        shakeY = (Math.random() - 0.5) * 0.14;
      } else if (this.localSprinting && this.localStatus === 'alive' && !this.localHidingSpotId) {
        shakeX = Math.sin(this.elapsedSec * 15) * 0.025;
        shakeY = Math.abs(Math.cos(this.elapsedSec * 15)) * 0.04;
      }

      this.camera.position.set(
        this.localX + shakeX,
        this.localEyeHeight + shakeY,
        this.localZ,
      );

      if (inJumpScare) {
        const snapYaw = Math.atan2(
          -(this.jumpScareTargetPos.x - this.localX),
          -(this.jumpScareTargetPos.z - this.localZ),
        );
        this.camera.rotation.y = snapYaw + (Math.random() - 0.5) * 0.06;
        this.camera.rotation.x = 0.06 + (Math.random() - 0.5) * 0.05;
      } else {
        this.camera.rotation.y = lookAndMove.yaw;
        this.camera.rotation.x = lookAndMove.pitch;
      }

      const targetFov = inJumpScare
        ? 56
        : aiState === 'chase' && this.localRole === 'survivor' && grannyDist < 16
          ? BASE_CAMERA_FOV + CHASE_CAMERA_FOV_BOOST
          : this.localSprinting
            ? BASE_CAMERA_FOV + 4
            : BASE_CAMERA_FOV;
      this.currentFov = lerp(this.currentFov, targetFov, Math.min(1, dt * 7));
      if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }

      if (matchPlaying && this.localStatus === 'alive' && this.latestState) {
        this.camera.getWorldDirection(this.cameraForward);
        this.currentTarget = this.interactables.findCrosshairTarget(
          this.camera.position,
          this.cameraForward,
          this.latestState,
          this.localRole,
          this.localHidingSpotId,
          this.localSessionId,
        );
      } else {
        this.currentTarget = null;
      }
    }

    // Room-based visibility culling before render
    if (this.builtMap.updateVisibility) {
      const rStats = this.builtMap.updateVisibility(this.camera.position.x, this.camera.position.z);
      this.currentRoomsLabel = `${rStats.activeRoomId} (${rStats.visibleRooms}/${rStats.totalRooms})`;
      this.audio.setActiveRoom(rStats.activeRoomId);
    } else {
      this.currentRoomsLabel = 'all';
    }

    // Sync Web Audio listener with camera
    this.camera.getWorldDirection(this.cameraForward);
    this.audio.updateListener(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      this.cameraForward.x,
      this.cameraForward.y,
      this.cameraForward.z,
    );

    this.renderer.render(this.scene, this.camera);

    this.fpsFrames += 1;
    this.fpsAccumSec += dt;
    if (this.fpsAccumSec >= 0.45) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccumSec);
      this.fpsFrames = 0;
      this.fpsAccumSec = 0;
    }
    this.currentDrawCalls = this.renderer.info.render.calls;
    this.currentTriangles = this.renderer.info.render.triangles;

    if (nowMs - this.lastTelemetryMs >= 100) {
      this.lastTelemetryMs = nowMs;
      this.emitTelemetry();
    }

    this.rafId = window.requestAnimationFrame(this.loop);
  };

  private computeLocalPredictedSpeed(
    lookAndMove: {
      moveForward: number;
      moveRight: number;
      sprint: boolean;
      crouch: boolean;
    },
    serverNow: number,
  ): number {
    if (this.localRole === 'granny') {
      const mult = this.latestState?.matchSettings?.grannySpeedMultiplier ?? 1.0;
      const ab = this.latestState?.grannyAbilities;
      const lungeMult =
        ab && serverNow < ab.lungeBoostUntil
          ? GRANNY_ABILITIES.lunge.speedBoostMultiplier
          : ab && serverNow < ab.lungeSlowUntil
            ? GRANNY_ABILITIES.lunge.slowMultiplier
            : 1.0;
      return ROLE_RULES.granny.moveSpeed * mult * lungeMult;
    }

    const isMoving = Math.hypot(lookAndMove.moveForward, lookAndMove.moveRight) > 0.1;
    const canSprint =
      isMoving &&
      lookAndMove.sprint &&
      (this.localSprinting || this.localStamina >= STAMINA_MIN_TO_RESUME_SPRINT);

    if (canSprint) return SURVIVOR_SPRINT_SPEED;
    if (lookAndMove.crouch) return SURVIVOR_CROUCH_SPEED;
    return SURVIVOR_WALK_SPEED;
  }

  private updateSpectatorCamera(yaw: number, nowMs: number): void {
    const survivors: Array<{ id: string; name: string; role: EntityRole }> = [];
    const grannies: Array<{ id: string; name: string; role: EntityRole }> = [];
    this.latestState?.players.forEach((p) => {
      if (
        p.sessionId !== this.localSessionId &&
        p.status !== 'eliminated' &&
        p.status !== 'escaped'
      ) {
        if (p.role === 'granny') {
          grannies.push({ id: p.sessionId, name: p.name, role: 'granny' });
        } else {
          survivors.push({ id: p.sessionId, name: p.name, role: 'survivor' });
        }
      }
    });
    if (this.latestState?.aiGranny.active) {
      grannies.push({
        id: this.latestState.aiGranny.id,
        name: this.latestState.aiGranny.name,
        role: 'granny',
      });
    }
    const candidates = [...survivors, ...grannies];

    if (candidates.length === 0) {
      this.spectatingName = '';
      this.spectatingRole = '';
      return;
    }

    const safeIndex =
      ((this.spectateIndex % candidates.length) + candidates.length) % candidates.length;
    const chosen = candidates[safeIndex]!;
    this.spectatingName = chosen.name;
    this.spectatingRole = chosen.role;

    const pose = this.snapshotBuffer.sample(chosen.id, nowMs);
    if (!pose) return;

    const orbitDist = 3.8;
    const camX = pose.x + Math.sin(yaw) * orbitDist;
    const camZ = pose.z + Math.cos(yaw) * orbitDist;
    const clamped = resolveCircleCollisions(
      { x: camX, z: camZ },
      0.3,
      this.mapConfig.bounds,
      this.getEffectiveColliders(),
    );
    this.camera.position.set(clamped.x, 2.5, clamped.z);
    this.camera.lookAt(pose.x, 1.25, pose.z);
  }

  private emitTelemetry(): void {
    const debugStats = this.debugOverlay.getStats();
    const localPlayer = this.latestState?.players.get(this.localSessionId);
    const serverNow = this.latestState?.serverTime ?? Date.now();
    const inventory: InventoryItemView[] = [];
    localPlayer?.inventory.forEach((item) => {
      inventory.push({
        name: item.name,
        kind: item.kind,
        colorHex: item.colorHex,
      });
    });

    const hidingSpot = this.localHidingSpotId
      ? this.mapConfig.hidingSpots.find((s) => s.id === this.localHidingSpotId)
      : undefined;

    let grannyAbilities: GrannyAbilityHudView | null = null;
    if (this.localRole === 'granny' && this.latestState?.grannyAbilities) {
      const ab = this.latestState.grannyAbilities;
      const ms = this.latestState.matchSettings;
      grannyAbilities = {
        scentPulseCooldownMs: Math.max(0, ab.scentPulseReadyAt - serverNow),
        scentPulseEnabled: ms?.scentPulseEnabled ?? true,
        lungeCooldownMs: Math.max(0, ab.lungeReadyAt - serverNow),
        lungeActive: serverNow < ab.lungeBoostUntil,
        lungeSlowed: serverNow >= ab.lungeBoostUntil && serverNow < ab.lungeSlowUntil,
        lungeEnabled: ms?.lungeEnabled ?? true,
        trapCooldownMs: ab.trapCharges > 0 ? 0 : Math.max(0, ab.trapNextChargeAt - serverNow),
        trapCharges: ab.trapCharges,
        activeTrapCount: ab.activeTrapCount,
        maxTraps: GRANNY_ABILITIES.bearTrap.maxActive,
        bearTrapEnabled: ms?.bearTrapEnabled ?? true,
        doorLockCooldownMs: Math.max(0, ab.doorLockReadyAt - serverNow),
        doorLockEnabled: ms?.doorLockEnabled ?? true,
        stunnedRemainingMs: Math.max(0, ab.stunnedUntil - serverNow),
      };
    }

    let debugDoors = '';
    let debugSpots = '';
    let debugItems = '';
    if (this.debugOverlay.isVisible() && this.latestState) {
      debugDoors = this.mapConfig.doors
        .map((d) => `${d.id}=${this.latestState?.doors.get(d.id)?.state ?? d.initialState}`)
        .join(', ');
      debugSpots = this.mapConfig.hidingSpots
        .map((s) => {
          const occ = this.latestState?.hidingSpots.get(s.id)?.occupantSessionId ?? '';
          return `${s.id}=${occ ? 'OCC' : 'empty'}`;
        })
        .join(', ');
      const itemPairs: string[] = [];
      this.latestState.worldItems.forEach((it) => {
        itemPairs.push(`${it.slotId}:${it.name}`);
      });
      debugItems = itemPairs.length > 0 ? itemPairs.join(', ') : 'none on map';
    }

    const matchTimerRemainingSec =
      this.latestState && this.latestState.matchEndsAtMs > 0
        ? Math.max(0, Math.ceil((this.latestState.matchEndsAtMs - serverNow) / 1000))
        : 0;

    this.callbacks.onTelemetry({
      role: this.localRole,
      status: this.localStatus,
      lives: this.localLives,
      stamina: this.localStamina,
      flashlightOn: this.localFlashlightOn,
      flashlightBattery: this.localFlashlightBattery,
      crouching: this.localCrouching,
      sprinting: this.localSprinting,
      rooted: this.localRole === 'survivor' && serverNow < this.localRootedUntil,
      downedRemainingSec:
        this.localStatus === 'downed' && this.localDownedUntil > serverNow
          ? Math.max(0, Math.ceil((this.localDownedUntil - serverNow) / 1000))
          : 0,
      holdProgress: this.localHoldProgress,
      holdLabel: this.localHoldLabel,
      hidingSpotId: this.localHidingSpotId,
      hidingSpotKind: hidingSpot?.kind ?? '',
      interactPrompt: this.currentTarget?.prompt ?? '',
      inventory,
      objectiveLabel: this.latestState?.currentObjectiveLabel ?? '',
      objectiveCurrent: this.latestState?.objectiveCurrentCount ?? 0,
      objectiveRequired: this.latestState?.objectiveRequiredCount ?? 1,
      matchTimerRemainingSec,
      grannyAbilities,
      spectatingName: this.spectatingName,
      spectatingRole: this.spectatingRole,
      fearIntensity: this.fearIntensity,
      debugEnabled: this.debugOverlay.isVisible(),
      aiState: this.latestState?.aiGranny.active
        ? this.latestState.aiGranny.aiState
        : 'player',
      gridInfo: `${debugStats.gridCols}x${debugStats.gridRows} (${debugStats.blockedCells} blocked)`,
      pathNodes: debugStats.pathNodes,
      activeNoises: debugStats.activeNoises,
      debugDoors,
      debugSpots,
      debugItems,
      debugFps: this.currentFps,
      debugDrawCalls: this.currentDrawCalls,
      debugTriangles: this.currentTriangles,
      debugRooms: this.currentRoomsLabel,
      debugActiveLights: this.currentActivePointLights,
      debugTotalLights: this.currentTotalPointLights,
      debugQualityLabel: `${this.settings.graphicsQuality} (${this.adaptiveRes.getScale().toFixed(2)}×${this.settings.fpsCap30 ? ' · 30cap' : ''})`,
      ...(() => {
        const net = this.snapshotBuffer.getStats(performance.now());
        return {
          netSnapAgeMs: net.snapshotAgeMs,
          netBufferSize: net.bufferSize,
        };
      })(),
      localX: this.localX,
      localZ: this.localZ,
    });
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.audio.leaveMatch();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.inputController.dispose();

    for (const entity of this.remoteEntities.values()) {
      this.scene.remove(entity.group);
      entity.dispose();
    }
    this.remoteEntities.clear();
    this.snapshotBuffer.clear();

    this.scene.remove(this.interactables.group);
    this.interactables.dispose();
    this.scene.remove(this.debugOverlay.group);
    this.debugOverlay.dispose();
    this.scene.remove(this.scentMarker);
    this.scentMarkerGeo.dispose();
    this.scentMarkerMat.dispose();
    this.scene.remove(this.builtMap.group);
    this.builtMap.dispose();
    this.renderer.renderLists?.dispose();
    this.renderer.dispose();
  }
}

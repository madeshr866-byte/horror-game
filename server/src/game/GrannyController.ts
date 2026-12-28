import {
  type BlockoutBoxConfig,
  type ControlInput,
  type DoorRuntimeEntry,
  type GrannyAbilityId,
  type GrannyAbilityState,
  type GrannyAiState,
  type HidingSpotConfig,
  type MapConfig,
  type MatchSettings,
  type NoiseEvent,
  type PlayerLifeState,
  type ScentPulseMessage,
  type SpatialColliderHash,
  type TrapRecord,
  type Vec2,
  type Vec3,
} from '@escape/shared';

export interface GrannyTarget {
  sessionId: string;
  name: string;
  x: number;
  y: number;
  z: number;
  status: PlayerLifeState;
  hidingSpotId: string;
  flashlightOn: boolean;
  invulnerableUntilMs: number;
}

export interface GrannyAbilityRequest {
  abilityId: GrannyAbilityId;
  targetDoorId?: string;
}

export interface GrannyControllerContext {
  position: Vec3;
  yaw: number;
  dt: number;
  nowMs: number;
  map: MapConfig;
  targets: readonly GrannyTarget[];
  doors: readonly DoorRuntimeEntry[];
  colliders: readonly BlockoutBoxConfig[];
  spatialHash?: SpatialColliderHash;
  activeTraps?: readonly TrapRecord[];
  abilityState?: GrannyAbilityState;
  matchSettings?: MatchSettings;
}

export interface GrannyDebugInfo {
  aiState: GrannyAiState;
  path: readonly Vec2[];
}

export interface GrannyController {
  readonly kind: 'ai' | 'player';
  getInput(context: GrannyControllerContext): ControlInput;
  onNoiseHeard?(
    event: NoiseEvent,
    grannyPos: Vec3,
    map: MapConfig,
    colliders: readonly BlockoutBoxConfig[],
    hearingRadius?: number,
    spatialHash?: SpatialColliderHash,
  ): void;
  onSurvivorHid?(spot: HidingSpotConfig, sawPlayerEnter: boolean): void;
  onAttackLanded?(victimSessionId: string): void;
  onScentPulseResult?(result: ScentPulseMessage): void;
  consumeOpenDoorRequest?(): string | null;
  consumeAbilityRequests?(): ReadonlyArray<GrannyAbilityRequest>;
  consumeAudioCues?(): ReadonlyArray<'granny_mutter' | 'granny_hum' | 'granny_screech'>;
  getDebugInfo?(): GrannyDebugInfo;
  reset(): void;
}

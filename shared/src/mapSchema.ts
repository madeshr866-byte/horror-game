import type { ItemDefinition, ItemSlotConfig } from './items.js';
import type {
  DoorState,
  HidingSpotKind,
  ItemKind,
  MapDifficultyTag,
  MapId,
  Vec3,
} from './types.js';

export type MapTheme = 'urban' | 'suburban' | 'wilderness' | 'commercial';

export type MapBlockoutTag =
  | 'floor'
  | 'ceiling'
  | 'wall'
  | 'obstacle'
  | 'pillar'
  | 'prop'
  | 'foliage';

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface BlockoutPlaneConfig {
  id: string;
  position: Vec3;
  sizeX: number;
  sizeZ: number;
  colorHex: number;
  rotationX?: number;
  tag: MapBlockoutTag;
  roughness?: number;
}

export interface BlockoutBoxConfig {
  id: string;
  position: Vec3;
  size: Vec3;
  colorHex: number;
  collidable: boolean;
  /** Whether this collider attenuates sound/hearing raycasts (defaults to true when omitted). */
  blocksSound?: boolean;
  /** Weight of sound attenuation when blocksSound is not false (1.0 = full wall, 0.3 = cubicle partition, 0.85 = glass). */
  soundAttenuation?: number;
  /** Whether this collider blocks line-of-sight raycasts (defaults to collidable when omitted). */
  blocksSight?: boolean;
  tag: MapBlockoutTag;
  roughness?: number;
}

export interface ObjectiveStationConfig {
  id: string;
  label: string;
  position: Vec3;
  size: Vec3;
  colorHex: number;
  kind: 'fuse_box' | 'generator' | 'keypad' | 'escape_exit';
  requiredItemKind?: ItemKind;
  requiredKeyId?: string;
  requiredCount?: number;
  requiresStepId?: string;
  /** Optional door ID opened/unlocked automatically when station completes. */
  unlocksDoorId?: string;
}

export type ObjectiveStepKind =
  | 'collect_item'
  | 'use_item_at_station'
  | 'unlock_door'
  | 'reach_exit';

export interface ObjectiveStepConfig {
  id: string;
  label: string;
  kind: ObjectiveStepKind;
  targetId: string;
  targetIds?: readonly string[];
  requiredCount?: number;
  itemKind?: ItemKind;
  keyId?: string;
  requiresStepId?: string;
}

export interface DoorConfig {
  id: string;
  label: string;
  position: Vec3;
  size: Vec3;
  /** 0 = panel runs along X axis (blocks Z); Math.PI/2 = runs along Z axis (blocks X). */
  rotationY: number;
  initialState: DoorState;
  keyId?: string;
  requiresStepId?: string;
  isExit?: boolean;
  isGate?: boolean;
  colorHex?: number;
}

export interface HidingSpotConfig {
  id: string;
  label: string;
  kind: HidingSpotKind;
  entryPosition: Vec3;
  hiddenPosition: Vec3;
  facingYaw: number;
  size: Vec3;
  colorHex?: number;
}

export interface ExitZoneConfig {
  id: string;
  label: string;
  position: Vec3;
  radius: number;
  requiredDoorId: string;
  requiresStepId?: string;
}

export interface LightingConfig {
  backgroundHex: number;
  ambientHex: number;
  ambientIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  dirHex: number;
  dirIntensity: number;
  dirPosition: Vec3;
  accentLights: ReadonlyArray<{
    id: string;
    colorHex: number;
    intensity: number;
    distance: number;
    position: Vec3;
  }>;
}

export interface FogConfig {
  type: 'linear' | 'exponential';
  colorHex: number;
  near?: number;
  far?: number;
  density?: number;
}

export interface MapConfig {
  id: MapId;
  name: string;
  theme: MapTheme;
  description: string;
  difficulty?: MapDifficultyTag;
  recommendedPlayers?: string;
  bounds: MapBounds;
  spawnPoints: readonly Vec3[];
  grannySpawn: Vec3;
  grannyWaypoints: readonly Vec3[];
  objectiveStations: readonly ObjectiveStationConfig[];
  objectiveChain: readonly ObjectiveStepConfig[];
  exitZone: ExitZoneConfig;
  doors: readonly DoorConfig[];
  hidingSpots: readonly HidingSpotConfig[];
  itemSlots: readonly ItemSlotConfig[];
  itemPool: readonly ItemDefinition[];
  lighting: LightingConfig;
  fog: FogConfig;
  planes: readonly BlockoutPlaneConfig[];
  boxes: readonly BlockoutBoxConfig[];
}

export interface MapSummary {
  id: MapId;
  name: string;
  theme: MapTheme;
  description: string;
  sizeLabel: string;
  difficulty: MapDifficultyTag;
  recommendedPlayers: string;
}

/**
 * Converts a door configuration into an axis-aligned box config for collisions, raycasts, and nav grid.
 */
export function doorToColliderBox(door: DoorConfig, state: DoorState): BlockoutBoxConfig {
  const isRotated90 = Math.abs(Math.sin(door.rotationY)) > 0.5;
  const worldSizeX = isRotated90 ? door.size.z : door.size.x;
  const worldSizeZ = isRotated90 ? door.size.x : door.size.z;

  return {
    id: door.id,
    position: {
      x: door.position.x,
      y: door.size.y * 0.5,
      z: door.position.z,
    },
    size: {
      x: worldSizeX,
      y: door.size.y,
      z: worldSizeZ,
    },
    colorHex: door.colorHex ?? 0x6c4c37,
    collidable: state !== 'open',
    tag: 'wall',
  };
}

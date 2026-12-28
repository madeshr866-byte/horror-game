import type { DeviceQualityTier, MapConfig } from '@escape/shared';
import type * as THREE from 'three';

export interface LightHandle {
  id?: string;
  light: THREE.Light;
  baseIntensity: number;
  position: { x: number; y: number; z: number };
  isPoint: boolean;
  ambientFlicker?: boolean;
}

export interface RoomCullStats {
  activeRoomId: string;
  visibleRooms: number;
  totalRooms: number;
}

export interface BuiltMap {
  group: THREE.Group;
  lights: LightHandle[];
  updateVisibility?: (cameraX: number, cameraZ: number) => RoomCullStats;
  updateAtmosphere?: (elapsedSec: number) => void;
  applyQuality?: (quality: DeviceQualityTier) => void;
  dispose: () => void;
}

export type MapBuilderFn = (config: MapConfig, scene: THREE.Scene) => BuiltMap;

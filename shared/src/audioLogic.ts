import {
  HEARTBEAT_START_DISTANCE,
  MUSIC_TENSION_DISTANCE,
} from './constants.js';
import type { BlockoutBoxConfig } from './mapSchema.js';
import { clamp } from './math.js';
import { sumSoundAttenuation } from './navigation/raycast.js';
import type { SpatialColliderHash } from './navigation/spatialHash.js';
import type { GrannyAiState, MapId, SurfaceType, Vec2 } from './types.js';

export interface OcclusionResult {
  distance: number;
  wallCount: number;
  gainFactor: number;
  lowpassCutoffHz: number;
}

export interface HeartbeatParams {
  active: boolean;
  bpm: number;
  volume: number;
}

export interface MusicLayerWeights {
  ambient: number;
  tension: number;
  chase: number;
}

/**
 * Computes distance attenuation and weighted wall-based lowpass muffling reusing the shared raycast.
 */
export function computeOcclusionAndAttenuation(
  sourcePos: Vec2,
  listenerPos: Vec2,
  boxes: readonly BlockoutBoxConfig[],
  maxDistance = 30,
  spatialHash?: SpatialColliderHash,
): OcclusionResult {
  const distance = Math.hypot(
    sourcePos.x - listenerPos.x,
    sourcePos.z - listenerPos.z,
  );
  const wallCount = sumSoundAttenuation(
    sourcePos,
    listenerPos,
    boxes,
    undefined,
    spatialHash,
  );

  const distFactor = clamp(1 - distance / Math.max(1, maxDistance), 0, 1);
  const wallGainFactor = Math.max(0.18, 1 - wallCount * 0.24);
  const gainFactor = distFactor * distFactor * wallGainFactor;

  let lowpassCutoffHz = 18000;
  if (wallCount >= 2.5) lowpassCutoffHz = 520;
  else if (wallCount >= 1.5) lowpassCutoffHz = 1050;
  else if (wallCount >= 0.7) lowpassCutoffHz = 2400;
  else if (wallCount > 0.05) lowpassCutoffHz = 6500;

  return {
    distance,
    wallCount,
    gainFactor,
    lowpassCutoffHz,
  };
}

/**
 * Computes heartbeat tempo (BPM) and gain based on Granny proximity and AI state.
 */
export function computeHeartbeatParams(
  grannyDistance: number,
  aiState: GrannyAiState | 'player',
  isSurvivorAlive: boolean,
): HeartbeatParams {
  if (!isSurvivorAlive) {
    return { active: false, bpm: 56, volume: 0 };
  }

  const inChase = aiState === 'chase';
  if (!inChase && grannyDistance >= HEARTBEAT_START_DISTANCE) {
    return { active: false, bpm: 56, volume: 0 };
  }

  const proximity = clamp(1 - grannyDistance / HEARTBEAT_START_DISTANCE, 0, 1);
  const curved = proximity * proximity;

  if (inChase) {
    return {
      active: true,
      bpm: Math.round(118 + curved * 44),
      volume: clamp(0.46 + curved * 0.49, 0, 0.95),
    };
  }

  return {
    active: proximity > 0.05,
    bpm: Math.round(62 + curved * 84),
    volume: clamp(curved * 0.78, 0, 0.78),
  };
}

/**
 * Computes smooth crossfade targets for ambient, tension, and chase music layers.
 */
export function computeMusicLayerWeights(
  grannyDistance: number,
  aiState: GrannyAiState | 'player',
  isMatchActive: boolean,
): MusicLayerWeights {
  if (!isMatchActive) {
    return { ambient: 0.35, tension: 0, chase: 0 };
  }

  if (aiState === 'chase') {
    return { ambient: 0.25, tension: 0.45, chase: 1.0 };
  }

  const inTensionRange = grannyDistance <= MUSIC_TENSION_DISTANCE;
  const nearFactor = inTensionRange
    ? clamp(1 - grannyDistance / MUSIC_TENSION_DISTANCE, 0, 1)
    : 0;

  if (aiState === 'player' && grannyDistance <= 7.0) {
    const closeChase = clamp(1 - grannyDistance / 7.0, 0, 1);
    return {
      ambient: 0.35,
      tension: 0.65,
      chase: clamp(0.35 + closeChase * 0.65, 0, 1),
    };
  }

  const alertBonus = aiState === 'investigate' || aiState === 'search' ? 0.25 : 0;
  const tension = clamp(nearFactor * 0.9 + alertBonus * (grannyDistance < 20 ? 1 : 0), 0, 1);

  return {
    ambient: clamp(0.85 - tension * 0.35, 0.4, 0.85),
    tension,
    chase: 0,
  };
}

/**
 * Maps world (x, z) coordinates to a footstep material surface for each map.
 */
export function getSurfaceForMap(mapId: MapId, x: number, z: number): SurfaceType {
  switch (mapId) {
    case 'apartment':
      return Math.abs(z) <= 1.35 && Math.abs(x) <= 13.5 ? 'carpet' : 'concrete';
    case 'house':
      if (x >= 10 && z <= 2) return 'concrete';
      if (Math.abs(x) <= 1.8 && z >= 0.9 && z <= 6.1) return 'carpet';
      if (z >= -5.5 && z <= -3.7 && x >= -17 && x <= 9) return 'carpet';
      return 'wood';
    case 'forest': {
      // Ranger shack floor and pond viewing dock
      if (Math.abs(x) <= 5.0 && Math.abs(z) <= 4.0) return 'wood';
      if (x >= 13.5 && x <= 18.0 && z >= -23.5 && z <= -18.5) return 'wood';
      // Old stone ruins courtyard
      if (x >= -31.5 && x <= -13.0 && z >= -31.5 && z <= -15.0) return 'stone';
      // Dirt trail loop (x = ±22, z = ±20) + radial spurs + gate spine
      const onLoopX = Math.abs(Math.abs(x) - 22) <= 2.1 && Math.abs(z) <= 22.5;
      const onLoopZ = Math.abs(Math.abs(z) - 20) <= 2.1 && Math.abs(x) <= 24.0;
      const onSouthSpine = Math.abs(x) <= 2.2 && z >= 4 && z <= 39;
      const onNorthSpine = Math.abs(x) <= 2.1 && z >= -30 && z <= -4;
      const onEastSpur = Math.abs(z) <= 2.1 && x >= 5 && x <= 32;
      const onWestSpur = Math.abs(z) <= 2.1 && x >= -32 && x <= -5;
      if (onLoopX || onLoopZ || onSouthSpine || onNorthSpine || onEastSpur || onWestSpur) {
        return 'dirt';
      }
      return 'grass';
    }
    case 'office':
      if (x >= 15.0 && z <= -4.0) return 'metal'; // Server room raised metal floor
      if (x <= -14.0 && z >= -8.0) return 'tile'; // Lobby & break room linoleum
      if (x >= 15.0 && z > -4.0) return 'tile'; // Restrooms & copier/print room
      return 'carpet'; // Open-plan cubicles, meeting rooms, manager offices, supply closet
    default:
      return 'concrete';
  }
}

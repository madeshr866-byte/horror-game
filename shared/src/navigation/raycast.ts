import { WALL_OCCLUSION_MIN_HEIGHT } from '../constants.js';
import type { BlockoutBoxConfig } from '../mapSchema.js';
import type { Vec2 } from '../types.js';
import type { SpatialColliderHash } from './spatialHash.js';

export type RaycastOcclusionMode = 'sight' | 'sound';

/**
 * Slab test checking if a 2D line segment (x, z) intersects an axis-aligned box footprint.
 */
export function segmentIntersectsAabb2D(
  a: Vec2,
  b: Vec2,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (a.x < minX || a.x > maxX) return false;
  } else {
    const invDx = 1 / dx;
    let t1 = (minX - a.x) * invDx;
    let t2 = (maxX - a.x) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-8) {
    if (a.z < minZ || a.z > maxZ) return false;
  } else {
    const invDz = 1 / dz;
    let t1 = (minZ - a.z) * invDz;
    let t2 = (maxZ - a.z) * invDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return tMax >= tMin;
}

/**
 * Counts how many tall boxes block the segment between a and b.
 * - mode 'sight': checks (box.blocksSight ?? box.collidable) so dense bushes can block LOS without blocking movement.
 * - mode 'sound': checks box.collidable && box.blocksSound !== false so tree trunks don't deafen Granny.
 */
export function countWallIntersections(
  a: Vec2,
  b: Vec2,
  boxes: readonly BlockoutBoxConfig[],
  minHeight = WALL_OCCLUSION_MIN_HEIGHT,
  mode: RaycastOcclusionMode = 'sight',
  spatialHash?: SpatialColliderHash,
): number {
  const candidates = spatialHash ? spatialHash.querySegment(a, b) : boxes;
  let count = 0;
  for (let i = 0; i < candidates.length; i += 1) {
    const box = candidates[i]!;
    if (box.size.y < minHeight) continue;
    if (mode === 'sound') {
      if (!box.collidable || box.blocksSound === false) continue;
    } else {
      const blocksSight = box.blocksSight ?? box.collidable;
      if (!blocksSight) continue;
    }
    const halfX = box.size.x * 0.5;
    const halfZ = box.size.z * 0.5;
    if (
      segmentIntersectsAabb2D(
        a,
        b,
        box.position.x - halfX,
        box.position.x + halfX,
        box.position.z - halfZ,
        box.position.z + halfZ,
      )
    ) {
      count += 1;
    }
  }
  return count;
}

export function sumSoundAttenuation(
  a: Vec2,
  b: Vec2,
  boxes: readonly BlockoutBoxConfig[],
  minHeight = WALL_OCCLUSION_MIN_HEIGHT,
  spatialHash?: SpatialColliderHash,
): number {
  const candidates = spatialHash ? spatialHash.querySegment(a, b) : boxes;
  let total = 0;
  for (let i = 0; i < candidates.length; i += 1) {
    const box = candidates[i]!;
    if (box.size.y < minHeight || !box.collidable || box.blocksSound === false) continue;
    const halfX = box.size.x * 0.5;
    const halfZ = box.size.z * 0.5;
    if (
      segmentIntersectsAabb2D(
        a,
        b,
        box.position.x - halfX,
        box.position.x + halfX,
        box.position.z - halfZ,
        box.position.z + halfZ,
      )
    ) {
      total += box.soundAttenuation ?? 1.0;
    }
  }
  return total;
}

export function hasLineOfSight(
  a: Vec2,
  b: Vec2,
  boxes: readonly BlockoutBoxConfig[],
  minHeight = WALL_OCCLUSION_MIN_HEIGHT,
  spatialHash?: SpatialColliderHash,
): boolean {
  return countWallIntersections(a, b, boxes, minHeight, 'sight', spatialHash) === 0;
}

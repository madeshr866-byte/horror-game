import type { BlockoutBoxConfig, MapBounds } from './mapSchema.js';
import type { SpatialColliderHash } from './navigation/spatialHash.js';
import type { Vec2, Vec3 } from './types.js';

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

export function normalizeAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  if (angle >= -Math.PI && angle <= Math.PI) return angle;
  // Constant time: a subtraction loop never ends for huge client-supplied values.
  const turn = Math.PI * 2;
  return ((((angle + Math.PI) % turn) + turn) % turn) - Math.PI;
}

export function lerpAngle(start: number, end: number, t: number): number {
  const delta = normalizeAngle(end - start);
  return normalizeAngle(start + delta * t);
}

/**
 * Deterministic PRNG (Mulberry32) used for reproducible item placement and tests.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const rng = createSeededRng(seed);
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export function pickFarthestSpawnPoint(
  spawnPoints: readonly Vec3[],
  avoid: Vec2,
  fallbackIndex = 0,
): { spawn: Vec3; index: number } {
  if (spawnPoints.length === 0) {
    return { spawn: { x: 0, y: 0, z: 0 }, index: 0 };
  }

  let bestIndex = fallbackIndex % spawnPoints.length;
  let bestDistSq = -1;

  for (let i = 0; i < spawnPoints.length; i += 1) {
    const sp = spawnPoints[i]!;
    const dx = sp.x - avoid.x;
    const dz = sp.z - avoid.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
    }
  }

  return {
    spawn: spawnPoints[bestIndex]!,
    index: bestIndex,
  };
}

export interface PlanarPosition {
  x: number;
  z: number;
}

export function computeDesiredVelocity(
  moveForward: number,
  moveRight: number,
  yaw: number,
  speed: number,
): PlanarPosition {
  const clampedForward = clamp(moveForward, -1, 1);
  const clampedRight = clamp(moveRight, -1, 1);
  const mag = Math.hypot(clampedForward, clampedRight);
  const scale = mag > 1 ? 1 / mag : 1;

  const forward = clampedForward * scale;
  const right = clampedRight * scale;

  // In Three.js right-handed space, yaw=0 faces -Z, right is +X.
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);

  const dirX = -sinYaw * forward + cosYaw * right;
  const dirZ = -cosYaw * forward - sinYaw * right;

  return {
    x: dirX * speed,
    z: dirZ * speed,
  };
}

export function resolveCircleCollisions(
  position: PlanarPosition,
  radius: number,
  bounds: MapBounds,
  colliders: readonly BlockoutBoxConfig[],
  spatialHash?: SpatialColliderHash,
): PlanarPosition {
  let x = clamp(position.x, bounds.minX + radius, bounds.maxX - radius);
  let z = clamp(position.z, bounds.minZ + radius, bounds.maxZ - radius);
  const queryBuf: BlockoutBoxConfig[] = [];

  for (let pass = 0; pass < 2; pass += 1) {
    const candidates = spatialHash
      ? spatialHash.queryCircle(x, z, radius + 0.25, queryBuf)
      : colliders;
    for (let i = 0; i < candidates.length; i += 1) {
      const box = candidates[i]!;
      if (!box.collidable) continue;

      const halfX = box.size.x * 0.5;
      const halfZ = box.size.z * 0.5;
      const minX = box.position.x - halfX;
      const maxX = box.position.x + halfX;
      const minZ = box.position.z - halfZ;
      const maxZ = box.position.z + halfZ;

      const closestX = clamp(x, minX, maxX);
      const closestZ = clamp(z, minZ, maxZ);

      const dx = x - closestX;
      const dz = z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= radius * radius) continue;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        const overlap = radius - dist;
        x += (dx / dist) * overlap;
        z += (dz / dist) * overlap;
      } else {
        const distLeft = x - minX;
        const distRight = maxX - x;
        const distBack = z - minZ;
        const distFront = maxZ - z;
        const minOverlap = Math.min(distLeft, distRight, distBack, distFront);

        if (minOverlap === distLeft) {
          x = minX - radius;
        } else if (minOverlap === distRight) {
          x = maxX + radius;
        } else if (minOverlap === distBack) {
          z = minZ - radius;
        } else {
          z = maxZ + radius;
        }
      }
    }

    x = clamp(x, bounds.minX + radius, bounds.maxX - radius);
    z = clamp(z, bounds.minZ + radius, bounds.maxZ - radius);
  }

  return { x, z };
}

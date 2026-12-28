import type { BlockoutBoxConfig } from '../mapSchema.js';
import type { Vec2 } from '../types.js';

export const DEFAULT_SPATIAL_HASH_CELL_SIZE = 4.0;

/**
 * Uniform 2D spatial hash for fast movement collision, line-of-sight, and hearing queries.
 * Indexes all boxes that either collide or block line of sight.
 */
export class SpatialColliderHash {
  readonly cellSize: number;
  readonly invCellSize: number;
  readonly boxes: readonly BlockoutBoxConfig[];
  private readonly cells = new Map<number, number[]>();
  private readonly visitStamp: Uint32Array;
  private stamp = 1;

  constructor(boxes: readonly BlockoutBoxConfig[], cellSize = DEFAULT_SPATIAL_HASH_CELL_SIZE) {
    this.cellSize = Math.max(0.5, cellSize);
    this.invCellSize = 1 / this.cellSize;
    this.boxes = boxes;
    this.visitStamp = new Uint32Array(boxes.length);

    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i]!;
      const blocksSight = box.blocksSight ?? box.collidable;
      if (!box.collidable && !blocksSight) continue;

      const halfX = box.size.x * 0.5;
      const halfZ = box.size.z * 0.5;
      const minCx = Math.floor((box.position.x - halfX) * this.invCellSize);
      const maxCx = Math.floor((box.position.x + halfX) * this.invCellSize);
      const minCz = Math.floor((box.position.z - halfZ) * this.invCellSize);
      const maxCz = Math.floor((box.position.z + halfZ) * this.invCellSize);

      for (let cz = minCz; cz <= maxCz; cz += 1) {
        for (let cx = minCx; cx <= maxCx; cx += 1) {
          const key = SpatialColliderHash.key(cx, cz);
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
  }

  private static key(cx: number, cz: number): number {
    return ((cx + 4096) << 13) | (cz + 4096);
  }

  private nextStamp(): number {
    this.stamp += 1;
    if (this.stamp >= 0xfffffffe) {
      this.visitStamp.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  queryAabb(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    out: BlockoutBoxConfig[] = [],
  ): BlockoutBoxConfig[] {
    out.length = 0;
    const minCx = Math.floor(minX * this.invCellSize);
    const maxCx = Math.floor(maxX * this.invCellSize);
    const minCz = Math.floor(minZ * this.invCellSize);
    const maxCz = Math.floor(maxZ * this.invCellSize);
    const stamp = this.nextStamp();

    for (let cz = minCz; cz <= maxCz; cz += 1) {
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        const bucket = this.cells.get(SpatialColliderHash.key(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const idx = bucket[i]!;
          if (this.visitStamp[idx] === stamp) continue;
          this.visitStamp[idx] = stamp;
          out.push(this.boxes[idx]!);
        }
      }
    }
    return out;
  }

  queryCircle(
    x: number,
    z: number,
    radius: number,
    out: BlockoutBoxConfig[] = [],
  ): BlockoutBoxConfig[] {
    return this.queryAabb(x - radius, z - radius, x + radius, z + radius, out);
  }

  /**
   * 2D DDA grid traversal returning unique candidate boxes touched by segment a -> b.
   */
  querySegment(a: Vec2, b: Vec2, out: BlockoutBoxConfig[] = []): BlockoutBoxConfig[] {
    out.length = 0;
    const stamp = this.nextStamp();

    let cx = Math.floor(a.x * this.invCellSize);
    let cz = Math.floor(a.z * this.invCellSize);
    const endCx = Math.floor(b.x * this.invCellSize);
    const endCz = Math.floor(b.z * this.invCellSize);

    const visitCell = (x: number, z: number): void => {
      const bucket = this.cells.get(SpatialColliderHash.key(x, z));
      if (!bucket) return;
      for (let i = 0; i < bucket.length; i += 1) {
        const idx = bucket[i]!;
        if (this.visitStamp[idx] === stamp) continue;
        this.visitStamp[idx] = stamp;
        out.push(this.boxes[idx]!);
      }
    };

    visitCell(cx, cz);
    if (cx === endCx && cz === endCz) return out;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

    const nextBoundX = stepX > 0 ? (cx + 1) * this.cellSize : cx * this.cellSize;
    const nextBoundZ = stepZ > 0 ? (cz + 1) * this.cellSize : cz * this.cellSize;

    let tMaxX = stepX !== 0 ? (nextBoundX - a.x) / dx : Number.POSITIVE_INFINITY;
    let tMaxZ = stepZ !== 0 ? (nextBoundZ - a.z) / dz : Number.POSITIVE_INFINITY;
    const tDeltaX = stepX !== 0 ? (this.cellSize / Math.abs(dx)) : Number.POSITIVE_INFINITY;
    const tDeltaZ = stepZ !== 0 ? (this.cellSize / Math.abs(dz)) : Number.POSITIVE_INFINITY;

    const maxSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 4;
    for (let s = 0; s < maxSteps; s += 1) {
      if (tMaxX < tMaxZ) {
        tMaxX += tDeltaX;
        cx += stepX;
      } else {
        tMaxZ += tDeltaZ;
        cz += stepZ;
      }
      visitCell(cx, cz);
      if (cx === endCx && cz === endCz) break;
    }

    return out;
  }
}

export function buildSpatialColliderHash(
  boxes: readonly BlockoutBoxConfig[],
  cellSize = DEFAULT_SPATIAL_HASH_CELL_SIZE,
): SpatialColliderHash {
  return new SpatialColliderHash(boxes, cellSize);
}

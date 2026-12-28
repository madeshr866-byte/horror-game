import { ASTAR_MAX_EXPANDED_NODES } from '../constants.js';
import type { Vec2 } from '../types.js';
import {
  type GridCell,
  type NavGrid,
  cellToWorld,
  findNearestWalkableCell,
  isCellWalkable,
  isWorldWalkable,
} from './navGrid.js';

interface HeapNode {
  index: number;
  f: number;
}

class MinHeap {
  private readonly items: HeapNode[] = [];

  get size(): number {
    return this.items.length;
  }

  push(node: HeapNode): void {
    this.items.push(node);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): HeapNode | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      this.sinkDown(0);
    }
    return top;
  }

  private bubbleUp(startIndex: number): void {
    let idx = startIndex;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      const current = this.items[idx]!;
      const parent = this.items[parentIdx]!;
      if (current.f >= parent.f) break;
      this.items[idx] = parent;
      this.items[parentIdx] = current;
      idx = parentIdx;
    }
  }

  private sinkDown(startIndex: number): void {
    let idx = startIndex;
    const len = this.items.length;
    while (true) {
      const leftIdx = idx * 2 + 1;
      const rightIdx = leftIdx + 1;
      let smallest = idx;

      if (leftIdx < len && this.items[leftIdx]!.f < this.items[smallest]!.f) {
        smallest = leftIdx;
      }
      if (rightIdx < len && this.items[rightIdx]!.f < this.items[smallest]!.f) {
        smallest = rightIdx;
      }
      if (smallest === idx) break;
      const tmp = this.items[idx]!;
      this.items[idx] = this.items[smallest]!;
      this.items[smallest] = tmp;
      idx = smallest;
    }
  }
}

const NEIGHBORS: ReadonlyArray<{ dx: number; dz: number; cost: number }> = [
  { dx: 1, dz: 0, cost: 1 },
  { dx: -1, dz: 0, cost: 1 },
  { dx: 0, dz: 1, cost: 1 },
  { dx: 0, dz: -1, cost: 1 },
  { dx: 1, dz: 1, cost: Math.SQRT2 },
  { dx: -1, dz: 1, cost: Math.SQRT2 },
  { dx: 1, dz: -1, cost: Math.SQRT2 },
  { dx: -1, dz: -1, cost: Math.SQRT2 },
];

function octileHeuristic(a: GridCell, b: GridCell): number {
  const dx = Math.abs(a.cx - b.cx);
  const dz = Math.abs(a.cz - b.cz);
  const minD = Math.min(dx, dz);
  const maxD = Math.max(dx, dz);
  return minD * Math.SQRT2 + (maxD - minD);
}

/**
 * Checks whether a straight line across the nav grid passes exclusively through walkable cells.
 */
export function hasWalkableLine(grid: NavGrid, a: Vec2, b: Vec2): boolean {
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  const stepSize = grid.cellSize * 0.35;
  const steps = Math.max(1, Math.ceil(dist / stepSize));

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (!isWorldWalkable(grid, x, z)) {
      return false;
    }
  }
  return true;
}

/**
 * Greedy string-pulling path smoother that removes unnecessary intermediate waypoints
 * whenever a direct obstacle-free line exists across walkable grid cells.
 */
export function smoothPath(grid: NavGrid, rawPath: readonly Vec2[]): Vec2[] {
  if (rawPath.length <= 2) {
    return rawPath.map((p) => ({ x: p.x, z: p.z }));
  }

  const smoothed: Vec2[] = [{ x: rawPath[0]!.x, z: rawPath[0]!.z }];
  let anchorIndex = 0;

  while (anchorIndex < rawPath.length - 1) {
    let farthest = anchorIndex + 1;
    for (let probe = rawPath.length - 1; probe > anchorIndex + 1; probe -= 1) {
      if (hasWalkableLine(grid, rawPath[anchorIndex]!, rawPath[probe]!)) {
        farthest = probe;
        break;
      }
    }
    const nextPoint = rawPath[farthest]!;
    smoothed.push({ x: nextPoint.x, z: nextPoint.z });
    anchorIndex = farthest;
  }

  return smoothed;
}

export interface FindPathOptions {
  maxExpandedNodes?: number;
  allowPartialOnLimit?: boolean;
}

interface AStarScratch {
  capacity: number;
  gScore: Float32Array;
  cameFrom: Int32Array;
  closed: Uint8Array;
  seenStamp: Uint32Array;
  stamp: number;
}

const scratch: AStarScratch = {
  capacity: 0,
  gScore: new Float32Array(0),
  cameFrom: new Int32Array(0),
  closed: new Uint8Array(0),
  seenStamp: new Uint32Array(0),
  stamp: 1,
};

function acquireScratch(total: number): number {
  if (scratch.capacity < total) {
    scratch.capacity = total;
    scratch.gScore = new Float32Array(total);
    scratch.cameFrom = new Int32Array(total);
    scratch.closed = new Uint8Array(total);
    scratch.seenStamp = new Uint32Array(total);
    scratch.stamp = 1;
    return 1;
  }
  scratch.stamp += 1;
  if (scratch.stamp >= 0xfffffffe) {
    scratch.seenStamp.fill(0);
    scratch.stamp = 1;
  }
  return scratch.stamp;
}

/**
 * 8-directional A* pathfinder with corner-cutting prevention, node expansion limit,
 * reusable typed-array buffers, and optional path smoothing.
 */
export function findPath(
  grid: NavGrid,
  startWorld: Vec2,
  goalWorld: Vec2,
  smooth = true,
  options?: FindPathOptions,
): Vec2[] {
  const startCell = findNearestWalkableCell(grid, startWorld.x, startWorld.z);
  const goalCell = findNearestWalkableCell(grid, goalWorld.x, goalWorld.z);
  if (!startCell || !goalCell) return [];

  if (startCell.cx === goalCell.cx && startCell.cz === goalCell.cz) {
    return [{ x: goalWorld.x, z: goalWorld.z }];
  }

  const total = grid.cols * grid.rows;
  const stamp = acquireScratch(total);
  const { gScore, cameFrom, closed, seenStamp } = scratch;
  const maxExpanded = options?.maxExpandedNodes ?? ASTAR_MAX_EXPANDED_NODES;
  const allowPartial = options?.allowPartialOnLimit ?? false;

  const startIdx = startCell.cz * grid.cols + startCell.cx;
  const goalIdx = goalCell.cz * grid.cols + goalCell.cx;
  seenStamp[startIdx] = stamp;
  gScore[startIdx] = 0;
  cameFrom[startIdx] = -1;
  closed[startIdx] = 0;

  const startH = octileHeuristic(startCell, goalCell);
  let bestIdx = startIdx;
  let bestH = startH;

  const openHeap = new MinHeap();
  openHeap.push({ index: startIdx, f: startH });

  let found = false;
  let expanded = 0;
  let hitLimit = false;
  while (openHeap.size > 0) {
    const current = openHeap.pop();
    if (!current) break;
    if (seenStamp[current.index] === stamp && closed[current.index] === 1) continue;
    if (current.index === goalIdx) {
      found = true;
      break;
    }

    expanded += 1;
    if (expanded > maxExpanded) {
      hitLimit = true;
      break;
    }

    closed[current.index] = 1;
    const cx = current.index % grid.cols;
    const cz = (current.index - cx) / grid.cols;
    const currentG = gScore[current.index]!;
    const currentH = octileHeuristic({ cx, cz }, goalCell);
    if (currentH < bestH) {
      bestH = currentH;
      bestIdx = current.index;
    }

    for (const dir of NEIGHBORS) {
      const nx = cx + dir.dx;
      const nz = cz + dir.dz;
      if (!isCellWalkable(grid, nx, nz)) continue;

      // Prevent diagonal corner cutting through blocked orthogonal neighbors.
      if (dir.dx !== 0 && dir.dz !== 0) {
        if (!isCellWalkable(grid, cx + dir.dx, cz) || !isCellWalkable(grid, cx, cz + dir.dz)) {
          continue;
        }
      }

      const nIdx = nz * grid.cols + nx;
      const isSeen = seenStamp[nIdx] === stamp;
      if (isSeen && closed[nIdx] === 1) continue;

      const tentativeG = currentG + dir.cost;
      if (!isSeen || tentativeG < gScore[nIdx]!) {
        seenStamp[nIdx] = stamp;
        closed[nIdx] = 0;
        cameFrom[nIdx] = current.index;
        gScore[nIdx] = tentativeG;
        const f = tentativeG + octileHeuristic({ cx: nx, cz: nz }, goalCell);
        openHeap.push({ index: nIdx, f });
      }
    }
  }

  let targetIdx = found ? goalIdx : -1;
  if (!found && hitLimit && allowPartial && bestIdx !== startIdx) {
    targetIdx = bestIdx;
  }
  if (targetIdx === -1) return [];

  const reversed: Vec2[] = [];
  let trace = targetIdx;
  while (trace !== -1) {
    const cx = trace % grid.cols;
    const cz = (trace - cx) / grid.cols;
    reversed.push(cellToWorld(grid, cx, cz));
    if (trace === startIdx) break;
    trace = cameFrom[trace]!;
  }
  reversed.reverse();

  // Keep actual start/goal world coordinates when walkable for crisp motion.
  if (reversed.length > 0 && isWorldWalkable(grid, startWorld.x, startWorld.z)) {
    reversed[0] = { x: startWorld.x, z: startWorld.z };
  }
  if (found && reversed.length > 1 && isWorldWalkable(grid, goalWorld.x, goalWorld.z)) {
    reversed[reversed.length - 1] = { x: goalWorld.x, z: goalWorld.z };
  }

  const finalPath = smooth ? smoothPath(grid, reversed) : reversed;
  if (finalPath.length > 1) {
    return finalPath.slice(1);
  }
  return finalPath;
}

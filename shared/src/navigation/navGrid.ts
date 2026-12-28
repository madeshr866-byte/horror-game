import { COARSE_NAV_CELL_SIZE, NAV_CELL_SIZE, ROLE_RULES } from '../constants.js';
import {
  type BlockoutBoxConfig,
  type DoorConfig,
  type MapConfig,
  doorToColliderBox,
} from '../mapSchema.js';
import { getMapConfig } from '../maps/index.js';
import { clamp } from '../math.js';
import type { DoorState, MapId, Vec2 } from '../types.js';

export interface GridCell {
  cx: number;
  cz: number;
}

export interface NavGrid {
  readonly cellSize: number;
  readonly agentRadius: number;
  readonly originX: number;
  readonly originZ: number;
  readonly cols: number;
  readonly rows: number;
  /** 0 = walkable, 1 = blocked */
  readonly blocked: Uint8Array;
}

export interface DoorRuntimeEntry {
  door: DoorConfig;
  state: DoorState;
}

function overlapsExpandedBox(
  x: number,
  z: number,
  radius: number,
  box: BlockoutBoxConfig,
): boolean {
  if (!box.collidable) return false;
  const halfX = box.size.x * 0.5;
  const halfZ = box.size.z * 0.5;
  const closestX = clamp(x, box.position.x - halfX, box.position.x + halfX);
  const closestZ = clamp(z, box.position.z - halfZ, box.position.z + halfZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Generates a base navigation grid automatically from a MapConfig's bounds and static AABB colliders.
 * Dynamic door blocking is layered on top via applyDoorsToNavGrid().
 */
export function buildNavGrid(
  map: MapConfig,
  cellSize = NAV_CELL_SIZE,
  agentRadius = ROLE_RULES.granny.dimensions.radius,
): NavGrid {
  const width = map.bounds.maxX - map.bounds.minX;
  const depth = map.bounds.maxZ - map.bounds.minZ;
  const cols = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(depth / cellSize));
  const blocked = new Uint8Array(cols * rows);
  const pad = agentRadius + cellSize * 0.08;
  const originX = map.bounds.minX;
  const originZ = map.bounds.minZ;

  // Mark perimeter padding cells outside bounds - agentRadius.
  for (let cz = 0; cz < rows; cz += 1) {
    const worldZ = originZ + (cz + 0.5) * cellSize;
    const zOut = worldZ < map.bounds.minZ + agentRadius || worldZ > map.bounds.maxZ - agentRadius;
    if (zOut) {
      blocked.fill(1, cz * cols, (cz + 1) * cols);
      continue;
    }
    for (let cx = 0; cx < cols; cx += 1) {
      const worldX = originX + (cx + 0.5) * cellSize;
      if (worldX < map.bounds.minX + agentRadius || worldX > map.bounds.maxX - agentRadius) {
        blocked[cz * cols + cx] = 1;
      } else {
        break;
      }
    }
    for (let cx = cols - 1; cx >= 0; cx -= 1) {
      const worldX = originX + (cx + 0.5) * cellSize;
      if (worldX > map.bounds.maxX - agentRadius || worldX < map.bounds.minX + agentRadius) {
        blocked[cz * cols + cx] = 1;
      } else {
        break;
      }
    }
  }

  // Stamp each collidable box onto only its overlapping cell window (vastly faster on 160x160 maps).
  for (let i = 0; i < map.boxes.length; i += 1) {
    const box = map.boxes[i]!;
    if (!box.collidable) continue;
    const minX = box.position.x - box.size.x * 0.5 - pad;
    const maxX = box.position.x + box.size.x * 0.5 + pad;
    const minZ = box.position.z - box.size.z * 0.5 - pad;
    const maxZ = box.position.z + box.size.z * 0.5 + pad;

    const minCx = clamp(Math.floor((minX - originX) / cellSize), 0, cols - 1);
    const maxCx = clamp(Math.floor((maxX - originX) / cellSize), 0, cols - 1);
    const minCz = clamp(Math.floor((minZ - originZ) / cellSize), 0, rows - 1);
    const maxCz = clamp(Math.floor((maxZ - originZ) / cellSize), 0, rows - 1);

    for (let cz = minCz; cz <= maxCz; cz += 1) {
      const worldZ = originZ + (cz + 0.5) * cellSize;
      const rowOffset = cz * cols;
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        if (blocked[rowOffset + cx] === 1) continue;
        const worldX = originX + (cx + 0.5) * cellSize;
        if (overlapsExpandedBox(worldX, worldZ, pad, box)) {
          blocked[rowOffset + cx] = 1;
        }
      }
    }
  }

  return {
    cellSize,
    agentRadius,
    originX,
    originZ,
    cols,
    rows,
    blocked,
  };
}

/**
 * Layers current door states onto a cached base NavGrid.
 * - mode === 'granny': closed UNLOCKED doors stay passable; only LOCKED doors block pathing.
 * - mode === 'survivor': both CLOSED and LOCKED doors block pathing.
 */
export function applyDoorsToNavGrid(
  baseGrid: NavGrid,
  doors: readonly DoorRuntimeEntry[],
  mode: 'granny' | 'survivor',
): NavGrid {
  const hasBlockingDoor = doors.some((entry) =>
    mode === 'granny' ? entry.state === 'locked' : entry.state !== 'open',
  );
  if (!hasBlockingDoor) {
    return baseGrid;
  }

  const blocked = new Uint8Array(baseGrid.blocked);
  const pad = baseGrid.agentRadius + baseGrid.cellSize * 0.08;

  for (const entry of doors) {
    const blocksThisMode =
      mode === 'granny' ? entry.state === 'locked' : entry.state !== 'open';
    if (!blocksThisMode) continue;

    const box = doorToColliderBox(entry.door, entry.state);
    const minX = box.position.x - box.size.x * 0.5 - pad;
    const maxX = box.position.x + box.size.x * 0.5 + pad;
    const minZ = box.position.z - box.size.z * 0.5 - pad;
    const maxZ = box.position.z + box.size.z * 0.5 + pad;

    const minCell = worldToCell(baseGrid, minX, minZ);
    const maxCell = worldToCell(baseGrid, maxX, maxZ);

    for (let cz = minCell.cz; cz <= maxCell.cz; cz += 1) {
      const worldZ = baseGrid.originZ + (cz + 0.5) * baseGrid.cellSize;
      for (let cx = minCell.cx; cx <= maxCell.cx; cx += 1) {
        const worldX = baseGrid.originX + (cx + 0.5) * baseGrid.cellSize;
        if (overlapsExpandedBox(worldX, worldZ, pad, box)) {
          blocked[cz * baseGrid.cols + cx] = 1;
        }
      }
    }
  }

  return {
    ...baseGrid,
    blocked,
  };
}

export function isCellInBounds(grid: NavGrid, cx: number, cz: number): boolean {
  return cx >= 0 && cx < grid.cols && cz >= 0 && cz < grid.rows;
}

export function isCellWalkable(grid: NavGrid, cx: number, cz: number): boolean {
  if (!isCellInBounds(grid, cx, cz)) return false;
  return grid.blocked[cz * grid.cols + cx] === 0;
}

export function worldToCell(grid: NavGrid, x: number, z: number): GridCell {
  const cx = clamp(Math.floor((x - grid.originX) / grid.cellSize), 0, grid.cols - 1);
  const cz = clamp(Math.floor((z - grid.originZ) / grid.cellSize), 0, grid.rows - 1);
  return { cx, cz };
}

export function cellToWorld(grid: NavGrid, cx: number, cz: number): Vec2 {
  return {
    x: grid.originX + (cx + 0.5) * grid.cellSize,
    z: grid.originZ + (cz + 0.5) * grid.cellSize,
  };
}

export function isWorldWalkable(grid: NavGrid, x: number, z: number): boolean {
  const cell = worldToCell(grid, x, z);
  return isCellWalkable(grid, cell.cx, cell.cz);
}

export function findNearestWalkableCell(
  grid: NavGrid,
  x: number,
  z: number,
  maxRadiusCells = 12,
): GridCell | null {
  const start = worldToCell(grid, x, z);
  if (isCellWalkable(grid, start.cx, start.cz)) {
    return start;
  }

  let best: GridCell | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (let r = 1; r <= maxRadiusCells; r += 1) {
    for (let dz = -r; dz <= r; dz += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const cx = start.cx + dx;
        const cz = start.cz + dz;
        if (!isCellWalkable(grid, cx, cz)) continue;
        const pos = cellToWorld(grid, cx, cz);
        const distSq = (pos.x - x) * (pos.x - x) + (pos.z - z) * (pos.z - z);
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          best = { cx, cz };
        }
      }
    }
    if (best !== null) {
      return best;
    }
  }

  return null;
}

const navGridCache = new Map<MapId, NavGrid>();
const coarseNavGridCache = new Map<MapId, NavGrid>();

export function getMapNavGrid(mapId: MapId): NavGrid {
  const cached = navGridCache.get(mapId);
  if (cached) return cached;
  const grid = buildNavGrid(getMapConfig(mapId));
  navGridCache.set(mapId, grid);
  return grid;
}

export function getMapCoarseNavGrid(mapId: MapId): NavGrid {
  const cached = coarseNavGridCache.get(mapId);
  if (cached) return cached;
  const grid = buildNavGrid(getMapConfig(mapId), COARSE_NAV_CELL_SIZE);
  coarseNavGridCache.set(mapId, grid);
  return grid;
}

export function clearNavGridCache(): void {
  navGridCache.clear();
  coarseNavGridCache.clear();
}

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAP_LIST,
  NAV_CELL_SIZE,
  ROLE_RULES,
  applyDoorsToNavGrid,
  buildNavGrid,
  clearNavGridCache,
  countWallIntersections,
  findPath,
  getMapNavGrid,
  hasLineOfSight,
  hasWalkableLine,
  isWorldWalkable,
  pickFarthestSpawnPoint,
  placeItemsDeterministically,
  worldToCell,
} from '../dist/index.js';

describe('NavGrid generation and caching', () => {
  it('builds valid grids for all 4 maps and caches them by mapId', () => {
    clearNavGridCache();
    for (const map of MAP_LIST) {
      const grid = getMapNavGrid(map.id);
      const cachedAgain = getMapNavGrid(map.id);
      assert.equal(grid, cachedAgain, `${map.id} grid must be cached`);

      const expectedCols = Math.ceil((map.bounds.maxX - map.bounds.minX) / NAV_CELL_SIZE);
      const expectedRows = Math.ceil((map.bounds.maxZ - map.bounds.minZ) / NAV_CELL_SIZE);
      assert.equal(grid.cols, expectedCols, `${map.id} cols mismatch`);
      assert.equal(grid.rows, expectedRows, `${map.id} rows mismatch`);
      assert.equal(grid.blocked.length, expectedCols * expectedRows);

      const blockedCount = grid.blocked.reduce((sum, cell) => sum + cell, 0);
      assert.ok(blockedCount > 0, `${map.id} should have blocked wall/collider cells`);
      assert.ok(blockedCount < grid.blocked.length, `${map.id} should have walkable floor cells`);
    }
  });

  it('marks interior spawn points, waypoints, item slots, and hiding entries walkable', () => {
    for (const map of MAP_LIST) {
      const grid = buildNavGrid(map, NAV_CELL_SIZE, ROLE_RULES.granny.dimensions.radius);
      assert.ok(
        isWorldWalkable(grid, map.grannySpawn.x, map.grannySpawn.z),
        `${map.id}: grannySpawn (${map.grannySpawn.x}, ${map.grannySpawn.z}) should be walkable`,
      );

      for (const [i, sp] of map.spawnPoints.entries()) {
        assert.ok(
          isWorldWalkable(grid, sp.x, sp.z),
          `${map.id}: spawnPoints[${i}] (${sp.x}, ${sp.z}) should be walkable`,
        );
      }

      for (const [i, wp] of map.grannyWaypoints.entries()) {
        assert.ok(
          isWorldWalkable(grid, wp.x, wp.z),
          `${map.id}: grannyWaypoints[${i}] (${wp.x}, ${wp.z}) should be walkable`,
        );
      }

      for (const slot of map.itemSlots) {
        assert.ok(
          isWorldWalkable(grid, slot.position.x, slot.position.z),
          `${map.id}: itemSlot ${slot.id} (${slot.position.x}, ${slot.position.z}) should be walkable`,
        );
      }

      for (const spot of map.hidingSpots) {
        assert.ok(
          isWorldWalkable(grid, spot.entryPosition.x, spot.entryPosition.z),
          `${map.id}: hidingSpot ${spot.id} entry (${spot.entryPosition.x}, ${spot.entryPosition.z}) should be walkable`,
        );
      }
    }
  });

  it('blocks wall cells with agent-radius padding', () => {
    const apartment = MAP_LIST.find((m) => m.id === 'apartment');
    assert.ok(apartment);
    const grid = buildNavGrid(apartment);
    const wallCell = worldToCell(grid, -4.5, -2.4);
    assert.equal(grid.blocked[wallCell.cz * grid.cols + wallCell.cx], 1);
  });
});

describe('Door-aware NavGrid rules for Granny vs Survivors', () => {
  it('treats closed unlocked doors as passable for Granny and blocked for survivors, and locked doors blocked for both', () => {
    const apartment = MAP_LIST.find((m) => m.id === 'apartment');
    assert.ok(apartment);
    const baseGrid = getMapNavGrid('apartment');

    const doorsInitial = apartment.doors.map((door) => ({
      door,
      state: door.initialState,
    }));

    const grannyGrid = applyDoorsToNavGrid(baseGrid, doorsInitial, 'granny');
    const survivorGrid = applyDoorsToNavGrid(baseGrid, doorsInitial, 'survivor');

    // Master Bedroom Door (apt-door-n1) starts closed & unlocked at (-7.5, -2.4).
    const grannyThroughClosed = findPath(grannyGrid, { x: -7.5, z: 0 }, { x: -7.5, z: -6 }, true);
    const survivorThroughClosed = findPath(survivorGrid, { x: -7.5, z: 0 }, { x: -7.5, z: -6 }, true);
    assert.ok(grannyThroughClosed.length > 0, 'Granny must path through closed unlocked doors');
    assert.equal(survivorThroughClosed.length, 0, 'Closed door must block survivor nav grid');

    // Exit door (apt-door-exit) starts locked: must block BOTH Granny and survivors.
    const grannyToExitLocked = findPath(grannyGrid, { x: -9, z: 0 }, apartment.exitZone.position, true);
    const survivorToExitLocked = findPath(survivorGrid, { x: -9, z: 0 }, apartment.exitZone.position, true);
    assert.equal(grannyToExitLocked.length, 0, 'Locked door must block Granny nav grid');
    assert.equal(survivorToExitLocked.length, 0, 'Locked door must block survivor nav grid');

    // Once unlocked & opened, both can enter the exit zone.
    const doorsUnlocked = doorsInitial.map((entry) =>
      entry.door.id === 'apt-door-exit' ? { ...entry, state: 'open' } : entry,
    );
    const grannyUnlocked = applyDoorsToNavGrid(baseGrid, doorsUnlocked, 'granny');
    const survivorUnlocked = applyDoorsToNavGrid(baseGrid, doorsUnlocked, 'survivor');
    assert.ok(
      findPath(grannyUnlocked, { x: -9, z: 0 }, apartment.exitZone.position, true).length > 0,
      'Granny must reach exit once unlocked and opened',
    );
    assert.ok(
      findPath(survivorUnlocked, { x: -9, z: 0 }, apartment.exitZone.position, true).length > 0,
      'Survivor must reach exit once unlocked and opened',
    );
  });
});

describe('Seeded item placement & respawn helper', () => {
  it('places items deterministically for the same seed and shuffles across seeds', () => {
    for (const map of MAP_LIST) {
      const a = placeItemsDeterministically(map, 12345);
      const b = placeItemsDeterministically(map, 12345);
      assert.deepEqual(a, b, `${map.id}: identical seed must produce identical item placement`);
      assert.equal(a.length, map.itemPool.length, `${map.id}: all pool items must be placed`);

      const uniqueSlots = new Set(a.map((item) => item.slotId));
      assert.equal(uniqueSlots.size, a.length, `${map.id}: each item must occupy a distinct slot`);
    }

    const apt = MAP_LIST.find((m) => m.id === 'apartment');
    assert.ok(apt);
    const placements = new Set();
    for (let seed = 1; seed <= 12; seed += 1) {
      const p = placeItemsDeterministically(apt, seed);
      placements.add(p.map((x) => x.slotId).join(','));
    }
    assert.ok(placements.size > 1, 'Different seeds should shuffle item slot assignments');
  });

  it('picks spawn point farthest from Granny', () => {
    const apt = MAP_LIST.find((m) => m.id === 'apartment');
    assert.ok(apt);
    const res = pickFarthestSpawnPoint(apt.spawnPoints, { x: 10, z: -8 });
    assert.ok(res.spawn.x < 0 && res.spawn.z > 0, `Expected SW spawn farthest from NE, got ${JSON.stringify(res.spawn)}`);
  });
});

describe('Objective chain & reachability validation across all 4 maps', () => {
  it('validates every item slot, station, door, and exit is completable without softlocks', () => {
    for (const map of MAP_LIST) {
      const baseGrid = getMapNavGrid(map.id);
      const origin = map.spawnPoints[0];
      assert.ok(origin);

      // Model unlocked-doors passable (survivors can open any unlocked closed door).
      const lockedOnly = map.doors.map((door) => ({
        door,
        state: door.initialState === 'locked' ? 'locked' : 'open',
      }));
      const preUnlockGrid = applyDoorsToNavGrid(baseGrid, lockedOnly, 'survivor');

      // 1. Exit zone MUST be sealed while exit door is locked.
      const blockedExitPath = findPath(preUnlockGrid, origin, map.exitZone.position, true);
      assert.equal(
        blockedExitPath.length,
        0,
        `${map.id}: exit zone must be physically blocked by locked exit door`,
      );

      // 2. Every item slot must be reachable before unlocking any locked doors (no key trapped behind its own lock).
      for (const slot of map.itemSlots) {
        const path = findPath(preUnlockGrid, origin, slot.position, true);
        assert.ok(
          path.length > 0,
          `${map.id}: itemSlot ${slot.id} is unreachable before unlocking exit`,
        );
      }

      // 3. Every objective station must be reachable (or near-reachable within interact range).
      for (const station of map.objectiveStations) {
        const path = findPath(preUnlockGrid, origin, station.position, true);
        assert.ok(
          path.length > 0,
          `${map.id}: station ${station.id} is unreachable`,
        );
        const end = path[path.length - 1];
        assert.ok(
          Math.hypot(end.x - station.position.x, end.z - station.position.z) <= 2.1,
          `${map.id}: station ${station.id} approach point too far (${end.x}, ${end.z})`,
        );
      }

      // 4. Objective chain references valid stations, doors, items, and exitZone.
      assert.ok(map.objectiveChain.length >= 3, `${map.id}: objective chain should have steps`);
      const stepIds = new Set(map.objectiveChain.map((s) => s.id));
      for (const step of map.objectiveChain) {
        if (step.requiresStepId) {
          assert.ok(
            stepIds.has(step.requiresStepId),
            `${map.id}: step ${step.id} references unknown requiresStepId ${step.requiresStepId}`,
          );
        }
        if (step.kind === 'use_item_at_station') {
          assert.ok(
            map.objectiveStations.some((st) => st.id === step.targetId),
            `${map.id}: step ${step.id} references unknown station ${step.targetId}`,
          );
        } else if (step.kind === 'unlock_door') {
          assert.ok(
            map.doors.some((d) => d.id === step.targetId),
            `${map.id}: step ${step.id} references unknown door ${step.targetId}`,
          );
        } else if (step.kind === 'reach_exit') {
          assert.equal(step.targetId, map.exitZone.id);
        } else if (step.kind === 'collect_item') {
          assert.ok(
            map.itemPool.some((it) => it.id === step.targetId),
            `${map.id}: step ${step.id} references unknown item ${step.targetId}`,
          );
        }
      }

      // 5. After unlocking & opening the exit door, spawn must reach the exit zone.
      const allOpen = map.doors.map((door) => ({ door, state: 'open' }));
      const postUnlockGrid = applyDoorsToNavGrid(baseGrid, allOpen, 'survivor');
      const exitPath = findPath(postUnlockGrid, origin, map.exitZone.position, true);
      assert.ok(exitPath.length > 0, `${map.id}: exit zone unreachable even after opening all doors`);
    }
  });
});

describe('A* pathfinding and smoothing across all 4 maps', () => {
  it('connects every spawn point and every granny waypoint on all maps', () => {
    for (const map of MAP_LIST) {
      const grid = getMapNavGrid(map.id);

      for (const [i, from] of map.spawnPoints.entries()) {
        const toGranny = findPath(grid, from, map.grannySpawn, true);
        assert.ok(
          toGranny.length > 0,
          `${map.id}: spawnPoints[${i}] cannot reach grannySpawn`,
        );

        let prev = from;
        for (const step of toGranny) {
          assert.ok(
            hasWalkableLine(grid, prev, step),
            `${map.id}: smoothed segment (${prev.x},${prev.z})->(${step.x},${step.z}) clips blocked cell`,
          );
          prev = step;
        }
      }

      for (const [i, wp] of map.grannyWaypoints.entries()) {
        const fromSpawn = findPath(grid, map.grannySpawn, wp, true);
        assert.ok(
          fromSpawn.length > 0,
          `${map.id}: grannySpawn cannot reach grannyWaypoints[${i}]`,
        );
        const nextWp = map.grannyWaypoints[(i + 1) % map.grannyWaypoints.length];
        const hop = findPath(grid, wp, nextWp, true);
        assert.ok(
          hop.length > 0,
          `${map.id}: grannyWaypoints[${i}] cannot reach next waypoint`,
        );
      }
    }
  });

  it('reduces waypoint count via path smoothing compared to raw A*', () => {
    const grid = getMapNavGrid('forest');
    const raw = findPath(grid, { x: -10, z: 10 }, { x: 10, z: 10 }, false);
    const smoothed = findPath(grid, { x: -10, z: 10 }, { x: 10, z: 10 }, true);
    assert.ok(raw.length > 5, 'Expected multi-cell raw A* path');
    assert.ok(smoothed.length < raw.length, 'Expected smoothing to prune redundant nodes');
    assert.equal(smoothed.length, 1, 'Open straight line should smooth to just the goal');
  });

  it('returns empty path cleanly when enclosed box isolates goal', () => {
    const synthetic = {
      ...MAP_LIST[0],
      id: 'apartment',
      bounds: { minX: -5, maxX: 5, minZ: -5, maxZ: 5 },
      boxes: [
        {
          id: 'wall-split',
          position: { x: 0, y: 2, z: 0 },
          size: { x: 0.6, y: 3, z: 10 },
          colorHex: 0xffffff,
          collidable: true,
          tag: 'wall',
        },
      ],
    };
    const grid = buildNavGrid(synthetic);
    const path = findPath(grid, { x: -3, z: 0 }, { x: 3, z: 0 }, true);
    assert.equal(path.length, 0);
  });
});

describe('2D wall raycast occlusion', () => {
  it('counts wall intersections accurately for LOS and sound attenuation', () => {
    const apartment = MAP_LIST.find((m) => m.id === 'apartment');
    assert.ok(apartment);

    assert.equal(
      countWallIntersections({ x: -10, z: 0 }, { x: 10, z: 0 }, apartment.boxes),
      0,
    );
    assert.equal(
      hasLineOfSight({ x: -10, z: 0 }, { x: 10, z: 0 }, apartment.boxes),
      true,
    );

    const wallsCrossed = countWallIntersections(
      { x: -5.5, z: -6 },
      { x: -5.5, z: 6 },
      apartment.boxes,
    );
    assert.equal(wallsCrossed, 2);
    assert.equal(
      hasLineOfSight({ x: -5.5, z: -6 }, { x: -5.5, z: 6 }, apartment.boxes),
      false,
    );
  });
});

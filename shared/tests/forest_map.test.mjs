import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import {
  DOOR_OPEN_ANGLE_RAD,
  applyDoorsToNavGrid,
  buildSpatialColliderHash,
  computeOcclusionAndAttenuation,
  countWallIntersections,
  findPath,
  getMapCoarseNavGrid,
  getMapConfig,
  getMapNavGrid,
  getSurfaceForMap,
  hasLineOfSight,
  isWorldWalkable,
  resolveCircleCollisions,
} from '../dist/index.js';

const FOREST_ZONES = [
  { id: 'starting_clearing', minX: -10, maxX: 10, minZ: 15, maxZ: 31 },
  { id: 'ranger_shack', minX: -5, maxX: 5, minZ: -4, maxZ: 4 },
  { id: 'dirt_trail_loop', minX: -24, maxX: 24, minZ: 18, maxZ: 22 },
  { id: 'campsite', minX: 18, maxX: 31, minZ: 10, maxZ: 24 },
  { id: 'stone_ruins', minX: -30, maxX: -15, minZ: -29, maxZ: -17 },
  { id: 'pond_edge', minX: 14, maxX: 20, minZ: -25, maxZ: -17 },
  { id: 'thick_dark_woods', minX: -30, maxX: -15, minZ: -2, maxZ: 15 },
];

describe('Milestone 8b — Blackpine Clearing (Forest) Map Verification', () => {
  const forest = getMapConfig('forest');
  const baseGrid = getMapNavGrid('forest');
  const coarseGrid = getMapCoarseNavGrid('forest');
  const hash = buildSpatialColliderHash(forest.boxes);

  it('uses an 80x80m map, caps dynamic point lights at <= 5, and defines all 5 themed hiding spot kinds', () => {
    assert.equal(forest.bounds.maxX - forest.bounds.minX, 80);
    assert.equal(forest.bounds.maxZ - forest.bounds.minZ, 80);
    assert.equal(baseGrid.cols, 160);
    assert.equal(baseGrid.rows, 160);
    assert.equal(coarseGrid.cols, 80);
    assert.equal(coarseGrid.rows, 80);
    assert.ok(
      forest.lighting.accentLights.length <= 5,
      `Expected <= 5 dynamic lights, found ${forest.lighting.accentLights.length}`,
    );

    const kinds = new Set(forest.hidingSpots.map((s) => s.kind));
    for (const expected of ['bush', 'hollow_log', 'closet', 'tent', 'dumpster']) {
      assert.ok(kinds.has(expected), `Missing hiding spot kind: ${expected}`);
    }
    assert.ok(DOOR_OPEN_ANGLE_RAD > 0);
  });

  it('ensures tree trunks do NOT attenuate sound, walls DO attenuate sound, and LOS works through trunk gaps', () => {
    const trunks = forest.boxes.filter((b) => b.id.startsWith('pine-trunk-') || b.id.startsWith('bare-trunk-'));
    const bushes = forest.boxes.filter((b) => b.id.startsWith('sight-bush-'));
    assert.ok(trunks.length >= 60, `Expected dense forest trunks (>=60), got ${trunks.length}`);
    assert.ok(bushes.length >= 20, `Expected sight-blocking bushes (>=20), got ${bushes.length}`);

    // Directly shoot a ray through a real pine trunk's center.
    const trunk = trunks[0];
    const tA = { x: trunk.position.x - 4, z: trunk.position.z };
    const tB = { x: trunk.position.x + 4, z: trunk.position.z };
    assert.equal(
      hasLineOfSight(tA, tB, forest.boxes, undefined, hash),
      false,
      'Trunk AABB must block line of sight when hit directly',
    );
    assert.equal(
      countWallIntersections(tA, tB, forest.boxes, undefined, 'sound', hash),
      0,
      'Tree trunk must NOT attenuate sound',
    );

    // Line of sight passes cleanly through a gap just past a trunk's 0.5m AABB (unless hitting another trunk/bush).
    const isolatedA = { x: trunk.position.x - 1.2, z: trunk.position.z + 0.9 };
    const isolatedB = { x: trunk.position.x + 1.2, z: trunk.position.z + 0.9 };
    assert.equal(
      countWallIntersections(isolatedA, isolatedB, [trunk], undefined, 'sight'),
      0,
      'Ray missing the 0.5m trunk AABB must pass through the gap',
    );

    // Dense bush blocks sight but NOT sound or movement.
    const bush = bushes[0];
    const bA = { x: bush.position.x - 2.0, z: bush.position.z };
    const bB = { x: bush.position.x + 2.0, z: bush.position.z };
    assert.equal(bush.collidable, false);
    assert.equal(hasLineOfSight(bA, bB, [bush]), false, 'Dense bush must block line of sight');
    assert.equal(countWallIntersections(bA, bB, [bush], undefined, 'sound'), 0, 'Dense bush must NOT block sound');

    // Ranger shack wall DOES attenuate sound!
    const shackWallOcc = computeOcclusionAndAttenuation(
      { x: 0, z: 0 },
      { x: 9, z: 0 },
      forest.boxes,
      30,
      hash,
    );
    assert.ok(shackWallOcc.wallCount >= 1, 'Shack east wall must attenuate sound');
    assert.ok(shackWallOcc.lowpassCutoffHz < 5000, 'Shack wall must muffle lowpass cutoff');

    // SpatialColliderHash matches brute-force collision resolution on forest trunks.
    const probe = { x: trunk.position.x + 0.35, z: trunk.position.z };
    const brute = resolveCircleCollisions(probe, 0.36, forest.bounds, forest.boxes);
    const fast = resolveCircleCollisions(probe, 0.36, forest.bounds, forest.boxes, hash);
    assert.ok(Math.hypot(brute.x - fast.x, brute.z - fast.z) < 1e-6, 'Spatial hash collision mismatch');
  });

  it('reaches every spawn, item slot, station, hiding spot, and exit given door rules', () => {
    const initialDoors = forest.doors.map((door) => ({ door, state: door.initialState }));
    const lockedGrid = applyDoorsToNavGrid(baseGrid, initialDoors, 'survivor');
    const origin = forest.spawnPoints[0];

    for (const sp of forest.spawnPoints) {
      assert.ok(isWorldWalkable(baseGrid, sp.x, sp.z), `Spawn (${sp.x},${sp.z}) blocked`);
      assert.ok(findPath(lockedGrid, origin, sp, true).length > 0, `Spawn (${sp.x},${sp.z}) unreachable`);
    }
    for (const slot of forest.itemSlots) {
      assert.ok(isWorldWalkable(baseGrid, slot.position.x, slot.position.z), `Slot ${slot.id} blocked`);
      assert.ok(findPath(lockedGrid, origin, slot.position, true).length > 0, `Slot ${slot.id} unreachable`);
    }
    for (const spot of forest.hidingSpots) {
      assert.ok(isWorldWalkable(baseGrid, spot.entryPosition.x, spot.entryPosition.z), `Spot ${spot.id} entry blocked`);
      assert.ok(findPath(lockedGrid, origin, spot.entryPosition, true).length > 0, `Spot ${spot.id} entry unreachable`);
    }
    for (const st of forest.objectiveStations) {
      const p = findPath(lockedGrid, origin, st.position, true);
      assert.ok(p.length > 0, `Station ${st.id} unreachable`);
      const end = p[p.length - 1];
      assert.ok(Math.hypot(end.x - st.position.x, end.z - st.position.z) <= 2.2, `Station ${st.id} too far`);
    }

    // Exit must stay sealed while locked and become reachable once unlocked/opened.
    assert.equal(findPath(lockedGrid, origin, forest.exitZone.position, true).length, 0);
    const openGrid = applyDoorsToNavGrid(
      baseGrid,
      forest.doors.map((door) => ({ door, state: 'open' })),
      'survivor',
    );
    assert.ok(findPath(openGrid, origin, forest.exitZone.position, true).length > 0);
  });

  it('covers every forest zone with Granny waypoints and keeps worst-case A* fast', () => {
    for (const z of FOREST_ZONES) {
      const covered = forest.grannyWaypoints.some(
        (wp) => wp.x >= z.minX && wp.x <= z.maxX && wp.z >= z.minZ && wp.z <= z.maxZ,
      );
      assert.ok(covered, `Granny waypoints do not cover zone: ${z.id}`);
    }

    // Long cross-map diagonal A* benchmark on coarse (1.0 m) & fine (0.5 m) grids.
    const t0 = performance.now();
    const coarsePath = findPath(coarseGrid, { x: -35, z: -35 }, { x: 35, z: 32 }, true);
    const coarseMs = performance.now() - t0;
    assert.ok(coarsePath.length > 0, 'Coarse 1.0m cross-map path must succeed');
    assert.ok(coarseMs < 35, `Coarse A* too slow: ${coarseMs.toFixed(2)} ms`);

    const t1 = performance.now();
    const finePath = findPath(baseGrid, { x: -22, z: -23 }, { x: 0, z: 20 }, true, { allowPartialOnLimit: true });
    const fineMs = performance.now() - t1;
    assert.ok(finePath.length > 0, 'Fine 0.5m path must succeed');
    assert.ok(fineMs < 50, `Fine A* too slow: ${fineMs.toFixed(2)} ms`);
    console.log(`[forest_map] A* worst-case: coarse 1.0m = ${coarseMs.toFixed(2)} ms, fine 0.5m = ${fineMs.toFixed(2)} ms`);
  });

  it('maps forest footstep surfaces accurately for grass, dirt trail, wood shack, dock, and stone ruins', () => {
    assert.equal(getSurfaceForMap('forest', 0, 0), 'wood');
    assert.equal(getSurfaceForMap('forest', 16.0, -21.0), 'wood');
    assert.equal(getSurfaceForMap('forest', -22.0, -23.0), 'stone');
    assert.equal(getSurfaceForMap('forest', 0, 20.0), 'dirt');
    assert.equal(getSurfaceForMap('forest', 22.0, 0), 'dirt');
    assert.equal(getSurfaceForMap('forest', 12, 12), 'grass');
  });
});

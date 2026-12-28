import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import {
  applyDoorsToNavGrid,
  buildNavGrid,
  buildSpatialColliderHash,
  computeOcclusionAndAttenuation,
  findPath,
  getMapConfig,
  getMapNavGrid,
  getSurfaceForMap,
  hasLineOfSight,
  isWorldWalkable,
  sumSoundAttenuation,
} from '../dist/index.js';

const OFFICE_ZONES = [
  { id: 'office_lobby', minX: -25, maxX: -14, minZ: -8, maxZ: 8 },
  { id: 'office_meeting_a', minX: -25, maxX: -14, minZ: -18, maxZ: -8 },
  { id: 'office_break', minX: -25, maxX: -14, minZ: 8, maxZ: 18 },
  { id: 'office_supply', minX: -14, maxX: -5, minZ: 11.5, maxZ: 18 },
  { id: 'office_lounge', minX: -5, maxX: 15, minZ: 11.5, maxZ: 18 },
  { id: 'office_manager_1', minX: -14, maxX: -4, minZ: -18, maxZ: -11.5 },
  { id: 'office_manager_2', minX: -4, maxX: 6, minZ: -18, maxZ: -11.5 },
  { id: 'office_meeting_b', minX: 6, maxX: 15, minZ: -18, maxZ: -11.5 },
  { id: 'office_server', minX: 15, maxX: 25, minZ: -18, maxZ: -4 },
  { id: 'office_restrooms', minX: 15, maxX: 25, minZ: -4, maxZ: 7 },
  { id: 'office_copier', minX: 15, maxX: 25, minZ: 7, maxZ: 18 },
  { id: 'cubicles', minX: -14, maxX: 15, minZ: -11.5, maxZ: 11.5 },
];

describe('Milestone 8c — Northbridge Suite 4F (Office) Map Verification', () => {
  const office = getMapConfig('office');
  const baseGrid = getMapNavGrid('office');
  const hash = buildSpatialColliderHash(office.boxes);

  it('uses a 50x36m floorplan, caps dynamic point lights at <= 5, and defines all 6 themed hiding spot kinds', () => {
    assert.equal(office.bounds.maxX - office.bounds.minX, 50);
    assert.equal(office.bounds.maxZ - office.bounds.minZ, 36);
    assert.equal(baseGrid.cols, 100);
    assert.equal(baseGrid.rows, 72);
    assert.ok(
      office.lighting.accentLights.length <= 5,
      `Expected <= 5 dynamic lights, found ${office.lighting.accentLights.length}`,
    );

    const kinds = new Set(office.hidingSpots.map((s) => s.kind));
    for (const expected of ['desk', 'closet', 'server_cage', 'cabinet', 'locker', 'restroom_stall']) {
      assert.ok(kinds.has(expected), `Missing hiding spot kind: ${expected}`);
    }
  });

  it('enforces collider flags for walls, cubicle partitions, glass walls, and desks', () => {
    const partition = office.boxes.find((b) => b.id === 'cub-part-nc-spine');
    const glass = office.boxes.find((b) => b.id === 'office-glass-meet-a-s');
    const desk = office.boxes.find((b) => b.id === 'cub-desk-nc-nw');
    const realWall = office.boxes.find((b) => b.id === 'office-int-server-s');

    assert.ok(partition && glass && desk && realWall);

    // Cubicle partition: blocks movement & sight, lightly attenuates sound (less than a real wall).
    assert.equal(partition.collidable, true);
    assert.equal(partition.blocksSight, true);
    assert.equal(partition.blocksSound, true);
    assert.ok((partition.soundAttenuation ?? 1) < 1.0);

    const pA = { x: partition.position.x, z: partition.position.z - 2 };
    const pB = { x: partition.position.x, z: partition.position.z + 2 };
    const wA = { x: realWall.position.x, z: realWall.position.z - 2 };
    const wB = { x: realWall.position.x, z: realWall.position.z + 2 };

    assert.equal(hasLineOfSight(pA, pB, [partition]), false, 'Cubicle partition must block sight');
    const partAtten = sumSoundAttenuation(pA, pB, [partition]);
    const wallAtten = sumSoundAttenuation(wA, wB, [realWall]);
    assert.ok(
      partAtten > 0 && partAtten < wallAtten,
      `Expected partition attenuation (${partAtten}) < real wall attenuation (${wallAtten})`,
    );

    const partOcc = computeOcclusionAndAttenuation(pA, pB, [partition], 30);
    const wallOcc = computeOcclusionAndAttenuation(wA, wB, [realWall], 30);
    assert.ok(
      partOcc.lowpassCutoffHz > wallOcc.lowpassCutoffHz,
      `Partition cutoff (${partOcc.lowpassCutoffHz}) must be brighter than wall (${wallOcc.lowpassCutoffHz})`,
    );

    // Glass wall: blocks movement and mostly sound, does NOT block sight.
    assert.equal(glass.collidable, true);
    assert.equal(glass.blocksSight, false);
    assert.equal(glass.blocksSound, true);
    const gA = { x: glass.position.x, z: glass.position.z - 2 };
    const gB = { x: glass.position.x, z: glass.position.z + 2 };
    assert.equal(hasLineOfSight(gA, gB, [glass]), true, 'Glass wall must NOT block sight');
    const glassAtten = sumSoundAttenuation(gA, gB, [glass]);
    assert.ok(glassAtten >= 0.8 && glassAtten <= 1.0, `Expected glass sound attenuation ~0.85, got ${glassAtten}`);

    // Desks: block movement, do NOT block sight or sound.
    assert.equal(desk.collidable, true);
    assert.equal(desk.blocksSight, false);
    assert.equal(desk.blocksSound, false);
    const dA = { x: desk.position.x, z: desk.position.z - 1.5 };
    const dB = { x: desk.position.x, z: desk.position.z + 1.5 };
    assert.equal(hasLineOfSight(dA, dB, [desk]), true, 'Desk must NOT block sight');
    assert.equal(sumSoundAttenuation(dA, dB, [desk]), 0, 'Desk must NOT block sound');

    // Cross-check through SpatialColliderHash on full office map across meeting room A glass.
    assert.equal(
      hasLineOfSight({ x: -19.5, z: -10.0 }, { x: -19.5, z: -5.5 }, office.boxes, undefined, hash),
      true,
      'LOS must pass through Meeting Room A south glass wall in full scene',
    );
    assert.ok(
      sumSoundAttenuation({ x: -19.5, z: -10.0 }, { x: -19.5, z: -5.5 }, office.boxes, undefined, hash) >= 0.8,
      'Sound must attenuate through Meeting Room A glass wall in full scene',
    );
  });

  it('reaches every spawn, item slot, station, hiding spot, and exit given door rules', () => {
    const unlockedOnly = office.doors.map((door) => ({
      door,
      state: door.initialState === 'locked' ? 'locked' : 'open',
    }));
    const lockedGrid = applyDoorsToNavGrid(baseGrid, unlockedOnly, 'survivor');
    const origin = office.spawnPoints[0];

    for (const sp of office.spawnPoints) {
      assert.ok(isWorldWalkable(baseGrid, sp.x, sp.z), `Spawn (${sp.x},${sp.z}) blocked`);
      assert.ok(findPath(lockedGrid, origin, sp, true).length > 0, `Spawn (${sp.x},${sp.z}) unreachable`);
    }
    for (const slot of office.itemSlots) {
      assert.ok(isWorldWalkable(baseGrid, slot.position.x, slot.position.z), `Slot ${slot.id} blocked`);
      assert.ok(findPath(lockedGrid, origin, slot.position, true).length > 0, `Slot ${slot.id} unreachable`);
    }
    for (const spot of office.hidingSpots) {
      assert.ok(isWorldWalkable(baseGrid, spot.entryPosition.x, spot.entryPosition.z), `Spot ${spot.id} entry blocked`);
      assert.ok(findPath(lockedGrid, origin, spot.entryPosition, true).length > 0, `Spot ${spot.id} entry unreachable`);
    }
    for (const st of office.objectiveStations) {
      const p = findPath(lockedGrid, origin, st.position, true);
      assert.ok(p.length > 0, `Station ${st.id} unreachable`);
      const end = p[p.length - 1];
      assert.ok(Math.hypot(end.x - st.position.x, end.z - st.position.z) <= 2.2, `Station ${st.id} too far`);
    }

    // Exit must stay sealed while locked and become reachable once unlocked/opened.
    assert.equal(findPath(lockedGrid, origin, office.exitZone.position, true).length, 0);
    const openGrid = applyDoorsToNavGrid(
      baseGrid,
      office.doors.map((door) => ({ door, state: 'open' })),
      'survivor',
    );
    assert.ok(findPath(openGrid, origin, office.exitZone.position, true).length > 0);
  });

  it('provides >= 3 chase loops (manager link, server 2-door loop, open-plan cross-aisles)', () => {
    const allOpen = office.doors.map((door) => ({
      door,
      state: door.initialState === 'locked' ? 'locked' : 'open',
    }));

    // Loop 1: Blocking central aisle x=0,z=0 still connects lobby to east corridor (north/south perimeter loops).
    const blockedCenter = {
      ...office,
      boxes: [
        ...office.boxes,
        {
          id: 'tmp-block-center',
          position: { x: 0.5, y: 1.5, z: 0 },
          size: { x: 1.0, y: 3.0, z: 4.0 },
          colorHex: 0,
          collidable: true,
        },
      ],
    };
    const centerGrid = applyDoorsToNavGrid(buildNavGrid(blockedCenter), allOpen, 'survivor');
    assert.ok(
      findPath(centerGrid, { x: -12.5, z: 0 }, { x: 13.5, z: 0 }, true).length > 0,
      'Must loop around blocked central aisle',
    );

    // Loop 2: Manager Office 1 & 2 connect directly via office-door-mgr-link.
    const noMgr1Door = allOpen.map((d) =>
      d.door.id === 'office-door-mgr1' ? { ...d, state: 'locked' } : d,
    );
    const mgrGrid = applyDoorsToNavGrid(baseGrid, noMgr1Door, 'survivor');
    assert.ok(
      findPath(mgrGrid, { x: -8.5, z: -14.8 }, { x: 2.0, z: -10.0 }, true).length > 0,
      'Manager Office 1 must loop out through Manager Office 2',
    );

    // Loop 3: Server Room has two independent doors.
    const noServerMain = allOpen.map((d) =>
      d.door.id === 'office-door-server' ? { ...d, state: 'locked' } : d,
    );
    const srvGrid = applyDoorsToNavGrid(baseGrid, noServerMain, 'survivor');
    assert.ok(
      findPath(srvGrid, { x: 19.5, z: -12.5 }, { x: 13.5, z: -6.2 }, true).length > 0,
      'Server Room must loop out through north door when main door is blocked',
    );
  });

  it('covers every office zone with Granny waypoints and keeps worst-case A* fast', () => {
    for (const z of OFFICE_ZONES) {
      const covered = office.grannyWaypoints.some(
        (wp) => wp.x >= z.minX && wp.x <= z.maxX && wp.z >= z.minZ && wp.z <= z.maxZ,
      );
      assert.ok(covered, `Granny waypoints do not cover zone: ${z.id}`);
    }

    const openDoors = office.doors.map((door) => ({
      door,
      state: door.initialState === 'locked' ? 'locked' : 'open',
    }));
    const grid = applyDoorsToNavGrid(baseGrid, openDoors, 'granny');

    // Worst-case diagonal pairs across the 50x36m floorplan
    const pairs = [
      [{ x: -19.5, z: 12.5 }, { x: 19.5, z: -12.5 }],
      [{ x: -19.0, z: -12.5 }, { x: 19.5, z: 12.5 }],
      [{ x: -19.5, z: 4.5 }, { x: 21.2, z: 4.4 }],
    ];
    let worstMs = 0;
    for (const [start, goal] of pairs) {
      const t0 = performance.now();
      const path = findPath(grid, start, goal, true);
      const elapsed = performance.now() - t0;
      if (elapsed > worstMs) worstMs = elapsed;
      assert.ok(path.length > 0, `Path failed: (${start.x},${start.z}) -> (${goal.x},${goal.z})`);
    }
    assert.ok(worstMs < 50, `Office A* too slow: ${worstMs.toFixed(2)} ms`);
    console.log(`[office_map] A* worst-case (100x72 @ 0.5m): ${worstMs.toFixed(2)} ms`);
  });

  it('maps office footstep surfaces accurately for carpet, tile, and raised metal floor', () => {
    assert.equal(getSurfaceForMap('office', 0, 0), 'carpet');
    assert.equal(getSurfaceForMap('office', -8.0, -14.8), 'carpet');
    assert.equal(getSurfaceForMap('office', -18.5, 0), 'tile');
    assert.equal(getSurfaceForMap('office', -18.5, 13.0), 'tile');
    assert.equal(getSurfaceForMap('office', 19.5, 12.5), 'tile');
    assert.equal(getSurfaceForMap('office', 19.5, 1.5), 'tile');
    assert.equal(getSurfaceForMap('office', 19.5, -12.5), 'metal');
  });
});

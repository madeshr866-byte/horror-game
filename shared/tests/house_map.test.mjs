import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyDoorsToNavGrid,
  findPath,
  getMapConfig,
  getMapNavGrid,
  getSurfaceForMap,
  isWorldWalkable,
} from '../dist/index.js';

const HOUSE_INTERIOR_ROOMS = [
  { id: 'foyer', minX: -3.5, maxX: 3.5, minZ: -3.2, maxZ: 10 },
  { id: 'living_room', minX: 3.5, maxX: 10, minZ: -3.2, maxZ: 10 },
  { id: 'dining', minX: -10, maxX: -3.5, minZ: -3.2, maxZ: 10 },
  { id: 'kitchen', minX: -18, maxX: -10, minZ: -3.2, maxZ: 10 },
  { id: 'hallway', minX: -18, maxX: 10, minZ: -6.0, maxZ: -3.2 },
  { id: 'bedroom_1', minX: -18, maxX: -9, minZ: -14, maxZ: -6.0 },
  { id: 'bedroom_2', minX: -9, maxX: -2, minZ: -14, maxZ: -6.0 },
  { id: 'bathroom', minX: -2, maxX: 4, minZ: -14, maxZ: -6.0 },
  { id: 'back_door', minX: 4, maxX: 10, minZ: -14, maxZ: -6.0 },
  { id: 'garage', minX: 10, maxX: 18, minZ: -14, maxZ: 2.0 },
  { id: 'laundry', minX: 10, maxX: 18, minZ: 2.0, maxZ: 10.0 },
];

describe('Milestone 8a — Alderwood Manor (House) Map Verification', () => {
  const house = getMapConfig('house');
  const baseGrid = getMapNavGrid('house');

  it('caps dynamic accent lights at <= 5 and includes all 5 themed hiding spot kinds', () => {
    assert.ok(
      house.lighting.accentLights.length <= 5,
      `Expected <= 5 dynamic point lights, found ${house.lighting.accentLights.length}`,
    );
    const kinds = new Set(house.hidingSpots.map((s) => s.kind));
    for (const expected of ['closet', 'under_bed', 'pantry', 'laundry', 'garage_cabinet']) {
      assert.ok(kinds.has(expected), `Missing hiding spot kind: ${expected}`);
    }
  });

  it('reaches every spawn, item slot, station, hiding spot, and exit given door rules', () => {
    const unlockedOnly = house.doors.map((door) => ({
      door,
      state: door.initialState === 'locked' ? 'locked' : 'open',
    }));
    const preUnlockGrid = applyDoorsToNavGrid(baseGrid, unlockedOnly, 'survivor');
    const origin = house.spawnPoints[0];

    for (const sp of house.spawnPoints) {
      assert.ok(isWorldWalkable(baseGrid, sp.x, sp.z), `Spawn (${sp.x},${sp.z}) blocked`);
      assert.ok(findPath(preUnlockGrid, origin, sp, true).length > 0, `Spawn (${sp.x},${sp.z}) unreachable`);
    }
    for (const slot of house.itemSlots) {
      assert.ok(isWorldWalkable(baseGrid, slot.position.x, slot.position.z), `Slot ${slot.id} blocked`);
      assert.ok(findPath(preUnlockGrid, origin, slot.position, true).length > 0, `Slot ${slot.id} unreachable`);
    }
    for (const spot of house.hidingSpots) {
      assert.ok(
        isWorldWalkable(baseGrid, spot.entryPosition.x, spot.entryPosition.z),
        `Hiding spot ${spot.id} entry blocked`,
      );
      assert.ok(
        findPath(preUnlockGrid, origin, spot.entryPosition, true).length > 0,
        `Hiding spot ${spot.id} entry unreachable`,
      );
    }
    for (const st of house.objectiveStations) {
      const path = findPath(preUnlockGrid, origin, st.position, true);
      assert.ok(path.length > 0, `Station ${st.id} unreachable`);
      const end = path[path.length - 1];
      assert.ok(
        Math.hypot(end.x - st.position.x, end.z - st.position.z) <= 2.1,
        `Station ${st.id} approach point too far`,
      );
    }

    // Exit must be sealed while locked and reachable once unlocked/opened
    assert.equal(findPath(preUnlockGrid, origin, house.exitZone.position, true).length, 0);
    const allOpen = house.doors.map((door) => ({ door, state: 'open' }));
    const openGrid = applyDoorsToNavGrid(baseGrid, allOpen, 'survivor');
    assert.ok(findPath(openGrid, origin, house.exitZone.position, true).length > 0);
  });

  it('covers every interior room with Granny waypoints and preserves chase loops', () => {
    for (const room of HOUSE_INTERIOR_ROOMS) {
      const hit = house.grannyWaypoints.some(
        (wp) =>
          wp.x >= room.minX &&
          wp.x <= room.maxX &&
          wp.z >= room.minZ &&
          wp.z <= room.maxZ,
      );
      assert.ok(hit, `Granny waypoints do not cover room: ${room.id}`);
    }

    // Loop 1: closing Kitchen Hall door must still allow reaching Kitchen via Dining/Foyer!
    const closeKitchenHall = house.doors.map((door) => ({
      door,
      state:
        door.initialState === 'locked' || door.id === 'house-door-kitchen'
          ? 'closed'
          : 'open',
    }));
    const grid1 = applyDoorsToNavGrid(baseGrid, closeKitchenHall, 'survivor');
    assert.ok(
      findPath(grid1, { x: 0, z: 4.5 }, { x: -13.5, z: 0.2 }, true).length > 0,
      'Kitchen must stay reachable through dining archway loop',
    );

    // Loop 2: closing Garage Hall door must still allow reaching Garage via Living Room & Laundry!
    const closeGarageDoor = house.doors.map((door) => ({
      door,
      state:
        door.initialState === 'locked' || door.id === 'house-door-garage'
          ? 'closed'
          : 'open',
    }));
    const grid2 = applyDoorsToNavGrid(baseGrid, closeGarageDoor, 'survivor');
    assert.ok(
      findPath(grid2, { x: 0, z: 4.5 }, { x: 13.7, z: -9.5 }, true).length > 0,
      'Garage must stay reachable through living room & laundry loop',
    );

    // Loop 3: closing Bedroom 1 hall door still reaches Bedroom 1 via Bedroom 2!
    const closeBed1Door = house.doors.map((door) => ({
      door,
      state:
        door.initialState === 'locked' || door.id === 'house-door-bed1'
          ? 'closed'
          : 'open',
    }));
    const grid3 = applyDoorsToNavGrid(baseGrid, closeBed1Door, 'survivor');
    assert.ok(
      findPath(grid3, { x: -5.5, z: -9.5 }, { x: -13.5, z: -9.5 }, true).length > 0,
      'Bedroom 1 must stay reachable through Bedroom 2 loop doorway',
    );
  });

  it('maps house footstep surfaces properly for garage concrete and rugs', () => {
    assert.equal(getSurfaceForMap('house', 14, -5), 'concrete');
    assert.equal(getSurfaceForMap('house', 0, 3.5), 'carpet');
    assert.equal(getSurfaceForMap('house', -6.8, 1.5), 'wood');
  });
});

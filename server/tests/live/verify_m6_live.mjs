import assert from 'node:assert/strict';
import { Client } from 'colyseus.js';
import { PROTOCOL_VERSION, getMapConfig } from '../../../shared/dist/index.js';
import {
  getPortConfig,
  moveBotAlongPath,
  registerNoopHandlers,
  sleep,
  startServer,
  stopServer,
  waitForPhase,
  waitForServer,
} from './helpers.mjs';

const { port, httpUrl, wsUrl } = getPortConfig(2615);

async function testDoorLockLive() {
  console.log('\n--- M6 Live Test 1: Door Lock (locks, blocks survivor, Granny opens, expires after 10s) ---');
  const map = getMapConfig('apartment');
  const closedDoor = map.doors.find((d) => d.initialState === 'closed' && !d.isExit);
  assert.ok(closedDoor, 'Expected closed unlocked door on apartment map');

  const cues = [];
  const cSurv = new Client(wsUrl);
  const cGranny = new Client(wsUrl);

  const rSurv = await cSurv.create('escape_room', {
    mapId: 'apartment',
    grannyMode: 'player',
    maxPlayers: 4,
    playerName: 'DoorSurv',
    seed: 601,
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(rSurv, {
    'game:audioCue': (m) => cues.push(m),
  });
  await sleep(150);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${rSurv.state.roomCode}`)).json();
  const rGranny = await cGranny.joinById(lookup.roomId, {
    playerName: 'DoorGranny',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(rGranny, {
    'game:audioCue': (m) => cues.push(m),
  });
  await sleep(150);

  rSurv.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: rGranny.sessionId });
  rSurv.send('lobby:setReady', { ready: true });
  rGranny.send('lobby:setReady', { ready: true });
  await sleep(150);
  rSurv.send('lobby:startGame', {});
  await waitForPhase(rSurv, 'playing');

  const standZ = closedDoor.position.z < 0 ? closedDoor.position.z + 1.4 : closedDoor.position.z - 1.4;
  let seqG = await moveBotAlongPath(
    rGranny,
    map,
    { x: closedDoor.position.x, z: standZ },
    { stopDist: 1.0, openDoors: false },
  );
  await sleep(150);

  rGranny.send('game:useAbility', { abilityId: 'door_lock', targetDoorId: closedDoor.id });
  await sleep(300);

  const lockedUntil = rSurv.state.doors.get(closedDoor.id)?.lockedByGrannyUntil ?? 0;
  assert.ok(lockedUntil > rSurv.state.serverTime + 5000, 'Expected door locked by Granny for ~10s');
  assert.ok(rGranny.state.grannyAbilities.doorLockReadyAt > rGranny.state.serverTime + 20000);

  await moveBotAlongPath(
    rSurv,
    map,
    { x: closedDoor.position.x + 1.2, z: standZ },
    { stopDist: 1.0, openDoors: false },
  );
  await sleep(150);
  rSurv.send('game:interact', { targetId: closedDoor.id });
  await sleep(250);
  assert.equal(rSurv.state.doors.get(closedDoor.id)?.state, 'closed', 'Survivor blocked by Granny lock');

  rGranny.send('game:interact', { targetId: closedDoor.id });
  await sleep(250);
  assert.equal(rGranny.state.doors.get(closedDoor.id)?.state, 'open', 'Granny can open own locked door');
  await sleep(250);
  rGranny.send('game:interact', { targetId: closedDoor.id });
  await sleep(250);
  assert.equal(rGranny.state.doors.get(closedDoor.id)?.state, 'closed');

  const waitStart = Date.now();
  while (
    (rSurv.state.doors.get(closedDoor.id)?.lockedByGrannyUntil ?? 0) > rSurv.state.serverTime &&
    Date.now() - waitStart < 12000
  ) {
    await sleep(300);
  }
  await sleep(250);
  assert.equal(rSurv.state.doors.get(closedDoor.id)?.lockedByGrannyUntil ?? 0, 0);

  await moveBotAlongPath(
    rGranny,
    map,
    { x: closedDoor.position.x - 4.0, z: 0 },
    { seqStart: seqG, stopDist: 1.0, openDoors: false },
  );
  rSurv.send('game:interact', { targetId: closedDoor.id });
  await sleep(300);
  assert.equal(rSurv.state.doors.get(closedDoor.id)?.state, 'open');
  assert.ok(cues.some((c) => c.soundId === 'door_lock_cast'));

  await rSurv.leave(true);
  await rGranny.leave(true);
  console.log('\nPASSED: ALL M6 DOOR LOCK LIVE TESTS');
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    await testDoorLockLive();
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

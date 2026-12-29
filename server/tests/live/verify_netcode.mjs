import assert from 'node:assert/strict';
import { Client } from 'colyseus.js';
import { PROTOCOL_VERSION } from '../../../shared/dist/index.js';
import {
  getPortConfig,
  registerNoopHandlers,
  sleep,
  startServer,
  stopServer,
  waitForPhase,
  waitForServer,
} from './helpers.mjs';

const { port, httpUrl, wsUrl } = getPortConfig(2610);

async function testAiGrannyMode() {
  console.log('\n--- Testing AI Granny mode ---');
  const c1 = new Client(wsUrl);
  const c2 = new Client(wsUrl);

  const room1 = await c1.create('escape_room', {
    mapId: 'apartment',
    grannyMode: 'ai',
    maxPlayers: 4,
    playerName: 'Alice',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(room1);
  await sleep(200);

  const code = room1.state.roomCode;
  assert.ok(typeof code === 'string' && code.length === 6, 'Expected 6-char room code');

  const lookupRes = await fetch(`${httpUrl}/api/rooms/by-code/${code}`);
  assert.ok(lookupRes.ok, 'Expected room code lookup to return 200');
  const lookup = await lookupRes.json();
  assert.equal(lookup.roomId, room1.roomId, 'Lookup roomId mismatch');

  const room2 = await c2.joinById(lookup.roomId, {
    playerName: 'Bob',
    protocolVersion: PROTOCOL_VERSION,
  });
  let receivedError = null;
  registerNoopHandlers(room1, {
    'room:error': (e) => {
      receivedError = e;
    },
  });
  registerNoopHandlers(room2);
  await sleep(200);
  assert.equal(room1.state.players.size, 2, 'Expected 2 players in room1 state');

  // Start should fail before ready
  room1.send('lobby:startGame', {});
  await sleep(200);
  assert.equal(
    receivedError?.code,
    'NOT_READY',
    `Expected NOT_READY error, got ${JSON.stringify(receivedError)}`,
  );
  assert.equal(room1.state.phase, 'lobby', 'Expected phase to stay lobby');

  room1.send('lobby:setReady', { ready: true });
  room2.send('lobby:setReady', { ready: true });
  await sleep(200);

  room1.send('lobby:startGame', {});
  await waitForPhase(room1, 'playing');
  await waitForPhase(room2, 'playing');

  assert.equal(room1.state.aiGranny.active, true, 'Expected AI Granny active');
  assert.equal(room1.state.players.get(room1.sessionId).role, 'survivor', 'Alice should be survivor');
  assert.equal(room1.state.players.get(room2.sessionId).role, 'survivor', 'Bob should be survivor');

  const p1Start = {
    x: room2.state.players.get(room1.sessionId).x,
    z: room2.state.players.get(room1.sessionId).z,
  };
  const aiStart = {
    x: room2.state.aiGranny.x,
    z: room2.state.aiGranny.z,
  };

  // Send 1.2s of forward input from Alice (yaw=0 -> moves -Z)
  for (let i = 1; i <= 24; i += 1) {
    room1.send('game:input', {
      seq: i,
      moveForward: 1,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: false,
      crouch: false,
    });
    await sleep(50);
  }
  await sleep(250);

  const p1End = {
    x: room2.state.players.get(room1.sessionId).x,
    z: room2.state.players.get(room1.sessionId).z,
  };
  let aiEnd = {
    x: room2.state.aiGranny.x,
    z: room2.state.aiGranny.z,
  };

  // AI Granny starts on waypoint 0 (0.4s initial pause + 1.0s waypoint pause), so wait up to 3.5s for patrol movement.
  const aiWaitEnd = Date.now() + 3500;
  while (
    Math.hypot(aiEnd.x - aiStart.x, aiEnd.z - aiStart.z) <= 1.0 &&
    Date.now() < aiWaitEnd
  ) {
    await sleep(100);
    aiEnd = {
      x: room2.state.aiGranny.x,
      z: room2.state.aiGranny.z,
    };
  }

  const p1Dist = Math.hypot(p1End.x - p1Start.x, p1End.z - p1Start.z);
  const aiDist = Math.hypot(aiEnd.x - aiStart.x, aiEnd.z - aiStart.z);
  console.log('AI mode Alice moved distance:', p1Dist.toFixed(2));
  console.log('AI mode Granny wandered distance:', aiDist.toFixed(2));
  assert.ok(p1Dist > 1.5, `Expected Alice to move >1.5m, got ${p1Dist}`);
  assert.ok(aiDist > 1.0, `Expected AI Granny to wander >1.0m, got ${aiDist}`);

  const tickBefore = room1.state.serverTick;
  await sleep(1000);
  const tickDelta = room1.state.serverTick - tickBefore;
  console.log('Server ticks in 1s:', tickDelta);
  assert.ok(tickDelta >= 15 && tickDelta <= 25, `Expected ~20 ticks/sec, got ${tickDelta}`);

  await room1.leave(true);
  await room2.leave(true);
  console.log('PASS: AI Granny mode');
}

async function testPlayerGrannyMode() {
  console.log('\n--- Testing Player Granny mode (host selects Bob) ---');
  const c1 = new Client(wsUrl);
  const c2 = new Client(wsUrl);

  const room1 = await c1.create('escape_room', {
    mapId: 'forest',
    grannyMode: 'player',
    maxPlayers: 6,
    playerName: 'Alice',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(room1);
  await sleep(200);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${room1.state.roomCode}`)).json();
  const room2 = await c2.joinById(lookup.roomId, {
    playerName: 'Bob',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(room2);
  await sleep(200);

  room1.send('lobby:setGrannySelection', {
    mode: 'host',
    targetSessionId: room2.sessionId,
  });
  room1.send('lobby:setReady', { ready: true });
  room2.send('lobby:setReady', { ready: true });
  await sleep(200);

  assert.equal(room1.state.grannySelectionMode, 'host');
  assert.equal(room1.state.selectedGrannySessionId, room2.sessionId);

  room1.send('lobby:startGame', {});
  await waitForPhase(room1, 'playing');

  assert.equal(room1.state.aiGranny.active, false, 'Expected AI Granny inactive in player mode');
  const aliceState = room1.state.players.get(room1.sessionId);
  const bobState = room1.state.players.get(room2.sessionId);
  assert.equal(aliceState.role, 'survivor');
  assert.equal(bobState.role, 'granny');
  assert.notEqual(bobState.colorHex, aliceState.colorHex);

  const bobStart = { x: bobState.x, z: bobState.z };
  const aliceStart = { x: aliceState.x, z: aliceState.z };

  // Both have clear open floor ahead: Alice moves -Z from (-7, 26) into clearing;
  // Bob moves +Z from (-22, -23) through the south ruins archway.
  for (let i = 1; i <= 20; i += 1) {
    room1.send('game:input', {
      seq: i,
      moveForward: 1,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: true,
      crouch: false,
    });
    room2.send('game:input', {
      seq: i,
      moveForward: 1,
      moveRight: 0,
      yaw: Math.PI,
      pitch: 0,
      sprint: false,
      crouch: false,
    });
    await sleep(50);
  }
  await sleep(250);

  const bobSeenByAlice = room1.state.players.get(room2.sessionId);
  const aliceSeenByBob = room2.state.players.get(room1.sessionId);
  const bobDist = Math.hypot(bobSeenByAlice.x - bobStart.x, bobSeenByAlice.z - bobStart.z);
  const aliceDist = Math.hypot(aliceSeenByBob.x - aliceStart.x, aliceSeenByBob.z - aliceStart.z);
  console.log('Player Granny moved:', bobDist.toFixed(2), '| Survivor moved:', aliceDist.toFixed(2));
  assert.ok(bobDist > 1.5, `Expected Player Granny to move >1.5m, got ${bobDist}`);
  assert.ok(aliceDist > 1.5, `Expected Survivor to move >1.5m, got ${aliceDist}`);
  assert.ok(aliceDist > bobDist, 'Expected sprinting Survivor (5.5 m/s) to outpace Granny (4.5 m/s)');

  room1.send('lobby:returnToLobby', {});
  await waitForPhase(room2, 'lobby');

  await room1.leave(true);
  await room2.leave(true);
  console.log('PASS: Player Granny mode');
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    await testAiGrannyMode();
    await testPlayerGrannyMode();
    console.log('\nPASSED: ALL MULTIPLAYER NETCODE TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

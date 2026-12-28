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
  yawTo,
} from './helpers.mjs';

const { port, httpUrl, wsUrl } = getPortConfig(2612);

async function testFullEscapeAndHidingReveal() {
  console.log('\n--- Live Colyseus M3 (Apartment): full chain escape + hiding reveal + door slam ---');
  const map = getMapConfig('apartment');

  const cEscaper = new Client(wsUrl);
  const cHider = new Client(wsUrl);
  const cGranny = new Client(wsUrl);

  const rEscaper = await cEscaper.create('escape_room', {
    mapId: 'apartment',
    grannyMode: 'player',
    maxPlayers: 4,
    playerName: 'EscaperBot',
    seed: 42,
    protocolVersion: PROTOCOL_VERSION,
  });
  const caughtEvents = [];
  const escapedEvents = [];
  let matchEnded = null;

  registerNoopHandlers(rEscaper, {
    'game:playerEscaped': (p) => escapedEvents.push(p),
    'game:playerCaught': (p) => caughtEvents.push(p),
    'game:matchEnded': (p) => {
      matchEnded = p;
    },
  });
  await sleep(150);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${rEscaper.state.roomCode}`)).json();
  const rHider = await cHider.joinById(lookup.roomId, {
    playerName: 'HiderBot',
    protocolVersion: PROTOCOL_VERSION,
  });
  const rGranny = await cGranny.joinById(lookup.roomId, {
    playerName: 'GrannyBot',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(rHider);
  registerNoopHandlers(rGranny);
  await sleep(200);

  rEscaper.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: rGranny.sessionId });
  rEscaper.send('lobby:setReady', { ready: true });
  rHider.send('lobby:setReady', { ready: true });
  rGranny.send('lobby:setReady', { ready: true });
  await sleep(150);
  rEscaper.send('lobby:startGame', {});
  await waitForPhase(rEscaper, 'playing');

  assert.equal(rEscaper.state.seed, 42);

  const findWorldItemBy = (pred) => {
    for (const [, item] of rEscaper.state.worldItems.entries()) {
      if (pred(item)) return item;
    }
    return null;
  };

  let seqEsc = 1;
  let seqHide = 1;
  let seqGra = 1;

  // 1. Escaper collects 2 fuses and delivers both to Breaker Box
  const fusePanel = map.objectiveStations.find((s) => s.id === 'apt-fuse-panel');
  for (let i = 0; i < 2; i += 1) {
    const fuse = findWorldItemBy((it) => it.kind === 'fuse');
    assert.ok(fuse, `Fuse ${i + 1} missing on apartment map`);
    seqEsc = await moveBotAlongPath(rEscaper, map, { x: fuse.x, z: fuse.z }, { seqStart: seqEsc, stopDist: 1.2 });
    rEscaper.send('game:interact', { targetId: fuse.id });
    await sleep(220);
    seqEsc = await moveBotAlongPath(rEscaper, map, { x: fusePanel.position.x - 1.1, z: fusePanel.position.z }, { seqStart: seqEsc, stopDist: 1.1 });
    rEscaper.send('game:interact', { targetId: fusePanel.id });
    await sleep(240);
  }
  assert.ok(Array.from(rEscaper.state.completedStepIds).includes('apt-step-power'));

  // 2. Escaper resets Security Relay
  const relay = map.objectiveStations.find((s) => s.id === 'apt-relay-panel');
  seqEsc = await moveBotAlongPath(rEscaper, map, { x: relay.position.x + 1.1, z: relay.position.z }, { seqStart: seqEsc, stopDist: 1.0 });
  rEscaper.send('game:interact', { targetId: relay.id });
  await sleep(240);
  assert.ok(Array.from(rEscaper.state.completedStepIds).includes('apt-step-relay'));

  // 3. Granny cannot open locked exit door
  rGranny.send('game:interact', { targetId: 'apt-door-exit' });
  await sleep(150);
  assert.equal(rEscaper.state.doors.get('apt-door-exit').state, 'locked');

  // 4. Escaper picks up Stairwell Key, unlocks & escapes (verifying 1 s debounce)
  const exitKey = findWorldItemBy((it) => it.kind === 'key' && it.keyId === 'apt-exit-key');
  assert.ok(exitKey, 'Stairwell Key missing on apartment map');
  seqEsc = await moveBotAlongPath(rEscaper, map, { x: exitKey.x, z: exitKey.z }, { seqStart: seqEsc, stopDist: 1.2 });
  rEscaper.send('game:interact', { targetId: exitKey.id });
  await sleep(220);

  const exitDoor = map.doors.find((d) => d.id === 'apt-door-exit');
  seqEsc = await moveBotAlongPath(rEscaper, map, { x: exitDoor.position.x + 1.1, z: exitDoor.position.z }, { seqStart: seqEsc, stopDist: 1.0 });
  rEscaper.send('game:interact', { targetId: exitDoor.id });
  await sleep(220);
  rEscaper.send('game:interact', { targetId: exitDoor.id }); // debounce check
  await sleep(200);
  assert.equal(rEscaper.state.doors.get(exitDoor.id).state, 'open');

  seqEsc = await moveBotAlongPath(rEscaper, map, map.exitZone.position, { seqStart: seqEsc, stopDist: 0.7 });
  await sleep(280);
  assert.equal(rEscaper.state.players.get(rEscaper.sessionId).status, 'escaped');
  assert.equal(escapedEvents.length, 1);
  console.log('PASS: Apartment full objective chain escape');

  // 5. Hiding spot reveal catch (Master Bed)
  const spot = map.hidingSpots.find((s) => s.id === 'apt-hide-bed-mb');
  assert.ok(spot);
  seqHide = await moveBotAlongPath(rHider, map, spot.entryPosition, { seqStart: seqHide, stopDist: 0.95 });
  rHider.send('game:interact', { targetId: spot.id });
  await sleep(220);
  assert.equal(rHider.state.players.get(rHider.sessionId).hidingSpotId, spot.id);

  seqGra = await moveBotAlongPath(rGranny, map, spot.entryPosition, { seqStart: seqGra, stopDist: 0.8 });
  const gMe = rGranny.state.players.get(rGranny.sessionId);
  const faceYaw = yawTo({ x: gMe.x, z: gMe.z }, spot.hiddenPosition);
  for (let i = 0; i < 4; i += 1) {
    rGranny.send('game:input', {
      seq: seqGra++,
      moveForward: 0,
      moveRight: 0,
      yaw: faceYaw,
      pitch: 0,
      sprint: false,
      crouch: false,
    });
    await sleep(50);
  }
  await sleep(800);
  assert.equal(rHider.state.players.get(rHider.sessionId).hidingSpotId, spot.id, 'Must stay hidden before 2s reveal');
  await sleep(1650);
  assert.equal(caughtEvents.length, 1);
  assert.equal(caughtEvents[0].fromHidingSpotId, spot.id);
  assert.equal(rHider.state.players.get(rHider.sessionId).hidingSpotId, '');
  console.log('PASS: Apartment hiding spot 1.5m/2s reveal catch');

  // 6. Player Granny door open/slam on apt-door-s2 (Kitchen Door)
  const doorS2 = map.doors.find((d) => d.id === 'apt-door-s2');
  seqGra = await moveBotAlongPath(rGranny, map, { x: doorS2.position.x, z: doorS2.position.z - 1.2 }, { seqStart: seqGra, stopDist: 1.0 });
  if (rGranny.state.doors.get(doorS2.id).state === 'closed') {
    rGranny.send('game:interact', { targetId: doorS2.id, slam: false });
    await sleep(220);
    assert.equal(rGranny.state.doors.get(doorS2.id).state, 'open');
  }
  rGranny.send('game:interact', { targetId: doorS2.id, slam: true });
  await sleep(220);
  assert.equal(rGranny.state.doors.get(doorS2.id).state, 'closed');
  assert.equal(rGranny.state.doors.get(doorS2.id).slammed, true);
  rGranny.send('game:interact', { targetId: doorS2.id, slam: false });
  await sleep(220);
  assert.equal(rGranny.state.doors.get(doorS2.id).state, 'open');
  console.log('PASS: Door open/slam');

  // Leaving remaining survivor ends match with SURVIVORS ESCAPE
  await rHider.leave(true);
  await waitForPhase(rEscaper, 'ended', 5000);
  assert.equal(rEscaper.state.winner, 'survivors');
  assert.equal(matchEnded?.winner, 'survivors');

  await rEscaper.leave(true);
  await rGranny.leave(true);
  console.log('\nPASSED: ALL LIVE MILESTONE 3 TESTS');
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    await testFullEscapeAndHidingReveal();
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

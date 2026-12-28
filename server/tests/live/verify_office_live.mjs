/**
 * Live Colyseus integration test for Northbridge Suite 4F (office):
 *   1. HiderBot hides under office-hide-desk, Player Granny arrives & stares -> reveals & catches HiderBot.
 *   2. EscaperBot completes the entire objective chain (2 batteries -> server terminal ->
 *      security console -> elevator keycard -> unlock service elevator + verify 1 s debounce ->
 *      escape via office-exit-zone).
 */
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

const { port, httpUrl, wsUrl } = getPortConfig(2623);

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    const map = getMapConfig('office');

    const cGranny = new Client(wsUrl);
    const cEscaper = new Client(wsUrl);
    const cHider = new Client(wsUrl);

    const grannyRoom = await cGranny.create('escape_room', {
      playerName: 'GrannyBot',
      mapId: 'office',
      grannyMode: 'player',
      maxPlayers: 4,
      protocolVersion: PROTOCOL_VERSION,
    });
    const escaperRoom = await cEscaper.joinById(grannyRoom.roomId, {
      playerName: 'EscaperBot',
      protocolVersion: PROTOCOL_VERSION,
    });
    const hiderRoom = await cHider.joinById(grannyRoom.roomId, {
      playerName: 'HiderBot',
      protocolVersion: PROTOCOL_VERSION,
    });

    let revealedEvent = null;
    registerNoopHandlers(grannyRoom);
    registerNoopHandlers(escaperRoom);
    registerNoopHandlers(hiderRoom, {
      'game:playerCaught': (msg) => {
        if (msg.fromHidingSpotId) revealedEvent = msg;
      },
    });

    await sleep(180);
    grannyRoom.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: grannyRoom.sessionId });
    await sleep(100);
    grannyRoom.send('lobby:setReady', { ready: true });
    escaperRoom.send('lobby:setReady', { ready: true });
    hiderRoom.send('lobby:setReady', { ready: true });
    await sleep(120);
    grannyRoom.send('lobby:startGame', {});
    await waitForPhase(grannyRoom, 'playing');

    // Part 1: HiderBot hides under office-hide-desk
    const desk = map.hidingSpots.find((s) => s.id === 'office-hide-desk');
    assert.ok(desk);
    await moveBotAlongPath(hiderRoom, map, desk.entryPosition, { stopDist: 1.0, maxMs: 28000 });
    hiderRoom.send('game:interact', { targetId: desk.id });
    await sleep(250);
    assert.equal(hiderRoom.state.players.get(hiderRoom.sessionId)?.hidingSpotId, desk.id);

    let gSeq = await moveBotAlongPath(grannyRoom, map, desk.entryPosition, { stopDist: 0.9, maxMs: 32000 });
    const gMe = grannyRoom.state.players.get(grannyRoom.sessionId);
    const stareYaw = yawTo({ x: gMe.x, z: gMe.z }, desk.hiddenPosition);
    for (let i = 0; i < 45; i += 1) {
      grannyRoom.send('game:input', {
        seq: gSeq++,
        moveForward: 0,
        moveRight: 0,
        yaw: stareYaw,
        pitch: 0,
        sprint: false,
        crouch: false,
      });
      if (revealedEvent) break;
      await sleep(75);
    }
    assert.ok(revealedEvent, 'Expected Granny to reveal & catch HiderBot under office-hide-desk');
    console.log('PASS HIDER: Revealed & caught under office-hide-desk');

    // Park Granny in Copier Room
    await moveBotAlongPath(grannyRoom, map, { x: 19.5, z: 12.5 }, { seqStart: gSeq, stopDist: 1.2, maxMs: 30000 });

    // Part 2: EscaperBot completes full office objective chain
    const findWorldItemBy = (pred) => {
      for (const [, item] of escaperRoom.state.worldItems.entries()) {
        if (pred(item)) return item;
      }
      return null;
    };

    const serverTerm = map.objectiveStations.find((s) => s.id === 'office-server-term');
    let eSeq = 1;
    for (let b = 0; b < 2; b += 1) {
      const bat = findWorldItemBy((it) => it.kind === 'battery');
      assert.ok(bat, `Battery ${b + 1} missing`);
      eSeq = await moveBotAlongPath(escaperRoom, map, { x: bat.x, z: bat.z }, { seqStart: eSeq, stopDist: 1.3, maxMs: 32000 });
      escaperRoom.send('game:interact', { targetId: bat.id });
      await sleep(240);
      eSeq = await moveBotAlongPath(
        escaperRoom,
        map,
        { x: serverTerm.position.x - 1.2, z: serverTerm.position.z },
        { seqStart: eSeq, stopDist: 1.1, maxMs: 32000 },
      );
      escaperRoom.send('game:interact', { targetId: serverTerm.id });
      await sleep(280);
    }
    assert.ok(Array.from(escaperRoom.state.completedStepIds).includes('office-step-power'));

    const secConsole = map.objectiveStations.find((s) => s.id === 'office-sec-console');
    eSeq = await moveBotAlongPath(
      escaperRoom,
      map,
      { x: secConsole.position.x, z: secConsole.position.z + 1.2 },
      { seqStart: eSeq, stopDist: 1.0, maxMs: 32000 },
    );
    escaperRoom.send('game:interact', { targetId: secConsole.id });
    await sleep(260);
    assert.ok(Array.from(escaperRoom.state.completedStepIds).includes('office-step-console'));

    const key = findWorldItemBy((it) => it.kind === 'key' && it.keyId === 'office-exit-key');
    assert.ok(key, 'Elevator Keycard missing');
    eSeq = await moveBotAlongPath(escaperRoom, map, { x: key.x, z: key.z }, { seqStart: eSeq, stopDist: 1.3, maxMs: 32000 });
    escaperRoom.send('game:interact', { targetId: key.id });
    await sleep(240);

    const exitDoor = map.doors.find((d) => d.id === 'office-door-exit');
    eSeq = await moveBotAlongPath(
      escaperRoom,
      map,
      { x: exitDoor.position.x + 1.3, z: exitDoor.position.z },
      { seqStart: eSeq, stopDist: 1.0, maxMs: 32000 },
    );
    escaperRoom.send('game:interact', { targetId: exitDoor.id });
    await sleep(220);
    assert.equal(escaperRoom.state.doors.get(exitDoor.id)?.state, 'open');
    escaperRoom.send('game:interact', { targetId: exitDoor.id }); // debounce check
    await sleep(220);
    assert.equal(escaperRoom.state.doors.get(exitDoor.id)?.state, 'open');

    eSeq = await moveBotAlongPath(escaperRoom, map, map.exitZone.position, { seqStart: eSeq, stopDist: 0.7 });
    await sleep(300);
    assert.equal(escaperRoom.state.players.get(escaperRoom.sessionId)?.status, 'escaped');

    await grannyRoom.leave(true);
    await escaperRoom.leave(true);
    await hiderRoom.leave(true);
    console.log('\nPASSED: ALL OFFICE LIVE BOT TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error('OFFICE LIVE TEST FAILED:', err);
  process.exit(1);
});

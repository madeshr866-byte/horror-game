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

const { port, httpUrl, wsUrl } = getPortConfig(2619);

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    const map = getMapConfig('house');

    const grannyClient = new Client(wsUrl);
    const escaperClient = new Client(wsUrl);
    const hiderClient = new Client(wsUrl);

    const grannyRoom = await grannyClient.create('escape_room', {
      mapId: 'house',
      grannyMode: 'player',
      maxPlayers: 3,
      playerName: 'BotGranny',
      seed: 4242,
      protocolVersion: PROTOCOL_VERSION,
    });
    const escaperRoom = await escaperClient.joinById(grannyRoom.roomId, {
      playerName: 'EscaperBot',
      protocolVersion: PROTOCOL_VERSION,
    });
    const hiderRoom = await hiderClient.joinById(grannyRoom.roomId, {
      playerName: 'HiderBot',
      protocolVersion: PROTOCOL_VERSION,
    });

    let caughtEvent = null;
    for (const r of [grannyRoom, escaperRoom, hiderRoom]) {
      registerNoopHandlers(r, {
        'game:playerCaught': (msg) => {
          if (msg.victimSessionId === hiderRoom.sessionId) caughtEvent = msg;
        },
      });
    }

    await sleep(120);
    grannyRoom.send('lobby:setGrannySelection', {
      mode: 'host',
      targetSessionId: grannyRoom.sessionId,
    });
    grannyRoom.send('lobby:setReady', { ready: true });
    escaperRoom.send('lobby:setReady', { ready: true });
    hiderRoom.send('lobby:setReady', { ready: true });
    await sleep(120);
    grannyRoom.send('lobby:startGame', {});
    await waitForPhase(grannyRoom, 'playing');
    assert.equal(grannyRoom.state.players.get(grannyRoom.sessionId)?.role, 'granny');

    // PART 1: HiderBot hides in Kitchen Pantry, Granny reveals & catches
    const spot = map.hidingSpots.find((s) => s.id === 'house-hide-pantry');
    assert.ok(spot);
    await moveBotAlongPath(hiderRoom, map, spot.entryPosition, { stopDist: 1.0 });
    hiderRoom.send('game:interact', { targetId: spot.id });
    await sleep(250);
    assert.equal(hiderRoom.state.players.get(hiderRoom.sessionId)?.hidingSpotId, spot.id);

    let gSeq = await moveBotAlongPath(grannyRoom, map, spot.entryPosition, {
      stopDist: 0.85,
      maxMs: 36000,
    });
    const gMe = grannyRoom.state.players.get(grannyRoom.sessionId);
    const faceYaw = yawTo({ x: gMe.x, z: gMe.z }, spot.hiddenPosition);
    for (let i = 0; i < 20; i += 1) {
      grannyRoom.send('game:input', {
        seq: (gSeq += 1),
        moveForward: 0,
        moveRight: 0,
        yaw: faceYaw,
        pitch: 0,
        sprint: false,
        crouch: false,
      });
      await sleep(200);
      if (caughtEvent) break;
    }
    assert.ok(caughtEvent, 'Expected Player Granny to reveal and catch HiderBot inside pantry');
    assert.equal(caughtEvent.fromHidingSpotId, spot.id);
    console.log('PASS HIDER: Revealed & caught in house-hide-pantry');

    // PART 2: EscaperBot completes full House chain
    const findWorldItemBy = (predicate) => {
      let found = null;
      escaperRoom.state.worldItems.forEach((it) => {
        if (!found && predicate(it)) found = it;
      });
      return found;
    };

    let eSeq = 1;
    const keypad = map.objectiveStations.find((s) => s.id === 'house-keypad');
    for (let b = 0; b < 2; b += 1) {
      const bat = findWorldItemBy((it) => it.kind === 'battery');
      assert.ok(bat, `Battery #${b + 1} missing`);
      eSeq = await moveBotAlongPath(escaperRoom, map, { x: bat.x, z: bat.z }, { seqStart: eSeq, stopDist: 1.3 });
      escaperRoom.send('game:interact', { targetId: bat.id });
      await sleep(220);
      eSeq = await moveBotAlongPath(escaperRoom, map, keypad.position, { seqStart: eSeq, stopDist: 1.7 });
      escaperRoom.send('game:interact', { targetId: keypad.id });
      await sleep(220);
    }
    assert.ok(Array.from(escaperRoom.state.completedStepIds).includes('house-step-power'));

    const breaker = map.objectiveStations.find((s) => s.id === 'house-breaker');
    eSeq = await moveBotAlongPath(escaperRoom, map, breaker.position, { seqStart: eSeq, stopDist: 1.6 });
    escaperRoom.send('game:interact', { targetId: breaker.id });
    await sleep(220);
    assert.ok(Array.from(escaperRoom.state.completedStepIds).includes('house-step-breaker'));

    const key = findWorldItemBy((it) => it.kind === 'key' && it.keyId === 'house-front-key');
    assert.ok(key, 'Front Door Key missing');
    eSeq = await moveBotAlongPath(escaperRoom, map, { x: key.x, z: key.z }, { seqStart: eSeq, stopDist: 1.3 });
    escaperRoom.send('game:interact', { targetId: key.id });
    await sleep(220);

    const exitDoor = map.doors.find((d) => d.id === 'house-door-exit');
    eSeq = await moveBotAlongPath(
      escaperRoom,
      map,
      { x: exitDoor.position.x, z: exitDoor.position.z - 1.1 },
      { seqStart: eSeq, stopDist: 1.2 },
    );
    escaperRoom.send('game:interact', { targetId: exitDoor.id });
    await sleep(260);
    assert.equal(escaperRoom.state.doors.get(exitDoor.id)?.state, 'open');

    eSeq = await moveBotAlongPath(escaperRoom, map, map.exitZone.position, { seqStart: eSeq, stopDist: 0.7 });
    await sleep(300);
    assert.equal(escaperRoom.state.players.get(escaperRoom.sessionId)?.status, 'escaped');

    await grannyRoom.leave(true);
    await escaperRoom.leave(true);
    await hiderRoom.leave(true);
    console.log('\nPASSED: ALL HOUSE LIVE BOT TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error('HOUSE LIVE TEST FAILED:', err);
  process.exit(1);
});

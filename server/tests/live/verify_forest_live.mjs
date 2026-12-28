/**
 * Live Colyseus integration test for Blackpine Clearing (forest):
 *   1. HiderBot hides in forest-hide-bush-1, Granny arrives & stares -> reveals & catches HiderBot.
 *   2. EscaperBot completes the entire objective chain (2 fuses -> shack gen -> winch -> gate key ->
 *      unlock gate + verify 1 s debounce -> escape via forest-exit-zone).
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

const { port, httpUrl, wsUrl } = getPortConfig(2621);

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    const map = getMapConfig('forest');

    const cGranny = new Client(wsUrl);
    const cEscaper = new Client(wsUrl);
    const cHider = new Client(wsUrl);

    const grannyRoom = await cGranny.create('escape_room', {
      playerName: 'GrannyBot',
      mapId: 'forest',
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

    // Part 1: HiderBot hides in forest-hide-bush-1 -> Granny reveals & catches
    const bush = map.hidingSpots.find((s) => s.id === 'forest-hide-bush-1');
    assert.ok(bush);
    await moveBotAlongPath(hiderRoom, map, bush.entryPosition, { stopDist: 1.0, maxMs: 28000 });
    hiderRoom.send('game:interact', { targetId: bush.id });
    await sleep(250);
    assert.equal(hiderRoom.state.players.get(hiderRoom.sessionId)?.hidingSpotId, bush.id);

    let gSeq = await moveBotAlongPath(grannyRoom, map, bush.entryPosition, { stopDist: 0.85, maxMs: 32000 });
    const gMe = grannyRoom.state.players.get(grannyRoom.sessionId);
    const stareYaw = yawTo({ x: gMe.x, z: gMe.z }, bush.hiddenPosition);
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
    assert.ok(revealedEvent, 'Expected Granny to reveal & catch HiderBot inside forest-hide-bush-1');
    console.log('PASS HIDER: Revealed & caught in forest-hide-bush-1');

    // Park Granny near NW ruins while Escaper finishes the chain
    await moveBotAlongPath(grannyRoom, map, { x: -22, z: -23 }, { seqStart: gSeq, stopDist: 1.0, maxMs: 28000 });

    // Part 2: EscaperBot collects 2 seeded fuses -> shack generator -> winch -> gate key -> unlock & escape
    const findWorldItemBy = (pred) => {
      for (const [, item] of escaperRoom.state.worldItems.entries()) {
        if (pred(item)) return item;
      }
      return null;
    };

    const gen = map.objectiveStations.find((s) => s.id === 'forest-shack-gen');
    let eSeq = 1;
    for (let f = 0; f < 2; f += 1) {
      const fuse = findWorldItemBy((it) => it.kind === 'fuse');
      assert.ok(fuse, `Fuse ${f + 1} missing`);
      eSeq = await moveBotAlongPath(escaperRoom, map, { x: fuse.x, z: fuse.z }, { seqStart: eSeq, stopDist: 1.3, maxMs: 32000 });
      escaperRoom.send('game:interact', { targetId: fuse.id });
      await sleep(240);
      eSeq = await moveBotAlongPath(escaperRoom, map, gen.position, { seqStart: eSeq, stopDist: 1.6, maxMs: 32000 });
      escaperRoom.send('game:interact', { targetId: gen.id });
      await sleep(260);
    }
    assert.ok(Array.from(escaperRoom.state.completedStepIds).includes('forest-step-power'));

    const winch = map.objectiveStations.find((s) => s.id === 'forest-winch');
    eSeq = await moveBotAlongPath(escaperRoom, map, winch.position, { seqStart: eSeq, stopDist: 1.6, maxMs: 32000 });
    escaperRoom.send('game:interact', { targetId: winch.id });
    await sleep(240);
    assert.ok(Array.from(escaperRoom.state.completedStepIds).includes('forest-step-winch'));

    const key = findWorldItemBy((it) => it.kind === 'key' && it.keyId === 'forest-gate-key');
    assert.ok(key, 'Trail Gate Key missing');
    eSeq = await moveBotAlongPath(escaperRoom, map, { x: key.x, z: key.z }, { seqStart: eSeq, stopDist: 1.3, maxMs: 32000 });
    escaperRoom.send('game:interact', { targetId: key.id });
    await sleep(240);

    const gate = map.doors.find((d) => d.id === 'forest-gate-door');
    eSeq = await moveBotAlongPath(escaperRoom, map, { x: 0, z: gate.position.z - 1.3 }, { seqStart: eSeq, stopDist: 1.1, maxMs: 32000 });
    escaperRoom.send('game:interact', { targetId: gate.id });
    await sleep(220);
    escaperRoom.send('game:interact', { targetId: gate.id }); // 1 s debounce check
    await sleep(220);
    assert.equal(escaperRoom.state.doors.get(gate.id)?.state, 'open');

    eSeq = await moveBotAlongPath(escaperRoom, map, map.exitZone.position, { seqStart: eSeq, stopDist: 0.75 });
    await sleep(320);
    assert.equal(escaperRoom.state.players.get(escaperRoom.sessionId)?.status, 'escaped');

    await grannyRoom.leave(true);
    await escaperRoom.leave(true);
    await hiderRoom.leave(true);
    console.log('\nPASSED: ALL FOREST LIVE BOT TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error('FOREST LIVE TEST FAILED:', err);
  process.exit(1);
});

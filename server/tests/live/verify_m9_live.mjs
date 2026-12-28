/**
 * Live Colyseus integration test for Milestone 9:
 *   1. Lobby text chat sanitization + rate limit + lobby-only rejection.
 *   2. Map voting (including disconnected voter cleanup) resolving to winning map.
 *   3. Pre-match countdown phase -> playing transition via waitForPhase.
 *   4. Per-player stats tracking (timeSurvivedSec, itemsFound, timesCaught).
 *   5. Full match -> Rematch flow in Player Granny mode rotating the Granny role cleanly.
 */
import assert from 'node:assert/strict';
import { Client } from 'colyseus.js';
import {
  LOBBY_CHAT_RATE_MAX,
  PROTOCOL_VERSION,
  getMapConfig,
} from '../../../shared/dist/index.js';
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

const { port, httpUrl, wsUrl } = getPortConfig(2625);

function attachBucket(room, bucket) {
  registerNoopHandlers(room, {
    'game:countdown': (msg) => bucket.countdowns.push(msg),
    'game:started': (msg) => bucket.started.push(msg),
    'lobby:chatMessage': (msg) => bucket.chats.push(msg),
    'room:error': (err) => bucket.errors.push(err),
  });
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);

    const cHost = new Client(wsUrl);
    const cP2 = new Client(wsUrl);
    const cP3 = new Client(wsUrl);
    const cTemp = new Client(wsUrl);

    const bHost = { countdowns: [], started: [], chats: [], errors: [] };
    const bP2 = { countdowns: [], started: [], chats: [], errors: [] };
    const bP3 = { countdowns: [], started: [], chats: [], errors: [] };
    const bTemp = { countdowns: [], started: [], chats: [], errors: [] };

    const host = await cHost.create('escape_room', {
      playerName: 'Host',
      mapId: 'house',
      mapSelectionMode: 'vote',
      grannyMode: 'player',
      maxPlayers: 4,
      protocolVersion: PROTOCOL_VERSION,
      matchSettings: {
        preset: 'custom',
        grannySpeedMultiplier: 1.0,
        hearingRadius: 12,
        survivorLives: 3,
        objectiveItemCount: 2,
        abilitiesEnabled: { scentPulse: true, lunge: true, bearTrap: true, doorLock: true },
        flashlightDrainMultiplier: 1.0,
        matchTimerSec: 12,
      },
    });
    attachBucket(host, bHost);

    const p2 = await cP2.joinById(host.roomId, { playerName: 'P2', protocolVersion: PROTOCOL_VERSION });
    const p3 = await cP3.joinById(host.roomId, { playerName: 'P3', protocolVersion: PROTOCOL_VERSION });
    const temp = await cTemp.joinById(host.roomId, { playerName: 'TempVoter', protocolVersion: PROTOCOL_VERSION });
    attachBucket(p2, bP2);
    attachBucket(p3, bP3);
    attachBucket(temp, bTemp);
    await sleep(200);

    host.send('lobby:chat', { text: '<b>hi</b> badword!' });
    await sleep(150);
    assert.ok(bP2.chats.length >= 1);
    assert.equal(bP2.chats[0].text, 'hi *******!');

    for (let i = 0; i < LOBBY_CHAT_RATE_MAX + 2; i += 1) {
      host.send('lobby:chat', { text: `spam ${i}` });
    }
    await sleep(200);
    assert.ok(bHost.errors.some((e) => e.code === 'CHAT_RATE_LIMIT'));

    p2.send('lobby:voteMap', { mapId: 'apartment' });
    p3.send('lobby:voteMap', { mapId: 'apartment' });
    host.send('lobby:voteMap', { mapId: 'house' });
    temp.send('lobby:voteMap', { mapId: 'forest' });
    await sleep(150);
    assert.equal(host.state.mapVotes.get(temp.sessionId), 'forest');
    await temp.leave(true);
    await sleep(200);
    assert.equal(host.state.mapVotes.has(temp.sessionId), false);

    host.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: host.sessionId });
    await sleep(100);
    host.send('lobby:setReady', { ready: true });
    p2.send('lobby:setReady', { ready: true });
    p3.send('lobby:setReady', { ready: true });
    await sleep(150);
    host.send('lobby:startGame', {});
    await waitForPhase(host, 'countdown');

    assert.equal(host.state.resolvedMapId, 'apartment');
    assert.equal(host.state.grannySessionId, host.sessionId);
    assert.equal(bP2.countdowns.length, 1);

    p2.send('lobby:chat', { text: 'should be blocked' });
    await sleep(150);
    assert.ok(bP2.errors.some((e) => e.code === 'CHAT_LOBBY_ONLY'));

    await waitForPhase(host, 'playing');
    assert.equal(bHost.started.length, 1);

    const apt = getMapConfig('apartment');
    const p2State = p2.state.players.get(p2.sessionId);
    let nearest = null;
    let bestD = Infinity;
    p2.state.worldItems.forEach((it) => {
      const d = Math.hypot(it.x - p2State.x, it.z - p2State.z);
      if (d < bestD) {
        bestD = d;
        nearest = it;
      }
    });
    if (nearest) {
      await moveBotAlongPath(p2, apt, { x: nearest.x, z: nearest.z }, { stopDist: 1.4, maxMs: 7500, stopIfNotAlive: true });
      p2.send('game:interact', { targetId: nearest.id });
      await sleep(200);
    }

    await waitForPhase(host, 'ended', 18000);
    assert.equal(host.state.winner, 'granny');
    const p2After = host.state.players.get(p2.sessionId);
    assert.ok(p2After.timeSurvivedSec >= 10);

    host.send('lobby:rematch', {});
    await waitForPhase(host, 'countdown');
    assert.equal(host.state.matchNumber, 2);
    assert.notEqual(host.state.grannySessionId, host.sessionId);
    const p2Reset = host.state.players.get(p2.sessionId);
    assert.equal(p2Reset.timeSurvivedSec, 0);
    assert.equal(p2Reset.itemsFound, 0);
    assert.equal(p2Reset.timesCaught, 0);

    host.send('lobby:returnToLobby', {});
    await waitForPhase(host, 'lobby');

    await host.leave(true);
    await p2.leave(true);
    await p3.leave(true);
    console.log('PASSED: ALL MILESTONE 9 LIVE TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error('M9 LIVE TEST FAILED:', err);
  process.exit(1);
});

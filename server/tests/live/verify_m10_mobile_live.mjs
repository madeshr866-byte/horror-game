/**
 * Live Colyseus integration test for Milestone 10 (Mobile-first):
 *   1. Solo practice room starts with 1 player, forces AI Granny / maxPlayers=1 / private lookup (404),
 *      runs start-to-finish to `ended`, logs `solo: true`, and is excluded from `GET /matches`.
 *   2. Background/foreground drop: `game:backgroundState` keeps the player stationary & present,
 *      abrupt drop during background restores seat/role/position within grace window, and fails cleanly
 *      after grace expires.
 */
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

const { port, httpUrl, wsUrl } = getPortConfig(2628);

function parseJsonLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // ignore non-JSON line
    }
  }
  return out;
}

async function main() {
  const srv = startServer(port, {
    NODE_ENV: 'development',
    RECONNECT_GRACE_SEC: '2',
  });

  try {
    await waitForServer(httpUrl);

    // 1. Solo practice match start-to-finish
    const soloClient = new Client(wsUrl);
    const soloRoom = await soloClient.create('escape_room', {
      solo: true,
      mapId: 'apartment',
      grannyMode: 'player',
      maxPlayers: 6,
      playerName: 'SoloPhone',
      protocolVersion: PROTOCOL_VERSION,
      matchSettings: {
        preset: 'easy',
        matchTimerSec: 10,
      },
    });
    registerNoopHandlers(soloRoom);
    await sleep(150);

    assert.equal(soloRoom.state.solo, true, 'Expected solo room flag');
    assert.equal(soloRoom.state.grannyMode, 'ai', 'Solo must force AI Granny');
    assert.equal(soloRoom.state.maxPlayers, 1, 'Solo must force maxPlayers = 1');
    assert.equal(
      soloRoom.state.players.get(soloRoom.sessionId)?.ready,
      true,
      'Solo player should auto-ready',
    );

    const lookupRes = await fetch(`${httpUrl}/api/rooms/by-code/${soloRoom.state.roomCode}`);
    assert.equal(lookupRes.status, 404, 'Solo room must be private and hidden from room-code lookup');

    soloRoom.send('lobby:startGame', {});
    await waitForPhase(soloRoom, 'playing');

    const soloStart = soloRoom.state.players.get(soloRoom.sessionId);
    assert.ok(soloStart, 'Solo player present during match');
    soloRoom.send('game:input', {
      seq: 1,
      moveForward: 1,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: false,
      crouch: false,
    });
    await sleep(250);
    soloRoom.send('game:input', {
      seq: 2,
      moveForward: 0,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: false,
      crouch: false,
    });

    // Wait for timer expiration to conclude solo match cleanly
    await waitForPhase(soloRoom, 'ended', 15000);
    assert.equal(soloRoom.state.winner, 'granny', 'Timer expiration should end solo match');
    await sleep(200);

    const matchesRes = await fetch(`${httpUrl}/matches`).then((r) => r.json());
    assert.equal(
      matchesRes.matches.length,
      0,
      'Solo practice match must be excluded from GET /matches public history',
    );
    const logs = parseJsonLines(`${srv.logs.stdout}\n${srv.logs.stderr}`);
    const soloSummary = logs.find(
      (l) => l.event === 'match_summary' && l.roomCode === soloRoom.state.roomCode,
    );
    assert.ok(soloSummary, 'Solo match should still log structured match_summary');
    assert.equal(soloSummary.solo, true, 'Solo match summary log must tag solo: true');

    await soloRoom.leave(true);
    console.log('PASS 1: Solo practice match start-to-finish & excluded from /matches');

    // 2. Simulated mobile background/foreground drop & grace expiration
    const hostClient = new Client(wsUrl);
    const p2Client = new Client(wsUrl);
    const hostRoom = await hostClient.create('escape_room', {
      mapId: 'apartment',
      grannyMode: 'ai',
      maxPlayers: 2,
      playerName: 'HostDesk',
      protocolVersion: PROTOCOL_VERSION,
    });
    const p2Room = await p2Client.joinById(hostRoom.roomId, {
      playerName: 'PhoneGuest',
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(hostRoom);
    registerNoopHandlers(p2Room);
    await sleep(150);

    hostRoom.send('lobby:setReady', { ready: true });
    p2Room.send('lobby:setReady', { ready: true });
    await sleep(120);
    hostRoom.send('lobby:startGame', {});
    await waitForPhase(hostRoom, 'playing');

    const p2Id = p2Room.sessionId;
    p2Room.send('game:backgroundState', { backgrounded: true });
    await sleep(200);
    const bgBefore = hostRoom.state.players.get(p2Id);
    assert.ok(bgBefore, 'Backgrounded player must remain in room');
    assert.equal(bgBefore.backgrounded, true, 'Server must flag player backgrounded');
    const heldX = bgBefore.x;
    const heldZ = bgBefore.z;

    // Even if a stale input slips in while backgrounded, player stays stationary
    p2Room.send('game:input', {
      seq: 1,
      moveForward: 1,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: true,
      crouch: false,
    });
    await sleep(350);
    const bgAfter = hostRoom.state.players.get(p2Id);
    assert.ok(bgAfter, 'Player remains present while backgrounded');
    assert.ok(
      Math.hypot(bgAfter.x - heldX, bgAfter.z - heldZ) < 0.05,
      `Backgrounded player must stay in place (moved from ${heldX},${heldZ} to ${bgAfter.x},${bgAfter.z})`,
    );

    // Abrupt drop while backgrounded, reconnect within 2 s grace window
    const p2Token1 = p2Room.reconnectionToken;
    p2Room.connection.transport.ws.close(4001, 'mobile app switch');
    await sleep(350);
    assert.equal(hostRoom.state.players.get(p2Id)?.reconnecting, true);

    const p2Restored = await p2Client.reconnect(p2Token1);
    registerNoopHandlers(p2Restored);
    await sleep(250);
    assert.equal(p2Restored.sessionId, p2Id);
    const restoredState = hostRoom.state.players.get(p2Id);
    assert.ok(restoredState, 'Restored player missing');
    assert.equal(restoredState.reconnecting, false);
    assert.equal(restoredState.backgrounded, false, 'Reconnect should clear backgrounded flag');
    assert.equal(restoredState.role, 'survivor');
    console.log('PASS 2: Backgrounded player holds position & restores seat within grace');

    // Second drop past grace window (> 2 s) must fail cleanly and remove player
    const p2Token2 = p2Restored.reconnectionToken;
    p2Restored.connection.transport.ws.close(4001, 'locked phone too long');
    await sleep(2800);
    assert.equal(
      hostRoom.state.players.has(p2Id),
      false,
      'Player must be removed after reconnect grace expires',
    );
    let reconnectFailed = false;
    try {
      await p2Client.reconnect(p2Token2);
    } catch {
      reconnectFailed = true;
    }
    assert.equal(reconnectFailed, true, 'Reconnect past grace must fail cleanly');
    console.log('PASS 3: Expired background drop removes seat & reconnect fails cleanly');

    await hostRoom.leave(true);
    console.log('ALL M10 MOBILE LIVE CHECKS PASSED');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error('M10 MOBILE LIVE TEST FAILED:', err);
  process.exit(1);
});

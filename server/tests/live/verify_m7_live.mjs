import assert from 'node:assert/strict';
import http from 'node:http';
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

const { port, httpUrl, wsUrl } = getPortConfig(2616);

async function runTests() {
  const srv = startServer(port, {
    NODE_ENV: 'production',
    CLIENT_URL: 'https://allowed.example.com',
    ALLOWED_ORIGINS: 'https://allowed.example.com',
    RECONNECT_GRACE_SEC: '2',
    LOOKUP_RATE_LIMIT_PER_MIN: '8',
    MAX_ROOMS_PER_IP: '4',
    MAX_ROOMS: '10',
  });

  try {
    await waitForServer(httpUrl);
    const health = await fetch(`${httpUrl}/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.protocolVersion, PROTOCOL_VERSION);
    console.log('PASS 1: /health ok');

    const metrics = await fetch(`${httpUrl}/metrics`).then((r) => r.json());
    assert.equal(typeof metrics.avgTickMs, 'number');
    assert.equal(typeof metrics.memory?.rssMb, 'number');
    console.log('PASS 2: /metrics ok');

    const badOriginRes = await fetch(`${httpUrl}/api/rooms/by-code/AAAAAA`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badOriginRes.status, 403);
    console.log('PASS 3: Invalid HTTP Origin refused (403)');

    const badWsClient = new Client(wsUrl);
    const mmRes = await fetch(`${httpUrl}/matchmake/create/escape_room`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com',
      },
      body: JSON.stringify({
        mapId: 'apartment',
        grannyMode: 'ai',
        maxPlayers: 2,
        playerName: 'Evil',
        protocolVersion: PROTOCOL_VERSION,
      }),
    });
    assert.equal(mmRes.status, 403);
    const wsStatus = await new Promise((resolve) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/ws',
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          Origin: 'https://evil.example.com',
        },
      });
      req.on('response', (res) => resolve(res.statusCode));
      req.on('upgrade', () => resolve(101));
      req.on('error', () => resolve(0));
      req.end();
    });
    assert.equal(wsStatus, 403);
    console.log('PASS 4: Invalid Matchmake & WS Upgrade Origin refused (403)');

    let mismatchErr = '';
    try {
      await badWsClient.create('escape_room', {
        mapId: 'apartment',
        grannyMode: 'ai',
        maxPlayers: 2,
        playerName: 'OldClient',
        protocolVersion: '0.0.1',
      });
    } catch (err) {
      mismatchErr = err instanceof Error ? err.message : String(err);
    }
    assert.match(mismatchErr, /version mismatch/i);
    let missingErr = '';
    try {
      await badWsClient.create('escape_room', {
        mapId: 'apartment',
        grannyMode: 'ai',
        maxPlayers: 2,
        playerName: 'NoVerClient',
      });
    } catch (err) {
      missingErr = err instanceof Error ? err.message : String(err);
    }
    assert.match(missingErr, /version/i);
    console.log('PASS 5: Version mismatch & missing version refused');

    const hostClient = new Client(wsUrl);
    const p2Client = new Client(wsUrl);
    const hostRoom = await hostClient.create('escape_room', {
      mapId: 'apartment',
      grannyMode: 'player',
      maxPlayers: 2,
      playerName: '<script>badword</script> Host',
      protocolVersion: PROTOCOL_VERSION,
    });
    let debugErr = null;
    registerNoopHandlers(hostRoom, {
      'room:error': (e) => {
        debugErr = e;
      },
    });
    await sleep(100);
    const sanitizedName = hostRoom.state.players.get(hostRoom.sessionId)?.name;
    assert.ok(sanitizedName && !sanitizedName.includes('<') && !sanitizedName.includes('badword'));
    console.log('PASS 6: Name sanitized ->', sanitizedName);

    const nfRes = await fetch(`${httpUrl}/api/rooms/by-code/ZZZZZZ`);
    assert.equal(nfRes.status, 404);
    assert.equal((await nfRes.json()).code, 'ROOM_NOT_FOUND');

    const p2Room = await p2Client.joinById(hostRoom.roomId, {
      playerName: 'GuestTwo',
      protocolVersion: PROTOCOL_VERSION,
    });
    let nonHostErr = null;
    registerNoopHandlers(p2Room, {
      'room:error': (e) => {
        nonHostErr = e;
      },
    });
    await sleep(120);

    const fullRes = await fetch(`${httpUrl}/api/rooms/by-code/${hostRoom.state.roomCode}`);
    assert.equal(fullRes.status, 409);
    assert.equal((await fullRes.json()).code, 'ROOM_FULL');
    console.log('PASS 7: ROOM_NOT_FOUND and ROOM_FULL ok');

    p2Room.send('lobby:kickPlayer', { targetSessionId: hostRoom.sessionId });
    await sleep(120);
    assert.equal(nonHostErr?.code, 'NOT_HOST');

    hostRoom.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: p2Room.sessionId });
    hostRoom.send('lobby:setReady', { ready: true });
    p2Room.send('lobby:setReady', { ready: true });
    await sleep(120);
    hostRoom.send('lobby:startGame', {});
    await waitForPhase(hostRoom, 'playing');
    assert.equal(p2Room.state.players.get(p2Room.sessionId)?.role, 'granny');

    const startedRes = await fetch(`${httpUrl}/api/rooms/by-code/${hostRoom.state.roomCode}`);
    assert.equal(startedRes.status, 409);
    assert.equal((await startedRes.json()).code, 'GAME_STARTED');

    hostRoom.send('debug:giveItem', { kind: 'fuse' });
    await sleep(120);
    assert.equal(debugErr?.code, 'DEBUG_DISABLED');
    console.log('PASS 8: Production DEBUG_DISABLED, GAME_STARTED (409), NOT_HOST');

    const p2Token = p2Room.reconnectionToken;
    const p2OldSessionId = p2Room.sessionId;
    p2Room.connection.transport.ws.close(4001, 'simulated drop');
    await sleep(350);
    assert.equal(hostRoom.state.players.get(p2OldSessionId)?.reconnecting, true);
    const p2Restored = await p2Client.reconnect(p2Token);
    registerNoopHandlers(p2Restored);
    await sleep(250);
    assert.equal(p2Restored.sessionId, p2OldSessionId);
    assert.equal(p2Restored.state.players.get(p2OldSessionId)?.role, 'granny');
    assert.equal(p2Restored.state.players.get(p2OldSessionId)?.reconnecting, false);
    console.log('PASS 9: Reconnect within grace keeps seat & GRANNY role');

    let pongSeen = false;
    hostRoom.onMessage('net:pong', () => {
      pongSeen = true;
    });
    hostRoom.send('net:ping', { seq: 1, clientTimeMs: Date.now(), lastPingMs: 27 });
    await sleep(120);
    assert.equal(pongSeen, true);
    assert.equal(hostRoom.state.players.get(hostRoom.sessionId)?.pingMs, 27);
    console.log('PASS 10: Ping/Pong round-trip & lobby pingMs sync');

    const oldHostId = hostRoom.sessionId;
    hostRoom.connection.transport.ws.close(4001, 'host simulated drop');
    await sleep(2800);
    assert.equal(p2Restored.state.players.has(oldHostId), false);
    assert.equal(p2Restored.state.hostSessionId, p2OldSessionId);
    assert.equal(p2Restored.state.players.get(p2OldSessionId)?.isHost, true);
    console.log('PASS 11: Reconnect timeout removes player & transfers host');

    await p2Restored.leave(true);

    const kHost = await new Client(wsUrl).create('escape_room', {
      mapId: 'apartment',
      grannyMode: 'ai',
      maxPlayers: 3,
      playerName: 'KickHost',
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(kHost);
    const kVictim = await new Client(wsUrl).joinById(kHost.roomId, {
      playerName: 'KickTarget',
      protocolVersion: PROTOCOL_VERSION,
    });
    let kickedMsg = null;
    registerNoopHandlers(kVictim, {
      'room:kicked': (m) => {
        kickedMsg = m;
      },
    });
    await sleep(120);
    kHost.send('lobby:kickPlayer', { targetSessionId: kVictim.sessionId });
    await sleep(250);
    assert.ok(kickedMsg?.reason?.includes('kicked'));
    assert.equal(kHost.state.players.has(kVictim.sessionId), false);
    console.log('PASS 12: Host kick player');

    const badClient = await new Client(wsUrl).joinById(kHost.roomId, {
      playerName: 'Fuzzer',
      protocolVersion: PROTOCOL_VERSION,
    });
    let fuzzKicked = false;
    registerNoopHandlers(badClient, {
      'room:kicked': () => {
        fuzzKicked = true;
      },
    });
    await sleep(100);
    for (let i = 0; i < 12; i += 1) {
      badClient.send('lobby:setReady', { ready: 'not-a-boolean' });
    }
    await sleep(300);
    assert.equal(fuzzKicked, true);
    assert.equal(kHost.state.players.has(badClient.sessionId), false);
    console.log('PASS 13: Malformed messages disconnect repeat offender');

    await kHost.leave(true);

    const heldRooms = [];
    let ipLimitErr = '';
    try {
      for (let i = 0; i < 5; i += 1) {
        const r = await new Client(wsUrl).create('escape_room', {
          mapId: 'apartment',
          grannyMode: 'ai',
          maxPlayers: 2,
          playerName: `Spam${i}`,
          protocolVersion: PROTOCOL_VERSION,
        });
        registerNoopHandlers(r);
        heldRooms.push(r);
      }
    } catch (err) {
      ipLimitErr = err instanceof Error ? err.message : String(err);
    }
    assert.match(ipLimitErr, /too many active rooms/i);
    for (const r of heldRooms) await r.leave(true);
    console.log('PASS 14: MAX_ROOMS_PER_IP enforced');

    let hit429 = false;
    for (let i = 0; i < 12; i += 1) {
      const r = await fetch(`${httpUrl}/api/rooms/by-code/AAAAAA`);
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
    console.log('PASS 15: Lookup rate limit (429) triggered');

    console.log('\nPASSED: ALL 15 MILESTONE 7 LIVE TESTS');
  } finally {
    await stopServer(srv);
  }
}

runTests().catch((err) => {
  console.error('M7 LIVE TEST FAILED:', err);
  process.exit(1);
});

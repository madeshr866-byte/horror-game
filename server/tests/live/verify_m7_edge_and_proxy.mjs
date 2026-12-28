import assert from 'node:assert/strict';
import { Client } from 'colyseus.js';
import { PROTOCOL_VERSION } from '../../../shared/dist/index.js';
import {
  findFreePort,
  getPortConfig,
  registerNoopHandlers,
  sleep,
  startServer,
  stopServer,
  waitForPhase,
  waitForServer,
} from './helpers.mjs';

const { port: basePort } = getPortConfig(2617);

async function testProxyBehavior(port, trustProxyValue) {
  const baseUrl = `http://127.0.0.1:${port}`;
  const srv = startServer(port, {
    NODE_ENV: 'production',
    ALLOWED_ORIGINS: 'https://allowed.example.com',
    LOOKUP_RATE_LIMIT_PER_MIN: '3',
    TRUST_PROXY: String(trustProxyValue),
  });
  try {
    await waitForServer(baseUrl);
    for (let i = 0; i < 3; i += 1) {
      const r = await fetch(`${baseUrl}/api/rooms/by-code/AAAAAA`, {
        headers: { 'X-Forwarded-For': '203.0.113.10' },
      });
      assert.equal(r.status, 404);
    }
    const rA4 = await fetch(`${baseUrl}/api/rooms/by-code/AAAAAA`, {
      headers: { 'X-Forwarded-For': '203.0.113.10' },
    });
    assert.equal(rA4.status, 429);

    const rB1 = await fetch(`${baseUrl}/api/rooms/by-code/AAAAAA`, {
      headers: { 'X-Forwarded-For': '203.0.113.20' },
    });
    return { ipA4Status: rA4.status, ipB1Status: rB1.status };
  } finally {
    await stopServer(srv);
  }
}

async function testMidMatchEdgeCases(port) {
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;
  const srv = startServer(port, {
    NODE_ENV: 'production',
    ALLOWED_ORIGINS: 'https://allowed.example.com',
    RECONNECT_GRACE_SEC: '2',
    TRUST_PROXY: '1',
  });
  try {
    await waitForServer(baseUrl);
    const hostClient = new Client(wsUrl);
    const grannyClient = new Client(wsUrl);
    const survClient = new Client(wsUrl);

    const hostRoom = await hostClient.create('escape_room', {
      mapId: 'apartment',
      grannyMode: 'player',
      maxPlayers: 3,
      playerName: 'EdgeHost',
      protocolVersion: PROTOCOL_VERSION,
    });
    const grannyRoom = await grannyClient.joinById(hostRoom.roomId, {
      playerName: 'EdgeGranny',
      protocolVersion: PROTOCOL_VERSION,
    });
    const survRoom = await survClient.joinById(hostRoom.roomId, {
      playerName: 'EdgeSurvivor',
      protocolVersion: PROTOCOL_VERSION,
    });

    let fallbackToast = '';
    registerNoopHandlers(hostRoom);
    registerNoopHandlers(grannyRoom);
    registerNoopHandlers(survRoom, {
      'game:interactionFeedback': (m) => {
        if (m?.message?.includes('AI Granny')) fallbackToast = m.message;
      },
    });

    await sleep(120);
    hostRoom.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: grannyRoom.sessionId });
    hostRoom.send('lobby:setReady', { ready: true });
    grannyRoom.send('lobby:setReady', { ready: true });
    survRoom.send('lobby:setReady', { ready: true });
    await sleep(120);
    hostRoom.send('lobby:startGame', {});
    await waitForPhase(survRoom, 'playing');

    const oldHostId = hostRoom.sessionId;
    hostRoom.connection.transport.ws.close(4001, 'host dropped');
    await sleep(2700);
    assert.equal(survRoom.state.phase, 'playing');
    assert.equal(survRoom.state.players.has(oldHostId), false);
    assert.notEqual(survRoom.state.hostSessionId, oldHostId);
    console.log('PASS EDGE 1: Mid-match host disconnect transferred host');

    const grannyId = grannyRoom.sessionId;
    grannyRoom.connection.transport.ws.close(4001, 'granny dropped');
    await sleep(2700);
    const tickBefore = survRoom.state.serverTick;
    assert.equal(survRoom.state.phase, 'playing');
    assert.equal(survRoom.state.players.has(grannyId), false);
    assert.equal(survRoom.state.grannyMode, 'ai');
    assert.equal(survRoom.state.aiGranny.active, true);
    assert.ok(fallbackToast.includes('AI Granny'));

    survRoom.send('game:input', {
      seq: 1,
      moveForward: 1,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: false,
      crouch: false,
    });
    const xBefore = survRoom.state.players.get(survRoom.sessionId)?.x ?? 0;
    const zBefore = survRoom.state.players.get(survRoom.sessionId)?.z ?? 0;
    await sleep(600);
    assert.ok(survRoom.state.serverTick > tickBefore);
    const xAfter = survRoom.state.players.get(survRoom.sessionId)?.x ?? 0;
    const zAfter = survRoom.state.players.get(survRoom.sessionId)?.z ?? 0;
    assert.ok(Math.hypot(xAfter - xBefore, zAfter - zBefore) > 0.1);
    assert.equal(survRoom.state.hostSessionId, survRoom.sessionId);
    console.log('PASS EDGE 2: Player Granny disconnect fell back to AI Granny');

    await survRoom.leave(true);
  } finally {
    await stopServer(srv);
  }
}

async function main() {
  const noProxy = await testProxyBehavior(basePort, '0');
  assert.equal(noProxy.ipA4Status, 429);
  assert.equal(noProxy.ipB1Status, 429);
  console.log('PASS PROXY (TRUST_PROXY=0): ignores X-Forwarded-For');

  const p2 = await findFreePort(basePort + 100);
  const withProxy = await testProxyBehavior(p2, '1');
  assert.equal(withProxy.ipA4Status, 429);
  assert.equal(withProxy.ipB1Status, 404);
  console.log('PASS PROXY (TRUST_PROXY=1): honors X-Forwarded-For');

  const p3 = await findFreePort(p2 + 1);
  await testMidMatchEdgeCases(p3);
  console.log('\nPASSED: ALL EDGE CASE & PROXY CHECKS');
}

main().catch((err) => {
  console.error('EDGE/PROXY CHECK FAILED:', err);
  process.exit(1);
});

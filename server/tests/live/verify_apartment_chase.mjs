/**
 * Live Colyseus AI Granny chase test for Hollow Court Apartments.
 * Verifies AI Granny chases a sprinting bot through rooms & doorways without stalling > 2 s.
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
} from './helpers.mjs';

const { port, httpUrl, wsUrl } = getPortConfig(2618);

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    const map = getMapConfig('apartment');
    const c1 = new Client(wsUrl);
    const c2 = new Client(wsUrl);
    const room1 = await c1.create('escape_room', {
      playerName: 'AptRunner',
      mapId: 'apartment',
      grannyMode: 'ai',
      maxPlayers: 2,
      protocolVersion: PROTOCOL_VERSION,
    });
    const room2 = await c2.joinById(room1.roomId, {
      playerName: 'AptDecoy',
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(room1);
    registerNoopHandlers(room2);

    await sleep(150);
    room1.send('lobby:setReady', { ready: true });
    room2.send('lobby:setReady', { ready: true });
    await sleep(120);
    room1.send('lobby:startGame');
    await waitForPhase(room1, 'playing');

    let sawChase = false;
    let lastProgressMs = Date.now();
    let lastG = { x: room1.state.aiGranny.x, z: room1.state.aiGranny.z };
    let maxStallMs = 0;
    let totalGrannyDist = 0;
    const statesSeen = new Set();

    const sample = (_me, g) => {
      if (!g) return;
      statesSeen.add(g.aiState);
      if (g.aiState === 'chase') sawChase = true;
      const d = Math.hypot(g.x - lastG.x, g.z - lastG.z);
      if (d >= 0.25) {
        totalGrannyDist += d;
        lastG = { x: g.x, z: g.z };
        lastProgressMs = Date.now();
      } else if (g.aiState === 'chase' || g.aiState === 'investigate') {
        maxStallMs = Math.max(maxStallMs, Date.now() - lastProgressMs);
      }
    };

    let seq = 1;
    const route = [
      { x: 8.0, z: 4.5 },
      { x: 8.0, z: 0.0 },
      { x: 0.0, z: 0.0 },
      { x: -7.5, z: 0.0 },
      { x: -7.5, z: 6.0 },
      { x: 0.0, z: 6.7 },
      { x: 8.0, z: 6.7 },
    ];
    for (const wp of route) {
      room1.send('game:dropItemNoise');
      seq = await moveBotAlongPath(room1, map, wp, {
        seqStart: seq,
        stopDist: 1.2,
        maxMs: 9000,
        sprint: true,
        openDoors: true,
        stopIfNotAlive: true,
        onTick: sample,
      });
    }

    const info = `states=${Array.from(statesSeen).join(',')} sawChase=${sawChase} dist=${totalGrannyDist.toFixed(2)}m maxStallMs=${maxStallMs}ms`;
    console.log('INFO APT CHASE:', info);
    assert.ok(sawChase || statesSeen.has('investigate'), `Expected chase/investigate (${info})`);
    assert.ok(totalGrannyDist > 5.0, `Expected Granny to move >5m (${info})`);
    assert.ok(maxStallMs <= 2000, `AI Granny stalled for ${maxStallMs} ms (> 2000 ms)`);

    await room1.leave(true);
    await room2.leave(true);
    console.log(`PASSED: Apartment chase (${info})`);
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error('APARTMENT CHASE FAILED:', err);
  process.exit(1);
});

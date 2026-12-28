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

const { port, httpUrl, wsUrl } = getPortConfig(2611);

async function testLiveAiNoiseAndStates() {
  console.log('\n--- Live Colyseus AI Mode: crouch silent, sprint stamina, drop_item noise ---');
  const c1 = new Client(wsUrl);
  const c2 = new Client(wsUrl);

  const r1 = await c1.create('escape_room', {
    mapId: 'office',
    grannyMode: 'ai',
    maxPlayers: 4,
    playerName: 'BotA',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(r1);
  await sleep(150);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${r1.state.roomCode}`)).json();
  const r2 = await c2.joinById(lookup.roomId, {
    playerName: 'BotB',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(r2);
  await sleep(150);

  r1.send('lobby:setReady', { ready: true });
  r2.send('lobby:setReady', { ready: true });
  await sleep(150);
  r1.send('lobby:startGame', {});
  await waitForPhase(r1, 'playing');

  assert.equal(r1.state.aiGranny.aiState, 'patrol');

  // 1. Crouching emits zero noises and keeps stamina at 100
  const noiseCountBeforeCrouch = r1.state.noises.length;
  for (let i = 1; i <= 14; i += 1) {
    r1.send('game:input', {
      seq: i,
      moveForward: 1,
      moveRight: 0,
      yaw: -Math.PI * 0.5, // +X across open lobby
      pitch: 0,
      sprint: false,
      crouch: true,
    });
    await sleep(50);
  }
  await sleep(200);
  assert.equal(
    r1.state.noises.length,
    noiseCountBeforeCrouch,
    `Expected crouch to be silent, got ${r1.state.noises.length} noises`,
  );
  assert.equal(r1.state.players.get(r1.sessionId).crouching, true);

  // 2. Sprinting drains stamina and emits sprint noise
  const staminaBefore = r1.state.players.get(r1.sessionId).stamina;
  for (let i = 15; i <= 35; i += 1) {
    r1.send('game:input', {
      seq: i,
      moveForward: 1,
      moveRight: 0,
      yaw: -Math.PI * 0.5,
      pitch: 0,
      sprint: true,
      crouch: false,
    });
    await sleep(50);
  }
  await sleep(200);
  const staminaAfter = r1.state.players.get(r1.sessionId).stamina;
  assert.ok(staminaAfter < staminaBefore - 10, 'Expected sprint stamina drain');

  let sawSprintNoise = false;
  for (let i = 0; i < r1.state.noises.length; i += 1) {
    if (r1.state.noises[i]?.source === 'sprint') sawSprintNoise = true;
  }
  assert.ok(sawSprintNoise, 'Expected sprint noise event in room state');

  // 3. Drop item loud noise creates drop_item event
  r1.send('game:dropItemNoise', {});
  await sleep(300);
  let sawDropNoise = false;
  for (let i = 0; i < r1.state.noises.length; i += 1) {
    if (r1.state.noises[i]?.source === 'drop_item') sawDropNoise = true;
  }
  assert.ok(sawDropNoise, 'Expected drop_item noise event');

  await r1.leave(true);
  await r2.leave(true);
  console.log('PASS: AI crouch/stamina/noise test');
}

async function testLivePlayerGrannyAttackAndElimination() {
  console.log('\n--- Live Colyseus Player Granny: 3 hits -> caught -> respawn -> eliminated -> match end ---');
  const map = getMapConfig('office');
  const c1 = new Client(wsUrl);
  const c2 = new Client(wsUrl);

  const r1 = await c1.create('escape_room', {
    mapId: 'office',
    grannyMode: 'player',
    maxPlayers: 4,
    playerName: 'SurvivorAlice',
    protocolVersion: PROTOCOL_VERSION,
  });
  let caughtEvents = 0;
  let matchEndedPayload = null;
  registerNoopHandlers(r1, {
    'game:playerCaught': () => {
      caughtEvents += 1;
    },
    'game:matchEnded': (p) => {
      matchEndedPayload = p;
    },
  });
  await sleep(150);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${r1.state.roomCode}`)).json();
  const r2 = await c2.joinById(lookup.roomId, {
    playerName: 'GrannyBob',
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(r2);
  await sleep(150);

  r1.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: r2.sessionId });
  r1.send('lobby:setReady', { ready: true });
  r2.send('lobby:setReady', { ready: true });
  await sleep(150);
  r1.send('lobby:startGame', {});
  await waitForPhase(r1, 'playing');

  let seq2 = 1;
  async function approachAndHit() {
    const target = r1.state.players.get(r1.sessionId);
    seq2 = await moveBotAlongPath(
      r2,
      map,
      { x: target.x, z: target.z },
      { seqStart: seq2, stopDist: 1.05, maxMs: 22000, sprint: true },
    );
    const alice = r1.state.players.get(r1.sessionId);
    const granny = r2.state.players.get(r2.sessionId);
    r2.send('game:input', {
      seq: seq2++,
      moveForward: 0,
      moveRight: 0,
      yaw: yawTo({ x: granny.x, z: granny.z }, { x: alice.x, z: alice.z }),
      pitch: 0,
      sprint: false,
      crouch: false,
    });
    await sleep(150);
    r2.send('game:attack', {});
  }

  // Hit #1
  await approachAndHit();
  await sleep(250);
  assert.equal(caughtEvents, 1, `Expected 1 caught event, got ${caughtEvents}`);
  assert.equal(r1.state.players.get(r1.sessionId).lives, 2);
  assert.equal(r1.state.players.get(r1.sessionId).status, 'caught');

  // Wait for stun + respawn invuln (1600 + 2200 ms)
  await sleep(4000);
  const respawned = r1.state.players.get(r1.sessionId);
  assert.equal(respawned.status, 'alive', 'Expected survivor respawned as alive');
  const nearSpawn = map.spawnPoints.some(
    (sp) => Math.hypot(respawned.x - sp.x, respawned.z - sp.z) < 0.85,
  );
  assert.ok(nearSpawn, `Expected respawn at one of office spawn points, got (${respawned.x.toFixed(2)}, ${respawned.z.toFixed(2)})`);

  // Hit #2
  await approachAndHit();
  await sleep(250);
  assert.equal(r1.state.players.get(r1.sessionId).lives, 1);

  // Wait for stun + respawn invuln
  await sleep(4000);

  // Hit #3 -> eliminated -> match ended
  await approachAndHit();
  await waitForPhase(r1, 'ended', 5000);
  assert.equal(r1.state.players.get(r1.sessionId).status, 'eliminated');
  assert.equal(r1.state.winner, 'granny');
  assert.equal(matchEndedPayload?.winner, 'granny');

  await r1.leave(true);
  await r2.leave(true);
  console.log('PASS: Player Granny attack/elimination/win test');
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    await testLiveAiNoiseAndStates();
    await testLivePlayerGrannyAttackAndElimination();
    console.log('\nPASSED: ALL LIVE MILESTONE 2 TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

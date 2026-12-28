import assert from 'node:assert/strict';
import { Client } from 'colyseus.js';
import { PROTOCOL_VERSION, getMapConfig } from '../../../shared/dist/index.js';
import {
  findFreePort,
  getPortConfig,
  moveBotAlongPath,
  registerNoopHandlers,
  sleep,
  startServer,
  stopServer,
  waitForPhase,
  waitForServer,
} from './helpers.mjs';

const { port, httpUrl, wsUrl } = getPortConfig(2613);

async function testFlashlightSyncDrainRefillAndAudioCues() {
  console.log('\n--- M4 Live Test 1: Flashlight sync/drain/recharge/cell-refill & AudioCues ---');
  const map = getMapConfig('house');
  const c1 = new Client(wsUrl);
  const c2 = new Client(wsUrl);
  const cues = [];

  const r1 = await c1.create('escape_room', {
    mapId: 'house',
    grannyMode: 'player',
    maxPlayers: 4,
    playerName: 'SurvivorLight',
    seed: 42,
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(r1, {
    'game:audioCue': (cue) => cues.push(cue),
  });
  await sleep(150);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${r1.state.roomCode}`)).json();
  const r2 = await c2.joinById(lookup.roomId, {
    playerName: 'GrannyPlayer',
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

  const p1Initial = r1.state.players.get(r1.sessionId);
  assert.equal(p1Initial.flashlightOn, false);
  assert.ok(Math.abs(p1Initial.flashlightBattery - 100) < 0.01);

  r1.send('game:toggleFlashlight', { on: true });
  await sleep(250);
  assert.equal(r1.state.players.get(r1.sessionId).flashlightOn, true);
  assert.equal(r2.state.players.get(r1.sessionId).flashlightOn, true);

  await sleep(1500);
  const drained = r1.state.players.get(r1.sessionId).flashlightBattery;
  assert.ok(drained < 96 && drained > 70, `Expected drained battery in (70, 96), got ${drained}`);

  r1.send('game:toggleFlashlight', { on: false });
  await sleep(250);
  assert.equal(r2.state.players.get(r1.sessionId).flashlightOn, false);
  const beforeRecharge = r1.state.players.get(r1.sessionId).flashlightBattery;
  await sleep(1200);
  const afterRecharge = r1.state.players.get(r1.sessionId).flashlightBattery;
  assert.ok(afterRecharge > beforeRecharge + 1.5, 'Battery should recharge slowly while OFF');

  // Walk to a flashlight cell item while draining flashlight to test refill
  let cellItem = null;
  for (const [, it] of r1.state.worldItems.entries()) {
    if (it.kind === 'cell') {
      cellItem = it;
      break;
    }
  }
  assert.ok(cellItem, 'Expected flashlight cell item on house map');
  r1.send('game:toggleFlashlight', { on: true });
  await moveBotAlongPath(r1, map, { x: cellItem.x, z: cellItem.z }, { stopDist: 1.2 });
  await sleep(1400);
  const prePickupBattery = r1.state.players.get(r1.sessionId).flashlightBattery;
  r1.send('game:toggleFlashlight', { on: false });
  await sleep(150);
  r1.send('game:interact', { targetId: cellItem.id });
  await sleep(250);
  const postPickupBattery = r1.state.players.get(r1.sessionId).flashlightBattery;
  assert.ok(
    postPickupBattery > prePickupBattery + 5 || postPickupBattery === 100,
    `Expected cell refill on pickup (${prePickupBattery} -> ${postPickupBattery})`,
  );

  r1.send('game:dropItemNoise', {});
  await sleep(250);

  const soundIds = new Set(cues.map((c) => c.soundId));
  assert.ok(soundIds.has('flashlight_toggle'), 'Expected flashlight_toggle cue');
  assert.ok(soundIds.has('item_drop'), 'Expected item_drop cue');
  assert.ok(soundIds.has('item_pickup'), 'Expected item_pickup cue');
  assert.ok(
    [...soundIds].some((id) => id.startsWith('footstep_wood_') || id.startsWith('footstep_carpet_')),
    `Expected house footstep cue, got ${[...soundIds].join(', ')}`,
  );

  const beforeInv = r1.state.players.get(r1.sessionId).inventory.length;
  r1.send('debug:giveItem', { kind: 'fuse' });
  await sleep(200);
  assert.equal(r1.state.players.get(r1.sessionId).inventory.length, beforeInv + 1);

  await r1.leave(true);
  await r2.leave(true);
  console.log('PASS: Flashlight sync, drain, recharge, cell refill & dev debug:giveItem');
}

async function testAiGrannyScreechAndFootstepCues() {
  console.log('\n--- M4 Live Test 2: AI Granny screech & grass footsteps AudioCues (forest) ---');
  const map = getMapConfig('forest');
  const c1 = new Client(wsUrl);
  const c2 = new Client(wsUrl);
  const cues = [];

  const r1 = await c1.create('escape_room', {
    mapId: 'forest',
    grannyMode: 'ai',
    maxPlayers: 4,
    playerName: 'BotA',
    seed: 7,
    protocolVersion: PROTOCOL_VERSION,
  });
  registerNoopHandlers(r1, {
    'game:audioCue': (cue) => cues.push(cue),
  });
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

  r1.send('game:toggleFlashlight', { on: true });
  let sawChase = false;
  let seq = 1;
  const route = [
    { x: -22, z: 18 },
    { x: -22, z: 2 },
    { x: -22, z: -13 },
  ];
  for (const wp of route) {
    if (sawChase) break;
    r1.send('game:dropItemNoise', {});
    seq = await moveBotAlongPath(r1, map, wp, {
      seqStart: seq,
      stopDist: 1.5,
      maxMs: 12000,
      sprint: true,
      stopIfNotAlive: true,
      onTick: (_me, g) => {
        if (g?.aiState === 'chase') sawChase = true;
      },
    });
    if (r1.state.aiGranny?.aiState === 'chase') sawChase = true;
  }
  await sleep(800);

  const soundIds = new Set(cues.map((c) => c.soundId));
  assert.ok(sawChase, `Expected AI Granny to enter CHASE; cues=${[...soundIds].join(',')}`);
  assert.ok(soundIds.has('granny_screech'), 'Expected granny_screech cue on CHASE');
  assert.ok(soundIds.has('footstep_granny'), 'Expected footstep_granny cue');
  assert.ok(
    [...soundIds].some((id) => id.startsWith('footstep_grass_') || id.startsWith('footstep_dirt_')),
    `Expected forest footstep cue, got ${[...soundIds].join(', ')}`,
  );

  await r1.leave(true);
  await r2.leave(true);
  console.log('PASS: AI Granny screech & footstep cues');
}

async function testProductionDebugDisabled() {
  console.log('\n--- M4 Live Test 3: NODE_ENV=production rejects debug:giveItem ---');
  const prodPort = await findFreePort(port + 100);
  const prodHttp = `http://127.0.0.1:${prodPort}`;
  const prodWs = `ws://127.0.0.1:${prodPort}`;
  const prodSrv = startServer(prodPort, { NODE_ENV: 'production' });
  try {
    await waitForServer(prodHttp);
    const c1 = new Client(prodWs);
    const c2 = new Client(prodWs);
    const errors = [];

    const r1 = await c1.create('escape_room', {
      mapId: 'apartment',
      grannyMode: 'ai',
      maxPlayers: 4,
      playerName: 'ProdTesterA',
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(r1, {
      'room:error': (e) => errors.push(e),
    });
    await sleep(150);
    const lookup = await (await fetch(`${prodHttp}/api/rooms/by-code/${r1.state.roomCode}`)).json();
    const r2 = await c2.joinById(lookup.roomId, {
      playerName: 'ProdTesterB',
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(r2);
    await sleep(150);

    r1.send('lobby:setReady', { ready: true });
    r2.send('lobby:setReady', { ready: true });
    await sleep(150);
    r1.send('lobby:startGame', {});
    await waitForPhase(r1, 'playing');

    const invBefore = r1.state.players.get(r1.sessionId).inventory.length;
    r1.send('debug:giveItem', { kind: 'fuse' });
    await sleep(250);
    assert.equal(r1.state.players.get(r1.sessionId).inventory.length, invBefore);
    assert.ok(errors.some((e) => e.code === 'DEBUG_DISABLED'));

    await r1.leave(true);
    await r2.leave(true);
    console.log('PASS: Production server rejected debug:giveItem');
  } finally {
    await stopServer(prodSrv);
  }
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    await testFlashlightSyncDrainRefillAndAudioCues();
    await testAiGrannyScreechAndFootstepCues();
    await testProductionDebugDisabled();
    console.log('\nPASSED: ALL M4 LIVE TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

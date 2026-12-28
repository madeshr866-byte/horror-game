import assert from 'node:assert/strict';
import { Client } from 'colyseus.js';
import {
  PROTOCOL_VERSION,
  applyDoorsToNavGrid,
  findPath,
  getMapConfig,
  getMapNavGrid,
} from '../../../shared/dist/index.js';
import {
  getPortConfig,
  registerNoopHandlers,
  sleep,
  startServer,
  stopServer,
  waitForPhase,
  waitForServer,
  yawTo,
} from './helpers.mjs';

const { port, httpUrl, wsUrl } = getPortConfig(2614);

async function createAndJoin(opts, extraNames = []) {
  const c0 = new Client(wsUrl);
  const r0 = await c0.create('escape_room', {
    protocolVersion: PROTOCOL_VERSION,
    ...opts,
  });
  registerNoopHandlers(r0);
  await sleep(150);
  const lookup = await (await fetch(`${httpUrl}/api/rooms/by-code/${r0.state.roomCode}`)).json();
  const rooms = [r0];
  for (const name of extraNames) {
    const c = new Client(wsUrl);
    const r = await c.joinById(lookup.roomId, {
      playerName: name,
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(r);
    rooms.push(r);
    await sleep(120);
  }
  return rooms;
}

async function walkTo(room, map, targetX, targetZ, label, seqRef, opts = {}) {
  const maxMs = opts.maxMs ?? 15000;
  const stopDist = opts.stopDist ?? 0.55;
  const sprint = opts.sprint ?? true;
  const stopWhen = opts.stopWhen;
  const baseGrid = getMapNavGrid(map.id);
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (stopWhen && stopWhen()) {
      const meNow = room.state.players.get(room.sessionId);
      if (meNow) {
        room.send('game:input', {
          seq: seqRef.v++,
          moveForward: 0,
          moveRight: 0,
          yaw: meNow.yaw,
          pitch: 0,
          sprint: false,
          crouch: false,
        });
      }
      return;
    }
    const me = room.state.players.get(room.sessionId);
    if (!me) throw new Error('Local player missing');
    if (Math.hypot(targetX - me.x, targetZ - me.z) <= stopDist) {
      room.send('game:input', {
        seq: seqRef.v++,
        moveForward: 0,
        moveRight: 0,
        yaw: me.yaw,
        pitch: 0,
        sprint: false,
        crouch: false,
      });
      return;
    }
    const doorEntries = map.doors.map((door) => {
      const ds = room.state.doors.get(door.id)?.state ?? door.initialState;
      return { door, state: ds === 'locked' ? 'locked' : 'open' };
    });
    for (const door of map.doors) {
      const ds = room.state.doors.get(door.id)?.state ?? door.initialState;
      if (ds === 'closed' && Math.hypot(door.position.x - me.x, door.position.z - me.z) <= 2.3) {
        room.send('game:interact', { targetId: door.id, slam: false });
      }
    }
    const grid = applyDoorsToNavGrid(baseGrid, doorEntries, me.role === 'granny' ? 'granny' : 'survivor');
    const path = findPath(grid, { x: me.x, z: me.z }, { x: targetX, z: targetZ }, true);
    const steer = path[0] ?? { x: targetX, z: targetZ };
    room.send('game:input', {
      seq: seqRef.v++,
      moveForward: 1,
      moveRight: 0,
      yaw: yawTo({ x: me.x, z: me.z }, steer),
      pitch: 0,
      sprint,
      crouch: false,
    });
    await sleep(50);
  }
  const me = room.state.players.get(room.sessionId);
  throw new Error(`Timed out walking to ${label} (${targetX},${targetZ}), at (${me.x.toFixed(2)},${me.z.toFixed(2)})`);
}

function getTrapEntries(room) {
  const arr = [];
  room.state.traps.forEach((t, id) => {
    arr.push({ id, x: t.x, z: t.z, ownerCleared: t.ownerCleared });
  });
  return arr;
}

async function testTrapsRootDisarmAndGrannyStun() {
  console.log('\n--- M5 Live Test 1: Bear trap root, disarm, and lured Granny stun ---');
  const map = getMapConfig('forest');
  const cues = [];
  const [rSurv, rGranny] = await createAndJoin(
    {
      mapId: 'forest',
      grannyMode: 'player',
      maxPlayers: 4,
      playerName: 'TrapVictim',
      seed: 101,
      matchSettings: {
        preset: 'custom',
        grannySpeedMultiplier: 1.0,
        hearingRadius: 12,
        survivorLives: 3,
        objectiveItemCount: 2,
        abilitiesEnabled: { scentPulse: true, lunge: true, bearTrap: true, doorLock: true },
        flashlightDrainMultiplier: 1.0,
        matchTimerSec: 0,
      },
    },
    ['TrapGranny'],
  );
  registerNoopHandlers(rSurv, { 'game:audioCue': (m) => cues.push(m) });
  registerNoopHandlers(rGranny, { 'game:audioCue': (m) => cues.push(m) });

  rSurv.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: rGranny.sessionId });
  rSurv.send('lobby:setReady', { ready: true });
  rGranny.send('lobby:setReady', { ready: true });
  await sleep(150);
  rSurv.send('lobby:startGame', {});
  await waitForPhase(rSurv, 'playing');

  const seqS = { v: 1 };
  const seqG = { v: 1 };

  rGranny.send('game:useAbility', { abilityId: 'scent_pulse' });
  await sleep(250);
  assert.ok(rGranny.state.grannyAbilities.scentPulseReadyAt > rGranny.state.serverTime);

  rGranny.send('game:useAbility', { abilityId: 'lunge' });
  await sleep(250);
  assert.ok(rGranny.state.grannyAbilities.lungeBoostUntil > rGranny.state.serverTime);

  // Trap 1 inside open ruins courtyard
  rGranny.send('game:useAbility', { abilityId: 'bear_trap' });
  await sleep(250);
  const t1 = getTrapEntries(rGranny)[0];
  assert.ok(t1, 'Expected Trap 1 placed');

  await walkTo(rGranny, map, t1.x + 4.0, t1.z + 1.5, 'GrannyAway1', seqG, { stopDist: 0.7, sprint: false });
  await walkTo(rSurv, map, t1.x, t1.z, 'Trap1', seqS, {
    stopDist: 0.25,
    maxMs: 25000,
    stopWhen: () => {
      const me = rSurv.state.players.get(rSurv.sessionId);
      return Boolean(me && me.rootedUntil > rSurv.state.serverTime);
    },
  });
  await sleep(100);
  const rootedMe = rSurv.state.players.get(rSurv.sessionId);
  assert.ok(rootedMe.rootedUntil > rSurv.state.serverTime, 'Survivor should be rooted by Bear Trap');
  assert.equal(getTrapEntries(rSurv).length, 0);
  const rootedX = rootedMe.x;
  const rootedZ = rootedMe.z;
  for (let i = 0; i < 6; i += 1) {
    rSurv.send('game:input', {
      seq: seqS.v++,
      moveForward: 1,
      moveRight: 0,
      yaw: 0,
      pitch: 0,
      sprint: true,
      crouch: false,
    });
    await sleep(60);
  }
  const stillRooted = rSurv.state.players.get(rSurv.sessionId);
  assert.ok(Math.hypot(stillRooted.x - rootedX, stillRooted.z - rootedZ) < 0.25);
  await sleep(2900);

  // Trap 2: Granny walks clear then steps back onto it -> stunned 2 s
  rGranny.send('game:useAbility', { abilityId: 'bear_trap' });
  await sleep(250);
  const t2 = getTrapEntries(rGranny)[0];
  assert.ok(t2, 'Expected Trap 2 placed');
  await walkTo(rGranny, map, t2.x + 2.5, t2.z, 'GrannyClearTrap2', seqG, { stopDist: 0.4, sprint: false });
  await sleep(150);
  assert.equal(getTrapEntries(rGranny)[0]?.ownerCleared, true);
  await walkTo(rGranny, map, t2.x, t2.z, 'GrannyIntoTrap2', seqG, {
    stopDist: 0.2,
    sprint: false,
    stopWhen: () => rGranny.state.grannyAbilities.stunnedUntil > rGranny.state.serverTime,
  });
  await sleep(100);
  assert.ok(rGranny.state.grannyAbilities.stunnedUntil > rGranny.state.serverTime);
  assert.equal(getTrapEntries(rGranny).length, 0);

  // Trap 3: wait for recharge -> place -> survivor disarms with 2 s hold
  const waitStart = Date.now();
  while (
    (rGranny.state.grannyAbilities.trapCharges < 1 ||
      rGranny.state.grannyAbilities.stunnedUntil > rGranny.state.serverTime) &&
    Date.now() - waitStart < 17000
  ) {
    await sleep(250);
  }
  assert.ok(rGranny.state.grannyAbilities.trapCharges >= 1);
  await sleep(200);
  rGranny.send('game:useAbility', { abilityId: 'bear_trap' });
  await sleep(250);
  const t3 = getTrapEntries(rGranny)[0];
  assert.ok(t3, 'Expected Trap 3 placed');
  await walkTo(rGranny, map, t3.x + 4.5, t3.z, 'GrannyAway3', seqG, { stopDist: 0.8, sprint: false });
  await walkTo(rSurv, map, t3.x - 1.35, t3.z, 'NearTrap3', seqS, { stopDist: 0.3, sprint: false });
  await sleep(150);
  rSurv.send('game:holdInteract', { active: true, targetKind: 'trap', targetId: t3.id });
  await sleep(2350);
  rSurv.send('game:holdInteract', { active: false });
  await sleep(200);
  assert.equal(getTrapEntries(rSurv).length, 0);
  const soundIds = new Set(cues.map((c) => c.soundId));
  assert.ok(soundIds.has('trap_trigger'));
  assert.ok(soundIds.has('trap_disarm'));

  await rSurv.leave(true);
  await rGranny.leave(true);
  console.log('PASS: Bear trap root, Granny stun, and survivor disarm');
}

async function testDownedReviveAndInvalidSettings() {
  console.log('\n--- M5 Live Test 2: Downed/Revive & invalid match settings rejection ---');
  const map = getMapConfig('forest');
  const errors = [];
  let downedMsg = null;
  let revivedMsg = null;

  const [rA, rB, rG] = await createAndJoin(
    {
      mapId: 'forest',
      grannyMode: 'player',
      maxPlayers: 4,
      playerName: 'SurvivorA',
      seed: 202,
      matchSettings: {
        preset: 'custom',
        grannySpeedMultiplier: 1.0,
        hearingRadius: 12,
        survivorLives: 1,
        objectiveItemCount: 2,
        abilitiesEnabled: { scentPulse: true, lunge: true, bearTrap: true, doorLock: true },
        flashlightDrainMultiplier: 1.0,
        matchTimerSec: 0,
      },
    },
    ['SurvivorB', 'GrannyP'],
  );

  registerNoopHandlers(rA, {
    'room:error': (e) => errors.push(e),
    'game:playerDowned': (m) => {
      downedMsg = m;
    },
    'game:playerRevived': (m) => {
      revivedMsg = m;
    },
  });
  registerNoopHandlers(rB);
  registerNoopHandlers(rG);

  rA.send('lobby:setMatchSettings', {
    settings: {
      preset: 'custom',
      grannySpeedMultiplier: 3.0,
      hearingRadius: 12,
      survivorLives: 1,
      objectiveItemCount: 2,
      abilitiesEnabled: { scentPulse: true, lunge: true, bearTrap: true, doorLock: true },
      flashlightDrainMultiplier: 1.0,
      matchTimerSec: 0,
    },
  });
  await sleep(200);
  assert.ok(errors.some((e) => e.code === 'INVALID_SETTINGS'));

  rA.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: rG.sessionId });
  rA.send('lobby:setReady', { ready: true });
  rB.send('lobby:setReady', { ready: true });
  rG.send('lobby:setReady', { ready: true });
  await sleep(150);
  rA.send('lobby:startGame', {});
  await waitForPhase(rA, 'playing');

  const seqG = { v: 1 };
  const seqB = { v: 1 };
  const sA = rA.state.players.get(rA.sessionId);
  await walkTo(rG, map, sA.x, sA.z, 'SurvivorA', seqG, { stopDist: 1.1, maxMs: 25000 });
  const aPos = rA.state.players.get(rA.sessionId);
  const gPos = rG.state.players.get(rG.sessionId);
  rG.send('game:input', {
    seq: seqG.v++,
    moveForward: 0,
    moveRight: 0,
    yaw: yawTo({ x: gPos.x, z: gPos.z }, { x: aPos.x, z: aPos.z }),
    pitch: 0,
    sprint: false,
    crouch: false,
  });
  await sleep(150);
  rG.send('game:attack', {});
  const downedWaitStart = Date.now();
  while (
    rA.state.players.get(rA.sessionId)?.status !== 'downed' &&
    Date.now() - downedWaitStart < 3500
  ) {
    await sleep(100);
  }
  const aAfterHit = rA.state.players.get(rA.sessionId);
  assert.equal(aAfterHit.status, 'downed');
  assert.ok(aAfterHit.downedUntil > rA.state.serverTime);
  assert.ok(downedMsg !== null);

  await walkTo(rG, map, aAfterHit.x + 6, aAfterHit.z - 2, 'GrannyStepAside', seqG, { stopDist: 1.0 });
  await walkTo(rB, map, aAfterHit.x + 1.0, aAfterHit.z, 'ReviveSpot', seqB, { stopDist: 0.6 });
  await sleep(120);
  rB.send('game:holdInteract', { active: true, targetKind: 'revive', targetId: rA.sessionId });
  await sleep(4350);
  rB.send('game:holdInteract', { active: false });
  await sleep(250);

  const aRevived = rA.state.players.get(rA.sessionId);
  assert.equal(aRevived.status, 'alive');
  assert.equal(aRevived.lives, 1);
  assert.ok(revivedMsg !== null);

  await rA.leave(true);
  await rB.leave(true);
  await rG.leave(true);
  console.log('PASS: Downed/Revive & invalid settings rejected');
}

async function testCellVsBatteryAndNoiseMaker() {
  console.log('\n--- M5 Live Test 3: Cell vs Battery & Noise Maker lure ---');
  const cues = [];
  const [r1, rG] = await createAndJoin(
    {
      mapId: 'house',
      grannyMode: 'player',
      maxPlayers: 4,
      playerName: 'CounterplayBot',
      seed: 303,
    },
    ['StillGranny'],
  );
  registerNoopHandlers(r1, { 'game:audioCue': (m) => cues.push(m) });
  registerNoopHandlers(rG);

  r1.send('lobby:setGrannySelection', { mode: 'host', targetSessionId: rG.sessionId });
  r1.send('lobby:setReady', { ready: true });
  rG.send('lobby:setReady', { ready: true });
  await sleep(150);
  r1.send('lobby:startGame', {});
  await waitForPhase(r1, 'playing');

  const map = getMapConfig('house');
  const seq = { v: 1 };

  r1.send('debug:giveItem', { kind: 'battery' });
  r1.send('debug:giveItem', { kind: 'noise_maker' });
  await sleep(250);

  let batteryWorld = null;
  let cellWorld = null;
  r1.state.worldItems.forEach((it) => {
    if (!batteryWorld && it.kind === 'battery') batteryWorld = it;
    if (!cellWorld && it.kind === 'cell') cellWorld = it;
  });
  assert.ok(batteryWorld && cellWorld);

  assert.equal(r1.state.players.get(r1.sessionId).inventory.length, 2);
  r1.send('game:throwNoiseMaker', { yaw: 0, pitch: 0 });
  await sleep(150);
  assert.equal(r1.state.players.get(r1.sessionId).inventory.length, 1);
  assert.equal(r1.state.thrownItems.length, 1);

  await sleep(1250);
  const soundIds = new Set(cues.map((c) => c.soundId));
  assert.ok(soundIds.has('noise_maker_throw'));
  assert.ok(soundIds.has('noise_maker_pop'));

  r1.send('game:toggleFlashlight', { on: true });
  await walkTo(r1, map, batteryWorld.x, batteryWorld.z, 'WorldBattery', seq, { stopDist: 1.0 });
  await sleep(1600);
  r1.send('game:toggleFlashlight', { on: false });
  await sleep(150);
  const prePickupBatt = r1.state.players.get(r1.sessionId).flashlightBattery;
  r1.send('game:interact', { targetId: batteryWorld.id });
  await sleep(250);
  const postBatt = r1.state.players.get(r1.sessionId).flashlightBattery;
  assert.ok(prePickupBatt < 95 && postBatt < 99 && postBatt - prePickupBatt < 5);
  assert.equal(r1.state.players.get(r1.sessionId).inventory.length, 2);

  await walkTo(r1, map, cellWorld.x, cellWorld.z, 'WorldCell', seq, { stopDist: 1.0 });
  r1.send('game:interact', { targetId: cellWorld.id });
  await sleep(250);
  assert.equal(r1.state.players.get(r1.sessionId).flashlightBattery, 100);

  await r1.leave(true);
  await rG.leave(true);

  const [f1, f2] = await createAndJoin(
    { mapId: 'forest', grannyMode: 'ai', maxPlayers: 4, playerName: 'LureBot', seed: 304 },
    ['LureWatch'],
  );
  registerNoopHandlers(f1);
  registerNoopHandlers(f2);
  f1.send('lobby:setReady', { ready: true });
  f2.send('lobby:setReady', { ready: true });
  await sleep(150);
  f1.send('lobby:startGame', {});
  await waitForPhase(f1, 'playing');

  f1.send('debug:giveItem', { kind: 'noise_maker' });
  await sleep(200);
  const mapF = getMapConfig('forest');
  const seqF = { v: 1 };
  await walkTo(f1, mapF, f1.state.aiGranny.x, f1.state.aiGranny.z + 10, 'NearForestGranny', seqF, {
    stopDist: 2.0,
    maxMs: 25000,
    sprint: true,
    stopWhen: () => {
      const m = f1.state.players.get(f1.sessionId);
      const g = f1.state.aiGranny;
      return Boolean(m && g && Math.hypot(g.x - m.x, g.z - m.z) <= 13.5);
    },
  });
  const meF = f1.state.players.get(f1.sessionId);
  const grF = f1.state.aiGranny;
  f1.send('game:throwNoiseMaker', { yaw: yawTo(meF, grF), pitch: 0 });
  let sawInvestigate = false;
  const lureStart = Date.now();
  while (Date.now() - lureStart < 3500) {
    if (f1.state.aiGranny.aiState === 'investigate' || f1.state.aiGranny.aiState === 'chase') {
      sawInvestigate = true;
      break;
    }
    await sleep(100);
  }
  assert.ok(sawInvestigate, `Expected AI Granny to investigate noise maker, stayed ${f1.state.aiGranny.aiState}`);
  await f1.leave(true);
  await f2.leave(true);
  console.log('PASS: Cell vs Battery & Noise Maker AI lure');
}

async function testMatchTimerEndsMatch() {
  console.log('\n--- M5 Live Test 4: Match timer ends match (Granny wins) ---');
  let endedMsg = null;
  const [r1, r2] = await createAndJoin(
    {
      mapId: 'apartment',
      grannyMode: 'ai',
      maxPlayers: 4,
      playerName: 'TimerA',
      matchSettings: {
        preset: 'normal',
        matchTimerSec: 10,
      },
    },
    ['TimerB'],
  );
  registerNoopHandlers(r1, {
    'game:matchEnded': (m) => {
      endedMsg = m;
    },
  });
  registerNoopHandlers(r2);

  r1.send('lobby:setReady', { ready: true });
  r2.send('lobby:setReady', { ready: true });
  await sleep(150);
  r1.send('lobby:startGame', {});
  await waitForPhase(r1, 'playing');

  assert.ok(r1.state.matchEndsAtMs > r1.state.serverTime);
  await waitForPhase(r1, 'ended', 14000);
  assert.equal(r1.state.winner, 'granny');
  assert.equal(endedMsg?.winner, 'granny');
  console.log('PASS: Match timer ended match (Granny wins)');

  await r1.leave(true);
  await r2.leave(true);
}

async function main() {
  const srv = startServer(port);
  try {
    await waitForServer(httpUrl);
    await testTrapsRootDisarmAndGrannyStun();
    await testDownedReviveAndInvalidSettings();
    await testCellVsBatteryAndNoiseMaker();
    await testMatchTimerEndsMatch();
    console.log('\nPASSED: ALL M5 LIVE TESTS');
  } finally {
    await stopServer(srv);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

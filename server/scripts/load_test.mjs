import { Client } from 'colyseus.js';

function parseArg(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  return process.argv[idx + 1];
}

const serverHttpUrl = parseArg('url', 'http://127.0.0.1:2588').replace(/\/$/, '');
const wsUrl = serverHttpUrl.replace(/^http/i, 'ws');
const tiers = parseArg('tiers', '2,5,10,15,20')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
const botsPerRoom = Math.max(2, Math.min(6, Number(parseArg('bots', '4'))));
const holdMs = Math.max(1500, Number(parseArg('holdMs', '4500')));
const protocolVersion = '1.0.0';

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function fetchMetrics() {
  const res = await fetch(`${serverHttpUrl}/metrics`);
  if (!res.ok) throw new Error(`/metrics returned ${res.status}`);
  return res.json();
}

async function spawnRoom(roomIndex) {
  const noop = () => {};
  const bindNoops = (r) => {
    r.onMessage('game:audioCue', noop);
    r.onMessage('game:started', noop);
    r.onMessage('game:doorUpdated', noop);
    r.onMessage('game:playerCaught', noop);
    r.onMessage('game:playerDowned', noop);
    r.onMessage('game:playerRevived', noop);
    r.onMessage('game:playerEscaped', noop);
    r.onMessage('game:interactionFeedback', noop);
    r.onMessage('game:matchEnded', noop);
    r.onMessage('net:pong', noop);
    r.onMessage('room:error', noop);
  };
  const hostClient = new Client(wsUrl);
  const hostRoom = await hostClient.create('escape_room', {
    mapId: 'apartment',
    grannyMode: 'ai',
    maxPlayers: botsPerRoom,
    playerName: `LoadHost${roomIndex}`,
    protocolVersion,
  });
  bindNoops(hostRoom);

  await sleep(15);
  const roomCode = hostRoom.state.roomCode;
  const rooms = [hostRoom];

  for (let b = 1; b < botsPerRoom; b += 1) {
    const client = new Client(wsUrl);
    const botRoom = await client.joinById(hostRoom.roomId, {
      playerName: `LoadBot${roomIndex}_${b}`,
      protocolVersion,
    });
    bindNoops(botRoom);
    rooms.push(botRoom);
  }

  for (const r of rooms) {
    r.send('lobby:setReady', { ready: true });
  }
  await sleep(40);
  hostRoom.send('lobby:startGame', {});

  let seq = 0;
  const interval = setInterval(() => {
    seq += 1;
    const angle = seq * 0.25 + roomIndex;
    for (let i = 0; i < rooms.length; i += 1) {
      rooms[i].send('game:input', {
        seq,
        moveForward: Math.sin(angle + i) > 0 ? 1 : -0.5,
        moveRight: Math.cos(angle + i) > 0.3 ? 1 : 0,
        yaw: angle % Math.PI,
        pitch: 0,
        sprint: i % 2 === 0,
        crouch: false,
      });
    }
  }, 50);

  return { roomCode, rooms, interval };
}

async function main() {
  console.log(
    `Load testing ${serverHttpUrl} with tiers=[${tiers.join(',')}] botsPerRoom=${botsPerRoom} holdMs=${holdMs}`,
  );
  const baseline = await fetchMetrics();
  console.log('Baseline metrics:', JSON.stringify(baseline));

  const results = [];
  for (const roomCount of tiers) {
    const active = [];
    let spawnError = null;
    const startMs = Date.now();
    try {
      for (let i = 0; i < roomCount; i += 1) {
        active.push(await spawnRoom(i));
      }
    } catch (err) {
      spawnError = err instanceof Error ? err.message : String(err);
    }

    await sleep(holdMs);
    const metrics = await fetchMetrics();
    const row = {
      targetRooms: roomCount,
      actualRooms: metrics.rooms,
      players: metrics.players,
      activeMatches: metrics.activeMatches,
      avgTickMs: metrics.avgTickMs,
      maxTickMs: metrics.maxTickMs,
      slowTicks: metrics.slowTicks,
      rssMb: metrics.memory.rssMb,
      heapUsedMb: metrics.memory.heapUsedMb,
      elapsedMs: Date.now() - startMs,
      spawnError,
    };
    results.push(row);
    console.log('Tier result:', JSON.stringify(row));

    for (const entry of active) {
      clearInterval(entry.interval);
      for (const r of entry.rooms) {
        try {
          await r.leave(true);
        } catch {
          // Ignore teardown errors.
        }
      }
    }
    await sleep(600);
  }

  console.log('\n=== SUMMARY ===');
  console.table(results);

  const outPath = parseArg('out', 'load-test-results.json');
  const { writeFileSync } = await import('node:fs');
  const report = {
    generatedAt: new Date().toISOString(),
    serverHttpUrl,
    botsPerRoom,
    holdMs,
    tiers,
    results,
  };
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`Wrote load test results to ${outPath}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

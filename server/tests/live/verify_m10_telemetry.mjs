/**
 * Live Colyseus integration test for Milestone 10 playtest instrumentation:
 *   1. Match end logs one structured JSON `match_summary` line with all required fields.
 *   2. Client `game:reportProblem` logs `player_problem_report` with sanitized note & net metrics.
 *   3. `GET /matches` returns last summaries + aggregate in dev mode.
 *   4. `GET /matches` returns 403 in production without METRICS_TOKEN, and 401/200 with METRICS_TOKEN.
 */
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

const { port, httpUrl, wsUrl } = getPortConfig(2626);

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
  const srv = startServer(port, { NODE_ENV: 'development' });
  try {
    await waitForServer(httpUrl);

    const c1 = new Client(wsUrl);
    const c2 = new Client(wsUrl);
    const r1 = await c1.create('escape_room', {
      mapId: 'apartment',
      grannyMode: 'ai',
      maxPlayers: 2,
      playerName: 'TelHost',
      protocolVersion: PROTOCOL_VERSION,
      matchSettings: {
        preset: 'normal',
        matchTimerSec: 10,
      },
    });
    const r2 = await c2.joinById(r1.roomId, {
      playerName: 'TelPeer',
      protocolVersion: PROTOCOL_VERSION,
    });
    registerNoopHandlers(r1);
    registerNoopHandlers(r2);

    await sleep(150);
    r1.send('lobby:setReady', { ready: true });
    r2.send('lobby:setReady', { ready: true });
    await sleep(120);
    r1.send('lobby:startGame', {});
    await waitForPhase(r1, 'playing');

    // Send a problem report with HTML tag + realistic net stats
    r1.send('game:reportProblem', {
      note: 'Door jitter <b>bad</b> near hall',
      pingMs: 42,
      lossPct: 2,
      snapAgeMs: 28,
      bufferSize: 3,
    });
    await sleep(250);

    await waitForPhase(r1, 'ended', 14000);
    await sleep(250);

    const logs = parseJsonLines(`${srv.logs.stdout}\n${srv.logs.stderr}`);
    const summaryLog = logs.find((l) => l.event === 'match_summary');
    assert.ok(summaryLog, 'Expected match_summary structured JSON log line');
    assert.equal(summaryLog.mapId, 'apartment');
    assert.equal(summaryLog.grannyMode, 'ai');
    assert.equal(summaryLog.playerCount, 2);
    assert.equal(summaryLog.settingsPreset, 'normal');
    assert.equal(summaryLog.winner, 'granny');
    assert.equal(typeof summaryLog.durationSec, 'number');
    assert.ok(Array.isArray(summaryLog.players) && summaryLog.players.length === 2);
    for (const key of [
      'catches',
      'escapes',
      'abilitiesUsed',
      'doorEvents',
      'trapTriggers',
      'trapDisarms',
      'hideEnters',
      'hideReveals',
      'disconnects',
    ]) {
      assert.equal(typeof summaryLog.counts?.[key], 'number', `Missing counts.${key}`);
    }
    console.log('PASS 1: match_summary JSON log emitted with all fields');

    const reportLog = logs.find((l) => l.event === 'player_problem_report');
    assert.ok(reportLog, 'Expected player_problem_report JSON log line');
    assert.equal(reportLog.roomCode, r1.state.roomCode);
    assert.equal(reportLog.mapId, 'apartment');
    assert.equal(reportLog.matchNumber, 1);
    assert.ok(!String(reportLog.note).includes('<b>'), 'Expected HTML stripped from report note');
    assert.equal(reportLog.net?.pingMs, 42);
    assert.equal(reportLog.net?.lossPct, 2);
    assert.equal(reportLog.net?.snapAgeMs, 28);
    assert.equal(reportLog.net?.bufferSize, 3);
    console.log('PASS 2: player_problem_report JSON log emitted & sanitized');

    const matchesRes = await fetch(`${httpUrl}/matches`);
    assert.equal(matchesRes.status, 200);
    const body = await matchesRes.json();
    assert.equal(body.count, 1);
    assert.equal(body.maxHistory, 50);
    assert.equal(body.matches[0].mapId, 'apartment');
    assert.equal(body.aggregate.totalMatches, 1);
    assert.equal(typeof body.aggregate.overallSurvivorWinRate, 'number');
    assert.equal(typeof body.aggregate.overallAvgDurationSec, 'number');
    assert.equal(typeof body.aggregate.overallAvgCatches, 'number');
    assert.ok(body.aggregate.byMap?.apartment);
    console.log('PASS 3: GET /matches in dev returned summary + aggregate');

    await r1.leave(true);
    await r2.leave(true);
  } finally {
    await stopServer(srv);
  }

  // Production without METRICS_TOKEN -> 403
  const prodPort1 = await findFreePort(port + 100);
  const prodSrv1 = startServer(prodPort1, { NODE_ENV: 'production', METRICS_TOKEN: '' });
  try {
    await waitForServer(`http://127.0.0.1:${prodPort1}`);
    const r = await fetch(`http://127.0.0.1:${prodPort1}/matches`);
    assert.equal(r.status, 403, `Expected 403 without METRICS_TOKEN, got ${r.status}`);
    console.log('PASS 4: GET /matches returns 403 in production without METRICS_TOKEN');
  } finally {
    await stopServer(prodSrv1);
  }

  // Production with METRICS_TOKEN -> 401 bad/missing, 200 valid
  const prodPort2 = await findFreePort(prodPort1 + 1);
  const secret = 'm10-test-token';
  const prodSrv2 = startServer(prodPort2, { NODE_ENV: 'production', METRICS_TOKEN: secret });
  try {
    await waitForServer(`http://127.0.0.1:${prodPort2}`);
    const rMissing = await fetch(`http://127.0.0.1:${prodPort2}/matches`);
    assert.equal(rMissing.status, 401);
    const rBad = await fetch(`http://127.0.0.1:${prodPort2}/matches`, {
      headers: { Authorization: 'Bearer wrong' },
    });
    assert.equal(rBad.status, 401);
    const rBearer = await fetch(`http://127.0.0.1:${prodPort2}/matches`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    assert.equal(rBearer.status, 200);
    const rHeader = await fetch(`http://127.0.0.1:${prodPort2}/matches`, {
      headers: { 'x-metrics-token': secret },
    });
    assert.equal(rHeader.status, 200);
    const rQuery = await fetch(`http://127.0.0.1:${prodPort2}/matches?token=${secret}`);
    assert.equal(rQuery.status, 200);
    console.log('PASS 5: GET /matches enforces METRICS_TOKEN (401/200)');
  } finally {
    await stopServer(prodSrv2);
  }

  console.log('\nPASSED: ALL M10 TELEMETRY LIVE TESTS');
}

main().catch((err) => {
  console.error('M10 TELEMETRY TEST FAILED:', err);
  process.exit(1);
});

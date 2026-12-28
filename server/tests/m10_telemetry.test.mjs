import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateMatchSummaries } from '../dist/monitoring/matchHistory.js';
import { parseReportProblemMessage } from '../dist/rooms/handlers.js';

function makeCounts(overrides = {}) {
  return {
    catches: 0,
    escapes: 0,
    abilitiesUsed: 0,
    doorEvents: 0,
    trapTriggers: 0,
    trapDisarms: 0,
    hideEnters: 0,
    hideReveals: 0,
    disconnects: 0,
    ...overrides,
  };
}

test('aggregateMatchSummaries computes per-map win rate, duration, catches, and hide success rate', () => {
  const report = aggregateMatchSummaries([
    {
      matchId: 'm1',
      roomCode: 'AAA111',
      matchNumber: 1,
      endedAtIso: '2026-12-21T00:00:00.000Z',
      mapId: 'apartment',
      grannyMode: 'ai',
      playerCount: 3,
      settingsPreset: 'normal',
      durationSec: 120,
      winner: 'survivors',
      reason: 'all_resolved',
      players: [],
      counts: makeCounts({ catches: 2, escapes: 2, hideEnters: 4, hideReveals: 1 }),
    },
    {
      matchId: 'm2',
      roomCode: 'AAA111',
      matchNumber: 2,
      endedAtIso: '2026-12-21T00:05:00.000Z',
      mapId: 'apartment',
      grannyMode: 'player',
      playerCount: 3,
      settingsPreset: 'hard',
      durationSec: 180,
      winner: 'granny',
      reason: 'all_eliminated',
      players: [],
      counts: makeCounts({ catches: 4, escapes: 0, hideEnters: 0, hideReveals: 0 }),
    },
    {
      matchId: 'm3',
      roomCode: 'BBB222',
      matchNumber: 1,
      endedAtIso: '2026-12-21T00:10:00.000Z',
      mapId: 'forest',
      grannyMode: 'ai',
      playerCount: 2,
      settingsPreset: 'easy',
      durationSec: 90,
      winner: 'survivors',
      reason: 'all_resolved',
      players: [],
      counts: makeCounts({ catches: 0, escapes: 2, hideEnters: 2, hideReveals: 0 }),
    },
  ]);

  assert.equal(report.totalMatches, 3);
  assert.equal(report.overallSurvivorWinRate, 0.67);
  assert.equal(report.overallAvgDurationSec, 130);
  assert.equal(report.overallAvgCatches, 2);
  assert.equal(report.overallHideSuccessRate, 0.83); // 1 - 1/6

  assert.equal(report.byMap.apartment.matches, 2);
  assert.equal(report.byMap.apartment.survivorWinRate, 0.5);
  assert.equal(report.byMap.apartment.avgDurationSec, 150);
  assert.equal(report.byMap.apartment.avgCatches, 3);
  assert.equal(report.byMap.apartment.hideSuccessRate, 0.75);

  assert.equal(report.byMap.forest.matches, 1);
  assert.equal(report.byMap.forest.survivorWinRate, 1);
  assert.equal(report.byMap.forest.hideSuccessRate, 1);
});

test('aggregateMatchSummaries returns null hideSuccessRate when zero hides occurred', () => {
  const report = aggregateMatchSummaries([]);
  assert.equal(report.totalMatches, 0);
  assert.equal(report.overallHideSuccessRate, null);
  assert.deepEqual(report.byMap, {});
});

test('parseReportProblemMessage strips HTML, caps length, and clamps network stats', () => {
  const parsed = parseReportProblemMessage({
    note: '  Lag <script>alert(1)</script> spike\u0000 ' + 'x'.repeat(400),
    pingMs: 99999,
    lossPct: -5,
    snapAgeMs: 42.6,
    bufferSize: 500,
  });
  assert.ok(parsed);
  assert.ok(!parsed.note.includes('<script>'));
  assert.ok(!parsed.note.includes('\u0000'));
  assert.equal(parsed.note.length, 300);
  assert.equal(parsed.pingMs, 10000);
  assert.equal(parsed.lossPct, 0);
  assert.equal(parsed.snapAgeMs, 43);
  assert.equal(parsed.bufferSize, 200);

  assert.equal(parseReportProblemMessage(null), null);
  assert.equal(parseReportProblemMessage({ note: '   ', pingMs: 10 }), null);
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LOADING_TIPS,
  LOBBY_CHAT_MAX_LENGTH,
  LOBBY_CHAT_RATE_MAX,
  LOBBY_CHAT_RATE_WINDOW_MS,
  MAP_SUMMARIES,
  pickRandomMapId,
  pickRotatedGrannySessionId,
  resolveMapVote,
  sanitizeChatMessage,
} from '../../shared/dist/index.js';
import {
  parseCreateRoomOptions,
  parseLobbyChatMessage,
  parseSetMapSelectionMessage,
  parseVoteMapMessage,
} from '../../server/dist/rooms/handlers.js';
import { SlidingWindowRateLimiter } from '../../server/dist/security/rateLimiter.js';

describe('Milestone 9 — Map Selection Metadata & Voting', () => {
  it('exposes sizeLabel, difficulty, and recommendedPlayers on all 4 map summaries', () => {
    assert.equal(MAP_SUMMARIES.length, 4);
    for (const s of MAP_SUMMARIES) {
      assert.match(s.sizeLabel, /^\d+ × \d+ m$/);
      assert.ok(['Easy', 'Normal', 'Hard'].includes(s.difficulty));
      assert.ok(s.recommendedPlayers.length >= 3);
    }
    const office = MAP_SUMMARIES.find((s) => s.id === 'office');
    assert.equal(office?.sizeLabel, '50 × 36 m');
    const forest = MAP_SUMMARIES.find((s) => s.id === 'forest');
    assert.equal(forest?.sizeLabel, '80 × 80 m');
  });

  it('picks the highest vote count and ignores disconnected voters', () => {
    const votes = new Map([
      ['p1', 'office'],
      ['p2', 'office'],
      ['ghost1', 'forest'],
      ['ghost2', 'forest'],
      ['ghost3', 'forest'],
    ]);
    const connected = new Set(['p1', 'p2']);
    const result = resolveMapVote(votes, connected, 'apartment');
    assert.equal(result.mapId, 'office');
    assert.equal(result.tied, false);
    assert.equal(result.totalVotes, 2);
    assert.equal(result.counts.forest, 0);
  });

  it('breaks ties randomly between tied winners only and falls back when no votes exist', () => {
    const tiedVotes = new Map([
      ['p1', 'house'],
      ['p2', 'forest'],
    ]);
    const connected = new Set(['p1', 'p2']);
    const first = resolveMapVote(tiedVotes, connected, 'apartment', () => 0.05);
    const second = resolveMapVote(tiedVotes, connected, 'apartment', () => 0.95);
    assert.equal(first.tied, true);
    assert.equal(second.tied, true);
    assert.equal(first.mapId, 'house');
    assert.equal(second.mapId, 'forest');

    const empty = resolveMapVote(new Map(), connected, 'office');
    assert.equal(empty.mapId, 'office');
    assert.equal(empty.totalVotes, 0);
    assert.equal(empty.tied, false);

    assert.equal(pickRandomMapId(() => 0.0), 'apartment');
    assert.equal(pickRandomMapId(() => 0.99), 'office');
  });
});

describe('Milestone 9 — Rematch Granny Role Rotation', () => {
  it('rotates deterministically across players, wraps around, and handles departed Granny', () => {
    const players = ['s1', 's2', 's3'];
    assert.equal(pickRotatedGrannySessionId(players, 's1'), 's2');
    assert.equal(pickRotatedGrannySessionId(players, 's2'), 's3');
    assert.equal(pickRotatedGrannySessionId(players, 's3'), 's1');
    assert.equal(pickRotatedGrannySessionId(players, 'departed'), 's1');
    assert.equal(pickRotatedGrannySessionId(['solo'], 'solo'), 'solo');
    assert.equal(pickRotatedGrannySessionId([], 's1'), '');
  });
});

describe('Milestone 9 — Lobby Chat Sanitization, Rate Limiting & Parsers', () => {
  it('sanitizes HTML, control characters, profanity placeholders, and enforces max length', () => {
    assert.equal(
      sanitizeChatMessage('  <b>Hello</b>   badword!\u0007  '),
      'Hello *******!',
    );
    assert.equal(sanitizeChatMessage('   <script></script>   '), null);
    assert.equal(sanitizeChatMessage(12345), null);
    const longMsg = 'a'.repeat(LOBBY_CHAT_MAX_LENGTH + 50);
    assert.equal(sanitizeChatMessage(longMsg)?.length, LOBBY_CHAT_MAX_LENGTH);
    assert.ok(LOADING_TIPS.length >= 5);
  });

  it('enforces lobby chat sliding-window rate limits and resets after window', () => {
    const limiter = new SlidingWindowRateLimiter(LOBBY_CHAT_RATE_MAX, LOBBY_CHAT_RATE_WINDOW_MS);
    for (let i = 0; i < LOBBY_CHAT_RATE_MAX; i += 1) {
      assert.equal(limiter.allow('p1', 1000 + i * 100), true);
    }
    assert.equal(limiter.allow('p1', 2000), false);
    assert.equal(limiter.allow('p2', 2000), true);
    assert.equal(limiter.allow('p1', 1000 + LOBBY_CHAT_RATE_WINDOW_MS + 10), true);
  });

  it('validates map selection, vote, chat, and create-room option payloads', () => {
    assert.deepEqual(
      parseSetMapSelectionMessage({ mode: 'vote' }),
      { mode: 'vote' },
    );
    assert.deepEqual(
      parseSetMapSelectionMessage({ mode: 'fixed', mapId: 'house' }),
      { mode: 'fixed', mapId: 'house' },
    );
    assert.equal(parseSetMapSelectionMessage({ mode: 'invalid' }), null);
    assert.equal(parseSetMapSelectionMessage({ mode: 'fixed', mapId: 'mars' }), null);
    assert.deepEqual(parseVoteMapMessage({ mapId: 'forest' }), { mapId: 'forest' });
    assert.equal(parseVoteMapMessage({ mapId: 'castle' }), null);
    assert.deepEqual(parseLobbyChatMessage({ text: '  gg wp  ' }), { text: 'gg wp' });
    assert.equal(parseLobbyChatMessage({ text: '' }), null);
    assert.equal(
      parseCreateRoomOptions({ mapId: 'office', mapSelectionMode: 'vote', grannyMode: 'player', maxPlayers: 4 }).mapSelectionMode,
      'vote',
    );
  });
});

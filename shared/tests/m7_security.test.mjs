import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  INTERPOLATION_DELAY_MS,
  MAX_PLAYER_NAME_LENGTH,
  PROTOCOL_VERSION,
  isValidRoomCodeFormat,
  sanitizePlayerName,
} from '../dist/index.js';
import { SlidingWindowRateLimiter } from '../../server/dist/security/rateLimiter.js';
import {
  isOriginAllowed,
  parseTrustProxy,
  resolveClientIpFromHeaders,
} from '../../server/dist/config.js';

describe('Milestone 7 Security & Hardening', () => {
  it('exposes a semver protocol version and default interpolation delay', () => {
    assert.match(PROTOCOL_VERSION, /^\d+\.\d+\.\d+$/);
    assert.equal(INTERPOLATION_DELAY_MS, 110);
  });

  it('sanitizes player names (XSS tags, control chars, length, profanity placeholders)', () => {
    assert.equal(sanitizePlayerName('<script>alert(1)</script> Alice', 'Host'), 'alert1 Alice');
    assert.equal(sanitizePlayerName('   <b>Bob</b>\x00\n  ', 'Host'), 'Bob');
    assert.equal(sanitizePlayerName('badword player', 'Host'), '******* player');
    assert.equal(sanitizePlayerName('<script>badword</script> Host', 'Host'), '******* Host');
    assert.equal(sanitizePlayerName('   ', 'Fallback'), 'Fallback');
    assert.equal(sanitizePlayerName('A'.repeat(40), 'Host').length, MAX_PLAYER_NAME_LENGTH);
    assert.equal(sanitizePlayerName(12345, 'Host'), 'Host');
  });

  it('validates room code format', () => {
    assert.equal(isValidRoomCodeFormat('ABCDEF'), true);
    assert.equal(isValidRoomCodeFormat('AB12CD'), true);
    assert.equal(isValidRoomCodeFormat('ab12cd'), true);
    assert.equal(isValidRoomCodeFormat('ABC'), false);
    assert.equal(isValidRoomCodeFormat('ABC-123'), false);
    assert.equal(isValidRoomCodeFormat('ABCDEFGHI'), false);
  });

  it('enforces sliding-window rate limits per key and resets after window', () => {
    const limiter = new SlidingWindowRateLimiter(3, 1000);
    assert.equal(limiter.allow('c1', 100), true);
    assert.equal(limiter.allow('c1', 200), true);
    assert.equal(limiter.allow('c1', 300), true);
    assert.equal(limiter.allow('c1', 400), false);
    // Independent key is unaffected
    assert.equal(limiter.allow('c2', 400), true);
    // After window elapses past 100ms entry
    assert.equal(limiter.allow('c1', 1101), true);
    limiter.clearKey('c1');
    assert.equal(limiter.allow('c1', 1102), true);
  });

  it('allows localhost origins in non-production and rejects unknown origins', () => {
    assert.equal(isOriginAllowed(undefined), true);
    assert.equal(isOriginAllowed('http://localhost:5173'), true);
    assert.equal(isOriginAllowed('http://127.0.0.1:4173'), true);
    assert.equal(isOriginAllowed('https://evil.example.com'), false);
  });

  it('parses TRUST_PROXY and resolves X-Forwarded-For only when enabled', () => {
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy('0'), false);
    assert.equal(parseTrustProxy('false'), false);
    assert.equal(parseTrustProxy('1'), 1);
    assert.equal(parseTrustProxy('2'), 2);
    assert.equal(parseTrustProxy('true'), true);

    const headers = { 'x-forwarded-for': 'spoof.1.2.3, 203.0.113.9' };
    assert.equal(resolveClientIpFromHeaders(headers, '127.0.0.1', false), '127.0.0.1');
    assert.equal(resolveClientIpFromHeaders(headers, '127.0.0.1', 1), '203.0.113.9');
    assert.equal(resolveClientIpFromHeaders(headers, '127.0.0.1', 2), 'spoof.1.2.3');
    assert.equal(resolveClientIpFromHeaders(headers, '127.0.0.1', true), 'spoof.1.2.3');
  });
});

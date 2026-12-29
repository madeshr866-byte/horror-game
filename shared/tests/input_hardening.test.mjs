import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidMapId, normalizeAngle } from '../dist/index.js';

test('normalizeAngle terminates and stays in range for hostile values', () => {
  for (const value of [1e300, -1e300, 1e18, Number.MAX_VALUE, Infinity, NaN, 10, -10]) {
    const result = normalizeAngle(value);
    assert.ok(result >= -Math.PI && result <= Math.PI, `${value} -> ${result}`);
  }
  assert.ok(Math.abs(normalizeAngle(Math.PI * 2 + 0.5) - 0.5) < 1e-9);
});

test('isValidMapId rejects inherited object keys', () => {
  for (const id of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
    assert.equal(isValidMapId(id), false, id);
  }
  assert.equal(isValidMapId('apartment'), true);
});

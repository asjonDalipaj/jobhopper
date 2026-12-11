import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PEEK_POOL, pickPeeks } from './peeks.ts';
import { FORBIDDEN_POSES } from './stickers.ts';

const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

test('two peeks, one on each side, with two different poses', () => {
  for (let seed = 1; seed < 200; seed++) {
    const [left, right] = pickPeeks(seeded(seed));
    assert.equal(left.side, 'left');
    assert.equal(right.side, 'right');
    assert.notEqual(left.pose, right.pose);
    assert.ok(PEEK_POOL.includes(left.pose) && PEEK_POOL.includes(right.pose));
  }
});

test('no peek is ever angry or crying', () => {
  for (const pose of PEEK_POOL) assert.ok(!FORBIDDEN_POSES.includes(pose));
});

test('the look stays in range: small, near the edge, a gentle tilt toward the headline', () => {
  for (let seed = 1; seed < 200; seed++) {
    for (const peek of pickPeeks(seeded(seed))) {
      assert.ok(peek.width >= 70 && peek.width <= 90);
      assert.ok(peek.top >= 40 && peek.top <= 150);
      assert.ok(Math.abs(peek.rotate) >= 8 && Math.abs(peek.rotate) <= 18);
      assert.equal(Math.sign(peek.rotate), peek.side === 'left' ? 1 : -1);
    }
  }
});

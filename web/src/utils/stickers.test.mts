import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moodFor, MOODS, FORBIDDEN_POSES, STICKER_CHANCE, MIN_GAP, hashString, stickerPose, thinStickers, type Mood } from './stickers.ts';

const keys = Array.from({ length: 2000 }, (_, i) => `greenhouse-${i * 7919}`);

test('hashString is stable and spreads', () => {
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
  assert.ok(hashString('') >= 0);
});

test('a job always gets the same sticker (or none), however the list is sorted or paged', () => {
  for (const k of keys.slice(0, 200)) assert.equal(stickerPose(k, 'strong'), stickerPose(k, 'strong'));
});

test('about one card in five carries a sticker', () => {
  const n = keys.filter((k) => stickerPose(k, 'strong') !== null).length / keys.length;
  assert.ok(Math.abs(n - STICKER_CHANCE) < 0.04, `density ${n}`);
});

test('the pose comes from the verdict\'s mood pool', () => {
  for (const mood of Object.keys(MOODS) as Mood[]) {
    for (const k of keys) {
      const pose = stickerPose(k, mood);
      if (pose !== null) assert.ok(MOODS[mood].includes(pose), `${mood} got ${pose}`);
    }
  }
});

test('no angry or crying pose is in any pool', () => {
  for (const pool of Object.values(MOODS)) for (const p of pool) assert.ok(!FORBIDDEN_POSES.includes(p), `pose ${p}`);
});

test('every pool has poses and every pose is a real sticker file number (1 to 32)', () => {
  for (const pool of Object.values(MOODS)) {
    assert.ok(pool.length >= 4);
    for (const p of pool) assert.ok(Number.isInteger(p) && p >= 1 && p <= 32);
  }
});

test('thinStickers keeps stickers at least MIN_GAP cards apart and never adds one', () => {
  const dense = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 5 : null));
  const out = thinStickers(dense);
  assert.equal(out.length, dense.length);
  let last = -Infinity;
  out.forEach((p, i) => {
    if (p !== null) {
      assert.ok(i - last >= MIN_GAP, `gap at ${i}`);
      last = i;
      assert.equal(p, dense[i]);
    }
  });
  assert.equal(out[0], 5, 'the first sticker stays');
  assert.deepEqual(thinStickers(out), out, 'idempotent');
});

test('thinStickers leaves a sparse list alone and handles empty input', () => {
  const sparse = [null, 3, null, null, null, 7, null];
  assert.deepEqual(thinStickers(sparse), sparse);
  assert.deepEqual(thinStickers([]), []);
});

test('after thinning, a long list still carries a sticker on roughly one card in six to seven', () => {
  const poses = keys.map((k) => stickerPose(k, 'strong'));
  const kept = thinStickers(poses).filter((p) => p !== null).length / keys.length;
  assert.ok(kept > 0.1 && kept <= STICKER_CHANCE, `combined density ${kept}`);
});

test('moodFor: applied beats the verdict; a pass or an unjudged card borrows the gentle weak pool', () => {
  assert.equal(moodFor('strong', true), 'applied');
  assert.equal(moodFor('strong', false), 'strong');
  assert.equal(moodFor('fair', false), 'fair');
  assert.equal(moodFor('no', false), 'weak');
  assert.equal(moodFor(null, false), 'weak');
  assert.equal(moodFor(undefined, false), 'weak');
});

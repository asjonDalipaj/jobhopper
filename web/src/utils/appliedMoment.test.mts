import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOMENT, PASTEL, waveOptions, celebrationPose, isFreshMark } from './appliedMoment.ts';
import { MOODS } from './stickers.ts';

test('three soft waves, 400 ms apart, slow and floaty', () => {
  assert.equal(MOMENT.waves, 3);
  assert.equal(MOMENT.waveGapMs, 400);
  for (let i = 0; i < MOMENT.waves; i++) {
    const o = waveOptions(i, { x: 0.5, y: 0.4 });
    assert.ok(o.startVelocity! >= 18 && o.startVelocity! <= 26, `velocity ${o.startVelocity}`);
    assert.ok(o.gravity! >= 0.35 && o.gravity! <= 0.55, `gravity ${o.gravity}`);
    assert.ok(o.ticks! >= 280 && o.ticks! <= 360);
    assert.deepEqual(o.origin, { x: 0.5, y: 0.4 });
    assert.equal(o.disableForReducedMotion, true);
  }
});

test('the palette is pastel and each wave uses it', () => {
  assert.ok(PASTEL.length >= 6);
  assert.ok(PASTEL.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
  assert.ok(!PASTEL.includes('#2b2230'), 'no ink-coloured confetti');
  assert.deepEqual(waveOptions(1, { x: 0, y: 0 }).colors, [...PASTEL]);
});

test('waves get a little lighter: the last one is the smallest', () => {
  const counts = [0, 1, 2].map((i) => waveOptions(i, { x: 0, y: 0 }).particleCount!);
  assert.ok(counts[0] > counts[2]);
});

test('the wash finishes inside the moment, which lasts about three seconds', () => {
  assert.ok(MOMENT.washMs <= MOMENT.totalMs);
  assert.ok(MOMENT.totalMs >= 2500 && MOMENT.totalMs <= 3200);
});

test('the celebrating sticker is a stable pick from the applied mood', () => {
  for (const key of ['a-1', 'b-2', 'lever-xyz']) {
    assert.equal(celebrationPose(key), celebrationPose(key));
    assert.ok(MOODS.applied.includes(celebrationPose(key)));
  }
});

test('only a mark made in the last few seconds plays the moment, not a snapshot flipping later', () => {
  const now = Date.parse('2026-12-11T12:00:10Z');
  assert.equal(isFreshMark('2026-12-11T12:00:08Z', now), true);
  assert.equal(isFreshMark('2026-12-11T11:59:00Z', now), false);
  assert.equal(isFreshMark('not a date', now), false);
  assert.equal(isFreshMark(null, now), false);
});

test('freshness boundaries: a second of clock skew is fine, five seconds old is not, the future is not', () => {
  const now = Date.parse('2026-12-11T12:00:10Z');
  assert.equal(isFreshMark('2026-12-11T12:00:11Z', now), true, '1 s ahead');
  assert.equal(isFreshMark('2026-12-11T12:00:11.5Z', now), false, 'more than 1 s ahead');
  assert.equal(isFreshMark('2026-12-11T12:00:05.1Z', now), true, 'just under 5 s old');
  assert.equal(isFreshMark('2026-12-11T12:00:05Z', now), false, 'exactly 5 s old');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitOf, rankByFit } from './rank.ts';

test('fitOf uses the score, and the middle of the verdict band for rows judged before scores existed', () => {
  assert.equal(fitOf({ score: 91, verdict: 'strong' }), 91);
  assert.equal(fitOf({ score: null, verdict: 'strong' }), 88);
  assert.equal(fitOf({ score: null, verdict: 'weak' }), 37);
  assert.equal(fitOf({ score: null, verdict: null }), -1);
});

test('a legacy strong still outranks a scored fair', () => {
  assert.ok(fitOf({ score: null, verdict: 'strong' }) > fitOf({ score: 70, verdict: 'fair' }));
});

test('rankByFit sorts best first and keeps the incoming (date) order for equal fits', () => {
  const rows = [
    { id: 'a', score: 80, verdict: 'strong' as const },
    { id: 'b', score: 94, verdict: 'strong' as const },
    { id: 'c', score: 80, verdict: 'fair' as const },
    { id: 'd', score: null, verdict: null },
  ];
  assert.deepEqual(rankByFit(rows).map((r) => r.id), ['b', 'a', 'c', 'd']);
});

test('rankByFit does not mutate its input', () => {
  const rows = [{ score: 1, verdict: 'weak' as const }, { score: 2, verdict: 'weak' as const }];
  const copy = [...rows];
  rankByFit(rows);
  assert.deepEqual(rows, copy);
});

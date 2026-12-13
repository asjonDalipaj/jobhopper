import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleVerdicts } from './verdictChips.ts';

const counts = { relevant: 41, strong: 9, fair: 30, weak: 300, unjudged: 0, no: 0, all: 415 } as const;

test('a verdict chip with nothing behind it is not offered', () => {
  assert.deepEqual(visibleVerdicts(counts, 'relevant'), ['relevant', 'strong', 'fair', 'weak', 'all']);
});

test('...unless it is the one currently selected, so the choice stays visible', () => {
  assert.ok(visibleVerdicts(counts, 'unjudged').includes('unjudged'));
  assert.ok(visibleVerdicts(counts, 'no').includes('no'));
});

test('chips with rows come back in the fixed display order', () => {
  assert.deepEqual(visibleVerdicts({ ...counts, unjudged: 5, no: 4 }, 'all'), ['relevant', 'strong', 'fair', 'weak', 'unjudged', 'no', 'all']);
});

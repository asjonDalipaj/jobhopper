import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewJob } from './utils.ts';

const NOW = Date.parse('2026-12-13T12:00:00Z');
const days = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

test('a role posted in the last 3 days is new, even if the scan saw it long ago', () => {
  assert.equal(isNewJob({ posted_at: days(1), first_seen: days(30) }, NOW), true);
});

test('an old posting on a board added today is not new', () => {
  assert.equal(isNewJob({ posted_at: days(20), first_seen: days(0) }, NOW), false);
  assert.equal(isNewJob({ posted_at: days(3.5), first_seen: days(0) }, NOW), false);
});

test('an undated role falls back to when it was first seen', () => {
  assert.equal(isNewJob({ posted_at: null, first_seen: days(1) }, NOW), true);
  assert.equal(isNewJob({ posted_at: null, first_seen: days(5) }, NOW), false);
});

test('no dates at all, or an unreadable date, is not new', () => {
  assert.equal(isNewJob({}, NOW), false);
  assert.equal(isNewJob({ posted_at: 'soon', first_seen: days(1) }, NOW), true);
  assert.equal(isNewJob({ posted_at: 'soon', first_seen: 'x' }, NOW), false);
});

test('a posting date in the future is not trusted: it falls back to when the role was first seen', () => {
  assert.equal(isNewJob({ posted_at: '2027-06-01T00:00:00Z', first_seen: days(10) }, NOW), false);
  assert.equal(isNewJob({ posted_at: '2027-06-01T00:00:00Z', first_seen: days(1) }, NOW), true);
  assert.equal(isNewJob({ posted_at: new Date(NOW + 3_600_000).toISOString() }, NOW), true); // an hour of clock slop is fine
});

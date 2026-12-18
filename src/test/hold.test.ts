import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// paths.ts captures JOBHOPPER_HOME at load, so set it before anything that reads state is imported.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-hold-'));
const { holdBoards } = await import('../sources/hold.js');
const { markBlocked, blockedUntil, markAggregator } = await import('../sources/throttle.js');
const { rateLimitedFrom, RateLimited } = await import('../sources/html.js');

import type { CompanyEntry } from '../sources/companies.js';
const wk = (n: string): CompanyEntry => ({ name: n, ats: 'workable', token: n });
const gh = (n: string): CompanyEntry => ({ name: n, ats: 'greenhouse', token: n });
const HOUR = 3_600_000;

test('a kind that answered 429 is held until its Retry-After passes, and only that kind', () => {
  const now = Date.parse('2026-12-18T13:00:00Z');
  markBlocked('workable', now + 2 * HOUR);
  const { run, held } = holdBoards([wk('a'), gh('b'), wk('c')], now);
  assert.deepEqual(run.map((c) => c.name), ['b']);
  assert.equal(held.length, 1);
  assert.match(held[0]!, /workable: 2 board\(s\) skipped, rate limited until /);
  const later = holdBoards([wk('a'), gh('b')], now + 3 * HOUR);
  assert.equal(later.run.length, 2, 'an expired block holds nothing');
  assert.equal(blockedUntil('workable', now + 3 * HOUR), 0);
});

test('Workable is scanned at most every six hours; a single named board is never held by the cadence', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  markAggregator('boards:workable', now - 2 * HOUR);
  assert.equal(holdBoards([wk('a'), wk('b'), gh('c')], now).run.length, 1);
  assert.match(holdBoards([wk('a'), wk('b')], now).held[0]!, /next scan after /);
  assert.equal(holdBoards([wk('a')], now).run.length, 1);
  assert.equal(holdBoards([wk('a'), wk('b')], now + 5 * HOUR).run.length, 2, 'due again after six hours');
});

test('rateLimitedFrom reads the full Retry-After (not the short wait cap), defaults to half an hour and caps at six', () => {
  const now = 1_000_000;
  const at = (h: string | null) => rateLimitedFrom('workable', new Response('', { status: 429, headers: h ? { 'Retry-After': h } : {} }), now).untilMs - now;
  assert.equal(at('7287'), 7_287_000);
  assert.equal(at(null), 30 * 60_000);
  assert.equal(at('999999'), 6 * HOUR);
  assert.ok(rateLimitedFrom('workable', new Response('', { status: 429 }), now) instanceof RateLimited);
});

test('the Workable cadence is marked only for a kind that fetched at least one board without error', async () => {
  const { markBoardsScanned } = await import('../sources/hold.js');
  const { aggregatorDue } = await import('../sources/throttle.js');
  const now = Date.parse('2026-12-20T00:00:00Z');
  markBoardsScanned([], now);
  assert.equal(aggregatorDue('boards:workable', 6 * HOUR, now + 1), true, 'nothing fetched cleanly, nothing marked');
  markBoardsScanned(['workable', 'greenhouse'], now);
  assert.equal(aggregatorDue('boards:workable', 6 * HOUR, now + HOUR), false);
  assert.equal(aggregatorDue('boards:greenhouse', 6 * HOUR, now + HOUR), true, 'other kinds keep no cadence');
});

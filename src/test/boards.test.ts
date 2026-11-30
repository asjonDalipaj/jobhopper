import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Point the DB at a throwaway home BEFORE anything opens it.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-boards-'));

const { getDb } = await import('../db/connection.js');
const { upsertJob, markCappedBoards, purgeStaleAndOffMarket } = await import('../db/jobs-repo.js');

const job = (source: string, externalId: string, company: string, postedAt: string | null) => ({
  source,
  externalId,
  company,
  title: 'Backend Engineer',
  location: 'Amsterdam, Netherlands',
  url: `https://example.test/${source}/${externalId}`,
  description: 'Build things',
  postedAt,
  lastSeen: '2020-01-01T00:00:00.000Z',
});

test('markCappedBoards records a board, and only that board', () => {
  upsertJob(job('workday', 'a1', 'Acme', '2020-01-01T00:00:00.000Z'));
  upsertJob(job('greenhouse', 'b1', 'Acme', '2020-01-01T00:00:00.000Z'));

  markCappedBoards([{ company: 'Acme', source: 'workday' }]);

  const rows = getDb()
    .prepare('SELECT source FROM board_state WHERE company = ? ORDER BY source')
    .all('Acme') as Array<{ source: string }>;
  assert.deepEqual(rows.map((r) => r.source), ['workday']);
});

test('a capped board survives the purge; the same row on a normal board does not', () => {
  // Both rows are stale by date and unseen by last_seen: only the flag differs.
  const before = getDb().prepare('SELECT count(*) n FROM jobs').get() as { n: number };
  assert.ok(before.n >= 2);

  purgeStaleAndOffMarket();

  const left = getDb().prepare('SELECT source FROM jobs ORDER BY source').all() as Array<{ source: string }>;
  assert.deepEqual(left.map((r) => r.source), ['workday'], 'the capped board row is kept, the other is not');
});

test('markCappedBoards is idempotent', () => {
  assert.doesNotThrow(() => {
    markCappedBoards([{ company: 'Acme', source: 'workday' }]);
    markCappedBoards([{ company: 'Acme', source: 'workday' }]);
  });
  const n = (getDb().prepare('SELECT count(*) n FROM board_state').get() as { n: number }).n;
  assert.equal(n, 1);
});

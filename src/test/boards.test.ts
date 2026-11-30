import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Point the DB at a throwaway home BEFORE anything opens it.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-boards-'));

const { getDb } = await import('../db/connection.js');
const { upsertJob, touchBoards } = await import('../db/jobs-repo.js');

const job = (source: string, externalId: string, company: string, lastSeen: string) => ({
  source,
  externalId,
  company,
  title: 'Backend Engineer',
  location: 'Amsterdam, Netherlands',
  url: `https://example.test/${source}/${externalId}`,
  description: 'Build things',
  postedAt: null,
  lastSeen,
});

function lastSeenOf(source: string, externalId: string): string | null {
  const row = getDb()
    .prepare('SELECT last_seen FROM jobs WHERE source = ? AND external_id = ?')
    .get(source, externalId) as { last_seen: string | null } | undefined;
  return row?.last_seen ?? null;
}

test('touchBoards refreshes one board only', () => {
  upsertJob(job('workday', 'a1', 'Acme', '2020-01-01T00:00:00.000Z'));
  upsertJob(job('greenhouse', 'b1', 'Acme', '2020-01-01T00:00:00.000Z'));

  // Same company name, different source: only the capped board's rows move.
  touchBoards([{ company: 'Acme', source: 'workday' }], '2026-01-01T00:00:00.000Z');

  assert.equal(lastSeenOf('workday', 'a1'), '2026-01-01T00:00:00.000Z');
  assert.equal(lastSeenOf('greenhouse', 'b1'), '2020-01-01T00:00:00.000Z');
});

test('touchBoards never rewinds last_seen', () => {
  // The seeding rule holds here too: an older stamp cannot move liveness back.
  touchBoards([{ company: 'Acme', source: 'workday' }], '2019-01-01T00:00:00.000Z');
  assert.equal(lastSeenOf('workday', 'a1'), '2026-01-01T00:00:00.000Z');
});

test('touchBoards does nothing for an empty board list', () => {
  assert.doesNotThrow(() => touchBoards([]));
});

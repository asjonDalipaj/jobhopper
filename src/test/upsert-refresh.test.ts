import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Must be set before the db modules load: paths.ts captures JOBHOPPER_HOME.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-upsert-'));

const { upsertJob, listJobs } = await import('../db/jobs-repo.js');
const { getDb, closeDb } = await import('../db/connection.js');

const base = { source: 'ashby', company: 'Acme', title: 'Backend Engineer', location: 'Milan, Italy', postedAt: null };

after(() => closeDb());

test('a re-scan fills an empty description, employment and workplace type', () => {
  upsertJob({ ...base, externalId: 'a-1', description: '' });
  const again = upsertJob({ ...base, externalId: 'a-1', description: 'Build APIs in Rust', employmentType: 'FullTime', workplaceType: 'Remote' });
  assert.equal(again.created, false);
  const row = listJobs({ limit: 10 }).find((r) => r.external_id === 'a-1');
  assert.equal(row?.description, 'Build APIs in Rust');
  assert.equal(row?.employment_type, 'FullTime');
  assert.equal(row?.workplace_type, 'Remote');
  const hits = getDb().prepare("SELECT rowid FROM jobs_fts WHERE jobs_fts MATCH 'rust'").all();
  assert.equal(hits.length, 1);
});

test('a re-scan never overwrites a description that is already filled', () => {
  const original = 'original text '.repeat(60);
  upsertJob({ ...base, externalId: 'a-2', description: original });
  upsertJob({ ...base, externalId: 'a-2', description: 'different text '.repeat(70) });
  assert.equal(listJobs({ limit: 10 }).find((r) => r.external_id === 'a-2')?.description, original);
});

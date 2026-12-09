import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Must be set before the db modules load: paths.ts captures JOBHOPPER_HOME.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-direct-'));

const { upsertJob, listJobs } = await import('../db/jobs-repo.js');
const { closeDb } = await import('../db/connection.js');

after(() => closeDb());

const base = { company: 'Acme', title: 'Backend Engineer', location: 'Milan, Italy', description: 'x', postedAt: null };

test('listJobs direct:true is applied before the limit, so leads cannot starve the queue', () => {
  for (const source of ['aggregator-careerjet', 'aggregator-jooble', 'wellfound', 'ycombinator', 'eures']) {
    upsertJob({ ...base, source, externalId: `${source}-1` });
  }
  upsertJob({ ...base, source: 'greenhouse', externalId: 'g-1' });
  const rows = listJobs({ unjudged: true, direct: true, limit: 1 });
  assert.deepEqual(rows.map((r) => r.source), ['greenhouse']);
  assert.equal(listJobs({ limit: 50 }).length, 6);
});

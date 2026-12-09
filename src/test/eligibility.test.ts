import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-elig-'));

const { upsertJob, updateJobMetadata, listJobs } = await import('../db/jobs-repo.js');
const { closeDb } = await import('../db/connection.js');
const { parseJobMetadata } = await import('../judge/openrouter.js');
const { metadataFromRow } = await import('../db/seed.js');
const { pendingMetadataRows } = await import('../export/backfill.js');
const { mergeSnapshotRows, snapshotMetadata } = await import('../export/html.js');

after(() => closeDb());

const full = {
  remote_scope: 'eu', requires_work_authorization: false, visa_sponsorship: true,
  required_languages: ['NL', 'de', 'en'], seniority: 'senior',
};

test('the extractor returns eligibility, clamped to the allowed values', () => {
  const meta = parseJobMetadata({ eligibility: full }, 'm');
  assert.deepEqual(meta.eligibility, {
    remote_scope: 'eu', requires_work_authorization: false, visa_sponsorship: true, required_languages: ['nl', 'de'], seniority: 'senior',
  });
});

test('junk eligibility becomes unknowns, never invented values', () => {
  const junk = { remote_scope: 'anywhere!', requires_work_authorization: 'maybe', visa_sponsorship: 1, required_languages: 'Dutch', seniority: 'wizard' };
  for (const raw of [{}, null, { eligibility: 'x' }, { eligibility: junk }]) {
    assert.deepEqual(parseJobMetadata(raw, 'm').eligibility, {
      remote_scope: null, requires_work_authorization: null, visa_sponsorship: null, required_languages: [], seniority: null,
    });
  }
});

test('a snapshot row carries eligibility through metadataFromRow', () => {
  const row = { source: 'a', external_id: '1', company: 'c', title: 't', location: 'l', extraction_model: 'm', eligibility: { remote_scope: 'worldwide', requires_work_authorization: true, visa_sponsorship: null, required_languages: [], seniority: 'staff' } };
  assert.deepEqual(metadataFromRow(row as never)?.eligibility, {
    remote_scope: 'worldwide', requires_work_authorization: true, visa_sponsorship: null, required_languages: [], seniority: 'staff',
  });
  // Enriched before eligibility existed: unknown, so the row is still queued for another pass.
  assert.equal(metadataFromRow({ ...row, eligibility: undefined } as never)?.eligibility, null);
});

test('rows enriched before eligibility existed are queued again', () => {
  const description = 'x'.repeat(700);
  const base = { source: 'greenhouse', company: 'c', title: 't', location: 'l', description };
  const rows = [
    { ...base, external_id: 'old', extraction_model: 'm' },
    { ...base, external_id: 'new', extraction_model: 'm', eligibility: full },
    { ...base, external_id: 'none' },
  ];
  assert.deepEqual(pendingMetadataRows(rows as never, 10).map((r) => r.external_id), ['none', 'old']);
});

test('eligibility is stored and exported with the rest of the metadata', () => {
  upsertJob({ source: 'greenhouse', externalId: 'e-1', company: 'Acme', title: 'Backend', location: 'Remote', description: 'd', postedAt: null });
  const id = listJobs({ limit: 5 })[0]!.id;
  const eligibility = { remote_scope: 'eu' as const, requires_work_authorization: false, visa_sponsorship: null, required_languages: ['nl'], seniority: 'senior' as const };
  updateJobMetadata(id, { ...parseJobMetadata({}, 'm'), eligibility });
  const meta = snapshotMetadata(listJobs({ limit: 5 })[0]! as never);
  assert.deepEqual(meta.eligibility, { remote_scope: 'eu', requires_work_authorization: false, visa_sponsorship: null, required_languages: ['nl'], seniority: 'senior' });
});

test('a fresh row without an extraction keeps the stored eligibility with the block', () => {
  const prev = { source: 's', external_id: '1', extraction_model: 'm', eligibility: { remote_scope: 'eu', requires_work_authorization: null, visa_sponsorship: null, required_languages: [], seniority: null } };
  const out = mergeSnapshotRows([prev as never], [{ source: 's', external_id: '1' } as never]) as Array<typeof prev>;
  assert.equal(out[0]?.eligibility?.remote_scope, 'eu');
});

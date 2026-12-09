import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingSnapshotRows, snapshotTarget, type SnapshotRow } from '../export/backfill.js';

const row = (over: Partial<SnapshotRow> = {}): SnapshotRow => ({
  source: 'ashby',
  external_id: '1',
  company: 'Acme',
  title: 'Backend Engineer',
  location: 'Milano',
  ...over,
});

test('snapshotTarget maps a snapshot row to the judge payload', () => {
  const target = snapshotTarget(row({
    workplace_type: 'Hybrid',
    employment_type: 'Full-time',
    description: 'Build things',
    url: 'https://x.test/1',
    salary_min: 48000,
    salary_max: 60000,
    salary_currency: 'EUR',
    salary_frequency: 'Yearly',
  }));
  assert.deepEqual(target, {
    company: 'Acme',
    title: 'Backend Engineer',
    location: 'Milano',
    workplaceType: 'Hybrid',
    employmentType: 'Full-time',
    description: 'Build things',
    url: 'https://x.test/1',
    salaryMin: 48000,
    salaryMax: 60000,
    salaryCurrency: 'EUR',
    salaryFrequency: 'Yearly',
  });
  assert.equal(snapshotTarget(row()).workplaceType, null);
  assert.equal(snapshotTarget(row()).description, '');
});

test('pendingSnapshotRows selects unjudged rows, caps, and can rejudge', () => {
  const description = 'x'.repeat(700); // under 600 characters a row is a stub and never queued
  const rows = [
    row({ external_id: 'a', description }),
    row({ external_id: 'b', description, verdict: 'weak' }),
    row({ external_id: 'c', description, verdict: 'no' }),
    row({ external_id: 'd', description }),
  ];
  assert.deepEqual(pendingSnapshotRows(rows).map((r) => r.external_id), ['a', 'd']);
  assert.deepEqual(pendingSnapshotRows(rows, { limit: 1 }).map((r) => r.external_id), ['a']);
  assert.deepEqual(pendingSnapshotRows(rows, { rejudge: true }).map((r) => r.external_id), ['a', 'b', 'c', 'd']);
});

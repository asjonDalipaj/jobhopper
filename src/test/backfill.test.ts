import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingSnapshotRows, pendingMetadataRows, snapshotTarget, type SnapshotRow } from '../export/backfill.js';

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
    applied_at: null,
    employerClass: null,
    eligibility: undefined,
    locations: undefined,
  });
  assert.equal(snapshotTarget(row()).workplaceType, null);
  assert.equal(snapshotTarget(row()).description, '');
});

test('pendingSnapshotRows selects unjudged rows, caps, and can rejudge', () => {
  const description = 'x'.repeat(700); // under 600 characters a row is a stub and never queued
  const rows = [
    row({ external_id: 'a', description }),
    row({ external_id: 'b', description, verdict: 'weak', reasoning: 'r' }),
    row({ external_id: 'c', description, verdict: 'no', reasoning: 'r' }),
    row({ external_id: 'd', description }),
  ];
  assert.deepEqual(pendingSnapshotRows(rows).map((r) => r.external_id), ['a', 'd']);
  assert.deepEqual(pendingSnapshotRows(rows, { limit: 1 }).map((r) => r.external_id), ['a']);
  assert.deepEqual(pendingSnapshotRows(rows, { rejudge: true }).map((r) => r.external_id), ['a', 'b', 'c', 'd']);
});

test('since limits a re-judge to rows posted (or first seen) on or after that day', () => {
  const description = 'x'.repeat(700);
  const rows = [
    row({ external_id: 'new', description, verdict: 'weak', posted_at: '2026-12-05T10:00:00+01:00' }),
    row({ external_id: 'old', description, verdict: 'weak', posted_at: '2026-11-20' }),
    row({ external_id: 'seen', description, verdict: 'weak', first_seen: '2026-12-08T03:00:00Z' }),
    row({ external_id: 'undated', description, verdict: 'weak' }),
  ];
  const ids = (since?: string) => pendingSnapshotRows(rows, { rejudge: true, since }).map((r) => r.external_id);
  assert.deepEqual(ids('2026-12-02'), ['new', 'seen']);
  assert.deepEqual(ids(), ['new', 'old', 'seen', 'undated']);
});

test('a verdict with no explanation is queued again, even without --rejudge', () => {
  const description = 'x'.repeat(700);
  const rows = [
    row({ external_id: 'ok', description, verdict: 'fair', reasoning: 'because' }),
    row({ external_id: 'blank', description, verdict: 'strong', reasoning: '' }),
    row({ external_id: 'missing', description, verdict: 'weak' }),
  ];
  assert.deepEqual(pendingSnapshotRows(rows).map((r) => r.external_id), ['blank', 'missing']);
});

test('a gate rejection for a country the gate no longer rejects is queued again', () => {
  const description = 'x'.repeat(700);
  const gate = (id: string, country: string) => row({ external_id: id, description, verdict: 'no', reasoning: `Not reachable: Remote only from ${country}.`, location: `Remote, ${country}`, workplace_type: 'Remote', eligibility: { remote_scope: 'one_country', requires_work_authorization: null, visa_sponsorship: null, required_languages: [], seniority: null }, locations: [country] } as never);
  assert.deepEqual(pendingSnapshotRows([gate('uk', 'United Kingdom'), gate('us', 'United States')]).map((r) => r.external_id), ['uk']);
});

test('rows never extracted are queued before rows that only lack eligibility', () => {
  const description = 'x'.repeat(700);
  const rows = [row({ external_id: 'topup', description, extraction_model: 'm' }), row({ external_id: 'fresh', description })];
  assert.deepEqual(pendingMetadataRows(rows, 1).map((r) => r.external_id), ['fresh']);
});

test('a snapshot row hands its employer class to the judge', () => {
  assert.equal(snapshotTarget(row({ external_id: 'x', employer_class: 'consultancy' }) as never).employerClass, 'consultancy');
});

test('pendingSnapshotRows only queues postings still inside the 14-day judge window; an explicit re-judge is the caller\'s call', () => {
  const description = 'x'.repeat(700);
  const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  const rows = [
    row({ external_id: 'new', description, posted_at: ago(2) }),
    row({ external_id: 'old', description, posted_at: ago(16) }),
    row({ external_id: 'oldjudged', description, posted_at: ago(16), verdict: 'weak', reasoning: 'r' }),
    row({ external_id: 'noreason', description, posted_at: ago(16), verdict: 'weak' }),
  ];
  assert.deepEqual(pendingSnapshotRows(rows).map((r) => r.external_id), ['new', 'noreason'], 'a verdict without reasoning is repaired at any age');
  assert.deepEqual(pendingSnapshotRows(rows, { rejudge: true }).map((r) => r.external_id), ['new', 'old', 'oldjudged', 'noreason']);
});

test('unscored selects strong and fair rows with no score, which only a full-model judgment can give', () => {
  const description = 'x'.repeat(700);
  const rows = [
    row({ external_id: 'a', description, verdict: 'fair', reasoning: 'r', score: null }),
    row({ external_id: 'b', description, verdict: 'fair', reasoning: 'r', score: 66 }),
    row({ external_id: 'c', description, verdict: 'strong', reasoning: 'r', score: null }),
    row({ external_id: 'd', description, verdict: 'weak', reasoning: 'r', score: null }),
    row({ external_id: 'e', description, verdict: null }),
  ];
  assert.deepEqual(pendingSnapshotRows(rows, { unscored: true }).map((r) => r.external_id), ['a', 'c']);
  assert.deepEqual(pendingSnapshotRows(rows, { unscored: true, limit: 1 }).map((r) => r.external_id), ['a']);
});

test('unscored never touches an applied row: a re-judge must not rewrite that history', () => {
  const description = 'x'.repeat(700);
  const rows = [
    row({ external_id: 'a', description, verdict: 'fair', reasoning: 'r', score: null, applied_at: '2026-12-01' }),
    row({ external_id: 'b', description, verdict: 'fair', reasoning: 'r', score: null }),
  ];
  assert.deepEqual(pendingSnapshotRows(rows, { unscored: true }).map((r) => r.external_id), ['b']);
});

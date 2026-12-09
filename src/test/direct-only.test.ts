import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLeadSource, isDelisted } from '../market.js';
import { inSnapshotScope } from '../export/html.js';
import { pendingSnapshotRows, pendingMetadataRows, type SnapshotRow } from '../export/backfill.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

test('isLeadSource: third-party boards are leads, employer systems are direct', () => {
  for (const s of ['aggregator-careerjet', 'aggregator-jooble', 'aggregator-remoteok', 'ycombinator', 'wellfound', 'eures']) {
    assert.equal(isLeadSource(s), true, s);
  }
  for (const s of ['greenhouse', 'lever', 'ashby', 'workday', 'successfactors', 'teamtailor']) {
    assert.equal(isLeadSource(s), false, s);
  }
});

test('isDelisted: a full-listing board that stopped returning a row for 3 days has delisted it', () => {
  assert.equal(isDelisted({ source: 'ashby', last_seen: hoursAgo(71) }, NOW), false);
  assert.equal(isDelisted({ source: 'ashby', last_seen: hoursAgo(73) }, NOW), true);
});

test('isDelisted: workday and partial sources never prove delisting', () => {
  assert.equal(isDelisted({ source: 'workday', last_seen: hoursAgo(500) }, NOW), false);
  assert.equal(isDelisted({ source: 'wellfound', last_seen: hoursAgo(500) }, NOW), false);
});

test('isDelisted: unknown last_seen falls back to the 30-day freshness floor', () => {
  assert.equal(isDelisted({ source: 'greenhouse', last_seen: null, posted_at: hoursAgo(24 * 10) }, NOW), false);
  assert.equal(isDelisted({ source: 'greenhouse', last_seen: null, posted_at: hoursAgo(24 * 40) }, NOW), true);
  // Undated sources (SuccessFactors) have no posted_at by design.
  assert.equal(isDelisted({ source: 'successfactors', last_seen: null, posted_at: null }, NOW), false);
  // An unparsable last_seen is unknown, not old.
  assert.equal(isDelisted({ source: 'greenhouse', last_seen: 'garbage', posted_at: hoursAgo(24) }, NOW), false);
});

const live = { location: 'Milan, Italy', title: 'Backend Engineer', applied_at: null, last_seen: new Date().toISOString() };

test('inSnapshotScope hides lead sources and delisted rows, but never applied ones', () => {
  assert.equal(inSnapshotScope({ ...live, source: 'greenhouse' }), true);
  assert.equal(inSnapshotScope({ ...live, source: 'aggregator-careerjet' }), false);
  assert.equal(inSnapshotScope({ ...live, source: 'aggregator-careerjet', applied_at: '2026-11-01' }), true);
  assert.equal(inSnapshotScope({ ...live, source: 'ashby', last_seen: '2026-01-01T00:00:00Z' }), false);
  assert.equal(inSnapshotScope({ ...live, source: 'ashby', last_seen: '2026-01-01T00:00:00Z', applied_at: '2026-11-01' }), true);
});

const row = (source: string, extra: Partial<SnapshotRow> = {}): SnapshotRow => ({
  source, external_id: `${source}-1`, company: 'Acme', title: 'Engineer', location: 'Milan', description: 'x'.repeat(800), ...extra,
});

test('lead rows are never queued for judging or extraction', () => {
  const rows = [row('aggregator-careerjet'), row('ashby'), row('wellfound')];
  assert.deepEqual(pendingSnapshotRows(rows).map((r) => r.source), ['ashby']);
  assert.deepEqual(pendingSnapshotRows(rows, { rejudge: true }).map((r) => r.source), ['ashby']);
  assert.deepEqual(pendingMetadataRows(rows, 10).map((r) => r.source), ['ashby']);
});

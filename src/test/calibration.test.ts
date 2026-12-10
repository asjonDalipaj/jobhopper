import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCalibrationSet, importRatings, renderRatingPage, type CalibrationRow } from '../export/calibration.js';

const body = (n: number) => 'x'.repeat(n);
let n = 0;
const row = (verdict: string | null, over: Partial<CalibrationRow> = {}): CalibrationRow => ({
  source: 'greenhouse', external_id: `id-${n++}`, company: 'Acme', title: 'Engineer', location: 'Milan, Italy', url: 'https://x.test/1',
  description: body(800), posted_at: '2026-12-01', verdict, reasoning: 'SECRET judge reasoning', applied_at: null, group_lead: true, ...over,
});
const many = (verdict: string | null, count: number, over: Partial<CalibrationRow> = {}) => Array.from({ length: count }, () => row(verdict, over));

const rows = [
  ...many('strong', 6), ...many('fair', 40), ...many('weak', 80), ...many('no', 100),
  ...many('fair', 17, { applied_at: '2026-11-01' }),
  ...many('fair', 5, { description: 'short' }), ...many('weak', 5, { group_lead: false }), ...many('fair', 5, { source: 'aggregator-careerjet' }),
];

test('the set is every applied job plus a sample from each bucket', () => {
  const set = buildCalibrationSet(rows, { applied: 17, perBucket: { strong: 6, fair: 12, weak: 12, no: 13 } });
  assert.equal(set.length, 60);
  assert.equal(set.filter((r) => r.applied_at).length, 17);
  const by = (v: string) => set.filter((r) => !r.applied_at && r.verdict === v).length;
  assert.deepEqual([by('strong'), by('fair'), by('weak'), by('no')], [6, 12, 12, 13]);
});

test('stubs, hidden copies and lead-source rows are never sampled', () => {
  const set = buildCalibrationSet(rows, { applied: 17, perBucket: { strong: 6, fair: 12, weak: 12, no: 13 } });
  assert.ok(set.every((r) => r.description.length >= 300 && r.group_lead !== false && !r.source.startsWith('aggregator-')));
});

test('the same data and seed give the same set; another seed gives another sample', () => {
  const ids = (seed: number) => buildCalibrationSet(rows, { applied: 17, perBucket: { strong: 6, fair: 12, weak: 12, no: 13 }, seed }).map((r) => r.external_id);
  assert.deepEqual(ids(1), ids(1));
  assert.notDeepEqual(ids(1), ids(2));
});

test('a small bucket is taken whole instead of failing', () => {
  const set = buildCalibrationSet([...many('strong', 2), ...many('fair', 3)], { applied: 0, perBucket: { strong: 6, fair: 12, weak: 12, no: 13 } });
  assert.equal(set.length, 5);
});

test('the rating page is blind: no verdict, no reasoning, and a rating control per job', () => {
  const set = buildCalibrationSet(rows, { applied: 17, perBucket: { strong: 6, fair: 12, weak: 12, no: 13 } });
  const html = renderRatingPage(set);
  assert.ok(!html.includes('SECRET judge reasoning'));
  assert.ok(!/"verdict"/.test(html));
  assert.equal((html.match(/data-job="/g) ?? []).length, 60);
  for (const label of ['Strong', 'Fair', 'Weak', 'No']) assert.ok(html.includes(`>${label}<`), label);
});

test('job text is escaped in the rating page', () => {
  const html = renderRatingPage([row('fair', { title: '<script>alert(1)</script>', description: `${body(400)}<img src=x onerror=alert(2)>` })]);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(!html.includes('<img src=x'));
});

import { scoreVerdicts } from '../export/calibration.js';

test('scoreVerdicts measures agreement, bias and the worst misses against hand ratings', () => {
  const pairs = [
    { job: 'a', rating: 'strong', verdict: 'strong' },
    { job: 'b', rating: 'fair', verdict: 'weak' },
    { job: 'c', rating: 'no', verdict: 'strong' },
    { job: 'd', rating: 'weak', verdict: 'fair' },
  ];
  const s = scoreVerdicts(pairs);
  assert.equal(s.n, 4);
  assert.equal(s.exact, 0.25);
  assert.equal(s.withinOne, 0.75);
  // signed error = judge minus you: 0, -1, +3, +1
  assert.equal(s.bias, 0.75);
  assert.deepEqual(s.worst.map((w) => w.job), ['c', 'b', 'd']);
  assert.equal(s.confusion['no']?.['strong'], 1);
});

test('scoreVerdicts ignores unrated or unjudged pairs and survives an empty set', () => {
  const s = scoreVerdicts([{ job: 'a', rating: null, verdict: 'fair' }, { job: 'b', rating: 'fair', verdict: null }]);
  assert.equal(s.n, 0);
  assert.equal(s.exact, 0);
  assert.deepEqual(s.worst, []);
});

test('jobs already rated in an earlier batch are never sampled again', () => {
  const exclude = new Set(rows.filter((r) => r.verdict === 'fair' && !r.applied_at).slice(0, 30).map((r) => `${r.source}:${r.external_id}`));
  const set = buildCalibrationSet(rows, { applied: 0, perBucket: { strong: 3, fair: 10, weak: 5, no: 5 }, exclude });
  assert.ok(set.every((r) => !exclude.has(`${r.source}:${r.external_id}`)));
  assert.equal(set.filter((r) => r.applied_at).length, 0);
  assert.equal(set.filter((r) => r.verdict === 'fair').length, 10);
});

test('scoreVerdicts reports how widely the judge spreads its scores inside each verdict', () => {
  const s = scoreVerdicts([
    { job: 'a', rating: 'fair', verdict: 'fair', score: 55 },
    { job: 'b', rating: 'fair', verdict: 'fair', score: 70 },
    { job: 'c', rating: 'fair', verdict: 'fair', score: 64 },
    { job: 'd', rating: 'no', verdict: 'strong', score: 90 },
  ]);
  assert.deepEqual(s.spread['fair'], { n: 3, min: 55, median: 64, max: 70 });
  assert.deepEqual(s.spread['strong'], { n: 1, min: 90, median: 90, max: 90 });
});

test('in-app ratings become a rateable set: rows found by key, junk and unknown jobs dropped', () => {
  const [a, b] = many('fair', 2);
  const out = importRatings([a!, b!], [
    { job: `${a!.source}:${a!.external_id}`, rating: 'weak', note: 'onsite' },
    { job: `${b!.source}:${b!.external_id}`, rating: 'maybe' as never, note: '' },
    { job: 'greenhouse:gone', rating: 'fair', note: '' },
  ]);
  assert.deepEqual(out.set.map((r) => r.external_id), [a!.external_id]);
  assert.deepEqual(out.ratings, [{ job: `${a!.source}:${a!.external_id}`, rating: 'weak', note: 'onsite' }]);
  assert.equal(out.skipped, 2);
});

test('a newer in-app answer replaces an older one for the same job', () => {
  const [a] = many('fair', 1);
  const key = `${a!.source}:${a!.external_id}`;
  const out = importRatings([a!], [{ job: key, rating: 'weak', note: '' }, { job: key, rating: 'strong', note: 'changed my mind' }]);
  assert.deepEqual(out.ratings.map((r) => r.rating), ['strong']);
});

test('a malformed ratings file is counted as skipped, never thrown on', () => {
  const [a] = many('fair', 1);
  const key = `${a!.source}:${a!.external_id}`;
  assert.equal(importRatings([a!], {} as never).set.length, 0);
  const out = importRatings([a!], [null, 7, { job: key, rating: 'fair', note: 5 }] as never);
  assert.deepEqual(out.ratings, [{ job: key, rating: 'fair', note: '' }]);
  assert.equal(out.skipped, 2);
});

test('the newest in-app answer wins whatever order the files are merged in', () => {
  const [a] = many('fair', 1);
  const key = `${a!.source}:${a!.external_id}`;
  const newer = { job: key, rating: 'strong', note: 'now', at: '2026-12-10T10:00:00Z' };
  const older = { job: key, rating: 'weak', note: 'then', at: '2026-12-01T10:00:00Z' };
  assert.equal(importRatings([a!], [newer, older]).ratings[0]?.rating, 'strong');
  assert.equal(importRatings([a!], [older, newer]).ratings[0]?.rating, 'strong');
  // A rating with no time (an old file) never beats a dated one.
  assert.equal(importRatings([a!], [newer, { job: key, rating: 'no', note: '' }]).ratings[0]?.rating, 'strong');
});

test('answers are ordered by their real time, not their text: mixed offsets and junk dates', () => {
  const [a] = many('fair', 1);
  const key = `${a!.source}:${a!.external_id}`;
  const later = { job: key, rating: 'strong', note: '', at: '2026-12-10T09:30:00+01:00' }; // 08:30Z
  const earlier = { job: key, rating: 'weak', note: '', at: '2026-12-10T08:45:00Z' }; // later in UTC than `later`
  assert.equal(importRatings([a!], [later, earlier]).ratings[0]?.rating, 'weak');
  assert.equal(importRatings([a!], [earlier, { job: key, rating: 'no', note: '', at: 'garbage' }]).ratings[0]?.rating, 'weak');
});

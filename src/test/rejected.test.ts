import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Must be set before the db modules load: paths.ts captures JOBHOPPER_HOME.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-rejected-'));

const { splitRejected, mergeLedger } = await import('../export/rejected.js');
const { seedFromSnapshot } = await import('../db/seed.js');
const { upsertJob, listJobs } = await import('../db/jobs-repo.js');
const { getJudgment } = await import('../db/judgments-repo.js');
const { closeDb } = await import('../db/connection.js');

after(() => closeDb());

const row = (id: string, over: Record<string, unknown> = {}) => ({
  source: 'greenhouse', external_id: id, company: 'Acme', title: 'Engineer', location: 'Milan, Italy',
  url: `https://x.test/${id}`, description: 'a long text '.repeat(50), reasoning: 'private reasoning about the candidate',
  posted_at: '2026-12-01', first_seen: '2026-12-02', last_seen: '2026-12-09', verdict: 'fair', applied_at: null, ...over,
});

test('splitRejected moves judged-no rows to a ledger and keeps applied ones listed', () => {
  const { shown, ledger } = splitRejected([row('a'), row('b', { verdict: 'no' }), row('c', { verdict: 'no', applied_at: '2026-11-01' }), row('d', { verdict: null })]);
  assert.deepEqual(shown.map((r) => r.external_id), ['a', 'c', 'd']);
  assert.deepEqual(ledger.map((r) => r.external_id), ['b']);
});

test('the ledger keeps identity and dates but never the description or the reasoning', () => {
  const [entry] = splitRejected([row('b', { verdict: 'no' })]).ledger;
  assert.deepEqual(Object.keys(entry ?? {}).sort(), ['company', 'external_id', 'first_seen', 'last_seen', 'location', 'posted_at', 'source', 'title', 'url', 'verdict', 'workplace_type']);
  assert.equal(entry?.verdict, 'no');
});

test('a ledger seeds a no-verdict row that a later full-text refill does not erase', () => {
  const { ledger } = splitRejected([row('r-1', { verdict: 'no' })]);
  const path = join(process.env['JOBHOPPER_HOME']!, 'rejected.json');
  writeFileSync(path, JSON.stringify(ledger));
  seedFromSnapshot(path);
  const id = listJobs({ limit: 50 }).find((r) => r.external_id === 'r-1')!.id;
  assert.equal(getJudgment(id)?.verdict, 'no');
  // the live scan finds the posting again and brings its text
  upsertJob({ source: 'greenhouse', externalId: 'r-1', company: 'Acme', title: 'Engineer', location: 'Milan, Italy', description: 'full posting text '.repeat(40), postedAt: null });
  assert.equal(getJudgment(id)?.verdict, 'no');
});

test('a ledger entry keeps the workplace type so a remote role stays in the market gate on the next run', () => {
  const { ledger } = splitRejected([row('b', { verdict: 'no', workplace_type: null, extracted_workplace_type: 'Remote' })]);
  assert.equal(ledger[0]?.workplace_type, 'Remote');
});

test('mergeLedger adds new entries and lets the newer one win a repeated key', () => {
  const old = splitRejected([row('a', { verdict: 'no', last_seen: '2026-12-01' }), row('b', { verdict: 'no' })]).ledger;
  const added = splitRejected([row('a', { verdict: 'no', last_seen: '2026-12-09' }), row('c', { verdict: 'no' })]).ledger;
  const merged = mergeLedger(old, added);
  assert.deepEqual(merged.map((r) => r.external_id).sort(), ['a', 'b', 'c']);
  assert.equal(merged.find((r) => r.external_id === 'a')?.last_seen, '2026-12-09');
});

test('reviveFromLedger drops the entries a filter matches, so the next scan judges them again', async () => {
  const { reviveFromLedger } = await import('../export/rejected.js');
  const { ledger } = splitRejected([
    row('a', { verdict: 'no', company: 'Mozilla', title: 'Senior Machine Learning Engineer', location: 'Remote US' }),
    row('b', { verdict: 'no', company: 'Acme', title: 'Backend Engineer', location: 'Remote, Portugal', workplace_type: 'Remote' }),
    row('c', { verdict: 'no', company: 'Acme', title: 'Sales Lead', location: 'Berlin, Germany' }),
  ]);
  const byTitle = reviveFromLedger(ledger, { match: /backend/i });
  assert.deepEqual(byTitle.revived.map((e) => e.external_id), ['b']);
  assert.deepEqual(byTitle.kept.map((e) => e.external_id), ['a', 'c']);
  assert.deepEqual(reviveFromLedger(ledger, { match: /portugal|germany/i }).revived.map((e) => e.external_id), ['b', 'c']);
  assert.deepEqual(reviveFromLedger(ledger, { workplace: 'remote' }).revived.map((e) => e.external_id), ['b']);
  assert.equal(reviveFromLedger(ledger, {}).revived.length, 0, 'no filter revives nothing');
});

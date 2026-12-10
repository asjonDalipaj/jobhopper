import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';

process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-score-'));
const { parseVerdict, bandScore } = await import('../judge/openrouter.js');
const { upsertJob, listJobs, listJudgedJobs } = await import('../db/jobs-repo.js');
const { storeJudgment } = await import('../db/judgments-repo.js');
const { closeDb } = await import('../db/connection.js');
const { seedFromSnapshot } = await import('../db/seed.js');
const { mergeSnapshotRows, flagThinRows } = await import('../export/html.js');
after(() => closeDb());

const verdict = (v: string, fit: unknown) => parseVerdict(JSON.stringify({ verdict: v, fit, reasoning: 'r', matches: [], gaps: [] }));

test('the score is the judge\'s fit, kept inside the verdict\'s band', () => {
  assert.equal(verdict('strong', 82).score, 82);
  assert.equal(verdict('fair', 74).score, 74);
  // A score that contradicts its verdict is pulled into the band, never the other way round.
  assert.equal(verdict('fair', 40).score, 50);
  assert.equal(verdict('weak', 90).score, 49);
  assert.equal(verdict('no', 60).score, 24);
  assert.equal(verdict('strong', 200).score, 100);
});

test('a missing or junk score falls back to the middle of the band', () => {
  for (const fit of [undefined, null, 'high', NaN, {}]) assert.equal(verdict('fair', fit).score, bandScore('fair'), String(fit));
  assert.equal(bandScore('strong'), 88);
  assert.equal(verdict('weak', '42').score, 42);
});

test('the score is stored with the judgment and listed with the job', () => {
  upsertJob({ source: 'ashby', externalId: 's-1', company: 'Acme', title: 'Backend', location: 'Remote', description: 'd', postedAt: null });
  const id = listJobs({ limit: 5 })[0]!.id;
  storeJudgment({ jobId: id, verdict: 'fair', reasoning: 'r', model: 'm', score: 66 });
  assert.equal(listJobs({ limit: 5 })[0]?.score, 66);
  assert.equal(listJudgedJobs(5)[0]?.score, 66);
  storeJudgment({ jobId: id, verdict: 'fair', reasoning: 'r', model: 'm' });
  assert.equal(listJobs({ limit: 5 })[0]?.score, null);
});

test('a snapshot rebuild restores the score, and a merge keeps it with the verdict', () => {
  const file = join(process.env['JOBHOPPER_HOME']!, 'snap.json');
  writeFileSync(file, JSON.stringify([{ source: 'ashby', external_id: 's-2', company: 'B', title: 'Dev', location: 'Remote', description: 'd', verdict: 'strong', score: 91, reasoning: 'r', model: 'm' }]));
  seedFromSnapshot(file);
  assert.equal(listJobs({ limit: 5 }).find((r) => r.external_id === 's-2')?.score, 91);
  const merged = mergeSnapshotRows<{ source: string; external_id: string; verdict?: string | null; score?: number | null }>(
    [{ source: 'a', external_id: '1', verdict: 'fair', score: 70 }],
    [{ source: 'a', external_id: '1' }],
  );
  assert.deepEqual([merged[0]?.verdict, merged[0]?.score], ['fair', 70]);
});

test('a fresh verdict brings its own score; a thin row loses both together', () => {
  const merged = mergeSnapshotRows<{ source: string; external_id: string; verdict?: string | null; score?: number | null }>(
    [{ source: 'a', external_id: '1', verdict: 'fair', score: 70 }],
    [{ source: 'a', external_id: '1', verdict: 'strong', score: 90 }],
  );
  assert.deepEqual([merged[0]?.verdict, merged[0]?.score], ['strong', 90]);
  const [thin] = flagThinRows([{ description: 'short', verdict: 'fair', score: 70, reasoning: 'r' }]);
  assert.deepEqual([thin?.verdict, thin?.score], [null, null]);
});

test('the explanation is kept when the model names the key "reason" instead of "reasoning"', () => {
  const r = parseVerdict(JSON.stringify({ verdict: 'strong', fit: 85, reason: 'Remote and a close match.', matches: ['a'], gaps: [] }));
  assert.equal(r.reasoning, 'Remote and a close match.');
  assert.equal(parseVerdict(JSON.stringify({ verdict: 'fair', reasoning: 'direct' })).reasoning, 'direct');
});

test('a verdict whose explanation is blank gets a stand-in, so it is not re-judged on every scan', () => {
  assert.ok(parseVerdict(JSON.stringify({ verdict: 'fair', reasoning: '  ' })).reasoning.length > 0);
});

test('a quick judgment does not erase the score of an earlier full one', () => {
  upsertJob({ source: 'ashby', externalId: 's-3', company: 'Acme', title: 'Dev', location: 'Remote', description: 'd', postedAt: null });
  const id = listJobs({ limit: 20 }).find((r) => r.external_id === 's-3')!.id;
  storeJudgment({ jobId: id, verdict: 'fair', reasoning: 'r', model: 'm', score: 66 });
  storeJudgment({ jobId: id, verdict: 'fair', reasoning: 'r', model: 'q', quick: true });
  assert.equal(listJobs({ limit: 20 }).find((r) => r.external_id === 's-3')?.score, 66);
});

test('the judge is told what kind of employer it is, because the rubric depends on it', async () => {
  const { employerFact } = await import('../judge/openrouter.js');
  assert.match(employerFact('consultancy')[0] ?? '', /consultancy/);
  assert.match(employerFact('product')[0] ?? '', /product company/);
  assert.deepEqual(employerFact('other'), []);
  assert.deepEqual(employerFact(undefined), []);
  assert.deepEqual(employerFact('constructor'), [], 'a prototype key is not a class');
});

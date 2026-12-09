import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Must be set before the db modules load: paths.ts captures JOBHOPPER_HOME.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-thin-'));

const { isThinDescription, isJudgeable } = await import('../market.js');
const { flagThinRows, mergeSnapshotRows } = await import('../export/html.js');
const { storeJudgment, getJudgment } = await import('../db/judgments-repo.js');
const { upsertJob, listJobs } = await import('../db/jobs-repo.js');
const { closeDb } = await import('../db/connection.js');

after(() => closeDb());

const text = (n: number) => 'x'.repeat(n);

test('isThinDescription: the floor is 300 characters, ignoring the salary line', () => {
  assert.equal(isThinDescription(text(299)), true);
  assert.equal(isThinDescription(text(300)), false);
  assert.equal(isThinDescription(`Salary: EUR 50,000-60,000 Yearly\n\n${text(100)}`), true);
  assert.equal(isThinDescription(`Salary: EUR 50,000-60,000 Yearly\n\n${text(300)}`), false);
  assert.equal(isThinDescription(''), true);
  assert.equal(isThinDescription(undefined), true);
});

test('isJudgeable needs a direct source and a full description', () => {
  assert.equal(isJudgeable({ source: 'greenhouse', description: text(800) }), true);
  assert.equal(isJudgeable({ source: 'greenhouse', description: text(100) }), false);
  assert.equal(isJudgeable({ source: 'aggregator-careerjet', description: text(800) }), false);
});

test('flagThinRows clears the verdict of thin rows, except applied ones', () => {
  const rows = [
    { source: 'ashby', description: text(100), verdict: 'fair', reasoning: 'r', applied_at: null },
    { source: 'ashby', description: text(100), verdict: 'fair', reasoning: 'r', applied_at: '2026-11-01' },
    { source: 'ashby', description: text(900), verdict: 'fair', reasoning: 'r', applied_at: null },
  ];
  const [thin, appliedThin, full] = flagThinRows(rows);
  assert.deepEqual([thin?.thin_description, thin?.verdict, thin?.reasoning], [true, null, null]);
  assert.deepEqual([appliedThin?.thin_description, appliedThin?.verdict], [true, 'fair']);
  assert.deepEqual([full?.thin_description, full?.verdict], [false, 'fair']);
});

const base = { source: 'smartrecruiters', company: 'Acme', title: 'Backend Engineer', location: 'Milan, Italy', postedAt: null };
const stored = (id: string) => listJobs({ limit: 50 }).find((r) => r.external_id === id)?.description;

test('a re-scan replaces a thin stored description with a longer one only', () => {
  upsertJob({ ...base, externalId: 't-1', description: text(100) });
  upsertJob({ ...base, externalId: 't-1', description: text(50) });
  assert.equal(stored('t-1')?.length, 100);
  upsertJob({ ...base, externalId: 't-1', description: text(700) });
  assert.equal(stored('t-1')?.length, 700);
  upsertJob({ ...base, externalId: 't-1', description: text(900) });
  assert.equal(stored('t-1')?.length, 700);
});

test('isThinDescription measures text, not markup', () => {
  assert.equal(isThinDescription(`<p><span class="a">${'x'.repeat(100)}</span></p>`.repeat(8)), false); // 800 chars of text
  assert.equal(isThinDescription('<div class="long-class-name"><p><b>short</b></p></div>'.repeat(20)), true); // ~100 chars of text
});

test('a thin fresh row cannot shrink a full previous description or lose its verdict', () => {
  const prev = [{ source: 'ashby', external_id: '1', verdict: 'fair', reasoning: 'r', description: text(900) }];
  const fresh = [{ source: 'ashby', external_id: '1', description: text(50) }];
  const [merged] = mergeSnapshotRows(prev, fresh as typeof prev);
  assert.equal(merged?.description?.length, 900);
  const [flagged] = flagThinRows([merged as NonNullable<typeof merged>]);
  assert.deepEqual([flagged?.thin_description, flagged?.verdict], [false, 'fair']);
});

test('flagThinRows clears extraction made from a stub so it is redone on full text', () => {
  const [row] = flagThinRows([{ description: text(10), verdict: null, extraction_model: 'deepseek-flash', applied_at: null }]);
  assert.equal(row?.extraction_model, null);
});

test('replacing a stub description drops the verdict that was judged on the stub', () => {
  upsertJob({ ...base, externalId: 't-2', description: text(100) });
  const id = listJobs({ limit: 50 }).find((r) => r.external_id === 't-2')!.id;
  storeJudgment({ jobId: id, verdict: 'fair', reasoning: 'on a stub', model: 'm', quick: true });
  upsertJob({ ...base, externalId: 't-2', description: text(800) });
  assert.equal(getJudgment(id), undefined);
});

test('the Salary line is not counted as posting text, even with markup around the body', () => {
  assert.equal(isThinDescription(`Salary: EUR 50,000-60,000 Yearly\n\n<p>${text(270)}</p>`), true);
  assert.equal(isThinDescription(`Salary: EUR 50,000-60,000 Yearly\n\n<p>${text(310)}</p>`), false);
});

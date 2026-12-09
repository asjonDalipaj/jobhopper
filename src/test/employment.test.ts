import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-employment-'));
const { guessEmployment } = await import('../sources/types.js');
const { upsertJob, listJobs, setJobApplied } = await import('../db/jobs-repo.js');
const { storeJudgment, getJudgment } = await import('../db/judgments-repo.js');
const { closeDb } = await import('../db/connection.js');
after(() => closeDb());

test('guessEmployment matches whole words, not the middle of other words', () => {
  for (const text of ['Senior Engineer (International Accelerator)', 'Internal tools team', 'the internet company', 'Template engine', 'temperature sensors']) {
    assert.equal(guessEmployment(text), null, text);
  }
  assert.equal(guessEmployment('Summer Intern, Backend'), 'Intern');
  assert.equal(guessEmployment('6-month internship programme'), 'Intern');
  assert.equal(guessEmployment('Temp role, 3 months'), 'Temporary');
  assert.equal(guessEmployment('This is a temporary position'), 'Temporary');
  assert.equal(guessEmployment('Full-time, permanent'), 'Full-time');
});

const base = { source: 'greenhouse', company: 'Affirm', title: 'Senior Software Engineer', location: 'Remote Spain', postedAt: null, description: 'd '.repeat(300) };

test('a wrong stored Intern is corrected on the next scan and its verdict is dropped, applied jobs excepted', () => {
  upsertJob({ ...base, externalId: 'x-1', employmentType: 'Intern' });
  upsertJob({ ...base, externalId: 'x-2', employmentType: 'Intern' });
  const [a, b] = ['x-1', 'x-2'].map((id) => listJobs({ limit: 10 }).find((r) => r.external_id === id)!);
  for (const row of [a, b]) storeJudgment({ jobId: row.id, verdict: 'no', reasoning: 'internship', model: 'm' });
  setJobApplied(b.source, b.external_id, '2026-12-01T00:00:00Z');

  upsertJob({ ...base, externalId: 'x-1', employmentType: null });
  upsertJob({ ...base, externalId: 'x-2', employmentType: null });
  const after1 = listJobs({ limit: 10 }).find((r) => r.external_id === 'x-1')!;
  assert.equal(after1.employment_type, null);
  assert.equal(getJudgment(a.id), undefined);
  assert.equal(getJudgment(b.id)?.verdict, 'no');
});

test('a posting that really is an internship stays one and keeps its verdict', () => {
  upsertJob({ ...base, externalId: 'x-3', title: 'Summer Intern', employmentType: 'Intern' });
  const row = listJobs({ limit: 10 }).find((r) => r.external_id === 'x-3')!;
  storeJudgment({ jobId: row.id, verdict: 'no', reasoning: 'intern', model: 'm' });
  upsertJob({ ...base, externalId: 'x-3', title: 'Summer Intern', employmentType: 'Intern' });
  assert.equal(listJobs({ limit: 10 }).find((r) => r.external_id === 'x-3')?.employment_type, 'Intern');
  assert.equal(getJudgment(row.id)?.verdict, 'no');
});

test('a stub scan that reports nothing does not clear a stored Intern', () => {
  upsertJob({ ...base, externalId: 'x-4', title: 'Summer Intern', employmentType: 'Intern' });
  const row = listJobs({ limit: 10 }).find((r) => r.external_id === 'x-4')!;
  storeJudgment({ jobId: row.id, verdict: 'no', reasoning: 'intern', model: 'm' });
  upsertJob({ ...base, externalId: 'x-4', title: 'Summer Intern', description: '', employmentType: null });
  assert.equal(listJobs({ limit: 10 }).find((r) => r.external_id === 'x-4')?.employment_type, 'Intern');
  assert.equal(getJudgment(row.id)?.verdict, 'no');
});

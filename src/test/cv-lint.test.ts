import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintText, lintCvDocument } from '../cv/lint.js';

test('lintText flags CV boilerplate as well as the letter tells', () => {
  for (const text of [
    'Results-oriented engineer.', 'A team player with a proven track record.', 'Responsible for the release pipeline.',
    'Detail-oriented and hard-working.', 'A world-class, best-in-class platform.', 'I thrive in fast-paced environments.',
    'Seasoned professional with strong communication skills.', 'Passionate about clean code.',
  ]) assert.ok(lintText(text).length > 0, text);
  assert.deepEqual(lintText('I own the CI/CD pipeline for the team and fix the critical production bugs.'), []);
});

test('lintCvDocument reports where each tell sits, in the summary and in every bullet', () => {
  const doc = {
    summary: 'A passionate engineer.',
    experience: [{ org: 'Acme', bullets: ['Built the release pipeline.', 'Spearheaded the migration.'] }],
    projects: [{ name: 'Tool', bullets: ['Responsible for the CLI.'] }],
  } as never;
  assert.deepEqual(
    lintCvDocument(doc).map((f) => f.where),
    ['summary', 'Acme: bullet 2', 'Tool: bullet 1'],
  );
});

test('lintText flags the "where X, Y and Z meet" construction', () => {
  assert.ok(lintText('Now focused on solution architecture where software, data, and AI meet.').length > 0);
  assert.deepEqual(lintText('I integrate third-party components over REST and SOAP.'), []);
});

test('rewriteRequest names the hits and keeps the facts, only when there are hits', async () => {
  const { rewriteRequest } = await import('../cv/tailor.js');
  assert.equal(rewriteRequest({ headline: 'Engineer', summary: 'I fix pipelines.' }), null);
  const req = rewriteRequest({ headline: 'Passionate engineer', summary: 'I fix pipelines.' })!;
  assert.match(req, /banned word/);
  assert.match(req, /Passionate engineer/);
  assert.match(req, /JSON/);
});

test('lintText leaves technical uses of dynamic and robust alone', () => {
  assert.deepEqual(lintText('Built dynamic SQL for the reporting jobs and robust statistics for outliers.'), []);
  assert.ok(lintText('A dynamic, robust team player.').length > 0);
});

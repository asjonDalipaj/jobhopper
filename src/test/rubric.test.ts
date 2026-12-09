import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'jobhopper-rubric-'));
process.env['JOBHOPPER_HOME'] = home;
mkdirSync(join(home, 'profile'), { recursive: true });
const { gatherProfile } = await import('../profile/cv.js');
const { buildUserPrompt } = await import('../judge/openrouter.js');

test('the rubric is read from the profile and is optional', () => {
  assert.equal(gatherProfile().rubric, '');
  writeFileSync(join(home, 'profile', 'rubric.md'), 'Remote from Spain is strong.');
  assert.equal(gatherProfile().rubric, 'Remote from Spain is strong.');
});

test('the judge prompt carries the rubric as how to weigh, separate from the CV and hard rules', () => {
  const prompt = buildUserPrompt({ company: 'A', title: 'T', location: 'L', description: 'd' }, { cv: 'CV TEXT', preferences: '', constraints: 'HARD', background: '', rubric: 'WEIGHT THIS WAY' });
  assert.ok(prompt.indexOf('CANDIDATE RUBRIC') > prompt.indexOf('CANDIDATE CV'));
  assert.ok(prompt.includes('WEIGHT THIS WAY'));
  assert.ok(!buildUserPrompt({ company: 'A', title: 'T', location: 'L', description: 'd' }, { cv: 'x', preferences: '', constraints: '', background: '', rubric: '' }).includes('RUBRIC'));
});

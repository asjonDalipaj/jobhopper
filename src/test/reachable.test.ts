import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// No config and no key: a call that reaches the model fails instead of reaching the network.
process.env['JOBHOPPER_HOME'] = mkdtempSync(join(tmpdir(), 'jobhopper-gate-'));
delete process.env['DEEPSEEK_API_KEY'];
delete process.env['OPENROUTER_API_KEY'];
const { reachable } = await import('../reachable.js');
const { judgePosting } = await import('../judge/openrouter.js');

const elig = (over: Record<string, unknown> = {}) => ({
  remote_scope: null, requires_work_authorization: null, visa_sponsorship: null, required_languages: [], seniority: null, ...over,
});
const ok = (input: Parameters<typeof reachable>[0]) => reachable(input).reason === null;

test('a posting with no extracted eligibility is left to the judge', () => {
  assert.equal(ok({ location: 'Remote' }), true);
  assert.equal(ok({ location: 'Remote', eligibility: 'not json' }), true);
});

test('remote restricted to known foreign countries only is unreachable', () => {
  const us = reachable({ location: 'Remote, United States', eligibility: elig({ remote_scope: 'one_country' }), locations: ['United States'] });
  assert.match(us.reason ?? '', /United States/);
  assert.equal(ok({ location: 'Remote', eligibility: elig({ remote_scope: 'listed_countries' }), locations: ['Canada', 'India'] }), false);
  assert.equal(ok({ location: 'Remote', eligibility: JSON.stringify(elig({ remote_scope: 'one_country' })), normalized_locations: '["Sydney, Australia"]' }), false);
});

test('anything that is not certainly foreign stays reachable', () => {
  const remote = { location: 'Remote' };
  const cases: Array<[string, Record<string, unknown>, unknown[]]> = [
    ['a target country in the set', { remote_scope: 'listed_countries' }, ['Poland', 'Spain']],
    ['Remote, Italy', { remote_scope: 'one_country' }, ['Remote, Italy']],
    ['worldwide scope', { remote_scope: 'worldwide' }, ['Poland']],
    ['EU scope', { remote_scope: 'eu' }, ['Poland']],
    ['no scope', { remote_scope: null }, ['Poland']],
    ['no country list', { remote_scope: 'one_country' }, []],
    ['a region word', { remote_scope: 'one_country' }, ['Europe']],
    ['a bare Remote', { remote_scope: 'one_country' }, ['Remote']],
    ['a city the alias list does not know', { remote_scope: 'one_country' }, ['Leiden, South Holland']],
    ['one foreign and one unknown entry', { remote_scope: 'listed_countries' }, ['India', 'EMEA']],
    ['a European country: the candidate rated remote UK and Portugal roles fair', { remote_scope: 'one_country' }, ['United Kingdom']],
    ['another European country', { remote_scope: 'one_country' }, ['Portugal']],
  ];
  for (const [name, scope, locations] of cases) assert.equal(ok({ ...remote, eligibility: elig(scope), locations }), true, name);
});

test('an on-site or hybrid role is never rejected on its remote scope', () => {
  assert.equal(ok({ location: 'Randstad', workplaceType: 'Hybrid', eligibility: elig({ remote_scope: 'one_country' }), locations: ['Poland'] }), true);
});

test('level, languages and work authorisation are facts for the judge, never rejections', () => {
  const r = reachable({ location: 'Amsterdam', eligibility: elig({ required_languages: ['nl', 'fr'], requires_work_authorization: true, seniority: 'junior' }) });
  assert.equal(r.reason, null);
  assert.deepEqual(r.facts, ['Requires Dutch, French', 'States that existing work authorisation is required', 'States the level: junior']);
});

const target = {
  company: 'Acme', title: 'Engineer', location: 'Remote, United States', description: 'x'.repeat(400),
  eligibility: elig({ remote_scope: 'one_country' }), locations: ['United States'],
};

test('an unreachable posting is rejected without calling the model', async () => {
  const result = await judgePosting(target);
  assert.equal(result.verdict, 'no');
  assert.equal(result.model, 'gate');
  assert.match(result.reasoning, /United States/);
});

test('a job already applied to is never rewritten by the gate', async () => {
  // The gate is skipped, so the call reaches the model: with no key configured it fails rather than answering "gate".
  await assert.rejects(judgePosting({ ...target, applied_at: '2026-12-01T00:00:00Z' }));
});

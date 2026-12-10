import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COMPANIES } from '../sources/companies.js';

test('every registry entry is well formed and (ats, token) is not registered twice', () => {
  const seen = new Set<string>();
  for (const c of DEFAULT_COMPANIES) {
    assert.ok(c.name.trim() && c.token.trim(), `${c.name} has a name and a token`);
    if (c.ats === 'workday') assert.equal(c.token.split('|').length, 3, `${c.name}: workday token is tenant|shard|site`);
    const key = `${c.ats}:${c.token.toLowerCase()}`;
    assert.ok(!seen.has(key), `${c.name} duplicates ${key}`);
    seen.add(key);
  }
});

test('the boards found through a competitor search on 2026-12-10 are registered', () => {
  const have = new Set(DEFAULT_COMPANIES.map((c) => `${c.ats}:${c.token}`));
  for (const key of ['ashby:paddle', 'greenhouse:ledgy', 'lever:logz', 'ashby:neuralconcept', 'workday:elekta|wd3|Elekta_Careers']) assert.ok(have.has(key), key);
});

test('the Pinpoint and BambooHR boards found on 2026-12-11 are registered', () => {
  const have = new Set(DEFAULT_COMPANIES.map((c) => `${c.ats}:${c.token}`));
  for (const key of ['pinpoint:surrealdb', 'pinpoint:infor', 'bamboohr:beqom', 'bamboohr:webinterpret']) assert.ok(have.has(key), key);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterRules, whatEachFilterHides, type FilterDeps } from './jobFilters.ts';

const deps: FilterDeps = {
  isNew: (j) => j.first_seen === 'new',
  hasPay: (j) => j.salary_min != null,
  inCountry: (j, c) => j.location === c,
  day: (iso) => iso?.slice(0, 10) ?? null,
  applied: () => false,
};
const base = { search: '', verdict: 'all', country: '', dateFrom: '', dateTo: '', remoteOnly: false, newOnly: false, applied: 'all', directOnly: false, payOnly: false, maxYears: '', sort: 'newest' } as const;
const job = (o: Record<string, unknown>) => ({ source: 's', external_id: String(Math.random()), company: 'A', title: 't', location: 'X', ...o }) as never;

test('no active filter, no rules', () => {
  assert.deepEqual(filterRules({ ...base }, deps), []);
});

test('each rule reports only the postings that filter alone is hiding, and what clears it', () => {
  const jobs = [
    job({ workplace_type: 'Remote', salary_min: 1 }), // passes both
    job({ workplace_type: 'Onsite', salary_min: 1 }), // remote alone hides it
    job({ workplace_type: 'Onsite' }), // both hide it: not counted as "only"
    job({ workplace_type: 'Remote' }), // pay alone hides it
  ];
  const rules = filterRules({ ...base, remoteOnly: true, payOnly: true }, deps);
  const out = whatEachFilterHides(jobs, rules);
  assert.deepEqual(out.map((r) => [r.id, r.alone]), [['remote', 1], ['pay', 1]]);
  assert.deepEqual(out[0].clear, { remoteOnly: false });
});

test('the default verdict view names the rejected roles it leaves out', () => {
  const rules = filterRules({ ...base, verdict: 'relevant' }, deps);
  const out = whatEachFilterHides([job({ verdict: 'no' }), job({ verdict: 'fair' })], rules);
  assert.equal(out[0].alone, 1);
  assert.deepEqual(out[0].clear, { verdict: 'all' });
});

test('unknown years are kept, a stated number above the limit is hidden', () => {
  const rules = filterRules({ ...base, maxYears: '3' }, deps);
  const out = whatEachFilterHides([job({}), job({ experience_min_years: 2 }), job({ experience_min_years: 5 })], rules);
  assert.equal(out[0].alone, 1);
});

test('the date rule says it also leaves out undated roles, in words that fit a chip', () => {
  const [rule] = filterRules({ ...base, dateFrom: '2026-12-01' }, deps);
  assert.equal(rule.label, 'outside the date range, or undated');
  assert.equal(rule.passes(job({ posted_at: null })), false);
  assert.equal(rule.passes(job({ posted_at: '2026-12-05T00:00:00Z' })), true);
});

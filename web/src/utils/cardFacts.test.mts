import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relativeAge, yearsLabel } from './cardFacts.ts';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const H = 3_600_000;
const D = 24 * H;

test('relativeAge says how long ago a posting appeared, without minute-level precision that goes stale on an open tab', () => {
  assert.equal(relativeAge(ago(20_000), NOW), '<1h ago');
  assert.equal(relativeAge(ago(5 * 60_000), NOW), '<1h ago');
  assert.equal(relativeAge(ago(2 * H), NOW), '2h ago');
  assert.equal(relativeAge(ago(23 * H), NOW), '23h ago');
  assert.equal(relativeAge(ago(D), NOW), 'Yesterday');
  assert.equal(relativeAge(ago(3 * D), NOW), '3 days ago');
  assert.equal(relativeAge(ago(7 * D), NOW), '1 week ago');
  assert.equal(relativeAge(ago(15 * D), NOW), '2 weeks ago');
});

test('relativeAge falls back to the date past a month, and to nothing for bad input or a date far in the future', () => {
  assert.match(relativeAge(ago(40 * D), NOW), /^(Oct 31|Nov 1), 2026$/, 'the date, in the viewer\'s time zone');
  assert.equal(relativeAge('2026-12-10T12:05:00Z', NOW), '<1h ago', 'a clock a little ahead is still just posted');
  assert.match(relativeAge('2027-01-20T00:00:00Z', NOW), /2027/, 'a date well in the future is shown as a date');
  assert.equal(relativeAge(null, NOW), '');
  assert.equal(relativeAge('soon', NOW), '');
});

test('a date with no time is counted in calendar days, never in hours', () => {
  const noon = new Date(2026, 11, 10, 12).getTime(); // local noon on 10 December
  assert.equal(relativeAge('2026-12-10', noon), 'Today');
  assert.equal(relativeAge('2026-12-09', noon), 'Yesterday');
  assert.equal(relativeAge('2026-12-07', noon), '3 days ago');
});

test('yearsLabel names the experience a posting asks for, and says nothing when it is absent or not believable', () => {
  assert.equal(yearsLabel(5), '5+ yrs');
  assert.equal(yearsLabel(1), '1+ yr');
  assert.equal(yearsLabel(0), null, 'no experience asked is not worth a chip');
  assert.equal(yearsLabel(null), null);
  assert.equal(yearsLabel(undefined), null);
  assert.equal(yearsLabel(Number.NaN), null);
  assert.equal(yearsLabel(2.5), null, 'not a whole number of years: the extractor guessed');
  assert.equal(yearsLabel(25), null, 'beyond a working career');
});

import { tidyLabel, metaPills } from './cardFacts.ts';

test('tidyLabel gives "Full Time", "FullTime" and "full time" one spelling', () => {
  assert.equal(tidyLabel('Full Time'), 'Full time');
  assert.equal(tidyLabel('FullTime'), 'Full time');
  assert.equal(tidyLabel('remote'), 'Remote');
  assert.equal(tidyLabel('  Hybrid '), 'Hybrid');
  assert.equal(tidyLabel(''), '');
});

test('metaPills drops a workplace or type a quick-read chip already says, and keeps the rest', () => {
  assert.deepEqual(metaPills({ workplace_type: 'remote', employment_type: 'Full Time' }, ['Product company', 'Remote, one country']), ['Full time']);
  assert.deepEqual(metaPills({ workplace_type: 'Hybrid', employment_type: 'FullTime' }, ['Staff']), ['Hybrid', 'Full time']);
  assert.deepEqual(metaPills({ workplace_type: null, employment_type: undefined }, []), []);
  assert.deepEqual(metaPills({ workplace_type: 'remote', employment_type: 'remote' }, []), ['Remote']);
});

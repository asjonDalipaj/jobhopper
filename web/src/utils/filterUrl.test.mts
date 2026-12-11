import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasFilterParams, filtersFromQuery, filtersToQuery, savedQuery } from './filterUrl.ts';
import type { FilterState } from '../types';

test('the UI switch parameter alone is not a filter view, so the saved view is restored after switching', () => {
  assert.equal(hasFilterParams('?ui=v1'), false);
  assert.equal(hasFilterParams(''), false);
  assert.equal(hasFilterParams('?'), false);
});

test('real filters still win over the saved view, with or without ui', () => {
  assert.equal(hasFilterParams('?verdict=strong'), true);
  assert.equal(hasFilterParams('?ui=next&sort=score'), true);
});

const base = { search: '', country: '', verdict: 'relevant', dateFrom: '', dateTo: '', remoteOnly: false, newOnly: false, applied: 'all', directOnly: false, payOnly: false, maxYears: '', sort: 'score' } as FilterState;

test('best fit is the default sort, so the URL stays clean and "newest" is the value that gets written', () => {
  assert.equal(filtersToQuery(base, base), '');
  assert.equal(filtersToQuery({ ...base, sort: 'newest' }, base), 'sort=newest');
  assert.equal(filtersFromQuery('sort=newest', base).sort, 'newest');
  assert.equal(filtersFromQuery('', base).sort, 'score');
  assert.equal(filtersFromQuery('sort=nonsense', base).sort, 'score');
});

test('the saved view always names its sort, so v1 (newest) and the new look (best fit) read it the same way', () => {
  assert.equal(savedQuery(base, base), 'sort=score');
  assert.equal(savedQuery({ ...base, sort: 'newest', verdict: 'strong' }, base), 'verdict=strong&sort=newest');
});

import { withUi } from './filterUrl.ts';

test('the address bar keeps ?ui= when the filters are written back', () => {
  assert.equal(withUi('verdict=strong', '?ui=v1&q=x'), 'verdict=strong&ui=v1');
  assert.equal(withUi('', '?ui=next'), 'ui=next');
  assert.equal(withUi('verdict=strong', '?verdict=fair'), 'verdict=strong');
  assert.equal(withUi('', ''), '');
  assert.equal(withUi('verdict=strong', '?ui=zzz'), 'verdict=strong');
});

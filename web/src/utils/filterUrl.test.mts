import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasFilterParams } from './filterUrl.ts';

test('the UI switch parameter alone is not a filter view, so the saved view is restored after switching', () => {
  assert.equal(hasFilterParams('?ui=v1'), false);
  assert.equal(hasFilterParams(''), false);
  assert.equal(hasFilterParams('?'), false);
});

test('real filters still win over the saved view, with or without ui', () => {
  assert.equal(hasFilterParams('?verdict=strong'), true);
  assert.equal(hasFilterParams('?ui=next&sort=score'), true);
});

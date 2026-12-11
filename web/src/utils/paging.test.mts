import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_SIZE, visibleSlice, nextShown, moreCount } from './paging.ts';

const list = Array.from({ length: 23 }, (_, i) => i);

test('the first page is PAGE_SIZE cards', () => {
  assert.equal(PAGE_SIZE, 9);
  assert.deepEqual(visibleSlice(list, PAGE_SIZE), list.slice(0, 9));
});

test('show more adds a page and stops at the total', () => {
  assert.equal(nextShown(9, 23), 18);
  assert.equal(nextShown(18, 23), 23);
  assert.equal(nextShown(23, 23), 23);
});

test('the button says how many more it will add, and is zero when everything shows', () => {
  assert.equal(moreCount(9, 23), 9);
  assert.equal(moreCount(18, 23), 5);
  assert.equal(moreCount(23, 23), 0);
  assert.equal(moreCount(30, 23), 0);
});

test('a shrinking list never shows a negative or oversized slice', () => {
  assert.deepEqual(visibleSlice(list.slice(0, 4), 18), [0, 1, 2, 3]);
  assert.deepEqual(visibleSlice([], 9), []);
  assert.deepEqual(visibleSlice(list, 0), []);
});

test('edge sizes: empty list, partial last page, negative shown', () => {
  assert.equal(moreCount(0, 0), 0);
  assert.equal(nextShown(0, 0), 0);
  assert.equal(moreCount(20, 23), 3);
  assert.equal(nextShown(-5, 23), 9);
  assert.equal(moreCount(-5, 23), 9);
});

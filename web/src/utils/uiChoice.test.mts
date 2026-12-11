import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveUi, uiHref } from './uiChoice.ts';

test('the new look is the default', () => {
  assert.deepEqual(resolveUi('', null), { ui: 'next', save: false });
});

test('?ui= wins over the saved choice and is saved', () => {
  assert.deepEqual(resolveUi('?ui=v1', 'next'), { ui: 'v1', save: true });
  assert.deepEqual(resolveUi('?ui=next', 'v1'), { ui: 'next', save: true });
});

test('a saved choice is used when the URL says nothing', () => {
  assert.deepEqual(resolveUi('', 'v1'), { ui: 'v1', save: false });
  assert.deepEqual(resolveUi('?q=rust', 'v1'), { ui: 'v1', save: false });
});

test('garbage in the URL or in storage falls back instead of breaking the page', () => {
  assert.deepEqual(resolveUi('?ui=zzz', 'v1'), { ui: 'v1', save: false });
  assert.deepEqual(resolveUi('', 'banana'), { ui: 'next', save: false });
  assert.deepEqual(resolveUi('?ui=', null), { ui: 'next', save: false });
});

test('the switch link keeps every other query parameter and replaces ui', () => {
  assert.equal(uiHref('v1', ''), '?ui=v1');
  assert.equal(uiHref('v1', '?q=rust&sort=score'), '?q=rust&sort=score&ui=v1');
  assert.equal(uiHref('next', '?ui=v1&q=rust'), '?ui=next&q=rust');
});

test('the first ui parameter wins and the value is case sensitive', () => {
  assert.deepEqual(resolveUi('?ui=v1&ui=next', null), { ui: 'v1', save: true });
  assert.deepEqual(resolveUi('?ui=V1', null), { ui: 'next', save: false });
});

test('switching UIs with filters in the URL names the sort of the UI you are leaving, so it does not flip', () => {
  assert.equal(uiHref('v1', '?verdict=strong', 'score'), '?verdict=strong&ui=v1&sort=score');
  assert.equal(uiHref('next', '?verdict=strong', 'newest'), '?verdict=strong&ui=next&sort=newest');
  assert.equal(uiHref('v1', '?verdict=strong&sort=newest', 'score'), '?verdict=strong&sort=newest&ui=v1', 'an explicit sort is kept');
  assert.equal(uiHref('v1', '?ui=next', 'score'), '?ui=v1', 'no filters: the saved view (which names its sort) decides');
  assert.equal(uiHref('v1', '', 'score'), '?ui=v1');
});

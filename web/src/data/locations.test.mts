import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countriesOf } from './locations.ts';

const countries = (location: string) => [...countriesOf(location)].sort().join('|');

test('ISO country codes in country position resolve, with or without a postcode', () => {
  assert.equal(countries('Amersfoort, NL, 3818 LN'), 'Netherlands');
  assert.equal(countries('NL, 3584AB'), 'Netherlands');
  assert.equal(countries('ES'), 'Spain');
  assert.equal(countries('Esplugues Llobregat, B, ES, 08950'), 'Spain');
  assert.equal(countries('Parma, IT; Utrecht, NL'), 'Italy|Netherlands');
  assert.equal(countries('Remote, US'), 'United States');
});

test('a code that is not in country position is not a country', () => {
  assert.equal(countries('Siena, SI, IT'), 'Italy', 'SI is a province');
  assert.equal(countries('Groningen, GR, Netherlands'), 'Netherlands', 'GR is a province');
  assert.equal(countries('Customer Support (IT)'), '');
  assert.equal(countries('IT Support, London'), 'United Kingdom');
});

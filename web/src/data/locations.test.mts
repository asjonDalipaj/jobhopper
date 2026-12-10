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

test('a bare province code, a department or a Canadian province adds no wrong country', () => {
  assert.equal(countries('Siena, SI'), '', 'SI is a province, not Slovenia');
  assert.equal(countries('Firenze, FI'), 'Italy', 'the city decides; FI is not Finland');
  assert.equal(countries('Groningen, GR'), 'Netherlands', 'GR is not Greece');
  assert.equal(countries('Bern, BE'), 'Switzerland', 'BE is not Belgium');
  for (const place of ['Chieti, CH', 'Remote, PT', 'Support/IT', "St. John's, NL"]) assert.equal(countries(place), '', place);
});

test('a code and its postcode in one part, US states and lowercase codes', () => {
  assert.equal(countries('NL 1012 AB'), 'Netherlands');
  assert.equal(countries('Austin, TX, US'), 'United States');
  assert.equal(countries('Wilmington, DE'), '', 'DE is Delaware here, not Germany');
  assert.equal(countries('amersfoort, nl'), '', 'codes are upper-case only');
});

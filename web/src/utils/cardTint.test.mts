import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_TINTS, cardTint } from './cardTint.ts';

test('a company always gets the same colour, however it is written', () => {
  assert.equal(cardTint('Grafana Labs'), cardTint('Grafana Labs'));
  assert.equal(cardTint('Grafana Labs'), cardTint('  grafana labs '));
});

test('card tops never use a verdict colour, so a Strong card cannot look Weak', () => {
  for (const verdictColour of ['mint', 'sun', 'lilac', 'gum']) assert.ok(!(CARD_TINTS as readonly string[]).includes(verdictColour));
});

test('the colours spread across companies', () => {
  const seen = new Set(Array.from({ length: 200 }, (_, i) => cardTint(`Company ${i}`)));
  assert.equal(seen.size, CARD_TINTS.length);
  for (const t of seen) assert.ok((CARD_TINTS as readonly string[]).includes(t));
});

test('a missing company name still gives a colour', () => {
  assert.ok((CARD_TINTS as readonly string[]).includes(cardTint('')));
  assert.ok((CARD_TINTS as readonly string[]).includes(cardTint(null)));
  assert.ok((CARD_TINTS as readonly string[]).includes(cardTint(undefined)));
});

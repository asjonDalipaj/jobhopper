import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyKey, toggleHidden, isHidden, parseHidden } from './hiddenCompanies.ts';

test('companies match however the board spells them', () => {
  assert.equal(companyKey('  Acme  GmbH '), 'acme gmbh');
  assert.equal(companyKey(''), '');
});

test('hiding is a toggle: a second call brings the company back', () => {
  const hidden = toggleHidden({}, 'Acme GmbH', '2026-12-10');
  assert.ok(isHidden(hidden, 'ACME gmbh'));
  assert.deepEqual(toggleHidden(hidden, 'acme gmbh', '2026-12-11'), {});
});

test('a stored value that is not a map of dates is ignored, not trusted', () => {
  assert.deepEqual(parseHidden('{"acme":"2026-12-10","bad":5}'), { acme: '2026-12-10' });
  assert.deepEqual(parseHidden('nonsense'), {});
  assert.deepEqual(parseHidden(null), {});
});

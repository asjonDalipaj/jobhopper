import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, withSalaryLine } from '../sources/salary.js';

test('formatMoney renders ranges, minimums and periods', () => {
  assert.equal(formatMoney(48000, 60000, 'EUR', 'year'), 'EUR 48,000-60,000 Yearly');
  assert.equal(formatMoney(75000, null, 'EUR', null), 'EUR 75,000+');
  assert.equal(formatMoney(null, 90000, 'USD', 'month'), 'USD up to 90,000 Monthly');
  assert.equal(formatMoney(null, null, 'EUR', 'year'), null);
});

test('withSalaryLine only prefixes when salary is present', () => {
  assert.equal(withSalaryLine('Body', '€50k'), 'Salary: €50k\n\nBody');
  assert.equal(withSalaryLine('Body', ''), 'Body');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardRoi } from '../export/roi.js';

const row = (source: string, company: string, verdict: string | null) => ({ source, company, verdict });

test('boardRoi counts strong and fair as the yield, rejected entries as misses, unjudged rows as neither', () => {
  const shown = [row('greenhouse', 'A', 'strong'), row('greenhouse', 'A', 'weak'), row('greenhouse', 'B', 'fair'), row('lever', 'C', 'weak'), row('lever', 'C', null)];
  const ledger = [row('greenhouse', 'A', 'no'), row('lever', 'C', 'no'), row('lever', 'C', 'no')];
  const { bySource, byCompany } = boardRoi(shown, ledger);
  assert.deepEqual(bySource.find((r) => r.name === 'greenhouse'), { name: 'greenhouse', judged: 4, useful: 2, strong: 1, yield: 0.5 });
  assert.deepEqual(bySource.find((r) => r.name === 'lever'), { name: 'lever', judged: 3, useful: 0, strong: 0, yield: 0 });
  assert.equal(byCompany.find((r) => r.name === 'A')!.judged, 3);
  assert.deepEqual(bySource.map((r) => r.name), ['greenhouse', 'lever'], 'best yield first');
});

test('boardRoi lists silent companies: many judged rows, none useful', () => {
  const shown = Array.from({ length: 6 }, () => row('workday', 'Quiet', 'weak'));
  const { silent } = boardRoi(shown, [], { minJudged: 5 });
  assert.deepEqual(silent.map((r) => r.name), ['Quiet']);
  assert.deepEqual(boardRoi(shown.slice(0, 3), [], { minJudged: 5 }).silent, []);
});

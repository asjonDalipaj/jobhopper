import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardProposals, demoteBoards, restoreBoards, activeCompanies, type BoardState } from '../export/board-state.js';

const silent = [
  { name: 'Coinbase', judged: 20, useful: 0, strong: 0, yield: 0 },
  { name: 'KPMG Advisory Careers', judged: 12, useful: 0, strong: 0, yield: 0 },
  { name: 'Dropbox', judged: 15, useful: 0, strong: 0, yield: 0 },
];
const registry = [{ name: 'Coinbase' }, { name: 'Dropbox' }, { name: 'Acme' }];
const NOW = new Date('2026-12-20T00:00:00Z');

test('boardProposals suggests registry companies that are silent, and says which silent names it cannot act on', () => {
  const p = boardProposals(silent, registry, { demoted: {} }, NOW);
  assert.deepEqual(p.demote.map((r) => r.name), ['Coinbase', 'Dropbox']);
  assert.deepEqual(p.unknown, ['KPMG Advisory Careers']);
  assert.deepEqual(p.recheck, []);
});

test('an already demoted company is not proposed again, and is due a re-check after 30 days', () => {
  const state: BoardState = { demoted: { Coinbase: { since: '2026-11-01', reason: 'silent', judged: 20 }, Dropbox: { since: '2026-12-15', reason: 'silent', judged: 15 } } };
  const p = boardProposals(silent, registry, state, NOW);
  assert.deepEqual(p.demote, []);
  assert.deepEqual(p.recheck, ['Coinbase']);
});

test('demote and restore are reversible, and unknown names are refused', () => {
  const rows = [{ name: 'Coinbase', judged: 20, useful: 0, strong: 0, yield: 0 }];
  const { state, refused } = demoteBoards({ demoted: {} }, ['Coinbase', 'Nope'], registry, rows, NOW);
  assert.deepEqual(Object.keys(state.demoted), ['Coinbase']);
  assert.equal(state.demoted['Coinbase']!.since, '2026-12-20');
  assert.deepEqual(refused, ['Nope']);
  assert.deepEqual(restoreBoards(state, ['Coinbase'], NOW).demoted, {});
});

test('activeCompanies drops demoted boards only', () => {
  const list = [{ name: 'Coinbase', ats: 'greenhouse', token: 'c' }, { name: 'Acme', ats: 'lever', token: 'a' }] as never[];
  assert.deepEqual(activeCompanies(list, { demoted: { Coinbase: { since: 'x', reason: 'r', judged: 1 } } }).map((c: { name: string }) => c.name), ['Acme']);
  assert.equal(activeCompanies(list, { demoted: {} }).length, 2);
  assert.equal(activeCompanies(list, { demoted: { constructor: { since: 'x', reason: 'r', judged: 1 } } }).length, 2);
});

test('a hand-edited demotion date that does not parse is due a re-check, not stuck forever', () => {
  const p = boardProposals([], registry, { demoted: { Coinbase: { since: 'oops', reason: 'r', judged: 1 } } }, NOW);
  assert.deepEqual(p.recheck, ['Coinbase']);
});

test('registry company names are unique, since demotion works by name', async () => {
  const { DEFAULT_COMPANIES } = await import('../sources/companies.js');
  const names = DEFAULT_COMPANIES.map((c) => c.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
});

test('a restored company is not proposed again for 30 days', () => {
  const state = restoreBoards({ demoted: { Coinbase: { since: '2026-11-01', reason: 'r', judged: 1 } } }, ['Coinbase'], NOW);
  assert.deepEqual(boardProposals(silent, registry, state, NOW).demote.map((r) => r.name), ['Dropbox']);
  const later = new Date('2027-02-01T00:00:00Z');
  assert.deepEqual(boardProposals(silent, registry, state, later).demote.map((r) => r.name), ['Coinbase', 'Dropbox']);
});

test('a manual demotion of a company that is not silent is recorded as manual', () => {
  const { state } = demoteBoards({ demoted: {} }, ['Acme'], registry, [], NOW);
  assert.equal(state.demoted['Acme']!.reason, 'manual');
});

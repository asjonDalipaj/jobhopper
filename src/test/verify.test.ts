import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardStatus, filterLiveCompanies } from '../sources/verify.js';
import { WORKABLE_BODY } from '../sources/workable.js';
import type { CompanyEntry } from '../sources/companies.js';

type Call = { url: string; method?: string };
const replying = (status: number, calls: Call[] = []) => async (url: string, init?: RequestInit) => {
  calls.push({ url, method: init?.method });
  return new Response('{}', { status });
};

test('workable boards are checked with the POST its feed requires (a GET answers 405, which made every board look dead)', async () => {
  const calls: Call[] = [];
  const status = await boardStatus({ name: 'Cleafy', ats: 'workable', token: 'cleafy' }, replying(200, calls));
  assert.equal(status, null);
  assert.equal(calls[0].method, 'POST');
  assert.match(calls[0].url, /apply\.workable\.com\/api\/v3\/accounts\/cleafy\/jobs/);
});

test('a board that does not answer says why: the HTTP status, or that it was unreachable', async () => {
  const board: CompanyEntry = { name: 'Acme', ats: 'greenhouse', token: 'acme' };
  assert.equal(await boardStatus(board, replying(403)), 'HTTP 403');
  assert.equal(await boardStatus(board, async () => { throw new Error('boom'); }), 'unreachable');
  assert.equal(await boardStatus(board, replying(200)), null);
});

test('workday boards are checked with a POST, and a bad token says so instead of "unreachable"', async () => {
  const calls: Call[] = [];
  assert.equal(await boardStatus({ name: 'Elekta', ats: 'workday', token: 'elekta|wd3|Elekta_Careers' }, replying(405, calls)), 'HTTP 405');
  assert.equal(calls[0].method, 'POST');
  assert.equal(await boardStatus({ name: 'Bad', ats: 'workday', token: 'nonsense' }, replying(200)), 'bad token');
});

test('the workable check sends the same body as the adapter, so the two cannot drift', async () => {
  let sent = '';
  await boardStatus({ name: 'C', ats: 'workable', token: 'c' }, async (_url, init) => { sent = String(init?.body); return new Response('{}'); });
  assert.equal(sent, JSON.stringify(WORKABLE_BODY));
});

test('a throttled or failing server is tried once more; a plain 404 is final', async () => {
  const board: CompanyEntry = { name: 'Acme', ats: 'lever', token: 'acme' };
  let n = 0;
  const flaky = async () => new Response('{}', { status: ++n === 1 ? 503 : 200 });
  assert.equal(await boardStatus(board, flaky, 0), null);
  assert.equal(n, 2);
  const calls: Call[] = [];
  assert.equal(await boardStatus(board, replying(404, calls), 0), 'HTTP 404');
  assert.equal(calls.length, 1, 'a 404 is not retried');
  let sync = 0;
  assert.equal(await boardStatus(board, () => { sync++; throw new Error('sync'); }, 0), 'unreachable');
  assert.equal(sync, 2);
  assert.equal(await boardStatus(board, replying(429, calls), 0), 'HTTP 429');
});

test('a successfactors answer that is not a feed, and an ATS with no check, are reported', async () => {
  assert.equal(await boardStatus({ name: 'S', ats: 'successfactors', token: 'acme|jobs' }, async () => new Response('<html>nope</html>')), 'no feed');
  assert.equal(await boardStatus({ name: 'X', ats: 'nonesuch' as never, token: 'x' }, replying(200)), 'no feed');
});

test('filterLiveCompanies keeps the live ones and hands back each dead board with its reason', async () => {
  const boards: CompanyEntry[] = [
    { name: 'Up', ats: 'lever', token: 'up' },
    { name: 'Down', ats: 'lever', token: 'down' },
  ];
  const fetcher = async (url: string) => new Response('{}', { status: url.includes('/down') ? 404 : 200 });
  const { live, dead } = await filterLiveCompanies(boards, 2, fetcher, 0);
  assert.deepEqual(live.map((c) => c.name), ['Up']);
  assert.deepEqual(dead.map((c) => [c.name, c.reason]), [['Down', 'HTTP 404']]);
});

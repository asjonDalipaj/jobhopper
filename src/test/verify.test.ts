import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardStatus, filterLiveCompanies } from '../sources/verify.js';
import { WORKABLE_BODY } from '../sources/workable.js';
import { setThrottleBudget } from '../sources/html.js';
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

test('a throttled board is asked again with its Retry-After, and is not dead if it is still throttled', async () => {
  const board: CompanyEntry = { name: 'Acme', ats: 'lever', token: 'acme' };
  let n = 0;
  const calm = async () => new Response('{}', { status: ++n < 3 ? 429 : 200, headers: { 'Retry-After': '0' } });
  assert.equal(await boardStatus(board, calm, 0), null);
  assert.equal(n, 3, 'two throttled answers are waited out');
  const calls: Call[] = [];
  assert.equal(await boardStatus(board, replying(429, calls), 0), 'HTTP 429');
  assert.equal(calls.length, 3, 'a board that stays throttled is asked three times, not forever');
});

test('filterLiveCompanies keeps a throttled board in the live list and reports it apart from the dead', async () => {
  const boards: CompanyEntry[] = [
    { name: 'Up', ats: 'lever', token: 'up' },
    { name: 'Slow', ats: 'lever', token: 'slow' },
    { name: 'Down', ats: 'lever', token: 'down' },
  ];
  const fetcher = async (url: string) => new Response('{}', { status: url.includes('/down') ? 404 : url.includes('/slow') ? 429 : 200 });
  const { live, dead, throttled } = await filterLiveCompanies(boards, 2, fetcher, 0, {});
  assert.deepEqual(live.map((c) => c.name).sort(), ['Slow', 'Up'], 'a rate limit says nothing about the board: it is still fetched');
  assert.deepEqual(dead.map((c) => [c.name, c.reason]), [['Down', 'HTTP 404']]);
  assert.deepEqual(throttled.map((c) => c.name), ['Slow']);
});

test('filterLiveCompanies paces the ATS kinds that throttle, so a burst does not start the throttling', async () => {
  const boards: CompanyEntry[] = [1, 2, 3, 4].map((i) => ({ name: `T${i}`, ats: 'teamtailor' as const, token: `t${i}` }));
  const starts: number[] = [];
  const fetcher = async () => { starts.push(Date.now()); return new Response('{}', { status: 200 }); };
  await filterLiveCompanies(boards, 4, fetcher, 0, { teamtailor: 50 });
  assert.equal(starts.length, 4);
  const gaps = starts.slice(1).map((v, i) => v - starts[i]!);
  assert.ok(gaps.every((g) => g >= 40), `four workers still start one board per ~50ms: ${gaps}`);
});

test('the verify step shares the scan\'s 429 budget: once spent, a throttled board is reported at once, not waited on', async () => {
  const board: CompanyEntry = { name: 'Acme', ats: 'lever', token: 'acme' };
  setThrottleBudget(0);
  const calls: Call[] = [];
  assert.equal(await boardStatus(board, replying(429, calls), 0), 'HTTP 429');
  assert.equal(calls.length, 1, 'no budget, no retry');
  const slow = async () => new Response('{}', { status: 429, headers: { 'Retry-After': '120' } });
  setThrottleBudget(1);
  assert.equal(await boardStatus(board, slow, 0), 'HTTP 429', 'a wait longer than the budget left is not taken');
  setThrottleBudget();
});

test('a Factorial 404 is asked once more (it answers 404 under load); any other 404 is final', async () => {
  let n = 0;
  const flaky = async () => new Response('{}', { status: ++n === 1 ? 404 : 200 });
  assert.equal(await boardStatus({ name: 'F', ats: 'factorial', token: 'acme.factorial.es' }, flaky, 0), null);
  assert.equal(n, 2);
  const calls: Call[] = [];
  assert.equal(await boardStatus({ name: 'F', ats: 'factorial', token: 'gone.factorial.es' }, replying(404, calls), 0), 'HTTP 404');
  assert.equal(calls.length, 2, 'a Factorial board that stays 404 is dead after one more ask');
  const gh: Call[] = [];
  assert.equal(await boardStatus({ name: 'G', ats: 'greenhouse', token: 'gone' }, replying(404, gh), 0), 'HTTP 404');
  assert.equal(gh.length, 1, 'a Greenhouse 404 is a dead token');
});

test('Workable boards are not probed by verify: the fetch itself reports a dead board, and a probe doubles the requests', async () => {
  const calls: Call[] = [];
  const { live, dead } = await filterLiveCompanies([{ name: 'W', ats: 'workable', token: 'w' }, { name: 'G', ats: 'lever', token: 'g' }], 2, replying(200, calls), 0, {});
  assert.equal(live.length, 2);
  assert.equal(dead.length, 0);
  assert.equal(calls.length, 1, 'only the Lever board was asked');
});

test('Workday boards are not probed: the check would spend the allowance the read needs', async () => {
  const calls: Call[] = [];
  const { live, dead } = await filterLiveCompanies([{ name: 'W', ats: 'workday', token: 't|wd3|site' }], 1, replying(429, calls), 0, {});
  assert.deepEqual([live.length, dead.length, calls.length], [1, 0, 0]);
});

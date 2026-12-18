import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryAfterMs, fetchPatient, setThrottleBudget } from '../sources/html.js';
import { makePacer } from '../sources/pace.js';

test('retryAfterMs reads seconds or a date, caps it, and says null when there is nothing usable', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  assert.equal(retryAfterMs('2', 15_000, now), 2000);
  assert.equal(retryAfterMs('0', 15_000, now), null, 'zero is no hint: an instant retry would hammer');
  assert.equal(retryAfterMs('120', 15_000, now), 15_000, 'capped');
  assert.equal(retryAfterMs('Fri, 18 Dec 2026 10:00:03 GMT', 15_000, now), 3000);
  assert.equal(retryAfterMs('Fri, 18 Dec 2026 09:00:00 GMT', 15_000, now), null, 'a date in the past is no hint');
  assert.equal(retryAfterMs('soon', 15_000, now), null);
  assert.equal(retryAfterMs('-5', 15_000, now), null);
  assert.equal(retryAfterMs(null, 15_000, now), null);
});

const instant = async () => undefined;

test('fetchPatient waits out a 429 and asks again, at most twice, then hands back the last answer', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: ++calls < 3 ? 429 : 200, headers: { 'Retry-After': '2' } }));
  assert.equal((await fetchPatient('https://x.test/a', {}, 20000, instant)).status, 200);
  assert.equal(calls, 3);
  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response('{}', { status: 429, headers: { 'Retry-After': '2' } }); });
  assert.equal((await fetchPatient('https://x.test/b', {}, 20000, instant)).status, 429, 'still throttled: the caller decides');
  assert.equal(calls, 3, 'one try and two more, not a loop');
  calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response('{}', { status: 404 }); });
  assert.equal((await fetchPatient('https://x.test/c', {}, 20000, instant)).status, 404);
  assert.equal(calls, 1, 'only a 429 is waited out');
});

test('the 429 waiting of a scan has a budget: once it is spent a throttled server is not waited on again', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response('{}', { status: 429, headers: { 'Retry-After': '2' } }); });
  setThrottleBudget(3000);
  assert.equal((await fetchPatient('https://x.test/d', {}, 20000, instant)).status, 429);
  assert.equal(calls, 2, 'one 2 s wait fits in 3 s, a second does not');
  calls = 0;
  assert.equal((await fetchPatient('https://x.test/e', {}, 20000, instant)).status, 429);
  assert.equal(calls, 1, 'the budget left (1 s) is less than the wait: fail fast');
  setThrottleBudget(0);
  calls = 0;
  await fetchPatient('https://x.test/f', {}, 20000, instant);
  assert.equal(calls, 1, 'a spent budget is a circuit breaker');
  setThrottleBudget(180_000);
});

test('makePacer spaces the starts of one key and leaves other keys alone', async () => {
  const pace = makePacer({ slow: 60 });
  const at: Record<string, number[]> = { slow: [], fast: [] };
  const t0 = Date.now();
  await Promise.all([
    ...[0, 1, 2].map(async () => { await pace('slow'); at.slow.push(Date.now() - t0); }),
    ...[0, 1, 2].map(async () => { await pace('fast'); at.fast.push(Date.now() - t0); }),
  ]);
  const gaps = at.slow.slice(1).map((v, i) => v - at.slow[i]!);
  assert.ok(gaps.every((g) => g >= 40), `slow starts at least ~60ms apart: ${gaps}`);
  assert.ok(Math.max(...at.fast) < 30, 'a key with no gap is not delayed');
});

test('the ATS kinds measured to throttle are paced, Workable (21 of 21 boards got 429 at 400 ms) the slowest', async () => {
  const { PACED_GAP_MS } = await import('../sources/pace.js');
  assert.ok(PACED_GAP_MS.workday! >= 400 && PACED_GAP_MS.teamtailor! >= 300 && PACED_GAP_MS.factorial! >= 400);
  assert.ok(PACED_GAP_MS.workable! >= 1000);
  assert.equal(PACED_GAP_MS.greenhouse, undefined, 'the kinds that never throttled stay unpaced');
});

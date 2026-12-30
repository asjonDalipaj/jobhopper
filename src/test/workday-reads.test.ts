import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// paths.ts captures JOBHOPPER_HOME at load, so set it before anything that reads state is imported.
const home = mkdtempSync(join(tmpdir(), 'jobhopper-reads-'));
process.env['JOBHOPPER_HOME'] = home;
const { FULL_PER_SCAN, markReads, orderByPlan, planReads } = await import('../sources/reads.js');
const { pausedGroups, postedDaysAgo, resetWorkdayGroups, workday } = await import('../sources/workday.js');
const { setThrottleBudget } = await import('../sources/html.js');

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-30T12:00:00Z');
const board = (tenant: string, shard = 'wd3') => ({ name: tenant, token: `${tenant}|${shard}|Site` });

const forgetReads = () => rmSync(join(home, 'workday-reads.json'), { force: true });

function stubFetch(t: { after(fn: () => void): void }, stub: (url: string, body: { offset: number; searchText: string } | null) => Response): string[] {
  const real = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push(String(url));
    return stub(String(url), init?.body ? JSON.parse(String(init.body)) : null);
  }) as typeof fetch;
  resetWorkdayGroups();
  t.after(() => {
    globalThis.fetch = real;
    resetWorkdayGroups();
    setThrottleBudget();
  });
  return calls;
}

const posting = (id: number, postedOn: string, title = 'Software Engineer', locationsText = 'Milan, Italy') => ({ title, externalPath: `/job/x/J_${id}`, locationsText, postedOn });
const detail = () => Response.json({ jobPostingInfo: { title: 'Software Engineer', location: 'Milan, Italy', jobDescription: 'Build things', startDate: '2026-12-29' } });

test('postedDaysAgo reads the list wording, and does not guess', () => {
  assert.equal(postedDaysAgo('Posted Today'), 0);
  assert.equal(postedDaysAgo('Posted Yesterday'), 1);
  assert.equal(postedDaysAgo('Posted 9 Days Ago'), 9);
  assert.equal(postedDaysAgo('Posted 30+ Days Ago'), 31);
  assert.equal(postedDaysAgo(undefined), null);
});

test('planReads: full reads are rationed per scan, oldest first; the rest look back to their last read', () => {
  forgetReads();
  const tokens = Array.from({ length: FULL_PER_SCAN + 3 }, (_, i) => `t${i}|wd1|S`);
  const first = planReads(tokens, NOW);
  assert.equal([...first.values()].filter((p) => p.full).length, FULL_PER_SCAN);
  assert.equal(first.get(tokens.at(-1)!)!.sinceDays, 14, 'never read: look back the judging window');

  markReads(tokens.slice(0, FULL_PER_SCAN).map((token) => ({ token, full: true, complete: true })), NOW);
  const second = planReads(tokens, NOW + 3 * HOUR);
  assert.deepEqual(tokens.filter((x) => second.get(x)!.full), tokens.slice(FULL_PER_SCAN), 'the ones that never had a full read');
  assert.equal(second.get(tokens[0]!)!.sinceDays, 2);
  // A quick read does not count as a full one, and an outage widens the window.
  markReads([{ token: tokens[0]!, full: false, complete: true }], NOW + 3 * HOUR);
  assert.equal(planReads([tokens[0]!], NOW + 25 * HOUR).get(tokens[0]!)!.full, true);
  assert.equal(planReads([tokens[0]!], NOW + 3 * HOUR + 5 * 24 * HOUR).get(tokens[0]!)!.sinceDays, 6);
});

test('a full read that failed gives up its slot, and does not move the look-back window', () => {
  forgetReads();
  const tokens = Array.from({ length: FULL_PER_SCAN * 2 }, (_, i) => `t${i}|wd1|S`);
  markReads(tokens.slice(0, FULL_PER_SCAN).map((token) => ({ token, full: true, complete: false })), NOW);
  const next = planReads(tokens, NOW + 3 * HOUR);
  assert.deepEqual(tokens.filter((x) => next.get(x)!.full), tokens.slice(FULL_PER_SCAN));
  assert.equal(next.get(tokens[0]!)!.sinceDays, 14);
});

test('orderByPlan keeps other boards in place, quick Workday reads before full ones', () => {
  const boards = ['a', 'gh', 'b', 'c'].map((n) => ({ name: n, ats: (n === 'gh' ? 'greenhouse' : 'workday') as 'greenhouse' | 'workday', token: n }));
  const plan = new Map([
    ['a', { full: true, sinceDays: 2, lastRead: 1 }],
    ['b', { full: false, sinceDays: 2, lastRead: 9 }],
    ['c', { full: false, sinceDays: 2, lastRead: 5 }],
  ]);
  assert.deepEqual(orderByPlan(boards, plan).map((b) => b.name), ['c', 'gh', 'b', 'a']);
});

test('a quick read stops at the first page older than its window and never searches', async (t) => {
  const bodies: Array<{ offset: number; searchText: string }> = [];
  stubFetch(t, (_url, body) => {
    if (!body) return detail();
    bodies.push(body);
    const age = ['Posted Today', 'Posted 5 Days Ago', 'Posted 9 Days Ago'][body.offset / 20]!;
    return Response.json({ total: body.offset ? 0 : 2000, jobPostings: Array.from({ length: 20 }, (_, i) => posting(body.offset + i, age, 'Nurse')) });
  });
  const res = await workday.fetchCompany!(board('big'), { sinceDays: 2 });
  assert.ok(!Array.isArray(res));
  assert.deepEqual(bodies.map((b) => b.offset), [0, 20]);
  assert.ok(bodies.every((b) => b.searchText === ''));
  assert.equal(res.capped, false, 'a quick read says nothing about older rows');
  assert.equal(res.complete, true);
});

test('details are fetched only for relevant, recent postings that are not stored; stored ones come back as seen', async (t) => {
  const calls = stubFetch(t, (_url, body) =>
    body
      ? Response.json({ total: 4, jobPostings: [posting(1, 'Posted Today'), posting(2, 'Posted Today'), posting(3, 'Posted Today', 'Nurse'), posting(4, 'Posted 30+ Days Ago')] })
      : detail(),
  );
  const res = await workday.fetchCompany!(board('acme'), { stored: (id) => id.endsWith('J_1') });
  assert.ok(!Array.isArray(res));
  assert.deepEqual(calls.filter((u) => u.includes('/job/')).map((u) => u.slice(-3)), ['J_2']);
  assert.deepEqual(res.seen, ['acme|Site|/job/x/J_1']);
  assert.equal(res.jobs.length, 1);
});

test('two companies on one server group answering 429 pause that group only', async (t) => {
  setThrottleBudget(0);
  const calls = stubFetch(t, (url) => (url.includes('.wd1.') ? new Response('', { status: 429 }) : Response.json({ total: 0, jobPostings: [] })));
  await assert.rejects(async () => workday.fetchCompany!(board('a', 'wd1')), /HTTP 429/);
  assert.deepEqual(pausedGroups(), [], 'one company can have its own limit');
  await assert.rejects(async () => workday.fetchCompany!(board('b', 'wd1')), /HTTP 429/);
  assert.deepEqual(pausedGroups(), ['wd1']);
  const before = calls.length;
  await assert.rejects(async () => workday.fetchCompany!(board('c', 'wd1')), /wd1 paused/);
  assert.equal(calls.length, before, 'no request while paused');
  await workday.fetchCompany!(board('d', 'wd12'));
});

test('a 429 on a detail keeps what was read but leaves the read incomplete', async (t) => {
  setThrottleBudget(0);
  const calls = stubFetch(t, (url, body) => {
    if (body) return Response.json({ total: 3, jobPostings: [posting(1, 'Posted Today'), posting(2, 'Posted Today'), posting(3, 'Posted Today')] });
    return url.endsWith('J_1') ? detail() : new Response('', { status: 429 });
  });
  const res = await workday.fetchCompany!(board('acme'), { sinceDays: 2 });
  assert.ok(!Array.isArray(res));
  assert.equal(res.jobs.length, 1);
  assert.equal(res.complete, false);
  assert.equal(calls.filter((u) => u.includes('/job/')).length, 2, 'stops at the 429');
});

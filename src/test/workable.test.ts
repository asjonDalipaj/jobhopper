import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workable, workableDescriptions, workableJobsFromResponse, workableLocation } from '../sources/workable.js';

test('workableLocation joins every location as "City, Country" and keeps countryCode', () => {
  assert.equal(
    workableLocation([{ country: 'Italy', countryCode: 'IT', city: 'Milan', region: 'Lombardy' }]),
    'Milan, Italy',
  );
  assert.equal(
    workableLocation([
      { country: 'Spain', countryCode: 'ES', city: 'Madrid' },
      { country: 'Netherlands', countryCode: 'NL', city: 'Amsterdam' },
    ]),
    'Madrid, Spain; Amsterdam, Netherlands',
  );
  assert.equal(workableLocation([{ country: 'Spain', countryCode: 'ES' }]), 'Spain');
  assert.equal(workableLocation([]), '');
  assert.equal(workableLocation(undefined), '');
});

test('workableJobsFromResponse maps v3 results to SourceJob with a shortcode-based URL', () => {
  const body = {
    total: 1,
    results: [
      {
        id: 5950803,
        shortcode: 'D1290D2DA5',
        title: 'Engineering Lead',
        remote: false,
        locations: [{ country: 'Italy', countryCode: 'IT', city: 'Milan' }],
        published: '2026-09-30T00:00:00.000Z',
        workplace: 'hybrid',
        department: [],
      },
    ],
  };
  const jobs = workableJobsFromResponse({ name: 'Cleafy', token: 'cleafy' }, body);
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0], {
    externalId: 'D1290D2DA5',
    source: 'workable',
    company: 'Cleafy',
    title: 'Engineering Lead',
    location: 'Milan, Italy',
    workplaceType: 'hybrid',
    employmentType: null,
    url: 'https://apply.workable.com/cleafy/j/D1290D2DA5/',
    description: '',
    postedAt: '2026-09-30T00:00:00.000Z',
  });
});

test('workableJobsFromResponse tolerates missing optional fields and an empty board', () => {
  assert.deepEqual(workableJobsFromResponse({ name: 'X', token: 'x' }, {}), []);
  const [job] = workableJobsFromResponse({ name: 'X', token: 'x' }, { results: [{ shortcode: 'AB12' }] });
  assert.equal(job.title, 'Untitled');
  assert.equal(job.location, '');
  assert.equal(job.url, 'https://apply.workable.com/x/j/AB12/');
  assert.equal(job.postedAt, null);
});


test('workableDescriptions enriches by shortcode and strips HTML', () => {
  const map = workableDescriptions({ jobs: [{ shortcode: 'A1', description: '<p>Full body</p>' }, { shortcode: 'B2' }] });
  assert.equal(map.get('A1'), 'Full body');
  assert.equal(map.has('B2'), false);
});

/** A fake Workable account that serves `total` postings ten at a time, chained by `nextPage` tokens. */
function fakeAccount(total: number, opts: { loop?: boolean } = {}): { restore: () => void; requests: Array<{ token?: string }> } {
  const real = globalThis.fetch;
  const requests: Array<{ token?: string }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (!url.includes('/api/v3/accounts/')) return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    const body = JSON.parse(String(init?.body ?? '{}')) as { token?: string };
    requests.push(body);
    const offset = body.token ? Number(body.token.replace('page', '')) : 0;
    const results = Array.from({ length: Math.max(0, Math.min(10, total - offset)) }, (_, i) => ({
      shortcode: `S${offset + i}`, title: 'Backend Engineer', published: new Date().toISOString(), workplace: 'remote',
      locations: [{ city: 'Madrid', country: 'Spain' }],
    }));
    const more = offset + 10 < total;
    const nextPage = opts.loop ? 'page0' : more ? `page${offset + 10}` : undefined;
    return new Response(JSON.stringify({ total, results, nextPage }), { status: 200 });
  }) as typeof fetch;
  return { restore: () => { globalThis.fetch = real; }, requests };
}

test('a Workable board with more than ten postings is read to the end, following nextPage', async () => {
  const { restore, requests } = fakeAccount(22);
  try {
    const result = await workable.fetchCompany!({ name: 'Acme', token: 'acme' });
    const jobs = Array.isArray(result) ? result : result.jobs;
    assert.equal(jobs.length, 22);
    assert.equal(new Set(jobs.map((j) => j.externalId)).size, 22);
    assert.equal(requests.length, 3);
    assert.equal(requests[0]!.token, undefined, 'the first request carries no page token');
  } finally {
    restore();
  }
});

test('a Workable feed that keeps returning the same page token stops instead of looping', async () => {
  const { restore, requests } = fakeAccount(50, { loop: true });
  try {
    const result = await workable.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.equal(requests.length, 2, 'the repeated token is the second request');
    assert.ok(!Array.isArray(result) && result.capped, 'a feed that loops was not read to the end');
  } finally {
    restore();
  }
});

test('a later page that fails keeps the postings read so far and marks the board capped; a failing first page throws', async () => {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (!String(input).includes('/api/v3/accounts/')) return new Response('{}', { status: 404 });
    calls++;
    if (calls === 1) {
      const results = Array.from({ length: 10 }, (_, i) => ({ shortcode: `S${i}`, title: 'Backend Engineer', locations: [] }));
      return new Response(JSON.stringify({ results, nextPage: 'p2' }), { status: 200 });
    }
    throw new Error('network down');
  }) as typeof fetch;
  try {
    const result = await workable.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.ok(!Array.isArray(result));
    assert.equal(result.jobs.length, 10);
    assert.equal(result.capped, true);
    globalThis.fetch = (async () => new Response('', { status: 500 })) as typeof fetch;
    await assert.rejects(workable.fetchCompany!({ name: 'Acme', token: 'acme' }), /HTTP 500/);
  } finally {
    globalThis.fetch = real;
  }
});

test('a Workable 429 on the first page is a rate limit carrying Retry-After; the long list is capped at five pages', async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('', { status: 429, headers: { 'Retry-After': '7287' } })) as typeof fetch;
    const { RateLimited } = await import('../sources/html.js');
    await assert.rejects(workable.fetchCompany!({ name: 'Acme', token: 'acme' }), (e) => e instanceof RateLimited && /HTTP 429/.test(String(e)));
  } finally {
    globalThis.fetch = real;
  }
  const { restore, requests } = fakeAccount(500);
  try {
    const result = await workable.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.equal(requests.length, 5);
    assert.ok(!Array.isArray(result) && result.capped);
  } finally {
    restore();
  }
});

test('a Workable 429 after the first page stops paging, keeps what was read and reports the block; a 429 on the details feed does too', async () => {
  const real = globalThis.fetch;
  let list = 0;
  try {
    globalThis.fetch = (async (input: string | URL | Request) => {
      if (!String(input).includes('/api/v3/accounts/')) return new Response('', { status: 429, headers: { 'Retry-After': '600' } });
      list++;
      if (list === 2) return new Response('', { status: 429, headers: { 'Retry-After': '7287' } });
      const results = Array.from({ length: 10 }, (_, i) => ({ shortcode: `S${i}`, title: 'Backend Engineer', locations: [] }));
      return new Response(JSON.stringify({ results, nextPage: 'p2' }), { status: 200 });
    }) as typeof fetch;
    const result = await workable.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.ok(!Array.isArray(result));
    assert.equal(result.jobs.length, 10);
    assert.equal(result.capped, true);
    assert.equal(list, 2, 'no third page after a 429');
    assert.ok(result.rateLimitedUntil! - Date.now() > 7000 * 1000);
    list = 0;
    globalThis.fetch = (async (input: string | URL | Request) =>
      String(input).includes('/api/v3/accounts/')
        ? new Response(JSON.stringify({ results: [{ shortcode: 'A', title: 'Dev', locations: [] }] }), { status: 200 })
        : new Response('', { status: 429, headers: { 'Retry-After': '600' } })) as typeof fetch;
    const only = await workable.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.ok(!Array.isArray(only) && only.rateLimitedUntil, 'the details 429 is reported even though the list was complete');
  } finally {
    globalThis.fetch = real;
  }
});

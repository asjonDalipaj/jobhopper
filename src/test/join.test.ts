import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinIsland, joinJobsFromIsland, joinDescription, join as joinSource } from '../sources/join.js';

const page = (pageData: unknown) =>
  `<html><head></head><body><script type="application/json" data-island-props="i0">{}</script>` +
  `<script type="application/json" id="island-page-data">${JSON.stringify({ pageData })}</script></body></html>`;

const item = (o: Record<string, unknown> = {}) => ({
  idParam: '16992392-senior-backend-developer-m-f-d',
  id: 16992392,
  title: 'Senior Backend Developer (m/f/d)',
  createdAt: '2026-11-27T12:04:08.729Z',
  workplaceType: 'REMOTE',
  city: { cityName: 'Munich', countryName: 'Germany' },
  employmentType: { name: 'Employee' },
  ...o,
});

test('joinIsland reads the page-data island and rejects a shell page without one', () => {
  assert.deepEqual(joinIsland(page({ jobs: { items: [] } })), { jobs: { items: [] } });
  assert.equal(joinIsland('<html><body>Just a moment...</body></html>'), null);
  assert.equal(joinIsland('<script type="application/json" id="island-page-data">{not json</script>'), null);
});

test('joinJobsFromIsland maps listing items to postings keyed by the numeric id', () => {
  const jobs = joinJobsFromIsland({ name: 'SimScale GmbH', token: 'simscale' }, { jobs: { items: [item(), item({ id: 5, idParam: '5-ai-engineer', title: 'AI Engineer', workplaceType: 'HYBRID', city: { cityName: 'Madrid', countryName: 'Spain' } })] } });
  assert.deepEqual(jobs[0], {
    externalId: '16992392',
    source: 'join',
    company: 'SimScale GmbH',
    title: 'Senior Backend Developer (m/f/d)',
    location: 'Munich, Germany',
    workplaceType: 'Remote',
    employmentType: 'Employee',
    url: 'https://join.com/companies/simscale/16992392-senior-backend-developer-m-f-d',
    description: '',
    postedAt: '2026-11-27T12:04:08.729Z',
  });
  assert.equal(jobs[1].workplaceType, 'Hybrid');
  assert.equal(jobs[1].location, 'Madrid, Spain');
});

test('an on-site or unknown workplace type, a missing city, and a nameless item are all handled', () => {
  const jobs = joinJobsFromIsland({ name: 'X', token: 'x' }, { jobs: { items: [item({ workplaceType: 'ONSITE', city: null }), item({ workplaceType: null, id: 7 }), { id: 9 }] } });
  assert.equal(jobs[0].workplaceType, 'On-site');
  assert.equal(jobs[0].location, '');
  assert.equal(jobs[1].workplaceType, null);
  assert.equal(jobs.length, 2); // an item with no title is dropped
});

test('joinDescription turns the detail HTML into plain text', () => {
  const text = joinDescription({ description: '<h2>Mission</h2><p>Build &amp; run it.</p>' });
  assert.match(text, /Mission/);
  assert.match(text, /Build & run it\./);
  assert.doesNotMatch(text, /<\/?[a-z]/i);
  assert.equal(joinDescription({ description: null }), '');
  assert.equal(joinDescription(undefined), '');
});

test('fetchCompany pages through the listing and fetches text only for postings that pass the market gate', async () => {
  const today = new Date().toISOString();
  const pages: Record<string, string> = {
    'https://join.com/companies/acme?page=1': page({ jobs: { items: [item({ id: 1, idParam: '1-backend-engineer', title: 'Backend Engineer', createdAt: undefined, city: { cityName: 'Madrid', countryName: 'Spain' } }), item({ id: 2, idParam: '2-payroll', title: 'Payroll Specialist', createdAt: today, city: { cityName: 'Madrid', countryName: 'Spain' } })], pagination: { page: 1, pageCount: 2 } } }),
    'https://join.com/companies/acme?page=2': page({ jobs: { items: [item({ id: 3, idParam: '3-backend-engineer', title: 'Backend Engineer', createdAt: today, workplaceType: 'ONSITE', city: { cityName: 'Berlin', countryName: 'Germany' } })], pagination: { page: 2, pageCount: 2 } } }),
    'https://join.com/companies/acme/1-backend-engineer': page({ job: { description: '<p>Real text</p>', createdAt: today } }),
  };
  const asked: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    const body = pages[url];
    return new Response(body ?? 'nope', { status: body ? 200 : 404 });
  }) as typeof fetch;
  try {
    const out = (await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' })) as { jobs: Array<{ externalId: string; description?: string; postedAt?: string | null }>; capped: boolean };
    assert.deepEqual(out.jobs.map((j) => j.externalId), ['1', '2', '3']);
    assert.equal(out.jobs[0].description, 'Real text');
    assert.equal(out.jobs[0].postedAt, today); // the listing carried no date; the posting page did
    assert.equal(out.jobs[1].description, ''); // off-role: no detail request
    assert.equal(out.jobs[2].description, ''); // off-market: no detail request
    assert.equal(out.capped, false);
    assert.deepEqual(asked.filter((u) => u.includes('/acme/')), ['https://join.com/companies/acme/1-backend-engineer']);
  } finally {
    globalThis.fetch = original;
  }
});

test('a board that answers 404 or a shell page fails loudly instead of looking empty', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('nope', { status: 404 })) as typeof fetch;
    await assert.rejects(joinSource.fetchCompany!({ name: 'Gone', token: 'gone' }), /HTTP 404/);
    globalThis.fetch = (async () => new Response('<html>shell</html>', { status: 200 })) as typeof fetch;
    await assert.rejects(joinSource.fetchCompany!({ name: 'Shell', token: 'shell' }), /no job data/);
  } finally {
    globalThis.fetch = original;
  }
});

test('a listing that dates a posting as stale is not opened', async () => {
  const stale = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const asked: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    asked.push(url);
    return new Response(page({ jobs: { items: [item({ id: 1, idParam: '1-backend-engineer', title: 'Backend Engineer', createdAt: stale, city: { cityName: 'Madrid', countryName: 'Spain' } })], pagination: { page: 1, pageCount: 1 } } }), { status: 200 });
  }) as typeof fetch;
  try {
    await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.equal(asked.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

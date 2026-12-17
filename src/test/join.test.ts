import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinIsland, joinJobsFromIsland, join as joinSource } from '../sources/join.js';

const page = (pageData: unknown) =>
  `<html><head></head><body><script type="application/json" data-island-props="i0">{}</script>` +
  `<script type="application/json" id="island-page-data">${JSON.stringify({ pageData })}</script></body></html>`;

/** Run `fn` with fetch replaced by `stub`, restoring it afterwards. */
async function withFetch(stub: (url: string) => Response, fn: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => stub(url)) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = original;
  }
}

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
  // on-site, an unknown workplace type, a missing city, and a nameless item
  const odd = joinJobsFromIsland({ name: 'X', token: 'x' }, { jobs: { items: [item({ workplaceType: 'ONSITE', city: null }), item({ workplaceType: null, id: 7 }), { id: 9 }] } });
  assert.deepEqual(odd.map((j) => [j.workplaceType, j.location]), [['On-site', ''], [null, 'Munich, Germany']]);
});

const today = new Date().toISOString();
const madrid = { cityName: 'Madrid', countryName: 'Spain' };
const listing = (items: unknown[], n: number, of: number) => page({ jobs: { items, pagination: { page: n, pageCount: of } } });
const ok = (body: string) => new Response(body, { status: 200 });

test('fetchCompany pages through the listing and opens only postings that pass the location and role checks', async () => {
  const pages: Record<string, string> = {
    'https://join.com/companies/acme?page=1': listing([item({ id: 1, idParam: '1-backend-engineer', title: 'Backend Engineer', createdAt: undefined, city: madrid }), item({ id: 2, idParam: '2-payroll', title: 'Payroll Specialist', createdAt: today, city: madrid })], 1, 2),
    'https://join.com/companies/acme?page=2': listing([item({ id: 3, idParam: '3-backend-engineer', title: 'Backend Engineer', createdAt: today, workplaceType: 'ONSITE', city: { cityName: 'Berlin', countryName: 'Germany' } })], 2, 2),
    'https://join.com/companies/acme/1-backend-engineer': page({ job: { description: '<p>Real text</p>', createdAt: today } }),
  };
  const asked: string[] = [];
  await withFetch((url) => { asked.push(url); return pages[url] ? ok(pages[url]) : new Response('nope', { status: 404 }); }, async () => {
    const out = (await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' })) as { jobs: Array<{ externalId: string; description?: string; postedAt?: string | null }>; capped: boolean };
    assert.deepEqual(out.jobs.map((j) => j.externalId), ['1', '2', '3']);
    assert.equal(out.jobs[0].description, 'Real text');
    assert.equal(out.jobs[0].postedAt, today); // the listing carried no date; the posting page did
    assert.equal(out.jobs[1].description, ''); // off-role: not opened
    assert.equal(out.jobs[2].description, ''); // off-market: not opened
    assert.equal(out.capped, false);
    assert.deepEqual(asked.filter((u) => u.includes('/acme/')), ['https://join.com/companies/acme/1-backend-engineer']);
  });
});

test('a board that answers 404 or a shell page fails loudly instead of looking empty', async () => {
  await withFetch(() => new Response('nope', { status: 404 }), () => assert.rejects(joinSource.fetchCompany!({ name: 'Gone', token: 'gone' }), /HTTP 404/));
  await withFetch(() => ok('<html>shell</html>'), () => assert.rejects(joinSource.fetchCompany!({ name: 'Shell', token: 'shell' }), /no job data/));
});

test('a listing that dates a posting as stale is not opened', async () => {
  const stale = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const asked: string[] = [];
  await withFetch((url) => { asked.push(url); return ok(listing([item({ id: 1, idParam: '1-backend-engineer', title: 'Backend Engineer', createdAt: stale, city: madrid })], 1, 1)); }, async () => {
    await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' });
    assert.equal(asked.length, 1);
  });
});

test('a later page that fails keeps the postings already read and marks the board capped', async () => {
  await withFetch((url) => (url.endsWith('page=1') ? ok(listing([item({ id: 1, title: 'Cook', createdAt: today, city: madrid })], 1, 2)) : new Response('slow down', { status: 429 })), async () => {
    const out = (await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' })) as { jobs: unknown[]; capped: boolean };
    assert.equal(out.jobs.length, 1);
    assert.equal(out.capped, true);
  });
});

test('a posting that cannot be opened marks the board capped, so its stored row is not aged out undated', async () => {
  await withFetch((url) => (url.includes('/acme/') ? new Response('bot check', { status: 429 }) : ok(listing([item({ id: 1, idParam: '1-backend-engineer', title: 'Backend Engineer', createdAt: undefined, city: madrid })], 1, 1))), async () => {
    const out = (await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' })) as { jobs: Array<{ postedAt?: string | null }>; capped: boolean };
    assert.equal(out.jobs[0].postedAt, null);
    assert.equal(out.capped, true);
  });
});

test('the island is found by its own id attribute, not by a data- attribute that ends the same way', () => {
  assert.equal(joinIsland('<script data-id="island-page-data">{"pageData":{"jobs":{}}}</script>'), null);
});

async function postedAtOf(job: Record<string, unknown>): Promise<string | null | undefined> {
  const pages: Record<string, string> = {
    'https://join.com/companies/acme?page=1': listing([item({ id: 1, idParam: '1-backend-engineer', title: 'Backend Engineer', createdAt: undefined, city: madrid })], 1, 1),
    'https://join.com/companies/acme/1-backend-engineer': page({ job: { description: '<p>Text</p>', ...job } }),
  };
  let postedAt: string | null | undefined;
  await withFetch((url) => (pages[url] ? ok(pages[url]) : new Response('nope', { status: 404 })), async () => {
    const out = (await joinSource.fetchCompany!({ name: 'Acme', token: 'acme' })) as { jobs: Array<{ postedAt?: string | null }> };
    postedAt = out.jobs[0].postedAt;
  });
  return postedAt;
}

test('a re-posted posting is dated by its last update, not by the creation date it kept', async () => {
  assert.equal(await postedAtOf({ createdAt: '2023-08-01T10:56:31.882Z', updatedAt: today }), today);
});

test('an update date that is older, missing or unreadable never replaces the creation date', async () => {
  const created = '2026-12-01T09:00:00.000Z';
  assert.equal(await postedAtOf({ createdAt: created, updatedAt: '2026-11-01T09:00:00.000Z' }), created);
  assert.equal(await postedAtOf({ createdAt: created }), created);
  assert.equal(await postedAtOf({ createdAt: created, updatedAt: 'not a date' }), created);
  assert.equal(await postedAtOf({ updatedAt: today }), today); // no creation date at all: the update date is the best there is
});

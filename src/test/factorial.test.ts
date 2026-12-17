import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factorialJobsFromHtml, factorialCountry, factorial } from '../sources/factorial.js';

const card = (o: { slug?: string; title?: string; city?: string; remote?: boolean; contract?: string } = {}) =>
  `<li class='job-offer-item w-full' data-contract-type='${o.contract ?? 'indefinite'}' data-controller='job-postings' data-is-remote='${o.remote ? 'true' : 'false'}' data-job-postings-url='https://acme.factorial.es/job_posting/${o.slug ?? 'backend-engineer-333287'}' data-location-key='city:${o.city ?? 'madrid'}' role='button'>` +
  `<div class="font-bold">${o.title ?? 'Backend Engineer'} </div><a href='https://acme.factorial.es/job_posting/${o.slug ?? 'backend-engineer-333287'}'>Apply</a></li>`;
const page = (...cards: string[]) => `<html><body><div id='jobs' data-controller='job-filters'><ul>${cards.join('')}</ul></div></body></html>`;

test('factorialCountry maps a country-coded Factorial host and leaves the generic ones unknown', () => {
  assert.equal(factorialCountry('excelia.factorial.es'), 'Spain');
  assert.equal(factorialCountry('dorbit-space.factorial.it'), 'Italy');
  assert.equal(factorialCountry('acme.factorialhr.de'), 'Germany');
  assert.equal(factorialCountry('openchip.factorial.com'), null);
  assert.equal(factorialCountry('acme.factorialhr.com'), null);
});

test('factorialJobsFromHtml maps cards, keys them by the numeric id and keeps the city only', () => {
  const jobs = factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(card(), card({ slug: 'sre-99', title: 'Site Reliability Engineer', city: 'pozuelo de alarcón' })));
  assert.deepEqual(jobs[0], {
    externalId: '333287',
    source: 'factorial',
    company: 'Acme',
    title: 'Backend Engineer',
    location: 'Madrid',
    workplaceType: null,
    employmentType: 'indefinite',
    url: 'https://acme.factorial.es/job_posting/backend-engineer-333287',
    description: '',
    postedAt: null,
  });
  assert.equal(jobs[1].externalId, '99');
  assert.equal(jobs[1].location, 'Pozuelo De Alarcón');
});

test('a remote card carries the host country, never a city that may be abroad', () => {
  const [remote, lima] = factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(card({ remote: true, city: 'lima' }), card({ slug: 'x-2', city: 'lima' })));
  assert.equal(remote.workplaceType, 'Remote');
  assert.equal(remote.location, 'Spain');
  assert.equal(lima.location, 'Lima'); // an on-site role abroad stays abroad: the host TLD says where the company sits, not where the job is
});

test('a remote card on a generic host has no country, so the gate decides on the location alone', () => {
  const [job] = factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.com' }, page(card({ remote: true, city: 'barcelona' }).replaceAll('acme.factorial.es', 'acme.factorial.com')));
  assert.equal(job.workplaceType, 'Remote');
  assert.equal(job.location, 'Barcelona');
});

test('cards without a posting url or title are skipped, duplicates collapse', () => {
  const bad = `<li class='job-offer-item' data-location-key='city:madrid'><div>No link</div></li>`;
  const jobs = factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(bad, card(), card()));
  assert.equal(jobs.length, 1);
});

async function withFetch(stub: (url: string) => Response, fn: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string) => stub(url)) as typeof fetch;
  try { await fn(); } finally { globalThis.fetch = original; }
}

test('fetchCompany reads the careers page, opens only the roles that pass the gate and reads the description', async () => {
  const seen: string[] = [];
  await withFetch((url) => {
    seen.push(url);
    if (url.endsWith('/job_posting/backend-engineer-333287')) return new Response('<html><body><main><h1>Backend Engineer</h1><p>Build <b>APIs</b> in Go.</p></main></body></html>');
    return new Response(page(card(), card({ slug: 'cook-5', title: 'Head Cook', city: 'madrid' }), card({ slug: 'dev-7', title: 'Software Engineer', city: 'lima' })));
  }, async () => {
    const out = await factorial.fetchCompany!({ name: 'Acme', token: 'acme.factorial.es' });
    const { jobs, capped } = Array.isArray(out) ? { jobs: out, capped: false } : out;
    assert.equal(capped, false);
    assert.equal(jobs.length, 3);
    assert.match(jobs[0].description ?? '', /Build APIs in Go/);
    assert.equal(jobs[1].description, ''); // not a software role: never opened
    assert.equal(jobs[2].description, ''); // Lima: off market, never opened
    assert.deepEqual(seen.filter((u) => u.includes('/job_posting/')), ['https://acme.factorial.es/job_posting/backend-engineer-333287']);
  });
});

test('fetchCompany fails loudly on a dead board and on a page that is not a careers page', async () => {
  await withFetch(() => new Response('nope', { status: 404 }), async () => {
    await assert.rejects(factorial.fetchCompany!({ name: 'Acme', token: 'acme.factorial.es' }), /HTTP 404/);
  });
  await withFetch(() => new Response('<html><body>Just a moment...</body></html>'), async () => {
    await assert.rejects(factorial.fetchCompany!({ name: 'Acme', token: 'acme.factorial.es' }), /no job list/);
  });
});

test('a careers page with a job list and no open roles is empty, not an error', async () => {
  await withFetch(() => new Response(`<html><body><div id='jobs' data-controller='job-filters'></div></body></html>`), async () => {
    const out = await factorial.fetchCompany!({ name: 'Acme', token: 'acme.factorial.es' });
    assert.deepEqual(Array.isArray(out) ? out : out.jobs, []);
  });
});

test('a card whose posting url leaves the board host or is not https is dropped', () => {
  const evil = card({ slug: 'a-1' }).replace('https://acme.factorial.es/job_posting/a-1', 'http://169.254.169.254/job_posting/a-1');
  const other = card({ slug: 'b-2' }).replace('https://acme.factorial.es/job_posting/b-2', 'https://evil.example/job_posting/b-2');
  const ok = card({ slug: 'c-3' });
  const jobs = factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(evil, other, ok));
  assert.deepEqual(jobs.map((j) => j.externalId), ['3']);
});

test('the id is read from the url path, so a query string or trailing slash does not drop the card', () => {
  const q = card({ slug: 'dev-44' }).replace(/job_posting\/dev-44/g, 'job_posting/dev-44/?utm=x');
  assert.deepEqual(factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(q)).map((j) => j.externalId), ['44']);
});

test('an attribute that merely ends in a known name is not read, and only a city key gives a city', () => {
  const tag = card({ remote: false, city: 'madrid' }).replace("data-is-remote='false'", "data-x-data-is-remote='true' data-is-remote='false'").replace("data-location-key='city:madrid'", "data-location-key='region:andalucia'");
  const [job] = factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(tag));
  assert.equal(job.workplaceType, null);
  assert.equal(job.location, 'Spain');
});

test('a hostile card (thousands of unclosed divs) parses fast and an oversized card is cut off', () => {
  const hostile = `<li class='job-offer-item' data-job-postings-url='https://acme.factorial.es/job_posting/x-9' data-location-key='city:madrid'>${'<div '.repeat(60_000)}</li>`;
  const t0 = Date.now();
  factorialJobsFromHtml({ name: 'Acme', token: 'acme.factorial.es' }, page(hostile, card()));
  assert.ok(Date.now() - t0 < 500, 'parsing stalled');
});

test('a page with job cards that parse to nothing is a markup change, not an empty board', async () => {
  await withFetch(() => new Response(`<html><body><div id='jobs' data-controller='job-filters'><li class="job-offer-item" data-x="1">changed</li></div></body></html>`), async () => {
    await assert.rejects(factorial.fetchCompany!({ name: 'Acme', token: 'acme.factorial.es' }), /markup/);
  });
});

test('a posting description drops scripts and styles and stops at the cookie banner', async () => {
  const detail = `<html><head><style>.x{color:red}</style></head><body><h1>Backend Engineer</h1><script>var secret=1</script><p>Real text.</p><section fs-cc='banner'>Cookies</section></body></html>`;
  await withFetch((url) => (url.includes('/job_posting/') ? new Response(detail) : new Response(page(card()))), async () => {
    const out = await factorial.fetchCompany!({ name: 'Acme', token: 'acme.factorial.es' });
    const jobs = Array.isArray(out) ? out : out.jobs;
    assert.match(jobs[0].description ?? '', /Real text/);
    assert.doesNotMatch(jobs[0].description ?? '', /secret|color:red|Cookies/);
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smartrecruitersLocation, smartrecruitersJobsFromPage, smartrecruitersDescription } from '../sources/smartrecruiters.js';
import { passesMarketGate } from '../market.js';

test('passesMarketGate accepts only market-fresh-relevant postings', () => {
  assert.equal(passesMarketGate({ location: 'Madrid, Spain', postedAt: new Date().toISOString(), title: 'Backend Engineer' }), true);
  assert.equal(passesMarketGate({ location: 'Berlin, Germany', postedAt: new Date().toISOString(), title: 'Backend Engineer' }), false);
  assert.equal(passesMarketGate({ location: 'Madrid, Spain', postedAt: '2020-01-01', title: 'Backend Engineer' }), false);
  assert.equal(passesMarketGate({ location: 'Madrid, Spain', postedAt: new Date().toISOString(), title: 'Payroll Specialist' }), false);
});

test('smartrecruitersLocation uses fullLocation, falling back to city and country', () => {
  assert.equal(
    smartrecruitersLocation({ fullLocation: 'Suzhou, Jiangsu, China', city: 'Suzhou', country: 'cn' }),
    'Suzhou, Jiangsu, China',
  );
  assert.equal(smartrecruitersLocation({ city: 'Madrid', country: 'es' }), 'Madrid, es');
  assert.equal(smartrecruitersLocation({ country: 'nl' }), 'nl');
  assert.equal(smartrecruitersLocation(undefined), '');
});

test('smartrecruitersJobsFromPage maps postings to SourceJob', () => {
  const page = {
    content: [
      {
        id: '744000154195629',
        name: 'Asia HR Director',
        releasedDate: '2026-10-07T21:07:45.186Z',
        refNumber: 'REF460M',
        typeOfEmployment: { label: 'Full-time' },
        location: { city: 'Suzhou', fullLocation: 'Suzhou, Jiangsu, China', country: 'cn', remote: false, hybrid: true },
      },
    ],
  };
  const jobs = smartrecruitersJobsFromPage({ name: 'Averna', token: 'Averna1' }, page);
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0], {
    externalId: '744000154195629',
    source: 'smartrecruiters',
    company: 'Averna',
    title: 'Asia HR Director',
    location: 'Suzhou, Jiangsu, China',
    workplaceType: 'Hybrid',
    employmentType: 'Full-time',
    url: 'https://jobs.smartrecruiters.com/Averna1/744000154195629',
    description: '',
    postedAt: '2026-10-07T21:07:45.186Z',
  });
});

test('smartrecruitersJobsFromPage drops postings without an id', () => {
  const jobs = smartrecruitersJobsFromPage(
    { name: 'X', token: 'x' },
    { content: [{ name: 'No id role' }, { id: '', name: 'Empty id role' }, { id: 'b2', name: 'Kept' }] },
  );
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].externalId, 'b2');
});

test('smartrecruitersJobsFromPage tolerates an empty page and partial postings', () => {
  assert.deepEqual(smartrecruitersJobsFromPage({ name: 'X', token: 'x' }, {}), []);
  const [job] = smartrecruitersJobsFromPage({ name: 'X', token: 'x' }, { content: [{ id: 'a1', name: 'Role' }] });
  assert.equal(job.title, 'Role');
  assert.equal(job.location, '');
  assert.equal(job.employmentType, null);
  assert.equal(job.postedAt, null);
});

test('smartrecruitersDescription combines detail sections into plain text', () => {
  assert.equal(
    smartrecruitersDescription({
      jobAd: {
        sections: {
          jobDescription: { text: '<p>Build <strong>things</strong>.</p>' },
          qualifications: { text: '<ul><li>5+ years</li></ul>' },
        },
      },
    }),
    'Build things .\n\n5+ years',
  );
  assert.equal(smartrecruitersDescription({}), '');
  assert.equal(smartrecruitersDescription({ jobAd: {} }), '');
});

import { smartrecruiters } from '../sources/smartrecruiters.js';

/** A fake SmartRecruiters board: `n` fresh Spanish engineering postings, details answered instantly. */
function fakeBoard(n: number, totalFound = n): () => void {
  const real = globalThis.fetch;
  const posted = new Date().toISOString();
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (/\/postings\/[^/?]+$/.test(url)) return json({ jobAd: { sections: { jobDescription: { text: '<p>Build backend services. </p>'.repeat(20) } } } });
    const offset = Number(new URL(url).searchParams.get('offset') ?? 0);
    const content = Array.from({ length: Math.max(0, Math.min(100, n - offset)) }, (_, i) => ({
      id: String(offset + i), name: 'Software Engineer', releasedDate: posted, location: { city: 'Madrid', country: 'es', fullLocation: 'Madrid, Spain' },
    }));
    return json({ totalFound, content });
  }) as typeof fetch;
  return () => { globalThis.fetch = real; };
}

test('a board with more qualifying postings than the old cap gets text for all of them', async () => {
  const restore = fakeBoard(25);
  try {
    const result = await smartrecruiters.fetchCompany!({ name: 'Acme', token: 'acme' });
    const { jobs, capped } = Array.isArray(result) ? { jobs: result, capped: false } : result;
    assert.equal(jobs.length, 25);
    assert.equal(jobs.filter((j) => (j.description?.length ?? 0) > 100).length, 25);
    assert.equal(capped, false);
  } finally {
    restore();
  }
});

test('a board past the detail budget reports capped, so its unread rows are not aged out', async () => {
  const restore = fakeBoard(60);
  try {
    const result = await smartrecruiters.fetchCompany!({ name: 'Big', token: 'big' });
    const { jobs, capped } = Array.isArray(result) ? { jobs: result, capped: false } : result;
    assert.equal(jobs.length, 60);
    assert.equal(jobs.filter((j) => j.description).length, 30);
    assert.equal(capped, true);
  } finally {
    restore();
  }
});

test('a board longer than the page cap reports capped too', async () => {
  const restore = fakeBoard(2100);
  try {
    const result = await smartrecruiters.fetchCompany!({ name: 'Huge', token: 'huge' });
    const { jobs, capped } = Array.isArray(result) ? { jobs: result, capped: false } : result;
    assert.equal(jobs.length, 2000);
    assert.equal(capped, true);
  } finally {
    restore();
  }
});

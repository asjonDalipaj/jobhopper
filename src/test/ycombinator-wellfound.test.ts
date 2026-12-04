import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ycJob, ycPayload, ycPostedAt } from '../sources/ycombinator.js';
import { wellfoundJob, wellfoundJsonLd, wellfoundLinks, wellfoundLocation, wellfoundSlugTitle } from '../sources/wellfound.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const daysAgo = (iso: string | null) => (iso ? Math.round((NOW - Date.parse(iso)) / 86_400_000) : null);

// --- Y Combinator ---------------------------------------------------------

test('ycPostedAt reads the relative dates YC actually writes', () => {
  assert.equal(daysAgo(ycPostedAt('22 days', NOW)), 22);
  assert.equal(daysAgo(ycPostedAt('1 day', NOW)), 1);
  // "over 1 year" and "almost 4 years" are estimates; the floor only needs the ballpark.
  assert.equal(daysAgo(ycPostedAt('over 1 year', NOW)), 365);
  assert.equal(daysAgo(ycPostedAt('almost 4 years', NOW)), 1460);
  assert.equal(daysAgo(ycPostedAt('8 months', NOW)), 240);
  assert.equal(daysAgo(ycPostedAt('a month', NOW)), 30);
  assert.equal(daysAgo(ycPostedAt('2 weeks', NOW)), 14);
  // Unparseable input is "no date", never "now".
  assert.equal(ycPostedAt('', NOW), null);
  assert.equal(ycPostedAt(null, NOW), null);
  assert.equal(ycPostedAt('sometime', NOW), null);
});

test('ycPayload reads the Inertia data-page attribute', () => {
  const payload = { component: 'WaasLandingPage', props: { jobPostings: [{ id: 1, title: 'Engineer' }] } };
  const html = `<div id="app" data-page="${JSON.stringify(payload).replace(/"/g, '&quot;')}"></div>`;
  assert.deepEqual(ycPayload(html)?.jobPostings, [{ id: 1, title: 'Engineer' }]);
  assert.equal(ycPayload('<html>nothing</html>'), null);
  assert.equal(ycPayload('<div data-page="not json"></div>'), null);
});

test('ycJob maps a posting to a SourceJob with an absolute url and a date', () => {
  const job = ycJob(
    {
      id: 94746,
      title: 'Applied AI Engineer',
      url: '/companies/infer/jobs/1DhbYdF-applied-ai-engineer',
      location: 'San Francisco, CA, US / Remote (US)',
      companyName: 'Infer',
      companyOneLiner: 'AI infra',
      salaryRange: '$150K - $200K',
      createdAt: '22 days',
      type: 'Full-time',
    },
    NOW,
  );
  assert.equal(job.externalId, 'yc-94746');
  assert.equal(job.source, 'ycombinator');
  assert.equal(job.company, 'Infer');
  assert.equal(job.url, 'https://www.ycombinator.com/companies/infer/jobs/1DhbYdF-applied-ai-engineer');
  assert.equal(daysAgo(job.postedAt ?? null), 22);
  assert.match(job.description ?? '', /AI infra/);
  assert.equal(job.employmentType, 'Full-time');
});

// --- Wellfound ------------------------------------------------------------

const LISTING_HTML = `
  <a href="/jobs/5157073-senior-qa-engineer-ai-automation">Senior QA Engineer</a>
  <a href="/jobs/5155904-customer-experience-5th-hire-build-with-ai">CX</a>
  <a href="/jobs/5157073-senior-qa-engineer-ai-automation">Senior QA Engineer (dupe)</a>
`;

test('wellfoundLinks dedupes the cards and keeps their order', () => {
  assert.deepEqual(wellfoundLinks(LISTING_HTML), [
    '/jobs/5157073-senior-qa-engineer-ai-automation',
    '/jobs/5155904-customer-experience-5th-hire-build-with-ai',
  ]);
});

test('wellfoundSlugTitle recovers a title the role gate can read', () => {
  assert.equal(wellfoundSlugTitle('/jobs/5157073-senior-qa-engineer-ai-automation'), 'senior qa engineer ai automation');
  assert.equal(wellfoundSlugTitle('/jobs/2638850-senior-software-engineer-full-stack'), 'senior software engineer full stack');
});

const DETAIL_HTML = `
  <script type="application/ld+json">${JSON.stringify({
    '@type': 'JobPosting',
    title: 'Senior Software Engineer',
    identifier: { value: '2638850' },
    employmentType: 'FULL_TIME',
    hiringOrganization: { name: 'Acme' },
    description: '<p>Build things</p>',
    baseSalary: { currency: 'USD', value: { minValue: 150000, maxValue: 180000, unitText: 'YEAR' } },
    datePosted: '2026-11-28T10:00:00Z',
    jobLocationType: 'TELECOMMUTE',
    jobLocation: [
      {
        '@type': 'Place',
        address: { addressLocality: 'New York', addressRegion: 'New York', addressCountry: 'United States' },
      },
    ],
  })}</script>
`;

test('wellfoundJsonLd ignores malformed blocks and finds the JobPosting', () => {
  const html = `<script type="application/ld+json">{oops</script>${DETAIL_HTML}`;
  assert.equal(wellfoundJsonLd(html)?.title, 'Senior Software Engineer');
  assert.equal(wellfoundJsonLd('<html>nothing</html>'), null);
});

test('wellfoundJob maps JSON-LD to a SourceJob', () => {
  const job = wellfoundJob(DETAIL_HTML, '/jobs/2638850-senior-software-engineer-full-stack');
  assert.ok(job);
  assert.equal(job.externalId, 'wf-2638850');
  assert.equal(job.source, 'wellfound');
  assert.equal(job.company, 'Acme');
  assert.equal(job.location, 'New York, New York, United States');
  assert.equal(job.workplaceType, 'Remote');
  assert.equal(job.postedAt, '2026-11-28T10:00:00Z');
  assert.match(job.description ?? '', /^Salary: USD 150,000-180,000 Yearly/);
  assert.match(job.description ?? '', /Build things/);
});

test('wellfoundLocation falls back to the applicant requirement, then to nothing', () => {
  assert.equal(wellfoundLocation({ jobLocation: [{ address: { addressLocality: 'Berlin', addressCountry: 'Germany' } }] }), 'Berlin, Germany');
  assert.equal(wellfoundLocation({ applicantLocationRequirements: { name: 'Europe' } }), 'Europe');
  assert.equal(wellfoundLocation({ jobLocationType: 'TELECOMMUTE' }), 'Remote');
  assert.equal(wellfoundLocation({}), '');
});

test('ycPostedAt reads sub-day wording, which is what a 2-day window exists for', () => {
  assert.equal(daysAgo(ycPostedAt('today', NOW)), 0);
  assert.equal(daysAgo(ycPostedAt('yesterday', NOW)), 1);
  assert.equal(daysAgo(ycPostedAt('5 hours', NOW)), 0);
  assert.equal(daysAgo(ycPostedAt('2 hours ago', NOW)), 0);
});

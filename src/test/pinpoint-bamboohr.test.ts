import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinpointJobsFromBody } from '../sources/pinpoint.js';
import { bamboohrJob, bamboohrJobs } from '../sources/bamboohr.js';
import { parseAtsUrl } from '../sources/tracker.js';
import { UNDATED_SOURCES } from '../market.js';

const company = { name: 'Acme', token: 'acme' };

test('pinpoint: maps a posting with its sections joined into one description and a stated salary', () => {
  const [job] = pinpointJobsFromBody(company, {
    data: [{
      id: '610522', title: 'Backend Engineer', url: 'https://acme.pinpointhq.com/en/postings/abc',
      description: '<div>About the role</div>', key_responsibilities: '<ul><li>Build APIs</li></ul>', skills_knowledge_expertise: '<ul><li>Rust</li></ul>', benefits: '<p>Equity</p>',
      employment_type_text: 'Full time', workplace_type: 'hybrid',
      compensation_visible: true, compensation_minimum: 60000, compensation_maximum: 80000, compensation_currency: 'EUR', compensation_frequency: 'yearly',
      location: { city: 'Milan', province: 'Italy', name: 'HQ' },
    }],
  });
  assert.equal(job.source, 'pinpoint');
  assert.equal(job.externalId, '610522');
  assert.equal(job.location, 'Milan, Italy');
  assert.equal(job.workplaceType, 'Hybrid');
  assert.equal(job.employmentType, 'Full-time');
  assert.equal(job.url, 'https://acme.pinpointhq.com/en/postings/abc');
  assert.match(job.description ?? '', /About the role[\s\S]*Build APIs[\s\S]*Rust[\s\S]*Equity/);
  assert.match(job.description ?? '', /60[,.]?000/);
  assert.equal(job.postedAt, null, 'the feed carries no posting date');
});

test('pinpoint: hides pay that the employer marked hidden, and skips rows with no id or title', () => {
  const jobs = pinpointJobsFromBody(company, {
    data: [
      { id: '1', title: 'A', compensation_visible: false, compensation_minimum: 1, compensation_maximum: 2, compensation_currency: 'EUR' },
      { id: '', title: 'B' },
      { id: '3' },
    ],
  });
  assert.equal(jobs.length, 1);
  assert.doesNotMatch(jobs[0].description ?? '', /Salary/);
  assert.deepEqual(pinpointJobsFromBody(company, {}), []);
});

test('pinpoint feeds have no dates, so they are an undated source', () => {
  assert.ok(UNDATED_SOURCES.has('pinpoint'));
});

test('bamboohr: joins the list row and the detail into one posting with its date and country', () => {
  const job = bamboohrJob(company,
    { id: '381', jobOpeningName: 'Account Executive', employmentStatusLabel: 'Full-Time', locationType: '2', location: { city: 'New York', state: 'New York' } },
    { jobOpening: { jobOpeningShareUrl: 'https://acme.bamboohr.com/careers/381', description: '<p>Sell things</p>', datePosted: '2026-12-01', location: { city: 'New York', state: 'New York', addressCountry: 'United States' } } },
  );
  assert.ok(job);
  assert.equal(job.source, 'bamboohr');
  assert.equal(job.externalId, '381');
  assert.equal(job.location, 'New York, United States');
  assert.equal(job.workplaceType, 'Hybrid');
  assert.equal(job.employmentType, 'Full-time');
  assert.equal(job.postedAt, '2026-12-01');
  assert.equal(job.url, 'https://acme.bamboohr.com/careers/381');
  assert.equal(job.description, 'Sell things');
});

test('bamboohr: a remote posting with no address says Remote; a missing detail leaves a stub', () => {
  const remote = bamboohrJob(company, { id: '9', jobOpeningName: 'Engineer', locationType: '1', location: { city: null, state: null } }, null);
  assert.ok(remote);
  assert.equal(remote.location, 'Remote');
  assert.equal(remote.workplaceType, 'Remote');
  assert.equal(remote.description, '');
  assert.equal(remote.url, 'https://acme.bamboohr.com/careers/9');
  assert.equal(bamboohrJob(company, { id: '', jobOpeningName: 'X' }, null), null);
});

test('bamboohr: a state repeated as the country, or a dash, is not repeated in the location', () => {
  const job = bamboohrJob(company, { id: '1', jobOpeningName: 'Engineer', location: { city: 'Warsaw', state: 'Poland' } }, { jobOpening: { location: { city: 'Warsaw', state: 'Poland', addressCountry: 'Poland' } } });
  assert.equal(job?.location, 'Warsaw, Poland');
  const dash = bamboohrJob(company, { id: '2', jobOpeningName: 'Engineer' }, { jobOpening: { location: { city: 'Athens/Remote', state: '-', addressCountry: 'Greece' } } });
  assert.equal(dash?.location, 'Athens/Remote, Greece');
});

test('bamboohr: only relevant roles are read in detail, and a posting whose detail fails is left out, not stored as a dateless stub', async () => {
  const rows = [
    { id: '1', jobOpeningName: 'Backend Engineer', locationType: '1' },
    { id: '2', jobOpeningName: 'Mechanical Engineer', locationType: '1' },
    { id: '3', jobOpeningName: 'Frontend Engineer', locationType: '1' },
  ];
  const read: string[] = [];
  const detail = async (id: string) => { read.push(id); return id === '3' ? null : { jobOpening: { description: 'text', datePosted: '2026-12-01' } }; };
  const { jobs, capped } = await bamboohrJobs(company, rows, detail);
  assert.deepEqual(read, ['1', '3'], 'the off-role title costs no request');
  assert.deepEqual(jobs.map((j) => j.externalId), ['1']);
  assert.equal(capped, true, 'an unread posting means the board was not fully seen');
  const clean = await bamboohrJobs(company, rows.slice(0, 2), async () => ({ jobOpening: { datePosted: '2026-12-01' } }));
  assert.equal(clean.capped, false, 'skipping an off-role title is not a shortfall');
});

test('bamboohr: stops reading details at the cap and says so', async () => {
  const rows = Array.from({ length: 45 }, (_, i) => ({ id: String(i), jobOpeningName: 'Backend Engineer', locationType: '1' }));
  const { jobs, capped } = await bamboohrJobs(company, rows, async () => ({ jobOpening: { datePosted: '2026-12-01' } }));
  assert.equal(jobs.length, 40);
  assert.equal(capped, true);
});

test('the board hosts are recognised from a pasted link', () => {
  assert.deepEqual(parseAtsUrl('https://beqom.bamboohr.com/careers/381'), { ats: 'bamboohr', token: 'beqom' });
  assert.deepEqual(parseAtsUrl('https://surrealdb.pinpointhq.com/en/postings/x'), { ats: 'pinpoint', token: 'surrealdb' });
  assert.equal(parseAtsUrl('https://www.bamboohr.com/'), null, 'the vendor site is not a board');
  assert.equal(parseAtsUrl('https://resources.pinpointhq.com/blog'), null);
});

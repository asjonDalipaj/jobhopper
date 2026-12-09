import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapAshbyJob } from '../sources/ashby.js';

// Trimmed from a real api.ashbyhq.com/posting-api/job-board/ashby?includeCompensation=true row.
const real = {
  id: '7458d4e9',
  title: 'Engineering Manager - EU',
  employmentType: 'FullTime',
  location: 'Remote - European Union',
  secondaryLocations: [{ location: 'Spain', address: {} }, { location: 'Italy', address: {} }],
  publishedAt: '2024-03-04T14:29:08.532+00:00',
  workplaceType: 'Remote',
  jobUrl: 'https://jobs.ashbyhq.com/Ashby/7458d4e9',
  descriptionHtml: '<p>Hi <b>there</b></p><ul><li>Build things</li></ul>',
  descriptionPlain: 'Hi there\n\nBuild things',
  compensation: {
    compensationTierSummary: '€150K – €250K • Offers Equity',
    compensationTiers: [
      {
        components: [
          { compensationType: 'EquityPercentage', interval: 'NONE', currencyCode: null, minValue: null, maxValue: null },
          { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'EUR', minValue: 150000, maxValue: 250000 },
        ],
      },
    ],
  },
};

test('mapAshbyJob reads descriptionPlain, employmentType string, workplaceType', () => {
  const job = mapAshbyJob('Ashby', 'ashby', real);
  assert.ok(job.description?.includes('Build things'));
  assert.equal(job.employmentType, 'FullTime');
  assert.equal(job.workplaceType, 'Remote');
  assert.equal(job.location, 'Remote - European Union; Spain; Italy');
});

test('mapAshbyJob puts the salary range in the description', () => {
  const job = mapAshbyJob('Ashby', 'ashby', real);
  assert.match(job.description ?? '', /^Salary: EUR 150,000-250,000 Yearly/);
});

test('mapAshbyJob falls back to stripped HTML when descriptionPlain is absent', () => {
  const { descriptionPlain: _omit, ...noPlain } = real;
  const job = mapAshbyJob('Ashby', 'ashby', noPlain);
  assert.ok(job.description?.includes('Build things'));
  assert.ok(!job.description?.includes('<'));
});

test('mapAshbyJob without compensation adds no salary line', () => {
  const { compensation: _c, ...noPay } = real;
  assert.ok(!mapAshbyJob('Ashby', 'ashby', noPay).description?.startsWith('Salary:'));
});

test('mapAshbyJob falls back to the location guess when workplaceType is absent', () => {
  const { workplaceType: _w, ...noType } = real;
  assert.equal(mapAshbyJob('Ashby', 'ashby', noType).workplaceType, 'Remote');
  assert.equal(mapAshbyJob('Ashby', 'ashby', { ...noType, location: 'Milan, Italy' }).workplaceType, null);
  assert.equal(mapAshbyJob('Ashby', 'ashby', { ...real, workplaceType: 'OnSite' }).workplaceType, 'On-site');
});

const pay = (min: number, max: number, currencyCode = 'EUR', interval = '1 YEAR') => ({
  compensationType: 'Salary', interval, currencyCode, minValue: min, maxValue: max,
});
const withTiers = (...tiers: ReturnType<typeof pay>[][]) => ({
  ...real,
  compensation: { compensationTiers: tiers.map((components) => ({ components })) },
});

test('salary spans the lowest min to the highest max across pay tiers', () => {
  const job = mapAshbyJob('Ashby', 'ashby', withTiers([pay(120000, 160000)], [pay(90000, 130000)]));
  assert.match(job.description ?? '', /^Salary: EUR 90,000-160,000 Yearly/);
});

test('salary is omitted when tiers mix currencies, or interval/currency is missing', () => {
  const none = (j: ReturnType<typeof withTiers>) => assert.ok(!mapAshbyJob('Ashby', 'ashby', j).description?.startsWith('Salary:'));
  none(withTiers([pay(1, 2, 'EUR')], [pay(1, 2, 'USD')]));
  none(withTiers([pay(1, 2, 'EUR', 'NONE')]));
  none(withTiers([pay(1, 2, null as unknown as string)]));
});

test('mapAshbyJob guesses employment type from the text when the field is missing', () => {
  const { employmentType: _e, ...noEmp } = real;
  assert.equal(mapAshbyJob('Ashby', 'ashby', { ...noEmp, descriptionPlain: 'This is a full-time role' }).employmentType, 'Full-time');
});

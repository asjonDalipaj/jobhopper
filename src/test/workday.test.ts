import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkdayToken, workdayJob, workdayLane, workdayPostedAt } from '../sources/workday.js';
import { targetCountryOf } from '../market.js';

const company = { name: 'Matthey', token: 'matthey|wd3|Ext_Career_Site' };

test('parseWorkdayToken accepts tenant|shard|site and rejects malformed tokens', () => {
  assert.deepEqual(parseWorkdayToken(company.token), { tenant: 'matthey', shard: 'wd3', site: 'Ext_Career_Site' });
  assert.throws(() => parseWorkdayToken('matthey'), /tenant\|shard\|site/);
  assert.throws(() => parseWorkdayToken('a||b'), /tenant\|shard\|site/);
});

test('workdayPostedAt prefers startDate and parses relative text', () => {
  assert.equal(workdayPostedAt({ startDate: '2026-10-29' }), '2026-10-29');
  assert.ok(workdayPostedAt({ postedOn: 'Posted Today' })!.startsWith(new Date().toISOString().slice(0, 10)));
  const three = workdayPostedAt({ postedOn: 'Posted 3 Days Ago' })!;
  assert.ok(new Date(three).getTime() < Date.now() - 2 * 86_400_000);
  assert.equal(workdayPostedAt({ postedOn: 'nonsense' }), null);
  assert.equal(workdayPostedAt({}), null);
});

test('workdayJob maps a list posting plus detail into a normalized job', () => {
  const job = workdayJob(
    company,
    { title: 'List title', externalPath: '/job/Milan/Senior-Engineer_R-1', locationsText: 'Milan, Italy' },
    {
      jobPostingInfo: {
        title: 'Senior Engineer',
        location: 'Milan, Italy',
        startDate: '2026-10-28',
        externalUrl: 'https://matthey.wd3.myworkdayjobs.com/Ext_Career_Site/job/Milan/Senior-Engineer_R-1',
        jobDescription: '<p>Build <b>things</b></p>',
        timeType: 'Full time',
      },
    },
  );
  assert.ok(job);
  assert.equal(job.externalId, 'matthey|Ext_Career_Site|/job/Milan/Senior-Engineer_R-1');
  assert.equal(job.source, 'workday');
  assert.equal(job.company, 'Matthey');
  assert.equal(job.title, 'Senior Engineer');
  assert.equal(job.location, 'Milan, Italy');
  assert.equal(job.postedAt, '2026-10-28');
  assert.equal(job.employmentType, 'Full time');
  assert.equal(job.description, 'Build things');
  assert.match(job.url!, /myworkdayjobs\.com/);
  assert.equal(workdayJob(company, { title: 'no path' }, {}), null);
});

test('workdayLane puts IT/ES/NL first, and only remote jobs from elsewhere', () => {
  assert.equal(workdayLane('Netherlands - Breda'), 'primary');
  assert.equal(workdayLane('Milan, Italy'), 'primary');
  assert.equal(workdayLane('Spain'), 'primary');
  // Country hidden by the list: the detail is the only way to find out.
  assert.equal(workdayLane('25 Locations'), 'vague');
  assert.equal(workdayLane('2 Locations'), 'vague');
  // Elsewhere in the EU, but remote: worth a detail.
  assert.equal(workdayLane('Remote - Germany'), 'eu');
  assert.equal(workdayLane('Remote, Poland'), 'eu');
  assert.equal(workdayLane('Work from home - Portugal'), 'eu');
  // Elsewhere and on-site: not something the candidate could take, so no detail.
  assert.equal(workdayLane('Berlin, Germany'), null);
  assert.equal(workdayLane('Croatia - Slavonski Brod'), null);
  // Remote outside the EU is not eligible either.
  assert.equal(workdayLane('Remote - United States'), null);
  assert.equal(workdayLane(''), null);
  assert.equal(workdayLane(null), null);
});

test('every primary posting resolves to a country, so none is silently dropped', () => {
  // The adapter buckets details by country; a posting classified primary but
  // attributed to no country used to fall between the searches and vanish.
  for (const location of ['Netherlands - Breda', 'Amsterdam, NL', 'Milan, IT', 'Madrid, ES', 'Italy']) {
    assert.equal(workdayLane(location), 'primary', location);
    assert.ok(targetCountryOf(location), `no market country for "${location}"`);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkdayToken, planDetails, workdayJob, workdayLane, workdayPostedAt } from '../sources/workday.js';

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
  // Remote and based elsewhere: worth a detail (EU, or US where the judge decides).
  assert.equal(workdayLane('Remote - Germany'), 'remote');
  assert.equal(workdayLane('Remote, Poland'), 'remote');
  assert.equal(workdayLane('Work from home - Portugal'), 'remote');
  // Elsewhere and on-site: not something the candidate could take, so no detail.
  assert.equal(workdayLane('Berlin, Germany'), null);
  assert.equal(workdayLane('Croatia - Slavonski Brod'), null);
  // Remote outside the EU/US is not eligible.
  assert.equal(workdayLane('Remote - United States'), 'remote'); // US remote is in scope now
  assert.equal(workdayLane(''), null);
  assert.equal(workdayLane(null), null);
});

test('planDetails budgets the three markets round-robin, ISO-coded rows included', () => {
  const listing = (prefix: string, count: number, locationsText: string) =>
    Array.from({ length: count }, (_, i) => ({ externalPath: `/${prefix}/${i}`, locationsText }));
  // 25 in-market postings across three markets, plus one remote EU role.
  const listed = [
    ...listing('nl', 12, 'Amsterdam, NL'),
    ...listing('it', 8, 'Milan, IT'),
    ...listing('es', 5, 'Madrid, ES'),
    { externalPath: '/eu/0', locationsText: 'Remote - Germany' },
  ];
  const { planned, deferred } = planDetails(listed);

  // 20 primary details + 1 EU remote; every market is represented, so one
  // country's postings cannot starve the others.
  assert.equal(planned.length, 21);
  assert.ok(deferred > 0, 'a board over budget must report itself capped');
  for (const location of ['Amsterdam, NL', 'Milan, IT', 'Madrid, ES']) {
    assert.ok(planned.some((p) => p.locationsText === location), location);
  }
  // The remote EU row is last, never inside the primary budget.
  assert.equal(planned.at(-1)?.locationsText, 'Remote - Germany');
});

test('planDetails fetches each posting once and drops none silently', () => {
  const listed = [
    { externalPath: '/a', locationsText: 'Milan, IT' },
    { externalPath: '/a', locationsText: 'Milan, IT' },
    { externalPath: '/b', locationsText: 'Berlin, Germany' },
  ];
  const { planned, deferred } = planDetails(listed);
  assert.deepEqual(planned.map((p) => p.externalPath), ['/a']);
  assert.equal(deferred, 0);
});

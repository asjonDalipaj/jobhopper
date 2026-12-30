import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkdayToken, planDetails, setWorkdayGap, workday, workdayJob, workdayLane, workdayPostedAt } from '../sources/workday.js';
import { setThrottleBudget } from '../sources/html.js';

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

test('workdayLane reads a remote marker in the title when the location is elsewhere in the EU', () => {
  assert.equal(workdayLane('Berlin, Germany', 'Senior Engineer (100% Remote)'), 'remote');
  assert.equal(workdayLane('Berlin, Germany', 'Backend Engineer - Remote'), 'remote');
  assert.equal(workdayLane('Berlin, Germany', 'Remote Sensing Engineer'), null, 'a product name is not an arrangement');
  assert.equal(workdayLane('Berlin, Germany', 'Backend Engineer (Hybrid/Remote)'), null);
  assert.equal(workdayLane('Berlin, Germany', 'Backend Engineer'), null);
  assert.equal(workdayLane('Bangalore, India', 'Backend Engineer (Remote)'), null, 'the title never supplies the geography');
  assert.equal(workdayLane('2 Locations', 'Engineer (Remote)'), 'vague', 'the vague lane still wins');
  assert.equal(workdayLane('Milan, Italy', 'Engineer (Remote)'), 'primary');
});

test('planDetails sends a title-only remote posting in an EU city to the remote lane', () => {
  const { planned } = planDetails([
    { title: 'Platform Engineer (100% Remote)', externalPath: '/job/a', locationsText: 'Berlin, Germany' },
    { title: 'Platform Engineer', externalPath: '/job/b', locationsText: 'Berlin, Germany' },
  ]);
  assert.deepEqual(planned.map((p) => p.externalPath), ['/job/a']);
});

test('planDetails keeps rows whose location says remote ahead of title-only ones inside the remote budget', () => {
  const titleOnly = Array.from({ length: 16 }, (_, i) => ({ title: 'Engineer (100% Remote)', externalPath: `/job/t${i}`, locationsText: 'Berlin, Germany' }));
  const located = [0, 1].map((i) => ({ title: 'Software Engineer', externalPath: `/job/l${i}`, locationsText: 'Remote - Germany' }));
  const { planned } = planDetails([...titleOnly, ...located]);
  const paths = planned.map((p) => p.externalPath);
  assert.ok(paths.includes('/job/l0') && paths.includes('/job/l1'), 'the location-remote rows survive the cap');
  assert.equal(planned.length, 15);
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

/** Run `fn` with fetch replaced by `stub`, restoring it afterwards. */
async function withFetch<T>(stub: typeof fetch, fn: () => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

test('a first page that stays 429 says so, with the host\'s Retry-After', async () => {
  setThrottleBudget(0); // no waiting: the 429 comes straight back
  const stub = (async () => new Response('slow down', { status: 429, headers: { 'Retry-After': '120' } })) as typeof fetch;
  try {
    await withFetch(stub, async () => {
      await assert.rejects(() => workday.fetchCompany!(company), /first page failed \(HTTP 429, retry-after 120s\)/);
    });
  } finally {
    setThrottleBudget();
  }
});

test('a Retry-After given as a date is printed as sent, not as seconds', async () => {
  setThrottleBudget(0);
  const stub = (async () => new Response('', { status: 429, headers: { 'Retry-After': 'Thu, 24 Dec 2026 10:00:00 GMT' } })) as typeof fetch;
  try {
    await withFetch(stub, async () => {
      await assert.rejects(() => workday.fetchCompany!(company), (err: Error) => /retry-after Thu, 24 Dec 2026 10:00:00 GMT\)/.test(err.message) && !/GMT s/.test(err.message));
    });
  } finally {
    setThrottleBudget();
  }
});

test('a first page that fails without a 429 reports its status too', async () => {
  const stub = (async () => new Response('nope', { status: 503 })) as typeof fetch;
  await withFetch(stub, async () => {
    await assert.rejects(() => workday.fetchCompany!(company), /first page failed \(HTTP 503\)/);
  });
});

test('Workday requests are spaced by the configured gap, list and details alike', async () => {
  const at: number[] = [];
  const stub = (async (url: string | URL | Request, init?: RequestInit) => {
    at.push(Date.now());
    if (init?.method === 'POST') {
      return Response.json({
        total: 2,
        jobPostings: [
          { title: 'Software Engineer', externalPath: '/job/Milan/Engineer_1', locationsText: 'Milan, Italy' },
          { title: 'Backend Developer', externalPath: '/job/Milan/Developer_2', locationsText: 'Milan, Italy' },
        ],
      });
    }
    return Response.json({ jobPostingInfo: { title: String(url).includes('_1') ? 'Engineer' : 'Developer', location: 'Milan, Italy', jobDescription: '<p>Build things</p>' } });
  }) as typeof fetch;
  setWorkdayGap(60);
  try {
    await withFetch(stub, () => workday.fetchCompany!(company));
  } finally {
    setWorkdayGap(0);
  }
  assert.equal(at.length, 3); // one list page, two details
  for (let i = 1; i < at.length; i += 1) assert.ok(at[i] - at[i - 1] >= 50, `gap ${i} was ${at[i] - at[i - 1]} ms`);
});

test('fetchPatient runs its gate before the first attempt and before each retry', async () => {
  const { fetchPatient } = await import('../sources/html.js');
  let calls = 0;
  let gates = 0;
  const stub = (async () => (++calls < 3 ? new Response('', { status: 429 }) : new Response('ok'))) as typeof fetch;
  await withFetch(stub, async () => {
    const res = await fetchPatient('https://example.test/', {}, 1000, async () => undefined, async () => void (gates += 1));
    assert.equal(res.status, 200);
  });
  assert.equal(calls, 3);
  assert.equal(gates, 3);
});

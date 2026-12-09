import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registrableDomain, employerDomain, domainCandidates, titleMatchesCompany, resolveLogos, logoFile, isPng, type LogoIndex } from '../export/logos.js';

test('registrableDomain keeps the site, not the subdomain', () => {
  assert.equal(registrableDomain('careers.datadoghq.com'), 'datadoghq.com');
  assert.equal(registrableDomain('jobs.example.co.uk'), 'example.co.uk');
  assert.equal(registrableDomain('vinted.com'), 'vinted.com');
});

test('employerDomain uses the job URL only when it is the employer\'s own site', () => {
  assert.equal(employerDomain('https://careers.vinted.com/jobs/1'), 'vinted.com');
  for (const ats of [
    'https://jobs.ashbyhq.com/kong/1', 'https://job-boards.greenhouse.io/gitlab/jobs/1', 'https://jobs.lever.co/x/1',
    'https://jobs.smartrecruiters.com/T/1', 'https://hp.wd5.myworkdayjobs.com/a/job/b', 'https://knowmadmood.teamtailor.com/jobs/1',
    'https://jobviewtrack.com/x', 'https://career.bertrandt.cloud.sap/job/1', 'https://europa.eu/eures/x', 'https://werkenvoornederland.nl/v/1',
    'https://wellfound.com/jobs/1', 'http://10.0.0.1/job', 'http://localhost/job', 'not a url',
  ]) assert.equal(employerDomain(ats), null, ats);
});

test('domainCandidates guesses from the name, minus legal suffixes', () => {
  assert.deepEqual(domainCandidates('GitLab Inc.'), ['gitlab.com', 'gitlab.io', 'gitlab.ai', 'gitlab.co']);
  assert.deepEqual(domainCandidates('Acme S.p.A.').slice(0, 1), ['acme.com']);
  assert.deepEqual(domainCandidates('Eleven Labs')[0], 'elevenlabs.com');
  assert.deepEqual(domainCandidates('X'), []);
});

test('titleMatchesCompany needs the company name in the site title', () => {
  assert.equal(titleMatchesCompany('GitLab | The DevSecOps platform', 'GitLab Inc.'), true);
  assert.equal(titleMatchesCompany('Delta Air Lines', 'Delta Software'), false);
  assert.equal(titleMatchesCompany('', 'GitLab'), false);
  // Short names must be a whole word, not the end of another one.
  assert.equal(titleMatchesCompany('Stanford University', 'Ford'), false);
  assert.equal(titleMatchesCompany('Ford Motor Company', 'Ford'), true);
  assert.equal(titleMatchesCompany('ElevenLabs | AI audio', 'Eleven Labs'), true);
  // Parked and error pages often repeat the name.
  assert.equal(titleMatchesCompany('affirm.ai for sale | Spaceship.com', 'Affirm'), false);
  assert.equal(titleMatchesCompany('Sierra.com: Something went wrong', 'Sierra'), false);
  assert.equal(titleMatchesCompany('Access Denied - Rocket', 'Rocket'), false);
});

const icon = (domains: string[]) => async (d: string) => (domains.includes(d) ? Buffer.from(`png:${d}`) : null);

test('resolveLogos trusts an employer URL, verifies a guess by title, and gives up cleanly', async () => {
  const index: LogoIndex = {};
  const saved: string[] = [];
  await resolveLogos(
    [
      { company: 'Vinted', url: 'https://careers.vinted.com/j/1' },
      { company: 'GitLab', url: 'https://job-boards.greenhouse.io/gitlab/jobs/1' },
      { company: 'Delta Software', url: 'https://jobs.lever.co/delta/1' },
      { company: 'Nobody Corp', url: 'https://jobs.lever.co/nobody/1' },
    ],
    index,
    {
      fetchIcon: icon(['vinted.com', 'gitlab.com', 'delta.com']),
      fetchTitle: async (d) => ({ 'gitlab.com': 'GitLab: DevSecOps', 'delta.com': 'Delta Air Lines' })[d] ?? null,
      save: async (domain) => { saved.push(domain); },
      now: new Date('2026-12-10T00:00:00Z'),
    },
  );
  assert.equal(index['Vinted']?.domain, 'vinted.com');
  assert.equal(index['GitLab']?.domain, 'gitlab.com');
  assert.equal(index['Delta Software']?.domain, null);
  assert.equal(index['Nobody Corp']?.domain, null);
  assert.deepEqual(saved.sort(), ['gitlab.com', 'vinted.com']);
});

test('resolveLogos skips known companies, and retries a failed one only after two weeks', async () => {
  let calls = 0;
  const deps = { fetchIcon: async () => { calls++; return null; }, fetchTitle: async () => null, save: async () => {} };
  const rows = [{ company: 'Known', url: 'https://careers.known.com/1' }, { company: 'Failed', url: 'https://careers.failed.com/1' }];
  const index: LogoIndex = { Known: { domain: 'known.com', checked: '2026-12-01T00:00:00Z' }, Failed: { domain: null, checked: '2026-12-01T00:00:00Z' } };
  await resolveLogos(rows, index, { ...deps, now: new Date('2026-12-05T00:00:00Z') });
  assert.equal(calls, 0);
  await resolveLogos(rows, index, { ...deps, now: new Date('2026-12-20T00:00:00Z') });
  assert.equal(calls, 1);
  assert.equal(index['Known']?.domain, 'known.com');
});

test('logoFile names the saved file, or null for a company without a verified logo', () => {
  const index: LogoIndex = { GitLab: { domain: 'gitlab.com', checked: 'x' }, Nobody: { domain: null, checked: 'x' } };
  assert.equal(logoFile(index, 'GitLab'), 'gitlab.com.png');
  assert.equal(logoFile(index, 'Nobody'), null);
  assert.equal(logoFile(index, 'Unknown'), null);
});

test('overrides win: a trusted domain, or null to say a company has no logo', async () => {
  const index: LogoIndex = { Affirm: { domain: 'affirm.ai', checked: '2026-12-09T00:00:00Z' } };
  const saved: string[] = [];
  await resolveLogos(
    [{ company: 'Affirm', url: 'https://jobs.lever.co/affirm/1' }, { company: 'PM&S', url: 'https://careers.deloitte.com/1' }, { company: 'Docker', url: 'https://jobs.lever.co/docker/1' }],
    index,
    {
      fetchIcon: icon(['affirm.com', 'docker.com']),
      fetchTitle: async () => null, // a title check would reject everything: overrides skip it
      save: async (domain) => { saved.push(domain); },
      overrides: { Affirm: 'affirm.com', 'PM&S': null, Docker: 'docker.com' },
      now: new Date('2026-12-10T00:00:00Z'),
    },
  );
  assert.equal(index['Affirm']?.domain, 'affirm.com');
  assert.equal(index['PM&S']?.domain, null);
  assert.equal(index['Docker']?.domain, 'docker.com');
  assert.deepEqual(saved.sort(), ['affirm.com', 'docker.com']);
});

test('isPng checks the magic bytes and a size cap', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]);
  assert.equal(isPng(png), true);
  assert.equal(isPng(Buffer.from('<html>not an image</html>')), false);
  assert.equal(isPng(Buffer.concat([png, Buffer.alloc(2_000_000)])), false);
  assert.equal(isPng(Buffer.alloc(0)), false);
});

const noNet = { fetchIcon: async () => Buffer.from('p'), fetchTitle: async () => null, save: async () => {} };

test('a hostile or malformed override domain is never fetched or saved', async () => {
  const saved: string[] = [];
  const index: LogoIndex = {};
  await resolveLogos([{ company: 'A', url: null }, { company: 'B', url: null }], index, {
    ...noNet, save: async (d) => { saved.push(d); }, overrides: { A: '../../etc/passwd', B: 'x/y.com' },
  });
  assert.deepEqual(saved, []);
  assert.equal(index['A']?.domain, null);
  assert.equal(index['B']?.domain, null);
});

test('resolveLogos stops at its deadline and leaves the rest unchecked', async () => {
  const index: LogoIndex = {};
  const rows = [1, 2, 3, 4].map((n) => ({ company: `Co${n}`, url: `https://careers.co${n}.com/1` }));
  let calls = 0;
  await resolveLogos(rows, index, { ...noNet, fetchIcon: async () => { calls++; return Buffer.from('p'); }, deadline: 0 });
  assert.equal(calls, 0);
  assert.deepEqual(Object.keys(index), []);
});

test('the employer\'s own URL is preferred when a company has several rows', async () => {
  const index: LogoIndex = {};
  const saved: string[] = [];
  await resolveLogos(
    [{ company: 'Vinted', url: 'https://jobs.lever.co/vinted/1' }, { company: 'Vinted', url: 'https://careers.vinted.com/2' }],
    index,
    { ...noNet, save: async (d) => { saved.push(d); } },
  );
  assert.deepEqual(saved, ['vinted.com']);
});

test('an override whose icon cannot be fetched is not retried until the window has passed', async () => {
  let calls = 0;
  const deps = { ...noNet, fetchIcon: async () => { calls++; return null; }, overrides: { Acme: 'acme.com' } };
  const index: LogoIndex = {};
  await resolveLogos([{ company: 'Acme', url: null }], index, { ...deps, now: new Date('2026-12-01T00:00:00Z') });
  await resolveLogos([{ company: 'Acme', url: null }], index, { ...deps, now: new Date('2026-12-03T00:00:00Z') });
  assert.equal(calls, 1);
  await resolveLogos([{ company: 'Acme', url: null }], index, { ...deps, now: new Date('2026-12-20T00:00:00Z') });
  assert.equal(calls, 2);
});

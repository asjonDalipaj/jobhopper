import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardsFromRequestUrls, fingerprintCareersPage } from '../discovery/fingerprint.js';

test('fingerprint reads a board URL when the page names one', () => {
  const html = '<script src="https://boards.greenhouse.io/embed/job_board?for=acme&foo=1"></script>';
  assert.deepEqual(fingerprintCareersPage(html), [
    { ats: 'greenhouse', token: 'acme', evidence: 'greenhouse board URL', direct: true },
  ]);
});

test('fingerprint finds the board tokens Vinted hides in its dataMap', () => {
  // Shape taken from careers.vinted.com: the keys are board tokens, not locales.
  const html = [
    '<script>self.__NEXT_DATA__={"props":{"pageProps":{"dataMap":{"vintedde":{"jobs":[]}}}}}</script>',
    '<script>self.__NEXT_DATA__={"props":{"pageProps":{"dataMap":{"vinteden":{"jobs":[',
    '{"absolute_url":"https://careers.vinted.com/jobs/5047325101?gh_jid=5047325101"}]}}}}}</script>',
  ].join('\n');
  const found = fingerprintCareersPage(html);
  assert.deepEqual(
    found.map((c) => c.token).sort(),
    ['vintedde', 'vinteden'],
  );
  // A dataMap key is a guess: it must be verified against the board API.
  assert.equal(found[0].direct, false);
});

test('fingerprint splits a Workday host into tenant, shard and site', () => {
  const html = '<a href="https://abbott.wd5.myworkdayjobs.com/abbottcareers/job/Milan/X_R-1">apply</a>';
  assert.deepEqual(fingerprintCareersPage(html), [
    { ats: 'workday', token: 'abbott|wd5|abbottcareers', evidence: 'myworkdayjobs host', direct: true },
  ]);
});

test('fingerprint ignores URL furniture and duplicates', () => {
  const html = [
    'https://jobs.lever.co/leverdemo/abc',
    'https://jobs.lever.co/leverdemo/def',
    'https://boards.greenhouse.io/embed/job_board?for=embed',
  ].join(' ');
  const found = fingerprintCareersPage(html);
  assert.deepEqual(found.map((c) => `${c.ats}:${c.token}`), ['lever:leverdemo']);
});

test('fingerprint bounds its labels so a minified page cannot stall it', () => {
  // 200k characters of one long alphanumeric run: an unbounded label regex is
  // quadratic here, so this asserts the run stays quick.
  const blob = 'a'.repeat(200_000);
  const started = Date.now();
  fingerprintCareersPage(`<div class="${blob}">${blob}</div>`);
  assert.ok(Date.now() - started < 500, 'fingerprint should not scan quadratically');
});

test('boardsFromRequestUrls names the board from the requests a page makes', () => {
  const found = boardsFromRequestUrls([
    'https://boards-api.greenhouse.io/v1/boards/adyen/jobs?content=true',
    'https://fonts.gstatic.com/s/x.woff2',
    'https://abbott.wd5.myworkdayjobs.com/wday/cxs/abbott/abbottcareers/jobs',
    'https://api.ashbyhq.com/posting-api/job-board/bvnk/',
    'https://boards-api.greenhouse.io/v1/boards/adyen/jobs?content=false',
  ]);
  assert.deepEqual(found.map((c) => `${c.ats}:${c.token}`), [
    'greenhouse:adyen',
    'workday:abbott|wd5|abbottcareers',
    'ashby:bvnk',
  ]);
  assert.ok(found.every((c) => c.direct), 'an ATS API call is evidence');
});

test('boardsFromRequestUrls ignores infrastructure hosts', () => {
  // These are the ATS's own hosts, not customer boards (measured false positives).
  assert.deepEqual(
    boardsFromRequestUrls([
      'https://app.teamtailor.com/x.js',
      'https://cdn.teamtailor.com/x.css',
      'https://dashboard.recruitee.com/x.js',
    ]),
    [],
  );
  // A real tenant still resolves, but a host label is not proof, only a guess.
  const [tenant] = boardsFromRequestUrls(['https://acme.teamtailor.com/']);
  assert.equal(tenant.token, 'acme');
  assert.equal(tenant.direct, false);
});

test('static fingerprint does not read a CXS route as a Workday site', () => {
  const html = '<script>fetch("https://abbott.wd5.myworkdayjobs.com/wday/cxs/abbott/abbottcareers/jobs")</script>';
  assert.deepEqual(fingerprintCareersPage(html), []);
});

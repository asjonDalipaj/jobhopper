import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprintCareersPage, isDirectEvidence } from '../discovery/fingerprint.js';

test('fingerprint reads a board URL when the page names one', () => {
  const html = '<script src="https://boards.greenhouse.io/embed/job_board?for=acme&foo=1"></script>';
  assert.deepEqual(fingerprintCareersPage(html), [
    { ats: 'greenhouse', token: 'acme', evidence: 'greenhouse board URL' },
  ]);
  assert.equal(isDirectEvidence(fingerprintCareersPage(html)[0]), true);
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
  assert.equal(isDirectEvidence(found[0]), false);
});

test('fingerprint splits a Workday host into tenant, shard and site', () => {
  const html = '<a href="https://abbott.wd5.myworkdayjobs.com/abbottcareers/job/Milan/X_R-1">apply</a>';
  assert.deepEqual(fingerprintCareersPage(html), [
    { ats: 'workday', token: 'abbott|wd5|abbottcareers', evidence: 'myworkdayjobs host' },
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

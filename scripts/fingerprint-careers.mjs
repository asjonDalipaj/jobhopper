#!/usr/bin/env node
/**
 * Fingerprint one or more careers pages: which job board is behind them, and
 * does that board answer?
 *
 *   node scripts/fingerprint-careers.mjs https://careers.vinted.com/jobs
 *
 * A fingerprint alone is a guess (a `dataMap` key can name anything), so every
 * candidate is verified against the board's public API before it is reported as
 * usable. That is how Vinted was found: `vinteden` looked like a locale and
 * answered 206 jobs.
 */
import { fingerprintCareersPage } from '../dist/discovery/fingerprint.js';

const UA = { 'User-Agent': 'jobhopper/0.1' };

async function probe(ats, token) {
  try {
    if (ats === 'greenhouse') {
      const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=false`, { headers: UA, signal: AbortSignal.timeout(15000) });
      if (!res.ok) return null;
      return (await res.json()).jobs?.length ?? 0;
    }
    if (ats === 'lever') {
      const res = await fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`, { headers: UA, signal: AbortSignal.timeout(15000) });
      if (!res.ok) return null;
      return (await res.json()).length ?? 0;
    }
    if (ats === 'ashby') {
      const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`, { headers: UA, signal: AbortSignal.timeout(15000) });
      if (!res.ok) return null;
      return (await res.json()).jobs?.length ?? 0;
    }
  } catch {
    return null;
  }
  return null; // other ATSs need a tenant-aware probe, not attempted here
}

const urls = process.argv.slice(2);
if (!urls.length) {
  console.error('usage: node scripts/fingerprint-careers.mjs <careers-url> [...]');
  process.exit(2);
}

for (const url of urls) {
  let html = '';
  try {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      console.log(`${url}\n  HTTP ${res.status}`);
      continue;
    }
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > 12 * 1024 * 1024) {
      console.log(`${url}\n  skipped: ${(declared / 1e6).toFixed(1)} MB page`);
      continue;
    }
    html = (await res.text()).slice(0, 12 * 1024 * 1024);
  } catch (err) {
    console.log(`${url}\n  fetch failed: ${String(err.message).slice(0, 60)}`);
    continue;
  }

  const candidates = fingerprintCareersPage(html);
  console.log(`${url}\n  ${candidates.length} candidate(s) from ${(html.length / 1024).toFixed(0)} KB`);
  for (const candidate of candidates) {
    const jobs = await probe(candidate.ats, candidate.token);
    const verdict = jobs === null ? 'not verified' : `${jobs} jobs LIVE`;
    const trust = candidate.direct ? '' : ' (guess: verify before registering)';
    console.log(`    ${candidate.ats.padEnd(14)} ${candidate.token.padEnd(28)} ${verdict}${trust}`);
  }
}

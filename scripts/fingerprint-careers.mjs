#!/usr/bin/env node
/**
 * Fingerprint careers pages: which job board is behind them, and does it answer?
 *
 *   node scripts/fingerprint-careers.mjs https://careers.vinted.com/jobs
 *   node scripts/fingerprint-careers.mjs --browser https://careers.adyen.com/
 *
 * Two modes, because pages differ:
 *   - default (static): read the HTML. Works when the front end server-renders
 *     its payload (Vinted) or links the board outright.
 *   - --browser: drive Chromium and watch the network. Works when the board is
 *     loaded client-side, which is most of them — a page that renders listings
 *     has to call its ATS.
 *
 * Either way the candidate is a guess until the board API answers, so every one
 * is verified before it is reported as usable.
 */
import { fingerprintCareersPage, boardsFromRequestUrls } from '../dist/discovery/fingerprint.js';

const UA = { 'User-Agent': 'jobhopper/0.1' };
const args = process.argv.slice(2);
const useBrowser = args.includes('--browser');
const urls = args.filter((a) => !a.startsWith('--'));

if (!urls.length) {
  console.error('usage: node scripts/fingerprint-careers.mjs [--browser] <careers-url> [...]');
  process.exit(2);
}

const PROBED = new Set(['greenhouse', 'lever', 'ashby']);

async function probe(ats, token) {
  // Only three of the eight ATSs have a cheap count endpoint wired here; saying
  // "not verified" for the rest was indistinguishable from "board is dead".
  if (!PROBED.has(ats)) return 'no prober';
  try {
    if (ats === 'greenhouse') {
      const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=false`, { headers: UA, signal: AbortSignal.timeout(15000) });
      return res.ok ? ((await res.json()).jobs?.length ?? 0) : null;
    }
    if (ats === 'lever') {
      const res = await fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`, { headers: UA, signal: AbortSignal.timeout(15000) });
      return res.ok ? ((await res.json()).length ?? 0) : null;
    }
    if (ats === 'ashby') {
      const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`, { headers: UA, signal: AbortSignal.timeout(15000) });
      return res.ok ? ((await res.json()).jobs?.length ?? 0) : null;
    }
  } catch {
    return null;
  }
  return null;
}

async function report(url, candidates, note) {
  console.log(`${url}\n  ${candidates.length} candidate(s) ${note}`);
  for (const candidate of candidates) {
    const jobs = await probe(candidate.ats, candidate.token);
    const verdict =
      jobs === 'no prober' ? 'unverified (no prober)' : jobs === null ? 'not verified (board dead?)' : `${jobs} jobs LIVE`;
    const trust = candidate.direct ? '' : ' (guess: verify before registering)';
    console.log(`    ${candidate.ats.padEnd(14)} ${candidate.token.padEnd(28)} ${verdict}${trust}`);
  }
  return candidates;
}

let browser = null;
if (useBrowser) {
  const { chromium } = await import('playwright-core');
  // Playwright resolves its own browser; a pinned revision goes stale on upgrade.
  browser = await chromium.launch();
}

let resolved = 0;
for (const url of urls) {
  let candidates = [];
  if (browser) {
    const page = await browser.newPage();
    const seen = [];
    page.on('request', (req) => seen.push(req.url()));
    let loaded = true;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(8000);
      candidates = boardsFromRequestUrls(seen);
      // Some pages name the board only in markup; fall back rather than give up.
      if (!candidates.length) candidates = fingerprintCareersPage(await page.content());
    } catch (err) {
      loaded = false;
      console.log(`${url}\n  load issue: ${String(err.message).slice(0, 50)}`);
    } finally {
      await page.close();
    }
    await report(url, candidates, loaded ? `from ${seen.length} request(s)` : 'from a partial load');
  } else {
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
    candidates = fingerprintCareersPage(html);
    await report(url, candidates, `from ${(html.length / 1024).toFixed(0)} KB of HTML`);
  }
  resolved += candidates.length;
}

if (browser) await browser.close();
console.log(`\n${resolved} board reference(s) across ${urls.length} page(s)`);

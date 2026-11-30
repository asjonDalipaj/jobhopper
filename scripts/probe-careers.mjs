#!/usr/bin/env node
/**
 * Find careers pages for a list of company domains, then fingerprint them.
 *
 *   node scripts/probe-careers.mjs --hosts .jobhopper/tmp/wd-hosts.json --limit 40
 *   node scripts/probe-careers.mjs --hosts hosts.json --limit 8 --browser
 *
 * Wikidata's P856 gives the company *domain*, never the careers page, so the
 * page has to be probed: `/careers`, `/jobs`, `/career`, and the `careers.`
 * subdomain. A 200 that is HTML becomes a fingerprint candidate; `--browser`
 * then names the board from the network.
 *
 * This is Stage D's measurement, not a scraper: it reports what it finds and
 * registers nothing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fingerprintCareersPage, boardsFromRequestUrls } from '../dist/discovery/fingerprint.js';

const UA = { 'User-Agent': 'jobhopper/0.1' };
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const hostsFile = flag('hosts', '.jobhopper/tmp/wd-hosts.json');
const parsedLimit = Number(flag('limit', 40));
if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
  console.error('--limit must be a positive number');
  process.exit(2);
}
const limit = parsedLimit;
const useBrowser = args.includes('--browser');
const browserBudget = Number(flag('browser-limit', 8));
const OUT = '.jobhopper/exports/careers-probe.json';

const hosts = JSON.parse(readFileSync(hostsFile, 'utf8')).slice(0, limit);
const PATHS = ['/careers', '/jobs', '/career', '/jobs/all'];

/** A soft 404, a login wall and a homepage redirect all answer 200 HTML. */
const CAREERS_BODY = /vacanc|open positions|job openings|we.re hiring|join (us|our team)|career opportunities/i;
const CAREERS_PATH = /career|job|vacanc|position/i;

async function probeHost(host) {
  for (const candidate of [`https://careers.${host}/`, ...PATHS.map((p) => `https://${host}${p}`)]) {
    try {
      const res = await fetch(candidate, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(12000) });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !/text\/html/i.test(type)) continue;
      // `res.url` is where we ended up: a redirect to the homepage is not a careers page.
      if (!CAREERS_PATH.test(new URL(res.url).pathname)) continue;
      const body = (await res.text()).slice(0, 200_000);
      if (body.length < 1000 || !CAREERS_BODY.test(body)) continue;
      return res.url;
    } catch {
      // A dead guess is the normal case, not an error.
    }
  }
  return null;
}

let cursor = 0;
const found = [];
const worker = async () => {
  while (cursor < hosts.length) {
    const host = hosts[cursor++];
    const url = await probeHost(host);
    if (url) found.push({ host, url });
  }
};
await Promise.all(Array.from({ length: 8 }, worker));

console.log(`probed ${hosts.length} domains, found ${found.length} careers pages`);

let boardScanner = null;
if (useBrowser) {
  const { chromium } = await import('playwright-core');
  // Playwright resolves its own browser, and an unsandboxed renderer of
  // untrusted pages in this network namespace is not a trade worth making.
  boardScanner = await chromium.launch();
}

const results = [...found];
if (boardScanner) {
  for (const entry of results.slice(0, browserBudget)) {
    const page = await boardScanner.newPage();
    const seen = [];
    page.on('request', (r) => seen.push(r.url()));
    try {
      await page.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(7000);
      let boards = boardsFromRequestUrls(seen);
      if (!boards.length) boards = fingerprintCareersPage(await page.content());
      entry.boards = boards.map((b) => `${b.ats}:${b.token}`);
    } catch (err) {
      entry.boards = [];
      entry.error = String(err.message).slice(0, 60);
    }
    await page.close();
    console.log(`  ${entry.host.padEnd(30)} ${entry.boards.join(', ') || '(no board)'}`);
  }
  await boardScanner.close();
}

writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), hosts: hosts.length, found, results }, null, 1));
console.log(`-> ${OUT}`);

#!/usr/bin/env node
/**
 * Screen board candidates by what they actually yield, before any of them earns
 * a registry line.
 *
 *   node scripts/screen-boards.mjs                 # screen the unregistered candidates
 *   node scripts/screen-boards.mjs --limit 50      # a sample
 *
 * One cheap listing call per board (no detail requests, no judging) answers the
 * only question that matters: how many postings are live, fresh, and in a market
 * the candidate can take. That is the difference between a coverage number and
 * coverage — SuccessFactors measured 1.1% post-gate, Join 0 of 40 live boards.
 *
 * Writes .jobhopper/exports/board-screen.json and a Markdown summary. Registers
 * nothing: the batch is a decision for the caller.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { isFresh, isMarketEligible, isRelevantRole } from '../dist/market.js';
import { greenhousePostedAt } from '../dist/sources/greenhouse.js';
import { workdayPostedAt } from '../dist/sources/workday.js';
import { tierFor } from '../dist/discovery/screen.js';

const UA = { 'User-Agent': 'jobhopper/0.1' };
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  const value = i >= 0 ? Number(argv[i + 1]) : Number.NaN;
  return Number.isFinite(value) ? value : fallback;
};
const CONCURRENCY = flag('concurrency', 6);
const LIMIT = flag('limit', 0);
const OUT_JSON = '.jobhopper/exports/board-screen.json';
const OUT_MD = '.jobhopper/exports/board-screen.md';

const asDate = (value) => {
  if (!value) return null;
  const t = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Every probe returns the same shape: raw postings as {title, location, date}. */
const PROBES = {
  async greenhouse(token) {
    const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=false`, {
      headers: UA,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const jobs = (await res.json()).jobs ?? [];
    // `updated_at` is NOT the posting date: a bulk edit rewrites a whole board to
    // one timestamp (sezzle: updated 2026-11-12, first published 2026-10-02).
    // The adapter reads `first_published`, so the screen must too or it lies.
    return {
      ok: true,
      postings: jobs.map((j) => ({
        title: j.title,
        location: j.location?.name,
        // The adapter owns this rule: `updated_at` is rewritten by bulk edits.
        date: greenhousePostedAt(j),
      })),
    };
  },
  async lever(token) {
    const res = await fetch(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`, {
      headers: UA,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const jobs = await res.json();
    return {
      ok: true,
      postings: jobs.map((j) => ({
        title: j.text,
        location: j.categories?.location ?? null,
        date: asDate(j.createdAt),
      })),
    };
  },
  async ashby(token) {
    const res = await fetch(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`, {
      headers: UA,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const jobs = (await res.json()).jobs ?? [];
    return {
      ok: true,
      postings: jobs.map((j) => ({
        title: j.title,
        location: j.location ?? null,
        date: asDate(j.publishedAt),
      })),
    };
  },
  async smartrecruiters(token) {
    // One page of 100 is 1.7% of a 5,941-posting board, and the tier would be a
    // sample's opinion. Page to the cap the adapter uses.
    const postings = [];
    let total = 0;
    for (let offset = 0; offset < 500; offset += 100) {
      const res = await fetch(
        `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings?limit=100&offset=${offset}`,
        { headers: UA, signal: AbortSignal.timeout(15000) },
      );
      if (!res.ok) return { ok: false, status: res.status };
      const json = await res.json();
      if (offset === 0) total = json.totalFound ?? 0;
      const page = json.content ?? [];
      postings.push(...page.map((p) => ({
        title: p.name,
        location: [p.location?.city, p.location?.country].filter(Boolean).join(', '),
        date: asDate(p.releasedDate),
      })));
      if (!page.length || postings.length >= total) break;
    }
    return { ok: true, total, postings };
  },
  async workday(token) {
    const [tenant, shard, site] = token.split('|');
    if (!tenant || !shard || !site) return { ok: false, status: -1 };
    // One page of 20 was 0.7% of a 2,800-posting board; page like the adapter.
    const postings = [];
    let total = 0;
    for (let offset = 0; offset < 200; offset += 20) {
      const res = await fetch(`https://${tenant}.${shard}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`, {
        method: 'POST',
        headers: { ...UA, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: '' }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return { ok: false, status: res.status };
      const json = await res.json();
      // Workday reports `total` on the first page only; later pages return 0.
      if (offset === 0) total = json.total ?? 0;
      const page = json.jobPostings ?? [];
      postings.push(...page.map((p) => ({
        title: p.title,
        location: p.locationsText,
        // The adapter parses "Posted 30+ Days Ago" correctly; a local regex did not.
        date: workdayPostedAt(p),
      })));
      if (!page.length || postings.length >= total) break;
    }
    return { ok: true, total, postings };
  },
};

async function screenOne(candidate) {
  const probe = PROBES[candidate.ats];
  if (!probe) return { ...candidate, status: 'unsupported' };
  try {
    const result = await probe(candidate.token);
    if (!result.ok) return { ...candidate, status: `http ${result.status}` };
    const postings = result.postings ?? [];
    const inMarket = postings.filter((p) => isMarketEligible(p.location, p.workplaceType, p.title) && isRelevantRole(p.title));
    const freshInMarket = inMarket.filter((p) => isFresh(p.date));
    return {
      ...candidate,
      status: 'ok',
      total: result.total ?? postings.length,
      inMarket: inMarket.length,
      freshInMarket: freshInMarket.length,
      tier: tierFor(freshInMarket.length),
      sample: freshInMarket[0]?.title ?? inMarket[0]?.title ?? null,
    };
  } catch (err) {
    return { ...candidate, status: `error ${String(err.message).slice(0, 40)}` };
  }
}

const data = JSON.parse(readFileSync('.jobhopper/exports/board-tenants.json', 'utf8'));
let candidates = data.candidates.filter((c) => !c.registered);
if (LIMIT) candidates = candidates.slice(0, LIMIT);

const rows = [];
let index = 0;
const worker = async () => {
  while (index < candidates.length) {
    const candidate = candidates[index++];
    rows.push(await screenOne(candidate));
  }
};
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, candidates.length) }, worker));

const ok = rows.filter((r) => r.status === 'ok');
const byTier = { A: 0, B: 0, C: 0 };
for (const r of ok) byTier[r.tier] = (byTier[r.tier] ?? 0) + 1;
const byAts = {};
for (const r of ok) (byAts[r.ats] ??= { A: 0, B: 0, C: 0 })[r.tier] += 1;

writeFileSync(
  OUT_JSON,
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      screened: rows.length,
      reachable: ok.length,
      tiers: byTier,
      rows: rows.sort((a, b) => (b.freshInMarket ?? -1) - (a.freshInMarket ?? -1)),
    },
    null,
    1,
  ),
);

const lines = [
  '# Board screening',
  '',
  `Screened ${rows.length} unregistered candidates: ${ok.length} answered, ${rows.length - ok.length} did not.`,
  '',
  '| tier | boards | meaning |',
  '|---|---|---|',
  `| A | ${byTier.A} | ≥3 fresh, in-market postings |`,
  `| B | ${byTier.B} | 1–2 |`,
  `| C | ${byTier.C} | 0 — silent or stale |`,
  '',
  '| ATS | A | B | C |',
  '|---|---|---|---|',
  ...Object.entries(byAts).map(([ats, t]) => `| ${ats} | ${t.A} | ${t.B} | ${t.C} |`),
  '',
  '## Tier A',
  '',
  '| company | ats | token | fresh in-market | total | sample |',
  '|---|---|---|---|---|---|',
  ...ok
    .filter((r) => r.tier === 'A')
    .map((r) => `| ${r.company} | ${r.ats} | \`${r.token}\` | ${r.freshInMarket} | ${r.total} | ${(r.sample ?? '').slice(0, 40)} |`),
];
writeFileSync(OUT_MD, lines.join('\n') + '\n');

console.log(`screened ${rows.length} | reachable ${ok.length} | tiers ${JSON.stringify(byTier)}`);
console.log(`-> ${OUT_JSON} / ${OUT_MD}`);

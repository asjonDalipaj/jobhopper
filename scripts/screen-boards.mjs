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

const UA = { 'User-Agent': 'jobhopper/0.1' };
const CONCURRENCY = Number(process.env['CONCURRENCY'] ?? 6);
const LIMIT = Number(process.env['LIMIT'] ?? 0);
const OUT_JSON = '.jobhopper/exports/board-screen.json';
const OUT_MD = '.jobhopper/exports/board-screen.md';

/** A board earns tier A when it has real, fresh, reachable postings right now. */
export function tierFor(freshInMarket) {
  if (freshInMarket >= 3) return 'A';
  if (freshInMarket >= 1) return 'B';
  return 'C';
}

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
        date: asDate(j.first_published ?? j.updated_at),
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
    const res = await fetch(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings?limit=100`, {
      headers: UA,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const json = await res.json();
    return {
      ok: true,
      total: json.totalFound,
      postings: (json.content ?? []).map((p) => ({
        title: p.name,
        location: [p.location?.city, p.location?.country].filter(Boolean).join(', '),
        date: asDate(p.releasedDate),
      })),
    };
  },
  async workday(token) {
    const [tenant, shard, site] = token.split('|');
    if (!tenant || !shard || !site) return { ok: false, status: -1 };
    const res = await fetch(`https://${tenant}.${shard}.myworkdayjobs.com/wday/cxs/${tenant}/${site}/jobs`, {
      method: 'POST',
      headers: { ...UA, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ appliedFacets: {}, limit: 20, offset: 0, searchText: '' }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const json = await res.json();
    return {
      ok: true,
      total: json.total,
      // The list carries relative text, not a date; "Posted 30+ Days Ago" is not fresh.
      postings: (json.jobPostings ?? []).map((p) => ({
        title: p.title,
        location: p.locationsText,
        date: /today|yesterday|\b[1-9] days?\b/i.test(p.postedOn ?? '') ? new Date().toISOString() : null,
      })),
    };
  },
};

async function screenOne(candidate) {
  const probe = PROBES[candidate.ats];
  if (!probe) return { ...candidate, status: 'unsupported' };
  try {
    const result = await probe(candidate.token);
    if (!result.ok) return { ...candidate, status: `http ${result.status}` };
    const postings = result.postings ?? [];
    const inMarket = postings.filter((p) => isMarketEligible(p.location) && isRelevantRole(p.title));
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

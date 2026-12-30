# Coverage research

Research log for JobHopper’s source coverage. These are findings and decisions, not coding rules —
the practices skill points here instead of carrying the measurements.

Last updated: 2026-12-12.

## Hiring.cafe’s playbook

The public write-up describes Hiring.cafe as a crawler over **tens of thousands of employer websites,
twice a day**, with AI extracting and summarizing postings. It is direct-from-employer and reaches ~1.5M
jobs. The lesson is **generic crawling + structured extraction**, not a hand-written scraper per site.

Reference: [Business Insider — the ex-Meta engineer and Stanford PhD student taking on job sites](https://www.businessinsider.com/hiring-cafe-job-site-ex-meta-stanford-phd-2024-8)

### What changed since that write-up (2026-11-13)

- **Scale.** The founders' own [scaling post](https://blog.hiring.cafe/p/scaling-hiringcafe-from-0-to-1m-users)
  says every job is scraped from employer career pages, never user-posted. A September 2026 Reddit update
  puts the index at **5.9M jobs / 220K remote**; a 2026-09-28 company profile says the crawler covers
  **130,000+ company websites ~3×/day** and that listings are filtered for suspicious roles, ghost jobs
  and MLM-style postings, with salary, location, work mode **and visa sponsorship** as first-class
  filters. ([profile](https://devcuration.com/articles/company-spotlight-hiringcafe-com))
- **The extraction prompt is open source.** Co-founder Hamed published the schema and the exact call:
  `gpt-4o-mini`, OpenAI structured outputs (`json_schema`, `strict: true`), `temperature: 0`, prompt
  "job_information.job_description is the most truthful field".
  ([gist](https://gist.github.com/hamedn/b8bfc56afa91a3f397d8725e74596cf2)) Fields:
  `company_name`, `company_website`, `title`, `category` (function enum), `employment_type`,
  `workplace_type`, `locations[]`, `salary{min,max,currency,frequency}`, `description_text`,
  `requirements_summary` (≤250 chars), `skills[]`, `experience_min_years`, `posted_at`, `apply_url`,
  `source_url`, `source_name`, `language` (ISO 639-1), `employer_type` (`Internal|External`), `job_id`.
- **This repo already ports the first three fields.** `EXTRACTION_PROMPT` (src/judge/openrouter.ts:25)
  returns `category` with the same enum list, `locations` and `workplace_type`. The missing five —
  `skills`, `experience_min_years`, `salary`, `language`, `employer_type` — are the whole distance
  between this repo's filters and theirs. `employer_type` in particular is the LLM version of our
  hand-rolled agency heuristic in `src/sources/quality.ts`.

**Note on the model.** Their pipeline keeps a role because it is on the career page — the profile
explicitly says the model "does not guarantee that every listed role is actively being filled, because
an employer can leave a stale opening on its own site". There is no posting-age cutoff in a crawler
design; freshness is a ranking input, not a delete rule. That is the structural difference from this
repo, and the one worth copying first.

## The gap is retention, not reach (2026-11-13)

Measured against the committed snapshot and live boards, before any new source was added:

- **Snapshot.** 531 rows, 248 `fair`/`strong`, but only **68 inside the 3-day window**. The board
  *displays* all of them — the window is an ingest filter, so the other 180 are never re-fetched or
  re-verified by a fresh scan and survive only because the snapshot accumulates. Of the 23 `strong`
  verdicts, **18 are 7–14 days old** and only **1** is inside the 3-day window — the best rows are
  systematically the ones a fresh scan refuses to store.
- **Ingest.** The cutoff is enforced *before* the DB (`src/sources/scan.ts:64`), so a role posted 4 days
  ago is never stored — not filtered, not ranked, discarded. `src/market.ts` set
  `TARGET_MARKET_MAX_AGE_DAYS = 3` as the scan gate.
- **Live boards.** Re-probed 14 registered boards (5,296 postings returned): 354 in NL/IT/ES, 92
  role-relevant, **39 fresh** — so **53 of 92 (58%)** of everything that passed the market and role
  gates was dropped only for age. Largest single board: `ashby/bjakcareer`, 3,156 postings, 181 NL/IT/ES,
  65 relevant, 34 fresh, 31 lost to age.
- **`posted_at` was fiction on Greenhouse.** The adapter read `updated_at`, which a bulk edit rewrites for
  a whole board (45 of 52 bol.com rows differed from `first_published`; all 52 shared one `updated_at`).
  The API exposes `first_published`; the adapter now prefers it.

Reproduction: `.jobhopper/tmp-research/probe-age.mjs` (untracked, like the other spike artifacts).

### What changed (2026-11-15)

The ingest gate is now a **30-day floor** (`MAX_JOB_AGE_DAYS`), not a 3-day window, and `last_seen`
records whether a board still lists a row. Cleanup keeps judged/applied history forever and drops
unjudged rows only after 7 days unseen. An isolated full scan against a copy of the real snapshot:

- 531 rows seeded with 531 verdicts restored → **zero** re-judging of known rows.
- 29,827 postings fetched → **74 new identities, all 4–23 days old** — exactly the band the old gate
  deleted. Snapshot 531 → 605 with nothing lost.
- 201 seeded rows were re-returned by their boards and stamped; 330 were not (history that would
  otherwise look live).

The correction worth remembering: the 3-day rule never *hid* rows from the board — it stopped them being
discovered. Retention buys coverage, not visibility.

## Common Crawl as a company index (2026-11-13)

The cheapest way to grow the board universe without scraping. Verified live on this machine, snapshot
`CC-MAIN-2026-43` (latest of 129 per `index.commoncrawl.org/collinfo.json`):

- Query shape `<cdx-api>?url=<host>/*&output=json&page=N`; the tenant is the first non-empty path
  segment. This only works for ATSs with one known tenant host — it cannot search by page signature
  across arbitrary domains, so self-hosted career pages stay out of reach.
- **Measured slugs, one page each:** `jobs.ashbyhq.com` → 4,105 records → **1,080 slugs**;
  `job-boards.greenhouse.io` → 9,123 → **357**; **1,385 untracked** after removing the 198-board
  registry. The full universe is several pages per host.
- **Yield is the problem, not size.** Random probe of 80 untracked boards: 78 live, **1** with any
  NL/IT/ES software role (DuckDuckGo, Spain-remote, 4 months old), **0** fresh. ~1.3% per board.
  Breadth without a geo signal is noise: the universe is global and mostly US.
- **Lever is invisible.** `jobs.lever.co/robots.txt` disallows `CCBot` outright (`User-agent: CCBot /
  Disallow: /`) and sets `Content-Signal: search=yes, ai-train=no`. No Lever board ever reaches the CDX
  index. `boards.greenhouse.io` still indexes, but the CDX API 504s intermittently on it — per-page
  error tolerance is mandatory, not optional.
- **Case matters once.** ATS board ids are case-insensitive, so case-preserving discovery manufactures
  hundreds of duplicate companies (the reference implementation hit 415 collision groups on Ashby).
  Dedupe case-folded.

Prior art and the reference measurements: [freehire's commoncrawl-board-discovery
design](https://github.com/strelov1/freehire/blob/0fa495ba1a8cf0d9bece50554f569dff97bbbbb8/openspec/changes/commoncrawl-board-discovery/design.md)
(one snapshot → 1,789 Greenhouse slugs, 412 new; 407 Ashby; after live validation +24 Greenhouse, +178
Ashby). Their spike is US-shaped; the 1.3% figure above is this repo's three-country measurement.

## Italy: what the open dataset actually contains

Source: the JobHive / ats-scrapers parquet slices already used by `scripts/import-boards.py`.

- **6,512** Italian postings in the local slices.
- Only **168 (2.6%)** pass the software-title gate.
- Those 168 sit on **35 hosts**, overwhelmingly known ATSs:
  - SuccessFactors: 51
  - Workday: 32
  - SmartRecruiters: 27
  - Ashby: 27
  - Greenhouse: 17
  - Lever: 14

### Career-page spike

Sample: 132 unique non-ATS employer hosts from the supported slices (the dataset did not yield 200).

- 130 sites reachable.
- **1** exposed `schema.org/JobPosting` JSON-LD.
- **0** software titles found.
- Fingerprints: **112 SuccessFactors**, 9 Workday, 5 Greenhouse, 1 each Workable/Recruitee/Phenom.
- The sample was biased toward retail (Lidl, Sephora, Prada), and static HTML cannot see JS-rendered ATS
  shells.

Reproduction artifacts (research only, not committed): `.jobhopper/tmp-e2e/career-spike.json`,
`.jobhopper/tmp-e2e/career-domains.json`, `.jobhopper/tmp-e2e/probe-career-pages.mjs`.

### Live ATS expansion probe

Probed 28 candidates from the software slice: 17 Workday tenants, 3 SuccessFactors, 8 SmartRecruiters.

- Only **Kion Group** had a fresh (≤3 days) Italian software role: R&D Firmware Engineer, 2026-11-04.
- Kion was added, scanned (2 postings, 1 stale), and the judge rejected the fresh role (`no`); the board
  was removed.
- No other board had a fresh software role:
  - Auto1: 5 software, 0 fresh
  - Chiesi: 4/0
  - EssilorLuxottica: 1/0
  - Grünenthal: 1/0
  - Workday tenants (Salesforce, Kyndryl, HPE, Abbott, SaxoBank, etc.): no fresh Italian software

## Aggregators

### Careerjet

- Legacy AFFID path works; the v4 publisher key is a separate credential.
- `https://public.api.careerjet.net` fails TLS; the HTTP endpoint works **only with a `Referer` header**
  (otherwise 403 “Undeclared referrer”).
- Adapter sends `Referer: https://jobhopper.pages.dev/`, queries IT/ES/NL with `software`, `developer`,
  `data engineer`, and is throttled to 6h.
- Live: **161 unique, 45 Italy, 10 fresh software**.
- API docs: <https://www.careerjet.com/partners/api/>

### Jooble

- Keys are **country-specific**; the Italy key comes from `it.jooble.org`.
- Free plan: **500 requests lifetime**, so the adapter queries Italy only and is throttled to **24h**.
- Jooble labels Italy **“Italian Republic”**; that alias is in `market.ts`.
- Live: **51 unique, 51 Italy, 6 software, 0 fresh**.
- API docs: <https://help.jooble.org/en/support/solutions/articles/60001448238>

### Full scan after aggregator coverage

- 25 new rows (24 Careerjet, 1 Greenhouse/Grafana).
- Snapshot: **338 rows**, Italy **28**.
- Quick verdicts: **1 strong / 9 fair / 15 weak**; 10 rejected.
- Careerjet is **recruiter/agency-heavy** (CarusiHR, Techyon, Welyk, FORTIL, MC Engineering); weak rows are
  mostly agencies. It is coverage, not direct-employer quality; the judge remains the gate.

### Directness quality gate

The 24 aggregator rows were cleaned on 2026-11-06: **22 removed** (15 weak plus agency/consultancy fair
rows), leaving one fair direct row (TomTom). Snapshot: **315 rows**, Italy **21**.

New aggregator rows must be **fair/strong** and not agency-shaped; the heuristic uses known names
(CarusiHR, Techyon, Welyk, FORTIL, Grafton, Accenture, Avanade, etc.), recruiter/talent/staffing/consult
patterns and "our client"/"recruiting for" description phrases. Direct ATS boards are unaffected.

This keeps aggregators as **discovery coverage**, not a source of recruiter noise. The heuristic is not
perfect; the judge remains the final quality gate.

## Decision

1. The 3-day Italian ATS slice is **exhausted**; do not re-probe the same boards.
2. Aggregators add coverage but also agency/weak noise. The next quality step is filtering aggregator
   `weak` (or agency) rows if the feed gets too noisy.
3. Do not build a generic JSON-LD career-page crawler for Italy yet. It needs a **software-filtered
   employer-domain universe** and a headless/sitemap sample that shows real yield.
4. Treat per-site “ChatGPT scrapers” as an anti-pattern. Use structured data and known ATS APIs; LLM
   extraction is a fallback, not a scraper generator.
5. Hiring.cafe-scale coverage comes from the **company-domain universe**, not more parsing of the same ATS
   shells.
6. **2026-11-13 — retention before reach. Done 2026-11-15.** The ingest gate no longer deletes rows that
   passed the market and role gates; it keeps them while their board still lists them and makes posting
   age a rank. Sources come second.
7. **2026-11-13 — copy their schema, not their crawler.** The extraction prompt is public; mirroring its
   five missing fields is one prompt change and buys their entire filter surface.
8. **2026-11-13 — Common Crawl is a candidate generator, not a source.** It is cheap and correct for
   enumerating Greenhouse/Ashby tenants and useless for Lever. Yield is ~1.3% per random board, so a
   geo signal (the `country_iso` slices that already worked for Italy) must run *before* live probing.

See `NEXT_STEPS.md` for dated plans and acceptance criteria; this file holds the measured findings.

## Scale sources compared (2026-11-30)

Four products were asked about. What each actually did, and what is reachable from here.

### Hiring.cafe — employer career pages, crawled

Already documented above; the parts worth repeating because they bound what is copyable:

- Jobs come **only** from employer career pages, never user-posted; a 2026-09-28 profile puts the
  crawler at **130,000+ company websites ~3×/day**, index at 5.9M jobs / 220K remote (Sep 2026).
- The founders' own [scaling post](https://blog.hiring.cafe/p/scaling-hiringcafe-from-0-to-1m-users)
  confirms the origin story — a spreadsheet of employer sites plus `site:greenhouse.io`-style searches
  — and that the real priority became "scrape every real job". Growth came from Reddit, not from a
  technical moat.
- The moat that *is* copyable is the schema: the extraction prompt is public
  (`gpt-4o-mini`, `json_schema` strict, `temperature: 0`) and JobHopper now fills all of it
  (`skills`, `experience_min_years`, `salary`, `language`, `employer_type` are live snapshot fields).

### Pinloop — a job board for coding agents, plus form inventory

[npm `pinloop`](https://www.npmjs.com/package/pinloop) / [pinloop-cli](https://github.com/pinloop-ai/pinloop-cli)
is an MIT **CLI** (Node 22+) that renders for a coding agent what a board renders for a human:
"millions of postings a month, worldwide... **refreshed hourly** from company hiring systems and from
job boards like LinkedIn", judged against the user's resume and preference files. The CLI is a thin
client — everything except the guide needs an account and talks to their servers.

The onboarding checklist the question mentions is the interesting half: they **inventory what each
application form asks** so they can tell you whether they can autofill it. That is not a scraping trick,
it is a per-ATS form schema — the same shape as this repo's `src/apply/` fillers, but catalogued and
reported per site.

### Y Combinator — public, no key, small

`ycombinator.com/jobs` and `workatastartup.com` are the same board. As of 2026-11-10: **1,500 hiring
companies, 6,316 open jobs**, all readable without login. Facts that shape an adapter:

- Job pages live at `ycombinator.com/companies/<slug>/jobs/<jobId>-<slug>` and state `datePosted` to
  the second; the cards only say "about 1 month". Job ids rise with posting order, so newest-first
  paging works without reading everything.
- **86% of open YC jobs are older than 30 days** — against this repo's 30-day ingest floor that leaves
  roughly 870 rows, and a daily run only needs the new ones.
- Reading is rate-limited per address (HTTP 429); one reference actor makes ~1,612 calls for a
  100-job search because it opens each job page.
- Pay is shown on ~4 of 5 jobs, as text and numbers, with currency and period.

### Wellfound — browser-only, and hostile on purpose

Field notes from a 2026-10 browser-harness skill, consistent with everything else published:

- **Every** non-browser request 403s: `/jobs`, `/company/*`, `/sitemap.xml`, `/jobs.rss`, and
  `POST /graphql`. The old `api.angel.co` API is gone (404).
- Two anti-bot stacks at once: **DataDome** on page GETs, **Cloudflare bot management** on API POSTs,
  both TLS-fingerprint-bound — no cookie replay, no header trick.
- Rails + React + Apollo. `window.__APOLLO_STATE__`/`window.gon` instead of `__NEXT_DATA__`; GraphQL
  works only from inside a real browser session with the page's CSRF token.
- `robots.txt` disallows `?role=`, `?location=`, `?jobId=`, `?jobSlug=` — filtered search is a login
  wall. Job **detail** pages hit a sign-in modal; company overview pages mostly do not.

### Where this repo actually stands (measured 2026-11-30)

- Registry: **197 boards across 9 ATS** — Greenhouse 93, Ashby 32, Lever 21, Workable 18,
  SmartRecruiters 12, Teamtailor 9, SuccessFactors 8, Recruitee 3, **Workday 1**.
- Last scan: 24,299 off-market + 2,440 stale + 965 off-role filtered at ingest, 19 boards skipped as
  dead, 79 new identities.
- The Italian slice already sits on the ATSs we support: of 168 software postings, SuccessFactors 51,
  Workday 32, SmartRecruiters 27, Ashby 27, Greenhouse 17, Lever 14.

**Conclusion, and it is the same one as 2026-11-13.** Hiring.cafe's number is not 130K hand-written
scrapers, it is a *tenant universe* plus a geo filter. Three measurements say generic career-page
crawling is the wrong lever here: 1.3% of random untracked boards had a single relevant NL/IT/ES role;
132 non-ATS career pages produced **1** JSON-LD block and **0** software titles; and 112 of those 132
were SuccessFactors shells whose real inventory is in the API, not the HTML. So the leverage is
**more tenants of the ATSs already supported** — especially Workday and SuccessFactors, where 197
registered boards contain exactly **9** — plus a new universe (YC) that the ATS-first approach cannot
see at all.

## The tenant universe, measured (2026-11-30)

The question that started this: Vinted (NL) is not on the board, while hiring.cafe and Pinloop show it.
Answering it properly meant counting the tenants instead of guessing. Source: the cached JobHive
slices `.jobhopper/tmp-e2e/parquet/{greenhouse,lever,ashby,smartrecruiters,successfactors,workday}.parquet`
(1.6M rows total; snapshot ends 2026-10-31, so treat counts as a month-stale universe, not a live feed).
Software titles only, `country_iso IN ('IT','ES','NL')`, tenant recovered from each posting URL.

| ATS | NL/IT/ES software postings | distinct tenants | in our registry | coverage |
|---|---|---|---|---|
| SuccessFactors | 1,188 | 23 | 0 | **0%** |
| SmartRecruiters | 1,146 | 129 | 12 | 9% |
| Workday | 843 | 176 | 0 | **0%** |
| Greenhouse | 631 | 202 | 33 | 16% |
| Lever | 196 | 35 | 7 | 20% |
| Ashby | 194 | 40 | 14 | 35% |
| **total** | **4,198** | **605** | **66** | **11%** |

The board holds 197 boards and **~11% of the direct-source universe in its own three countries**. The
two ATSs holding 48% of the postings (SuccessFactors + Workday, 2,031) are almost entirely unregistered.

Two things the table does not say, and both matter:

- **The dataset only knows about ATSs.** It cannot see self-hosted career sites at all, which is why
  Vinted had to be checked by hand.
- **Vinted is not self-hosted in the way the earlier research assumed.** `careers.vinted.com` is a
  Next.js front end whose `__NEXT_DATA__` carries Greenhouse's own payload — `gh_jid` in every
  `absolute_url`, `first_published`, `updated_at`, `company_name`, `requisition_id`, and the
  `greenhouse.io/ai_opt_out_request/...` compliance links. **It is a Greenhouse board wearing a custom
  front end**, so the existing Greenhouse adapter already speaks its schema; only the board token is
  missing, and that is recoverable from the apply click. The earlier "career pages are hopeless"
  conclusion counted *HTML* shapes; it did not ask which ATS is behind them.
- A custom front end still costs one discovery step per company: the token is not in the list page, and
  `boards.greenhouse.io/vinted` is 404 (`vinted`, `vintedcareers`, `vinted-gmbh`, `vintedglobal`,
  `vintedcom` all 404 too). So this class needs a detection pass, not a crawl.

**What the numbers imply.** Going from 66 to ~600 tenants is a data import from slices already on disk,
not a discovery project — `ats_type` + `url` on every row gives the token (`tenant|shard|site` for
Workday, the feed host for SuccessFactors, the path slug for the other four). The cost moves to the
scanner (605 boards × a request each inside a 45-minute job) and to the judge (a 4× larger snapshot).



## Discovering the universe without a company list (2026-11-30)

The question: Vinted is one example — how do you find *every* company career page in the EU, startups
included, without maintaining a list to probe? Research, plus the probes run from this machine.

### Two families of answer, and they compose

**1. ATS-native enumeration** — ask the platform for its tenants. Free, exact, no fingerprinting.

| Source | What it gives | Status |
|---|---|---|
| `join.com/companies/sitemap.xml` | **6,376 companies** (one 1 MB XML, verified 200) | verified live |
| Workable "all customers" XML feed | every Workable customer's postings, no list needed | claimed by the reference project; the URL I tried (`apply.workable.com/workable.xml`) serves the app shell, so **unverified** |
| `jobs.workable.com/sitemap.xml` | 2,158 *search pages* (country × category), not companies | verified, not a tenant list |
| `api.smartrecruiters.com/v1/companies` | — | **404**, not public |
| Greenhouse / Lever / Ashby / Workday / SuccessFactors | no public directory at all | must come from family 2 |

**2. Domain-first discovery + ATS fingerprinting** — find domains that exist, then ask what is behind
them.

- **Common Crawl CDX is the proven method at this scale.** The reference implementation
  ([Riley-Dorrington/job-board-aggregator](https://github.com/Riley-Dorrington/job-board-aggregator),
  code MIT, data CC BY-NC) harvests *"CDX archives for URLs matching 20+ ATS domain patterns, extracts
  company slugs via regex, and deduplicates across multiple crawl snapshots"* and reports **~95,000
  unique company identifiers**. It then scrapes nine ATSs (Greenhouse, Lever, Ashby, BambooHR, iCIMS,
  Paylocity, Workday, Join, Workable) into 1M+ positions from 20,000+ companies. That is the closest
  published answer to "all of them".
- **Certificate Transparency** lists subdomains that were ever issued a certificate:
  `crt.sh/?q=careers.vinted.com&output=json` answers 200. Useful for `careers.` / `jobs.` hosts on a
  known company domain, one HTTP request per company, no crawl.
- **Wikidata** (property `P856`, official website) and Tranco/Majestic domain ranks give a *country-
  filtered company universe with domains* for free — the input family 2 needs, so it does not depend on
  Common Crawl having visited the right page.
- **Fingerprinting the careers page** is the cheap step that follows any domain: one GET, then look for
  `gh_jid` / `jobs.lever.co` / `ashbyhq.com` / `myworkdayjobs` / `successfactors` / `smartrecruiters` /
  `join.com` / `personio` in the HTML or `__NEXT_DATA__`. Vinted is exactly this case: a custom Next.js
  front end whose embedded payload is Greenhouse's own.

### The EU-specific correction

Our nine ATSs are **US-startup-shaped**. The ATSs that dominate EU mid-market hiring are mostly absent
from this repo: **Personio, Join, Recruitee, Teamtailor, Softgarden, concludis, rexx, HR-Manager,
arbeitsagentur**. The [freehire ingest conventions](https://github.com/strelov1/freehire) document
live-verified adapters and traps for all of those (plus `infojobs` for Spain, `jobs.ch`, `xing`,
`welcometothejungle`-class boards), which is strong evidence that each has a public API, RSS or
`__INIT__`/`__REACT_QUERY_STATE__` payload — i.e. reachable without a browser and without a company
list.

So "all companies in the EU" is not one query. It is:

```
universe (Common Crawl CDX + Wikidata/Tranco + ATS directories)
   -> careers URL per company (crt.sh / homepage links / sitemap)
   -> fingerprint -> ATS + tenant token
   -> one adapter from the per-ATS family (US ATSs already exist; EU ones to add)
   -> yield + 429 accounting decides who stays in the rotation
```

### What the published projects say about cost

From freehire's conventions, all measured on their fleet:

- A **429 must hold back the whole host**, not the request: the per-request `Retry-After` handling let
  ~1,500 Workable boards fail inside three minutes (18,520 refusals in two days) once the budget
  tripped.
- Per-platform concurrency is wildly uneven: Workday 50, Greenhouse/Lever/iCIMS 30, BambooHR 10,
  Ashby/Paylocity 5, Join 4 behind one 10 rps limiter.
- **"Board gone" is not a status code.** BambooHR redirects, Paycom serves a 200 with "Job board does
  not exist.", ApplicantPro serves a 200 with a disabled notice. A crawler that reads status codes
  records these as adapter bugs for months (92 boards sat gone for two months in their case).
- Most boards are **not full catalogues**: an adapter that caps pages must fail when it hits the cap
  rather than report success, or a sweep mass-closes live postings.

### Join measured: the directory is real, the yield is not (2026-11-30)

The plan put Join first because its sitemap is free and exact (6,376 companies). Probed live, 40-company
deterministic sample, ~1.5 req/s, one careers page per company for the numeric `companyId` then the
GraphQL `publicJobs` call (`src/joint spike: .jobhopper/tmp/join-yield.mjs`, output
`.jobhopper/tmp/join-yield.json`).

| measure | result |
|---|---|
| sampled | 40 companies |
| live boards (>=1 posting) | 34 (**85%**) |
| failed to resolve a companyId | 6 (15%) — HTTP 200 shells with no payload, not a regex miss |
| postings across those 34 boards | **105** (mean 3.1; 26 boards have 1-4) |
| boards needing a second page | 4 of 34 |
| first-page postings by country | Germany 69, Switzerland 6, France 5, **Spain 5**, **Italy 2**, **Netherlands 1**, Belgium 2 |
| software-titled postings | **3** (Germany 1, Belgium 2) |
| software in IT/ES/NL | **0** |

Extrapolated to all 6,376: ~16,800 postings, ~560 software, and — from a 3/90 software rate and a 9%
IT/ES/NL share — somewhere between 0 and ~50 postings in the three target countries. A full refresh
costs 6,376 careers-page fetches **plus** 6,376 GraphQL calls at 1.5 req/s, i.e. **~2.4 hours** of paced
requests, with no server-side country filter (`PublicJobsQueryInput` accepts only `companyId` and
`paginationPage`; `country`, `countryCode`, `location`, `search`, `query`, `cityId` are all rejected).

**Verdict: do not build a Join adapter for this market.** It is DACH/Swiss-SMB shaped, and ~50
target-country postings do not justify 12,752 paced requests per refresh. Keep the sitemap as a
once-a-quarter cross-check for German/Swiss roles if the market ever widens. This is the cheap
experiment doing its job: two hours of probing instead of two days of adapter work.

### Workday tenants measured, and a defect the probe exposed (2026-11-30)

Same method as Join: probe first, build second. 12 randomly picked tenants from the 176 in
`.jobhopper/tmp/tenants.json` (the tenant list derived from NL/IT/ES software postings).

| measure | result |
|---|---|
| tenants probed | 12 |
| live | **12 (100%)** |
| postings across them | **7,269** (mean 606/board, largest 2,000) |
| software in the first 20 of each | 47 |

Boards are ~200x the size of a Join board, so the scan cost is the problem, not the reach.

**Two platform quirks decide how it has to be fetched** (both measured on Abbott, 2026-11-30):

- **`appliedFacets` cannot be paginated.** `Location_Country` does narrow page 1 (2,000 -> 270 EU
  postings), but from `offset: 20` the board comes back *unfiltered* — England, the UK, "3 Locations" —
  and `total` turns 0, so any client that trusts `total` stops after two pages. The filter is real; the
  pagination under it is not.
- **`searchText` matches the location field and does paginate.** `searchText: "Netherlands"` reports
  total 62 and page 2 is still the Netherlands; `searchText: "remote"` returns postings whose
  `locationsText` literally reads "Germany - Remote" / "Portugal - Remote", which is exactly the EU
  remote signal needed.

So the adapter searches per country on big boards instead of walking them, and walks small ones whole
(under 200 postings), which is the only way to see "3 Locations" rows whose country the list hides.

**The defect.** `src/sources/workday.ts` sends `appliedFacets: {}` and stops at `MAX_LISTED = 300`
postings per board. On Abbott — 2,000 postings — that window contains **13** target-country postings
while the board holds **60 for the Netherlands alone** (plus Italy and Spain). So on any large tenant the
adapter silently misses ~78% of the roles the candidate could take, and `MAX_DETAILS = 25` then caps the
detail fetches on what remains. This affects the single Workday board already registered, too: it is not
a new-coverage issue, it is a live accuracy issue.

**Fixed and measured (local, 2026-11-30).** `src/sources/workday.ts` now searches IT/ES/NL plus
`remote` on big boards, walks small ones, interleaves the three country searches so one shared detail
budget is not spent in query order, and treats a failed page after the first as the end of the walk
(Workday dropped an HTTP/2 stream mid-probe and took a whole board with it).

| Abbott, same board | before | after |
|---|---|---|
| jobs returned | 12 (10 NL, 2 ES) | **34** (9 IT, 8 ES, 8 NL, 5 remote, DE 1, PT 1, PL 2) |
| target-country postings seen | 13 in the first 300 | 62 NL + 18 IT + 12 ES are all reachable |
| wall clock | 15 s | 44 s |

The remaining cap is deliberate: `MAX_DETAILS = 25` per board (plus 15 for the EU-remote lane), because a
detail request is the only way to turn a listing into a row and 176 tenants x 25 is already ~4,400
requests. Abbott has 62 Netherlands roles and the budget fetches 8 of them — coverage per board is now
spread across the three markets instead of exhausted on whichever search ran first.

## First tenant batch, and three blockers it exposed (2026-11-30)

Screened batch, 20 boards per ATS that had a posting from the last 3 days: **69 boards** (Workday 20,
SmartRecruiters 20, Greenhouse 15, Lever 7, Ashby 7). Registry 197 -> 267 boards. Full scan after:

| | before | after |
|---|---|---|
| boards | 197 | **267** |
| postings fetched | ~29,800 | **48,263** |
| rows in DB | 1,039 | **1,111** |
| snapshot rows | 969 | **1,041** |
| new rows | — | **+69** (+72 in the snapshot incl. Vinted) |

**The marginal yield per board is low, and the reason is the slices' age.** They end 2026-10-31, so the
`posted_at` of almost everything they reveal is now beyond the 30-day floor: `filtered out 41,147
off-market, 4,335 stale, 2,382 unrelated`. The 69 boards are a foundation that scans every 3 hours; the
rows arrive as new postings appear, not from the old snapshot. Attribution is thin and spread
(Mirantis 11, Salesforce 11, UST 7, NS 5, talan 4, DowJones 4, Bosch 4 ...).

### Blocker 1 — SuccessFactors feeds carry no dates (fixed for ISO codes, open for dates)

`successfactors.fetchCompany` returns `postedAt: null` for **every** row, because the `sitemal.xml` RSS
has no `pubDate`/`lastmod` at all. `isFresh(null)` is false, so **all 100 SF tenants are dropped at
ingest** — including the 8 already registered. The freshness screen accepted **0 of 24** SF boards for
that reason, not because they are dead (`jobs.werkenvoornederland.nl` alone lists 5,694 postings).

That is a policy question, not a bug to patch quietly: "missing date is stale" was written for feeds
that have dates. The 2026-11-15 retention work already keeps a row while its board still lists it
(`last_seen`), which is the honest signal for an undated source. Options: an `undated: true` capability
on the adapter (accept, stamp `first_seen`, let retention close it), or leave SF at zero coverage.

### Blocker 2 — ISO country codes in locations (fixed)

Feeds write `Amersfoort, NL, 3818 LN`, not `Netherlands`. The market gate only knew names and city
aliases, so 3,650 of that board's 5,694 rows were dropped as off-market. `COUNTRY_CODES` in
`src/market.ts` now accepts `IT/ES/NL` in a country-code position (comma-delimited, end of string, or
followed by a postcode), with tests pinning the false positives (`IT Support, London` stays out).

| same board | before | after |
|---|---|---|
| rows passing the gate | 1,619 / 5,694 | **5,688 / 5,694** |

### Blocker 3 — Vinted's token was in the payload all along (resolved)

`careers.vinted.com` is a Next.js front end over Greenhouse. Its `__NEXT_DATA__` `dataMap` keys —
`vinteden`, `vintedfr`, `vintedde`, `vintedes` — look like locales and are **the board tokens**.
`boards-api.greenhouse.io/v1/boards/vinteden/jobs` returns **206 jobs**; `vintedfr` 3, the other two 0.
Registered as `gh('Vinted', 'vinteden')`.

26 of the 206 are Netherlands (Amsterdam 27 + Breda 2 across the board), but only **3 reach the board**:
most are older than the 30-day floor or non-software (Carrier Sales Manager, Last Mile Manager). The 3
that land are exactly the right shape — *Lead Site Reliability Engineer, Object Storage*, *Senior Backend
Engineer, Buyer*, *Senior Site Reliability Engineer, Persistence* — all Amsterdam.

Also found: `Doctolib` (a pre-existing board) now answers 404 and should be retired.

### SuccessFactors, registered and measured (2026-11-30)

92 tenants were proposed from the slices; **88 served a feed** (4 returned 404) and are now registered.
Together they list **47,643 postings**. A 5-board sample measured the post-gate yield at **1.1%**
(12,899 fetched -> 142 kept): on a country-specific board the market gate is satisfied by almost
everything, and the role gate is what cuts.

| measure | before | after |
|---|---|---|
| boards | 267 | **354** |
| postings fetched per scan | 48,102 | **95,263** |
| DB rows | 1,074 | **1,378** |
| snapshot rows | 1,073 | **1,377** |
| SuccessFactors rows | 30 | **289** (Italy 46, Spain 108, Netherlands 132, other 3) |

**The 7 legacy tenants are unreachable, not mis-parsed.** Legacy Recruiting Management URLs carry the
tenant in `company=` (`career5.successfactors.eu/...&company=atlascopcop`), and the importer now folds that
back into a canonical career URL — but the endpoint answers **`text/html`** (a JavaScript portal shell),
not the XML the adapter expects. `atlascopco`, `boehringer`, `ericsson`, `serco`, `termaas` and two others
are therefore out until someone drives them through a browser. The token derivation is still the correct
one; the feed is what disappeared.

Also: the "145 custom-domain Greenhouse boards" I claimed earlier was wrong. Checking the slice, the
generic-path tokens (`careers`, `company`) were **2 rows**, not 145 — the other 143 are ordinary boards
whose tokens the dataset gives directly.

## The EU expansion, end to end (2026-11-30)

Four stages: register the SuccessFactors tenants, judge a bounded slice, make the Vinted-style
fingerprint reusable, then prove it. Nothing pushed — the numbers below are local.

| | start of the run | now |
|---|---|---|
| boards | 267 | **354** (+88 SuccessFactors, −1 dropped) |
| postings fetched per scan | 48,102 | **95,263** |
| rows in DB | 1,074 | **1,378** |
| rows in snapshot | 1,073 | **1,377** |
| SuccessFactors rows | 30 | **289** |
| fair | 351 | **359** |
| weak | 414 | **439** |
| no | 307 | **314** |
| unjudged | 1 | **265** |

Verdicts by market, after the location rule change and the SuccessFactors batch:

| market | rows | fair | weak | no | unjudged |
|---|---|---|---|---|---|
| Italy | 152 | **67** | 32 | 50 | 3 |
| Spain | 629 | **223** | 220 | 91 | 95 |
| Netherlands | 412 | **76** | 166 | 115 | 55 |
| other EU (remote only) | 131 | 34 | 30 | 67 | 0 |

**The judging was deliberately capped.** 305 rows arrived unjudged; a sample of 40 measured the mix at
roughly 9 fair / 24 weak / 7 no (~22% fair). Extrapolated over the remaining 265 that is about 60 more
fair for 265 calls and ~22 minutes — so the rest were left for `backfill`, which is the whole point of
the budget. (The sample was judged twice: the first run's verdicts lived only in the snapshot JSON, and a
`git checkout` before committing them discarded them. Re-running cost the same 40 calls and moved two
verdicts, which is the judge's own non-determinism showing.) Every scan now judges at most `JOBHOPPER_JUDGE_LIMIT` (default 20) rows and
says how many it deferred.

**What the fingerprint bought.** `src/discovery/fingerprint.ts` names the board behind a careers page —
explicit board URLs, Workday hosts, and Next.js `dataMap` keys (where `vinteden` was hiding). The
`dataMap` half is a guess, so it is marked `direct: false` and `scripts/fingerprint-careers.mjs` verifies
each candidate against the board API. On the real page it returns `vintedde` 0 jobs and `vinteden`
**206 jobs** — reproducing the original discovery. A bulk run still needs a careers-URL source: the
dataset carries board URLs, not company domains.

**Corrections to earlier claims in this file.** The "145 custom-domain Greenhouse boards" were **2 rows**
of generic tokens; the other 143 are ordinary boards the dataset names directly. The SuccessFactors
verdict also needed the gate fixed twice: ISO country codes (`Amersfoort, NL, 3818 LN` — 3,650 of 5,694
rows were being dropped on one board) and the absence of any date in the feed (all 100 tenants were
dropped as stale).

**Measured limits, not guesses.** Workday's `appliedFacets` cannot paginate (page 2 returns unfiltered
results and `total` turns 0), so boards are searched per country instead; a 2,000-posting board yields
~33 rows through a 40-detail budget. Join's directory was 85% live and produced 0 software postings in
IT/ES/NL, so it was not built.

### A capped board is kept, not guessed at (2026-11-30)

The first fix for "a capped board looks dead to the purge" refreshed `last_seen` for the whole board. That
was wrong in two ways: it made liveness mean "unchecked", and rows older than the ingest floor were still
purged as `stale`. Boards that stop at their own budget are now recorded in
`board_state(company, source, capped_at)`, and `purgeReason` keeps their rows outright:

| rule | normal board | capped board |
|---|---|---|
| off-market / off-role | deleted | deleted |
| judged or applied | kept | kept |
| not returned for 7 days | deleted (`unseen`) | **kept** |
| older than the 30-day floor | deleted (`stale`) | **kept** |

Only a judge verdict, an application, or a rule change removes them. Cleanup on the real DB after a capped
scan removed 0 rows and left Salesforce's 12 in place.

## The two discovery gaps: what the field does (2026-11-30)

Studied before building anything. Both gaps have known answers; the interesting part is the cost.

### Gap 1 — the board behind a client-side careers page

Our static fingerprint resolves a page only when the HTML already names the board. Measured on eight
real careers sites: **1 of 8** (`careers.vinted.com`, which server-renders its Greenhouse payload into
`__NEXT_DATA__`). Adyen, Elastic, Grafana, Sysdig, JetBrains and Kraken returned nothing.

The reference project ([freehire's source conventions](https://github.com/strelov1/freehire/blob/main/internal/ingest/sources/AGENT-REFERENCE.md))
runs what it calls **the Scrapling tier** for exactly this: a small service in front of the crawler with
two modes, `http` (one request carrying Chrome's TLS fingerprint, ~0.2–2 s) and `browser` (a stealth
Chromium navigation that also solves Cloudflare challenges, ~5–9 s, with the first page on a host paying
~110 s for the challenge). Two rules from that file are worth copying outright:

- **"Measure what is behind the wall before adding a provider."** Their `bayt` IT category passed **0 of
  33** titles through the tech classifier and `gulftalent` **5 of 400** — a source can cost a browser
  session and yield nothing.
- **A browser page is not free**: ~1–1.7 GB per live session on their crawl host.

**The cheap version works, and I measured it.** Rather than parse the DOM, watch the network: a board that
renders client-side must still *call* its ATS API. A Playwright request listener over three careers pages:

| careers page | static HTML | network traffic |
|---|---|---|
| careers.adyen.com | 0 | **`greenhouse:adyen`** |
| jobs.elastic.co | 0 | 0 — Elastic runs its own board, no ATS host contacted |
| grafana.com/about/careers | 0 | 0 — marketing page; 5 hosts total, no ATS among them |

So the technique is real and cheap (one navigation, no DOM scraping, no click-through), but it only fires
when the page actually loads an ATS. It is not universal, which is the argument for measuring per site
before adopting.

### Gap 2 — where careers URLs come from at scale

Four credible sources, cheapest first:

1. **The slices we already have.** They name **4,307 distinct Greenhouse tokens** alone (plus Lever, Ashby,
   SmartRecruiters, SuccessFactors), against the 107 Greenhouse boards we run. No new source is needed to
   *name* boards — only to decide which are worth a slot. This reframes the problem: the bottleneck is
   screening, not discovery.
2. **Wikidata `P856` (official website).** Structured, multilingual, free to query by SPARQL, and it gives
   the company domain — from which `careers.<domain>` / `<domain>/careers` is a guess. [Property talk:
   P856](https://www.wikidata.org/w/index.php?title=Property_talk:P856) confirms it is the canonical
   "official website" property. Good for the *company*, not for the careers page.
3. **Common Crawl's columnar index.** Queryable straight from DuckDB, which this repo already has:
   `SELECT url FROM read_parquet('https://data.commoncrawl.org/cc-index/table/cc-main/warc/crawl=CC-MAIN-*/subset=warc/*.parquet', hive_partitioning=1) WHERE url_host_tld = 'it' AND url LIKE '%/careers%'`
   ([ccrawl](https://github.com/tamnd/ccrawl-cli) wraps this, and prints the SQL when DuckDB is absent).
   It is a scan over billions of rows: free and offline, but heavy and best filtered hard by TLD and path.
4. **Certificate transparency via [crt.sh](https://trickest.com/tools/certsh-subdomains)** — cheap way to
   enumerate `careers.` / `jobs.` subdomains per domain, with the usual false-positive rate.

### Quality over quantity, as a rule

Their "measure before you adopt" and our own numbers agree: SuccessFactors yields **1.1%** post-gate
(12,899 fetched → 142 kept), Join's directory produced **0** software postings in IT/ES/NL from 40 live
boards, and Vinted has 32 Netherlands postings of which **3** survive the role and freshness gates. Volume
is cheap; yield is not.

So the order of work is: **screen, then register.** One public API call per board answers "how many
postings, how fresh, how many in-market" for the 4,307 tokens we can already name — roughly 25 minutes of
polite requests — and only the top tier earns a registry line. Careers-page fingerprinting is the
complement for companies the slices miss entirely (Vinted), not the main road.

### Screening the tenant universe by yield (2026-11-30)

`scripts/screen-boards.mjs` asks one cheap listing question per candidate — how many postings are live,
fresh, and in a market the candidate can take — and tiers the answer:

| tier | rule | boards |
|---|---|---|
| A | ≥3 fresh, in-market postings | 1 |
| B | 1–2 | 18 |
| C | 0 — silent, stale, or off-market | **281** |

323 unregistered candidates screened, 300 answered. **281 of 300 produce nothing reachable today.** That
is the coverage-vs-quantity answer in one line: the dataset names boards, it does not tell you which have
a job worth reading.

**A bug in the screen, caught by the data.** The first run used Greenhouse's `updated_at` and reported 4
tier-A and 26 tier-B boards. The adapter's own comment says `updated_at` is **not** a posting date — a
bulk edit rewrites a whole board to one timestamp — and it reads `first_published` instead. Sezzle is the
clean example: updated `2026-11-12`, first published `2026-10-02`. Re-screening on the right field moved
eight boards from "≥1 fresh" to zero, and they were removed from the registry again. A screen that reads a
different field than the adapter is not a screen, it is a guess with a table around it.

**What was registered.** 12 boards that survived both the corrected screen and a cost rule — no more than
50 postings scanned per reachable row, which excludes ING (605 postings for 1 row) and Envista (280 for 1)
while keeping `bvnk` (43 postings, 3 rows) and `seqera.io` (13 postings, 2 rows). Two candidates were
excluded by name for being referral/consulting shops rather than employers.

| | before | after |
|---|---|---|
| registry entries | 353 | **365** |
| DB rows | 1,378 | **1,397** |

The scan that followed fetched 96,046 postings for **19 new rows** — the eight dead boards contributed
zero, which is exactly the cost the screen exists to avoid.

### The browser finger­print, measured (2026-11-30)

`scripts/fingerprint-careers.mjs --browser` drives Chromium and watches the network instead of the DOM.
A page that renders its listings client-side still has to call its ATS, and that request names the board.

| careers page | static HTML | browser |
|---|---|---|
| careers.adyen.com | 0 | **`greenhouse:adyen` — 236 jobs** |
| jetbrains.com/careers/jobs | 0 | `greenhouse:jetbrains` — 2 jobs (matches the registry) |
| sysdig.com/careers | 0 | `lever:sysdig` — 33 jobs (matches the registry) |
| careers.vinted.com/jobs | `vintedde`, `vinteden` | same, via the markup fallback |
| jobs.elastic.co | 0 | 0 — Elastic runs its own board, no ATS host contacted |
| grafana.com/about/careers | 0 | 0 — marketing page, 64 requests, none ATS |
| kraken.com/careers | 0 | 0 — no ATS host in 91 requests |

**Static resolves 1 of 7; the browser resolves 3 of 7** (Adyen, JetBrains, Sysdig), plus Vinted through the
markup fallback. Two of the three reproduce tokens the dataset had already given us, which is the useful
part: it proves the extraction rather than just firing on something new. Three pages cost nothing because
they never contact an ATS at all.

Cost per page: one navigation, ~8 s, ~60–200 requests watched, no DOM parsing, no clicking. No session
ever mounted a Cloudflare challenge, so the heavier stealth tier the reference project needs was not
required here.

**What this does not solve.** A company that renders listings from its own backend (Elastic) or hides the
board behind an interaction (Kraken) stays invisible; and the browser cannot find a company whose careers
page you do not already know. That is Stage D's job.

### Careers URLs from Wikidata, measured (2026-11-30)

`scripts/probe-careers.mjs` takes company domains, probes `/careers`, `/jobs`, `/career`, `/jobs/all` and
the `careers.` subdomain, then fingerprints whatever answers with HTML.

**The query is the whole story.** Wikidata `P856` (official website) filtered only by country returns
governments and universities — `administracion.gob.es`, `barcelona.cat`, `xunta.gal`. Adding
`wdt:P31 wd:Q4830453` (business enterprise) returns employers: **500 rows, 467 distinct hosts** across
Italy, Spain and the Netherlands. Heavier shapes — `P31/P279*` subclass traversal, or a multi-kind `VALUES`
— return **HTTP 504** from the public endpoint; a single `P31` match is the shape that answers.

| step | result |
|---|---|
| domains probed | 60 |
| careers pages found | **31** (52%) |
| pages fingerprinted (browser) | 8 |
| boards named | 2 — `workday:ag\|wd3\|Airbus` and `app.teamtailor.com` |
| usable, new | **1** (Airbus) |
| false positive | `app.teamtailor.com` is Teamtailor's own app host, now denied |

**Airbus is a real find and a small one.** Its careers page names no ATS in HTML; the browser saw the
Workday CXS request. The board holds 2,000 postings — 499 Spain, 7 Italy, 1 Netherlands — but the scan
yielded **2 rows** (17 non-software, 3 stale). A big employer is not a big software employer.

So the honest rate is **one usable new board per eight fingerprinted pages**, on a sample of eight. That is
a real channel, not a firehose: at 467 domains it suggests a few dozen boards, not hundreds, and every one
still has to clear the yield screen before it earns a registry line.

**What the probe cannot do.** It only finds employers Wikidata already knows as enterprises with a website.
Startups below Wikidata's notability line, and companies whose careers page is a JavaScript app behind a
different path, are invisible to it — which is exactly the gap the slices fill from the other direction.

### What the reviews changed (2026-11-30)

Both reviewers were run as subagents on the discovery code and found defects that the happy-path runs
could not:

| finding | what it cost |
|---|---|
| `teamtailor`/`recruitee` matched the label *anywhere* in a URL | `cdn.teamtailor.com` became a "board"; now parsed from the hostname and denied |
| static Workday took the first path segment as the site | a CXS URL yielded `abbott\|wd5\|wday`; `wday`/`cxs` are rejected now |
| `probe-careers` accepted any 200 HTML as a careers page | a soft 404, a login wall and a `/careers` → `/` redirect all passed; it now checks the **final** URL path and the body |
| the browser probe left Chromium open on a throw | `page.close()` and `browser.close()` moved into `finally` |
| the browser probe covered 3 of 8 ATSs | the other five now say "unverified (no prober)" instead of implying the board was dead |
| `screen-boards` documented `--limit` but only read an env var | the "sample" silently screened everything |
| smartrecruiters read one page of 100, Workday one page of 20 | 50 of 84 reachable SR boards and 101 of 139 Workday boards were tiered from under 2% of their listing |
| Workday's `Posted 10 Days Ago` regex only matched single digits | 10–29-day-old postings were called stale inside a 30-day floor |
| `--no-sandbox` on untrusted pages | dropped: an unsandboxed renderer in this network namespace is an SSRF surface, not a convenience |

Re-screening with paging and the adapters' own date rules moved the tiers from **4 A / 26 B / 271 C** to
**1 A / 31 B / 269 C**: the extra tier-B boards were large SmartRecruiters and Workday tenants that the
single-page probe had been blind to. All 12 registered boards survived the corrected screen.

### The discovery workstream, end to end (2026-11-30)

Four stages, all measured, nothing pushed.

| | before | after |
|---|---|---|
| registry boards | 353 | **366** |
| DB rows | 1,378 | **1,399** |
| snapshot rows | 1,377 | **1,398** |
| unjudged | 265 | **286** (the 21 new rows, never judged) |

What each stage actually bought:

| stage | result |
|---|---|
| A — research | the field's answer documented: browser tier, "measure what is behind the wall first" |
| B — browser fingerprint | static resolves 1 of 7 careers pages, the browser 3 of 7 (Adyen 236 jobs; JetBrains and Sysdig reproduce known tokens) |
| C — yield screen | 323 candidates → 1 A / 31 B / 269 C; 12 boards registered, 8 removed after a date-field bug surfaced |
| D — careers URLs | 60 Wikidata domains → 31 careers pages → 8 fingerprinted → 1 usable new board (Airbus, 2 rows) |

**The number that matters is 269 of 323.** Four fifths of the boards the slices name produce nothing
reachable today. Discovery is cheap; yield is not, and every stage above is now gated on measuring it
before anything earns a registry line.

### YC and Wellfound, re-measured (2026-11-30)

Both notes above are **out of date**. Re-checked today with plain HTTP (no browser):

| | recorded 2026-11-10/12 | measured today |
|---|---|---|
| `ycombinator.com/jobs` | public, 1,500 companies, 6,316 jobs | 200, and the whole page is an **Inertia `data-page` payload** |
| `wellfound.com/jobs` | every non-browser request 403s, DataDome + Cloudflare | **200**, 250 KB, server-rendered job cards |
| `wellfound.com/jobs/<id>-<slug>` | sign-in modal | **200**, 130 KB, description block, no sign-in |

**YC is a clean adapter.** `data-page` carries `props.jobPostings` — 20 per page, `?page=N` paginates,
and each posting has `id`, `title`, `url`, `location`, `type`, `prettyRole`, `roleSpecificType`,
`salaryRange`, `equityRange`, `minExperience`, `visa`, `companyName`, `companyBatchName`,
`companyOneLiner`, `createdAt`, `lastActive`. `createdAt` is **relative text** ("22 days", "over 1 year"),
so it needs the same treatment as Workday's `postedOn`. Page 2 already shows "over 1 year", which matches
the earlier finding that most YC postings are stale — the 30-day floor, not the crawl, is what keeps the
volume sane.

**Wellfound is readable but should be treated as listing-plus-detail with care.** `robots.txt` disallows
filter parameters (`?role=`, `?location=`, `?jobId=`, `?jobSlug=`, `?preview=`) and `/_jobs/`, but allows
`/jobs` and `/jobs/<id>-<slug>`. Three consecutive listing pages and a detail page all answered 200 at one
request per second; the earlier 403 wall has lifted, at least for this egress, and DataDome can come back
without notice. The honest reading: usable now, not something to put on a 3-hour cron without a fallback.

**What that means for the plan.** Both are *whole-market* sources in the existing `fetchAll()` shape, not
per-company boards. YC is the better first adapter: structured JSON, no HTML parsing, a date to filter on,
and 1,500 hiring companies behind it. Wellfound adds volume but its stability is a live question, so it
wants a probe-and-degrade wrapper rather than an unconditional fetch.

### Y Combinator is not a source a plain client can read (2026-12-02)

The note above says "1,500 hiring companies, 6,316 open jobs, all readable without login". That is **not
true for an HTTP client**, and the measurement is unambiguous.

`ycombinator.com/jobs` renders an Inertia `data-page` payload with `props.jobPostings`, 20 per page — and
**every page is a reshuffle of the same 34 postings**:

| sample | raw postings | unique by id | unique by url | unique by title+company+location |
|---|---|---|---|---|
| 10 pages | 200 | **34** | **34** | **34** |
| 80 pages | 1,600 | **34** | — | — |

Uniqueness saturates by page 5 (20, 28, 33, 33, 34) and a session cookie changes nothing — no cookie is
even issued. The ordering is not by date either: page 1 opens with a posting "almost 4 years" old, page 10
with "3 months". So the earlier "newest-first paging works" assumption is false, and there is no cutoff to
stop at.

Of those 34 postings, against this repo's gates: **1 in-market** (`Barcelona, CT, ES`, marked "over 1
year"), **2 fresh** (`IN / Remote (IN)`, `San Francisco / Remote (US)`), and **0 both**. There is no row
here worth a registry entry, let alone a cron.

The other doors are shut too:

| route | result |
|---|---|
| `ycombinator.com/companies` | client-side search; payload carries only `env` and `currentBatch` |
| `ycombinator.com/api/jobs`, `/jobs.json`, `/companies.json` | 404 |
| `workatastartup.com/jobs`, `/companies` | **406 Not Acceptable**, 0 bytes |
| query filters (`?locations=`, `?role=`) | ignored — the same 20 postings come back |

**Decision: do not build the YC adapter.** It would be a request burner with a zero numerator, the same
verdict Join earned. Doing YC meaningfully needs their private job API or a browser session that solves
whatever `workatastartup.com` is refusing — a maintenance tax for a board whose EU-and-fresh intersection
is empty. If YC companies matter later, the productive route is the *directory as a seed* (company
domains) feeding the careers fingerprint, not their job listing.

### Wellfound, measured the same way (2026-12-02)

The listing is reachable, but `?page=N` is ignored there too: three pages returned **48–49 links each and
49 unique in total**, so a plain client sees one fixed page, not a catalogue. What that page does have is
recency — the cards carry relative dates from "2 days ago" to "3 weeks ago" — and detail pages answer 200
with a description and no sign-in wall.

The fit is the problem. The listing cards carry **no location**, so it has to be read from the detail page,
and a sample of ten detail pages returned **0 in-market**: San Rafael, Chicago, Nashville, Sacramento,
Atlanta, and stealth startups with no stated location. Wellfound's audience is US-first, and its EU slice
is not on the first page.

**Verdict: neither YC nor Wellfound is worth an adapter for this market right now.**

| | readable | postings a plain client can see | in-market |
|---|---|---|---|
| YC | yes | 34 unique, fixed | 1, a year old |
| Wellfound | yes | 49 unique, fixed, fresh | 0 of 10 sampled |

Both would need a browser session to page past the first screen, and both are US-shaped. The honest
conclusion after measuring three "obvious" sources (Join, YC, Wellfound) is that the productive road is the
one already built: tenant slices → yield screen → careers fingerprint, not the famous directories.

### YC and Wellfound are now sources (2026-12-02)

Both were built despite the earlier "cancelled" verdict, because the candidate's scope changed: US remote
roles open to EU citizens are now in scope, which is exactly what both boards carry. The adapters are
honest about how little they can see.

| | adapter | requests/run | what it can see |
|---|---|---|---|
| YC | `src/sources/ycombinator.ts` | ~3 (stops when a page adds nothing) | the same 34 unique postings |
| Wellfound | `src/sources/wellfound.ts` | 1 + one per role-matching card (≤25) | the latest 49 cards, details via JSON-LD |

**Gate change.** `isRemoteEligible` now accepts a remote posting placed in the US as well as in the EU —
`mentionsUs()` reads an uppercase `US` token, `United States`/`USA`, major US hubs, or a `, TX`-style state
code (with `IN` deliberately excluded: it is India more often than Indiana in these feeds). On-site US
stays out, because the marker is what separates the two. The judge decides EU eligibility from the
description, per the profile's "if it is silent, keep it and put the ambiguity in gaps".

**Measured 2-day scan** (`scan -a --days 2`, the window added for this): 94,850 postings fetched,
**1 new row**, 74,009 off-market, 8,152 stale, 12,262 off-role, 18 quick-judged of which 17 rejected.

| source | rows |
|---|---|
| wellfound | **1** — Senior QA Engineer, AI & Automation · QAtory · Miami, Florida, US · Remote · posted today |
| ycombinator | **0** — its two fresh postings were `IN / Remote (IN)` and a 30-day-old SF/US role |

So Wellfound earns its line, and YC does not yet: inside a 2-day window there is nothing fresh enough in a
market the candidate can take. It stays wired because it costs ~3 requests and will catch a US-remote role
the moment one appears.

### What the review pair found in the US-remote gate (2026-12-02)

Both reviewers ran on the feature and the first version was wrong in ways the happy path hid:

| finding | consequence | fix |
|---|---|---|
| `US_STATE_CODE` matched `, CA`, `, IL`, `, ID`, `, CO`… | those are **Canada, Israel, Indonesia, Colombia** — remote rows from four continents were admitted as "US remote" | deleted; only an explicit `US` / `United States` / `USA` / `U.S.` token counts now |
| the `US` token was case-insensitive | the pronoun matched: `"Async; join us anywhere"` → US | case-sensitive token |
| Wellfound pre-filtered slugs through `isRelevantRole` | `react-developer`, `swe`, `solutions-architect`, `founding-engineer` were dropped **before** their detail was fetched — silently | a broad keyword pre-hint; ingest still applies the real gate |
| `--days` wider than 30 wrote rows `cleanup` deletes as stale; narrower than 30 froze `last_seen` so `cleanup` later deleted live rows as `unseen` | a 45-day run could delete its own output, a 2-day run could delete rows it never looked at | window clamped to `[1, MAX_JOB_AGE_DAYS]`, and `PARTIAL_SOURCES` rows are never purged for silence |
| YC's `createdAt` had no sub-day handling | `today`, `yesterday`, `5 hours` all parsed to `null` → the freshest postings were counted stale | parsed |
| YC's entity decode ran one pass | a double-escaped payload threw and `fetchAll` returned `[]` with no error — a silent zero | decode to a fixpoint |
| a failing page 2 threw away page 1's postings | partial loss on a flaky page | page 1 failing throws, later pages break and keep what was read |

**Final 2-day run on the fixed code**: 94,861 postings fetched, 0 new (the first run had already inserted them), 74,245 off-market, 8,041 stale, 12,165 off-role, 4 quick-judged and 4 rejected. The board now carries **4 Wellfound rows**, all US remote:

| company | role | location |
|---|---|---|
| QAtory | Senior QA Engineer, AI & Automation | Miami, Florida |
| AG Coders | Lead Data Platform Engineer (Databricks) | Wyoming |
| Ligatrix | Data Engineer (Contract, Remote US) | Sheridan, Wyoming |
| RoomRounds | Independent Account Executive | New York |

YC still contributes zero: inside a two-day window its only fresh postings were India-remote.

## The hiring.cafe search study: a board-discovery routine (2026-12-10)

Searching their index while logged in, reading only result lists and company links (never apply or save), is a repeatable way to find boards we lack.

**Routine.** (1) Run a search in a visible browser; the state is in the URL as `searchState=<json>` (location type, workplace types, `searchQuery`). (2) Click the numbered page links, not a "more" button: the cap is 10 pages of about 40 jobs, so one search yields at most about 400. (3) Read the company domain from each card's `/org/<domain>` link (walk up the card's parents to find it). (4) Drop domains whose name is already in `DEFAULT_COMPANIES`. (5) `scripts/probe-careers.mjs --hosts` to find the careers page, with `OUT` pointed at a scratch file so the committed export is not overwritten. (6) `scripts/fingerprint-careers.mjs` to name the ATS and token; pages that load their board client-side need `--browser`. (7) `boardStatus` (`src/sources/verify.ts`) for each pair, which answers null when the board is live; reject any whose token does not resemble the company (Gcore resolved to `ni`, National Instruments). (8) Register, run the tests, commit.

**Measured.**

| Search | Their jobs | New companies vs earlier searches |
|---|---|---|
| software engineer, remote Europe | 3,749 | first pass |
| software engineer, Italy | 1,000+ | 79% |
| software engineer, Spain | | 57% |
| AI engineer, Europe | | 46% |
| TypeScript, Europe | | 28% |
| SRE / observability / Node.js, Europe | | 15-26% |

- Role keywords over Europe-remote saturate quickly; country searches (Italy, Spain) keep producing. Italian-language and Netherlands passes are untried.
- Funnel: 1,092 companies in the first eight searches, 7% already ours; 864 new domains probed gave 320 careers pages, 96 board references, 55 live. A second set of eight searches gave 493 more domains, 163 careers pages, 42 live. A browser pass over pages with no static ATS gave 18 more.
- 133 boards registered in four batches (registry 532). About 220 careers pages stay unidentified.
- Custom careers sites with no ATS: of 34, only 2 expose job pages through a sitemap with JobPosting JSON-LD. A generic reader is not worth building; add such companies one at a time.
- Their public tracker (7,261 submissions) shows their rules: agencies, consulting shops, non-English boards and boards with no per-job URL are rejected, and many non-US employers are deferred. Their European coverage is thin by design.

## HiringCafe's own AI-search digest vs this board (2026-12-12)

Experiment: the 41 offers HiringCafe's Talent Agent returned for a software-engineer search (35 companies,
posted 2026-12-09 to 12-12), plus the 86 "related" roles its page prefetched (127 hydrated, 129 unique with
overlap). The page's private JSON (`/api/ai-search/hydrate-jobs`) carries, per job, `source` and
`board_token` — the ATS and tenant the role was crawled from — which is the exact thing needed to grow the
board registry. Raw capture stays local (`.jobhopper/tmp/hiringcafe-12-12.json`, gitignored).

**What the 41 were.** 24 sit on ATSs this repo has an adapter for (Greenhouse 9, Ashby 3, Workable, Recruitee,
BambooHR 3, SmartRecruiters 2, Workday 3, SuccessFactors 2, ...); 7 are on boards already registered; the
rest are JOIN (3), Zoho Recruit (2), BetterTeam (3, all Turing), Phenom (2), Avature, iCIMS, Rippling,
Deel, CSOD, Spark Hire, one custom careers page (`adhoc`) — **no adapter**. Only **7 of 41 (17%)** came from a board we
already scan. HiringCafe's edge is not better matching, it is reach: the same employers' roles, found on
tenants we never registered.

**Fit (read by hand against the profile).** Roughly **15 of 41** deserve a look and **~12** are clear misses of ours (Nebius, Canonical SRE, EDB forward-deployed, Whalar and Septeo DevOps, Weflow platform, voize and Gilytics backend, Docebo product engineer, SimScale ...). The rest are junior-wrong, non-EU-eligible, or Turing marketplace contracts.

**Why we missed them — three different causes, only one is "not registered".**

1. **Unregistered board (the biggest).** 99 of 129 jobs pass our market+role gate on HiringCafe's own
   fields; **24 of those 99 are on boards we scan, 75 are not**. Unregistered boards with an adapter that
   would yield roles today (live probe, current gates): Nebius 11, ClickHouse 15, Kraken/payward 12,
   voize 5, Alpaca 3, Deblock 3, OrderYoyo 2, EDB 1, Whalar 1, SaaS Group 1, Lucanet 1, Searoutes 1.
   (SmartRecruiters/BambooHR boards — Septeo, MDOTM, Corastone — need the adapter's different return shape
   in the probe script; not measured yet.)
2. **Gate: "Home based".** Canonical writes remote as `Home based - EMEA`; `REMOTE_MARKER` had no such
   term, so all 320 Canonical rows (Senior SRE Public Cloud, posted the day before) were dropped as
   "no remote marker". Fixed in `src/market.ts` with a unit test.
3. **Gate: title keywords.** `isRelevantRole` is a keyword list, deliberately without bare "engineer"/"developer".
   It rejected "Senior Product Engineer I - Node & Angular" (Docebo, a registered board), "Senior Database
   Reliability Engineer", "Senior DevOp's Engineer" (typo) and "Senior Java Developer". Added `product engineer`,
   `reliability engineer`, `devop's` and `<language> developer|engineer` (one regex, `LANGUAGE_ROLE`, with a
   plant-job exclusion for mechanical/manufacturing/maintenance). Against 2,625 live rows from 8 mostly
   software boards the additions admitted genuine roles (Java/Golang/Python engineers, Langfuse product
   engineers). Rows the old gate already dropped (Canonical's 320) return only on the next scan or backfill.

For the 24 jobs on boards we already scan, the adapter returns the role and every gate passes; those absent from the snapshot are waiting for the judge (~20 new rows per scan): backlog, not recall.

**Decisions**

1. Registering boards is the lever: add the unregistered, adapter-supported boards above that the probe
   shows fresh in-market roles for (Nebius, ClickHouse, Kraken, voize, Alpaca, EDB, Whalar, ...),
   then re-measure with a second digest. Each new board costs judge calls.
2. Add adapters only where several offers share an ATS we lack: **JOIN** (3 of 41, 7 of 99 unregistered)
   has a public JSON API and is the best next one; Zoho Recruit and BetterTeam are small.
3. Aggregator-style tenants (Turing on BetterTeam) are marketplace rows, not employer postings: skip.
4. HiringCafe's `source_and_board_token` field makes its digest a free **discovery feed**: capture the saved-search response and diff its `(source, board_token)` pairs against the registry.

## HiringCafe board harvest (2026-12-12)

Method. HiringCafe's classic search page loads its results from `/_next/data/<build>/classic.json?searchState=<json>&page=N`
(page 0 to 9, the site stops at page 10, about 40-90 jobs a page). Every hit names the ATS (`source`) and tenant
(`board_token`) it was crawled from, which is the registry key. Harvest: 20 wordings (software/backend/full stack
engineer and developer, devops, SRE, platform, cloud, infrastructure, forward deployed, Java/Python/TypeScript/Go
developer, Italian/Spanish/Dutch titles) x four scopes (Netherlands, Netherlands+Remote, Spain, Italy), random 1-3.6 s
pauses: **202 requests, 4,002 unique jobs (4,174 with the earlier captures), 1,630 boards**. The last queries hit
HTTP 429 (40 requests, mostly "backend developer" in every scope), so those wordings are under-sampled; re-run them
slower before treating the board list as closed.

Funnel (our own gates and adapters, run live):

| Step | Boards |
|---|---|
| Boards seen | 1,630 |
| Already registered | 144 |
| Unregistered with >= 1 role passing market+role+freshness on HiringCafe's data | ~330 |
| On an ATS we have an adapter for (probed live) | 230 (26 probe errors: Workable and Teamtailor rate limits, one dead Lever token) |
| With >= 1 role we want after the profile filter (no data, security, QA, mobile, .NET, management, junior, consulting, ERP) | **139 boards, 242 roles** |
| Tier A (>= 3 wanted roles) | **17 boards, 89 roles** |
| Tier B (1-2 wanted roles) | 122 boards, 153 roles (31 with 2, 91 with 1) |

Tier A: ClickHouse 15, Payward/Kraken 12, Nebius 10, Alan 6, DPG Media 4, Logicalis Spain 4, NICE 4, Cito 4, Aircall 4,
3Y Health 4, Preply 4, voize 3, Alpaca 3, ML6 3, Leyton 3, Proton 3, Musixmatch 3. Employer class is almost all
`direct_employer` (136 of 139); two consulting shops (Leyton, Arηs) and one recruiting agency show up and are
worth dropping.

Where the rest is. Unsupported ATSs among the gate-passing boards (boards / roles): Workday 70 / 122, SuccessFactors
44 / 88 (both have adapters, but need the tenant+site token the harvest does not carry), custom career pages 33 / 56,
Phenom 19 / 33, Avature 7 / 20, Factorial 13 / 20, JOIN 13 / 15, Talentbrew 11 / 13. No single missing ATS is large;
Workday and SuccessFactors tokens are the biggest pool and would need the host+site recovered from `apply_url`.

Caveats. "Wanted" is a title filter, not a verdict: the judge still decides, and US-remote rows (NICE, ClickHouse) pass the
market gate and are only kept when the posting is EU-eligible. 429s and the unmeasured Workable/Teamtailor boards mean
this is a floor.

## JOIN adapter (2026-12-13)

The 2026-11-30 study said not to build a JOIN adapter for the whole directory (about 50 target-country roles across 6,376 companies). This adapter is for the 13 boards the HiringCafe harvest found, registered one by one, so no sitemap crawl is involved.

- **How it reads JOIN.** The old GraphQL call no longer works for us. A company's careers page embeds its postings as JSON (`island-page-data`), five to a page (`?page=N`), and each posting page embeds the description and the posting date. The listing often has no date, so postings that pass the location and role checks are opened and dated there. Pauses of 400 ms between requests keep under the platform's shared rate limit.
- **Yield today.** 13 boards, 6 roles passing the market gate on 5 boards. SimScale and Shopfully were already scanned through Greenhouse. Judged: Weflow's Senior Platform Engineer is strong; Akdo and Newtone.ai are weak.
- **Registered:** Weflow, plus 10 boards as a watch list to review by 2027-01-09. JOIN is a small source; it is worth the adapter only because boards are added one by one.

## HiringCafe boards: measured yield and the watch list (2026-12-12)

Registering a board costs judge calls, so each batch was scanned into an isolated database and every role judged before the board was kept.

| Batch | Boards scanned | Roles judged | Strong or fair | Kept |
|---|---|---|---|---|
| 1 (tier A, 3+ wanted roles) | 15 | 89 | 40 (45%) | 10 |
| 2 (tier B, 2 wanted roles) | 28 | 59 | 21 (36%) | 14 |

For comparison, 19% of the existing board is strong or fair. Both batches beat that, so board-level harvesting from HiringCafe pays off.

- **Workable pagination.** The v3 jobs list returns ten rows per request. Following `nextPage` took the 18 registered boards from 154 rows to 863. No new row passes the gates there (mostly non-EU), but a board is no longer silently truncated.
- **A verdict is a snapshot.** A board with no strong or fair role today can post one next week. The 16 boards that had none (NICE, Aircall, voize, Proton, Musixmatch and 11 from batch 2) were registered anyway as a **watch list**, with a review date of 2027-01-09. At the review, run `jobhopper boards`, list the strong and fair roles each watch-list board produced, and drop the ones with none.
- **Not done:** batch 3 (about 91 boards with a single wanted role; register only the profile-like ones); a slower re-run of the rate-limited `backend developer` queries; an adapter for JOIN; recovering Workday and SuccessFactors tenant tokens from `apply_url`.

### Batch 3: single-role boards, picked by title (2026-12-17)

42 of the 91 boards with one wanted role were picked by title (senior backend, platform, SRE, DevOps, full-stack at direct employers; no junior, .NET-only, consulting or non-software roles) and scanned in an isolated database with every role judged.

| Boards scanned | Roles judged | Strong or fair | Kept |
|---|---|---|---|
| 42 | 46 | 24 (52%: 5 strong, 19 fair) | 22 |

Picking by title lifted the rate from 36% (batch 2) to 52%, so a title filter is worth doing before a batch. The 20 boards with no strong or fair role (6 had no role passing the gate at scan time) were registered as a second watch list with the same review date, 2027-01-09. The other 49 single-role boards were not picked (junior, .NET, consulting, non-software) and stay unregistered.

### Workday boards from the HiringCafe harvest (2026-12-17)

HiringCafe's Workday board tokens are `tenant-shard-site` (for example `rakuten-wd1-rakuteneurope`), so all 70 split into the `tenant|shard|site` our adapter wants. 13 were already registered. The other 57 were probed live with the existing adapter: no errors, 35 boards with a role passing the market gate (65 roles; 43 boards stopped at the adapter's detail budget, so these are lower bounds).

23 were picked by title and measured by an isolated scan with every role judged:

| Boards scanned | Roles judged | Strong | Fair | Kept |
|---|---|---|---|---|
| 23 | 49 | 0 | 10 (20%) | 8 |

That is no better than the existing board (19% strong or fair) and far below the ATS batches (36 to 52%): large employers post many roles that the judge rejects. The 8 boards with a fair role are registered; the 15 without are not watch-listed. SuccessFactors tokens are `eu_<instance>` with no careers host, so those 44 boards cannot be registered from the harvest alone.

### SuccessFactors and the second HiringCafe re-run (2026-12-17)

The first harvest hit HiringCafe's rate limit 40 times and did not keep apply links. A slower re-run (18 wordings x 4 scopes, up to 10 pages each, random 1.5 to 4 s pauses, 30 to 60 s backoff: 343 requests, 19 backoffs, none skipped) found 5,930 unique jobs, against 4,002, and kept each job's `apply_host`.

- **SuccessFactors boards: 44 became 180.** 152 of them have their own careers domain, and the host from the apply link is exactly the token our adapter wants (`sf(name, host)`). The other 28 sit on shared datacenter hosts (`career5.successfactors.eu`), which only answer with a JavaScript shell, so they stay out of reach.
- **Probed live:** 106 hosts answered (40 were already registered; 6 errors). SuccessFactors feeds carry no posting dates, so the market gate has to be applied to location and role only: 468 roles on 68 boards pass that.
- **Measured:** 53 boards picked by title (public sector and consulting left out), up to 6 roles per board judged: 78 roles, 0 strong, 9 fair (12%). That is below the existing board (19%), and the 20 SuccessFactors boards we already scan hold 72 roles, all weak. Employers on SuccessFactors are mostly large corporates, industrial firms and public bodies, which is the wrong pool for this profile.
- **Registered:** only the 4 boards with a fair role (Allseas, CNH Industrial, SIX Group, Schiphol). No watch list.
- **Lesson for the next re-run:** probe an ATS with the gate it is scanned with (undated sources skip the freshness check), or the probe reports zero.

### Batch 4: boards the second re-run found on supported ATSs (2026-12-17)

The slower HiringCafe re-run (see the SuccessFactors section) left 79 unregistered boards on ATSs we already read that had at least one role passing the gate. Probed live: 5 errors, 46 boards with a wanted role (60 roles), 35 direct employers picked by title (no PHP, .NET, security, student or teaching roles).

- **Measured** with an isolated scan, every role judged: 54 roles, **3 strong, 16 fair (35%)**. That is below batch 3 (52%) and above the Workday and SuccessFactors batches (20% and 12%): the newer a board's ATS is, the better the pool.
- **Registered:** 18 boards with a strong or fair role. The other 17 are on a watch list with review date 2027-01-09 (`jobhopper boards`).
- Remaining unregistered boards with a passing role sit on ATSs without an adapter (Workday leftovers, iCIMS, Phenom, Talentbrew, Eightfold, Oracle Cloud, Factorial, Avature): each needs its own adapter, so they are a separate decision.

### Factorial adapter (2026-12-17)

Factorial (factorialhr) careers pages are server-rendered: one page per company lists every open role (city, remote flag, contract type), and each posting has its own page. The token is the board's host (`excelia.factorial.es`), which the HiringCafe apply link gives.

- **No posting dates and no country.** The source is undated (see `UNDATED_SOURCES`), so the freshness check cannot run and liveness closes stale rows instead. A remote role takes the host's country (`.es`, `.it`, ...); an on-site role keeps its city alone, because the host says where the company sits and not where the office is. The market gate only knows major cities, so roles in small towns are missed.
- **Measured:** 56 roles judged: 0 strong, 8 fair (**14%**), below the board's 19% and Workday's 20%. Small Spanish and Italian employers were the hoped-for better pool; the sample does not show it.
- **Registered:** the 6 boards with a fair role (Frontiere, OT Consulting, North, Playtomic, h&k, Qatium). No watch list.
- **Decision:** the first adapter batch landed below 20%, so no further adapters (Phenom, Talentbrew, Oracle Cloud) are built on spec.
- **Known gaps (recorded, not fixed):** detail pages are re-fetched on every scan (up to 40 a board, as JOIN does); a role in a small town the gate does not know is missed; the listing's `sleep` and headers duplicate `join.ts`.

### Batch 5: companies a personalised Hiring.cafe agent matched (2026-12-17)

A logged-in Hiring.cafe talent-agent view (read-only; nothing stored beyond local scratch files) listed 38 jobs at 30 companies. Checked against our registry by platform and board token:

- 3 already in our snapshot, 9 on boards we register, **13 on a platform we read but not registered**, 8 on platforms without an adapter (Betterteam, Spark Hire, a custom site, iCIMS, Deel, Oracle Cloud, Phenom).
- Of the 13, 11 were registered for a measured batch (HRM Group sits on its own Teamtailor domain; 1KOMMA5 is already scanned through Personio). 10 roles passed the gate: **1 strong, 2 fair (30%)**, 4 weak, 3 rejected. Most of the agent's matches sit outside our market on purpose: its filter is "Italy or Remote Europe", ours is NL, IT and ES plus EU-remote.
- **Registered:** 3 boards with a strong or fair role (Joko, Principal 33, Genesys); 7 more on a watch list for 2027-01-09. Cassa Depositi e Prestiti is left out (its SuccessFactors feed does not load).
- **Gaps recorded, not fixed:**
  - Hiring.cafe dates a re-posted role by the repost; we date by the original posting. wealthAPI (JOIN created 2022) and 1KOMMA5 (July) show as 2 to 3 days old there and are stale here.
  - A role first posted 8 days ago (GitLab) was past the 7-day judge window, so it was stored but never judged. Fixed below: the window is 14 days.
  - A remote role whose location is only "EMEA" or whose title says "(100% Remote)" was not recognised as EU-remote. Fixed below.
  - The agent's picks are a cheap source of new boards: each run is worth repeating when the profile or the harvest changes.

### The preference-matched harvest and batch 6 (2026-12-17)

A third Hiring.cafe harvest ran each of the owner's work-type preferences as its own search, so each gets its own result cap (about 400): Italy hybrid, Italy remote, Spain remote, and Netherlands onsite, hybrid and remote, across 20 wordings (440 requests, 20 backoffs, none skipped). It returned 4,425 jobs; 858 were new against the two earlier harvests, on 526 boards.

- **Saturated:** only 10 of those boards were on a supported platform, unregistered, never probed and had a role passing the gate; 3 had a software-looking title. The supported-platform pool from Hiring.cafe's search is close to exhausted.
- **Measured:** 3 roles judged: 2 fair, 1 rejected. Registered: Strukton Nederland and Marktlink Capital; WorkMotion is on the watch list (2027-01-09).
- **Per-preference view of all harvests (2,805 jobs in the matrix, about 560 passing our gate):** 32% sit on boards we register, 46% on a supported platform but an unregistered board (many measured and left out as weak fits), 22% on platforms without an adapter. Spain remote is best covered (70 of 146), Italy the thinnest (18 of 102).
- **Where the remaining upside is:** platforms without an adapter (Workday leftovers, Phenom, iCIMS, Oracle Cloud, Talentbrew, Avature, Betterteam), the re-posted-date gap, and the judge window; not more of the same searches.

### The re-posted-date gap, measured and fixed for JOIN (2026-12-17)

248 roles Hiring.cafe shows as posted in the last 14 days on 130 boards we register, compared with the live boards: 212 agree with our dates (within 3 days), 6 differ, **6 are repost gaps** (we call them stale, Hiring.cafe calls them fresh), 22 are gone since, 1 board errored. Five of the six are JOIN boards, one is Personio.

- **Cause:** a re-posted JOIN posting keeps its creation date for years (2022, 2023 on live roles); its posting page also has an `updatedAt`, which moves. JOIN postings are now dated by the later of the two (an older, unreadable or future update never wins), and every row that passes the location and role checks is opened, because the listing's date is the creation date. Cost: up to 30 posting pages a board, as before.
- **Not fixed:** Personio gives only a creation date (1 case); an edited old posting also looks fresh (the same trade-off Hiring.cafe makes).

### The judge window, 7 to 14 days (2026-12-17)

A full isolated scan of 708 boards, seeded from the snapshot as CI does and with judging off, left 1,468 stored roles; 95 unjudged ones were 8 to 14 days old (45 boards; GitLab 12, Payward 11, Coinbase 7), 190 were 15 to 30 days old and 84 were 0 to 7 days old (waiting behind the 20-calls-a-scan limit). 41% of recent roles on registered boards were 8 to 14 days old by our own date, so a 7-day window hid them.

- **Change:** `JUDGE_MAX_AGE_DAYS` is 14. One-time cost about 95 judge calls, about 5 scans at the limit of 20; afterwards only roles first seen at 8 to 14 days old (a new board, a late arrival), a handful per scan.
- **Not done:** 30 days would add about 190 mostly stale roles.

### Region-only and title-only remote roles (2026-12-17)

The market gate required a remote marker in the location or the board's workplace type. Two common shapes had none: a location that is only a region ("EMEA", "Europe", "EU"; Remote People) and a title that carries the arrangement ("... (100% Remote)"; Powerprozesse, Docplanner, Tether).

- **Region-only location** is remote by nature (no office is there) unless the board labels the role on-site or hybrid; "EMEA, Dubai", "Europe or" and "APAC" are not region-only.
- **Title marker** counts only as a stated arrangement (`(Remote)`, `- Remote`, `100% remote`, `fully remote`), never as the bare word ("Remote Sensing Engineer"), never as a negation or mix ("Non-Remote", "Hybrid/Remote"), never over the board's own on-site or hybrid label, and never supplies the geography: the location must still be in the EU or US.
- The title is an optional third argument of `isMarketEligible`/`isRemoteEligible`, passed at every call site (scan, purge, snapshot export, adapters, tracker) so the boundaries stay one.
- **Measured** on a full isolated scan of 708 boards (1,479 stored roles): 13 roles admitted only by the new rules (16 before the review tightened the title rule): 5 by the region rule (Remote People x2, EDB, bvnk, Exein) and 8 by the title (Powerprozesse x5, Docplanner, Tether, Arista). A small change by design. The Workday gap (a role fetched by location lane before its title was read, so a title-only remote role in an EU city was never opened) is closed: the title joins the lane decision, location-stated remote rows keep priority inside the 15-detail remote budget, and a posting whose description says hybrid is still dropped at the detail gate, which costs at most 15 wasted detail calls a board.

### Rate limits in the scheduled scan (2026-12-18)

The scheduled scan runs `scan -a --verify`. In each of the last five runs the verify step called 54 to 67 boards dead, 49 to 59 of them on HTTP 429 (52 of 63 Workday boards in the latest), and the scan skipped them, so CI's snapshot carried almost no Workday roles; the local watcher (no `--verify`) had them.

- **Not dead:** a 429 that persists keeps the board in the live list, reported on its own line ("rate limited ... fetched anyway"). A 404 is still final.
- **Waited out, within a budget:** a 429 is retried twice after `Retry-After` (capped 15 s; zero or past is no hint) or 1 s then 3 s, in verify and in the Workday adapter. All waiting in one scan shares a 3-minute budget; once spent a throttled server is not waited on again (a circuit breaker), so a hard throttle cannot eat the job's 45 minutes.
- **Paced:** board starts of Workday, Workable, Teamtailor and Factorial are at least 400, 1000, 300 and 400 ms apart, in verify and in the real fetch (`src/sources/pace.ts`). Workable is the slowest on evidence: the local watcher's scan (not only CI) got 429 on 21 of 21 Workable boards at 400 ms.
- **Factorial 404:** two of the six Factorial boards were reported 404 by the verify step minutes before they answered 200; a Factorial 404 is now asked once more. Any other 404 (Greenhouse) stays final.
- **Measure on the next scheduled runs:** "skipped N dead board(s)" should fall to the real 404s. If a host blocks the address outright pacing will not help; then fetch details only for postings not already stored, or use another outbound address.
- **Workable bans a connection for hours (measured 2026-12-18).** One list request answered `429` with `Retry-After: 7287` (about two hours, Cloudflare) after the watcher had scanned all 21 Workable boards every cycle (a probe, up to 30 list pages and a details request each). Pacing cannot undo a ban, so Workable now sends far less and remembers the block: no verify probe, at most 5 pages of 10 per board (longer boards are reported capped), at most one scan per 6 hours (`boards:workable`), and a 429 on any list page or the details feed stores `blocked:workable` until its `Retry-After` (30 minutes if absent, at most 6 hours). Scans and watcher cycles leave the kind alone until then and print one line. To clear a block early, delete the `blocked:workable` key from `.jobhopper/aggregator-state.json`. The scheduled runner has its own address and was not Workable-blocked in the runs checked, only Workday (41 of 48 skipped boards); its state file is rebuilt per run, so only the in-run stop applies there.
- **Not covered:** the Teamtailor adapter is paced but does not wait out a 429 itself; a board that keeps failing is purged as unseen after 7 days, as a skipped one was.

### Workday from the scheduled runner (2026-12-24)

After the 429 work above, the scheduled scan stopped calling Workday boards dead and tried them instead; three runs in a row (20, 21, 24 December) still failed about 60 of 63 Workday boards on `workday: first page failed`, with 0 or 2 new postings, while the home watcher reads the same boards. The log said nothing about why, and public write-ups describe a short burst limit that clears in about 15 seconds, which does not match.

- **One request at a time:** `JOBHOPPER_WORKDAY_GAP_MS` (set to 300 in `scheduled-scan.yml`, 0 elsewhere) spaces every Workday request, list pages and details, whichever board sends them. Six boards at once were the burst.
- **The error now says why:** `first page failed (HTTP 429, retry-after 120s)`. A short Retry-After means the gap is the fix; a long one, or the same 429 with the gap in place, means the runner's address is the problem.
- **Decision rule for the next runs:** if the failed-source count falls, keep the gap. If it does not, Workday stays a home-watcher source (a spare always-on machine, or a hosted Workday dataset) and the scheduled scan should skip it.
- **Watch the scan time:** one request at a time puts a floor under the Workday part (about 60 boards, up to a list page and some details each, 300 ms apart: up to roughly 18 minutes in the worst case). The job limit is 45 minutes, covering the judge and the other steps; read the scan step's duration in the next runs and lower the gap or the detail budget if it passes about 20.
- **Result:** the gap changed nothing (24 and 30 December: 60 or 61 of 63 boards still on plain `HTTP 429`, no Retry-After).

### Reading less of each Workday board (2026-12-30)

- **The limit is per address and per server group.** In three scheduled runs every board on wd1, wd5 and wd103, and all but one on wd3, failed together, while the lone boards on wd12 and wd115 answered each time. On 24 December 12 of 63 boards passed the verify probe and 3 could still be read minutes later: the probe was spending the allowance. So it is not a block of the address.
- **Prior art:** Job Seek (`colophon-group/jobseek`, open source) lists 611 Workday boards without a proxy from a rented server, treats an exhausted 429 as shared by all tenants, and needs a proxy only for the details of 22 of them (HTTP 403).
- **Quick and full reads** (`src/sources/reads.ts`): a scan reads every board's newest postings, back to its last good read plus a day (14 days if never read, at most 10 pages), and at most 8 boards in full, each about once a day. The unfiltered list is newest first (checked to offset 1000 on one board); search results are not, so a quick read never searches. Times live in `workday-reads.json`, which the workflow carries between runs with `actions/cache`.
- **Fewer details:** none for a posting already stored (it only refreshes `last_seen`), an off-role title, or one listed more than 30 days ago.
- **Liveness:** a gap in `last_seen` can be ours, so Workday rows are not purged as unseen (they still leave at 30 days) and never marked as having come back.
- **Known limit:** only 5 "2 Locations" postings per board get a detail each scan, and off-market ones are not remembered, so they can hold those slots while they stay in the window.
- **No verify probe** for Workday, and two companies answering 429 pause their server group for 10 minutes (or its Retry-After).
- **Measure:** each scan prints `Workday: N of 63 board(s) read, M in full; paused after HTTP 429: ...`. Before this change N was 2 or 3. Judge it over a day (8 runs). If N stays under about 50, try one scan from a small rented server; if that fails too, an always-on home machine.

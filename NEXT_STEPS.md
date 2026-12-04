# Next steps — JobHopper NL/IT/ES coverage

## Goal — Close the hiring.cafe gap: retain live roles, rank them, then widen the universe (added 2026-11-13, after main @ `904503a`)

> **Start here.** This is the first goal in this file. Everything below is backlog.

**The complaint, translated.** hiring.cafe shows more *and* better roles for the same searches. Measured
on this repo today, that gap is mostly **not** a crawling problem:

| Lever | JobHopper today | hiring.cafe |
|---|---|---|
| Retention | hard 3-day cutoff at ingest | keeps a role while it is still on the employer's page |
| Metadata | category / locations / workplace type | + skills, years of experience, salary, language, employer type |
| Universe | 198 registered boards | ~130K career pages, crawled ~3×/day |

Numbers (all measured 2026-11-13; raw findings and sources in `docs/COVERAGE.md`):

- Snapshot: 531 rows, 248 fair/strong, **only 68 inside the 3-day window**. The board *displays* all of
  them — the window is an **ingest** filter, so the other 180 are never re-fetched, re-verified or added
  to from a fresh scan; they survive only because the snapshot accumulates.
- Re-probed 14 tracked boards (5,296 postings): 92 passed market + role gates, 39 were fresh, so
  **53 (58%) were discarded only for age**.
- Of the 23 `strong` verdicts, **18 are 7–14 days old** and only **1** is inside the 3-day window — the
  best rows are systematically the ones a fresh scan would refuse to store.
- Greenhouse's `posted_at` was fiction: the adapter read `updated_at`, and a bulk edit gives a whole
  board the same timestamp (45 of 52 bol.com rows differed from `first_published`).
- Untracked Common Crawl universe: **1,385** boards from one snapshot page (free, one HTTP request per
  page), but a random probe of 80 found **1** with any NL/IT/ES software role (1.3%).

The quality signal already exists — the judge computes it — and then the pipeline refuses to store most of
it on an age rule. Fix that first; grow the universe second, and only geo-targeted.

### A. Retain while live, rank by freshness — the 3-day cutoff stops deleting

**State of things.** `passesMarketFilter` (src/sources/scan.ts:64) drops every posting older than 3 days
before it reaches the DB, via `TARGET_MARKET_MAX_AGE_DAYS` (src/market.ts:34); `purgeStaleAndOffMarket`
(src/db/jobs-repo.ts:108) repeats the rule. Nothing records whether a board still lists a row, so "still
open" is unknowable and age is the only proxy — a bad one, because a live job stays posted for weeks.

1. **`last_seen` column.** Append-only migration (`connection.ts` ALTER list), `db/types.ts`, snapshot
   export, `mergeSnapshotRows` (keep the newest), web `types.ts`. Types are contracts: touch all four.
2. **Stamp, don't filter.** In `ingest`, set `last_seen = now` for every fetched posting that passes
   role + market — *before* any age check. Age stops being a delete and becomes a rank.
3. **Retention rule.** Keep a row while `last_seen` is within 7 days; purge when the board has not
   returned it for 7 days, or when `posted_at` exceeds `MAX_JOB_AGE_DAYS` (30) and the row was never
   judged/applied (keeps the existing purge carve-out).
4. **Fix `posted_at`.** Greenhouse uses `updated_at ?? created_at`, so a bulk edit makes old jobs look new
   and a genuinely new job can look old. The API exposes `first_published`; prefer it, keep `updated_at`
   as a fallback only.
5. **UI.** Newest-first ordering by `posted_at`; the "New" pill keeps its 3-day meaning. No new controls.
6. **Seed the DB from the snapshot before scanning** (`src/db/seed.ts`). The CI DB is rebuilt every run,
   so without this a 30-day ingest floor would re-judge the whole window every 3 hours. With it, judge
   cost is proportional to genuinely new identities.

**Acceptance.** A full scan stores the 4–30 day roles it used to discard — measured as "new identities
whose `posted_at` is older than 3 days" — while inserting **zero** rows already in the snapshot (the seed
proves it) and making no judge call for a row that already has a verdict. Cleanup never removes judged or
applied history, and keeps an unjudged row its board still returns no matter how old the posting is.
`npm test` green with boundary tests (3/7/30 days, null `last_seen`, null `posted_at`). Playwright:
rendered cards == the snapshot's non-`no` rows, and an older-than-14-days role is on the page.

### A. Result (2026-11-15)

Isolated end-to-end run (`JOBHOPPER_HOME` copy of the real snapshot, `scan --no-judge`, then `run -j`):

- Seed: **531** rows restored, **531** verdicts restored → the scan judged nothing it already knew.
- Scan: 29,827 postings fetched → **74 new identities**, and **all 74 are 4–23 days old** — precisely the
  rows the old 3-day gate deleted. Snapshot **531 → 605** (+14%), nothing lost.
- Liveness: **201** seeded rows were re-returned by their boards and stamped `last_seen`; 330 were not.
- Cleanup: removed **0** of the 605 real rows; synthetic fixtures showed unseen-unjudged removed,
  seen-10-days-ago kept, judged-40-days-ago kept.
- UI: 547 rendered cards == 547 non-`no` rows; "Showing 547 of 605"; the 16-day-old Affirm row renders
  with `Oct 30, 2026`.
- `first_published` changes ordering and staleness for Greenhouse boards (a whole board previously shared
  one `updated_at`), so some rows that looked fresh are correctly older — and some now qualify that
  previously did not.

Not the original hypothesis: the board already *displayed* every snapshot row; the 3-day rule never hid
them, it stopped them being fetched, re-verified and added to. The win is discovery, not un-hiding.

### B. Extract the five fields that make a good role findable

**State of things.** `EXTRACTION_PROMPT` (src/judge/openrouter.ts:25) already returns `category`,
`locations`, `workplace_type` — the same enums hiring.cafe open-sourced — and nothing else. The gap to
their filter set is five fields in a prompt that already runs on every row, so it is nearly free.

1. Add `skills[]`, `experience_min_years`, `salary{min,max,currency,frequency}`, `language` (ISO 639-1),
   `employer_type` (`Internal|External`) to the prompt.
2. Append-only columns: `skills`, `experience_min_years`, `salary_min`, `salary_max`, `salary_currency`,
   `salary_frequency`, `language`, `employer_type`; carry them through export + merge like every other
   extracted field.
3. `employer_type` becomes the primary agency signal; keep the name heuristic (src/sources/quality.ts)
   as fallback. `language` gates postings in a language the user cannot use.
4. UI: direct-employer-only toggle, max-YOE filter, salary shown when present.

**Acceptance.** Every newly judged row carries `employer_type` and `language`; ≥60% carry ≥1 skill; on
the current snapshot, every row the name heuristic flags agency-shaped is labelled `External`
(agreement check, not a new rule); every filter's count matches `jobs.json`.

### B. Result (2026-11-15)

Built on 150 really-extracted rows (deepseek-flash, on a copy of the committed snapshot):

- **Coverage of fields:** `language` 150/150 (100%), `employer_type` 150/150 (100% — 144 Internal,
  6 External), `skills` 98/150 (65%, target was 60%), `experience_min_years` 46/150, `salary` 20/150.
  The last two are low because most postings simply do not state them; the prompt forbids estimating.
- **A prompt fix that mattered:** the first version allowed `employer_type: null`, and 7/30 rows took
  it. Reworded to "required: Internal unless clearly an agency", same 30 rows went to 28 Internal /
  2 External / 0 null.
- **Two parser bugs the tests caught:** `Number('lots'.replace(/[^0-9.-]/g,''))` is `0`, so a sentence
  became "0 years required" (now a digit is required); and skills deduped case-sensitively, keeping
  both "React" and "react".
- **Fields no longer vanish on a CI rebuild.** `category`, `normalized_locations` and the new columns
  were DB-only, so every CI run silently discarded them. They are now in the snapshot, restored by
  `seedFromSnapshot`, and preserved by the merge.
- **Existing rows get enriched** by `backfill` (200/run, capped by `--limit`), so the filters fill in
  over a few scans instead of showing empty forever.
- **UI:** 510 cards base / 116 with "Direct employers" / 491 with "≤3 years" and 6 "Recruiter" chips;
  salary renders exactly as stated (`64K–88K EUR/yr`, `5.9K–9.2K EUR/mo`) with no annualisation or FX.
  Every count matched the data file; Playwright asserted card-level state, not global stats.

**Not done, on purpose.** `language` is stored but does not gate rows yet: a misdetected language would
hide a role the user can actually read. `employer_type: null` rows stay visible under "Direct
employers" off, and the note in the sidebar says how many rows are still unanalysed.

### C. Widen the universe — geo-targeted, never random

**State of things.** Common Crawl's CDX index enumerates tenant boards for free: `collinfo.json` → latest
snapshots → `?url=<host>/*&output=json&page=N`, first path segment = tenant. Verified today on
`CC-MAIN-2026-43`: `jobs.ashbyhq.com` page 0 → 4,105 records → **1,080 slugs**;
`job-boards.greenhouse.io` page 0 → 9,123 → **357**; **1,385 untracked**. Lever is invisible
(`jobs.lever.co/robots.txt` disallows `CCBot`) — do not chase it.

1. `scripts/discover-cdx.mjs`: snapshots from `collinfo.json` (latest 3, never hardcoded), paged CDX per
   host, tolerate per-page 504s, case-fold dedupe (ATS ids are case-insensitive).
2. **Geo-first ordering.** Intersect candidates with the ats-scrapers parquet tenants that already have
   `country_iso IN (IT, ES, NL)` postings *before* spending any live probe. Random breadth is 1.3%;
   the dataset signal is proven (it produced the 20 Italian boards).
3. Live-probe only the shortlist; keep a board only with ≥1 target-market software role. Manual run,
   never in CI.
4. Commit winners into `DEFAULT_COMPANIES`; record the run in `docs/COVERAGE.md`.

**Acceptance.** Discovery appends boards with live NL/IT/ES software roles; kept-per-100-probes beats the
1.3% random baseline (record both numbers); `npm test` and builds green; no CI cost.

### D. Keep score

A weekly manual spot check (hiring.cafe vs this board, same roles, NL/IT/ES) recorded in
`docs/COVERAGE.md` as a ratio. **Do not** add a hiring.cafe scraper — the 2026-10-29 scraping policy
stands, and a competitor's board is not a sanctioned feed.

### Order of work

A → B → C. A alone should double-to-triple visible good rows for about a day of work. B makes those rows
findable. C is the slow coverage climb, and only worth starting once A stops throwing away what C finds.

### Decision log

- **2026-11-13 — freshness is a rank, not a delete. DONE 2026-11-15.** The 3-day window was the right
  instinct against ghost jobs but the wrong mechanism: it refused to store rows a live probe had already
  verified. Retention now keys on "the board still lists it" (`last_seen`), with a 30-day ingest floor and
  a 7-day liveness rule for unjudged rows. This supersedes the *ingest* half of the 2026-10-11 §B
  freshness window; the "New" badge keeps its 3-day meaning.
- **2026-11-13 — copy hiring.cafe's schema, not its crawler.** The extraction prompt is public and cheap
  to mirror; the 130K-page, 3×/day, residential-proxy loop is not reproducible for three countries and
  yields ~1% per random board.

## Plan — the live in-app application view (added 2026-11-30)

**The ask.** Pinloop's "Filling / Application / Resume" view: the browser is driven *inside* the app,
the user watches, and can take over mid-run. Can this repo do that?

**What the screenshot is.** A real Chrome window streamed into the page — tab strip, address bar and a
`View only` badge at the bottom of the browser area, with `Take control` in the app chrome and the line
"Pinloop is filling this in. You can make changes when it's done." The URL behind it is
`juliusbaer.wd3.myworkdayjobs.com/.../r-20561` — **a Workday application**, Madrid, full-time.

**What this repo already has** (`src/apply/`, `src/cli/serve.ts`, `web/src/components/PrepDialog.tsx`):

| Piece | Today |
|---|---|
| Run model | `prep` = cv → letter → fill, with per-step status, elapsed ms, `filled[]`, `missing[]` |
| Browser | Playwright `chromium.launch`, **headed** in `review` mode, opens a separate OS window |
| Control | `fill` = headless, never submits; `review` = the human submits in that window, 45 min cap |
| API | `POST /api/prep` (202 + poll), `hasDisplay()` gate, one concurrent run |
| UI | A dialog with the step list and "window open — waiting for you to submit", fireworks on submit |
| **Fillers** | **Greenhouse, Ashby, Lever only** — `SUPPORTED` in `src/apply/ats.ts:26` |

So the *view* is 60% built and the *capability* is the real gap: the screenshot fills a Workday form,
and Workday — the largest EU enterprise ATS, and the one with a single registered board — has no filler.

### Slices, cheapest-first by dependency (not by effort)

1. **Workday filler.** The capability the screenshot actually demonstrates. Workday apply is a
   multi-page flow (`/apply/autofillWithResume` → My Experience → Application Questions → voluntary
   disclosures → Review), each page re-rendering and caching answers. Playwright, per-page waits, no
   invented fields, and the standing invariant: **never click Submit**. Acceptance: a live Workday
   posting reaches the Review page with every required field either filled or listed as unmapped, and
   the run ends without a Submit click. This also unblocks the coverage plan's Workday tenants.
2. **Embedded live view.** CDP `Page.startScreencast` on the page's CDP session → JPEG frames →
   WebSocket → `<canvas>`. Frame metadata (`offsetTop`, `pageScaleFactor`, `deviceWidth`) maps cursor
   coordinates back; `Input.dispatchMouseEvent` / `dispatchKeyEvent` forward control. Acceptance:
   ≥10 fps at 1280px wide, typed characters land in the right field, no cursor drift at
   devicePixelRatio 2, and the stream closes cleanly when the run ends.
3. **`View only` → `Take control`.** One boolean: when false the server drops forwarded input (the
   badge is honest, not decorative) and automation owns the page; when true the automation pauses and
   the human owns it. Acceptance: clicking Take control mid-fill stops the script within one action,
   the human's typing is not fought by a pending fill, and Release hands it back.
4. **The three tabs, from data the run already produces.** `Filling` = live field log (`filled` /
   `missing` already exist); `Application` = this run's form inventory (task 4 of the coverage plan);
   `Resume` = which tailored CV/letter artifact got attached, with the file. No invented fields —
   every line in those tabs must come from the run record.

### Non-goals

- **No cloud browser.** Pinloop streams from *their* servers because their CLI is a thin client; this
  repo runs the browser on your machine, which is what keeps the CV and the credentials local. Local
  only, and the hosted site already says "Auto-fill runs on your machine".
- **No submit automation, ever.** `src/apply/prep.ts` documents it and `submit: false` is threaded
  through every filler. "Take control" exists so a human finishes; it is not a step towards clicking
  Apply for you.
- **No iframe of the employer page.** Cross-origin, frame-busting and CSP make it useless; a screencast
  is the only technique that survives a Workday page.

### What Pinloop uses, as far as the image shows

A real Chromium driven over **CDP**, screencast into the app, input gated by a control flag — the
`View only` badge and `Take control` button are that flag on screen. Whether the browser runs in their
cloud (Browserbase/Steel-style) or on the user's machine cannot be told from a screenshot, and their
CLI talks to their servers, which points at cloud. The mechanism is what matters here, and it is the
same three CDP calls available in `playwright-core` that is already a dependency.

## Plan — find the careers pages without a company list (added 2026-11-30)

**The ask.** Vinted is one example. How do you reach *every* company careers page in the EU — startups
included — without maintaining a list to probe? Research and live probes are in `docs/COVERAGE.md`
§"Discovering the universe without a company list". This is the plan; nothing is built.

**What the evidence says.** There are two composable families, and the repo currently uses neither:
ATS-native directories (Join publishes **6,376 companies** in one sitemap; Workable claims an
all-customer feed; Greenhouse/Lever/Ashby/Workday/SuccessFactors publish nothing), and domain-first
discovery (Common Crawl CDX over 20+ ATS host patterns → **~95,000 company identifiers** in the
reference project, plus crt.sh and Wikidata for the domains it missed). The EU-specific twist: our nine
ATSs are US-startup-shaped, and the ATSs that dominate EU mid-market — Personio, Join, Recruitee,
Teamtailor, Softgarden, concludis, rexx, HR-Manager, arbeitsagentur — are mostly unsupported here,
though each is documented as public-API/RSS-reachable.

### Stages, each shippable on its own

1. **ATS-native directories first (cheapest, exact).** Import `join.com/companies/sitemap.xml` (6,376
   companies) and write a Join adapter; resolve Workable's all-customer feed URL and use it instead of
   per-board calls; keep probing the other ATSs' `/sitemap.xml`, `/companies`, `/api/v1/*` for a public
   directory before assuming none exists. Acceptance: Join boards appear in the registry with live
   postings; one run proves ≥95% of the sitemap's companies resolve to a board; no directory is fetched
   more than once a day.
2. **Common Crawl CDX harvest, stored as candidates.** A script over N recent CC snapshots: query each
   ATS host (`boards.greenhouse.io`, `jobs.lever.co`, `jobs.ashbyhq.com`, `apply.workable.com`,
   `*.myworkdayjobs.com`, `*.successfactors.*`, `<tenant>.jobs`, `join.com/companies/*`), extract the
   slug from the URL shape, **case-fold and dedupe across snapshots**, and write a provenance row
   (ats, token, first_seen, snapshot, country hints). Nothing is crawled or registered from this step.
   Acceptance: ≥50,000 candidates stored with provenance, no duplicate `(ats, token)` pairs, and the
   run is resumable from a snapshot id.
3. **Cheap geo/software prefilter before any probe.** Random-board yield was measured at **1.3%**; a
   candidate list of 95,000 probed blindly is ~50 hours of requests for ~1,200 boards. Filter first:
   country TLD or per-country Common Crawl slice, plus a free-text hit on a software title in the CDX
   URL or the board's first page. Acceptance: prefilter keeps ≥80% of the known-good boards in the
   current registry when replayed against them (a self-test the prefilter must pass before it is
   trusted).
4. **Careers-URL fingerprinting for the custom-front class (Vinted).** For a company domain, one GET on
   the homepage and one on the likely careers path, then signature-match `gh_jid`, `jobs.lever.co`,
   `ashbyhq.com`, `myworkdayjobs`, `successfactors`, `smartrecruiters`, `join.com`, `personio`,
   `recruitee`, `teamtailor` in the HTML or `__NEXT_DATA__`; emit the ATS + token. crt.sh supplies
   `careers.`/`jobs.` hosts when the homepage link is not enough. Acceptance: Vinted resolves to its
   Greenhouse token from its careers URL alone (no browser); the pass is idempotent and prints the
   domains it could not classify.
5. **Add the EU-native ATS adapters (the real "all EU" work).** Personio and Join first (Join is
   stage 1, Personio is large in DACH and NL), then Recruitee/Teamtailor are already present, then
   Softgarden/concludis/rexx only if stages 1–4 show they carry software roles in our three countries.
   Acceptance per adapter: public API only, no browser, per-board failure isolated, and a fixture test
   from a real board.
6. **Cost control, taken from the measured traps.** Host-level 429 backoff (not per request); per-ATS
   concurrency ceilings (Workday 50, GH/Lever 30, BambooHR 10, Ashby 5); a board that reports "gone"
   via a 200 body or a redirect is marked gone rather than retried forever; a paginated adapter that
   hits its own page cap **fails** instead of reporting success. Acceptance: a tripped 429 on one host
   does not cascade to the rest of the fleet; retired boards stop being requested.

**Startups.** Covered by the same pipeline: Join (6,376 companies, EU-heavy), Ashby/Greenhouse
(startup-shaped, already supported), and YC's own directory (`ycombinator.com/jobs`, 1,500 hiring
companies, public). Crunchbase/Dealroom are paid and add little over these; a curated Reddit/HN list is
stale within a month.

**Non-goals.** No browser-based crawl of arbitrary career pages (the fingerprint step exists so we do
not have to). No LinkedIn/Indeed. No paid company datasets until the free pipeline's yield is measured.

**Honest ceiling.** Stages 1–4 plausibly take the registry from 197 boards to a few thousand and the
snapshot from 969 rows to the low tens of thousands *if* the EU-native adapters land. It does not reach
hiring.cafe's 130K sites, which is a crawler plus a proxy budget, and it does not need to: the geo
filter is what makes 95,000 candidates actionable.

## Plan — close the hiring.cafe coverage gap (added 2026-11-30)

**The ask.** Get to hiring.cafe/Pinloop-class coverage of *company career postings*, and add
Y Combinator and Wellfound. Research lives in `docs/COVERAGE.md` §"Scale sources compared"; this is
the plan.

**State of things, measured 2026-11-30.**

| | JobHopper | hiring.cafe | YC | Wellfound |
|---|---|---|---|---|
| Universe | **197 boards**, 9 ATS | 130K+ company sites | 1,500 companies / 6,316 jobs | unknown |
| Refresh | every 3h (Cloudflare cron) | ~3×/day | daily is plenty (86% >30d) | hourly, browser-only |
| Access | public APIs | own crawler | **public, no key** | DataDome + CF, login walls |
| Verdicts | DeepSeek, per profile | AI extraction | — | — |

The registry was lopsided in a way that is pure upside: Greenhouse 93, Ashby 32, Lever 21,
Workable 18, SmartRecruiters 12, Teamtailor 9, SuccessFactors 8, Recruitee 3, **Workday 1**.

**Measured since (2026-11-30), and it reframes the work.** Counting tenants per ATS from the cached
JobHive slices — full table in `docs/COVERAGE.md` §"The tenant universe, measured" — the board holds
**66 of 605 tenants (11%)** that carry NL/IT/ES software postings, and **0%** of Workday (176 tenants,
843 postings) and **0%** of SuccessFactors (23 tenants, 1,188 postings). The two ATSs holding 48% of the
postings are effectively unregistered.

Two corrections, both from the same measurement:

- **The Vinted assumption was wrong.** Vinted is not an unreachable self-hosted site: its Next.js front
  end carries Greenhouse's own payload (`gh_jid`, `first_published`, `company_name`,
  `greenhouse.io/ai_opt_out_request/...`). The existing Greenhouse adapter already speaks it; the board
  token is the only missing piece. "Career pages are hopeless" was a statement about HTML, not about the
  ATSs behind it.
- **The earlier task order was a guess.** The dataset hands over the tenants directly (`ats_type` +
  `url` → `tenant|shard|site` for Workday, feed host for SuccessFactors, path slug for the rest), so
  discovery is an import, not a probe. The binding constraints become scan time and judge cost.

### Ranked tasks

1. **Tenant import from the JobHive slices (the whole gap in one script).** Extend
   `scripts/import-boards.py` with a `--boards` mode: dedupe tenants per ATS, derive the registry token
   from `url`, drop what is already registered, and emit a reviewable `board-candidates.md` **plus** the
   `companies.ts` block. Start with Workday (176) + SuccessFactors (23) — the 0% columns — then
   SmartRecruiters (129). Acceptance: the registry gains >=150 Workday tenants whose tokens the existing
   adapter parses; a live probe of 10 random new ones returns >=7 live boards; nothing registered twice
   (case-folded, per the 2026-11-13 lesson).
2. **Yield-tiered scanning, so 605 boards fit a 45-minute job.** Today every scan fetches all 197 boards
   at concurrency 6, and Workday costs a detail request per posting (`MAX_DETAILS`). Store `last_yield`
   and `last_scanned_at` per board and split the scan: **tier A** (yield > 0, or never scanned) every
   run; **tier B** (yield 0, scanned >=3 times) once a day; **tier C** (5 scans, no rows) retired.
   Acceptance: a tier-A scan stays under 25 minutes with >=250 boards; a board that yields nothing for 5
   scans stops being requested; the `off-market` ratio does not jump.
3. **Judge throughput.** `backfill` judges **serially** (~1.5 s/row; 890 rows took 50 minutes), so a 4x
   snapshot becomes a 3-hour job. Port the 4-way worker from `src/sources/scan.ts:104` into `backfill`
   and cap rows per run. Acceptance: 400 rows re-judged in under 15 minutes with zero provider errors,
   and the run still fails when nothing succeeds.
4. **ATS-behind-a-custom-front detection (the Vinted class).** One pass over a company's careers URL:
   fetch, then look for `gh_jid`, `jobs.lever.co`, `ashbyhq.com`, `myworkdayjobs`, `successfactors` or
   `smartrecruiters` in the HTML or `__NEXT_DATA__`; if found, derive the token and register the board
   under its real ATS. Acceptance: Vinted registers as a Greenhouse board from its careers URL alone, in
   one HTTP request, no browser; the pass is idempotent and reports the tokens it could not resolve.
5. **YC source adapter.** Public, no key, `source: 'ycombinator'` in the existing `SourceJob` shape. Read
   the hiring-company directory, then job pages for `datePosted` **only for postings whose card text
   could be inside the 30-day floor** — a daily run stays in the low hundreds of calls, not 1,612.
   Respect 429 with `throttle.ts` and one retry. Acceptance: real `posted_at`, no duplicate identities
   across two runs, a 429 never fails the run.
6. **Salary filter on the board.** The judge now enforces ">75k" but the UI cannot filter on it, and
   the snapshot already carries `salary_min/max/currency/frequency` for ~16% of rows. Add
   `minSalary` to `FilterState` + a "≥ 75k" chip, count-only for unknown pay, and the header count must
   come from the single `filteredJobs` memo. Acceptance: Playwright count matches a count computed
   from `jobs.json`; unknown-pay rows stay visible and are labelled.
7. **Application-form inventory (Pinloop's actual edge).** `src/apply/` fills Greenhouse, Lever, Ashby
   and Workable blind. Add `jobhopper apply --dry-run <job>`: open the form, list every required field,
   mark which the fillers resolved, exit non-zero if any *required* field is unmapped. Aggregate the
   misses per ATS into `.jobhopper/exports/form-inventory.md`. That is the "what does this website ask"
   catalogue, built from our own fillers instead of crawling 130K sites.
### The choice, with numbers

| Option | Gets us | Costs | Verdict |
|---|---|---|---|
| **A. Tenant import** (task 1) | 66 -> ~600 tenants, the 48% of postings on Workday/SF, plus Vinted once its token is found | one script, then scan/judge capacity (tasks 2-3) | **do this** |
| **B. Aggregators** (Adzuna, more Jooble/Careerjet countries) | volume fast | agency-heavy noise, duplicates direct rows, contradicts "direct company sources" | gap-filler only |
| **C. Generic career-page crawl** | the 130K-site long tail | measured 1.3% yield; 1 JSON-LD in 132 pages; a per-site maintenance tax | **no** — replaced by task 4 |
| **D. More ATS adapters** (Personio, BambooHR, HiBob, Phenom) | the next tier of employers | a new adapter each, ~a day, unproven demand | after A, if the slices show them |

**Recommendation.** A has the best coverage-per-unit-of-work in this repo: the data is already on disk,
the adapters exist, and the only new code is the importer, the tiering and the judge concurrency. It
also answers the original complaint directly — Workday is where the enterprise NL/IT/ES roles live, and
Vinted's board rides on Greenhouse once its token is found.

### Where the volume actually lands

4,198 postings in the slices is a **month-stale snapshot** of what survived scraping. After dedupe, the
30-day floor and the judge's rejections, steady state is likely **2,000-4,000 rows** against 969 today —
a 2-4x board, not a 130K one, and that is the ceiling of the ATS approach. Everything past it is
self-hosted long tail that hiring.cafe pays for with a crawler and a proxy budget.

### Explicit non-goals

- **No generic career-page crawler.** Measured: 1.3% of random untracked boards had one relevant
  NL/IT/ES role; 132 non-ATS career pages yielded 1 JSON-LD block and 0 software titles, 112 of them
  SuccessFactors shells. The HTML is not where the inventory is — and where an ATS *is* behind the
  front end (Vinted), task 4 reads its token from one request instead of crawling its pages.
- **No Wellfound in CI.** Every non-browser request 403s (DataDome + Cloudflare, TLS-bound), job
  detail pages are behind a login modal, and `robots.txt` disallows the filter params. If it is wanted
  at all, it is an opt-in local command using the `playwright-core` already in `package.json`, and it
  should be documented as fragile rather than scheduled.
- **No LinkedIn.** Pinloop ingests it; it is the one source that turns a personal job board into a
  terms-of-service problem, and it buys rows the direct-employer set already has.

**Acceptance for the workstream.** The registry reaches >=400 live tenants without hand edits; a
tier-A scan stays inside the 45-minute job with the `off-market`/`stale` ratio unchanged (more tenants,
not more junk); the snapshot lands in the 2,000-4,000 row band with verdicts for every row; YC rows
appear with real dates; and the board can filter `>=75k` and agree with the judge on what that means.

### Decision log

- **2026-11-30 — coverage comes from tenants, not scrapers.** Same conclusion as 2026-11-13, now with
  the registry numbers attached. Nine registered boards on the two enterprise ATSs that hold most of
  the Italian market is the whole gap in one line.
- **2026-11-30 — the tenant count overturned the Vinted assumption.** "Self-hosted career pages are
  unreachable" was a claim about HTML. Vinted's page carries Greenhouse's payload, so the question is
  "which ATS is behind this front end", and that is a one-request detection pass (task 4), not a crawl.
- **2026-11-30 — YC is worth an adapter, Wellfound is not worth a cron.** Public structured pages at
  1,500 companies versus a TLS-bound anti-bot wall that needs a real browser and a login to read a job
  detail. One is a day of work, the other is a maintenance tax with a legal edge.
- **2026-12-02 — Wellfound is reachable but US-shaped.** 49 unique postings behind an ignored `?page=`,
  fresh dates (2 days–3 weeks), detail pages readable, robots allows both. But the cards carry no location
  and 10 sampled detail pages were **0 in-market** (San Rafael, Chicago, Nashville, Sacramento, Atlanta,
  stealth). Not worth an adapter for an EU search today.
- **2026-12-02 — YC is not buildable, measured.** `ycombinator.com/jobs` serves the same 34 postings on
  every page (200 raw on 10 pages, 34 unique by id, url *and* title+company+location; 1,600 raw on 80
  pages, still 34), no cookie is issued, ordering is not by date, query filters are ignored, the company
  directory is client-side, the JSON paths 404 and `workatastartup.com` answers 406. Of the 34, one is
  in-market and a year old, two are fresh and outside the EU, none is both. Adapter cancelled; the note
  claiming 6,316 readable jobs was wrong for an HTTP client.
- **2026-11-30 (later) — the Wellfound wall is gone, and YC was never HTML.** Re-measured with plain
  HTTP: `wellfound.com/jobs` and its detail pages answer 200 and carry real cards; `robots.txt` allows
  both and forbids only the filter parameters. YC's page is an Inertia `data-page` payload with
  `jobPostings` (20/page, paginated, `salaryRange`, `createdAt` as relative text). So YC is the cleaner
  adapter and Wellfound is viable-but-flaky, not impossible. Both are `fetchAll()` whole-market sources.

## Change — judge against "doable from Italy, >75k", not NL/IT/ES (added 2026-11-30)

**The ask.** Judge for roles the candidate can do from Italy, either on-site/hybrid
there or fully remote for an EU employer, with a yearly gross above **EUR 75,000**.

**State of things.** Two of the three legs were text, one was structural:

- `preferences.md` / `constraints.md` are passed to the judge verbatim
  (`src/judge/openrouter.ts:136-138`), constraints under "HARD RULES".
- There is **no salary logic anywhere in code**. Salary is only extracted
  (`salary_min/max/currency/frequency`) for the cards; the judge never sees a
  number. So the 75k floor can only be an instruction in `constraints.md` —
  accurate but model-applied per row, not a deterministic filter.
- The **EU-remote leg was thrown away before judging**: `isTargetMarket`
  (`src/market.ts:78`) accepted only Italy/Spain/Netherlands, and off-market
  postings are dropped at ingest (`src/sources/scan.ts:64`), at purge
  (`purgeReason`) and from the committed snapshot (`inSnapshotScope`,
  `src/export/html.ts:28`). A "Remote — Germany" posting never reached the
  judge, so no wording could surface it.

1. **Profile text.** `preferences.md` now says Italy + remote-EU (Netherlands
   kept only as current residence, so `profile doctor`'s location comparison
   stays green); `constraints.md` gains LOCATION and PAY hard rules, including
   "judge against the bottom of a stated range" and "no stated pay is not a
   rejection".
2. **Gate.** `isRemoteEligible(location, workplaceType)` admits a posting that
   says remote AND names an EU/EEA country, the UK, Switzerland, `Europe`/`EMEA`
   or a known hub. A bare "Remote" with no geography is refused — it is as
   likely US-only, and discovering that costs a judge call. `isMarketEligible`
   = old target market OR that, and it is now the single boundary used by the
   scan, the purge, the tracker's board probe, Workday's adapter pre-filter and
   `inSnapshotScope`. `TARGET_COUNTRIES` is untouched: nobody commutes to Warsaw.
3. **Snapshot scope.** Without this, the gate change was a no-op: the scan would
   store a remote-German row and `run -j` would drop it as out-of-scope.
4. **Auto-fill answers.** `applicant.json` salaryByCountry had IT at
   €60,000–70,000, i.e. below the candidate's own floor; IT and ES are now
   €75,000–85,000. Residence fields (country/city/preferredLocation) are
   deliberately unchanged: `country` drives the residence dropdown and `city`
   is where they live today.
5. **Re-judge.** All 890 existing verdicts were produced under the old text and
   were re-run with `backfill --rejudge --quick` (890 judged, 0 failed, ~50 min
   serial).

**Measured, 890 rows, before and after** (`backfill --rejudge --quick`):

| rule set | strong | fair | weak | no |
|---|---|---|---|---|
| old (NL/IT/ES, no pay floor) | 35 | 395 | 330 | 130 |
| new, first wording | 0 | 62 | 134 | 694 |
| new, after the multi-country fix | 0 | 191 | 248 | 451 |

The first wording was wrong in a way the numbers exposed: 54 of 58 postings whose
location list named an EU country *somewhere* were rejected as "not doable from
Italy" — Kraken lists Latvia, Romania, Portugal, Poland and Spain and was still
thrown out. The rule now says a multi-country list counts if at least one entry is
Italy or an EU country, and that moved 243 rows out of `no` (77 such rows now:
33 fair, 33 weak, 11 no).

Where the new mix lands: of the 80 rows with an extracted pay figure ≥75k, 43 are
fair/weak and 37 are `no` — mostly genuine stack mismatches (C++/Windows for
Mozilla), plus the bottom-of-range rule doing its job (Neo4j €60–75k tops out
"exactly at" the floor but starts below it). Italy-named locations: 84 of 103
fair/weak. Remote-tagged: 147 of 191.

**`strong` is now zero, and that is the 75k floor plus the trimmed CV, not a bug.**
The judge sees `Frontend: HTML, CSS, JavaScript` (React/TypeScript/AngularJS were
deliberately removed from the CV) while the preferences ask for senior full-stack;
276 of the first-round rejections cited weak full-stack evidence and 107 named
React/TypeScript/Angular specifically. A senior backend role that pays 75k+ and is
reachable from Italy now reads as a realistic stretch, not a close fit.

**Acceptance.** `npm test` green with boundary cases (bare "Remote", remote-US,
on-site Germany, remote Germany, hub-only strings); `profile doctor` reports no
location or preference drift; a re-judged snapshot whose verdict mix reflects
the 75k floor and the Italy/EU-remote location rule; the next scheduled scan
stores remote-EU postings that the old gate rejected.

**First scan under the new gate (run `46427171755`).** `filtered out 24299
off-market` (the gate holding), `79 new since last snapshot`, `judged 77 (0
failed) and enriched 79` — the first CI run in days that actually called the
judge. Of the 969 committed rows, **75 are outside Italy/Spain/Netherlands**
(France, UK, Europe-wide) and every one carries `workplace_type: Remote` from its
own board, so the gate admitted them on an explicit remote signal, not a guess.
Their verdicts are 12 fair / 20 weak / 43 no: the judge still rejects "Remote
(UK)" and on-site-implied rows, which is the intended split — the gate buys
recall, the judge buys precision. If that judge spend is unwanted, trim
`REMOTE_EU_TERMS` in `src/market.ts` (UK and Switzerland are in it on purpose:
one timezone, routine cross-border hiring, not EU members).

### Decision log

- **2026-11-30 — the gate, not the prose, is what "find me EU remote jobs" means.**
  Preferences only rank what the pipeline let through. Any future change to where
  the candidate can work is `market.ts` first, `preferences.md` second.
- **2026-11-30 — a missing salary is unknown, not a rejection.** Only ~16% of the
  snapshot rows carry an extracted salary; rejecting on absent pay would empty
  the board. The judge is told to list it as unverified instead.

## Fix — the filter panel scrolls itself, and the judge stops failing silently (added 2026-11-30, after main @ `7b57323`)

Two reports, two different layers. Both were measured before touching code.

### A. The filter sidebar is taller than a laptop screen and cannot scroll

**State of things.** `web/src/App.tsx:280` renders the panel as
`lg:sticky lg:top-24` with **no** `max-height` and **no** `overflow`. Measured
against the real snapshot (812 cards) with Playwright:

| viewport | sidebar height | viewport height | `overflow-y` | `#date-to` visible? |
|---|---|---|---|---|
| 1440×800 | 1005px | 800px | `visible` | no (bottom at 1359px) |
| 1366×700 | 1005px | 700px | `visible` | no (bottom at 1359px) |
| 1280×620 | 1005px | 620px | `visible` | no (bottom at 1359px) |

So the last third of the filters — "Applications" and the whole **Date posted**
block — sits below the fold of a sticky element that never scrolls. The only
way to reach it is to scroll to the bottom of a 118,000px page: 812 cards. And
because the panel has no scroll context of its own, a wheel over it scrolls the
job list (measured: page `scrollY` 0 → 400, sidebar `scrollTop` stayed 0).

That is the whole complaint: the panel and the listing share one scroll.

1. Bound the panel on `lg` (`max-h` from `100dvh` minus the sticky offset) and
   give it `overflow-y: auto`, so every filter is reachable where it sits.
2. `overscroll-behavior: contain` + a stable scrollbar gutter, so a wheel over
   the panel moves the panel and never the postings; the scrollbar makes the
   separation visible.
3. Pin the panel's "Filters / Clear all" header inside its own scroll, so the
   two scroll targets stay distinguishable while you move through the filters.
4. Mobile is unchanged: one column, the page scrolls, the panel is not sticky.

**Acceptance.** At 1440×800, 1366×700 and 1280×620: the panel is fully
reachable without touching the page scroll, a wheel over it changes its own
`scrollTop` and leaves `window.scrollY` at 0, a wheel over the card grid still
scrolls the page, and `#date-to` is fully visible after scrolling only the
panel. No horizontal overflow at 375px. Lint + build green.

### B. CI judged nothing for days while every run went green

**State of things.** `gh run list` shows every `scheduled job scan` at
`completed / success` in ~50s — far too fast to judge anything. The log of run
`46389171009` says why:

```
failed Senior Software Engineer - Serverless - Platform Control Plane:
openrouter returned HTTP 402: This request requires more credits, or fewer
max_tokens. You requested up to 131072 tokens, but can only afford 13615.
...
judged 0 (1 failed, 1 still unjudged), enriched 0 (1 failed, 1 still missing metadata)
```

Three things compounded:

- `judgePosting` / `extractJobMetadata` failures are caught per row and only
  printed, so the CLI exits **0** when every single call fails.
- The workflow's judge step therefore passes, `scheduled job scan` is green, and
  `deploy-pages.yml` (triggered by `workflow_run: completed`) republishes a
  snapshot with no new verdicts.
- `resolveJudgeProvider`'s `auto` prefers OpenRouter whenever its key exists, so
  a live-but-unfunded key silently wins over a working one.

The DeepSeek secret is fine: `deepseek-smoke` run `46407360127` returned
`HTTP 200` for `deepseek-flash`, and both direct models answer on this machine
(`deepseek-v4-pro` → 200, `deepseek-flash` → 200).

1. **Pin CI to the DeepSeek direct API** in the workflow
   (`JOBHOPPER_JUDGE_PROVIDER: ${{ vars.JOBHOPPER_JUDGE_PROVIDER || 'deepseek' }}`),
   so the reproducible default lives in the repo and the variable can still
   override it. No credit middleman, and the key is already proven.
2. **Pin the DeepSeek model tiers** in the `Configure models` step; the
   `set-model`/`set-quick-model` calls there only ever configured the OpenRouter
   namespace, so they were dead code under a DeepSeek provider.
3. **Fail loudly.** `judge` and `backfill` exit non-zero when attempts were made
   and *none* succeeded. A broken provider turns the run red instead of green.
   Partial failures (one bad posting) stay non-fatal.
4. The judge step now errors when no key reaches it, and the CLI errors when the
   pinned provider's own key is missing — instead of printing a skip into a
   green run. `OPENROUTER_API_KEY` stays in the step's env only so the
   repository-variable override still resolves; it is no longer the default.

**Acceptance.** `npm test` green. `gh workflow run scheduled-scan.yml` finishes
with `judged N` where N > 0 and new verdicts in the committed `jobs.json`;
forcing a bad provider exits non-zero. `gh run list` shows the scan run taking
meaningfully longer than a minute.

### Decision log

- **2026-11-30 — DeepSeek direct over OpenRouter for CI judging.** Not a quality
  judgement: OpenRouter was out of credit and every call 402'd, while the
  DeepSeek key already answers. The direct API also drops a hop from a path that
  runs 8×/day. Revisit if OpenRouter credit is restored and cross-vendor model
  choice matters again — the variable still switches it back.
- **2026-11-30 — a silent no-op is a failure.** Judging is part of the scan's
  contract, so "no key" and "no successful call" end the run red. Same class of
  bug as the 2026-11-16 blank board: the pipeline reported success while
  producing nothing.

## Fix — the local board went blank (added 2026-11-16)

`npm run ui` served a beige empty page: `f.slice(...).map is not a function`.

Two data paths feed the same React app, and they disagreed on one field. The
committed snapshot stores `skills`/`locations` as arrays (from
`snapshotMetadata`), but `/api/jobs` spread the raw DB row, where those columns
are JSON *strings*. `job.skills.length` was truthy for a string, `.slice(0, 4)`
returned a string, and `.map` threw during render — one malformed field blanked
the entire board.

- **Contract fixed:** `apiJobRow` (src/export/html.ts) projects a DB row into
  the same shape the snapshot has, and `/api/jobs` uses it.
- **Hardened:** the card treats a non-array `skills` as empty, so one bad row
  degrades a card instead of the whole app.
- **Regression test:** `apiJobRow` must return arrays for the JSON columns.
- **Verification gap:** B was verified only through the static `/jobs.json`
  path. The local server path is a different code path; the check now drives
  `node dist/cli/index.js ui` too (585 cards, filters working, no console
  errors).

## Fix — the watcher wedged the repo on a snapshot conflict (added 2026-11-20)

Symptom: every cycle failed with `cannot read snapshot ... Expected property name
or '}' in JSON at position 6 (line 3 column 1)`, and git said
`fatal: You are not currently on a branch`.

The chain:

1. The watcher (local) and the scheduled Worker both write
   `.jobhopper/exports/jobs.json` and both push it. They diverged: one generated
   commit local, one generated commit remote.
2. `git pull --rebase` hit that file, **conflicted, and stopped** — HEAD
   detached, `.git/rebase-merge` left behind, and conflict markers written into
   `jobs.json`.
3. From then on the scan read a non-JSON file and failed, while pull/push could
   not run because there was no branch. Every 900 s, same failure. The
   `--autostash` made it look like a transient pull error.

Fixes (`src/watch.ts`):

- `integrate(prefer)` replaces `pull --rebase`: fetch + merge. When **every**
  conflicting path is under `.jobhopper/exports`, it resolves the file
  wholesale — `remote` before scanning (CI's snapshot becomes the base the
  export merges onto), `local` after exporting (ours is newer). Any conflict
  outside the generated exports aborts the merge and is left to a human.
  It never leaves a merge or rebase in progress.
- 3 tests build real repos (bare origin, two clones) and assert: the chosen
  side wins, no `MERGE_HEAD`/rebase dir remains, the tree is clean, and a
  code conflict aborts without touching the file.

Repair of the wedged checkout: aborted the rebase and reset `main` to
`origin/main` (the only local commit was a generated snapshot; the local DB
re-exports it), preserving the uncommitted profile edits.

## Plan — Application history graph (added 2026-10-11, after main @ `a705f10`)

Track the application cycle visually. No new dependencies: hand-rolled SVG.

1. **ActivityPanel component** (`web/src/components/ActivityPanel.tsx`):
   summary tiles (scanned / judged / applied / application rate), a
   per-week bar chart of new jobs discovered (first_seen) vs applications
   (effective appliedAt: localStorage ?? snapshot applied_at), verdict
   distribution bars, and a scanned → judged → applied funnel.
2. **Toggle** in the filter sidebar ("Show activity"); panel renders above
   the job grid; collapses to nothing when off.
3. **Acceptance:** Playwright — with stamped data, tile counts match the
   data, bar heights match weekly counts, toggle shows/hides the panel.

   DONE 2026-10-11 (`ActivityPanel.tsx`): tiles + weekly discovered-vs-applied
   SVG bars + verdict distribution; sidebar Show/Hide activity button. All
   acceptance checks green (tiles 167/70/11/16%, 6+6 bars, ratio-exact
   heights, verdict counts exact).

## Plan — Quality over quantity (added 2026-10-11, after main @ `2b1fdcb`)

Three workstreams: dedupe + first-seen, 3-day freshness window, apply tracking.

### A. Dedupe + first-seen + "new this scan" badge

**State of things:** `upsertJob` (src/db/jobs-repo.ts:33) already dedupes on
`source + external_id` (UNIQUE constraint) and returns `created: boolean`;
`created_at` defaults to `datetime('now')`. But the CI DB is rebuilt every
scheduled run (jobhopper.db is gitignored), so cross-run memory must come from
the committed snapshot — currently the export re-emits rows without
`created_at`, and duplicate `job.id`s appear in the snapshot (37 dupes in the
last one), which also broke React keys (fixed in web, `941a2ea`).

1. **Snapshot carries first-seen + stable identity.** In the `run -j` export
   path (src/cli/index.ts:565-595, jobs-repo `listJobs`): include
   `created_at` (fallback: `posted_at`) per row and dedupe the emitted array
   on `source + external_id` (keep the row with a verdict if dupes collide).
2. **Cross-run first-seen.** Before/at scan time, read the previous committed
   `.jobhopper/exports/jobs.json`, and for rows whose `source+external_id` is
   not in it, treat this run's date as first-seen (overwrite `created_at` in
   the export). This makes the committed snapshot the source of truth for
   "new since last scan", surviving CI DB rebuilds.
3. **Web UI — "New" badge.** `web/src/types.ts` add `first_seen?: string`;
   JobCard renders a small "New" pill when `first_seen` is within the last
   scan window (compare against snapshot generation date, or simply:
   first_seen === max(first_seen) per deploy — simplest: badge rows whose
   first_seen is in the last 3 days). FilterBar gets a "New only" toggle.
4. **Acceptance:** after two consecutive scans, only genuinely new rows get
   the badge; snapshot has 0 duplicate `source+external_id` pairs; ids in
   snapshot may still repeat (fine — web keys no longer use id).

### B. Freshness window: 3 days

> **Superseded 2026-11-13** for ingestion — the window now ranks instead of deleting; see the goal at the
> top of this file. The badge's 3-day meaning below still stands.

**State of things:** `TARGET_MARKET_MAX_AGE_DAYS = 14`, `MAX_JOB_AGE_DAYS = 30`
(src/market.ts:17-18) gate scan ingestion and `purgeStaleAndOffMarket`.

1. Set `TARGET_MARKET_MAX_AGE_DAYS = 3` (keep `MAX_JOB_AGE_DAYS = 30` for
   non-target-market specs if any use it; else set both to 3).
2. Check the GitHub scheduled scan frequency — with a 3-day window the scan
   should run at least 2x/week (ideally daily) or jobs will age out between
   runs and be missed entirely. Adjust cron accordingly.
3. Purge older rows from the committed snapshot on next `run -j` (purge
   already exists via `purgeStaleAndOffMarket`).
4. **Acceptance:** new snapshot contains only jobs posted in the last 3
   days; scan summary shows fewer, fresher rows; badge count from (A) is now
   meaningful ("what's new in the last 3 days").

### C. Apply tracking ("flag as applied?" on Apply click)

**State of things:** JobCard's Apply is a plain `<a href>` to the posting.
The hosted site is static (Cloudflare Pages, no API) — persistence must work
client-side; the local serve API can sync later.

1. **localStorage first (works on the static site + phone).** Intercept
   Apply clicks (JobCard): `confirm('Mark this job as applied?')` → save
   `{source, external_id, appliedAt}` to `localStorage` (key:
   `jobhopper.applied`). Card shows an "Applied <date>" badge; applied jobs
   get a subtle visual state (e.g. reduced opacity + badge).
2. **FilterBar:** "Applied / Not applied" filter option so you can hide what
   you've already done.
3. **Sync into the repo (optional, phase 2):** local `serve` API endpoint
   `POST /api/jobs/:source/:externalId/applied` that writes an
   `applied_at` column (ALTER TABLE jobs ADD COLUMN, migrations via
   connection.ts pragma check) so scheduled snapshots can carry it. Then the
   phone's localStorage merges with committed state. Decide after phase 1
   proves useful.
4. **Acceptance:** clicking Apply on the phone asks, then badges the card;
   reload keeps the state; "Not applied" filter hides applied cards.

### Order of work

1. B first (one-line change + cron check — immediately improves signal). — DONE
   (TARGET_MARKET_MAX_AGE_DAYS = 3, scan runs every 3h, nothing ages out unseen.)
2. A (export dedupe + first_seen, then web badge + toggle). — DONE
   (first_seen stamped at export from the previous committed snapshot; merge
   preserves it; web shows a New pill + New-only toggle, 3-day window. The
   next CI scan stamps all existing rows once — everything is New for one
   cycle, then decays.)
3. C phase 1 (localStorage) — DONE. C phase 2 (DB sync) — DONE.

### Decision log

- **2026-10-11 — purge keeps history (user decision).** `cleanup` now deletes
  only noise: off-market rows and stale rows that were never judged/applied.
  Judged and applied rows are always kept — they are the scan/application
  history the user tracks and wants to graph at the end of the cycle. The
  committed snapshot likewise accumulates (merge never drops rows).
- **2026-10-11 — Workstream A done.** All three workstreams (A/B/C) complete.
  Remaining backlog: application-history graph (end of cycle), CLI/HTML date
  display timezone cleanup (low priority).

---

Saved 2026-10-10. Working tree clean at `4cc0465`.

1. **Fix `String(undefined)` externalId (DONE — see commit below).**
   Caveman review caught it: `p.id` is optional, so a malformed SmartRecruiters
   posting produced `externalId: "undefined"` and a garbage URL. Fix: drop
   id-less postings in `smartrecruitersJobsFromPage` before mapping.

2. **Confirm CI is actually judging. (DONE 2026-10-10 — local run.)**
   Judge loop hit italy-roles (12), spain-roles (30), netherlands-roles (22),
   exited clean, snapshot intact at 155 rows / 23 verdicts. Remaining: merge
   `cline/0ad05` to main so scheduled CI runs pick up the fix (scheduled runs
   execute on main, not the branch).

3. **Judging backlog. (ON HOLD 2026-10-10 — batch 1 done, 10/10 exit 0.)**
   Per-ID judging works reliably; `--all --limit 10` hangs (one slow model
   call blocks the batch). Detached loop: `setsid nohup /tmp/jloop.sh`
   (sequential, 200s timeout each, 5s spacing). 15 judged 2026-10-10.
   Snapshot verdict count lags DB until next `run -j` regeneration.
   ON HOLD per user — no more judging runs until the list is finished.
   NOTE: judging is the only paid step (OpenRouter key); everything else here
   uses free public APIs.

4. **Decide on the `description: ''` gap. (DONE 2026-10-10 — option (a/c) hybrid.)**
   SmartRecruiters judges on title + location only; Recruitee/Teamtailor carry
   full descriptions. Options: (a) fetch `/v1/companies/{token}/postings/{id}`
   per posting (best verdicts, N extra requests — 412 for NielsenIQ, needs
   throttling/caching); (b) accept title-only and document it; (c) lazy-fetch
   descriptions only at judge time for shortlisted rows. Lean: (c), later.
   UPDATE 2026-10-10: detail endpoint verified live —
   GET /v1/companies/{token}/postings/{id} returns jobAd.sections
   (jobDescription, qualifications, companyDescription,
   additionalInformation; HTML, needs stripHtml). No API blocker.
   IMPLEMENTED 2026-10-10 (`969e297`): market-gate survivors fetch full text
   at scan time (sequential, failures keep ''). Live check: NielsenIQ's fresh
   survivor got 5,110 chars; Averna correctly got none (no target-market rows).

5. **More boards. (DONE 2026-10-10 — probed, nothing registered.)**
   Probed 7 SmartRecruiters boards keyless: Averna1 (15, 0 mkt), Freshworks
   (126, 0 mkt), Sandisk (0), Flywire1 (46, 3 ES), HireVue (2, 0 mkt),
   InformaGroupPlc (152, 1 NL), TaylorMade (0). The 4 market hits all died at
   the role/freshness gates (Payroll/Sales/stale). Zero new rows — per ponytail,
   registered nothing. Personio still blocked (no populated board found;
   Aily Labs / Hypatos unprobed — needs their tokens, not keyless-searchable).

6. **Prune `archive/local-judge-run`. (DONE 2026-10-10.)**
   Stash content was fully in HEAD; branch deleted.

7. **Online results without pulling code. (OUT OF SCOPE for now.)**
   Problem: today the only way to see jobs/verdicts is pulling the repo and
   reading the snapshot or running the UI locally. Want: jobs stored somewhere
   online (free) + UI readable online, no pull needed.
   Constraints: repo is private (? confirm); SQLite DB is local-only and not
   committed; UI reads the committed jobs.json snapshot.
   Options to evaluate (free tier):
   (a) GitHub Pages from the repo — snapshot + a static UI published on each
       CI run; private repo => Pages site still needs auth (Enterprise) or make
       the published slice public. Check repo visibility first.
   (b) Commit a rendered static HTML dashboard (already generated per tab) and
       read it via github.com file view — zero infra, ugly but works today.
   (c) Free hosted DB (Supabase/Neon/Turso) + Vercel/Netlify/Cloudflare Pages
       frontend reading it — proper app, needs secrets + small adapter.
   (d) CI posts a verdict digest (top YES/STRONG rows) somewhere readable:
       PR comment, commit message body, Discord/Slack webhook, email.
   Lean first step: (d) digest via webhook + (b) committed HTML, then (a)/(c)
   if daily reading justifies it. Decide: who reads (just you?), how fresh
   (each 3h run or daily?), public-vs-private tolerance for job data.

8. **Caveman code review. (QUEUED — after all other todos.)**
   Full `/caveman-review` pass over the finished work, per user request.

## Plan — Automated CV tailoring (added 2026-10-25, after main @ `8ba9207`)

**State of things:** CVs are hand-made PDFs in `~/Desktop/Personal/Documents/Curriculum`
(12 variants), and `profile/cv.txt` is flat text used only for judging. Nothing in
the CLI can produce a CV, so every application means a manual re-tailor. Judging
already has the LLM plumbing (`src/judge/openrouter.ts`) and profile ownership
(`src/profile/cv.ts`).

**Approach:** the model selects and orders; it never writes facts. A structured
document feeds a deterministic renderer, and a fact gate re-reads the rendered
text before the file is written.

1. **`profile/cv.json` is the source of truth.** Employers, dates, a bullet pool
   per role, skills rows, projects, education. Committed like the rest of
   `profile/`.
2. **`src/cv/render.ts`** renders one A4 page with pdf-lib (new dependency).
   Fixed layout, so the same document and plan always produce the same PDF. If
   content overflows, bullets are trimmed from the longest role but never below
   3 (current role) or 2 (older roles), and the trim is reported, never silent.
3. **`src/cv/tailor.ts`** asks the model for a plan (`headline`, `summary`,
   `skillOrder`, `experienceOrder`, `bulletOrder`, `projectNames`, `keywords`).
   `validatePlan` rejects any employer, skill label, project or bullet string
   that is not verbatim in `cv.json`, caps bullets at 5 (current) / 3 (older),
   and repairs em/en dashes into parentheses or commas.
4. **`src/cv/facts.ts`** re-checks the rendered text: years and percentages must
   exist in `cv.json`, an em or en dash fails the render, dropped employers and
   projects warn. A failed check refuses to write the PDF.
5. **CLI:** `cv render [-o path]` for the base CV, `cv tailor <id> [-o dir]` to
   write `applications/<company>_<title>_<source>_<external_id>/cv.pdf` plus
   `plan.json` (the plan is an artifact, so a bad selection can be inspected
   without paying for another call).

**Acceptance (verified 2026-10-25):**
- `npm test` green, 9 new cases covering wrapping, schema errors, the fact gate,
  plan validation and a real PDF render.
- `cv render` produces a one-page PDF matching the hand-made 2026 CV layout.
- `cv tailor 7109` and `cv tailor 7113` produced different, posting-specific
  plans from the same document; both passed the fact gate on first write.
- The gate caught two real model errors during the run: an em dash in a summary,
  and a project name typo ("RA Bot" for "REA Bot") which was rejected.

**Decisions:**
- **Selection, not generation.** The model may re-word only the headline and
  summary; bullets must be copied verbatim, which is why `bulletOrder` matching
  is exact-after-normalisation.
- **The gate is fatal, not advisory.** Same reasoning as the judging verdicts:
  a CV that claims something the profile cannot back is worse than no CV.
- **No cover letter yet.** Deliberate: prove the CV path first (it is the artifact
  every application needs).
- **Render failures stay loud.** A CV that will not fit one page throws with the
  reason instead of silently shipping two pages.

**Next:** cover letter from the same plan, then the apply adapter
(`apply <id>`): ATS detection from the URL, form fill, upload of
`applications/<stem>/cv.pdf`, stop before the bot check.

## Feature — Auto-fill from the job cards (added 2026-10-26)

**What ships.** A third action on every card, *Auto-fill & apply*, opens a
dialog that runs tailor → cover letter → **a visible browser window with the form
filled**. The human reviews and clicks Submit there; the tool never clicks Submit.
The dialog flips to "Submitted" when the confirmation page appears, and the card
keeps a matching chip ("Waiting for you" → "Submitted"). Artifacts land where the
CLI puts them: `applications/<company>_<title>_<source>_<external_id>/`.

There is still a headless mode (`mode: "fill"`, no window, never submits) for
artifact-only prep; the card action uses `mode: "review"`.

**Where it runs.** The work is local: it needs the CV, `profile/applicant.json`
and a headless browser. `jobhopper ui` owns it; the dialog talks to that server.

Two origins, one feature:
- **Local UI** (`jobhopper ui`): same-origin `/api/*`.
- **Hosted UI** (jobhopper.pages.dev): the static page first probes
  `/api/status` on its own origin (404 there), then `http://localhost:3333`.
  With the local server running, the hosted card is a thin client and fills the
  form on the user's machine. Without it, the button is disabled with
  "Auto-fill runs on your machine: start `jobhopper ui`", and a hint under the
  results count explains it. On a phone or another computer there is no local
  server, so the hosted button stays disabled — by design, not by accident.
- Brave/Chrome may ask for local-network permission (Private Network Access).
  The server answers the PNA preflight (`Access-Control-Allow-Private-Network`),
  and a blocked probe degrades to the disabled state.

**API (local server):**

| Endpoint | Purpose |
|---|---|
| `POST /api/prep` `{source, externalId, steps?, force?, mode?: "fill" \| "review"}` | Start a run → `202 {runId}`; `409` if one is running; `409 {code:"no-display"}` when review needs a desktop |
| `GET /api/prep/:id` | Poll `{run}` (status per step, result) |
| `GET /api/prep/latest[?source&externalId]` | Hydrate card chips in one request |
| `GET /api/artifacts?source&externalId&file=` | `cv.pdf`, `letter.pdf`, `letter.txt`, `form.png`, `plan.json` only |
| `GET /api/status` | Bridge probe, answers `{ok, app, prep, display}` JSON |

**Implementation.** `src/apply/prep.ts` owns the run registry and the sequence;
`serve.ts` exposes it; `web/src/lib/prep.ts` is the client (probe, start, poll,
artifact URLs); `PrepDialog.tsx` renders progress and results; `JobCard` renders
the button and the "CV ready" chip; `App.tsx` probes once and keeps a
`prepByKey` map.

**Caching.** `plan.json` now stores `descriptionHash`. Re-clicking a card reuses
the CV and letter when the description is unchanged (0 model calls, ~40 s for the
fill only). `force: true` (or the dialog's "Force re-prep") re-runs the model.
The fill runs one at a time; tailoring can overlap.

**Verification (2026-10-26):**
- API: 7239 `[cv, letter]` → done in 120 s; second run → both steps reused, 0 ms.
- API: 7238 `[fill]` → 11 filled, 0 blockers (the two US questions answered "No"
  from `profile/applicant.json`).
- UI on `localhost:3333`: dialog ran cached CV + letter + 36 s fill, 9 filled,
  screenshot rendered, no console errors.
- UI on a second origin (`:4173`, static `web/dist` + `jobs.json`, the same shape
  as the hosted deploy): bridge probe resolved `localhost:3333`, button enabled,
  run completed with the screenshot. A job present only in the snapshot (not the
  local DB) returns 404 and the dialog says to run `jobhopper scan` — honest,
  because prep needs the description.
- `npm test`: 67 pass (added `descriptionHash`), `tsc` and `vite build` clean.

**Decisions:**
- **Submit stays human, but it is a button now.** `runPrep` never clicks Submit;
  `mode: "review"` opens the filled form and watches for the confirmation page
  (45 min cap). The CLI's `apply --review` runs the same path, so there is one
  implementation.
- **A waiting review must not block other fills.** Review runs bypass the
  headless fill queue (they are idle while a human reads); headless fills stay
  serialised.
- **No display, no dead end.** Without `DISPLAY`/`WAYLAND_DISPLAY` the endpoint
  answers `409 no-display` and the dialog shows the exact `apply <id> --review`
  command with a copy button. The job id only appears in that fallback.
- **Honest blanks.** Only fields the form actually has are reported as blank;
  absent optional fields (GitHub, consent) are not "missing".
- **Cache on description hash, not timestamps.** Editing the posting re-tailors;
  an unchanged posting never pays twice.
- **Local-only by construction.** Nothing is uploaded; the hosted page only ever
  calls the user's own machine.


## Plan — Provider coverage for auto-fill (added 2026-10-26)

**Survey of the local DB (140 rows).** `greenhouse` 131: 62 on job-boards.greenhouse.io
and 69 embedded on company domains (Elastic 32, Datadog 17, N26 12, Okta/MongoDB/Stripe/Airbnb 8).
`ashby` 8. `smartrecruiters` 1. The registry also lists lever/workable/teamtailor/recruitee
boards with no current rows.

**Done (`feat(apply): resolve custom-hosted Greenhouse forms`).** The filler now finds the
real form instead of assuming it is on the posting URL: page form → `embed/job_app` iframe →
Apply link → Apply button, with one retry for client-rendered careers pages. It ends on the
standard Greenhouse embed page, so the existing fill/verify logic is unchanged.
Live-tested headless: Elastic 11 fields, N26 10, Datadog 10.

**Remaining, in priority order**

1. **Profile answers — done 2026-10-26.** `questions` now carries notice period (1 month)
   and right-to-work ("Everywhere"); `questionsFor()` derives "currently based" from
   city+country and picks the salary expectation from `salaryByCountry` (NL/ES/IT/default)
   using the posting location. Per-application `answers.json` still wins for one-offs.
   Datadog's demographic-survey consent stays unticked on purpose.
2. **Answers for required react-selects — done 2026-10-26.** A placeholder ("Select...")
   used to read as a value, so required dropdowns were never reported; fixed, and the
   sponsorship/citizenship/residency/located-in answers plus the "how should we communicate"
   checkbox group are filled. Elastic now 18 fields / 0 blank, N26 13 / 0.
3. **Ashby adapter (8 jobs).** Hosted app at `jobs.ashbyhq.com/<org>/<id>/application`.
   Probe its field ids, then implement the same `ApplyResult` contract.
4. **SmartRecruiters (1 job).** Probe whether it serves a fillable form or a one-click UI.
5. **Lever / Workable / Teamtailor / Recruitee.** No current rows; add adapters when they
   appear, behind a capability registry so "no adapter" is reported, not faked.

**Shape.** Split `src/apply/greenhouse.ts` into provider modules behind a common interface
(`resolveUrl(job)`, `fill(page, ctx)`), with the shared attach/verify/answer helpers kept once.
`resolveProvider(job)` stays the single entry point; unsupported ATS still produce the CV and
letter and report the gap. Nothing in the pipeline ever clicks Submit.

## Fix — a failed fill hands the form to you (added 2026-10-28)

**Symptom.** On Planet Labs PBC the fill died with `locator.click: Timeout 20000ms exceeded`,
resolved to `li#iti-0__item-nl.iti__country` — and the dialog offered no way forward, so the
application could not be retried at all.

**Root cause.** `pickCountry` matched `[class*="select__option"], [role="option"]`. Greenhouse's
phone widget (`intl-tel-input`) keeps 150+ hidden `<li class="iti__country" role="option">` rows
in the DOM, so "Netherlands" resolved to the phone widget's invisible item instead of the
react-select option. Clicking it could only time out.

The reported trigger was the reviewer typing into the page while the fill ran, which closes the
react-select menu; with no `select__option` left, the union selector matched the phone widget's
rows. Typing explains the trigger, not the failure mode: a closed menu should make the country
blank, never hang on a hidden element. Both the selector and the 20 s click were bugs.

**Behavior now.**
1. `pickCountry` reads only the open react-select menu and requires the option to be visible.
   A hidden match returns `null` (country reported blank), never a 20 s click timeout.
2. Any failure after the form has mounted is non-fatal in review mode: the browser stays open
   at the partially filled form, `run.fillError` says what stopped, and the dialog switches to
   "The form is open, but auto-fill stopped — finish the rest by hand". Headless and
   auto-submit runs still fail loudly.
3. A failed run is no longer terminal: the dialog shows *Open the form again* (reuses the
   cached CV/letter) and *Re-tailor and retry*, plus CV/letter/posting links. The full
   Playwright call log moves behind a "Technical detail" disclosure; the step line keeps only
   the first sentence (`briefError`).

**Verification.** A DOM fixture with 152 hidden `iti__country` rows reproduced the old
resolution (`index 152`, `#iti-0__item-c152`, invisible) while the new locator picked the
visible `select__option`. `npm test` 70 pass, `npm run build:web` clean. Live re-run of the
Planet Labs posting still needs a human submit, as before.

## Fix — prepare a snapshot-only role without a local scan (added 2026-10-29)

**Symptom.** The hosted page lists roles from the committed snapshot; the popup posts only
`{source, externalId}` to the local server, which resolves it against the local SQLite. A role
CI found but this machine never scanned (or one purge removed) returns 404, and the dialog says
to run `jobhopper scan` — advice that cannot work for a posting older than the 3-day ingest
window.

**Approach.** Let the page send the row it already rendered. The server still prefers the local
row (its id, applied flag, freshest description) and falls back to a validated payload with
`id: 0`; nothing may write to the DB with that id. Artifacts are addressed by
`source + external_id + company + title`, so CV/letter links work for non-local rows too.

1. `jobFromPayload()`: source/external_id must match the request, company/title/http(s) url
   required, description capped at 60k.
2. `serve.ts`: `getJobByExternal() ?? jobFromPayload(body.job)`; the `409 no-display` carries
   the local id (or `null`); `/api/artifacts` accepts company+title for unknown rows.
3. Web: `startPrep` sends the job; `artifactUrl` adds company+title; the no-display CLI hint
   uses the server-resolved id and is hidden when the role is not local.
4. Tests for the validator; Playwright check of the handoff/failed dialog states.

**Acceptance.** A role present only in `jobs.json` runs prep from the hosted page with the local
server running; CV and letter links open; a failed run still offers retry.

**Hardening (from review).** The server used to answer `Access-Control-Allow-Origin: *`. With the
job payload in the request, a remote page could POST `{mode:"fill", job:{url:<its own form>}}` and
the filler would attach the CV there (`resolveAts` falls back to `source` for company-hosted
boards). Now only `https://jobhopper.pages.dev` and loopback origins (`localhost`/`127.0.0.1`, any
port) may call the server; everything else gets 403 before the body is read. Preview deployments
are excluded on purpose, and bodies are capped at 1 MB.

**Verification.** 73 node:test cases pass (3 new: accept + mark non-local, reject mismatch/blank/
`javascript:`, cap description). Playwright against a stub bridge: a failed run renders both retry
actions with the call log collapsed; the handoff state renders the warning and the "start over"
hint; no-display renders the no-CLI-id message with no `<pre>`. Live curl: no Origin 200,
`pages.dev` + `localhost:5173` 200 with echoed ACAO, foreign origin 403 for GET, OPTIONS and POST.

## Change — the mark: the supplied crab-and-briefcase artwork (added 2026-10-29)

**Why.** The tab icon was a purple gradient and the header a lucide briefcase on a dark disc:
neither said "JobHopper", and the purple fought the warm palette. The final mark is the artwork
supplied as `job_hopper_logo_v2.svg`: a black briefcase with an orange crab (claws, eyes) on a
yellow disc and speed lines.

**Where.** The supplied file is a VTracer trace (41 paths, 1024px, no viewBox) with the wordmark,
a #FDFDF9 background and a drop shadow baked in. `web/public/favicon.svg` is that trace cropped to
the emblem (`viewBox="168 74 636 636"`), with the background and shadow paths removed so it works
on light and dark surfaces; the wordmark is omitted because the header already sets "JobHopper".
The untraced source lives at `web/src/assets/jobhopper-logo-source.svg` (not deployed). The header
`<img>` is 44px, and `theme-color` is #FDCF26, the disc colour.

**Tab icon.** One SVG is not enough: Safari and iOS want a raster, and `/favicon.svg` was the URL
browsers had cached the old purple mark under. The mark now ships as `jobhopper-mark.svg` (a new
URL, so no stale tab), `favicon-32.png` (transparent) and `apple-touch-icon.png` (180px, full-bleed
#FDCF26 so iOS does not composite it on black); all three are linked in `index.html`.

**Verification.** Playwright header captures at 1000px light, 1000px dark and 390px mobile; a fresh
profile requests `/jobhopper-mark.svg` (the cache-busted URL); PNG and SVG render at 16/32px and the
touch icon at 96px; all three assets serve 200 from `web/dist`.

## Plan — Italy coverage: boards, adapters and the judging cap (added 2026-10-29)

**Why now.** Italy is the thinnest market, and the snapshot shows three separate causes, not one.

**Measured today** (`.jobhopper/exports/jobs.json`, 292 rows):
- 51 rows are Italy-ish (17%). By source: ashby 26, greenhouse 23, workable 1, smartrecruiters 1;
  lever / teamtailor / recruitee contribute zero.
- Their verdicts: 15 `no`, 23 unjudged, 11 `weak`, 2 `fair` — only 13 of 51 are usable.
- `jobs.json` caps `italy-roles` at `limit: 30`; `run` rebuilds that tab from the cap and the
  workflow judges `judge --tab italy-roles`. With 51 Italy rows, ~21 never get a verdict.
- `isRelevantRole` matches English titles only: "Sviluppatore Backend" / "Ingegnere del Software"
  are dropped at scan time, before the judge sees them.
- `COUNTRY_ALIASES.Italy` has 9 cities; Bergamo, Brescia, Trento, Bolzano, Trieste, Parma,
  Cagliari, Bari, Palermo, Catania, Lecce, Pescara, Ancona, Udine, Monza, Varese are missing.
- One 3-day freshness window applies to every market; Italian boards often post weekly.

**The tracker** (6,427 rows) is a careers-page/ATS census, not a platform list: Workday 454,
Greenhouse 273, Ashby 224, Workable 156, Lever 134, iCIMS 73, BambooHR 72, SmartRecruiters 47,
Teamtailor 37, Personio 11, Recruitee 10. Only 32 rows are Italian-ish and most are unsupported
(intervieweb, Taleo, custom .it sites). Useful for ATS priority and for harvesting companies on
supported ATSs; not an Italian source by itself.

### A. Stop losing the jobs we already have (½ day)
1. `italy-roles` `limit: 30 → 100`; judge every Italy row, not just tab members
   (`judge --all --limit 200` after the tab pass).
2. Italian title keywords in `isRelevantRole`: sviluppatore/sviluppatrice, ingegnere/ingegnera,
   programmatore, software, backend, frontend, full stack, devops, site reliability, data engineer,
   machine learning, QA, sicurezza informatica, sistemista. Keep the gate broad; the judge still
   filters civil/mechanical "ingegnere".
3. Expand Italy aliases with the full city list plus "italia"/"italy".
4. Acceptance: 100% of Italy rows judged; ≥ 35 non-`no` Italy verdicts; before/after counts here.

### B. Widen the Italian employer base on existing adapters (1–2 days)
Seven adapters already exist; the gap is the ~60-entry, NL-centric company list.
1. One-off `scripts/discover-boards.ts`: read a careers-URL list, normalize to (ats, token), probe
   the public feed, keep boards with ≥ 1 posting located in Italy.
2. Input lists: the tracker's ~860 supported-ATS rows + Italian startup/scaleup lists.
   Add the resulting ~30–60 boards to `DEFAULT_COMPANIES` under an "Italy — live-verified" comment.
3. Acceptance: registry grows only with boards that return Italy rows; `companies verify` shows no
   dead tokens; scan stays under ~10 min.

### C. New adapters, in reachability order
1. **Workday** (`/wday/cxs/<tenant>/<site>/jobs`, public JSON; 454 companies in the tracker and
   common in Italian enterprises). Company entry = tenant + site; POST search with pagination.
2. **BambooHR** (`<company>.bamboohr.com/careers/list`) and **Personio**
   (`<company>.jobs.personio.de/search.json`) — small public JSON, EU SMBs.
3. **Careerjet** (affiliate API, 70 markets incl. Italy; free `ak`) and **Jooble** (REST key) —
   whole-market aggregators, `fetchAll` scoped to Italy.
4. **InfoJobs Italia** (developer.infojobs.net) — OAuth/partner access; probe before committing.
5. **Inrecruiting / intervieweb** (Italian ATS: Fineco, Bonatti…) — custom HTML/JSON; probe.
6. Last resort: Italian portals without APIs (Trovolavoro, Lavoro24, Monster IT, Almalaurea,
   Bakeca) — only with a robots/ToS check and fixture-tested parsers.
Avoid: LinkedIn, Indeed, Glassdoor (no public API; ToS).

### D. Freshness and language policy
- Try 7 days for Italy/Spain (weekly boards), keeping 3 for NL — then measure noise.
- Italian postings may prefer an Italian CV/letter; separate decision, today everything is English.

**Order.** A (immediate, measurable) → B (cheap coverage) → C1 Workday → C3 Careerjet → C2/C5 → D.
Every adapter gets a fixture test and a `verify` entry; no scraping without a robots/ToS check.

**Overall acceptance.** Italy rows/week ≥ 3× baseline; judged share 100%; ≥ 3 new sources live;
scan under 15 min; no duplicate external ids; every parser covered by tests.

**Open questions.** (1) remote-Italy roles included, or on-site/hybrid only? (2) OK to register
Careerjet/Jooble/InfoJobs partner keys? (3) startups only, or enterprises too (Workday)? (4) is a
7-day Italy window acceptable? (5) Italian-language CV/letter wanted later?

### Phase A — done 2026-10-29

The leak was worse than the tab cap: `listJobs` filtered country with `location LIKE '%Italy%'`, so a
posting in "Milano" or "Roma" never entered `italy-roles` — and the judge only sees tab members. The
scan gate (aliases) had accepted those rows, which is why they sat unjudged in the snapshot.

- `matchesCountry()` is now the single country rule; `getDb()` registers it as the SQLite function
  `matches_country(location, country)`, and both `listJobs` and `searchJobs` use it for target
  countries (other countries keep the substring filter).
- Italy aliases grew to 60+ cities/regions (Bergamo, Brescia, Trento, Bari, Palermo… plus
  lombardia/piemonte/…); whole-word matching still rejects "Manufacturing", "Romania", "Barilla".
- Italian title stems in `isRelevantRole`: sviluppator, programmator, sviluppo software,
  ingegnere informatico — the gate used to be English-only.
- `italy-roles` `limit: 30 → 100`, so the tab (dashboard + judge) covers the whole market.
- Tests: 75 pass, including a DB test that "Milano, Lombardia"/"Bergamo" match Italy and
  "Berlin, Germany" does not.

Local DB is stale (165 rows vs the 292-row snapshot): 14 Italy rows, and "Rome"/"Milan" were invisible
to the old filter. The real before/after comes from the next CI scan (dispatched after the push):
51 Italy rows / 23 unjudged before; acceptance is 0 unjudged and ≥ 35 non-`no`.

### Phase A — measured (scan 40955668545, 2026-10-29)

Like-for-like with `matchesCountry` on the previous vs new snapshot:

| snapshot | Italy rows | no | unjudged | weak | fair | usable |
|---|---|---|---|---|---|---|
| before | 32 | 14 | 9 | 7 | 2 | 9 |
| after | 32 | 16 | 6 | 8 | 2 | 10 |

The fresh `italy-roles` tab now holds 7 rows (city-only locations included). The scan fetched 15,351
postings, kept 44 target-market/fresh/relevant, and dropped 14,439 off-market + 103 off-role.

**What this means.** The alias/judge leak is fixed (unjudged 9 → 6), but the ceiling is supply and
freshness, not filtering:
- CI rebuilds the DB every run, so the tab and judge only see this run's 44 inserts. The 6 remaining
  unjudged rows are historical snapshot rows older than the 3-day window, so they are never re-fetched
  and never judged.
- Only 7 fresh Italy rows existed this run; the other 25 in the snapshot are history.
- The `Docebo — Biassono, Italy; [object Object]` location is stale data from before the Ashby
  `secondaryLocations` fix; the live board returns plain strings. Not a live bug.

**Next levers, in order.** (a) Backfill judgments for historical snapshot rows (the 6, and any future
ones) so the UI never shows an unjudged role; (b) Phase B boards — the real volume; (c) decide the
7-day Italy window, which trades freshness for volume; the judge is the quality gate either way.

### Phase B — measured (2026-10-29)

Normalised the public tracker (6,427 companies) to supported ATS boards: 668 new boards after
removing the 145 already in the registry. Probing all of them with the real gate (Italy + role +
3-day freshness) left **4 boards / 5 roles**: AECOM (mechanical/electrical engineer), Intuitive
(field service), Camunda (sales engineer) — none software — and Docker (one forward-deployed
engineer, EMEA). Only Docker was added.

The tracker is a US-centric hiring.cafe census: useful as an ATS-priority map (Workday 454,
Greenhouse 273, Ashby 224, Workable 156, Lever 134, iCIMS 73, BambooHR 72, SmartRecruiters 47,
Teamtailor 37, Personio 11), not as an Italian employer source. Phase B cannot move Italy; volume
lives in Phase C (Workday + aggregators) and in the freshness decision.

### Backfill — verified

The 21:19 scan (run 40956992126) judged 50 snapshot rows, 0 failures; Italy unjudged fell 6 → 3 and
80 rows across all markets remain because of the `--limit` cap. The CI call now passes
`--limit 200`, so the next run clears the backlog in one pass.

### What the tracker actually is (2026-10-29)

It is a **hiring.cafe coverage worklist**, not a platform list and not hiring.cafe's index. Status
counts over its 6,427 companies: 3,341 "Supported/Already Live (>= hiringcafe)", 532 "Missing Jobs
(< hiringcafe)" (hiring.cafe has *more* jobs than the tracker's fleet), 591 "Deferred (No US jobs;
international gap + fix noted)", 305 "Unsupported … (Not English)", 546 "disqualified by fleet
triage". Only 2 `.nl` hosts and 32 Italian-ish rows.

So the sheet is US-first by construction — non-US employers were deferred or blacklisted, which is
why it understates hiring.cafe's NL/IT coverage. hiring.cafe itself indexes employer career sites and
ATS boards (no public API; [robots.txt](https://hiringcafe.com/robots.txt) disallows `?searchState=*`,
`/company/`, `/b/`, `/req/`, and its terms do not invite scraping) — the same layer our adapters read.
Use the sheet as an ATS census only (Workday 454, Greenhouse 273 …), and source the Italian company
universe elsewhere (aggregators, Italian startup lists, Workday tenants). Do not scrape hiring.cafe.

### Better universe — measured (2026-10-29)

Two passes beyond the sheet:

1. **Italian employers' own domains** (40 picked by hand: fintech, SaaS, marketplaces, scaleups).
   Four supported boards detected — Scalapay (Lever), Job&Talent (Lever, already known), Cleafy
   (Workable, dead) and one Teamtailor false positive on `app.teamtailor.com`. **Zero** fresh Italian
   software roles. Most Italian careers pages are JS-rendered or run on Italian ATSs (intervieweb,
   Taleo, Infor) that the detector cannot see.
2. **Workday tenants from the tracker** (386 probed, one list page each). Exactly **one** board had
   fresh Italian roles: Ciena — two Milan roles (software/firmware + mechanical), both with dates and
   descriptions when fetched through the new adapter.

So the ATS layer reachable from this sheet really is thin for Italy; the missing volume sits in
aggregators (Careerjet, Jooble, InfoJobs) and Italian-native boards, not in more company harvesting.
The Workday adapter ships anyway (token `tenant|shard|site`, no key, list paging with details only
for target-market postings) and Ciena is registered; it is ready for any tenant we learn about.

## Change — the confetti waits for the tab (added 2026-10-29)

The Submitted burst mounted with the result, which arrives while the job window usually still has
focus — so the user never saw it. `Fireworks` now fires immediately only when JobHopper is visible
and focused, otherwise it waits for `visibilitychange`/`focus` and unsubscribes on unmount.

Verified with Playwright against the local UI: hidden at mount → 0 canvases, after `visibilitychange`
→ 1 (screenshot `fireworks-return.png`); visible + focused at mount → 1 immediately.

### Scraping policy — decision (2026-10-29)

**Verdict.** Scraping is a last-resort *discovery* channel, never an apply channel. APIs first:
Careerjet/Jooble/InfoJobs partner feeds give structured rows plus canonical URLs and are sanctioned.
Checked today: `careerjet.it` robots and `trovolavoro.it` robots disallow `/` for generic crawlers;
`it.jooble.org` disallows the apply/redirect paths; `infojobs.it` serves no usable robots. None of
those four should be scraped.

**Where scraping is acceptable.** Only a board whose robots *and* ToS allow it, at a low rate, with
an identifying UA, cached responses, and public listing data only (no login walls). `lavoro24.it`
robots allows most paths (only the report form is disallowed) — ToS still needs a read before adding.

**Binding to auto-apply.** Key on the destination, not the source: resolve the final URL, detect the
ATS, then
- supported ATS — today only `greenhouse` (`SUPPORTED` in `src/apply/ats.ts`): prep can fill, a human
  still submits;
- unsupported ATS or board-hosted form: open in review mode for a human; never automate
  LinkedIn/Indeed/InfoJobs application flows (login, CAPTCHA, ToS).

So "scrape + auto-apply" only becomes real after the filler supports more ATSs (Lever, Ashby,
Workday), and even then only for jobs that end on those ATSs.

**Quality rules.** A scraped row enters the DB only with a canonical employer URL (not an aggregator
redirect), a full description (fetched from the employer page when the board truncates), a stable id
(URL or board id) and source attribution. Dedupe on canonical URL + company/title/location, not the
board id. Track per-source verdict distribution and applied rate; downweight noisy sources.

**Order.** APIs with keys → measure → add ATS fillers (Lever, Ashby, Workday) → scraping only if a
board that matters allows it and has no feed.

## Change — the board is software-only (added 2026-11-02)

The Italy list mixed sales, consulting, mechanical, fashion, creator and intern roles: `isRelevantRole`
matched bare "engineer"/"developer" and the generic word "music". Three layers now:

- **Gate** (`src/market.ts`): bare "engineer"/"developer" are gone; software compounds stay
  (software, front/back/full-stack, devops, SRE, data/ML/AI/cloud/platform/infra/security/QA,
  mobile/iOS/Android, embedded/firmware) plus Italian stems. Intern/junior/graduate titles are dropped
  outright. Music keeps production roles only, so "Content Creator & Strategist" at a music company
  no longer qualifies.
- **Snapshot scope** (`inSnapshotScope`, used by `run -j`): the merge no longer carries rows that fail
  the current gate; applied rows are always kept. This cleans the rows scanned under the old gate.
- **UI** (`App.tsx`): the default match filter is now "Hide rejected" (`relevant`), so `no` roles are
  hidden on first load; "All roles" is one click away.

Verified: 81 tests; Playwright against the built app: 157 of 308 rows by default, 11 of 34 for Italy;
the new gate drops 23 of the 34 current Italy rows, and the scope filter leaves 6 software roles.

## Company discovery — what the big boards actually do (added 2026-11-02)

**hiring.cafe, from the founders themselves.** The [scaling post](https://blog.hiring.cafe/p/scaling-hiringcafe-from-0-to-1m-users)
says every job is scraped from employers' career pages, never user-posted; it started as a
spreadsheet of hundreds of employers plus search dorks like `"job openings" site:greenhouse.io`.
In the [4.1M-jobs Reddit thread](https://www.reddit.com/r/ChatGPT/comments/1mt2trl/) co-founder
u/hamed_n adds the pipeline: crawled the internet for company URLs, verified ~100K career pages
(Mechanical Turk + Dunn & Bradstreet), an agent finds each career page, crawls them **3×/day**
through residential proxies, and feeds raw postings to ChatGPT for structured JSON (salary, remote,
location). No LinkedIn or Indeed.

**The open-source counterpoint.** [ats-scrapers](https://github.com/kalil0321/ats-scrapers) publishes
a free dataset with **5.06M jobs, 80,390 companies, 64 sources** (MIT): EURES 1.49M, Bundesagentur
1.01M, Workday 728K, SuccessFactors 321K, Oracle 297K, SmartRecruiters 244K, iCIMS 211K, Greenhouse
179K, Lever 72K, Welcome to the Jungle 90K. Its schema carries `country_iso` and `apply_url`, and it
ships per-ATS tenant lists (`name,slug,url`) — i.e. a ready company index.

**The shared architecture.** (1) a large verified **company index** with ATS/slug/URL, (2) **source
adapters** — ATS JSON APIs and public feeds first, HTML only for the tail, (3) one normalized schema
with LLM extraction for messy fields, (4) frequent polling + liveness + dedupe on canonical URL.

**What JobHopper copies, and what it skips.** Skip the 100K pages, residential proxies and 3×/day
scrape: we target three countries. Copy the company index and the feed breadth:
1. **Italian company index from the MIT dataset** — filter `country_iso=IT` on the per-ATS CSVs,
   take `company + ats + apply_url`, probe with the adapters we already have, keep the live ones.
   One-off job, committed as a curated list; refresh monthly.
2. **EURES adapter** — the EU public employment feed (1.49M rows in that dataset, covers IT/ES/NL).
   This is the single biggest sanctioned coverage lever, bigger than any Italian board.
3. **Welcome to the Jungle** next (EU tech, 90K rows), then Workday tenants from the index.
4. Scraping stays last: only a board that matters, robots/ToS permitting, discovery only.

**Acceptance.** Italian employers with live boards added; EURES live; Italy rows/week up without
lowering the judge's bar; scan under 15 min; every new source fixture-tested.

## EURES — probed, not enabled (added 2026-11-02)

The API works (unauthenticated `POST /api/jv-searchengine/public/jv-search/search`, `LAST_WEEK`,
1,211 Italian rows/week), but it is not a software source: 400 Italian rows and 100 Spanish/Dutch
rows contained **zero** software titles, and only 19 rows were genuinely *created* in three days
(the rest are old vacancies republished in bulk). The 1.49M EURES rows in the open dataset are
history, not fresh openings. Adapter + 5 tests are kept in `src/sources/eures.ts`, deliberately **not
wired into the scan** (a 20s fetch that the role gate drops is pure cost).

The probe also caught two gate false positives — `ios` inside "sanitari-os" and `dj` inside
"a-dj-unto". `isRelevantRole` now matches keywords on word boundaries (stems like sviluppator /
desarrollador keep prefix matching) and the Spanish/Dutch stems were added.

## Italian company index — first slice (added 2026-11-02)

The open [JobHive dataset](https://github.com/kalil0321/ats-scrapers) small-ATS slices were streamed and
filtered to `country_iso=IT`: Teamtailor 18,061 rows → 1,209 Italian rows / 61 companies; Recruitee 16,560
→ 55 / 17; Workable 1,296 → 1 / 1. Deriving the tenant from each URL (or the dataset's `company` column)
gave 76 boards; 11 had software titles; probing each live board with the real role gate left **5 with a
live Italian software role**:

| Board | Italy software role |
|---|---|
| Accessiway (Teamtailor) | Software Developer (Backend / Full Stack) |
| Idealista (Teamtailor) | Backend Developer (Regold) |
| ISS International (Teamtailor) | AI / Agentic Systems Engineer |
| WeRoad (Teamtailor) | Staff Data Engineer, AI Engineer |
| Byte-code (Recruitee) | Full Stack Developer |

Added to `DEFAULT_COMPANIES`. None has a posting newer than three days right now, so this buys coverage
for future scans, not rows today. Ascom, Idealista's photographers, ISS construction roles etc. were
rejected: live Italy, zero software.

Pending bigger slices: ashby 55K rows / 344 MB, lever 72K / 351 MB, greenhouse 179K / 1.1 GB,
smartrecruiters 244K / 1.4 GB, workday 728K / 4 GB. CSV is inflated by descriptions; the parquet slices
are ~10× smaller (greenhouse 130 MB) but need pyarrow/duckdb, which are not installed.

## Big-ATS Italian import (added 2026-11-02)

Installed DuckDB in `.jobhopper/venv` and used the parquet slices (Ashby 55K rows/124 Italian,
Lever 72K/152, Greenhouse 179K/566, SmartRecruiters 244K/1,615 = 2,457 Italian rows). Deriving the
tenant from each URL gave 207 boards; 34 had software titles; probing with the live role gate left
**20 new boards with a live Italian software role**, now in `DEFAULT_COMPANIES`: Kong, Veliù,
SurveyMonkey, Anyone AI (Ashby); Sysdig, Keyloop (Lever); Speechify, Shopfully, Capco, Nozomi
Networks, Hudl, Nearform, Ping Identity (Greenhouse); Sopra Steria, Devoteam, Max Mara, SIA,
Kanadevia Inova, Everience, Stäubli (SmartRecruiters). Satispay, Docebo, Doctolib and Telnyx were
already registered.

Rejected as non-software despite matching the gate: Auto1 ("Auto Mobile" car buyers), Renesas test
engineers, Turner & Townsend (construction QA/QC), Somfy and Wabtec (electronics/rail), Talan and
Lifted (cybersecurity consulting), ZURU (toys). Pending: Workday (728K rows; 453 MB parquet) and
custom-domain rows whose tenant cannot be derived from the URL.

## Workday slice — no Italian software (added 2026-11-02)

The Workday parquet (728K rows) has 1,101 Italian rows across 190 tenants; 17 had software titles. Probing
the live CXS APIs left four matches and **all four are hardware/QA**, not software: Allegro Micro (systems
engineer), Copeland (QA & lab manager), Thermo Fisher (PDS QA), Rockwell (software test). Nothing added;
Workday's Italian footprint is retail/manufacturing, matching the earlier 386-tenant probe (Ciena only).

After the 20-board import, the scan fetched 22,345 postings (was 16,205), added 53 new (was 40), dropped
106 unrelated, and the snapshot grew to **194 rows / 13 Italian / 8 visible**, including Nearform (fair)
and Hudl (weak) from the new boards.

**Where the remaining gap is.** The pipeline is now company-first and repeatable: dataset → Italian rows →
tenant → live probe → registry. The limit is adapter coverage: we support 8 ATSs, while the dataset's
biggest non-Workday sources are SuccessFactors (321K), Oracle (297K), iCIMS (211K) and Phenom (133K), none
supported. Custom-domain rows (no derivable tenant) are also lost. Those adapters, not more scraping, are
what closes the gap to hiring.cafe's 100K career pages.

## SuccessFactors adapter + 8 Italian boards (added 2026-11-02)

SuccessFactors exposes two credential-free feeds: Recruiting Marketing RSS at `https://{host}/sitemal.xml`
and legacy `Job-Listing` XML at `https://{host}/career?company={ID}&...&resultType=XML`. The adapter
(`src/sources/successfactors.ts`, 3 tests) handles both, maps locations from `g:location`/title parens and
dates from pubDate / `Posted-Date`, and prefixes ids with the tenant to avoid collisions.

The parquet slice (2,954 Italian rows / 120 tenants) produced 14 software groups and **8 live boards**:
Intesa Sanpaolo (12 live Italian software roles), KPMG Italy (8), Pirelli (3), Worldline (3), msg global
(3), AVL (2), CRIF (1), Tenova (1). Rejected: Chiesi and Grünenthal (pharma QA), Alstom (cybersecurity
manager), EssilorLuxottica (audio engineer). The import/probe scripts now include SuccessFactors by default.

## Rejudge with the current profile (2026-11-02)

The scheduled scan now takes a `rejudge` input: `backfill --rejudge` over the whole snapshot with
`deepseek/deepseek-v4-pro` (quick passes use `deepseek-v4-flash`; both are configured in CI). The first
run judged 194/194 rows in ~17 minutes, 0 failures.

- Global: `no` 67 → 34, `fair` 23 → 60, `weak` 101 → 99, `strong` 4 → 1.
- Italy: 13 → 12 rows (the malformed Docebo location was dropped), visible (non-`no`) 8 → **12**.
  Every former `no` flipped: Mollie Senior Platform (fair), Mollie Platform II Build (weak), Docebo
  Cloud Engineer I (weak), Mollie Platform II Infrastructure (weak); the Docebo SRE row with
  `[object Object]` was removed by `inSnapshotScope`.
- The full model is stricter on "strong" (4 → 1) but much more willing to call platform/SRE/cloud roles
  fair once Italy is a target market — exactly the profile correction.

## Ashby form filler (added 2026-11-02)

`src/apply/ashby.ts` opens `/application`, fills the three stable system fields by id
(`_systemfield_name/email/resume`), and everything else by visible label (Ashby names the rest with
per-board UUIDs). Number inputs get numeric coercion ("EUR 80k" → 80000), radio groups read the
fieldset legend ("Are you authorized to work in the EU?"), and the privacy checkbox follows
`consentRetention`. **Nothing submits**: the form has reCAPTCHA, so `--submit` is rejected and
`--review` hands it to you.

`SUPPORTED` is now `greenhouse, ashby`; `jobhopper apply <id> --review` dispatches on the ATS.
Verified with a local fixture (every field filled, 0 missing) and a live Satispay dry-run (9 fields,
0 missing, no submission). Tests: 91.

## Lever form filler (added 2026-11-02)

`src/apply/lever.ts` opens `/apply`, fills the stable core fields by name (`name`, `email`, `phone`,
`location`, `org`, `urls[...]`, `resume`) and the `cards[...]` questions from their
`.application-label` text, handling selects, numbers, radio groups and the consent/acknowledgement
checkboxes. **Nothing submits**: hCaptcha, so `--submit` is rejected and `--review` hands it over.

`SUPPORTED` is now `greenhouse, ashby, lever`. Verified with a local fixture (0 missing) and a live
Sysdig dry-run: name/email/phone/location/org/LinkedIn/GitHub/portfolio/resume filled, the
authorization select and two consent acknowledgements ticked, and one required sponsorship question
deliberately left for the reviewer (no answer in `applicant.json`). Tests: 92.

## Fix — newest-first ordering and Today filter (added 2026-11-05)

The board claimed "newest first" but showed 7 October at the top. Root cause: `mergeSnapshotRows` keeps the
previous snapshot's order (company/scan order), `run -j` wrote it unsorted, and the React app trusted the
array. The dates on the cards are `posted_at`; old rows remain in the snapshot because the 3-day gate
applies at ingestion and the merge preserves history.

- `sortRowsByPostedAt` (src/export/html.ts) sorts the merged snapshot by `posted_at` desc, undated last.
- `sortJobs` (web/src/utils.ts) sorts every load path (injected, API, jobs.json, sample) with the same rule.
- The sidebar has a **Posted today** toggle; "New this scan" is renamed **New to JobHopper (first seen ≤3
  days)** so it is not mistaken for the posting date.
- Verified with Playwright: first card is the max `posted_at` (2 Nov), Today shows 0 because nothing was
  posted on 5 Nov. Tests: 93.


## External scheduler — Cloudflare Worker (added 2026-11-05)

GitHub's `schedule` was missing runs: with the cron at minute 0 it delayed by 1–2h and dropped slots
(the catch-up run itself took >1h in the judge step). The automatic trigger now lives in a Cloudflare
Worker (`workers/dispatch-scan`) with a Cloudflare cron `17 */3 * * *`; it calls the GitHub dispatch API
for `scheduled-scan.yml`. The GitHub `schedule` is removed, the scan has a `concurrency` group and job/
judge timeouts, and manual dispatch still works.

Setup requires a fine-grained PAT (`Actions: Read and write`) stored as `GH_DISPATCH_TOKEN`; the
`deploy worker` workflow deploys the Worker and sets its secret. Until that secret exists, no automatic
scan runs — manual `gh workflow run scheduled-scan.yml` is the fallback.

## External scheduler live (2026-11-06)

The Cloudflare Worker is deployed at `jobhopper-dispatch.asjon-dalipaj.workers.dev` with cron
`17 */3 * * *` and the `GITHUB_DISPATCH_TOKEN` secret. First real dispatch: 09:17:50 UTC → scan run
42193965658 (success). The follow-up Pages deploy hit a transient Cloudflare "Unknown internal error"
while publishing the Function; a rerun succeeded. `deploy-pages.yml` now retries the deploy three times,
so a single flaky Functions upload no longer blocks the snapshot.

The Italian candidate report's 11 unadded IT-live boards were probed: all are stale or non-software
(Auto1 purchasing, Talan cyber, LeTelezioni tutoring, Renesas test, ZURU toys, Wärtsilä-adjacent QA,
Turner & Townsend construction QA, etc.); Jobgether is an aggregator and timed out. **No additions**:
the supported-ATS Italian pool is effectively exhausted. The next Italy volume has to come from
aggregator keys (Careerjet/Jooble/InfoJobs) or new adapters (Oracle/iCIMS/Phenom), not more board harvesting.

## Local 15-minute watcher (added 2026-11-06)

`jobhopper watch --interval 15 [--publish] [--once]` runs the CI pipeline locally against the persistent
SQLite DB: `scan -a --verify` → `run -j` → `judge --tab … --quick` → `run -j` → `backfill --quick`. It
holds a `watch.lock`, starts cycles every N minutes, and `--publish` commits the exports directory (snapshot + generated dashboards) and pushes it, which
triggers the Pages deploy and keeps the hosted board aligned. The Cloudflare Worker remains the 3-hour fallback.

Also fixed in the same export path: rows whose previous `first_seen` was null are no longer stamped with
"now" (which made old rows look newly discovered); they fall back to their posted date.

Acceptance: `--once` green; `--publish` commits/pushes and the Pages deploy succeeds; local and live rows
match; lock and SSH fallback tested; runbook in `docs/WATCHER.md` + `ops/jobhopper-watch.service`.
Verified: one `--once` cycle fetched 23,723 postings, added 19, and the second export was stable. A
`--publish --once` cycle then fetched 23,632, added 1, committed `982e830`, deployed successfully, and
left **247 rows on both local and live**, newest posting 2026-11-06 09:47 UTC. The watcher also retries
the broken local `/etc/ssh` config with `ssh -F /dev/null`. Tests: 95.

## Plan — ES/NL breadth batch (added 2026-11-06)

State: the Italy supported-ATS pool is exhausted; the monthly report has 213 ES/NL candidates, while the
snapshot has 124 Spain + 71 Netherlands rows. Breadth, not Italy depth, is the remaining volume lever.

1. Probe the highest-live ES/NL candidates that are not in the registry.
2. Add only boards with real software roles in ES/NL (no sales/QA/PM boards).
3. Run a scan + export and compare snapshot size/quality.
4. Review the diff, run gates, commit.

Acceptance: registry grows by the boards with live software roles; scan exits clean; snapshot gains
ES/NL rows without adding off-role rows; `npm test` and `npm run build` green.


### Result (2026-11-06)

Added 18 boards (registry now **198**): Bjak, T-Systems Iberia, Xebia, Flexport, IMC Trading, DKB Code
Factory, KPN, Inetum Spain, IFS, CuspAI, Knowmad Mood, Mozilla, Affirm, Trading 212, New Relic, Auctane,
Eye Security, Miratech. The scan fetched 30,391 postings, kept 52, and the snapshot went from 248 to **300
rows**: **11 strong, 19 fair, 22 weak, 0 unjudged**. Live deploy verified at 300 rows / 22 strong. Two
business-development roles from Knowmad were labeled weak by the judge; the gate stays broad and the judge
remains the quality gate.

## Plan — DeepSeek fallback for AI calls (added 2026-11-06)

State: every model call is hardwired to OpenRouter (`judgePosting`, metadata extraction, CV tailoring,
cover letters), and `resolveApiKey` only knows the OpenRouter key. DeepSeek's direct API is
OpenAI-compatible: `POST https://api.deepseek.com/chat/completions`, models `deepseek-v4-pro` and
`deepseek-flash`, JSON output supported.

1. Add a provider resolver: explicit `auto | openrouter | deepseek`; `auto` prefers OpenRouter, falls
   back to `DEEPSEEK_API_KEY`.
2. Centralize chat/JSON calls in one client so all four call sites share headers, JSON mode and errors.
3. DeepSeek defaults: full `deepseek-v4-pro`, quick `deepseek-flash`, thinking disabled for judging.
4. Config/env: `DEEPSEEK_API_KEY`, `JOBHOPPER_DEEPSEEK_KEY`, `DEEPSEEK_BASE_URL`; CLI commands for the
   key, provider and DeepSeek models.
5. CI: pass `secrets.DEEPSEEK_API_KEY` to judge/rejudge and accept either key.
6. Tests for provider selection, model mapping and key resolution; docs.

Acceptance: with only `DEEPSEEK_API_KEY`, `judge`, `scan`, `cv tailor` and `cv letter` hit DeepSeek; with
both keys OpenRouter wins unless `judgeProvider` is `deepseek`; with neither, a clear error naming both
env vars; all gates green.


### Result (2026-11-06)

Provider resolver + shared `chatJson` client landed; judge, metadata extraction, CV tailoring and cover
letters all use it. `auto` chooses OpenRouter when its key exists, otherwise DeepSeek; `judgeProvider` or
`JOBHOPPER_JUDGE_PROVIDER` forces one. DeepSeek defaults are `deepseek-v4-pro` (full) and `deepseek-flash`
(quick), endpoint `https://api.deepseek.com/chat/completions`, JSON mode with thinking disabled.

Gates: 104 tests, build green. Live OpenRouter smoke returned `{"ok":true}` via
`deepseek/deepseek-v4-flash`; DeepSeek's request shape is covered by a mocked client test (no DeepSeek key
on this machine). Add `DEEPSEEK_API_KEY` locally or in repo secrets to exercise the direct path.

## Plan — Italian career-page coverage spike (added 2026-11-06)

State: 21 Italian rows in a 304-row snapshot. Supported ATS boards are exhausted; hiring.cafe's edge is a
generic crawler over employer websites with AI extraction, so the open question is whether Italian
employers expose career pages with `JobPosting` JSON-LD (or sitemaps) at a useful rate.

1. Take up to 200 unique Italian employer domains from the open dataset (URL hosts that are not ATS hosts).
2. Fetch the homepage + likely careers paths, parse `schema.org/JobPosting` JSON-LD and detect ATS widgets.
3. Count: pages reachable, JSON-LD postings, software postings, fresh postings (<=30 days), ATS fingerprints.
4. Log the measured yield and decide: build the generic crawler, target Italian ATSs, or go aggregator-first.

Acceptance: a repeatable spike script and JSON/CSV output; numbers written into NEXT_STEPS; no production
ingestion until the yield threshold is met.

### Result — Italian career-page spike (2026-11-06)

Two measurements, both in `.jobhopper/tmp-e2e/` (`career-spike.json`, `career-domains.json`,
`probe-career-pages.mjs`; research only, not committed):

1. **Whole Italian slice**: 6,512 postings, but only **168 (2.6%)** pass the software-role gate. They sit on
   **35 hosts**, mostly known ATSs: SuccessFactors 51, Workday 32, SmartRecruiters 27, Ashby 27,
   Greenhouse 17, Lever 14 (title counts).
2. **Career-page sample**: only **132** unique non-ATS employer hosts were available in the local supported
   slices (not 200). 130 were reachable; **1** exposed `JobPosting` JSON-LD; **0** software titles were
   found; fingerprints were **112 SuccessFactors**, 9 Workday, 5 Greenhouse, 1 each Workable/Recruitee/
   Phenom. The sample was also biased toward retail (Lidl, Sephora, Prada), and static HTML cannot see
   JS-rendered ATS shells.

**Conclusion:** the hiring.cafe recipe is right globally, but a generic JSON-LD career-page crawler is *not*
the first Italian lever. The missing Italian software postings are on ATSs we can already read:
Workday (Salesforce, Kion, ABB, AGCO, Copeland, Hitachi, Kyndryl, Rockwell), remaining SuccessFactors
(Chiesi, EssilorLuxottica, Grünenthal) and SmartRecruiters (Auto1). Add/probe those boards first, then
aggregator APIs; only build the crawler after a software-filtered company-domain universe exists and a
headless/sitemap sample shows real yield.

### Result — Italian ATS expansion probe (2026-11-06)

Live-probed 28 candidate boards from the software-only slice: 17 Workday tenants, 3 missing SuccessFactors
(Chiesi, EssilorLuxottica, Grünenthal) and 8 SmartRecruiters. Only **Kion Group** had a fresh (<=3 days)
Italian software title — R&D Firmware Engineer, 2026-11-04. It was added, the targeted scan fetched 2
postings, and the judge rejected the role (`no`); the board was removed. No other board had a fresh
software role:

- Auto1: 5 software, 0 fresh; Chiesi: 4/0; EssilorLuxottica: 1/0; Grünenthal: 1/0
- Workday tenants: mostly 0 fresh; Salesforce/Kyndryl/HPE/Abbott/SaxoBank returned no Italian software in
  the live feed.

**Conclusion:** the 3-day Italian ATS slice is exhausted. Do not re-probe the same boards; the next lever
is aggregator/Italian-native coverage (Careerjet/Jooble, possibly InfoJobs) or a broader employer-domain
universe, not more adapters for the same ATSs.

## Plan — Aggregator coverage: Careerjet + Jooble (added 2026-11-06)

State: the Italian ATS slice is exhausted. Careerjet and Jooble keys are the next coverage lever; both
APIs need credentials the CLI process cannot currently see.

1. Persist `careerjetAffid` / `careerjetApiKey` / `joobleKey` in config; add env fallbacks and CLI setters.
2. Careerjet: v4 API key (Basic auth, `user_ip`/`user_agent`) or legacy `affid` endpoint; query IT/ES/NL
   with software keywords.
3. Jooble: country-specific key; query Italy with one broad software keyword; respect the 500-request
   lifetime quota with a 24h throttle.
4. Add tests for response mapping, docs, and a live scan once the keys are in config.

Acceptance: `scan -a` includes both sources only when keys exist; throttles prevent burning Jooble's
lifetime quota; mappings/tests green; live scan verified with real keys.

### Result — aggregator coverage (2026-11-06)

Keys were persisted in `.jobhopper/config.json` (Careerjet AFFID; Jooble key). Live results:

- **Careerjet** (legacy AFFID): `https://public.api.careerjet.net` fails TLS but the HTTP endpoint works
  **only with a `Referer`**; the adapter now sends one. 161 unique results, 45 Italy, 10 fresh software
  titles. Nine queries (IT/ES/NL × 3 keywords), throttled to 6h.
- **Jooble** (Italy-domain key): 51 unique, 51 Italy, 6 software, **0 fresh**. One query, throttled to 24h
  to protect the 500-request lifetime quota. Jooble labels the country "Italian Republic", so that alias
  was added to `market.ts`.
- Full `scan -a`: 25 new rows (24 Careerjet, 1 Greenhouse/Grafana), snapshot 338, Italy 28. Quick verdicts:
  **1 strong / 9 fair / 15 weak**, 10 rejected.
- Caveat: Careerjet is recruiter/agency-heavy (CarusiHR, Techyon, Welyk, FORTIL, MC Engineering) and most
  weak rows are agencies. It is coverage, not direct-employer quality; the judge remains the gate. Jooble
  adds no fresh rows today.

### Result — directness quality gate (2026-11-06)

Added `src/sources/quality.ts`: aggregator rows are kept only when the verdict is **fair/strong** and the
company is not agency/consultancy-shaped (known names plus recruiter/talent/staffing/consult/agency
patterns and "our client"/"recruiting for" description phrases). Direct ATS boards are unaffected.

Cleaned the aggregator batch: **22 of 24 rows removed**, leaving one fair direct row (TomTom) plus the
Grafana direct-board row that was already kept. Snapshot: **315 rows**, Italy **21**; the aggregator feed is
now direct-employer-shaped rather than agency-shaped. Jooble still contributes 0 fresh rows.

## Bug — UI auto-fill always uses the Greenhouse filler (2026-11-11)

Symptom: `Apply with auto-fill` on an Ashby job (`jobs.ashbyhq.com/bjakcareer/...`) fails with
"no application form found" even though CV and cover letter succeeded.

Cause: `src/apply/prep.ts` resolves the ATS but its `launch()` closure always calls `applyGreenhouse`.
The CLI `apply` command dispatches correctly. Greenhouse looks for `#first_name`; Ashby uses
`#_systemfield_name`, so the form is reported missing.

Fix: one `fillerFor(ats)` mapping in `src/apply/ats.ts`, used by both prep and CLI; regression test for the
mapping; verify the live Ashby form selector.

### Result — UI prep dispatch fixed (2026-11-11)

Confirmed the job was open: `https://jobs.ashbyhq.com/bjakcareer/b1e73b18-...` serves the application form at
`/application` with `#_systemfield_name`; `#first_name` (Greenhouse) does not exist. The UI prep path was
calling `applyGreenhouse` unconditionally, so it reported "no application form found".

Fixes: `src/apply/fillers.ts` provides one `fillerFor(ats)` mapping used by both `prep.ts` and the CLI;
Ashby navigates directly to `/application` instead of relying on the occasionally-unhydrated Apply button.
Regression test added. Live prep fill now succeeds: **7 fields filled, 2 left blank**, no submit.
Tests: 112 passing; build green.

## Plan — profile doctor (2026-11-12)

State: tailoring reads `profile/cv.json`, the judge reads `profile/cv.txt` + preferences/constraints/background,
and auto-fill reads `profile/applicant.json`. Manual edits drift (e.g. `cv.json` omits remote EU while
`cv.txt`/`preferences.md` include it).

1. Add a pure profile analyzer: CV JSON validity, cv.txt/contact/headline drift, location-line drift, target
   market drift, applicant preferred location/salary markets, and consent.
2. Add `jobhopper profile doctor` with `--strict` for CI.
3. Tests for consistent and drifted snapshots; README command entry.

Acceptance: doctor reports the current remote-EU drift and consent warning; consistent fixtures pass; gates green.

### Result — profile doctor (2026-11-12)

Added `jobhopper profile doctor` (`--strict` for CI). On the current profile it reports:

- `cv.json` vs `cv.txt`: **Remote EU only in cv.txt**
- `cv.json` vs `preferences.md`: **Remote EU only in preferences**
- `applicant.json` consentRetention is true, so auto-fill ticks the retention/marketing consent box
- CV JSON, contact details, target salary markets and preferred location otherwise pass

Files to fix: `.jobhopper/profile/cv.json:4` (add `remote EU`) and
`.jobhopper/profile/applicant.json:7` (set `consentRetention` to false if you do not want auto-consent).
Tests: 117 passing; build green.

## Found by review, recorded not yet fixed (2026-11-30)

Two correctness gaps the caveman review raised that need a design decision, not a patch:

1. ~~A capped board looks like a dead board to the purge.~~ **Done 2026-11-30.** Adapters return
   `{ jobs, capped }` (true when the detail budget cut, a detail was unreadable, or the walk truncated),
   and capped boards get their rows' `last_seen` refreshed by `touchBoards`, keyed on (company, source)
   and monotonic like `upsertJob`. Tested in `src/test/boards.test.ts`.
   Remaining: the guard rides on `last_seen`, so a capped row older than `MAX_JOB_AGE_DAYS` can still be
   purged as `stale`. A `board_capped` flag consulted by `purgeReason` would be the honest fix.
2. ~~No judge budget.~~ **Done 2026-11-30.** `judgeLimit()` (env `JOBHOPPER_JUDGE_LIMIT`, default 20)
   bounds enrichment + judging to one slice per scan; the rest is reported as deferred for `backfill`.
   Remaining: deferred rows are visible in `listJobs`/`searchJobs` with no verdict (nothing filters
   `verdict <> 'no'`), and a `backfill`-produced "no" is stored but never pruned from SQLite, so the
   auto-reject half of the gate does not apply to exactly the rows the budget deferred.

## Fingerprint pass (2026-11-30)

`src/discovery/fingerprint.ts` names the board behind a company's own careers page: it reads explicit
board URLs (Greenhouse embed/board, Lever, Ashby, SmartRecruiters, Teamtailor, Recruitee, Workable,
Personio, Workday hosts) and, for Next.js front ends, the embedded `dataMap` keys — which is exactly
where Vinted's `vinteden` was hiding (it looked like a locale).

A `dataMap` key is a guess, not evidence, so `isDirectEvidence()` separates the two and
`scripts/fingerprint-careers.mjs` verifies every candidate against the board API before reporting it.
Run against the real page it reproduces the discovery: `vintedde` 0 jobs, `vinteden` 206 jobs LIVE.

Still open: the dataset does not carry careers-page URLs, only board URLs, so a *bulk* fingerprint run
needs a careers-URL source (company domain guesses, Wikidata P856, or a crawl) — the module is the
missing half, not the whole pass.

## EU expansion — done (2026-11-30)

All four stages closed: 88 SuccessFactors tenants registered (354 boards), 304 rows added with zero
judge calls, a 40-row judging sample to price the rest, the careers-page fingerprint extracted into
`src/discovery/fingerprint.ts` with the Vinted case as its test, and the before/after table in
`docs/COVERAGE.md`.

Left deliberately undone, in priority order:
1. **265 rows are unjudged** (~60 would be fair, ~265 calls). Run `backfill` when the tokens are worth it.
2. **`backfill`'s "no" is never pruned from SQLite** — the auto-reject half of the gate does not apply to
   deferred rows. Needs `backfill` to call `removeJob`, or `scan` to prune stored rejections.
3. ~~A `capped` board still relies on `last_seen`.~~ **Done 2026-11-30.** The scan records capped boards in
   `board_state(company, source, capped_at)` and `purgeReason` keeps their rows outright (`capped: true`):
   neither "not returned" nor "old date" is evidence about a board that never enumerated itself. This
   replaces the old `last_seen` bump, which made the signal mean "alive" instead of "unchecked" and left
   rows older than MAX_JOB_AGE_DAYS purgeable anyway. Tested in `src/test/boards.test.ts`.
4. **Workday search lanes still speak English country names** while `market.ts` now reads ISO codes: a
   board that writes only `Amsterdam, NL` is reachable by the full walk (small boards) but not by the
   search lanes (big ones).

## Discovery gaps — progress (2026-11-30)

- **Stage A (research)** — done, in `docs/COVERAGE.md` "The two discovery gaps".
- **Stage C (screening)** — done: `scripts/screen-boards.mjs`, 323 candidates -> 1 tier A / 18 tier B / 281
  tier C; 12 boards registered, 8 removed after the `updated_at` bug surfaced.
- **Stage E (prove)** — done: before/after in COVERAGE, 157 tests, build clean, both reviews run and their
  six real findings fixed.
- **Stage B (browser fingerprint)** — done. `--browser` mode in `scripts/fingerprint-careers.mjs`, backed
  by `boardsFromRequestUrls()` in `src/discovery/fingerprint.ts` (unit-tested). Static resolves 1 of 7
  sampled pages, the browser 3 of 7: Adyen 236 jobs, JetBrains 2 and Sysdig 33 — the last two matching
  tokens the dataset already gave us, so the extraction is proven, not just novel. Elastic, Grafana and
  Kraken contact no ATS at all.
- **Stage D (careers-URL source)** — done. Wikidata `P856` + `P31=Q4830453` gives 467 IT/ES/NL employer
  domains (the country-only query returns governments; `P279*` and multi-kind `VALUES` return 504).
  `scripts/probe-careers.mjs`: 60 domains -> 31 careers pages -> 8 fingerprinted -> **1 usable new board**
  (Airbus, 2 rows). One board per eight pages: a real channel, not a firehose. Common Crawl and crt.sh
  remain untried alternatives if this needs to scale.

## Result — remote-EU profile policy + UI diagnosis (2026-12-02)

- `cv.json`, `cv.txt`, `preferences.md` and `constraints.md` now say: remote across the EU, preference
  Netherlands/Spain; Italy relocation language removed (Italy remains only in historical CV facts).
- `applicant.json` consentRetention is false.
- `profile doctor` reports **No drift found.**
- Doctor now treats "remotely" as remote; fixtures updated.

UI: the screenshot failure was `git pull` aborting the `&&` chain on divergent branches, so
`npm run build && npm run ui` never ran. Current `main == origin/main` (`d02b14d`), `npm run ui` starts
cleanly and `/api/status` returns `{ok:true, prep:true, display:true}` on port 3333.

## US remote + YC/Wellfound sources (2026-12-02)

**The ask.** Include US-remote roles open to EU citizens; put YC and Wellfound results on the board.

**State of things.** Both boards are first-screen-only (measured 2026-12-02): YC serves the same 34
postings on every page, Wellfound the latest 49 with `?page=` ignored. Both are US-shaped, which is fine
now that US remote is in scope.

**Done.**
1. `constraints.md` — US remote for US employers, when EU citizens are eligible (judge decides; ambiguity
   goes in "gaps").
2. `src/market.ts` — `mentionsUs()` and the US branch of `isRemoteEligible`; on-site US still excluded.
   The Workday `eu` lane renamed `remote`, since it now carries US rows too.
3. `src/sources/ycombinator.ts`, `src/sources/wellfound.ts` — whole-market adapters, registered in the scan.
4. `scan --days <n>` — an explicit freshness window for runs like this one.
5. Two-day scan: 1 new row (Wellfound), YC 0, 167 tests green.

**Next.** The 286 unjudged rows; `backfill`'s "no" is still never pruned from SQLite; Wellfound's
`?page=` remains a browser-only problem if the latest-49 ever stops being enough.

## Plan — make salary visible to the judge (2026-12-04)

State: Careerjet returns `salary` plus `description`; the adapter requests the default 120-char fragment and
drops `salary`, so the judge sees a thin fragment and says pay is unstated. The DB has salary columns and
the extractor fills them, but `buildUserPrompt` never includes them.

1. Careerjet: request a 2,000-char fragment and prepend the decoded salary string to the description.
2. Judge: include `salary_min/max/currency/frequency` in the prompt; add a rule to compare stated pay to
   the candidate's minimum.
3. Snapshot/backfill target must carry salary fields; tests for salary formatting and Careerjet mapping.
4. Live-check the Hays posting and a judge call so the verdict reflects 48k-60k vs the 75k floor.

### Result — salary visible to the judge (2026-12-04)

- Careerjet now requests a 2,000-char fragment and prepends the decoded salary field; the Hays posting maps
  to a 2,004-char description starting `Salary: €48000 - 60000 per year`.
- Jooble does the same with its `salary` field.
- `buildUserPrompt` now emits `Salary: EUR 48,000-60,000 Yearly` from DB columns, and the prompt explicitly
  tells the judge to compare stated pay against the candidate's pay floor.
- Live Hays judgment: **`no`** — "posted salary ... well below his hard constraint of above EUR 75,000"
  plus React/TypeScript vs Java stack gaps.
- Existing rows with old fragments/salary null still need a re-scan/rejudge; new/refreshed rows use the fix.

### Result — adapter salary audit (2026-12-04)

| Adapter | Salary source | Result |
|---|---|---|
| Careerjet | separate `salary` + 2k fragment | fixed earlier |
| Jooble | separate `salary` | fixed earlier |
| RemoteOK | `salary_min/max` | now prefixed to description |
| Remotive | `salary` | now prefixed |
| Recruitee | `salary` object | now prefixed |
| Lever | intro + body + additional | now keeps all three; was 96-char intro |
| Workable | v3 list had no description | legacy `?details=true` feed now enriches descriptions (live 3,658 chars) |
| Teamtailor | JSON-LD `baseSalary` | now prefixed |
| Wellfound | JSON-LD `baseSalary` | now prefixed |
| Greenhouse / Ashby | full content/description | salary visible when in body |
| SmartRecruiters | detail `jobAd.sections` | salary visible when in body |
| Workday / SuccessFactors / EURES | full description | salary visible when in body |
| YC | `salaryRange` already included | no change |

Tests: 174 passing. Existing rows still need a fresh scan/rejudge; the judge prompt now carries salary columns.

## Plan — Cloudflare challenge on aggregator links (2026-12-04)

**Symptom.** Clicking Apply on a Careerjet-sourced Hays row opens `jobviewtrack.com`, which 302s to
`www.opcionempleo.com/clk/...`; Cloudflare shows “Verificación requerida” and the user switches browsers
to get through. The link is a plain `target=_blank rel=noopener noreferrer` anchor, so this is not a
referrer or local-server bug. Default browser is Brave; Firefox is also installed. Brave Shields/cookies,
an extension, or a VPN profile can make the challenge loop; another browser often has a valid
`cf_clearance` cookie.

**Non-goal.** Do not bypass, solve, or proxy the Cloudflare challenge. It is the site's anti-bot control.

**Immediate workaround (no code).**
1. In Brave, allow cookies/scripts for `opcionempleo.com` (Shields down for that site), clear its site
   data, and retry. Check VPN/extensions if it still loops.
2. Or use Firefox for these links. A global switch is reversible:
   `xdg-settings set default-web-browser firefox.desktop`
3. Copy the final URL from the address bar into the working browser.

**Product plan (when approved).**
1. Add `web/src/utils/linkPolicy.ts`: classify direct ATS links vs aggregator/Cloudflare hosts
   (`jobviewtrack.com`, `opcionempleo.com`, known Careerjet redirects); return a label and notice.
2. Add a small link-out notice for aggregator links: “This posting goes through an aggregator; Cloudflare
   may ask you to verify. Read the details here or copy the link to another browser.” Actions: Copy link,
   Open anyway, Details. Do not auto-open.
3. Use the existing Details expansion as the primary in-app path; rename the aggregator CTA from “Apply” to
   “Open posting”. Direct ATS links keep the current Apply behavior.
4. Reuse the same policy in `PrepDialog`’s Posting link; add Copy link.
5. Keep copy-only handoff; no server-side fetch or browser automation for Cloudflare.
6. Longer term: prefer a direct employer URL when an adapter/API supplies one; never fabricate one from an
   aggregator redirect.

**Tests / acceptance.**
- Unit-test the host classifier (direct, aggregator, null, case, query).
- Playwright: aggregator card shows notice, copy works, Details remains readable, no external navigation
  before “Open anyway”; direct ATS card unchanged.
- `web npm run lint && npm run build`, `npm test`, `npm run build`.
- The user can inspect salary/description without leaving the app; the challenge is acknowledged, not
  bypassed.

**Out of scope.** Guaranteeing a specific external site loads; changing the user's default browser from
the web app; resolving Careerjet redirects server-side.

### Result — salary review fixes (2026-12-04)

Addressed the review pair findings:

- `formatMoney` treats zero/empty salary bounds as absent; RemoteOK `0/0` no longer produces `USD 0-0` and no longer risks auto-pruning rows.
- Recruitee string bounds are coerced; Teamtailor/Wellfound accept bare-number or array `baseSalary.value`.
- Lever now uses `openingPlain` + `descriptionBodyPlain` + `lists` + `additionalPlain`, avoiding the duplicated body and recovering requirements.
- Careerjet uses `salary_min/max/currency/type` when present, falling back to the display string.
- Workable details failures are logged instead of silently swallowed.
- Judge prompt annualizes hourly/daily/weekly/monthly pay before comparing to the annual floor.
- `formatSalary` now delegates to `formatMoney`; period aliases include ANNUM and bi-weekly.
- Tests cover zero/string bounds and real Lever field semantics. 174 passing.

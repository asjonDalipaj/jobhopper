# Architecture

JobHopper is a local-first pipeline: fetch postings from employer boards,
filter them with a deterministic gate, store them in SQLite, judge them with an
LLM, and publish a static snapshot for the web app.

```
src/sources/* ──► scan.ts ──► market.ts gate ──► SQLite (jobs)
                                                   │
                                                   ├──► judge/ ──► judgments
                                                   │
                                                   └──► export/ ──► jobs.json / HTML
                                                                       │
                                                                       ▼
                                                                 web/ (Pages)
```

## Stages

1. **Fetch** — `src/sources/scan.ts` iterates `DEFAULT_COMPANIES`
   (`src/sources/companies.ts`), calling each adapter's `fetchCompany`. With
   `-a`, aggregators (`fetchAll`) are added. Failures are per-company and never
   abort the scan.
2. **Normalize** — every adapter returns `SourceJob`
   (`src/sources/types.ts`): `externalId`, `source`, `company`, `title`,
   `location`, `workplaceType`, `employmentType`, `url`, `description`,
   `postedAt` (ISO).
3. **Gate** — `passesMarketFilter` in `scan.ts` calls `src/market.ts`:
   - `isTargetMarket(location)` — Italy / Spain / Netherlands aliases and
     cities (word-boundary, case-insensitive).
   - `isFresh(postedAt, now)` — the ingest floor (`MAX_JOB_AGE_DAYS`, 30 days).
     Age ranks; it does not delete. `TARGET_MARKET_MAX_AGE_DAYS` remains only
     as EURES' request window.
   - `isRelevantRole(title)` — software-engineering and music-production
     keywords, matched on word boundaries; Italian/Spanish/Dutch stems
     (`sviluppator`, `desarrollador`, `ontwikkelaar`, …) use prefix matching.
     Intern/junior/graduate titles are excluded.
4. **Store** — `upsertJob` writes to `jobs` (unique on `source, external_id`)
   and maintains `jobs_fts` (FTS5, porter). `searchJobs`/`listJobs` query them;
   target-country filters use the `matches_country` SQL function registered in
   `src/db/connection.ts`.
5. **Enrich** — `backfill` asks the quick model for structured metadata
   (`src/judge/openrouter.ts`, `EXTRACTION_PROMPT`): category, skills, pay and the
   **eligibility block** (`src/eligibility.ts`): `remote_scope`
   (`worldwide|eu|listed_countries|one_country`), work authorisation, visa
   sponsorship, required non-English languages, seniority. A row with
   `extraction_model` but no `eligibility` is queued again. Companies are classified once
   per employer (`src/export/companies.ts`: `product|consultancy|recruiter|public|other`,
   cached in `companies.json`, hand corrections in `company-overrides.json`) and attached to rows as
   `employer_class`. Logos (`src/export/logos.ts`) are resolved per company into `logos/`.
6. **Judge** — `judgePosting` (`src/judge/openrouter.ts`) first runs the
   **reachable gate** (`src/reachable.ts`): a remote role restricted to countries
   outside Europe is rejected with model `gate` and no model call (never for applied jobs). Otherwise it builds the
   prompt from `cv.txt`, `background.md`, `preferences.md`, `constraints.md` and the private `rubric.md`
   (anchored examples of strong/fair/weak/no), plus the extracted facts, calls
   OpenRouter (or DeepSeek when only `DEEPSEEK_API_KEY` is set), and stores `strong|fair|weak|no`, a
   0-100 `fit` score clamped into the verdict's band (no 0-24, weak 25-49, fair 50-74, strong 75-100)
   and the reasoning in `judgments`. Quick-model scores are not stored (another scale).
   `scan` quick-judges new rows and removes `no` rows; `judge --rejudge`
   rescans existing verdicts; `backfill` judges unjudged snapshot rows, and
   `--since-days N` limits a re-judge to recent rows, first-time judging only covers postings from the last 14 days
   (`isJudgeFresh`, `JUDGE_MAX_AGE_DAYS`; an undated posting counts from `first_seen`), an unjudged posting past that window
   leaves the snapshot, and `--unscored` (full model, a few dozen per CI run) gives a
   score to the strong and fair rows the quick model judged, so the board's best-fit order does not sort them flat.
7. **Publish** — `run -j` (`src/cli/index.ts` + `src/jobs/run.ts`) writes a
   `jobs.json` snapshot and HTML dashboards. `mergeSnapshotRows` keeps the
   previous snapshot, refreshes verdicts/applied state, preserves
   `first_seen`, then `inSnapshotScope` drops rows that no longer pass the
   market + role gate (applied rows are always kept). Copies of one posting in several
   locations are grouped (`src/export/group.ts`): one lead per group, chosen by applied,
   verdict, a location the candidate can work from, fit score, then age. CI commits the snapshot;
   `deploy-pages.yml` builds `web/` with it. A last-step rebase conflict keeps the run's own files.
8. **Web** — `web/src/App.tsx` loads `/jobs.json` (the snapshot); `/api/jobs` (the local database) is only a
   fallback when no snapshot exists, since it has no employer class, eligibility or grouping. The local
   `jobhopper ui` bridge on `:3333` is required for prep/apply; the hosted page is read-only. A lead row also
   carries `repost_count` and `group_first_posted` (the same posting listed again in one place).
   **Two UIs ship from one build.** `web/src/main.tsx` picks one before loading any UI code: the new look
   ("Confetti Pastel", `web/src/App.tsx`, the default) or v1, the previous board frozen under `web/src/v1/`
   (its own copy of the App, components and `index.css`; bug fixes only). `?ui=v1|next` wins and is saved in
   `localStorage` (`jh-ui`); both header links keep the other query parameters. Both share `utils/`, `data/`,
   `lib/`, `types.ts` and `theme.tsx`, so applied marks, hidden companies, ratings and saved filters carry across.
   The look is documented in `DESIGN.md` (tokens, components, motion), `PRODUCT.md` and `design/IDENTITY.md`;
   the promotion plan and its decisions are in `design/PLAN.md`.

## Modules

| Module | Responsibility |
|---|---|
| `src/cli/index.ts` | Commander commands, orchestration, output |
| `src/sources/scan.ts` | Fetch loop, gate, insert, quick judge, prune |
| `src/sources/companies.ts` | Curated registry (`gh/lv/as/wk/tt/rc/sr/wd` helpers) |
| `src/sources/*.ts` | One adapter per ATS / aggregator |
| `src/sources/verify.ts` | Live token checks (`companies verify`, `scan --verify`) |
| `src/market.ts` | Market aliases, freshness, role gate, snapshot scope helpers |
| `src/db/` | Schema, jobs/judgments/tabs repositories |
| `src/judge/` | Provider resolver, OpenAI-compatible client, model defaults, prompts |
| `src/jobs/` | Tab definitions and `run -j` |
| `src/export/` | Snapshot merge/scope, grouping, HTML, backfill, companies registry, logos, calibration |
| `src/eligibility.ts`, `src/reachable.ts` | Eligibility schema and the foreign-remote gate |
| `src/ranker.ts` | The tiny learned re-ranker (ridge regression, held-out gate) |
| `src/apply/` | CV/letter prep, Greenhouse fill, browser resolution |
| `web/` | React + Tailwind UI |
| `scripts/` | Offline discovery/import (dataset, boards) |

## Data model

- `jobs` — one row per `(source, external_id)`; `posted_at` is ISO; `tags`,
  `category`, `normalized_locations` are optional enrichment.
- `jobs_fts` — FTS5 mirror maintained by the repository layer.
- `judgments` — one row per job (`UNIQUE(job_id)`): verdict, 0-100 `score`, reasoning, model,
  quick flag, timestamp.
- `tabs` / `tab_items` — named shortlists.

## Invariants

- **The gate is at ingestion.** The UI never decides what is in-market; it only
  filters what is already valid. Changing a gate rule does not rewrite history —
  run `cleanup` (DB) or let `run -j` re-filter the snapshot.
- **Snapshot rows are merged, not regenerated.** Applied rows, verdicts and
  `first_seen` survive a re-export. `inSnapshotScope` is the one exception:
  out-of-gate, unapplied rows are removed.
- **One verdict per job.** Editing the profile does not change stored verdicts;
  re-run `judge --rejudge`.
- **No auto-submit.** `src/apply/greenhouse.ts` fills and stops for review.

## Feedback loop (calibration and the learned order)

The judge is measured against the candidate's own ratings, and the ratings come from three places:

1. `jobhopper calibrate` builds a blind rating page (`rate.html`) from a sample the judge has not seen
   (`--exclude` an earlier set); `calibrate-score` re-judges the set and reports exact and within-one
   agreement, bias and the score spread per verdict.
2. In the app, a few opened cards ask "was the verdict right?" (score near a band edge, a good verdict on a
   usually-rejected employer or terms, or a stable 1-in-5 sample, at most 6 per visit). Answers live in
   `localStorage`; **Download ratings** gives `ratings.json`, and `jobhopper calibration-import` turns it
   into a folder `calibrate-score` reads. 👍/👎 votes are stored the same way (`feedback.json`) but are not training labels.
3. `jobhopper train-ranker` fits a ridge regression (14 facts: judge score, employer class, remote scope,
   level, pay...) to the ratings. It saves `ranker.json` only with at least 30 ratings and only if its
   held-out pairwise accuracy beats the judge's own order by 0.03 (folds hashed by company + title). The model
   stays on this machine: `jobhopper ui` adds a `learned` score to the board it serves and the app offers
   "Learned order (experimental)". It is never exported or packed into CI, because a per-row score is a
   function of public fields and would let anyone fit the private weights back.

The private `rubric.md` is packed by `scripts/profile-secret.sh` into the `JOBHOPPER_PROFILE_B64` secret;
neither it nor `ranker.json` enters the public repo.

## Where to change what

| I want to… | Touch |
|---|---|
| add a city/country alias | `src/market.ts` (`ITALY_ALIASES`, `SPAIN_ALIASES`, `NETHERLANDS_ALIASES`) |
| add/remove a role keyword | `src/market.ts` (`ENGINEERING_KEYWORDS`, `ENGINEERING_STEMS`, `MUSIC_KEYWORDS`) |
| change the ingest floor / retention | `MAX_JOB_AGE_DAYS` / `UNSEEN_RETENTION_DAYS` in `src/market.ts` |
| add a company board | one line in `src/sources/companies.ts` |
| add an ATS | [ADDING-A-SOURCE.md](ADDING-A-SOURCE.md) |
| change the judge prompt/model | `src/judge/openrouter.ts`, `src/config/config.ts` |
| change what "reachable" means | `FOREIGN_COUNTRIES` in `src/reachable.ts` |
| reclassify an employer | `.jobhopper/exports/company-overrides.json` (always wins over the model) |
| change the quick-read chips / filters | `web/src/utils/fitChips.ts`, `web/src/App.tsx` |
| change the web UI | `web/src/` (`npm run web:dev`); the classic board is `web/src/v1/` and is not restyled |
| change a card's colour top, sticker or verdict pill | `web/src/components/JobCard.tsx`, `VerdictBadge.tsx`; colour comes from `utils/cardTint.ts` (never a verdict colour), stickers from `utils/stickers.ts` (about 1 in 5, mood by verdict, spaced by `thinStickers`) and `assets/stickers/NN.webp` via `utils/stickerUrl.ts` |
| change the "I applied" animation or confetti | `web/src/utils/appliedMoment.ts` (timings, palette, waves, tested) and the keyframes at the end of `web/src/index.css`; it plays from a layout effect in `JobCard.tsx` only for a mark made in the last few seconds, never on load; reduced motion keeps the colour change only |
| change the filter chips or paging | `web/src/components/BoardFilters.tsx` (chips on the same `FilterState`), `utils/paging.ts` (9 at a time, resets when the filters change), `utils/rank.ts` (best fit is the default sort) |
| change the hero or Hopper's walk | `web/src/components/Hero.tsx`, `Hopper.tsx` (GSAP in one `gsap.context`, pauses off screen), `utils/peeks.ts` |
| change when the auto-fill review window closes | `src/apply/confirmation.ts`: one `isConfirmationText(text, baseline)` for Ashby, Lever and Greenhouse. It ignores wording already on the page when the form opened, and matches inside a negated or future sentence (`not`, `once`, `will`...) never count. Confirmation URLs are tested on the path only (`pathOf`). Other languages are not recognised yet (see the plan) |
| change a filter, or what the board says it left out | `web/src/utils/jobFilters.ts`: `filterRules` decides what shows, `whatEachFilterHides` counts what each filter alone keeps off (the "Left out by" line). Hidden companies (`hiddenCompanies.ts`, localStorage) are applied before the rules; applied postings stay visible |
| change the card's age or years chip | `web/src/utils/cardFacts.ts` (`relativeAge`, `yearsLabel`); undated boards show "First seen" from `first_seen` |
| change how cards move when filtering | `web/src/utils/useFlipList.ts` (GSAP Flip, loaded on first use; reads the old positions while rendering, so its state is module-level; a card's `data-flip-id` must equal the key passed to the hook). Hover, shine and pop effects are plain CSS at the end of `web/src/index.css`; all are off under `prefers-reduced-motion` |
| change the snapshot shape | `src/export/html.ts` + `run -j` in `src/cli/index.ts` |
| change CI scanning | `.github/workflows/scheduled-scan.yml` |

## Tests

Pure seams are tested in `src/test/` with fixtures: market gate, country
filter, workflow parsing, HTML, backfill, prep. `npm test` builds first and runs
`node --test dist/test/`. Network calls live behind adapter functions and are
not exercised by unit tests; use `companies verify` and the probe scripts for
live checks.

## Discovery pipeline

The company index is grown offline from the open JobHive dataset — see
[COMPANY-INDEX.md](COMPANY-INDEX.md). It produces a candidate report; adding a
board to `companies.ts` is still a reviewed, manual step.

## Re-evaluating rejections, and what is not recoverable

The rejected ledger (`rejected.json`) keeps identity, dates and workplace only, never the text, so a rejection cannot be re-judged from it directly. `jobhopper rejected` lists it; `--match` and `--workplace` narrow it, and `--revive` removes the matches so the next scan finds any that are still on their boards as new and judges them with the current rules. Run it after a rubric or gate change that could have wrongly rejected a group of postings.

Known gap: calibration ratings of jobs that left the snapshot before eligibility facts were stored (24 of 115 at the time of writing) cannot train the re-ranker, because their features are unknown. New ratings are taken while the posting is still listed, so the gap does not grow.


## Which boards are scanned

`jobhopper board-roi` reports, per source and per company, the share of judged postings that came out strong or fair (rejected postings count as misses). `jobhopper boards proposals` lists the registered companies with at least 10 judged postings and none strong or fair; the scheduled scan prints that list in its run summary. Nothing demotes by itself: `boards demote "<name>"` writes the company into `exports/board-state.json`, `scan` then skips it (an explicit `scan -c` still fetches it), and `boards restore` undoes it. A demoted board is listed for a re-check after 30 days. Names that appear only in postings (some SuccessFactors tenants) match no registry entry and cannot be demoted by name.

`reappeared` on a snapshot row counts how often a posting was absent from its board for 2+ days beyond the gap between runs and then returned (`mergeSnapshotRows`, from `last_seen`); the app shows it as a "Vanished and came back" chip. It is a warning, never a filter.

`scan --verify` checks each board first (`boardStatus`, `src/sources/verify.ts`): Workday and Workable only answer a POST, a throttled or failing server is asked once more, and each skipped board is printed with its reason (`HTTP 403`, `unreachable`, `no feed`, `bad token`). Before 2026-12-10 the Workable check was a GET (405), so all 18 Workable boards were skipped as dead in every scan.

Pinpoint and BambooHR (added 2026-12-10) follow the standard adapter shape. Pinpoint's feed has no posting dates, so `pinpoint` joins `UNDATED_SOURCES` with SuccessFactors (age comes from `first_seen`). BambooHR's list has neither text nor dates, so `bamboohrJobs` reads the detail of relevant-titled roles only (40 reads, 2 minutes); a posting whose detail fails is left out, never stored dateless, and the board reports `capped`.

SuccessFactors is the weakest source (3% strong or fair): its feeds are local employer offices, mostly hybrid. `isLowYieldTitle` (`src/market.ts`) drops, for that source only and before the judge is paid, the title families that produced no strong or fair role in the measured sample (devops, security, qa/test, embedded, Dutch 'ontwikkelaar'). Re-measure with `board-roi` before widening it.

`posted_at` is written in one format: a UTC ISO timestamp when the source gave a time, the bare date when it gave only a date, unparsable text untouched (`normalizePostedAt`, applied by `mergeSnapshotRows`, so old rows are rewritten on the next export). Logo files (87 KB for 89 companies) are not pruned; the cost does not justify the code.

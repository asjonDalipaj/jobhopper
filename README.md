# JobHopper

**Local-first job search & evaluation CLI for EU software engineers.**

JobHopper keeps **your data on your machine** — your CV, preferences, and job
postings never leave your laptop unless you ask it to judge a posting. It pulls
postings **directly from employers' public ATS boards** (no login, no account,
no job-board middleman), indexes them locally in SQLite with full-text search,
and evaluates them against your profile using **OpenRouter or DeepSeek** with your own API
key.

**Market focus: Italy, Spain, Netherlands.** Only software-engineering (and
music-production) postings in those markets and posted within the last **3
days** survive ingestion — city/native-language aliases are recognised and
everything else is dropped at the gate, quality over quantity. If a judge
key is configured, every newly ingested posting is also quick-judged and
deleted if the verdict is "no" (`scan --no-judge` skips this).

Unlike hosted services, there is **no account and no login**. Set one API key
and it's yours.

---

## What you get

- **A curated company index.** ~540 live-verified employers on Greenhouse,
  Lever, Ashby, Workable, Teamtailor, Personio, Recruitee, SmartRecruiters, Pinpoint, BambooHR, Workday and
  SuccessFactors,
  plus Italian boards imported from the open JobHive dataset (see
  [Company discovery](docs/COMPANY-INDEX.md)).
- **Coverage research.** Measured source yields, the hiring.cafe playbook and aggregator quirks:
  [docs/COVERAGE.md](docs/COVERAGE.md).
- **A deterministic gate.** Market aliases, a 30-day ingest floor, and a
  word-boundary software-role filter run before anything reaches SQLite
  (`src/market.ts`). Age is a rank, not a delete: a row stays while its board
  still returns it (`last_seen`).
- **Local SQLite + FTS5.** Search, filters, shortlists ("tabs"), and verdicts
  stay on disk.
- **BYO AI.** The judge reads `cv.txt`, `background.md`, `preferences.md` and
  `constraints.md` (plus an optional private `rubric.md` of your own examples) and returns
  `strong` / `fair` / `weak` / `no`, a 0-100 fit score and a reason. Structured facts (remote
  scope, work authorisation, languages, seniority) and a per-employer class (product, consultancy,
  recruiter, public) sharpen it, and remote roles locked to countries outside Europe are rejected up front.
- **A feedback loop.** Cards show a four-chip quick read (employer, reachability, level, pay), you can
  👍/👎 them and answer "was the verdict right?" on a few, and a tiny re-ranker learns from your ratings
  once it can beat the judge's own order.
- **A static snapshot + web UI.** CI exports `.jobhopper/exports/jobs.json`;
  the React app on Cloudflare Pages reads it, so the phone works without a
  server. Locally, `jobhopper ui` serves the same app with a live API.
- **Human-in-the-loop applying.** CV/cover-letter prefill + a Playwright fill
  for Greenhouse, Ashby and Lever, a review window, and **you** submit.
  Nothing auto-submits.

---

## Requirements

- Node.js **>= 22.13** (native `node:sqlite`, `DatabaseSync.function`)
- An [OpenRouter](https://openrouter.ai) **or [DeepSeek](https://api-docs.deepseek.com)** API key for judgment (scanning needs
  none)
- For the optional company-index importer: Python 3 + DuckDB (see
  [docs/COMPANY-INDEX.md](docs/COMPANY-INDEX.md))

## Install

```bash
git clone <this-repo>
cd jobhopper
npm install
npm run build
npm link             # makes `jobhopper` available globally
```

## Quick start

```bash
# 1. Judge key: DeepSeek direct, or OpenRouter (stored locally in config.json; masked in `config show`)
#    DEEPSEEK_API_KEY / OPENROUTER_API_KEY also work; auto prefers OpenRouter when both exist.
#    Force one with: jobhopper config set-provider deepseek
#    Optional: JOBHOPPER_JUDGE_PROVIDER=deepseek and DEEPSEEK_BASE_URL override the provider and endpoint.
jobhopper config set-deepseek-key sk-...          # or set-openrouter-key sk-or-...

# 2. Profile: CV text, preferences, constraints (all local)
jobhopper profile import-cv ~/Documents/CV.pdf
jobhopper profile set preferences
jobhopper profile set constraints

# 3. Fetch postings from the curated boards (+ aggregators; keys optional)
#    Careerjet: jobhopper config set-careerjet-affid "$CAREERJET_AFFID"
#    Jooble:    jobhopper config set-jooble-key "$JOOBLE_API_KEY"   (Italy-domain key)
jobhopper scan                  # curated company boards
jobhopper scan -a               # + Remotive/RemoteOK, Careerjet/Jooble when configured
jobhopper companies verify      # live-check every registry token

# 4. Search the local index
jobhopper search fullstack --country Netherlands
jobhopper list --remote --limit 20
jobhopper list --source smartrecruiters --limit 10

# 5. Judge with your profile (OpenRouter or DeepSeek, your key)
jobhopper judge 358
jobhopper judge --tab italy-roles --quick
jobhopper judge --all --rejudge            # rescore everything

# 6. Shortlist / export
jobhopper tab create italy-roles -d "Italian software roles"
jobhopper tab add italy-roles 358
jobhopper export italy-roles -o shortlist.html

# 7. Local web UI (React + API on :3333)
npm run ui
```

## Commands

```
config set-openrouter-key [key]    set OpenRouter API key (local)
config set-model <id>              set full-judgment model
config set-quick-model <id>        set quick-judgment model
config show / list-models          show config / model presets

profile doctor [--strict]          check profile consistency
profile import-cv <pdf>            extract CV text locally
profile set <name> [file]          set preferences/constraints/background
profile show / get <name>          view stored profile docs

companies list                     list configured boards
companies verify                   live-check board tokens
scan [-c <name>] [-a] [--verify] [--no-judge]
cleanup                            purge off-market / stale rows
search <words> [filters]           FTS over the local DB
list [filters]                     list jobs
judge <id> | --tab <t> | --all     judge (OpenRouter or DeepSeek; --rejudge rescans verdicts)
judgments [--verdict <v>]          stored verdicts
tab create/list/add/get/rm         shortlists
export [tab] [-o out.html]         clickable HTML dashboard
run [-j] [-o out.html]             run job-search tabs from jobs.json
watch [--interval 15] [--publish]  scan/judge locally every N minutes (--publish aligns the hosted board)
boards proposals|demote|restore      which company boards stay in the scan: silent ones are proposed (10+ judged, none strong or fair), a human approves
backfill --snapshot <path>         judge unjudged snapshot rows (--rejudge --since-days N for recent ones; --unscored scores strong/fair rows that have none)
classify-companies                 classify each employer once (product/consultancy/recruiter/public)
logos                              resolve company logos into the snapshot folder
calibrate [--exclude set.json]     build a blind rating set from the snapshot
calibrate-score [--dir <folder>]   re-judge a rated set; agreement, bias, score spread
calibration-import <ratings.json>  add ratings downloaded from the app to a calibration folder
train-ranker                       fit the tiny learned re-ranker on your ratings (saved only if it beats the judge)
status                             DB / config status
ui [-p <port>]                     local web app + API
```

Common filters: `--country <name> --remote --contract --unjudged --source <s>
--limit <n>`. Run `jobhopper <command> --help` for the full surface.

### Fresh every 15 minutes (local)

The scheduled scan is a 3-hour fallback. On a machine that stays on, run:

```bash
npm run build
jobhopper watch --interval 15 --publish
```

It runs the same pipeline as CI against the persistent local SQLite DB (scan →
export → judge the market tabs → backfill), then commits the exports directory (the JSON snapshot plus the generated
dashboards) and pushes when the snapshot changed. That push triggers the normal
Pages deploy, so the hosted board and the local one stay aligned. Without `--publish` it only updates the local DB and snapshot.

`Ctrl-C` stops it; a `watch.lock` prevents two watchers; each cycle starts every
15 minutes (a slower cycle simply delays the next one). The Cloudflare Worker
still runs every 3 hours as the fallback when the machine is off. See
[docs/WATCHER.md](docs/WATCHER.md) for tmux/systemd and troubleshooting.


## How it works

```
                 ┌──────────────────────────────────────────────┐
 company registry│  scan: fetchCompany per board                │
 (companies.ts)  │  aggregators: fetchAll (Remotive/RemoteOK/   │
                 │  Careerjet/Jooble when keys exist)           │
                 └───────────────┬──────────────────────────────┘
                                 │ SourceJob (normalized)
                                 ▼
                 ┌──────────────────────────────────────────────┐
                 │ gate: market aliases → 30-day ingest floor →  │
                 │ word-boundary software role (src/market.ts) │
                 └───────────────┬──────────────────────────────┘
                                 ▼
                 SQLite jobs + FTS5  ──►  judge (OpenRouter/DeepSeek)
                                 │           │ verdict/reasoning
                                 ▼           ▼
                 shortlists/HTML     judgments (strong/fair/weak/no)
                                 │
                                 ▼
                 run -j: merge snapshot (.jobhopper/exports/jobs.json)
                                 │
                                 ▼
                 Cloudflare Pages (web/) reads /jobs.json
```

Key invariants:

- **The gate runs at ingestion**, not in the UI. If a row is in the DB it
  passed market + the ingest floor + role at that moment, on a scan that also
  stamped `last_seen`. `cleanup` drops unjudged rows its board stopped
  returning, and never judged/applied history; `run -j` re-filters the merged
  snapshot with `inSnapshotScope`.
- **The snapshot never invents rows.** CI merges the new export over the
  previous snapshot, preserving `first_seen`, `last_seen`, verdicts and
  `applied_at`. The DB is seeded from that snapshot before each scan, so a
  row that already has a verdict is never judged twice.
- **Verdicts are per job row**, with the model that produced them.
- **Applying never auto-submits.** The fill flow stops for a human review.
- **The judge is measured, not trusted.** Verdicts carry a 0-100 fit score; `calibrate-score` compares
  them with your hand ratings, and a few cards in the app ask for corrections while you browse
  (see `docs/ARCHITECTURE.md`, "Feedback loop").

## Repository map

| Path | What lives there |
|---|---|
| `src/cli/index.ts` | Every CLI command (commander) |
| `src/sources/` | ATS adapters, `companies.ts` registry, `scan.ts`, `verify.ts` |
| `src/market.ts` | Market aliases, freshness, word-boundary role gate |
| `src/db/` | SQLite schema, jobs/judgments/tabs repositories |
| `src/judge/` | Provider resolver + OpenAI-compatible client, models, prompts |
| `src/jobs/` | Tab definitions and `run -j` |
| `src/export/` | Snapshot merge/scope, grouping, HTML dashboards, backfill, companies, logos, calibration |
| `src/eligibility.ts`, `src/reachable.ts`, `src/ranker.ts` | Eligibility schema, foreign-remote gate, learned re-ranker |
| `src/apply/` | CV/letter prep, Greenhouse fill, browser resolution |
| `web/` | React + Tailwind app (Pages build reads `/jobs.json`) |
| `scripts/` | Offline discovery/import utilities |
| `.github/workflows/` | Scheduled scan, Pages deploy, monthly board discovery |
| `.jobhopper/exports/` | Committed snapshot + dashboards (public surface) |

## Job sources

1. **Curated ATS boards** (`src/sources/companies.ts`): one token per employer.
   `scan` calls `fetchCompany` per board, in parallel, and reports dead tokens
   without aborting.
2. **Whole-market aggregators** (`scan -a`): Remotive, RemoteOK, plus Careerjet and Jooble when their
   keys are configured. Aggregator rows must be fair/strong and non-agency to enter the snapshot, tagged
   `aggregator-remotive` / `aggregator-remoteok`.
3. **EURES** (`src/sources/eures.ts`): implemented and tested, deliberately
   **not wired** — a 500-row probe found no software titles. See
   [NEXT_STEPS.md](NEXT_STEPS.md).

### Adding a company

Append one line to `src/sources/companies.ts`:

```ts
gh('Acme', 'acme'),        // Greenhouse
lv('Acme', 'acme'),        // Lever
as('Acme', 'acme'),        // Ashby
wk('Acme', 'acme'),        // Workable
tt('Acme', 'acme'),        // Teamtailor
pe('Acme', 'acme'),        // Personio (the acme in acme.jobs.personio.de)
rc('Acme', 'acme'),        // Recruitee
pp('Acme', 'acme'),        // Pinpoint (acme.pinpointhq.com)
bb('Acme', 'acme'),        // BambooHR (acme.bamboohr.com)
sr('Acme', 'acme'),        // SmartRecruiters
wd('Acme', 'acme', 'wd5', 'Careers'), // Workday
```

Then `jobhopper companies verify` and `jobhopper scan -c Acme`.

### Adding a source

See [docs/ADDING-A-SOURCE.md](docs/ADDING-A-SOURCE.md) — the interface, the
registry wiring, the test seam, and the live probe.

## Company discovery

The company index is grown offline from the open
[JobHive/ats-scrapers dataset](https://github.com/kalil0321/ats-scrapers)
(5M rows, 80K companies, 64 sources), filtered to Italy/Spain/Netherlands,
probed live, and reviewed before a board enters the registry. The pipeline and
its monthly workflow are documented in
[docs/COMPANY-INDEX.md](docs/COMPANY-INDEX.md).

## Judgment models

Defaults are `openai/gpt-4o-mini` (full and quick); override with
`config set-model` / `config set-quick-model`. The CI snapshot uses the quick
model for every judge pass. Model presets:

- `deepseek/deepseek-v4-pro` — full judgments (best quality/cost here)
- `deepseek/deepseek-v4-flash` — quick screening
- `anthropic/claude-3.7-sonnet` — strong long-context reasoning
- `meta-llama/llama-3.3-70b-instruct` — low-cost open weights

## Web app

```bash
npm run ui           # serve web/dist + API on :3333
npm run web:dev      # Vite dev server (proxy to the API)
npm run build:web    # produce web/dist for Pages
```

The app reads the snapshot (`/jobs.json`) everywhere, so the local board shows the same grouping, employer
class, chips and scores as the hosted one; `jobhopper ui` also serves it with the private learned order added.
The local database (`/api/jobs`) is only a fallback when no snapshot exists, because it carries none of that.
The apply/prep flow needs the local `jobhopper ui` bridge on `:3333`; the hosted page alone is read-only.

## CI/CD

| Workflow | Trigger | What it does |
|---|---|---|
| `scheduled-scan.yml` | dispatch worker (3h) + manual | `scan -a --verify`, `run -j` per market tab, `judge --tab ... --quick`, `backfill --limit 200`, `backfill --unscored --limit 40`, commits the snapshot |
| `deploy-worker.yml` | push to `workers/**` + manual | deploys the Cloudflare Worker that triggers the scan every 3h |
| `deploy-pages.yml` | after a scan, pushes touching `web/**` or the snapshot | builds `web/`, copies `jobs.json`, deploys to Cloudflare Pages |
| `discover-boards.yml` | monthly + manual | imports the dataset, probes candidates, commits the report |

To rescore every stored verdict after a profile change: **Actions → scheduled job scan → Run workflow**,
tick `rejudge` (runs `backfill --rejudge` over the whole snapshot with `deepseek-v4-pro`).

Secrets: `JOBHOPPER_PROFILE_B64` (your profile for judging; create it with `scripts/profile-secret.sh`, the profile itself is never committed), `OPENROUTER_API_KEY` or `DEEPSEEK_API_KEY` (judge), `CLOUDFLARE_API_TOKEN` +
`CLOUDFLARE_ACCOUNT_ID` (Pages and the dispatch worker), and `GH_DISPATCH_TOKEN`
(fine-grained PAT, Actions: write) for the worker. Optional repository variable
`JOBHOPPER_JUDGE_PROVIDER=deepseek` forces the direct provider in CI. The scan commits with
`GITHUB_TOKEN`; the deploy follows via `workflow_run`. The Worker cron is the
automatic 3-hour trigger — see [workers/dispatch-scan](workers/dispatch-scan/README.md).

## Tests

```bash
npm test            # tsc + node --test dist/test/
npm run build       # typecheck + emit
npm --prefix web run lint
```

Tests are fixture-driven and live in `src/test/`; they cover the pure seams
(parsers, mappers, gates, snapshot merge) and never call the network.

## Troubleshooting

- **A board stopped returning jobs** → `jobhopper companies verify`; remove or
  fix the token. `scan --verify` skips dead boards automatically.
- **Local UI looks stale / "run build:web"** → the `:3333` server was started
  from an old build; `npm run build:web && npm run ui`.
- **A job shows `[object Object]` in the location** → stale snapshot data from
  an older parser; re-scan/re-export the affected source.
- **Nothing new after a scan** → check the gate: market (`--country`), the
  30-day ingest floor, and the software-role filter. `scan` prints the skipped
  counts, and the seed line shows how many rows it already knew.
- **Judgments unchanged after editing the profile** → verdicts are stored per
  row; run `judge --all --rejudge` (or `--tab X --rejudge`).
- **No jobs on the phone** → the hosted page reads the committed snapshot; a
  fresh scan must run and deploy first.

## Privacy

- Postings, profile docs and judgments live in `~/.config/jobhopper/`
  (`jobhopper.db`, `profile/`).
- Outbound traffic: public ATS/aggregator APIs on `scan`, and
  [openrouter.ai](https://openrouter.ai) on `judge` (your key, your profile).
- The repository is public; your profile is not. `rubric.md` (your calibrated examples) and the calibration
  folders stay in `.jobhopper/profile/` and `.jobhopper/calibration*` (git-ignored); only the profile files the
  judge reads reach CI, through the `JOBHOPPER_PROFILE_B64` secret (`scripts/profile-secret.sh`). The learned
  re-ranker's weights never leave your machine.
- Thumbs and in-app ratings stay in your browser until you download them.
- No account, no tracking, no SaaS middleman.

## License

MIT

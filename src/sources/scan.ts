import { getDb } from '../db/connection.js';
import { upsertJob, countJobs, getJob, removeJob, updateJobMetadata, markCappedBoards, isStoredInFull, touchJobs } from '../db/jobs-repo.js';
import { storeJudgment } from '../db/judgments-repo.js';
import { greenhouse } from './greenhouse.js';
import { lever } from './lever.js';
import { ashby } from './ashby.js';
import { workable } from './workable.js';
import { teamtailor } from './teamtailor.js';
import { personio } from './personio.js';
import { recruitee } from './recruitee.js';
import { join } from './join.js';
import { factorial } from './factorial.js';
import { pinpoint } from './pinpoint.js';
import { bamboohr } from './bamboohr.js';
import { smartrecruiters } from './smartrecruiters.js';
import { pausedGroups, workday } from './workday.js';
import { markReads, orderByPlan, planReads, type ReadOutcome, type ReadPlan } from './reads.js';
import { successfactors } from './successfactors.js';
import { remotive } from './remotive.js';
import { remoteok } from './remoteok.js';
import { careerjet } from './careerjet.js';
import { ycombinator } from './ycombinator.js';
import { wellfound } from './wellfound.js';
import { jooble } from './jooble.js';
import { filterLiveCompanies } from './verify.js';
import { holdBoards, markBoardsScanned } from './hold.js';
import { blockedUntil, markBlocked } from './throttle.js';
import { makePacer } from './pace.js';
import { RateLimited, setThrottleBudget } from './html.js';
import { shouldDropAggregator } from './quality.js';
import { isMarketEligible, isJudgeable, isFresh, isRelevantRole, isLowYieldTitle, isJudgeFresh, MAX_JOB_AGE_DAYS, UNDATED_SOURCES } from '../market.js';
import { judgePosting, extractJobMetadata } from '../judge/openrouter.js';
import { loadConfig, hasApiKey } from '../config/config.js';
import type { BoardRead, JobSource, SourceJob, ScraperStats } from './types.js';
import type { CompanyEntry } from './companies.js';

const SOURCES: Record<string, JobSource> = {
  greenhouse,
  lever,
  ashby,
  workable,
  teamtailor,
  personio,
  recruitee,
  join,
  factorial,
  pinpoint,
  bamboohr,
  smartrecruiters,
  workday,
  successfactors,
  [remotive.name]: remotive,
  [remoteok.name]: remoteok,
  [careerjet.name]: careerjet,
  [ycombinator.name]: ycombinator,
  [wellfound.name]: wellfound,
  [jooble.name]: jooble,
};

/** Whole-market aggregator sources (no company token) — derived from SOURCES. */
export const AGGREGATORS: JobSource[] = Object.values(SOURCES).filter((s) => s.aggregator);

export interface ScanResult {
  companies: number;
  fetched: number;
  inserted: number;
  skippedStale: number;
  skippedOffMarket: number;
  skippedOffRole: number;
  judged: number;
  rejected: number;
  /** New rows left unjudged this run, because judging costs tokens per row. */
  judgeDeferred: number;
  /** Judge calls that failed; they are neither judged nor deferred. */
  judgeFailed: number;
  /** Why the capped-board liveness refresh failed, when it did. */
  touchError: string | null;
  errors: Array<{ company: string; message: string }>;
  stats: ScraperStats[];
  deadBoards: string[];
  /** Boards still rate limited after the verify retries: fetched anyway, listed so a throttled run is visible. */
  throttledBoards: string[];
  /** One line per board kind left out this scan: its host rate limited us, or it is not due yet. */
  heldBoards: string[];
  /** Boards whose detail budget was exhausted, so "not returned" is not "gone". */
  cappedBoards: string[];
  /** How the Workday boards went; null when the scan had none. */
  workday: WorkdaySummary | null;
}

export interface WorkdaySummary {
  boards: number;
  /** Read without a failed request, and how many of those in full. */
  read: number;
  full: number;
  /** Server groups left alone after a 429. */
  paused: string[];
}

/**
 * Quality gate applied to every fetched posting before it reaches the DB.
 * Freshness here is the ingest floor (MAX_JOB_AGE_DAYS), not a 3-day window: a
 * live role stays posted for weeks, and age is handled by retention + ranking.
 */
function passesMarketFilter(
  job: SourceJob,
  skipped: { stale: number; offMarket: number; offRole: number },
  maxAgeDays: number,
): boolean {
  if (!isMarketEligible(job.location, job.workplaceType, job.title)) {
    skipped.offMarket++;
    return false;
  }
  // A feed with no dates at all (see UNDATED_SOURCES) cannot be judged on age;
  // only its dateless rows are exempt, and liveness closes them instead.
  const undated = UNDATED_SOURCES.has(job.source);
  if (!(undated && !job.postedAt) && !isFresh(job.postedAt, new Date(), maxAgeDays)) {
    skipped.stale++;
    return false;
  }
  if (!isRelevantRole(job.title) || (job.source === 'successfactors' && isLowYieldTitle(job.title))) {
    skipped.offRole++;
    return false;
  }
  return true;
}

async function ingest(
  jobs: SourceJob[],
  insertedHere: Set<number>,
  skipped: { stale: number; offMarket: number; offRole: number },
  maxAgeDays: number,
): Promise<void> {
  for (const job of jobs) {
    if (!passesMarketFilter(job, skipped, maxAgeDays)) continue;
    const result = upsertJob(normalize(job));
    // Leads and stubs stay in the DB (leads for board discovery, stubs until a
    // re-fetch brings text) but are not judged.
    if (result.created && isJudgeable(job) && isJudgeFresh(job)) insertedHere.add(result.id);
  }
}

/**
 * Quick-judge every newly inserted posting against the local profile and store
 * the verdict. A "no" is kept, not deleted: the export moves it to the rejected
 * ledger, so the next scan does not pay to judge it again. Only aggregator rows
 * the quality gate drops are deleted. Silently skipped if no judge API key is
 * configured (same convention as jobs/run.ts).
 */
async function judgeAndPrune(
  insertedHere: Set<number>,
  concurrency = 4,
): Promise<{ judged: number; rejectedIds: Set<number>; failed: number }> {
  const config = loadConfig();
  if (!hasApiKey(config)) return { judged: 0, rejectedIds: new Set(), failed: 0 };

  let judged = 0;
  const rejectedIds = new Set<number>();
  let failed = 0;
  const queue = [...insertedHere];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      if (id === undefined) return;
      const job = getJob(id);
      if (!job) continue;
      try {
        const result = await judgePosting(job, { quick: true });
        judged++;
        const drop = shouldDropAggregator({
          source: job.source,
          company: job.company,
          description: job.description,
          verdict: result.verdict,
        });
        if (drop) {
          removeJob(id);
        } else {
          // A "no" is kept, with its verdict: the export moves it to the rejected
          // ledger, which is how the next scan knows not to judge it again.
          storeJudgment({ jobId: id, verdict: result.verdict, reasoning: result.reasoning, model: result.model, quick: true });
        }
        if (drop || result.verdict === 'no') rejectedIds.add(id);
      } catch {
        // A single judging failure shouldn't abort the scan; count it so a run
        // that judged nothing does not read as a clean one.
        failed += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return { judged, rejectedIds, failed };
}

/** How many postings one scan may judge. Env override, small by default. */
export function judgeLimit(): number {
  const raw = (process.env['JOBHOPPER_JUDGE_LIMIT'] ?? '').trim();
  if (!raw) return 20;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : 20;
}

async function extractMetadata(insertedHere: Set<number>, concurrency = 4): Promise<void> {
  const config = loadConfig();
  if (!hasApiKey(config)) return;
  const queue = [...insertedHere];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      if (id === undefined) return;
      const job = getJob(id);
      if (!job) continue;
      try {
        const metadata = await extractJobMetadata(job);
        updateJobMetadata(id, metadata);
      } catch {
        // Metadata is enrichment; a failed call must not lose the job.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
}

async function fetchOne(
  company: CompanyEntry,
  errors: ScanResult['errors'],
  stats: ScraperStats[],
  insertedHere: Set<number>,
  skipped: { stale: number; offMarket: number; offRole: number },
  cappedBoards: Array<{ company: string; source: string }>,
  maxAgeDays: number,
  plan: Map<string, ReadPlan>,
  reads: ReadOutcome[],
): Promise<void> {
  const source = SOURCES[company.ats];
  if (!source?.fetchCompany) {
    errors.push({ company: company.name, message: `unknown ATS '${company.ats}'` });
    return;
  }
  const read = company.ats === 'workday' ? plan.get(company.token) : undefined;
  const full = !read || read.full;
  try {
    const result = await source.fetchCompany(company, {
      ...(full ? {} : { sinceDays: read.sinceDays }),
      stored: (externalId) => isStoredInFull(source.name, externalId),
    });
    // An adapter that hits its own detail budget reports `capped`: most of the
    // board was never asked about, so "not returned" must not read as "gone".
    const { jobs, capped, rateLimitedUntil, seen = [], complete }: BoardRead = Array.isArray(result) ? { jobs: result, capped: false } : result;
    if (rateLimitedUntil) markBlocked(company.ats, rateLimitedUntil);
    if (capped) cappedBoards.push({ company: company.name, source: source.name });
    stats.push({ source: source.name, fetched: jobs.length + seen.length, errors: 0 });
    touchJobs(source.name, seen);
    await ingest(jobs, insertedHere, skipped, maxAgeDays);
    if (company.ats === 'workday') reads.push({ token: company.token, full, complete: complete ?? true });
  } catch (err) {
    if (err instanceof RateLimited) markBlocked(company.ats, err.untilMs);
    if (company.ats === 'workday') reads.push({ token: company.token, full, complete: false });
    const message = err instanceof Error ? err.message : String(err);
    errors.push({ company: company.name, message });
    stats.push({ source: source.name, fetched: 0, errors: 1 });
  }
}

/**
 * Scan companies (ATS boards) plus any open aggregators, inserting new postings
 * into the local DB. Deduplicated by (source, external_id). Individual failures
 * are collected and reported without aborting the whole run.
 */
export async function scanCompanies(
  companies: CompanyEntry[],
  options: {
    verifyBoards?: boolean;
    includeAggregators?: boolean;
    concurrency?: number;
    /** Quick-judge new postings and auto-delete verdict "no" (default true). */
    judge?: boolean;
    /** How many new postings this run may judge (each costs provider tokens). */
    judgeLimit?: number;
    /** Freshness window for this run; defaults to the 30-day ingest floor. */
    maxAgeDays?: number;
  } = {},
): Promise<ScanResult> {
  setThrottleBudget(); // each scan gets a fresh 429 waiting budget (the watcher scans repeatedly in one process)
  const insertedHere: Set<number> = new Set();
  // Boards that stopped short this run (detail budget, unread detail, truncated
  // walk); their untouched rows must not age out as "unseen".
  const cappedBoards: Array<{ company: string; source: string }> = [];
  const skipped = { stale: 0, offMarket: 0, offRole: 0 };
  // A window wider than the ingest floor would write rows `cleanup` deletes as
  // stale on its next run; a window narrower than a day is not a window.
  const maxAgeDays = Math.min(Math.max(options.maxAgeDays ?? MAX_JOB_AGE_DAYS, 1), MAX_JOB_AGE_DAYS);
  const errors: ScanResult['errors'] = [];
  const stats: ScraperStats[] = [];
  let deadBoards: string[] = [];
  let throttledBoards: string[] = [];
  const db = getDb();

  const { run: due, held } = holdBoards(companies);
  const heldBoards = [...held];
  let live = due;
  if (options.verifyBoards) {
    const { live: l, dead, throttled } = await filterLiveCompanies(due);
    live = l;
    deadBoards = dead.map((c) => `${c.name} (${c.reason})`);
    throttledBoards = throttled.map((c) => c.name);
  }

  const concurrency = options.concurrency ?? 6;

  const workdayBoards = live.filter((c) => c.ats === 'workday');
  // A single named board (`scan -c`) is always read whole.
  const plan = live.length > 1 ? planReads(workdayBoards.map((c) => c.token)) : new Map<string, ReadPlan>();
  const reads: ReadOutcome[] = [];

  db.exec('BEGIN');
  try {
    // 1. Per-company ATS boards — fetched concurrently (each bounded by its own
    //    timeout), ingested in order by awaiting the batch before commit.
    const queue = orderByPlan(live, plan);
    const pace = makePacer();
    const blockedAfter = new Map<string, number>();
    const worker = async () => {
      while (queue.length) {
        const c = queue.shift();
        if (!c) return;
        await pace(c.ats);
        if (blockedUntil(c.ats)) {
          // A board of this kind got a 429 while this one waited its turn: do not send the request.
          blockedAfter.set(c.ats, (blockedAfter.get(c.ats) ?? 0) + 1);
          continue;
        }
        await fetchOne(c, errors, stats, insertedHere, skipped, cappedBoards, maxAgeDays, plan, reads);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
    for (const [kind, n] of blockedAfter) heldBoards.push(`${kind}: ${n} more board(s) skipped, the host answered 429 mid-scan`);
    // A kind counts as scanned only if one of its boards came back clean, and not for a single named board.
    if (live.length > 1) markBoardsScanned(new Set(stats.filter((st) => st.errors === 0).map((st) => st.source)));

    // 2. Whole-market aggregators
    if (options.includeAggregators) {
      for (const source of AGGREGATORS) {
        if (!source.fetchAll) continue;
        try {
          const jobs = await source.fetchAll();
          stats.push({ source: source.name, fetched: jobs.length, errors: 0 });
          await ingest(jobs, insertedHere, skipped, maxAgeDays);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          errors.push({ company: source.name, message });
          stats.push({ source: source.name, fetched: 0, errors: 1 });
        }
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  // 3. Quality gate: quick-judge newly inserted postings and drop verdict "no".
  // Runs after commit — network calls to the judge shouldn't hold the DB transaction open.
  let judged = 0;
  let rejected = 0;
  let judgeFailed = 0;
  let touchError: string | null = null;
  // Both enrichment and judging cost a provider call per row, so both are
  // bounded by the same budget; `backfill` covers the rest when asked for.
  const limit = options.judgeLimit ?? judgeLimit();
  const toJudge = options.judge === false ? new Set<number>() : new Set([...insertedHere].slice(0, limit));
  const judgeDeferred = insertedHere.size - toJudge.size;
  if (toJudge.size) {
    await extractMetadata(toJudge);
    const result = await judgeAndPrune(toJudge);
    judged = result.judged;
    rejected = result.rejectedIds.size;
    judgeFailed = result.failed;
    // The judged slice is a copy: carry the deletions back so `inserted` stays
    // net of what the judge threw away.
    for (const id of result.rejectedIds) insertedHere.delete(id);
  }

  // A capped board never asked about most of its postings, so refresh their
  // liveness: otherwise `cleanup` reads the cap as "delisted" and deletes them
  // after UNSEEN_RETENTION_DAYS while they are still live.
  try {
    markCappedBoards(cappedBoards);
    markReads(reads); // after the commit: a rolled-back scan stored nothing
  } catch (err) {
    // The scan's rows are committed; failing here must not discard the result.
    touchError = err instanceof Error ? err.message : String(err);
  }

  return {
    companies: companies.length,
    fetched: stats.reduce((n, s) => n + s.fetched, 0),
    inserted: insertedHere.size,
    skippedStale: skipped.stale,
    skippedOffMarket: skipped.offMarket,
    skippedOffRole: skipped.offRole,
    judged,
    rejected,
    judgeFailed,
    judgeDeferred,
    errors,
    stats,
    deadBoards,
    throttledBoards,
    heldBoards,
    cappedBoards: cappedBoards.map((b) => b.company),
    touchError,
    workday: workdayBoards.length
      ? { boards: workdayBoards.length, read: reads.filter((r) => r.complete).length, full: reads.filter((r) => r.complete && r.full).length, paused: pausedGroups() }
      : null,
  };
}

function normalize(job: SourceJob) {
  const str = (v: unknown, fallback: string | null = ''): string | null => {
    if (v === null || v === undefined) return fallback === null ? null : fallback;
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return v.map((x) => str(x, '')).filter(Boolean).join('; ');
    try {
      return JSON.stringify(v);
    } catch {
      return fallback;
    }
  };
  return {
    externalId: str(job.externalId) ?? '',
    source: str(job.source) ?? '',
    company: str(job.company) ?? '',
    title: str(job.title) ?? '',
    location: str(job.location) ?? '',
    workplaceType: str(job.workplaceType, null),
    employmentType: str(job.employmentType, null),
    url: str(job.url, null),
    description: str(job.description) ?? '',
    postedAt: str(job.postedAt, null),
  };
}
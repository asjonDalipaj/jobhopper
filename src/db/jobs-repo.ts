import { getDb } from './connection.js';
import type { Job, SearchRow, Verdict } from './types.js';
import type { SQLInputValue } from 'node:sqlite';
import { isTargetCountry, purgeReason, isThinDescription, UNDATED_SOURCES, LEAD_SOURCES } from '../market.js';
import type { Eligibility } from '../eligibility.js';

export interface InsertJobInput {
  externalId: string;
  source: string;
  company: string;
  title: string;
  location: string;
  workplaceType?: string | null;
  employmentType?: string | null;
  url?: string | null;
  description?: string;
  postedAt?: string | null;
  tags?: string | null;
  /**
   * When a board last returned this posting. Omit for "now" (a live scan);
   * pass null to mean unknown (a row seeded from a snapshot predating last_seen).
   */
  lastSeen?: string | null;
}

export interface JobSalary {
  min: number | null;
  max: number | null;
  currency: string | null;
  frequency: string | null;
}

/**
 * Everything the extraction prompt returns for a posting. These are the fields
 * hiring.cafe filters on, so they are the difference between "more rows" and
 * "the right rows" — and they must round-trip through the committed snapshot,
 * because the CI DB is rebuilt on every run.
 */
export interface JobMetadata {
  category: string;
  locations: string[];
  workplaceType: 'Remote' | 'Onsite' | 'Hybrid' | null;
  skills: string[];
  experienceMinYears: number | null;
  salary: JobSalary | null;
  language: string | null;
  /** Internal = the employer itself; External = a recruiter/staffing agency. */
  employerType: 'Internal' | 'External' | null;
  /** null on rows extracted before eligibility existed, which queues them for another pass. */
  eligibility: Eligibility | null;
  model: string;
}

export interface InsertResult {
  /** Row id of the inserted job. */
  id: number;
  /** True if the row was inserted (false if it already existed). */
  created: boolean;
}

/** Insert a job if it does not already exist (dedup on source+external_id). */
export function upsertJob(input: InsertJobInput): InsertResult {
  const db = getDb();
  const seenAt = input.lastSeen === undefined ? new Date().toISOString() : input.lastSeen;
  const existing = db
    .prepare('SELECT id, description, employment_type, applied_at FROM jobs WHERE source = ? AND external_id = ?')
    .get(input.source, input.externalId) as { id: number; description: string | null; employment_type: string | null; applied_at: string | null } | undefined;
  if (existing) {
    // A row stored blank or as a stub (adapter fix, detail budget, late page) gets
    // its text when a longer one arrives; full text is never overwritten.
    if (isThinDescription(existing.description) && (input.description?.length ?? 0) > (existing.description?.length ?? 0)) {
      db.prepare('UPDATE jobs SET description = ?, employment_type = COALESCE(employment_type, ?), workplace_type = COALESCE(workplace_type, ?) WHERE id = ?')
        .run(input.description ?? '', input.employmentType ?? null, input.workplaceType ?? null, existing.id);
      db.prepare('DELETE FROM jobs_fts WHERE rowid = ?').run(existing.id);
      // A verdict given on stub text says nothing about the full text. A row stored
      // with no text at all (seeded from the rejected ledger) was judged earlier,
      // on text this DB never saw, so its verdict stands.
      if (existing.description) db.prepare('DELETE FROM judgments WHERE job_id = ?').run(existing.id);
      indexJobFts(existing.id, input);
    }
    // "Intern" was once guessed from words like "International". A stored Intern the adapter no longer
    // reports is corrected, and the verdict it caused is dropped (an applied job keeps its history).
    // Only on evidence: a scan that reports another type, or reads full text that says no Intern;
    // a stub or list-only scan says nothing.
    const evidence = input.employmentType != null || !isThinDescription(input.description);
    if (existing.employment_type === 'Intern' && input.employmentType !== 'Intern' && evidence) {
      db.prepare('UPDATE jobs SET employment_type = ? WHERE id = ?').run(input.employmentType ?? null, existing.id);
      if (!existing.applied_at) db.prepare('DELETE FROM judgments WHERE job_id = ?').run(existing.id);
    }
    // Liveness only moves forward: a re-scan stamps "now", while seeding from an
    // older snapshot must never rewind a row's last_seen.
    db.prepare(
      `UPDATE jobs SET last_seen =
         CASE WHEN ? IS NULL THEN last_seen
              WHEN last_seen IS NULL OR ? > last_seen THEN ?
              ELSE last_seen END
       WHERE id = ?`,
    ).run(seenAt, seenAt, seenAt, existing.id);
    return { id: existing.id, created: false };
  }
  const info = db
    .prepare(
      `INSERT INTO jobs
        (external_id, source, company, title, location, workplace_type,
         employment_type, url, description, posted_at, tags, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.externalId,
      input.source,
      input.company,
      input.title,
      input.location,
      input.workplaceType ?? null,
      input.employmentType ?? null,
      input.url ?? null,
      input.description ?? '',
      input.postedAt ?? null,
      input.tags ?? null,
      seenAt,
    );
  const id = Number(info.lastInsertRowid);
  indexJobFts(id, input);
  return { id, created: true };
}

/**
 * Record (or clear) when the user applied to a job, keyed by source+external_id
 * so it survives re-scans and DB rebuilds. Returns false if the job is unknown.
 */
export function setJobApplied(source: string, externalId: string, appliedAt: string | null): boolean {
  const info = getDb()
    .prepare('UPDATE jobs SET applied_at = ? WHERE source = ? AND external_id = ?')
    .run(appliedAt, source, externalId);
  return info.changes > 0;
}

function indexJobFts(id: number, input: InsertJobInput): void {
  getDb()
    .prepare(
      'INSERT INTO jobs_fts (rowid, title, company, location, description) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, input.title, input.company, input.location, input.description ?? '');
}

export function removeJob(id: number): void {
  getDb().prepare('DELETE FROM jobs_fts WHERE rowid = ?').run(id);
  getDb().prepare('DELETE FROM jobs WHERE id = ?').run(id);
}

export function updateJobMetadata(id: number, metadata: JobMetadata): void {
  getDb()
    .prepare(
      `UPDATE jobs SET category = ?, normalized_locations = ?,
       extracted_workplace_type = ?, extraction_model = ?,
       skills = ?, experience_min_years = ?,
       salary_min = ?, salary_max = ?, salary_currency = ?, salary_frequency = ?,
       language = ?, employer_type = ?, eligibility = ?
       WHERE id = ?`,
    )
    .run(
      metadata.category,
      JSON.stringify(metadata.locations),
      metadata.workplaceType,
      metadata.model,
      metadata.skills.length ? JSON.stringify(metadata.skills) : null,
      metadata.experienceMinYears,
      metadata.salary?.min ?? null,
      metadata.salary?.max ?? null,
      metadata.salary?.currency ?? null,
      metadata.salary?.frequency ?? null,
      metadata.language,
      metadata.employerType,
      metadata.eligibility ? JSON.stringify(metadata.eligibility) : null,
      id,
    );
}

/**
 * Record the boards that stopped short this run. Their rows must not age out:
 * the adapter's budget is why they were not re-fetched, not the board delisting
 * them. `cleanup` reads this instead of mutating `last_seen`, which is the field
 * liveness already relies on.
 */
export function markCappedBoards(boards: Iterable<{ company: string; source: string }>, now = new Date().toISOString()): void {
  const rows = [...boards];
  if (!rows.length) return;
  const db = getDb();
  const upsert = db.prepare(
    `INSERT INTO board_state (company, source, capped_at) VALUES (?, ?, ?)
     ON CONFLICT(company, source) DO UPDATE SET capped_at = excluded.capped_at`,
  );
  db.exec('BEGIN');
  try {
    for (const board of rows) upsert.run(board.company, board.source, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function purgeStaleAndOffMarket(): {
  removedStale: number;
  removedOffMarket: number;
  removedUnseen: number;
} {
  const db = getDb();
  const rows = db.prepare(
    `SELECT jobs.id, jobs.source, jobs.title, jobs.location, jobs.workplace_type, jobs.extracted_workplace_type,
       jobs.posted_at, jobs.last_seen, jobs.applied_at,
       EXISTS (SELECT 1 FROM judgments j WHERE j.job_id = jobs.id) AS judged,
       EXISTS (
         SELECT 1 FROM board_state b
         WHERE b.company = jobs.company AND b.source = jobs.source
       ) AS capped
     FROM jobs`,
  ).all() as Array<{
    id: number;
    source: string;
    title: string;
    location: string;
    workplace_type: string | null;
    extracted_workplace_type: string | null;
    posted_at: string | null;
    last_seen: string | null;
    applied_at: string | null;
    judged: number;
    capped: number;
  }>;
  const counts = { removedStale: 0, removedOffMarket: 0, removedUnseen: 0 };
  const now = new Date();
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      const reason = purgeReason(
        {
          title: row.title,
          location: row.location,
          undated: UNDATED_SOURCES.has(row.source),
          // The extractor's label is the better one when the board had none.
          workplaceType: row.workplace_type ?? row.extracted_workplace_type,
          postedAt: row.posted_at,
          lastSeen: row.last_seen,
          capped: row.capped === 1,
          source: row.source,
          appliedAt: row.applied_at,
          judged: row.judged === 1,
        },
        now,
      );
      if (!reason) continue;
      removeJob(row.id);
      if (reason === 'off-market') counts.removedOffMarket++;
      else if (reason === 'unseen') counts.removedUnseen++;
      else counts.removedStale++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return counts;
}

/** Stored with its text, or judged with none (a rejected-ledger row, which needs none). A judged stub still wants its text. */
export function isStoredInFull(source: string, externalId: string): boolean {
  const row = getDb()
    .prepare('SELECT description, EXISTS (SELECT 1 FROM judgments j WHERE j.job_id = jobs.id) AS judged FROM jobs WHERE source = ? AND external_id = ?')
    .get(source, externalId) as { description: string | null; judged: number } | undefined;
  return Boolean(row && ((row.judged && !row.description) || !isThinDescription(row.description)));
}

/** The board still lists these rows: refresh their liveness without re-fetching them. */
export function touchJobs(source: string, externalIds: string[], now = new Date().toISOString()): void {
  const touch = getDb().prepare('UPDATE jobs SET last_seen = ? WHERE source = ? AND external_id = ?');
  for (const id of externalIds) touch.run(now, source, id);
}

export function getJob(id: number): Job | undefined {
  return getDb().prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Job | undefined;
}

/** Stable identity lookup, so the web UI never depends on a build-local row id. */
export function getJobByExternal(source: string, externalId: string): Job | undefined {
  return getDb().prepare('SELECT * FROM jobs WHERE source = ? AND external_id = ?').get(source, externalId) as
    | Job
    | undefined;
}

export function countJobs(): number {
  const row = getDb().prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number };
  return row.n;
}

export interface ListFilters {
  country?: string | null;
  remote?: boolean | null;
  contract?: boolean | null;
  source?: string | null;
  limit?: number;
  offset?: number;
  unjudged?: boolean;
  /** Employer's own hiring systems only: no aggregator or third-party board rows. */
  direct?: boolean;
}

function buildListSql(filters: ListFilters): { sql: string; params: SQLInputValue[] } {
  const conds: string[] = [];
  const params: SQLInputValue[] = [];
  if (filters.country) {
    // Target markets match city/region aliases too ("Milano" = Italy); other
    // country names keep the plain substring filter.
    if (isTargetCountry(filters.country)) {
      conds.push('matches_country(location, ?) = 1');
      params.push(filters.country);
    } else {
      conds.push('location LIKE ?');
      params.push(`%${filters.country}%`);
    }
  }
  if (filters.remote) {
    conds.push("(workplace_type IS NOT NULL AND (workplace_type LIKE '%Remote%' OR workplace_type LIKE '%remote%'))");
  }
  if (filters.contract) {
    conds.push('(employment_type IS NOT NULL AND employment_type LIKE ?)');
    params.push('%Contract%');
  }
  if (filters.source) {
    conds.push('source = ?');
    params.push(filters.source);
  }
  if (filters.unjudged) {
    conds.push('NOT EXISTS (SELECT 1 FROM judgments j WHERE j.job_id = jobs.id)');
  }
  if (filters.direct) {
    conds.push(`source NOT LIKE 'aggregator-%' AND source NOT IN (${[...LEAD_SOURCES].map(() => '?').join(', ')})`);
    params.push(...LEAD_SOURCES);
  }
  const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
  return { sql: where, params };
}

export function listJobs(filters: ListFilters = {}): Array<Job & { verdict: Verdict | null; reasoning: string | null; model: string | null; score: number | null }> {
  const { sql, params } = buildListSql(filters);
  const limit = filters.limit ?? 50;
  const offset = filters.offset ?? 0;
  const rows = getDb()
    .prepare(
      `SELECT jobs.*, judgments.verdict AS verdict, judgments.reasoning AS reasoning,
              judgments.model AS model, judgments.score AS score
       FROM jobs
       LEFT JOIN judgments ON judgments.job_id = jobs.id
       ${sql}
       ORDER BY jobs.posted_at IS NULL, jobs.posted_at DESC, jobs.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset) as unknown as Array<
    Job & { verdict: Verdict | null; reasoning: string | null; model: string | null; score: number | null }
  >;
  return rows;
}

/**
 * Sanitize user search query for SQLite FTS5 MATCH expressions.
 * Strips special FTS5 operators and encloses alphanumeric tokens in double quotes
 * to avoid syntax errors with terms like "c++", "node.js", or "full-stack".
 */
export function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .replace(/[^\p{L}\p{N}\s_]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) {
    return '""';
  }

  return tokens.map((token) => `"${token}"*`).join(' ');
}

/** Full-text keyword search across title/company/location/description. */
export function searchJobs(options: {
  query: string;
  country?: string | null;
  remote?: boolean | null;
  contract?: boolean | null;
  source?: string | null;
  limit?: number;
  unjudged?: boolean;
}): SearchRow[] {
  const db = getDb();
  const conds: string[] = [];
  const params: SQLInputValue[] = [];
  conds.push('jobs_fts MATCH ?');
  params.push(sanitizeFtsQuery(options.query));
  if (options.country) {
    if (isTargetCountry(options.country)) {
      conds.push('matches_country(jobs.location, ?) = 1');
      params.push(options.country);
    } else {
      conds.push('jobs.location LIKE ?');
      params.push(`%${options.country}%`);
    }
  }
  if (options.remote) {
    conds.push("(jobs.workplace_type IS NOT NULL AND (jobs.workplace_type LIKE '%Rem%'))");
  }
  if (options.contract) {
    conds.push('(jobs.employment_type IS NOT NULL AND jobs.employment_type LIKE ?)');
    params.push('%Contract%');
  }
  if (options.source) {
    conds.push('jobs.source = ?');
    params.push(options.source);
  }
  if (options.unjudged) {
    conds.push('NOT EXISTS (SELECT 1 FROM judgments j WHERE j.job_id = jobs.id)');
  }
  const where = conds.join(' AND ');
  const limit = options.limit ?? 50;
  const rows = db
    .prepare(
      `SELECT jobs.*, bm25(jobs_fts) AS match_rank,
              judgments.verdict AS verdict, judgments.reasoning AS reasoning
       FROM jobs_fts
       JOIN jobs ON jobs.id = jobs_fts.rowid
       LEFT JOIN judgments ON judgments.job_id = jobs.id
       WHERE ${where}
       ORDER BY match_rank
       LIMIT ?`,
    )
    .all(...params, limit) as unknown as Array<
    Job & { match_rank: number; verdict: Verdict | null; reasoning: string | null }
  >;
  return rows;
}
/**
 * Rows for every job that currently has a stored judgment (regardless of
 * recency). Used to ensure judged postings are never dropped from the exported
 * snapshot just because they fall outside the newest-1000 cutoff.
 */
export function listJudgedJobs(limit = 5000): Array<Job & { verdict: Verdict | null; reasoning: string | null; model: string | null; score: number | null }> {
  return getDb()
    .prepare(
      `SELECT jobs.*, judgments.verdict AS verdict, judgments.reasoning AS reasoning,
              judgments.model AS model, judgments.score AS score
       FROM jobs
       INNER JOIN judgments ON judgments.job_id = jobs.id
       ORDER BY jobs.posted_at IS NULL, jobs.posted_at DESC, jobs.id DESC
       LIMIT ?`,
    )
    .all(limit) as unknown as Array<Job & { verdict: Verdict | null; reasoning: string | null; model: string | null; score: number | null }>;
}
import { reachable } from '../reachable.js';
import type { JudgeTarget } from '../judge/openrouter.js';
import type { JobMetadata } from '../db/jobs-repo.js';
import type { SnapshotMetadata } from './html.js';
import { isJudgeable, isJudgeFresh } from '../market.js';

/** A row as stored in `.jobhopper/exports/jobs.json`. */
export interface SnapshotRow extends SnapshotMetadata {
  source: string;
  external_id: string;
  company: string;
  title: string;
  location: string;
  workplace_type?: string | null;
  employment_type?: string | null;
  description?: string;
  url?: string | null;
  verdict?: string | null;
  reasoning?: string | null;
  score?: number | null;
  posted_at?: string | null;
  first_seen?: string | null;
  [key: string]: unknown;
}

/** The subset the judge reads: no DB id or timestamps needed. */
export function snapshotTarget(row: SnapshotRow): JudgeTarget {
  return {
    company: row.company,
    title: row.title,
    location: row.location,
    workplaceType: row.workplace_type ?? null,
    employmentType: row.employment_type ?? null,
    description: row.description ?? '',
    url: row.url ?? null,
    salaryMin: row.salary_min ?? null,
    salaryMax: row.salary_max ?? null,
    salaryCurrency: row.salary_currency ?? null,
    salaryFrequency: row.salary_frequency ?? null,
    applied_at: typeof row.applied_at === 'string' ? row.applied_at : null,
    employerClass: typeof row.employer_class === 'string' ? row.employer_class : null,
    eligibility: row.eligibility,
    locations: row.locations,
  };
}

/**
 * Rows that still need a verdict, capped. Historical rows older than the scan
 * window only exist in the snapshot, so `judge --tab` can never reach them.
 */
export function pendingSnapshotRows(
  rows: SnapshotRow[],
  options: { rejudge?: boolean; limit?: number; since?: string; unscored?: boolean } = {},
): SnapshotRow[] {
  // `since` (YYYY-MM-DD) keeps rows posted, or else first seen, on or after that day; undated rows drop out.
  const recent = (row: SnapshotRow) => !options.since || String(row.posted_at ?? row.first_seen ?? '').slice(0, 10) >= options.since;
  // A gate rejection naming a country the gate no longer rejects is stale (the gate was loosened).
  const staleGate = (row: SnapshotRow) => row.reasoning?.startsWith('Not reachable:') === true && !reachable(snapshotTarget(row)).reason;
  // Strong and fair rows judged by the quick model carry no score (its numbers are not comparable): only a full judgment fills it.
  // Applied rows are the candidate's own history: a re-judge must not rewrite them.
  const unscored = (row: SnapshotRow) => (row.verdict === 'strong' || row.verdict === 'fair') && row.score == null && !row.applied_at;
  if (options.unscored) return rows.filter((row) => isJudgeable(row) && recent(row) && unscored(row)).slice(0, options.limit ?? 50);
  // First-time judging only covers postings inside the judge window; an explicit re-judge picks its own rows.
  // A row with a verdict but no reasoning is always repaired; a row with no verdict waits only while it is young enough to judge.
  const firstTime = (row: SnapshotRow) => (!row.verdict && isJudgeFresh(row)) || (!!row.verdict && !row.reasoning);
  const pending = rows.filter((row) => isJudgeable(row) && recent(row) && (options.rejudge || firstTime(row) || staleGate(row)));
  return pending.slice(0, options.limit ?? 50);
}

/**
 * Rows still missing structured metadata, capped. `extraction_model` marks a row
 * as enriched and `eligibility` marks the newer extraction schema, so this converges instead of re-extracting null fields forever.
 */
export function pendingMetadataRows(rows: SnapshotRow[], limit: number): SnapshotRow[] {
  // Never-extracted rows first: the cheap eligibility top-up for already-enriched rows must not starve them.
  const pending = rows.filter((row) => isJudgeable(row) && (!row.extraction_model || !row.eligibility));
  return [...pending.filter((row) => !row.extraction_model), ...pending.filter((row) => row.extraction_model)].slice(0, limit);
}

/** Write an extraction result onto its snapshot row (mutates, returns it). */
export function applyMetadataToRow(row: SnapshotRow, metadata: JobMetadata): SnapshotRow {
  // A row enriched before eligibility existed only needs that block: re-writing the rest
  // could change fields that were already good.
  if (row.extraction_model && !row.eligibility && metadata.eligibility) {
    row.eligibility = metadata.eligibility;
    return row;
  }
  row.category = metadata.category;
  row.locations = metadata.locations;
  row.extracted_workplace_type = metadata.workplaceType;
  row.skills = metadata.skills;
  row.experience_min_years = metadata.experienceMinYears;
  row.salary_min = metadata.salary?.min ?? null;
  row.salary_max = metadata.salary?.max ?? null;
  row.salary_currency = metadata.salary?.currency ?? null;
  row.salary_frequency = metadata.salary?.frequency ?? null;
  row.language = metadata.language;
  row.employer_type = metadata.employerType;
  row.eligibility = metadata.eligibility;
  row.extraction_model = metadata.model;
  return row;
}

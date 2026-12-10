import type { Job } from '../types';

/** In-app calibration: the candidate says what the verdict should have been, on a few cards, while browsing. */
export type Rating = 'strong' | 'fair' | 'weak' | 'no';
export const RATINGS: Rating[] = ['strong', 'fair', 'weak', 'no'];
export interface RatingEntry { rating: Rating; note: string; at: string; /** The judge's verdict when answered. */ judged: string | null }
export type RatingMap = Record<string, RatingEntry>;
export type AskReason = 'edge' | 'conflict' | 'sample';

const STORAGE_KEY = 'jobhopper.ratings';
/** Most cards that ask in one visit: a calibration prompt must never become a chore. */
export const MAX_ASKS_PER_VISIT = 6;
/** Lowest score of the fair, weak and strong... bands: a score near one is a verdict the judge was unsure of. */
const BAND_EDGES = [25, 50, 75];
const EDGE_MARGIN = 3;

export const ratingKey = (job: { source: string; external_id: string }): string => `${job.source}:${job.external_id}`;

export function loadRatings(): RatingMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Partial<RatingEntry>>;
    return Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => RATINGS.includes(v?.rating as Rating)).map(([k, v]) => [k, { ...v, note: typeof v.note === 'string' ? v.note : '' }]),
    ) as RatingMap;
  } catch {
    return {};
  }
}

export function saveRatings(ratings: RatingMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ratings));
  } catch {
    // Storage full or unavailable: the answer just will not persist.
  }
}

/** A stable 0-99 bucket of a key, so "a random sample" is the same jobs on every visit. */
function bucket(key: string): number {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) % 100003;
  return h % 100;
}

/**
 * Why this card is worth asking about, or null. Never a card already answered or one without a verdict.
 * edge: the score sits next to a band edge. conflict: a good verdict on an employer or terms the
 * candidate usually rejects. sample: about one in five of the rest, so answers are not all edge cases.
 */
export function askReason(job: Job, ratings: RatingMap): AskReason | null {
  if (!job.verdict || ratings[ratingKey(job)]) return null;
  if (typeof job.score === 'number' && BAND_EDGES.some((edge) => Math.abs(job.score! - edge) <= EDGE_MARGIN)) return 'edge';
  const good = job.verdict === 'strong' || job.verdict === 'fair';
  const e = job.eligibility;
  if (good && (['consultancy', 'recruiter', 'public'].includes(job.employer_class ?? '') || (e?.requires_work_authorization && e.visa_sponsorship !== true))) return 'conflict';
  return bucket(ratingKey(job)) < 20 ? 'sample' : null;
}

export const ASK_TEXT: Record<AskReason, string> = {
  edge: 'The judge was close to a line on this one.',
  conflict: 'The judge liked this, but the employer or terms are ones you usually reject.',
  sample: 'A random check on the judge.',
};

/** The download: the same `{ job, rating, note }` entries the calibration ratings file holds. */
export const ratingsExport = (ratings: RatingMap): Array<{ job: string; rating: Rating; note: string; at: string }> =>
  Object.entries(ratings).map(([job, { rating, note, at }]) => ({ job, rating, note, at }));

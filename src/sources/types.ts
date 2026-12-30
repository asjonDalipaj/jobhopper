/** A normalized job posting as ingested from any source. */
export interface SourceJob {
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
}

export interface ScraperStats {
  source: string;
  fetched: number;
  errors: number;
}

/** Lets an adapter ask for less. Only Workday uses it: its list and its postings are separate requests. */
export interface FetchOptions {
  /** Read only postings this many days old or newer; absent = the whole board. */
  sinceDays?: number;
  /** True when this posting is stored with its text, so its detail need not be fetched again. */
  stored?: (externalId: string) => boolean;
}

export interface BoardRead {
  jobs: SourceJob[];
  capped: boolean;
  rateLimitedUntil?: number;
  /** Stored postings the board still lists, returned without their detail. */
  seen?: string[];
  /** False when a request failed, so the board must be read again as if this read had not happened. */
  complete?: boolean;
}

/**
 * A job posting source.
 *
 * ATS board sources (Greenhouse/Lever/Ashby) fetch one company at a time via
 * `fetchCompany`. Open aggregator sources (Remotive, RemoteOK) have no company
 * concept — they implement `fetchAll` and are run as whole-market sources.
 */
export interface JobSource {
  readonly name: string;
  /** True for whole-market aggregators that implement `fetchAll`. */
  readonly aggregator?: boolean;
  /**
   * Fetch all postings for a company board (ATS sources only). An adapter that
   * stops at its own budget returns `{ jobs, capped: true }` so the caller knows (and `rateLimitedUntil`
   * when the host answered 429 partway: the caller stores the block)
   * "not returned" is not the same as "delisted".
   */
  fetchCompany?(company: { name: string; token: string }, options?: FetchOptions): Promise<SourceJob[] | BoardRead>;
  /** Fetch all postings from the whole market (aggregator sources only). */
  fetchAll?(): Promise<SourceJob[]>;
}

/**
 * Join per-posting locations (each a list of parts such as ["Milan", "IT"])
 * into one "; "-separated string. Empty parts and empty locations are dropped.
 */
export function joinLocationParts(locations: Array<Array<string | null | undefined>>): string {
  return locations
    .map((parts) => parts.filter((p): p is string => Boolean(p)).join(', '))
    .filter(Boolean)
    .join('; ');
}

/** Guess a workplace type keyword from location/description text. */
export function guessWorkplace(text: string | undefined): string | null {
  if (!text) return null;
  const upper = text.toUpperCase();
  if (upper.includes('REMOTE')) return 'Remote';
  if (upper.includes('HYBRID')) return 'Hybrid';
  if (upper.includes('ON-SITE') || upper.includes('ONSITE') || upper.includes('ON SITE')) return 'On-site';
  return null;
}

/** Guess an employment type keyword. */
export function guessEmployment(text: string | undefined): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower.includes('contract')) return 'Contract';
  if (lower.includes('full time') || lower.includes('full-time') || lower.includes('fulltime')) return 'Full-time';
  if (lower.includes('part time') || lower.includes('part-time')) return 'Part-time';
  // Whole words: "International", "internal" and "template" are not interns or temps.
  if (/\binterns?\b|\binternship/.test(lower)) return 'Intern';
  if (/\btemp(orary)?\b/.test(lower)) return 'Temporary';
  return null;
}
import type { AtsKind, CompanyEntry } from './companies.js';
import type { SourceJob } from './types.js';
import { isMarketEligible } from '../market.js';

/** One row of the public careers-page tracker sheet (only the columns we use). */
export interface TrackerRow {
  companyName: string;
  careersUrl: string;
  status: string;
  notes: string;
}

/** Tracker status prefixes meaning the board is worth scraping. */
const USABLE_STATUS_PREFIXES = ['Supported/Already Live', 'Missing Jobs'];

/**
 * Detect a supported ATS and its board token from a careers URL.
 * Returns null for unsupported platforms (e.g. Workday, Personio).
 */
/** Labels the ATS vendors use for their own marketing and app hosts. */
const VENDOR_SITES = new Set(['www', 'app', 'api', 'help', 'support', 'resources', 'developers', 'login', 'marketplace', 'documentation', 'trust', 'community', 'blog', 'status', 'cdn']);

export function parseAtsUrl(url: string): { ats: AtsKind; token: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();

  // Subdomain-hosted ATSes carry the company token in the host label, so they
  // must not require a path segment (root URLs like https://x.recruitee.com/).
  if (host.endsWith('.teamtailor.com')) return { ats: 'teamtailor', token: host.slice(0, -'.teamtailor.com'.length) };
  for (const [ats, suffix] of [['pinpoint', '.pinpointhq.com'], ['bamboohr', '.bamboohr.com']] as const) {
    // The vendor's own site (www., resources., login.) and nested hosts are not boards.
    const label = host.endsWith(suffix) ? host.slice(0, -suffix.length) : '';
    if (label) return label.includes('.') || VENDOR_SITES.has(label) ? null : { ats, token: label };
  }
  if (host.endsWith('.recruitee.com')) return { ats: 'recruitee', token: host.slice(0, -'.recruitee.com'.length) };

  // Path-hosted ATSes carry the company token as the first path segment.
  const token = parsed.pathname.split('/').filter(Boolean)[0];
  if (!token) return null;

  if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
    return { ats: 'greenhouse', token: token.toLowerCase() };
  }
  if (host === 'jobs.lever.co') return { ats: 'lever', token: token.toLowerCase() };
  if (host === 'jobs.ashbyhq.com') return { ats: 'ashby', token: token.toLowerCase() };
  if (host === 'apply.workable.com') return { ats: 'workable', token: token.toLowerCase() };
  if (host === 'careers.smartrecruiters.com' || host === 'jobs.smartrecruiters.com') {
    return { ats: 'smartrecruiters', token };
  }
  return null;
}

/**
 * Keep a board only if at least one of its live postings is one the scan would
 * keep: in a target market, or remote for an EU employer.
 */
export function boardHasTargetMarketJobs(jobs: Array<Pick<SourceJob, 'location' | 'workplaceType' | 'title'>>): boolean {
  return jobs.some((j) => isMarketEligible(j.location, j.workplaceType, j.title));
}

/** True if the row's status means the board is worth scraping. */
export function isUsableStatus(status: string): boolean {
  return USABLE_STATUS_PREFIXES.some((prefix) => status.trim().startsWith(prefix));
}

/**
 * Turn tracker rows into candidate registry entries: supported ATS, usable
 * status, deduplicated by ats+token. The market check is NOT done here
 * (tracker notes carry no country data); see boardHasTargetMarketJobs.
 */
export function rowsToCompanies(rows: TrackerRow[], existing: CompanyEntry[] = []): CompanyEntry[] {
  const seen = new Set(existing.map((c) => `${c.ats}:${c.token}`));
  const out: CompanyEntry[] = [];
  for (const row of rows) {
    if (!isUsableStatus(row.status)) continue;
    const parsed = parseAtsUrl(row.careersUrl);
    if (!parsed) continue;
    const key = `${parsed.ats}:${parsed.token}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: row.companyName.trim(), ats: parsed.ats, token: parsed.token });
  }
  return out;
}

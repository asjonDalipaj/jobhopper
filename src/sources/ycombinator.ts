import type { JobSource, SourceJob } from './types.js';
import { guessWorkplace } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';

/**
 * Y Combinator's job board.
 *
 * The page is an Inertia app: the whole first screen's data sits in a
 * `<div id="app" data-page="{json}">` attribute, so no browser is needed.
 *
 * Measured 2026-12-02 (docs/COVERAGE.md): every `?page=N` returns 20 postings
 * but they are a reshuffle of the same ~34, saturating by page 5, with no
 * cookie involved. So the adapter walks pages only while they add something
 * new and stops at `MAX_PAGES` regardless — it cannot page to the "thousands"
 * the page advertises, and pretending otherwise would just be load.
 */
const MAX_PAGES = 6;
const PAGE_PAUSE_MS = 400;

export interface YcPosting {
  id?: number | string;
  title?: string;
  url?: string;
  location?: string;
  companyName?: string;
  companyOneLiner?: string;
  companyBatchName?: string;
  prettyRole?: string;
  roleSpecificType?: string;
  salaryRange?: string;
  createdAt?: string;
  type?: string;
}

/**
 * The Inertia props object, or null when the payload is absent or unreadable.
 * The postings live at `props.jobPostings`; returning the top level instead made
 * every run find zero postings.
 */
export function ycPayload(html: string): { jobPostings?: YcPosting[] } | null {
  const match = /data-page="([^"]+)"/s.exec(html);
  if (!match) return null;
  // Inertia escapes the JSON twice: HTML entities, then the attribute quotes.
  const decoded = match[1]
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  try {
    const parsed = JSON.parse(decoded) as { props?: { jobPostings?: YcPosting[] } };
    return parsed?.props ?? null;
  } catch {
    return null;
  }
}

const UNIT_DAYS: Record<string, number> = {
  day: 1,
  week: 7,
  month: 30,
  year: 365,
};

/**
 * `createdAt` is relative text ("22 days", "almost 4 years", "over 1 year"), and
 * it is the only posting date the payload offers.
 */
export function ycPostedAt(text: string | null | undefined, now = Date.now()): string | null {
  if (!text) return null;
  const match = /(\d+|a|an|one)\s+(day|week|month|year)s?/i.exec(text);
  if (!match) return null;
  const amount = /^\d+$/.test(match[1]) ? Number(match[1]) : 1;
  const unit = UNIT_DAYS[match[2].toLowerCase()];
  if (!unit) return null;
  return new Date(now - amount * unit * 86_400_000).toISOString();
}

export function ycJob(posting: YcPosting, now = Date.now()): SourceJob {
  const title = posting.title ?? 'Untitled';
  const company = posting.companyName ?? 'Unknown';
  const location = posting.location ?? '';
  return {
    externalId: `yc-${posting.id ?? `${company}-${title}`}`,
    source: 'ycombinator',
    company,
    title,
    location,
    workplaceType: guessWorkplace(`${location} ${posting.type ?? ''}`),
    employmentType: posting.type ?? null,
    url: posting.url ? `https://www.ycombinator.com${posting.url}` : undefined,
    // The listing carries no body; the one-liner plus pay/role is what we know.
    description: stripHtml(
      [posting.companyOneLiner, posting.prettyRole, posting.salaryRange, posting.companyBatchName]
        .filter(Boolean)
        .join('\n'),
    ),
    postedAt: ycPostedAt(posting.createdAt, now),
  };
}

export const ycombinator: JobSource = {
  name: 'ycombinator',
  aggregator: true,
  async fetchAll() {
    const byId = new Map<string, SourceJob>();
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const res = await fetchWithTimeout(`https://www.ycombinator.com/jobs?page=${page}`, {
        headers: { 'User-Agent': 'jobhopper/0.1' },
      });
      if (!res.ok) throw new Error(`ycombinator: HTTP ${res.status}`);
      const postings = ycPayload(await res.text())?.jobPostings ?? [];
      if (!postings.length) break;
      const before = byId.size;
      for (const posting of postings) {
        const job = ycJob(posting);
        if (!byId.has(job.externalId)) byId.set(job.externalId, job);
      }
      // Pages are a reshuffle: stop as soon as one adds nothing.
      if (byId.size === before) break;
      await new Promise((resolve) => setTimeout(resolve, PAGE_PAUSE_MS));
    }
    return [...byId.values()];
  },
};

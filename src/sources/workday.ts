import { type JobSource, type SourceJob, guessWorkplace } from './types.js';
import { fetchWithTimeout, stripHtml } from './html.js';
import { isEuPlaceText, isMarketEligible, isRemoteEligible, isTargetMarket } from '../market.js';

/** Workday tokens are `tenant|shard|site`, e.g. `matthey|wd3|Ext_Career_Site`. */
export interface WorkdayToken {
  tenant: string;
  shard: string;
  site: string;
}

/** Workday caps a page at 20 postings. */
const PAGE = 20;
/** Boards at or below this size are walked whole; bigger ones are searched. */
const FULL_WALK_POSTINGS = 200;
/** Pages per server-side search lane on a big board (10 x 20 = 200 postings). */
const SEARCH_PAGES = 10;
/** Search terms that reach IT/ES/NL directly, then remote work anywhere. */
const PRIMARY_TERMS = ['Italy', 'Spain', 'Netherlands'];
const REMOTE_TERM = 'remote';
/** Detail requests for IT/ES/NL (and "2 Locations" postings) per board. */
const MAX_DETAILS = 25;
/** Extra detail requests for remote roles located in other EU countries. */
const EU_DETAILS = 15;

export function parseWorkdayToken(token: string): WorkdayToken {
  const parts = token.split('|');
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new Error(`workday: expected tenant|shard|site, got "${token}"`);
  }
  return { tenant: parts[0], shard: parts[1], site: parts[2] };
}

export function workdayCxs(token: WorkdayToken): string {
  return `https://${token.tenant}.${token.shard}.myworkdayjobs.com/wday/cxs/${token.tenant}/${token.site}`;
}

interface ListPosting {
  title?: string;
  externalPath?: string;
  locationsText?: string;
}

export interface WorkdayFacetValue {
  descriptor?: string;
  id?: string;
  count?: number;
}

export interface WorkdayFacet {
  facetParameter?: string;
  descriptor?: string;
  values?: WorkdayFacetValue[];
}

export interface WorkdayListPage {
  total?: number;
  jobPostings?: ListPosting[];
  facets?: WorkdayFacet[];
}

/** Which budget a list posting is worth spending a detail request on. */
export type WorkdayLane = 'primary' | 'vague' | 'eu';

/**
 * Classify a list posting by its location text, without paying for the detail.
 *  - primary: IT/ES/NL — always worth a detail.
 *  - vague: "2 Locations" hides the country, so the detail is the only way to know.
 *  - eu: somewhere else in the EU, but the location itself says remote. An
 *    on-site German role is not doable from Italy, so it is dropped for free.
 */
export function workdayLane(locationsText: string | null | undefined): WorkdayLane | null {
  const text = (locationsText ?? '').trim();
  if (!text) return null;
  if (/^\d+\s+locations?$/i.test(text)) return 'vague';
  if (isTargetMarket(text)) return 'primary';
  if (isRemoteEligible(text)) return 'eu';
  return null;
}

export interface WorkdayDetail {
  jobPostingInfo?: {
    title?: string;
    jobDescription?: string;
    startDate?: string;
    postedOn?: string;
    externalUrl?: string;
    location?: string;
    timeType?: string;
  };
}

/**
 * Workday's list feed has no date. Prefer the detail `startDate`; fall back to
 * the relative `postedOn` text ("Posted Today", "Posted 3 Days Ago").
 */
export function workdayPostedAt(info: { startDate?: string; postedOn?: string }): string | null {
  if (info.startDate) return info.startDate;
  const text = info.postedOn ?? '';
  if (/today/i.test(text)) return new Date().toISOString();
  if (/yesterday/i.test(text)) return new Date(Date.now() - 86_400_000).toISOString();
  const days = /(\d+)\+?\s*day/i.exec(text);
  return days ? new Date(Date.now() - Number(days[1]) * 86_400_000).toISOString() : null;
}

/** Map one list posting + its detail payload to a normalized job. */
export function workdayJob(
  company: { name: string; token: string },
  posting: ListPosting,
  detail: WorkdayDetail,
): SourceJob | null {
  if (!posting.externalPath) return null;
  const token = parseWorkdayToken(company.token);
  const info = detail.jobPostingInfo ?? {};
  const location = info.location ?? posting.locationsText ?? '';
  const description = stripHtml(info.jobDescription ?? '');
  return {
    externalId: `${token.tenant}|${token.site}|${posting.externalPath}`,
    source: 'workday',
    company: company.name,
    title: info.title ?? posting.title ?? 'Untitled',
    location,
    workplaceType: guessWorkplace(`${location} ${description.slice(0, 200)}`),
    employmentType: info.timeType ?? null,
    url:
      info.externalUrl ??
      `https://${token.tenant}.${token.shard}.myworkdayjobs.com/${token.site}${posting.externalPath}`,
    description,
    postedAt: workdayPostedAt(info),
  };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`workday: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/**
 * A later page failing ends the walk; only the FIRST page is a board-level
 * error. Workday drops HTTP/2 streams under load (measured: a whole board lost
 * to one `NGHTTP2_INTERNAL_ERROR`), so one retry then null.
 */
async function listPage(url: string, body: unknown): Promise<WorkdayListPage | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await postJson<WorkdayListPage>(url, body);
    } catch (err) {
      if (attempt === 1) return null;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return null;
}

async function getJson<T>(url: string, timeoutMs = 20_000): Promise<T> {
  const res = await fetchWithTimeout(
    url,
    { headers: { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' } },
    timeoutMs,
  );
  if (!res.ok) throw new Error(`workday: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Public Workday CXS feed. The list is paginated, locale-free and carries no
 * description, so a detail request is the only way to turn a listing into a row.
 *
 * Two measured quirks decide the shape of this fetch:
 *  - `appliedFacets` applies to the FIRST page only; from offset 20 the board
 *    comes back unfiltered and `total` turns 0, so facets cannot be paginated.
 *  - `searchText` matches the location field and does paginate, so
 *    "Netherlands" returns that country's postings across pages.
 *
 * Hence: small boards are walked whole (complete, and the only way to see
 * "3 Locations" postings whose country the list hides), while big boards are
 * searched per country. The old code paged only the first 300 postings of any
 * board, which on a 2,000-posting tenant saw 13 of its 60 Netherlands roles.
 */
export const workday: JobSource = {
  name: 'workday',
  async fetchCompany(company) {
    const token = parseWorkdayToken(company.token);
    const cxs = workdayCxs(token);
    const listed: ListPosting[] = [];

    const probe = await listPage(`${cxs}/jobs`, {
      appliedFacets: {},
      limit: PAGE,
      offset: 0,
      searchText: '',
    });
    if (!probe) throw new Error('workday: first page failed');
    const total = probe.total ?? 0;

    if (total <= FULL_WALK_POSTINGS) {
      listed.push(...(probe.jobPostings ?? []));
      for (let offset = PAGE; listed.length < total && offset < FULL_WALK_POSTINGS; offset += PAGE) {
        const page = await listPage(`${cxs}/jobs`, {
          appliedFacets: {},
          limit: PAGE,
          offset,
          searchText: '',
        });
        const postings = page?.jobPostings ?? [];
        if (!postings.length) break;
        listed.push(...postings);
      }
    } else {
      // Each term reports its own total on its first page only.
      for (const term of [...PRIMARY_TERMS, REMOTE_TERM]) {
        let termTotal = Number.POSITIVE_INFINITY;
        for (let page = 0; page < SEARCH_PAGES; page += 1) {
          const batch = await listPage(`${cxs}/jobs`, {
            appliedFacets: {},
            limit: PAGE,
            offset: page * PAGE,
            searchText: term,
          });
          if (!batch) break;
          if (page === 0) termTotal = batch.total ?? 0;
          const postings = batch.jobPostings ?? [];
          if (!postings.length) break;
          listed.push(...postings);
          if ((page + 1) * PAGE >= termTotal) break;
        }
      }
    }

    const lanes: Record<WorkdayLane, ListPosting[]> = { primary: [], vague: [], eu: [] };
    const byTerm = new Map<string, ListPosting[]>();
    const seen = new Set<string>();
    const termOf = (text: string | undefined): string => {
      const lower = (text ?? '').toLowerCase();
      return PRIMARY_TERMS.find((term) => lower.includes(term.toLowerCase())) ?? REMOTE_TERM;
    };
    for (const posting of listed) {
      if (!posting.externalPath || seen.has(posting.externalPath)) continue;
      seen.add(posting.externalPath);
      const lane = workdayLane(posting.locationsText);
      if (!lane) continue;
      lanes[lane].push(posting);
      if (lane === 'primary') {
        const term = termOf(posting.locationsText);
        const bucket = byTerm.get(term) ?? [];
        bucket.push(posting);
        byTerm.set(term, bucket);
      }
    }

    // Round-robin the country searches: with one shared budget, appending them
    // in query order spent all 25 details on Italy and none on the Netherlands
    // (measured on Abbott). Interleaving keeps the three markets side by side.
    const interleaved: ListPosting[] = [];
    for (let i = 0; ; i += 1) {
      let pushed = false;
      for (const term of PRIMARY_TERMS) {
        const bucket = byTerm.get(term) ?? [];
        if (i < bucket.length) {
          interleaved.push(bucket[i]);
          pushed = true;
        }
      }
      if (!pushed) break;
    }

    // IT/ES/NL and "2 Locations" share one detail budget; other EU countries get
    // their own, smaller one. A detail that turns out on-site is wasted, so the
    // cheap location check above keeps most of that budget out of the EU lane.
    const ordered = [
      ...interleaved.map((posting) => ({ posting, eu: false })),
      ...lanes.vague.map((posting) => ({ posting, eu: false })),
      ...lanes.eu.map((posting) => ({ posting, eu: true })),
    ];

    const jobs: SourceJob[] = [];
    let targetBudget = MAX_DETAILS;
    let euBudget = EU_DETAILS;
    for (const { posting, eu } of ordered) {
      if (eu ? euBudget <= 0 : targetBudget <= 0) continue;
      if (eu) euBudget -= 1;
      else targetBudget -= 1;
      try {
        const detail = await getJson<WorkdayDetail>(`${cxs}${posting.externalPath}`, 10_000);
        const job = workdayJob(company, posting, detail);
        if (!job || !isMarketEligible(job.location, job.workplaceType)) continue;
        jobs.push(job);
      } catch {
        // One unreadable detail must not drop the board.
      }
    }
    return jobs;
  },
};

import { type JobSource, type SourceJob, guessWorkplace } from './types.js';
import { fetchPatient, retryAfterMs, stripHtml } from './html.js';
import { isMarketEligible, isRelevantRole, isRemoteEligible, isTargetMarket, MAX_JOB_AGE_DAYS, targetCountryOf, type TargetCountry, TARGET_COUNTRIES } from '../market.js';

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
/** Pages a quick read may take; what lies deeper waits for the board's next full read. */
const QUICK_PAGES = 10;
/** How long a server group is left alone once two companies on it answered 429. */
const GROUP_PAUSE_MS = 10 * 60_000;
/**
 * Added to the country names when a board is searched rather than walked. The
 * remote aliases matter because `planDetails` has an EU lane for locations like
 * "Work from home - Portugal", which no country search would ever return.
 */
const SEARCH_TERMS = ['remote', 'work from home', 'home office'];
/** Detail requests for IT/ES/NL per board. */
const PRIMARY_DETAILS = 20;
/** Detail requests for "2 Locations" postings, whose country the list hides. */
const VAGUE_DETAILS = 5;
/** Extra detail requests for remote roles located in other EU countries. */
const REMOTE_DETAILS = 15;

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
  /** Relative text: "Posted Today", "Posted 30+ Days Ago". */
  postedOn?: string;
}

export interface WorkdayListPage {
  total?: number;
  jobPostings?: ListPosting[];
}

/** Which budget a list posting is worth spending a detail request on. */
export type WorkdayLane = 'primary' | 'vague' | 'remote';

/**
 * Classify a list posting by its location text, without paying for the detail.
 *  - primary: IT/ES/NL — always worth a detail.
 *  - vague: "2 Locations" hides the country, so the detail is the only way to know.
 *  - eu: somewhere else in the EU, but the location itself says remote. An
 *    on-site German role is not doable from Italy, so it is dropped for free.
 */
export function workdayLane(locationsText: string | null | undefined, title?: string | null): WorkdayLane | null {
  const text = (locationsText ?? '').trim();
  if (!text) return null;
  if (/^\d+\s+locations?$/i.test(text)) return 'vague';
  if (isTargetMarket(text)) return 'primary';
  // The title can state the arrangement; the location still gives the geography.
  if (isRemoteEligible(text, null, title)) return 'remote';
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

/** Age of a list posting in days; "30+" reads as 31 (older than 30). Null when the text says nothing usable. */
export function postedDaysAgo(postedOn: string | null | undefined): number | null {
  const text = postedOn ?? '';
  if (/today/i.test(text)) return 0;
  if (/yesterday/i.test(text)) return 1;
  const days = /(\d+)(\+?)\s*day/i.exec(text);
  return days ? Number(days[1]) + (days[2] ? 1 : 0) : null;
}

function externalId(token: WorkdayToken, externalPath: string): string {
  return `${token.tenant}|${token.site}|${externalPath}`;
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
    externalId: externalId(token, posting.externalPath),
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

/**
 * Least time between two Workday requests from this process, whichever board they belong to. Workday
 * answers a burst from one address with 429, and a shared runner address is judged on everything it
 * sends at once. 0 (the default) leaves a home machine as fast as before; the scheduled scan sets
 * JOBHOPPER_WORKDAY_GAP_MS.
 */
let gapMs = Math.max(0, Number(process.env.JOBHOPPER_WORKDAY_GAP_MS) || 0);
let nextRequestAt = 0;

export function setWorkdayGap(ms: number): void {
  gapMs = Math.max(0, ms);
  nextRequestAt = 0;
}

/** Resolves when this request may go out: starts are at least `gapMs` apart. */
async function waitForTurn(): Promise<void> {
  if (!gapMs) return;
  const now = Date.now();
  const at = Math.max(now, nextRequestAt);
  nextRequestAt = at + gapMs;
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
}

/** What a failed Workday request says about itself: the status, and how long a 429 asks us to stay away. */
function failure(res: Response): string {
  const hint = res.status === 429 ? res.headers.get('Retry-After') : null;
  return `workday: HTTP ${res.status}${hint ? `, retry-after ${/^\d+$/.test(hint) ? `${hint}s` : hint}` : ''}`;
}

/**
 * Workday's limit is shared by every company on a server group (measured on the scheduled runner: all of wd1, wd3, wd5
 * and wd103 fail together while a lone board on wd12 answers). Two companies answering 429 pause the group; one alone
 * may have a limit of its own.
 */
const groups = new Map<string, { limited: Set<string>; until: number }>();

export function resetWorkdayGroups(): void {
  groups.clear();
}

export function pausedGroups(now = Date.now()): string[] {
  return [...groups].filter(([, g]) => g.until > now).map(([shard]) => shard).sort();
}

/** One Workday request: refused without a call while its server group is paused. */
async function request(url: string, init: RequestInit, timeoutMs?: number): Promise<Response> {
  const [tenant, shard] = new URL(url).hostname.split('.') as [string, string];
  if ((groups.get(shard)?.until ?? 0) > Date.now()) throw new Error(`workday: ${shard} paused after HTTP 429`);
  const res = await fetchPatient(url, init, timeoutMs, undefined, waitForTurn);
  if (res.status === 429) {
    const group = groups.get(shard) ?? { limited: new Set<string>(), until: 0 };
    group.limited.add(tenant);
    if (group.limited.size >= 2) {
      const wait = retryAfterMs(res.headers.get('Retry-After'), 6 * 3_600_000) ?? GROUP_PAUSE_MS;
      group.until = Math.max(group.until, Date.now() + wait); // requests already in flight must not shorten it
      group.limited.clear();
    }
    groups.set(shard, group);
  } else if (res.ok) groups.get(shard)?.limited.clear();
  return res;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(failure(res));
  }
  return (await res.json()) as T;
}

/**
 * A later page failing ends the walk; only the FIRST page is a board-level
 * error. Workday drops HTTP/2 streams under load (measured: a whole board lost
 * to one `NGHTTP2_INTERNAL_ERROR`), so one retry then null.
 */
async function listPage(url: string, body: unknown, why?: { message?: string }): Promise<WorkdayListPage | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await postJson<WorkdayListPage>(url, body);
    } catch (err) {
      if (why) why.message = err instanceof Error ? err.message : String(err);
      // A 429 was already waited out by fetchPatient: asking again straight away only adds to the throttle.
      if (attempt === 1 || /HTTP 429/.test(String(err))) return null;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  return null;
}

async function getJson<T>(url: string, timeoutMs = 20_000): Promise<T> {
  const res = await request(url, { headers: { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' } }, timeoutMs);
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(failure(res));
  }
  return (await res.json()) as T;
}

/**
 * Turn a board's raw listing into the postings worth a detail request, in
 * priority order: IT/ES/NL round-robin first, then "2 Locations" (whose country
 * only the detail knows), then remote roles based elsewhere (EU, or US where the
 * judge decides EU eligibility).
 *
 * Exported because the bug this replaced was invisible from the outside: a
 * primary posting whose location named no English country was classified and
 * then dropped between the search buckets.
 */
export function planDetails(listed: ListPosting[]): { planned: ListPosting[]; deferred: number } {
  const byCountry = new Map<TargetCountry, ListPosting[]>();
  const vague: ListPosting[] = [];
  const remote: ListPosting[] = [];
  const unattributed: ListPosting[] = [];
  const seen = new Set<string>();

  for (const posting of listed) {
    if (!posting.externalPath || seen.has(posting.externalPath)) continue;
    seen.add(posting.externalPath);
    const lane = workdayLane(posting.locationsText, posting.title);
    if (lane === 'vague') vague.push(posting);
    else if (lane === 'remote') remote.push(posting);
    else if (lane === 'primary') {
      const country = targetCountryOf(posting.locationsText);
      if (!country) {
        unattributed.push(posting);
        continue;
      }
      const bucket = byCountry.get(country) ?? [];
      bucket.push(posting);
      byCountry.set(country, bucket);
    }
  }

  // Round-robin the three markets: appending them in query order spent a whole
  // detail budget on Italy and none on the Netherlands (measured on Abbott).
  const ordered: ListPosting[] = [];
  for (let i = 0; ; i += 1) {
    let pushed = false;
    for (const country of TARGET_COUNTRIES) {
      const bucket = byCountry.get(country) ?? [];
      if (i < bucket.length) {
        ordered.push(bucket[i]);
        pushed = true;
      }
    }
    if (!pushed) break;
  }
  // Ahead of everything else: these are in-market by the gate's own reckoning,
  // so they must not be what the budget drops first.
  ordered.unshift(...unattributed);

  const planned = [
    ...ordered.slice(0, PRIMARY_DETAILS),
    ...vague.slice(0, VAGUE_DETAILS),
    // The location itself saying remote is stronger evidence than the title, so it takes the budget first.
    ...remote.sort((a, b) => Number(!isRemoteEligible(a.locationsText)) - Number(!isRemoteEligible(b.locationsText))).slice(0, REMOTE_DETAILS),
  ];
  // Candidates the budget could not cover. Non-zero means this board stopped
  // short, so the caller must not read "not returned" as "delisted".
  const deferred = ordered.length + vague.length + remote.length - planned.length;
  return { planned, deferred };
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
  async fetchCompany(company, { sinceDays, stored } = {}) {
    const token = parseWorkdayToken(company.token);
    const cxs = workdayCxs(token);
    const listed: ListPosting[] = [];
    // True when a page failed or the walk stopped before the board was read out;
    // the board then stopped short for reasons other than its detail budget.
    let truncated = false;
    // True when a request failed, as opposed to a budget ending the walk: the board must be read again.
    let failed = false;

    const why: { message?: string } = {};
    const probe = await listPage(
      `${cxs}/jobs`,
      {
        appliedFacets: {},
        limit: PAGE,
        offset: 0,
        searchText: '',
      },
      why,
    );
    // The reason is what tells a short throttle from a ban in the scan log.
    if (!probe) throw new Error(`workday: first page failed${why.message ? ` (${why.message.replace(/^workday: /, '')})` : ''}`);
    const probed = probe.jobPostings?.length ?? 0;
    // `total` is missing on some tenants; treating that as 0 would read a real
    // board as empty and walk only its first page.
    const total = Math.max(probe.total ?? 0, probed);

    if (sinceDays !== undefined) {
      // Quick read. The unfiltered list is newest first (search results are not), so stop past the window.
      let postings = probe.jobPostings ?? [];
      for (let page = 1; ; page += 1) {
        listed.push(...postings);
        const oldest = postedDaysAgo(postings.at(-1)?.postedOn) ?? 0;
        // `total` is missing on some tenants: then only a short page ends the list.
        const end = postings.length < PAGE || (probe.total ? listed.length >= probe.total : false);
        if (oldest > sinceDays || end || page >= QUICK_PAGES) break;
        const next = await listPage(`${cxs}/jobs`, { appliedFacets: {}, limit: PAGE, offset: listed.length, searchText: '' });
        if (!next) failed = true;
        postings = next?.jobPostings ?? [];
        if (!postings.length) break;
      }
    } else if (total <= FULL_WALK_POSTINGS) {
      listed.push(...(probe.jobPostings ?? []));
      for (let offset = PAGE; listed.length < total && offset < FULL_WALK_POSTINGS; ) {
        const page = await listPage(`${cxs}/jobs`, {
          appliedFacets: {},
          limit: PAGE,
          offset,
          searchText: '',
        });
        if (!page) truncated = failed = true;
        const postings = page?.jobPostings ?? [];
        if (!postings.length) {
          if (listed.length < total) truncated = true;
          break;
        }
        listed.push(...postings);
        offset += postings.length;
      }
    } else {
      // Each term reports its own total on its first page only.
      for (const term of [...TARGET_COUNTRIES, ...SEARCH_TERMS]) {
        let termTotal = Number.POSITIVE_INFINITY;
        let seen = 0;
        for (let page = 0; page < SEARCH_PAGES; page += 1) {
          const batch = await listPage(`${cxs}/jobs`, {
            appliedFacets: {},
            limit: PAGE,
            offset: seen,
            searchText: term,
          });
          if (!batch) {
            truncated = failed = true;
            break;
          }
          if (page === 0) termTotal = batch.total ?? 0;
          const postings = batch.jobPostings ?? [];
          if (!postings.length) {
            if (seen < termTotal) truncated = true;
            break;
          }
          listed.push(...postings);
          seen += postings.length;
          if (seen >= termTotal) break;
          if (page + 1 === SEARCH_PAGES && seen < termTotal) truncated = true;
        }
      }
    }

    // The list already says enough to skip most detail requests: a stored posting only needs to be marked as still
    // listed, and an off-role or too-old one would be dropped after its detail was paid for.
    const seen = new Set<string>();
    const wanted = listed.filter((p) => {
      if (!p.externalPath) return false;
      const id = externalId(token, p.externalPath);
      if (stored?.(id)) {
        seen.add(id);
        return false;
      }
      return (!p.title || isRelevantRole(p.title)) && (postedDaysAgo(p.postedOn) ?? 0) <= MAX_JOB_AGE_DAYS;
    });
    const { planned, deferred } = planDetails(wanted);

    const jobs: SourceJob[] = [];
    // A detail we could not read is a posting we never saw, so it counts toward
    // "capped" exactly like a budget cut: its row must not be aged out.
    let unread = 0;
    for (const posting of planned) {
      try {
        const detail = await getJson<WorkdayDetail>(`${cxs}${posting.externalPath}`, 10_000);
        const job = workdayJob(company, posting, detail);
        if (!job || !isMarketEligible(job.location, job.workplaceType, job.title)) continue;
        jobs.push(job);
      } catch (err) {
        // One unreadable detail must not drop the board, but a 429 will meet the next one too.
        unread += 1;
        // A posting that is gone (404, 410) is not worth another read; anything else is.
        if (!/HTTP (404|410)/.test(String(err))) failed = true;
        if (/HTTP 429/.test(String(err))) break;
      }
    }
    // A quick read never claims to have seen the whole board, so it has nothing to say about older rows.
    const capped = sinceDays === undefined && (deferred > 0 || unread > 0 || truncated);
    return { jobs, seen: [...seen], capped, complete: !failed };
  },
};

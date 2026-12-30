import type { CompanyEntry } from './companies.js';
import { fetchWithTimeout, retryAfterMs, waitOut429 } from './html.js';
import { makePacer, PACED_GAP_MS } from './pace.js';
import { parseWorkdayToken, workdayCxs } from './workday.js';
import { successFactorsFeedUrl } from './successfactors.js';
import { WORKABLE_BODY } from './workable.js';

const BASE_URLS: Record<string, (token: string) => string> = {
  greenhouse: (t) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(t)}/jobs`,
  lever: (t) => `https://api.lever.co/v0/postings/${encodeURIComponent(t)}?mode=json`,
  ashby: (t) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(t)}`,
  workable: (t) => `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(t)}/jobs`,
  teamtailor: (t) => `https://${encodeURIComponent(t)}.teamtailor.com/jobs.json`,
  personio: (t) => `https://${encodeURIComponent(t)}.jobs.personio.de/xml?language=en`,
  recruitee: (t) => `https://${encodeURIComponent(t)}.recruitee.com/api/offers/`,
  pinpoint: (t) => `https://${encodeURIComponent(t)}.pinpointhq.com/postings.json`,
  join: (t) => `https://join.com/companies/${encodeURIComponent(t)}`,
  factorial: (t) => `https://${t}/`,
  bamboohr: (t) => `https://${encodeURIComponent(t)}.bamboohr.com/careers/list`,
  smartrecruiters: (t) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t)}/postings?limit=1`,
};

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
type DeadBoard = CompanyEntry & { reason: string };

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' };
/** What a throttled server asked for, so the retry can honour it. */
type Hint = { waitMs?: number | null };
const THROTTLED = 'HTTP 429';
/** Kinds whose own fetch already reports a dead board; a probe would spend the host's small allowance twice. */
const NOT_PROBED = new Set(['workable', 'workday']);
const bad = (res: Response, hint?: Hint): string | null => {
  if (res.ok) return null;
  if (res.status === 429 && hint) hint.waitMs = retryAfterMs(res.headers.get('Retry-After'));
  void res.body?.cancel().catch(() => undefined); // an error body is never read: do not hold the socket
  return `HTTP ${res.status}`;
};

/** Boards whose feed only answers a POST: a GET returns 405 and the board would look dead. */
function postCheck(company: CompanyEntry): { url: string; body: string } | null {
  if (company.ats === 'workday') {
    return { url: `${workdayCxs(parseWorkdayToken(company.token))}/jobs`, body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: '' }) };
  }
  if (company.ats === 'workable') return { url: BASE_URLS.workable(company.token), body: JSON.stringify(WORKABLE_BODY) };
  return null;
}

async function checkOnce(company: CompanyEntry, fetcher: Fetcher, hint?: Hint): Promise<string | null> {
  if (hint) hint.waitMs = null;
  let post: ReturnType<typeof postCheck>;
  try {
    post = postCheck(company);
  } catch {
    return 'bad token'; // a config error, not a network one
  }
  try {
    if (post) return bad(await fetcher(post.url, { method: 'POST', headers: JSON_HEADERS, body: post.body }), hint);
    if (company.ats === 'successfactors') {
      const res = await fetcher(successFactorsFeedUrl(company.token), {
        headers: { 'User-Agent': 'jobhopper/0.1', Accept: 'application/rss+xml, application/xml, */*' },
      });
      return bad(res, hint) ?? (/<rss[\s>]|<channel[\s>]|<Job-Listing[\s>]/i.test(await res.text()) ? null : 'no feed');
    }
    const makeUrl = BASE_URLS[company.ats];
    if (!makeUrl) return 'no feed';
    return bad(await fetcher(makeUrl(company.token), { headers: { 'User-Agent': 'jobhopper/0.1', Accept: 'application/json' } }), hint);
  } catch {
    return 'unreachable';
  }
}

/**
 * Why a company board does not answer, or null when it is live and readable: 'HTTP 403', 'unreachable',
 * 'no feed' or 'bad token'. A failing server (5xx, no answer) is asked once more after `retryMs`; a throttled one
 * (429) up to twice more, after its Retry-After or `retryMs` times 2 then 6, so one bad moment does not skip the
 * board for a whole scan. A 404 is final. GET (not HEAD) is used because ATS JSON endpoints may reject HEAD while
 * serving GET fine. A 429 that persists is returned as 'HTTP 429': that is a rate limit, not a dead board.
 */
export async function boardStatus(company: CompanyEntry, fetcher: Fetcher = fetchWithTimeout, retryMs = 500): Promise<string | null> {
  const hint: Hint = {};
  let reason = await checkOnce(company, fetcher, hint);
  for (let retry = 0; retry < 2; retry += 1) {
    const throttled = reason === THROTTLED;
    // Factorial answers 404 for a live board under load (two of its six boards, minutes before they answered 200).
    const transient = reason === 'unreachable' || /^HTTP 5/.test(reason ?? '') || (reason === 'HTTP 404' && company.ats === 'factorial');
    if (!(throttled || (retry === 0 && transient))) break;
    if (throttled) {
      // The shared 429 budget bounds the waiting; once it is spent the board is reported throttled at once.
      if (!(await waitOut429(hint.waitMs ?? retryMs * (retry ? 6 : 2)))) break;
    } else await new Promise((resolve) => setTimeout(resolve, retryMs));
    reason = await checkOnce(company, fetcher, hint);
  }
  return reason;
}

/**
 * Return the companies whose boards respond OK, and each dead one with its reason. A board that is only rate
 * limited (429 after the retries) is not dead: it stays in `live` so the scan still tries it, and is also listed
 * in `throttled`. Starts of the throttling ATS kinds are paced (`gaps`). Never throws.
 */
export async function filterLiveCompanies(
  companies: CompanyEntry[],
  concurrency = 6,
  fetcher: Fetcher = fetchWithTimeout,
  retryMs = 500,
  gaps: Record<string, number> = PACED_GAP_MS,
): Promise<{ live: CompanyEntry[]; dead: DeadBoard[]; throttled: CompanyEntry[] }> {
  const live: CompanyEntry[] = [];
  const dead: DeadBoard[] = [];
  const throttled: CompanyEntry[] = [];
  const queue = [...companies];
  const pace = makePacer(gaps);
  const worker = async () => {
    while (queue.length) {
      const c = queue.shift();
      if (!c) return;
      if (NOT_PROBED.has(c.ats)) {
        live.push(c);
        continue;
      }
      await pace(c.ats);
      const reason = await boardStatus(c, fetcher, retryMs);
      if (reason === null) live.push(c);
      else if (reason === THROTTLED) {
        live.push(c);
        throttled.push(c);
      } else dead.push({ ...c, reason });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return { live, dead, throttled };
}

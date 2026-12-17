import type { CompanyEntry } from './companies.js';
import { fetchWithTimeout } from './html.js';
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
  factorial: (t) => `https://${encodeURIComponent(t)}/`,
  bamboohr: (t) => `https://${encodeURIComponent(t)}.bamboohr.com/careers/list`,
  smartrecruiters: (t) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(t)}/postings?limit=1`,
};

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
type DeadBoard = CompanyEntry & { reason: string };

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' };
const bad = (res: Response): string | null => (res.ok ? null : `HTTP ${res.status}`);

/** Boards whose feed only answers a POST: a GET returns 405 and the board would look dead. */
function postCheck(company: CompanyEntry): { url: string; body: string } | null {
  if (company.ats === 'workday') {
    return { url: `${workdayCxs(parseWorkdayToken(company.token))}/jobs`, body: JSON.stringify({ appliedFacets: {}, limit: 1, offset: 0, searchText: '' }) };
  }
  if (company.ats === 'workable') return { url: BASE_URLS.workable(company.token), body: JSON.stringify(WORKABLE_BODY) };
  return null;
}

async function checkOnce(company: CompanyEntry, fetcher: Fetcher): Promise<string | null> {
  let post: ReturnType<typeof postCheck>;
  try {
    post = postCheck(company);
  } catch {
    return 'bad token'; // a config error, not a network one
  }
  try {
    if (post) return bad(await fetcher(post.url, { method: 'POST', headers: JSON_HEADERS, body: post.body }));
    if (company.ats === 'successfactors') {
      const res = await fetcher(successFactorsFeedUrl(company.token), {
        headers: { 'User-Agent': 'jobhopper/0.1', Accept: 'application/rss+xml, application/xml, */*' },
      });
      return bad(res) ?? (/<rss[\s>]|<channel[\s>]|<Job-Listing[\s>]/i.test(await res.text()) ? null : 'no feed');
    }
    const makeUrl = BASE_URLS[company.ats];
    if (!makeUrl) return 'no feed';
    return bad(await fetcher(makeUrl(company.token), { headers: { 'User-Agent': 'jobhopper/0.1', Accept: 'application/json' } }));
  } catch {
    return 'unreachable';
  }
}

/**
 * Why a company board does not answer, or null when it is live and readable: 'HTTP 403', 'unreachable',
 * 'no feed' or 'bad token'. A throttled or failing server (429, 5xx, no answer) is asked once more after
 * `retryMs`, so one bad moment does not skip the board for a whole scan; a 404 is final. GET (not HEAD) is used
 * because ATS JSON endpoints may reject HEAD while serving GET fine.
 */
export async function boardStatus(company: CompanyEntry, fetcher: Fetcher = fetchWithTimeout, retryMs = 500): Promise<string | null> {
  const first = await checkOnce(company, fetcher);
  if (first === null || !(first === 'unreachable' || first === 'HTTP 429' || /^HTTP 5/.test(first))) return first;
  await new Promise((resolve) => setTimeout(resolve, retryMs));
  return checkOnce(company, fetcher);
}

/** Return only the companies whose boards respond OK, and each dead one with its reason. Never throws. */
export async function filterLiveCompanies(
  companies: CompanyEntry[],
  concurrency = 6,
  fetcher: Fetcher = fetchWithTimeout,
  retryMs = 500,
): Promise<{ live: CompanyEntry[]; dead: DeadBoard[] }> {
  const live: CompanyEntry[] = [];
  const dead: DeadBoard[] = [];
  const queue = [...companies];
  const worker = async () => {
    while (queue.length) {
      const c = queue.shift();
      if (!c) return;
      const reason = await boardStatus(c, fetcher, retryMs);
      if (reason === null) live.push(c);
      else dead.push({ ...c, reason });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return { live, dead };
}

import { joinLocationParts, type JobSource, type SourceJob } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';
import { isFresh, isMarketEligible, isRelevantRole } from '../market.js';

interface JoinItem {
  id?: number;
  idParam?: string;
  title?: string;
  createdAt?: string;
  workplaceType?: string | null;
  city?: { cityName?: string | null; countryName?: string | null } | null;
  employmentType?: { name?: string | null } | null;
}

interface JoinPageData {
  jobs?: { items?: JoinItem[]; pagination?: { page?: number; pageCount?: number } };
  job?: { description?: string | null; createdAt?: string | null } | null;
}

const WORKPLACE: Record<string, string> = { REMOTE: 'Remote', HYBRID: 'Hybrid', ONSITE: 'On-site' };

/**
 * The `pageData` JSON that JOIN's careers and posting pages embed for their client. Null when the page carries none
 * (a bot-check shell or an unknown company), so a dead board is never mistaken for an empty one.
 */
export function joinIsland(html: string): JoinPageData | null {
  const raw = /<script[^>]*id="island-page-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!raw) return null;
  try {
    return ((JSON.parse(raw) as { pageData?: JoinPageData }).pageData ?? null) as JoinPageData | null;
  } catch {
    return null;
  }
}

/** Map a careers page's listing to postings. Pure: no I/O. The listing has no text; fetchCompany fills it in. */
export function joinJobsFromIsland(company: { name: string; token: string }, data: JoinPageData): SourceJob[] {
  const jobs: SourceJob[] = [];
  for (const item of data.jobs?.items ?? []) {
    if (!item.title || item.id == null) continue;
    jobs.push({
      externalId: String(item.id),
      source: 'join',
      company: company.name,
      title: item.title,
      location: joinLocationParts([[item.city?.cityName, item.city?.countryName]]),
      workplaceType: WORKPLACE[item.workplaceType ?? ''] ?? null,
      employmentType: item.employmentType?.name ?? null,
      // The numeric id is what stays put: the slug part of idParam changes when a posting is edited, and the old one redirects.
      url: item.idParam ? `https://join.com/companies/${encodeURIComponent(company.token)}/${item.idParam}` : null,
      description: '',
      postedAt: item.createdAt ?? null,
    });
  }
  return jobs;
}

export function joinDescription(job: JoinPageData['job']): string {
  return stripHtml(job?.description ?? '');
}

const MAX_PAGES = 20; // five postings a page
const MAX_ENRICH = 30;
const ENRICH_BUDGET_MS = 180_000;
/** The platform rate-limits all clients together (measured at ~1.5 requests a second). */
const PAUSE_MS = 400;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const HEADERS = { Accept: 'text/html', 'User-Agent': 'jobhopper/0.1' };

async function page(url: string, label: string): Promise<JoinPageData> {
  const res = await fetchWithTimeout(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
  const data = joinIsland(await res.text());
  if (!data) throw new Error(`${label}: no job data in the page`);
  return data;
}

/**
 * JOIN (join.com) has no public JSON feed any more: a company's careers page embeds its postings, five to a page,
 * and each posting page embeds the description and the posting date. The listing often omits the date, so postings that
 * pass the location and role checks (and are not known to be stale) are opened, a few at a time.
 * Verified live 2026-12-13.
 */
export const join: JobSource = {
  name: 'join',
  async fetchCompany(company) {
    const base = `https://join.com/companies/${encodeURIComponent(company.token)}`;
    const jobs: SourceJob[] = [];
    let capped = false;
    for (let n = 1; n <= MAX_PAGES; n++) {
      if (n > 1) await sleep(PAUSE_MS);
      const data = await page(`${base}?page=${n}`, `join(${company.name})`);
      jobs.push(...joinJobsFromIsland(company, data));
      const last = data.jobs?.pagination?.pageCount ?? 1;
      if (n >= last || !data.jobs?.items?.length) break;
      if (n === MAX_PAGES) capped = true;
    }
    let enriched = 0;
    const started = Date.now();
    for (const job of jobs) {
      // The listing often has no posting date (the posting page always does), so an undated row is opened and dated there.
      if (!isMarketEligible(job.location, job.workplaceType) || !isRelevantRole(job.title) || (job.postedAt && !isFresh(job.postedAt))) continue;
      if (enriched >= MAX_ENRICH || Date.now() - started > ENRICH_BUDGET_MS) {
        capped = true;
        break;
      }
      await sleep(PAUSE_MS);
      try {
        const detail = (await page(job.url ?? '', `join(${company.name})`)).job;
        job.description = joinDescription(detail);
        job.postedAt = detail?.createdAt ?? job.postedAt;
      } catch {
        // A missing description must not fail the scan.
      }
      enriched++;
    }
    return { jobs, capped };
  },
};

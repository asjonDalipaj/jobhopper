import type { JobSource, SourceJob } from './types.js';
import { decodeEntities, stripHtml, fetchWithTimeout } from './html.js';
import { isMarketEligible, isRelevantRole } from '../market.js';

/** The country a country-coded Factorial host names (`x.factorial.es`); the generic `.com` hosts name none. */
export function factorialCountry(host: string): string | null {
  const tld = /\.factorial(?:hr)?\.([a-z]{2,3})$/i.exec(host)?.[1]?.toLowerCase();
  return ({ es: 'Spain', it: 'Italy', de: 'Germany', nl: 'Netherlands', fr: 'France', pt: 'Portugal' } as Record<string, string>)[tld ?? ''] ?? null;
}

const attr = (tag: string, name: string): string | null => new RegExp(`${name}='([^']{0,400})'`).exec(tag)?.[1] ?? null;
const titleCase = (s: string) => s.replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase());

/**
 * Map a careers page's cards to postings. Pure: no I/O. The listing has a city (no country), a remote flag and a contract
 * type, and no posting date and no description; fetchCompany fills the description in.
 */
export function factorialJobsFromHtml(company: { name: string; token: string }, html: string): SourceJob[] {
  const country = factorialCountry(company.token);
  const jobs = new Map<string, SourceJob>();
  const marker = "<li class='job-offer-item";
  for (let at = html.indexOf(marker); at !== -1; ) {
    const next = html.indexOf(marker, at + marker.length);
    const card = html.slice(at, next === -1 ? html.length : next);
    at = next;
    const tag = card.slice(0, card.indexOf('>') + 1);
    const url = attr(tag, 'data-job-postings-url');
    const id = /-(\d+)$/.exec(url ?? '')?.[1];
    const title = decodeEntities(/<div[^>]*>([^<]*\S[^<]*)<\/div>/.exec(card)?.[1] ?? '').trim();
    if (!url || !id || !title || jobs.has(id)) continue;
    const remote = attr(tag, 'data-is-remote') === 'true';
    const city = decodeEntities(attr(tag, 'data-location-key')?.replace(/^city:/, '') ?? '').trim();
    // A remote role is placed by the company's host; an on-site one by its city alone (the host cannot say where the office is).
    const location = remote && country ? country : city ? titleCase(city) : country ?? '';
    jobs.set(id, {
      externalId: id,
      source: 'factorial',
      company: company.name,
      title,
      location,
      workplaceType: remote ? 'Remote' : null,
      employmentType: attr(tag, 'data-contract-type'),
      url,
      description: '',
      postedAt: null,
    });
  }
  return [...jobs.values()];
}

const MAX_ENRICH = 40;
const PAUSE_MS = 300;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const HEADERS = { Accept: 'text/html', 'User-Agent': 'jobhopper/0.1' };

/** The posting text: from the heading down to the cookie banner that closes every Factorial page. */
function descriptionOf(html: string): string {
  const start = html.indexOf('<h1');
  const body = start === -1 ? html : html.slice(start);
  const end = body.indexOf('<section');
  return stripHtml(end === -1 ? body : body.slice(0, end));
}

/**
 * Factorial (factorialhr) careers pages are server-rendered HTML: one page lists every open role of a company, and each
 * posting has its own page. Neither carries a posting date, so the source is undated (see UNDATED_SOURCES) and the
 * location is a city without a country; the market gate reads cities it knows. Verified live 2026-12-17.
 * The token is the board's host, e.g. `excelia.factorial.es`.
 */
export const factorial: JobSource = {
  name: 'factorial',
  async fetchCompany(company) {
    if (!/^[a-z0-9-]+\.factorial(?:hr)?\.[a-z]{2,3}$/i.test(company.token)) throw new Error(`factorial(${company.name}): token must be the board host`);
    const res = await fetchWithTimeout(`https://${company.token}/`, { headers: HEADERS });
    if (!res.ok) throw new Error(`factorial(${company.name}): HTTP ${res.status}`);
    const html = await res.text();
    if (!html.includes("data-controller='job-filters'")) throw new Error(`factorial(${company.name}): no job list in the page`);
    const jobs = factorialJobsFromHtml(company, html);
    let capped = false;
    let opened = 0;
    for (const job of jobs) {
      if (!isMarketEligible(job.location, job.workplaceType) || !isRelevantRole(job.title)) continue;
      if (opened >= MAX_ENRICH) {
        capped = true;
        break;
      }
      await sleep(PAUSE_MS);
      opened++;
      try {
        const detail = await fetchWithTimeout(job.url!, { headers: HEADERS });
        if (detail.ok) job.description = descriptionOf(await detail.text());
        else capped = true;
      } catch {
        capped = true;
      }
    }
    return { jobs, capped };
  },
};

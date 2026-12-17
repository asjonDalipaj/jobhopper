import type { JobSource, SourceJob } from './types.js';
import { decodeEntities, stripHtml, fetchWithTimeout } from './html.js';
import { isMarketEligible, isRelevantRole } from '../market.js';

/** The country a country-coded Factorial host names (`x.factorial.es`); the generic `.com` hosts name none. */
export function factorialCountry(host: string): string | null {
  const tld = /\.factorial(?:hr)?\.([a-z]{2,3})$/i.exec(host)?.[1]?.toLowerCase();
  return ({ es: 'Spain', it: 'Italy', de: 'Germany', nl: 'Netherlands', fr: 'France', pt: 'Portugal' } as Record<string, string>)[tld ?? ''] ?? null;
}

const attr = (tag: string, name: string): string | null => new RegExp(`\\s${name}='([^']*)'`).exec(tag)?.[1] ?? null;
const titleCase = (s: string) => s.replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase());
/** One card is a few hundred bytes; a longer one is hostile or broken, and the title scan below must stay linear on it. */
const MAX_CARD = 4_000;
const MAX_PAGE = 2_000_000;

/** The posting path of a card's url when it stays on the board's own https host, else null. */
function postingPath(url: string | null, host: string): URL | null {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' && u.hostname === host.toLowerCase() ? u : null;
  } catch {
    return null;
  }
}

/** The text of the first `<div>` that holds plain words, found with indexOf so hostile markup cannot make it quadratic. */
function firstDivText(card: string): string {
  for (let at = card.indexOf('<div'); at !== -1; at = card.indexOf('<div', at + 4)) {
    const open = card.indexOf('>', at);
    const close = open === -1 ? -1 : card.indexOf('<', open + 1);
    if (close === -1) return '';
    const text = card.slice(open + 1, close).trim();
    if (text && card.startsWith('</div>', close)) return text;
  }
  return '';
}

/**
 * Map a careers page's cards to postings. Pure: no I/O. The listing has a city (no country), a remote flag and a contract
 * type, and no posting date and no description; fetchCompany fills the description in.
 */
export function factorialJobsFromHtml(company: { name: string; token: string }, html: string): SourceJob[] {
  const country = factorialCountry(company.token);
  const jobs = new Map<string, SourceJob>();
  const marker = "<li class='job-offer-item";
  html = html.slice(0, MAX_PAGE);
  for (let at = html.indexOf(marker); at !== -1; ) {
    const next = html.indexOf(marker, at + marker.length);
    const card = html.slice(at, Math.min(next === -1 ? html.length : next, at + MAX_CARD));
    at = next;
    const tag = card.slice(0, card.indexOf('>') + 1);
    // The posting page is fetched later: only the board's own https host is followed, whatever the page says.
    const posting = postingPath(attr(tag, 'data-job-postings-url'), company.token);
    const id = /-(\d+)\/?$/.exec(posting?.pathname ?? '')?.[1];
    const title = decodeEntities(firstDivText(card));
    if (!posting || !id || !title || jobs.has(id)) continue;
    const remote = attr(tag, 'data-is-remote') === 'true';
    const key = attr(tag, 'data-location-key') ?? '';
    const city = key.startsWith('city:') ? decodeEntities(key.slice(5)).trim() : '';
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
      url: `https://${posting.hostname}${posting.pathname}`,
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

/** The posting text: from the heading down to the cookie banner that closes every Factorial page, without scripts or styles. */
function descriptionOf(html: string): string {
  const clean = html.replace(/<(script|style)\b[\s\S]{0,200000}?<\/\1>/gi, '');
  return stripHtml(clean.slice(Math.max(clean.indexOf('<h1'), 0)).split('<section')[0]);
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
    // Cards present but none parsed: the markup moved. An error keeps the stored rows alive; an empty board would delist them all.
    if (!jobs.length && html.includes('job-offer-item')) throw new Error(`factorial(${company.name}): job cards found but none readable (markup changed?)`);
    const todo = jobs.filter((j) => isMarketEligible(j.location, j.workplaceType, j.title) && isRelevantRole(j.title));
    let capped = todo.length > MAX_ENRICH;
    for (const job of todo.slice(0, MAX_ENRICH)) {
      await sleep(PAUSE_MS);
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

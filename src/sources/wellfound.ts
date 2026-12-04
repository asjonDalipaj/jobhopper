import type { JobSource, SourceJob } from './types.js';
import { guessWorkplace } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';
import { formatMoney, withSalaryLine } from './salary.js';


/**
 * Wellfound (ex-AngelList) job board.
 *
 * The listing is server-rendered and `robots.txt` allows `/jobs` and
 * `/jobs/<id>-<slug>`; it forbids the filter parameters (`?role=`, `?location=`,
 * `?jobId=`, `?jobSlug=`), so this adapter never uses them.
 *
 * Measured 2026-12-02 (docs/COVERAGE.md): `?page=N` is ignored — the first page
 * is the same 49 postings every time — so this is a *latest-49* source, not a
 * catalogue. Cards carry no location, so the detail page is where the geography
 * comes from; it embeds JSON-LD with `jobLocation`, which is also where the
 * posting date and the description live.
 */
const LISTING = 'https://wellfound.com/jobs';
/**
 * A cheap pre-filter, not the role gate: it only exists to skip obvious
 * non-engineering cards before a detail request. Using isRelevantRole here
 * silently dropped `react-developer`, `swe` and `solutions-architect` before
 * their details were ever fetched (measured). Ingest applies the real gate.
 */
const ROLE_HINT = /\b(engineer|engineering|developer|programmer|architect|swe|sre|sdet|devops|scientist|analyst|backend|frontend|full-?stack|software|ml|ai|data)\b/i;
/** Detail requests are the cost; the listing only has ~49 cards. */
const MAX_DETAILS = 25;
const DETAIL_PAUSE_MS = 900;

/** Job detail paths from a listing page, in the order they appear, deduped. */
export function wellfoundLinks(html: string): string[] {
  const seen = new Set<string>();
  for (const match of html.matchAll(/href="(\/jobs\/\d+-[a-z0-9-]+)"/g)) seen.add(match[1]);
  return [...seen];
}

/** "/jobs/5157073-senior-qa-engineer-ai-automation" -> "Senior qa engineer ai automation" */
export function wellfoundSlugTitle(link: string): string {
  return link.replace(/^\/jobs\/\d+-/, '').replace(/-/g, ' ');
}

interface JsonLd {
  title?: string;
  identifier?: { value?: string };
  employmentType?: string;
  hiringOrganization?: { name?: string };
  description?: string;
  datePosted?: string;
  jobLocationType?: string;
  jobLocation?: Array<{ address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }>;
  applicantLocationRequirements?: { name?: string } | string;
  baseSalary?: WellfoundBaseSalary | WellfoundBaseSalary[];
}

interface WellfoundBaseSalary {
  currency?: string;
  value?: number | { minValue?: number; maxValue?: number; value?: number; unitText?: string };
}

/** The first JSON-LD block that describes a JobPosting. */
export function wellfoundJsonLd(html: string): JsonLd | null {
  for (const match of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const parsed = JSON.parse(match[1]) as JsonLd & { '@type'?: string };
      if (parsed?.['@type'] === 'JobPosting' || parsed?.title) return parsed;
    } catch {
      // A malformed block is not the posting's only block.
    }
  }
  return null;
}

export function wellfoundLocation(ld: JsonLd): string {
  const address = ld.jobLocation?.[0]?.address;
  const parts = [address?.addressLocality, address?.addressRegion, address?.addressCountry].filter(Boolean);
  if (parts.length) return parts.join(', ');
  const requirement = typeof ld.applicantLocationRequirements === 'string'
    ? ld.applicantLocationRequirements
    : ld.applicantLocationRequirements?.name;
  return requirement ?? (ld.jobLocationType === 'TELECOMMUTE' ? 'Remote' : '');
}

export function wellfoundJob(html: string, link: string): SourceJob | null {
  const ld = wellfoundJsonLd(html);
  if (!ld?.title) return null;
  const id = ld.identifier?.value ?? /\/jobs\/(\d+)/.exec(link)?.[1] ?? link;
  const location = wellfoundLocation(ld);
  const datePosted = ld.datePosted && Number.isFinite(Date.parse(ld.datePosted)) ? ld.datePosted : null;
  const raw = ld.baseSalary;
  const bs = Array.isArray(raw) ? raw[0] : raw;
  const v = bs?.value;
  const low = typeof v === 'number' ? v : v?.minValue ?? v?.value;
  return {
    externalId: `wf-${id}`,
    source: 'wellfound',
    company: ld.hiringOrganization?.name ?? 'Unknown',
    title: ld.title,
    location,
    workplaceType: ld.jobLocationType === 'TELECOMMUTE' ? 'Remote' : guessWorkplace(location),
    employmentType: ld.employmentType ?? null,
    url: `https://wellfound.com${link}`,
    description: withSalaryLine(
      stripHtml(ld.description ?? ''),
      formatMoney(low, typeof v === 'number' ? undefined : v?.maxValue, bs?.currency, typeof v === 'number' ? undefined : v?.unitText),
    ),
    postedAt: datePosted,
  };
}

export const wellfound: JobSource = {
  name: 'wellfound',
  aggregator: true,
  async fetchAll() {
    const res = await fetchWithTimeout(LISTING, { headers: { 'User-Agent': 'jobhopper/0.1' } });
    if (!res.ok) throw new Error(`wellfound: HTTP ${res.status}`);
    // Only the cards whose slug already reads like our kind of role earn a detail
    // request; the listing is 49 cards and the rest would be wasted fetches.
    const links = wellfoundLinks(await res.text())
      .filter((link) => ROLE_HINT.test(wellfoundSlugTitle(link)))
      .slice(0, MAX_DETAILS);

    const jobs: SourceJob[] = [];
    for (const link of links) {
      try {
        const detail = await fetchWithTimeout(`https://wellfound.com${link}`, {
          headers: { 'User-Agent': 'jobhopper/0.1' },
        }, 10_000);
        if (!detail.ok) continue;
        const job = wellfoundJob(await detail.text(), link);
        if (job) jobs.push(job);
      } catch {
        // One dead card must not take the run down.
      }
      await new Promise((resolve) => setTimeout(resolve, DETAIL_PAUSE_MS));
    }
    return jobs;
  },
};

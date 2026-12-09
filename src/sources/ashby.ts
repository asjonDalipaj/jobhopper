import type { JobSource, SourceJob } from './types.js';
import { guessWorkplace, guessEmployment } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';
import { formatMoney, withSalaryLine } from './salary.js';

interface AshbyLocation {
  location?: string;
  address?: unknown;
}

interface AshbyComponent {
  compensationType?: string;
  interval?: string;
  currencyCode?: string | null;
  minValue?: number | null;
  maxValue?: number | null;
}

interface AshbyPosting {
  id?: string;
  title?: string;
  location?: string;
  secondaryLocations?: AshbyLocation[];
  jobUrl?: string;
  employmentType?: string;
  workplaceType?: string;
  publishedAt?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  /** Only present when the request sets `includeCompensation=true`. */
  compensation?: { compensationTiers?: { components?: AshbyComponent[] }[] };
}

/**
 * Flatten an Ashby posting's locations into one string. Secondary locations
 * are objects ({ location, address }), so we must read `.location` rather
 * than stringify the object (which produced "[object Object]").
 */
export function ashbyLocations(j: AshbyPosting): string {
  return [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter(Boolean).join('; ');
}

const INTERVALS: Record<string, string> = { '1 YEAR': 'year', '1 MONTH': 'month', '1 WEEK': 'week', '1 DAY': 'day', '1 HOUR': 'hour' };

/**
 * Salary across all pay tiers (tiers are usually location bands): lowest min to
 * highest max. Null unless every band shares one currency and interval, so a
 * line never mixes currencies or drops its period.
 */
function ashbySalary(j: AshbyPosting): string | null {
  const pays = (j.compensation?.compensationTiers ?? [])
    .flatMap((t) => t.components ?? [])
    .filter((c) => c.compensationType === 'Salary');
  const first = pays[0];
  const period = INTERVALS[first?.interval ?? ''];
  if (!first?.currencyCode || !period) return null;
  if (pays.some((c) => c.currencyCode !== first.currencyCode || c.interval !== first.interval)) return null;
  const mins = pays.map((c) => c.minValue).filter((n): n is number => !!n);
  const maxs = pays.map((c) => c.maxValue).filter((n): n is number => !!n);
  return formatMoney(mins.length ? Math.min(...mins) : null, maxs.length ? Math.max(...maxs) : null, first.currencyCode, period);
}

const WORKPLACE: Record<string, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };

/** Pure mapper (unit-test seam). */
export function mapAshbyJob(companyName: string, token: string, j: AshbyPosting): SourceJob {
  const title = j.title ?? 'Untitled';
  const text = j.descriptionPlain?.trim() || stripHtml(j.descriptionHtml ?? '');
  return {
    externalId: String(j.id ?? `${token}-${title}`),
    source: 'ashby',
    company: companyName,
    title,
    location: ashbyLocations(j),
    workplaceType: WORKPLACE[j.workplaceType?.toLowerCase() ?? ''] ?? guessWorkplace(ashbyLocations(j)),
    employmentType: j.employmentType || guessEmployment(text.slice(0, 300)),
    url: j.jobUrl ?? undefined,
    description: withSalaryLine(text, ashbySalary(j)),
    postedAt: j.publishedAt ?? null,
  };
}

/**
 * Fetch an employer's postings from Ashby's public job board API:
 *   https://api.ashbyhq.com/posting-api/job-board/{token}?includeCompensation=true
 */
export const ashby: JobSource = {
  name: 'ashby',
  async fetchCompany(company) {
    const url = `https://api.ashbyhq.com/posting-api/job-board/${company.token}?includeCompensation=true`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' } });
    if (!res.ok) {
      throw new Error(`ashby(${company.name}): HTTP ${res.status}`);
    }
    const data = (await res.json()) as { jobs?: AshbyPosting[] };
    return (data.jobs ?? []).map((j) => mapAshbyJob(company.name, company.token, j));
  },
};

import type { CompanyEntry } from './companies.js';
import { joinLocationParts, type JobSource, type SourceJob } from './types.js';
import { fetchWithTimeout, stripHtml } from './html.js';

export interface WorkableLocation {
  country?: string;
  countryCode?: string;
  city?: string;
  region?: string;
}

interface WorkableJob {
  shortcode?: string;
  title?: string;
  remote?: boolean;
  locations?: WorkableLocation[];
  published?: string;
  workplace?: string;
  department?: string[];
}

/**
 * Render Workable locations as "City, Country" parts joined by "; ".
 * Keeps the country name so the market filter can match it.
 */
export function workableLocation(locations: WorkableLocation[] | undefined): string {
  return joinLocationParts((locations ?? []).map((l) => [l.city, l.country]));
}

/** Map a Workable v3 `/jobs` response body to normalized postings. Pure: no I/O. */
export function workableJobsFromResponse(
  company: Pick<CompanyEntry, 'name' | 'token'>,
  body: { results?: WorkableJob[] },
): SourceJob[] {
  return (body.results ?? []).map((j) => ({
    externalId: j.shortcode ?? `${company.token}-${j.title ?? 'untitled'}`,
    source: 'workable',
    company: company.name,
    title: j.title ?? 'Untitled',
    location: workableLocation(j.locations),
    workplaceType: j.workplace ?? (j.remote ? 'Remote' : null),
    employmentType: null,
    url: j.shortcode ? `https://apply.workable.com/${encodeURIComponent(company.token)}/j/${encodeURIComponent(j.shortcode)}/` : null,
    description: '',
    postedAt: j.published ?? null,
  }));
}

/** The legacy account feed carries the descriptions the v3 list omits. */
interface WorkableDetailJob {
  shortcode?: string;
  description?: string;
}

export function workableDescriptions(body: { jobs?: WorkableDetailJob[] }): Map<string, string> {
  return new Map(
    (body.jobs ?? [])
      .filter((job): job is WorkableDetailJob & { shortcode: string; description: string } => Boolean(job.shortcode && job.description))
      .map((job) => [job.shortcode, stripHtml(job.description)]),
  );
}

/**
 * Fetch an employer's postings from Workable's public v3 endpoint:
 *   POST https://apply.workable.com/api/v3/accounts/{account}/jobs
 * Verified live: returns structured country/city per posting.
 */
/** The list request body; the board check in verify.ts sends the same one. */
export const WORKABLE_BODY = { query: '', location: [], department: [], worktype: [], remote: [] };

export const workable: JobSource = {
  name: 'workable',
  async fetchCompany(company) {
    const url = `https://apply.workable.com/api/v3/accounts/${encodeURIComponent(company.token)}/jobs`;
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'jobhopper/0.1' },
      body: JSON.stringify(WORKABLE_BODY),
    });
    if (!res.ok) {
      throw new Error(`workable(${company.name}): HTTP ${res.status}`);
    }
    const jobs = workableJobsFromResponse(company, (await res.json()) as { results?: WorkableJob[] });
    try {
      const detailRes = await fetchWithTimeout(
        `https://www.workable.com/api/accounts/${encodeURIComponent(company.token)}?details=true`,
        { headers: { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' } },
      );
      if (detailRes.ok) {
        const descriptions = workableDescriptions((await detailRes.json()) as { jobs?: WorkableDetailJob[] });
        for (const job of jobs) {
          const description = descriptions.get(job.externalId);
          if (description) job.description = description;
        }
      } else {
        console.warn(`workable(${company.name}): details HTTP ${detailRes.status}; keeping list descriptions`);
      }
    } catch (err) {
      // The list is still usable; the details feed is an enrichment.
      console.warn(`workable(${company.name}): details failed; keeping list descriptions`, err);
    }
    return jobs;
  },
};

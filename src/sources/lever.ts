import type { JobSource, SourceJob } from './types.js';
import { guessWorkplace } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';

interface LeverPosting {
  id?: string;
  text?: string;
  hostedUrl?: string;
  location?: string;
  workplaceType?: string;
  createdAt?: number | string;
  descriptionPlain?: string;
  description?: string;
  descriptionBodyPlain?: string;
  descriptionBody?: string;
  additionalPlain?: string;
  additional?: string;
  categories?: {
    commitment?: string;
    location?: string;
    team?: string;
    allLocations?: string | string[];
  };
}

/** Lever splits copy across intro, body and additional sections; keep all of it. */
export function leverDescription(j: LeverPosting): string {
  const sections = [
    j.descriptionPlain ?? stripHtml(j.description ?? ''),
    j.descriptionBodyPlain ?? stripHtml(j.descriptionBody ?? ''),
    j.additionalPlain ?? stripHtml(j.additional ?? ''),
  ];
  return [...new Set(sections.map((section) => section.trim()).filter(Boolean))].join('\n\n');
}

/**
 * Fetch an employer's postings from Lever's public API:
 *   https://api.lever.co/v0/postings/{token}?mode=json&limit=100
 */
export const lever: JobSource = {
  name: 'lever',
  async fetchCompany(company) {
    const url = `https://api.lever.co/v0/postings/${company.token}?mode=json`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' } });
    if (!res.ok) {
      throw new Error(`lever(${company.name}): HTTP ${res.status}`);
    }
    const jobs = (await res.json()) as LeverPosting[];
    return jobs.map((j) => {
      const title = j.text ?? 'Untitled';
      const allLocations = j.categories?.allLocations;
      const location =
        j.location ??
        j.categories?.location ??
        (Array.isArray(allLocations) ? allLocations.join('; ') : allLocations) ??
        '';
      const desc = leverDescription(j);
      return {
        externalId: String(j.id ?? `${company.token}-${title}`),
        source: 'lever',
        company: company.name,
        title,
        location,
        workplaceType: j.workplaceType ?? guessWorkplace(location),
        employmentType: j.categories?.commitment ?? null,
        url: j.hostedUrl ?? undefined,
        description: desc,
        postedAt: typeof j.createdAt === 'number' ? new Date(j.createdAt).toISOString() : null,
      } satisfies SourceJob;
    });
  },
};
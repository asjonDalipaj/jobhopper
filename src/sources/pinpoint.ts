import type { CompanyEntry } from './companies.js';
import { joinLocationParts, guessEmployment, type JobSource, type SourceJob } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';
import { formatMoney, withSalaryLine } from './salary.js';

export interface PinpointPosting {
  id?: string | number;
  title?: string;
  url?: string;
  description?: string;
  key_responsibilities?: string;
  skills_knowledge_expertise?: string;
  benefits?: string;
  employment_type_text?: string;
  workplace_type?: string;
  compensation_visible?: boolean;
  compensation_minimum?: number | null;
  compensation_maximum?: number | null;
  compensation_currency?: string | null;
  compensation_frequency?: string | null;
  location?: { city?: string | null; province?: string | null; name?: string | null } | null;
}

const WORKPLACE: Record<string, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site', on_site: 'On-site' };

/** Map a Pinpoint postings.json body. Pure. The feed has no posting date, so `pinpoint` is an undated source. */
export function pinpointJobsFromBody(company: Pick<CompanyEntry, 'name' | 'token'>, body: { data?: PinpointPosting[] }): SourceJob[] {
  return (body.data ?? [])
    .filter((p) => p.id && p.title)
    .map((p) => {
      const text = [p.description, p.key_responsibilities, p.skills_knowledge_expertise, p.benefits].map((s) => stripHtml(s ?? '')).filter(Boolean).join('\n\n');
      const pay = p.compensation_visible ? formatMoney(p.compensation_minimum, p.compensation_maximum, p.compensation_currency, p.compensation_frequency) : null;
      return {
        externalId: String(p.id),
        source: 'pinpoint',
        company: company.name,
        title: p.title as string,
        location: joinLocationParts([[p.location?.city, p.location?.province]]),
        workplaceType: WORKPLACE[(p.workplace_type ?? '').toLowerCase()] ?? null,
        employmentType: guessEmployment(p.employment_type_text),
        url: p.url ?? null,
        description: withSalaryLine(text, pay),
        postedAt: null,
      };
    });
}

/** Pinpoint's public feed: https://{company}.pinpointhq.com/postings.json, descriptions included. */
export const pinpoint: JobSource = {
  name: 'pinpoint',
  async fetchCompany(company) {
    const res = await fetchWithTimeout(`https://${encodeURIComponent(company.token)}.pinpointhq.com/postings.json`, { headers: { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' } });
    if (!res.ok) throw new Error(`pinpoint(${company.name}): HTTP ${res.status}`);
    return pinpointJobsFromBody(company, (await res.json()) as { data?: PinpointPosting[] });
  },
};

import type { CompanyEntry } from './companies.js';
import { guessWorkplace, type JobSource, type SourceJob } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Text of the first <tag> inside an XML fragment: CDATA kept as is, entities decoded otherwise. */
function tagText(xml: string, tag: string): string {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  if (!match) return '';
  const body = match[1]!.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(body);
  return cdata ? cdata[1]! : body.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name]!);
}

function tagTexts(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => tagText(m[0], tag)).filter(Boolean);
}

const SCHEDULE: Record<string, string> = { 'full-time': 'Full-time', 'part-time': 'Part-time' };

/** Map a Personio public XML feed to normalized postings. Pure: no I/O. */
export function personioJobsFromXml(company: Pick<CompanyEntry, 'name' | 'token'>, xml: string): SourceJob[] {
  const jobs: SourceJob[] = [];
  for (const [, position] of xml.matchAll(/<position>([\s\S]*?)<\/position>/g)) {
    const id = tagText(position!, 'id');
    const title = tagText(position!, 'name').trim();
    if (!id || !title) continue;
    const extra = /<additionalOffices>([\s\S]*?)<\/additionalOffices>/.exec(position!)?.[1] ?? '';
    const offices = [tagText(position!.replace(extra, ''), 'office'), ...tagTexts(extra, 'office')].filter(Boolean);
    const location = [...new Set(offices)].join('; ');
    const type = tagText(position!, 'employmentType').toLowerCase();
    jobs.push({
      externalId: id,
      source: 'personio',
      company: company.name,
      title,
      location,
      workplaceType: guessWorkplace(location),
      employmentType: type === 'intern' ? 'Intern' : (SCHEDULE[tagText(position!, 'schedule').toLowerCase()] ?? null),
      url: `https://${company.token}.jobs.personio.de/job/${id}?language=en`,
      description: stripHtml(tagText(position!, 'jobDescriptionCombined')),
      postedAt: tagText(position!, 'createdAt') || null,
    });
  }
  return jobs;
}

/**
 * Fetch an employer's postings from Personio's public XML feed:
 *   https://{company}.jobs.personio.de/xml?language=en
 * Verified live: one <position> per posting with offices, description, schedule and createdAt.
 */
export const personio: JobSource = {
  name: 'personio',
  async fetchCompany(company) {
    const url = `https://${encodeURIComponent(company.token)}.jobs.personio.de/xml?language=en`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/xml', 'User-Agent': 'jobhopper/0.1' } });
    if (!res.ok) throw new Error(`personio(${company.name}): HTTP ${res.status}`);
    return personioJobsFromXml(company, await res.text());
  },
};

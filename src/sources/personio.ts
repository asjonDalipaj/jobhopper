import type { CompanyEntry } from './companies.js';
import { guessWorkplace, type JobSource, type SourceJob } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(x?)([0-9a-f]+)|([a-z]+));/gi, (whole, hex: string, code: string, name: string) =>
    name ? (NAMED[name.toLowerCase()] ?? whole) : String.fromCodePoint(parseInt(code, hex ? 16 : 10)),
  );
}

/** Text of an element's body: CDATA sections are kept as written, everything else has its entities decoded. */
function unwrap(body: string): string {
  return body
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) => (part.startsWith('<![CDATA[') ? part.slice(9, -3) : decodeEntities(part)))
    .join('')
    .trim();
}

/** Every <tag>…</tag> body in a fragment, unwrapped. */
function texts(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => unwrap(m[1]!));
}

const first = (xml: string, tag: string): string => texts(xml, tag)[0] ?? '';

function employment(type: string, schedule: string): string | null {
  if (/intern|trainee|working_student|student/.test(type)) return 'Intern';
  if (/freelance|contract/.test(type)) return 'Contract';
  if (/part/.test(schedule)) return 'Part-time';
  return /full/.test(schedule) ? 'Full-time' : null;
}

/** Map a Personio public XML feed to normalized postings. Pure: no I/O. */
export function personioJobsFromXml(company: Pick<CompanyEntry, 'name' | 'token'>, xml: string): SourceJob[] {
  // A literal "</position>" inside a CDATA description must not end the record early: hide CDATA while splitting.
  const cdata: string[] = [];
  const masked = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, (section) => `\u0000${cdata.push(section) - 1}\u0000`);
  const jobs: SourceJob[] = [];
  for (const [, masked1] of masked.matchAll(/<position>([\s\S]*?)<\/position>/g)) {
    const position = masked1!.replace(/\u0000(\d+)\u0000/g, (_, i: string) => cdata[Number(i)]!);
    const id = first(position, 'id');
    const title = first(position, 'name');
    if (!id || !title) continue;
    const location = [...new Set(texts(position, 'office'))].join('; ');
    jobs.push({
      externalId: id,
      source: 'personio',
      company: company.name,
      title,
      location,
      workplaceType: guessWorkplace(`${location} ${title}`),
      employmentType: employment(first(position, 'employmentType').toLowerCase(), first(position, 'schedule').toLowerCase()),
      url: `https://${encodeURIComponent(company.token)}.jobs.personio.de/job/${id}?language=en`,
      description: stripHtml(first(position, 'jobDescriptionCombined')),
      postedAt: first(position, 'createdAt') || null,
    });
  }
  return jobs;
}

/**
 * Fetch an employer's postings from Personio's public XML feed:
 *   https://{company}.jobs.personio.de/xml?language=en
 * (the .com host serves the same feed). A 200 that is not the feed (an error or Cloudflare page) throws:
 * returning [] would make the scan treat every stored posting of the company as delisted.
 */
export const personio: JobSource = {
  name: 'personio',
  async fetchCompany(company) {
    const url = `https://${encodeURIComponent(company.token)}.jobs.personio.de/xml?language=en`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/xml', 'User-Agent': 'jobhopper/0.1' } });
    if (!res.ok) throw new Error(`personio(${company.name}): HTTP ${res.status}`);
    const body = await res.text();
    if (!body.includes('<workzag-jobs')) throw new Error(`personio(${company.name}): not a Personio feed`);
    return personioJobsFromXml(company, body);
  },
};

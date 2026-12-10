import type { CompanyEntry } from './companies.js';
import { joinLocationParts, guessEmployment, type JobSource, type SourceJob } from './types.js';
import { stripHtml, fetchWithTimeout } from './html.js';
import { isRelevantRole } from '../market.js';

export interface BamboohrListRow {
  id?: string | number;
  jobOpeningName?: string;
  employmentStatusLabel?: string;
  /** 0 in the office, 1 remote, 2 hybrid. */
  locationType?: string | null;
  isRemote?: boolean | null;
  location?: { city?: string | null; state?: string | null } | null;
}

export interface BamboohrDetail {
  jobOpening?: {
    jobOpeningShareUrl?: string;
    description?: string;
    datePosted?: string | null;
    location?: { city?: string | null; state?: string | null; addressCountry?: string | null } | null;
  };
}

const WORKPLACE: Record<string, string> = { '1': 'Remote', '2': 'Hybrid' };

/** Join one list row with its detail (null when the detail could not be read: the row stays a text-less stub). Pure. */
export function bamboohrJob(company: Pick<CompanyEntry, 'name' | 'token'>, row: BamboohrListRow, detail: BamboohrDetail | null): SourceJob | null {
  if (!row.id || !row.jobOpeningName) return null;
  const opening = detail?.jobOpening;
  const place = opening?.location ?? row.location;
  const workplaceType = row.isRemote ? 'Remote' : WORKPLACE[row.locationType ?? ''] ?? null;
  // "Warsaw, Poland, Poland" and a lone "-" are how some tenants fill the fields: keep each distinct part once.
  const parts = [place?.city, place?.state, opening?.location?.addressCountry].filter((p): p is string => Boolean(p?.trim()) && p!.trim() !== '-');
  const address = joinLocationParts([parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i)]);
  return {
    externalId: String(row.id),
    source: 'bamboohr',
    company: company.name,
    title: row.jobOpeningName.trim(),
    location: address || (workplaceType === 'Remote' ? 'Remote' : ''),
    workplaceType,
    employmentType: guessEmployment(row.employmentStatusLabel),
    url: opening?.jobOpeningShareUrl ?? `https://${company.token}.bamboohr.com/careers/${row.id}`,
    description: stripHtml(opening?.description ?? ''),
    postedAt: opening?.datePosted ?? null,
  };
}

/** Detail reads are sequential and polite: past this many, or this long, the rest stay unread and the board says so. */
const MAX_DETAILS = 40;
const DETAIL_BUDGET_MS = 120_000;

/**
 * Read the detail of each relevant role and join it to its list row. A posting whose detail cannot be read is
 * left out rather than stored without a date (the freshness gate would drop it for good), and `capped` says the
 * board was not fully seen, so the rows already stored are not aged out.
 */
export async function bamboohrJobs(
  company: Pick<CompanyEntry, 'name' | 'token'>,
  rows: BamboohrListRow[],
  readDetail: (id: string) => Promise<BamboohrDetail | null>,
): Promise<{ jobs: SourceJob[]; capped: boolean }> {
  const jobs: SourceJob[] = [];
  let unread = 0;
  let reads = 0;
  const started = Date.now();
  for (const row of rows) {
    if (!row.id || !row.jobOpeningName || !isRelevantRole(row.jobOpeningName)) continue;
    const detail = reads < MAX_DETAILS && Date.now() - started < DETAIL_BUDGET_MS ? await readDetail(String(row.id)) : null;
    reads++;
    const job = detail ? bamboohrJob(company, row, detail) : null;
    if (job) jobs.push(job);
    else unread++;
  }
  return { jobs, capped: unread > 0 };
}

/**
 * BambooHR's public careers feed: /careers/list for the openings, /careers/{id}/detail for each one's
 * description and posting date (the list has neither).
 */
export const bamboohr: JobSource = {
  name: 'bamboohr',
  async fetchCompany(company) {
    const base = `https://${encodeURIComponent(company.token)}.bamboohr.com/careers`;
    const headers = { Accept: 'application/json', 'User-Agent': 'jobhopper/0.1' };
    const res = await fetchWithTimeout(`${base}/list`, { headers });
    if (!res.ok) throw new Error(`bamboohr(${company.name}): HTTP ${res.status}`);
    const rows = ((await res.json()) as { result?: BamboohrListRow[] }).result ?? [];
    return bamboohrJobs(company, rows, async (id) => {
      try {
        const d = await fetchWithTimeout(`${base}/${encodeURIComponent(id)}/detail`, { headers });
        return d.ok ? ((await d.json()) as { result?: BamboohrDetail }).result ?? null : null;
      } catch {
        return null;
      }
    });
  },
};

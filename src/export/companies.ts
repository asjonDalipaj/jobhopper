/**
 * One record per employer, so a company is classified once instead of guessed again on
 * every posting. Lives in the committed snapshot (the CI database is rebuilt each run).
 */
export const COMPANY_CLASSES = ['product', 'consultancy', 'recruiter', 'public', 'other'] as const;
export type CompanyClass = (typeof COMPANY_CLASSES)[number];

export interface CompanyRecord {
  class: CompanyClass;
  /** 'override' = a human correction, which always wins. */
  source: 'model' | 'override';
  checked: string;
}
export type CompanyRegistry = Record<string, CompanyRecord>;

interface CompanyRow {
  company: string;
  title?: string | null;
  description?: string | null;
  employer_type?: string | null;
  first_seen?: string | null;
}

/** Evidence handed to the classifier. */
export interface CompanySample {
  titles: string[];
  snippet: string;
  /** Share of this company's postings the per-posting extractor tagged as a recruiter's. */
  externalShare: number;
}

export function parseCompanyClass(raw: string): CompanyClass | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value = (JSON.parse(raw.slice(start, end + 1)) as { class?: unknown }).class;
    return typeof value === 'string' && (COMPANY_CLASSES as readonly string[]).includes(value) ? (value as CompanyClass) : null;
  } catch {
    return null;
  }
}

const REFRESH_AFTER_MS = 90 * 86_400_000;

export interface ResolveDeps {
  /** null = could not decide; nothing is stored and the next run asks again. */
  classify(name: string, sample: CompanySample): Promise<CompanyClass | null>;
  /** Hand-maintained corrections: company name -> class. */
  overrides?: Record<string, CompanyClass>;
  now?: Date;
}

export async function resolveCompanies(rows: CompanyRow[], registry: CompanyRegistry, deps: ResolveDeps): Promise<void> {
  const now = (deps.now ?? new Date()).toISOString();
  const byCompany = new Map<string, CompanyRow[]>();
  for (const row of rows) byCompany.set(row.company, [...(byCompany.get(row.company) ?? []), row]);

  let failures = 0;
  for (const [name, postings] of byCompany) {
    const override = deps.overrides && Object.hasOwn(deps.overrides, name) ? deps.overrides[name] : undefined;
    if (override && (COMPANY_CLASSES as readonly string[]).includes(override)) {
      if (registry[name]?.source !== 'override' || registry[name]?.class !== override) registry[name] = { class: override, source: 'override', checked: now };
      continue;
    }
    // A stored model answer stands for 90 days, so one wrong class cannot stick forever;
    // a removed override falls back to asking again.
    const stored = Object.hasOwn(registry, name) ? registry[name] : undefined;
    if (stored?.source === 'model' && Date.parse(deps.now?.toISOString() ?? now) - Date.parse(stored.checked) < REFRESH_AFTER_MS) continue;
    // A dead key or an outage would fail every call; stop instead of spending the whole run on it.
    if (failures >= 5) break;
    const sample: CompanySample = {
      titles: [...new Set(postings.map((p) => p.title ?? '').filter(Boolean))].slice(0, 8),
      snippet: (postings.find((p) => p.description)?.description ?? '').slice(0, 500),
      externalShare: postings.filter((p) => p.employer_type === 'External').length / postings.length,
    };
    const result = await deps.classify(name, sample);
    failures = result ? 0 : failures + 1;
    if (result && name !== '__proto__') registry[name] = { class: result, source: 'model', checked: now };
  }
}

/** Adds the company's class to a snapshot row (null until the company is classified). */
export function attachClass<T extends { company: string }>(row: T, registry: CompanyRegistry) {
  return { ...row, employer_class: Object.hasOwn(registry, row.company) ? registry[row.company]!.class : null };
}

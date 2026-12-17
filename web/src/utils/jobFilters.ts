import type { FilterState, Job } from '../types';

/** What the rules need from the app, passed in so they stay pure and testable. */
export interface FilterDeps {
  isNew: (job: Job) => boolean;
  hasPay: (job: Job) => boolean;
  /** Does any copy of the posting match this country or continent? */
  inCountry: (job: Job, region: string) => boolean;
  /** Local YYYY-MM-DD of a timestamp. */
  day: (iso: string | null | undefined) => string | null;
  applied: (job: Job) => boolean;
}

export interface FilterRule {
  id: string;
  label: string;
  /** True when the posting passes this rule. */
  passes: (job: Job) => boolean;
  /** The filter change that turns this rule off. */
  clear: Partial<FilterState>;
}

/** One rule per active filter (the default view's "no rejected roles" included). Unknown extracted values pass: a row not yet enriched is not evidence of a mismatch. */
export function filterRules(f: FilterState, d: FilterDeps): FilterRule[] {
  const rules: FilterRule[] = [];
  if (f.verdict !== 'all') {
    rules.push({
      id: 'verdict',
      label: f.verdict === 'relevant' ? 'rejected roles' : `only ${f.verdict}`,
      passes: (j) => (f.verdict === 'relevant' ? j.verdict !== 'no' : f.verdict === 'unjudged' ? !j.verdict : j.verdict === f.verdict),
      clear: { verdict: 'all' },
    });
  }
  if (f.remoteOnly) rules.push({ id: 'remote', label: 'not remote', passes: (j) => Boolean(j.workplace_type?.toLowerCase().includes('rem') || (j.location || '').toLowerCase().includes('remote')), clear: { remoteOnly: false } });
  if (f.newOnly) rules.push({ id: 'new', label: 'not new', passes: d.isNew, clear: { newOnly: false } });
  if (f.payOnly) rules.push({ id: 'pay', label: 'no pay stated', passes: d.hasPay, clear: { payOnly: false } });
  if (f.directOnly) rules.push({ id: 'direct', label: 'not a product company', passes: (j) => !(j.employer_class ? ['consultancy', 'recruiter', 'public'].includes(j.employer_class) : j.employer_type === 'External'), clear: { directOnly: false } });
  if (f.maxYears !== '') {
    const limit = Number(f.maxYears);
    rules.push({ id: 'years', label: `asks over ${limit} years`, passes: (j) => !(typeof j.experience_min_years === 'number' && j.experience_min_years > limit), clear: { maxYears: '' } });
  }
  if (f.applied !== 'all') rules.push({ id: 'applied', label: f.applied === 'applied' ? 'not applied' : 'already applied', passes: (j) => (f.applied === 'applied') === d.applied(j), clear: { applied: 'all' } });
  if (f.country) rules.push({ id: 'country', label: `not in ${f.country}`, passes: (j) => d.inCountry(j, f.country), clear: { country: '' } });
  if (f.dateFrom || f.dateTo) {
    rules.push({
      id: 'date',
      label: 'outside the date range, or undated',
      passes: (j) => {
        const day = d.day(j.posted_at);
        return Boolean(day) && !(f.dateFrom && day! < f.dateFrom) && !(f.dateTo && day! > f.dateTo);
      },
      clear: { dateFrom: '', dateTo: '' },
    });
  }
  const query = f.search.trim().toLowerCase();
  if (query) rules.push({ id: 'search', label: `not matching “${f.search.trim().slice(0, 20)}”`, passes: (j) => [j.title, j.company, j.location, j.tags || '', j.description || ''].some((v) => v.toLowerCase().includes(query)), clear: { search: '' } });
  return rules;
}

/** For each rule: how many postings it alone is keeping off the board (they would return if only this filter were cleared). */
export function whatEachFilterHides(jobs: Job[], rules: FilterRule[]): (FilterRule & { alone: number })[] {
  return rules.map((r) => ({ ...r, alone: jobs.filter((j) => !r.passes(j) && rules.every((o) => o === r || o.passes(j))).length }));
}

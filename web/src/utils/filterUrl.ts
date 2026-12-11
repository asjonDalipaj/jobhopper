import type { FilterState } from '../types';

/**
 * Filters in the address bar, so a link or bookmark opens with the same view.
 * Only values that differ from the defaults are written: a default view has a
 * clean URL. The copy kept on the device always names its sort, because the two UIs (v1: newest, new look: best fit) default differently and share it.
 */

const STORAGE_KEY = 'jobhopper.filters';
const VERDICTS: FilterState['verdict'][] = ['all', 'relevant', 'strong', 'fair', 'weak', 'no', 'unjudged'];
const APPLIED: FilterState['applied'][] = ['all', 'applied', 'not'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function filtersToQuery(filters: FilterState, defaults: FilterState): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(defaults) as (keyof FilterState)[]) {
    if (filters[key] === defaults[key]) continue;
    params.set(key, typeof filters[key] === 'boolean' ? '1' : String(filters[key]).slice(0, 200));
  }
  return params.toString();
}

/** Parse a query string; anything unknown or malformed is ignored, never trusted. */
export function filtersFromQuery(query: string, defaults: FilterState): FilterState {
  const params = new URLSearchParams(query);
  const next = { ...defaults };
  const text = (key: 'search' | 'country') => { next[key] = params.get(key)?.slice(0, 200) ?? defaults[key]; };
  text('search');
  text('country');
  const verdict = params.get('verdict') as FilterState['verdict'];
  if (VERDICTS.includes(verdict)) next.verdict = verdict;
  const applied = params.get('applied') as FilterState['applied'];
  if (APPLIED.includes(applied)) next.applied = applied;
  for (const key of ['dateFrom', 'dateTo'] as const) {
    const day = params.get(key) ?? '';
    if (DAY.test(day)) next[key] = day;
  }
  for (const key of ['remoteOnly', 'newOnly', 'directOnly', 'payOnly'] as const) {
    if (params.get(key) === '1') next[key] = true;
  }
  const sort = params.get('sort');
  if (sort === 'newest' || sort === 'score' || sort === 'learned') next.sort = sort;
  const years = params.get('maxYears') ?? '';
  if (/^\d{1,2}$/.test(years)) next.maxYears = years;
  return next;
}

/** True when the URL carries view filters. `ui` only picks the UI and must not count. */
export function hasFilterParams(search: string): boolean {
  const params = new URLSearchParams(search);
  params.delete('ui');
  return params.size > 0;
}

/** Keeps a valid `?ui=` of the current address when the filter query is rewritten. */
export function withUi(query: string, currentSearch: string): string {
  const ui = new URLSearchParams(currentSearch).get('ui');
  if (ui !== 'v1' && ui !== 'next') return query;
  const params = new URLSearchParams(query);
  params.set('ui', ui);
  return params.toString();
}

/** What is kept on the device: the URL query plus the sort, whatever the default is. */
export function savedQuery(filters: FilterState, defaults: FilterState): string {
  const params = new URLSearchParams(filtersToQuery(filters, defaults));
  params.set('sort', filters.sort);
  return params.toString();
}

/** The URL wins; with no filters in it, the last view on this device is restored. */
export function loadFilters(defaults: FilterState): FilterState {
  if (hasFilterParams(window.location.search)) return filtersFromQuery(window.location.search, defaults);
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    // Dates are not restored: "today" saved yesterday would show an empty list.
    return saved ? { ...filtersFromQuery(saved, defaults), dateFrom: defaults.dateFrom, dateTo: defaults.dateTo } : defaults;
  } catch {
    return defaults;
  }
}

export function saveFilters(filters: FilterState, defaults: FilterState): void {
  const query = filtersToQuery(filters, defaults);
  const shown = withUi(query, window.location.search);
  window.history.replaceState(null, '', (shown ? `?${shown}` : window.location.pathname) + window.location.hash);
  try {
    localStorage.setItem(STORAGE_KEY, savedQuery(filters, defaults));
  } catch {
    // Storage full or unavailable (private mode): the URL still carries the view.
  }
}

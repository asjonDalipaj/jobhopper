/** Companies the person never wants to see, kept on this device (localStorage): key = lower-cased name, value = date hidden. */
export type HiddenMap = Record<string, string>;

const STORAGE_KEY = 'jobhopper.hidden-companies';

export const companyKey = (company: string): string => company.trim().replace(/\s+/g, ' ').toLowerCase();

export const isHidden = (hidden: HiddenMap, company: string): boolean => companyKey(company) in hidden;

export function toggleHidden(hidden: HiddenMap, company: string, today: string): HiddenMap {
  const key = companyKey(company);
  if (!key) return hidden;
  const { [key]: was, ...rest } = hidden;
  return was === undefined ? { ...rest, [key]: today } : rest;
}

export function parseHidden(raw: string | null): HiddenMap {
  try {
    const parsed = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string')) as HiddenMap;
  } catch {
    return {};
  }
}

export const loadHidden = (): HiddenMap => parseHidden(localStorage.getItem(STORAGE_KEY));

export function saveHidden(hidden: HiddenMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(hidden));
  } catch {
    // Storage full or unavailable: the choice just will not persist.
  }
}

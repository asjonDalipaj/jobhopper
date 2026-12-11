/** Which UI to show: the new look, or v1 (the classic board). The URL wins and is remembered. */
export type Ui = 'v1' | 'next';

export const UI_KEY = 'jh-ui';
const isUi = (value: string | null): value is Ui => value === 'v1' || value === 'next';

export function resolveUi(search: string, saved: string | null): { ui: Ui; save: boolean } {
  const fromUrl = new URLSearchParams(search).get('ui');
  if (isUi(fromUrl)) return { ui: fromUrl, save: true };
  return { ui: isUi(saved) ? saved : 'next', save: false };
}

/**
 * Link to the other UI that keeps the filters in the URL. The two UIs default to different sorts, so when the URL
 * carries filters but no sort, `ownSort` (the sort of the UI being left) is written in and the order does not flip.
 */
export function uiHref(ui: Ui, search: string, ownSort?: string): string {
  const params = new URLSearchParams(search);
  const hadFilters = [...params.keys()].some((key) => key !== 'ui');
  params.set('ui', ui);
  if (ownSort && hadFilters && !params.has('sort')) params.set('sort', ownSort);
  return `?${params.toString()}`;
}

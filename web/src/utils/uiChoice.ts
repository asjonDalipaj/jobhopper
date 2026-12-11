/** Which UI to show: the new look, or v1 (the classic board). The URL wins and is remembered. */
export type Ui = 'v1' | 'next';

export const UI_KEY = 'jh-ui';
const isUi = (value: string | null): value is Ui => value === 'v1' || value === 'next';

export function resolveUi(search: string, saved: string | null): { ui: Ui; save: boolean } {
  const fromUrl = new URLSearchParams(search).get('ui');
  if (isUi(fromUrl)) return { ui: fromUrl, save: true };
  return { ui: isUi(saved) ? saved : 'next', save: false };
}

/** Link to the other UI that keeps the filters in the URL. */
export function uiHref(ui: Ui, search: string): string {
  const params = new URLSearchParams(search);
  params.set('ui', ui);
  return `?${params.toString()}`;
}

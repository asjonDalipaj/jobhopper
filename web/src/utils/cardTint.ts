import { hashString } from './stickers.ts';

/** Decorative card-top colours. Deliberately not the verdict colours (mint, sun, lilac, gum): the pill names the verdict. */
export const CARD_TINTS = ['peach', 'sky', 'aqua', 'lime'] as const;
export type CardTint = (typeof CARD_TINTS)[number];

export function cardTint(company: string | null | undefined): CardTint {
  return CARD_TINTS[hashString((company ?? '').trim().toLowerCase()) % CARD_TINTS.length];
}

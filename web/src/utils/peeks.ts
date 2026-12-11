/** Two small stickers that peek in beside the hero headline (desktop only). Random per visit: they are decoration. */
export const PEEK_POOL: readonly number[] = [1, 4, 6, 7, 8, 10, 13, 15, 16, 17, 18, 19, 20, 24, 26, 27, 31];
export const FORBIDDEN_PEEK_POSES: readonly number[] = [2, 12, 21, 32];

export interface Peek {
  pose: number;
  side: 'left' | 'right';
  width: number;
  /** Pixels from the hero's edge; negative lets the sticker hang over it. */
  offset: number;
  top: number;
  rotate: number;
}

export function pickPeeks(random: () => number = Math.random): [Peek, Peek] {
  const pool = [...PEEK_POOL];
  const take = () => pool.splice(Math.floor(random() * pool.length), 1)[0];
  const make = (side: Peek['side']): Peek => ({
    pose: take(),
    side,
    width: 70 + Math.round(random() * 20),
    offset: -26 + Math.round(random() * 10),
    top: 40 + Math.round(random() * 110),
    rotate: (side === 'left' ? 1 : -1) * (8 + Math.round(random() * 10)),
  });
  return [make('left'), make('right')];
}

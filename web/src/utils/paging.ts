/** "Show N more": the board renders a page at a time instead of every card. */
export const PAGE_SIZE = 9;

export function visibleSlice<T>(list: readonly T[], shown: number): T[] {
  return list.slice(0, Math.max(0, shown));
}

export function nextShown(shown: number, total: number, step: number = PAGE_SIZE): number {
  return Math.min(total, shown + step);
}

export function moreCount(shown: number, total: number, step: number = PAGE_SIZE): number {
  return Math.max(0, Math.min(step, total - shown));
}

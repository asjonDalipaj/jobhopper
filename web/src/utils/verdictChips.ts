export type VerdictChip = 'relevant' | 'strong' | 'fair' | 'weak' | 'unjudged' | 'no' | 'all';

const ORDER: VerdictChip[] = ['relevant', 'strong', 'fair', 'weak', 'unjudged', 'no', 'all'];

/** Chips worth showing: the always-useful ones, plus Not reviewed and Pass only while they hold rows or are selected. */
export function visibleVerdicts(counts: Record<VerdictChip, number>, selected: VerdictChip): VerdictChip[] {
  const optional = new Set<VerdictChip>(['unjudged', 'no']);
  return ORDER.filter((chip) => !optional.has(chip) || counts[chip] > 0 || selected === chip);
}

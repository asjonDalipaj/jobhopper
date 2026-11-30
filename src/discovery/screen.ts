/**
 * The one decision rule the screening pipeline exists to apply: a board earns a
 * registry line only when it has postings that are fresh *and* reachable now.
 */
export function tierFor(freshInMarket: number): 'A' | 'B' | 'C' {
  if (freshInMarket >= 3) return 'A';
  if (freshInMarket >= 1) return 'B';
  return 'C';
}

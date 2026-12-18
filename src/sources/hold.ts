import type { CompanyEntry } from './companies.js';
import { aggregatorDue, blockedUntil, markAggregator } from './throttle.js';

/** Kinds that ban a connection for hours when asked too often: scanned at most this often. */
export const BOARD_INTERVAL_MS: Record<string, number> = { workable: 6 * 3_600_000 };

const clock = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/**
 * Leave out the boards whose host answered 429 recently, or that are not due yet. Returns what to scan and one
 * line per held kind. The cadence does not apply to a single named board (`scan -c`); a block always does.
 */
export function holdBoards(companies: CompanyEntry[], now = Date.now()): { run: CompanyEntry[]; held: string[] } {
  const reason = new Map<string, string>();
  for (const kind of new Set(companies.map((c) => c.ats))) {
    const until = blockedUntil(kind, now);
    if (until) reason.set(kind, `rate limited until ${clock(until)}`);
    else if (companies.length > 1 && BOARD_INTERVAL_MS[kind] && !aggregatorDue(`boards:${kind}`, BOARD_INTERVAL_MS[kind]!, now)) {
      reason.set(kind, 'scanned recently, next scan after the interval');
    }
  }
  const run = companies.filter((c) => !reason.has(c.ats));
  const held = [...reason].map(([kind, why]) => `${kind}: ${companies.filter((c) => c.ats === kind).length} board(s) skipped, ${why}`);
  return { run, held };
}

/** Record that a cadence-limited kind was fetched cleanly (at least one board, no error), unless it got blocked meanwhile. */
export function markBoardsScanned(kinds: Iterable<string>, now = Date.now()): void {
  for (const kind of kinds) if (BOARD_INTERVAL_MS[kind] && !blockedUntil(kind, now)) markAggregator(`boards:${kind}`, now);
}

/**
 * Which company boards are still scanned. A company that produced a lot of judged postings and not one strong or
 * fair role is proposed for demotion; a human approves it, and `board-state.json` records it so it can be undone.
 * Nothing here runs by itself: proposals are a report, demotion is a command.
 */
import type { RoiRow } from './roi.js';

export interface DemotedBoard {
  since: string;
  reason: string;
  judged: number;
}
export interface BoardState {
  demoted: Record<string, DemotedBoard>;
}

const RECHECK_AFTER_DAYS = 30;
const day = (now: Date) => now.toISOString().slice(0, 10);
const isDemoted = (state: BoardState, name: string) => Object.hasOwn(state.demoted, name);

export function boardProposals(
  silent: RoiRow[],
  registry: Array<{ name: string }>,
  state: BoardState,
  now: Date,
): { demote: RoiRow[]; unknown: string[]; recheck: string[] } {
  const known = new Set(registry.map((c) => c.name));
  const recheck = Object.entries(state.demoted)
    .filter(([, d]) => now.getTime() - Date.parse(d.since) >= RECHECK_AFTER_DAYS * 86_400_000)
    .map(([name]) => name);
  return {
    demote: silent.filter((r) => known.has(r.name) && !isDemoted(state, r.name)),
    // Posting-level company names (SuccessFactors tenants, aggregators) that match no registry entry cannot be demoted by name.
    unknown: silent.filter((r) => !known.has(r.name)).map((r) => r.name),
    recheck,
  };
}

export function demoteBoards(
  state: BoardState,
  names: string[],
  registry: Array<{ name: string }>,
  roi: RoiRow[],
  now: Date,
): { state: BoardState; refused: string[] } {
  const known = new Set(registry.map((c) => c.name));
  const next: BoardState = { demoted: { ...state.demoted } };
  const refused: string[] = [];
  for (const name of names) {
    if (!known.has(name)) {
      refused.push(name);
      continue;
    }
    const judged = roi.find((r) => r.name === name)?.judged ?? 0;
    next.demoted[name] = { since: day(now), reason: 'no strong or fair role among its judged postings', judged };
  }
  return { state: next, refused };
}

export function restoreBoards(state: BoardState, names: string[]): BoardState {
  const demoted = { ...state.demoted };
  for (const name of names) delete demoted[name];
  return { demoted };
}

/** The boards a scan should fetch. */
export function activeCompanies<T extends { name: string }>(list: T[], state: BoardState): T[] {
  return list.filter((c) => !isDemoted(state, c.name));
}

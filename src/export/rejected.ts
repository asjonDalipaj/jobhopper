/**
 * Rows the judge rejected are not listed in the public snapshot. They still have to
 * be remembered between runs (the DB is rebuilt each time), or every scan would
 * find them "new" and pay to judge them again. The ledger is that memory: identity,
 * title and dates only, never the posting text or the judge's reasoning.
 */
export interface LedgerEntry {
  source: string;
  external_id: string;
  company: string;
  title: string;
  location: string;
  /** The board's label, else the extractor's: the market gate needs it to keep remote-EU roles. */
  workplace_type: string | null;
  url: string | null;
  posted_at: string | null;
  first_seen: string | null;
  last_seen: string | null;
  verdict: 'no';
}

interface Splittable {
  source: string;
  external_id: string;
  company: string;
  title: string;
  location: string;
  workplace_type?: string | null;
  extracted_workplace_type?: string | null;
  url?: string | null;
  posted_at?: string | null;
  first_seen?: string | null;
  last_seen?: string | null;
  verdict?: string | null;
  applied_at?: string | null;
}

/** Combine ledgers by source + external_id; a newer entry replaces an older one. */
export function mergeLedger(existing: LedgerEntry[], added: LedgerEntry[]): LedgerEntry[] {
  const byKey = new Map<string, LedgerEntry>();
  for (const entry of [...existing, ...added]) byKey.set(`${entry.source}:${entry.external_id}`, entry);
  return [...byKey.values()];
}

/** Applied rows stay listed even when rejected: that is the user's own history. */
export function splitRejected<T extends Splittable>(rows: T[]): { shown: T[]; ledger: LedgerEntry[] } {
  const shown: T[] = [];
  const ledger: LedgerEntry[] = [];
  for (const r of rows) {
    if (r.verdict !== 'no' || r.applied_at) {
      shown.push(r);
      continue;
    }
    ledger.push({
      source: r.source, external_id: r.external_id, company: r.company, title: r.title, location: r.location,
      workplace_type: r.workplace_type ?? r.extracted_workplace_type ?? null, url: r.url ?? null, posted_at: r.posted_at ?? null, first_seen: r.first_seen ?? null, last_seen: r.last_seen ?? null, verdict: 'no',
    });
  }
  return { shown, ledger };
}

/**
 * Take entries out of the ledger so the next scan finds them new and judges them again
 * (a posting still on its board comes back; one that is gone stays gone). An empty filter revives nothing.
 */
export function reviveFromLedger(
  ledger: LedgerEntry[],
  filter: { match?: RegExp; workplace?: string },
): { revived: LedgerEntry[]; kept: LedgerEntry[] } {
  const wanted = (e: LedgerEntry): boolean => {
    if (!filter.match && !filter.workplace) return false;
    if (filter.match && !filter.match.test(`${e.company} | ${e.title} | ${e.location}`)) return false;
    if (filter.workplace && (e.workplace_type ?? '').toLowerCase().replace('-', '') !== filter.workplace.toLowerCase().replace('-', '')) return false;
    return true;
  };
  return { revived: ledger.filter(wanted), kept: ledger.filter((e) => !wanted(e)) };
}
